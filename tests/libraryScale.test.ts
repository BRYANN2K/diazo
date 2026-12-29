import { describe, expect, it, vi } from 'vitest'
import { fakeDb } from './libraryFakeDb'
import { libraryCanvas, syntheticItems } from './libraryFixtures'
import { referenceTiming } from './timeBudget'

/* The spec's budgets on 10,000 items, through the server's own path: rows
   loaded and indexed by indexFor, searched by searchLibraries (what
   GET /api/libraries/search answers). Times are in the reference machine's
   milliseconds (tests/timeBudget.ts), so a loaded machine changes nothing;
   memory is measured on the heap with a 3x margin. */

vi.mock('../server/db/persist.ts', async () => (await import('./libraryFakeDb')).fakePersist())

const { store } = await import('../server/store.ts')
const libraries = await import('../server/libraries.ts')
const indexer = await import('../server/libraryIndex.ts')
const { searchLibraries } = await import('../server/libraryQueries.ts')

const MARGIN = 3
const actor = { name: 'Owner', kind: 'user' as const, color: '#000' }

describe('library budgets at 10,000 items', () => {
  it('builds, answers and stays small', async () => {
    fakeDb.reset()
    const items = syntheticItems(10_000)
    const rows = new Map(items.map((i) => [i.itemId, i]))
    fakeDb.items.set('lib1', rows)
    const canvas = libraryCanvas([], { id: 'lib1', ownerId: 'owner' })
    store.init([canvas])
    libraries.createLibrary('lib1', { preset: 'sheets' }, actor)

    const heapBefore = process.memoryUsage().heapUsed
    const index = await indexer.indexFor('lib1')
    const heapDelta = process.memoryUsage().heapUsed - heapBefore
    expect(index?.items.length).toBe(10_000)
    expect(heapDelta).toBeLessThan(40 * 1024 * 1024 * MARGIN)
    const runs = { maxRuns: 5, withinMs: 500 }
    const build = await referenceTiming(() => {
      indexer.dropIndex('lib1')
      return indexer.indexFor('lib1')
    }, runs)
    expect(build.ms).toBeLessThan(400)

    const queries = ['login', 'card bu', 'otp', 'kind:cp table', 'in:"Auth/Log in" modal', 'toast dark', 'chart', 'x']
    /* each query by itself: the slowest one is held to the budget, not their average */
    for (const query of queries) {
      let answer: unknown
      const search = await referenceTiming(async () => {
        answer = await searchLibraries([store.getCanvas('lib1')!], { query, limit: 20 })
      }, runs)
      expect(search.ms, query).toBeLessThan(15)
      expect(JSON.stringify(answer).length, query).toBeLessThan(60 * 1024)
    }
  }, 60_000)
})
