import path from 'node:path'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import type { RunListPage, RunListQuery } from '../shared/runList.ts'
import type { Run, RunState } from '../shared/runs.ts'

/**
 * The runs list (docs/runs.md, The runs list) on a real Postgres (an
 * in-memory PGlite): filters, counts and totals over a canvas's whole
 * history, merged with the runs whose last change is not written yet; pages
 * that repeat and skip nothing while new runs open; a queued run's place in
 * line; and the time a canvas with 1,000 runs takes.
 */

const shared = vi.hoisted(() => ({ pg: undefined as PGlite | undefined }))

vi.mock('../server/db/index.ts', async () => {
  const { PGlite } = await import('@electric-sql/pglite')
  const { drizzle } = await import('drizzle-orm/pglite')
  const schema = await import('../server/db/schema.ts')
  shared.pg ??= new PGlite()
  return { db: drizzle(shared.pg, { schema }), pglite: shared.pg, initDb: async () => {} }
})

const { drizzle } = await import('drizzle-orm/pglite')
const { migrate } = await import('drizzle-orm/pglite/migrator')
const runs = await import('../server/runs.ts')
const { parseRunListQuery, runList, RunListError } = await import('../server/runList.ts')

const pg = () => shared.pg!
const saveRun = runs.runDeps.saveRun
const T0 = 1_797_800_000_000
let clock = T0

beforeAll(async () => {
  await migrate(drizzle(pg()), { migrationsFolder: path.resolve('server/db/migrations') })
}, 60_000)

beforeEach(async () => {
  await pg().exec('DELETE FROM runs; DELETE FROM run_events;')
  runs._resetRuns()
  runs.wireRuns(() => {})
  runs.runDeps.saveRun = saveRun
  runs.runDeps.now = () => clock
  clock = T0
})

/* a write still on its way must not land in the next test's table */
afterEach(() => runs.flushRuns())

/** The way to each state, by the state machine. */
const PATHS: Record<RunState, RunState[]> = {
  queued: [],
  running: ['running'],
  needs_input: ['running', 'needs_input'],
  needs_review: ['running', 'needs_review'],
  done: ['running', 'done'],
  failed: ['failed'],
  stopped: ['stopped'],
}

function open(
  state: RunState = 'queued',
  more: { canvasId?: string; agent?: string; kind?: Run['kind']; cost?: number; route?: Run['route'] } = {},
): Run {
  clock += 1
  const { id } = runs.openRun({
    canvasId: more.canvasId ?? 'c1',
    kind: more.kind ?? 'task',
    agent: more.agent ?? 'Diazo',
    owner: { name: 'Ann' },
    title: `Run ${clock - T0}`,
  })
  for (const to of PATHS[state]) runs.moveRun(id, to)
  if (more.cost) runs.addCost(id, more.cost)
  if (more.route) runs.setRunRoute(id, more.route)
  return runs.getRun(id)!
}

const list = (query: RunListQuery = {}, withCost = true) => runList('c1', query, { withCost })
const ids = (page: RunListPage) => page.runs.map((run) => run.id)

async function pages(query: RunListQuery, between: () => void = () => {}): Promise<string[]> {
  const seen: string[] = []
  let cursor: string | undefined
  do {
    const page = await list({ ...query, ...(cursor ? { cursor } : {}) })
    seen.push(...ids(page))
    cursor = page.nextCursor
    if (cursor) between()
  } while (cursor)
  return seen
}

describe('filters, counts and totals', () => {
  it('puts every state under its filter, newest first, and counts them all', async () => {
    const opened = Object.fromEntries((Object.keys(PATHS) as RunState[]).map((state) => [state, open(state).id]))
    open('done', { canvasId: 'c2' })
    await runs.flushRuns()
    const of = (...states: RunState[]) => states.map((state) => opened[state])
    expect(ids(await list())).toEqual(Object.values(opened).reverse())
    expect(ids(await list({ filter: 'needs_me' }))).toEqual(of('needs_review', 'needs_input'))
    expect(ids(await list({ filter: 'working' }))).toEqual(of('running', 'queued'))
    expect(ids(await list({ filter: 'settled' }))).toEqual(of('stopped', 'failed', 'done'))
    /* the counts are every filter's, whichever one is asked for */
    expect((await list({ filter: 'settled', limit: 1 })).counts).toEqual({ needs_me: 2, working: 2, settled: 3 })
  })

  it('narrows to an agent and a kind, counts included; the totals stay the canvas’s', async () => {
    open('done', { cost: 0.1 })
    const codex = open('running', { agent: 'Codex', kind: 'external' })
    open('done', { agent: 'Codex', cost: 0.2 })
    await runs.flushRuns()
    const page = await list({ agent: 'Codex', kind: 'external', since: 0 })
    expect(ids(page)).toEqual([codex.id])
    expect(page.counts).toEqual({ needs_me: 0, working: 1, settled: 0 })
    expect(page.totals).toEqual({ runs: 3, costUsd: expect.closeTo(0.3, 10) })
  })

  it('totals the runs opened since the time asked for, with their cost for an editor only', async () => {
    open('done', { cost: 5 })
    const midnight = clock + 1
    open('done', { cost: 0.25 })
    open('failed', { cost: 0.16 })
    open('queued')
    await runs.flushRuns()
    expect((await list({ since: midnight })).totals).toEqual({ runs: 3, costUsd: expect.closeTo(0.41, 10) })
    expect((await list()).totals).toBeUndefined()
    const viewed = await list({ since: midnight }, false)
    expect(viewed.totals).toEqual({ runs: 3 })
    expect(JSON.stringify(viewed)).not.toContain('cost')
    expect((await list({ since: clock + 1 })).totals).toEqual({ runs: 0 })
  })

  it('counts and lists a run once, as it is now, while its last change is still being written', async () => {
    const stored = open('queued')
    const settled = open('done', { cost: 1 })
    await runs.flushRuns()
    let release = () => {}
    const slow = new Promise<void>((resolve) => (release = resolve))
    runs.runDeps.saveRun = async (run) => {
      await slow
      await saveRun(run)
    }
    runs.moveRun(stored.id, 'running')
    const fresh = open('queued')
    const page = await list({ since: 0 })
    expect(page.runs.map((run) => [run.id, run.state])).toEqual([
      [fresh.id, 'queued'],
      [settled.id, 'done'],
      [stored.id, 'running'],
    ])
    expect(page.counts).toEqual({ needs_me: 0, working: 2, settled: 1 })
    expect(page.totals).toEqual({ runs: 3, costUsd: 1 })
    expect(ids(await list({ filter: 'working' }))).toEqual([fresh.id, stored.id])
    release()
    await runs.flushRuns()
    expect(runs.unsavedRuns('c1')).toEqual([])
    expect(await list({ since: 0 })).toEqual(page)
  })
})

describe('paging', () => {
  it('shows every run once while new ones open and others settle between pages', async () => {
    const before = Array.from({ length: 23 }, (_, i) => open(i % 3 ? 'done' : 'queued').id)
    await runs.flushRuns()
    let opened = 0
    const seen = await pages({ limit: 5 }, () => {
      open('running')
      opened += 1
      /* one from the pages still to come changes state on the way */
      const waiting = before.find((id) => runs.getRun(id)?.state === 'queued')
      if (waiting) runs.moveRun(waiting, 'running')
    })
    expect(opened).toBe(4)
    expect(seen).toEqual([...before].reverse())
  })

  it('cuts between runs opened in the same millisecond', async () => {
    runs.runDeps.now = () => T0
    const same = Array.from({ length: 12 }, () => open('done').id)
    await runs.flushRuns()
    const seen = await pages({ limit: 5 })
    expect(new Set(seen)).toEqual(new Set(same))
    expect(seen).toHaveLength(12)
    /* and the live copies are cut the same way as the stored rows */
    for (const id of same.slice(0, 6)) runs.addCost(id, 1)
    expect(await pages({ limit: 5 })).toEqual(seen)
  })

  it('pages inside a filter, and ends without a cursor on a full last page', async () => {
    for (let i = 0; i < 12; i++) open(i % 2 ? 'done' : 'queued')
    await runs.flushRuns()
    const first = await list({ filter: 'settled', limit: 3 })
    const last = await list({ filter: 'settled', limit: 3, cursor: first.nextCursor! })
    expect([first, last].map((page) => page.runs.length)).toEqual([3, 3])
    expect(last.nextCursor).toBeUndefined()
  })

  it.each([
    { filter: 'mine' },
    { kind: 'meeting' },
    { since: 'today' },
    { since: '-1' },
    { agent: ['a', 'b'] },
    { filter: 'toString' },
  ])('refuses %j', (query) => {
    expect(() => parseRunListQuery(query)).toThrow(RunListError)
  })

  it('refuses a cursor it did not make, and keeps the page size in bounds', async () => {
    await expect(list({ cursor: 'nonsense' })).rejects.toThrow(RunListError)
    expect(parseRunListQuery({ limit: '9999' }).limit).toBe(200)
    expect(parseRunListQuery({ limit: 'x' }).limit).toBe(50)
    expect(parseRunListQuery({ limit: '-3' }).limit).toBe(1)
  })
})

describe('a queued run’s place in line', () => {
  it('counts the older runs the agent has waiting, on any canvas, and nothing else', async () => {
    const first = open('queued')
    open('queued', { canvasId: 'other' })
    open('running')
    const outside = open('queued', { route: { to: 'outside' } })
    const second = open('queued')
    await runs.flushRuns()
    const page = await list({ filter: 'working' })
    const place = (run: Run) => page.runs.find((r) => r.id === run.id)?.queuePosition
    expect([first, second, outside].map(place)).toEqual([1, 3, 1])
    expect(page.runs.find((run) => run.state === 'running')).not.toHaveProperty('queuePosition')
    expect(page.runs.every((run) => run.canvasId === 'c1')).toBe(true)
    runs.moveRun(first.id, 'running')
    expect((await list({ filter: 'working' })).runs.find((r) => r.id === second.id)?.queuePosition).toBe(2)
  })
})

describe('a canvas with 1,000 runs', () => {
  it('lists, counts and totals a page quickly', async () => {
    await pg().exec(
      `INSERT INTO runs (id, canvas_id, kind, agent, owner_name, state, title, cost_usd, created_at)
       SELECT 'run_' || i, CASE WHEN i <= 1000 THEN 'c1' ELSE 'c' || (i % 50) END, 'task', 'Diazo', 'Ann',
              (ARRAY['done', 'failed', 'stopped', 'needs_review'])[1 + i % 4], repeat('A request in some words. ', 20),
              0.01, ${T0} + i
       FROM generate_series(1, 5000) i WHERE i <= 1000 OR i % 50 <> 1`,
    )
    const took: number[] = []
    let page: RunListPage | undefined
    for (let i = 0; i < 20; i++) {
      const at = performance.now()
      page = await list({ since: T0 + 500, ...(page?.nextCursor ? { cursor: page.nextCursor } : {}) })
      took.push(performance.now() - at)
    }
    expect(page!.counts).toEqual({ needs_me: 250, working: 0, settled: 750 })
    expect(page!.totals).toEqual({ runs: 501, costUsd: expect.closeTo(5.01, 6) })
    took.sort((a, b) => a - b)
    console.log(`[run-list] 1,000 runs: median ${took[10]!.toFixed(1)} ms, slowest ${took[19]!.toFixed(1)} ms`)
    expect(took[10]).toBeLessThan(250)
  })
})
