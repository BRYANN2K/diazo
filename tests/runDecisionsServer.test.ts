// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Actor, FrameVersion } from '../shared/types.ts'

/**
 * The decisions taken in the browser (src/lib/runReview.ts) under the server's
 * own rules (server/runReview.ts), where asks share their pages: two of them
 * on one page, and one piece of work that answers several. The versions are
 * kept in memory, and the browser is told nothing but what it asks for.
 */

const filed: FrameVersion[] = []
vi.mock('../server/db/persist.ts', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return {
    ...Object.fromEntries(
      Object.entries(actual).map(([key, value]) => [key, typeof value === 'function' ? async () => undefined : value]),
    ),
    saveFrameVersion: (version: FrameVersion) => void filed.push(version),
    listFrameVersions: async (frameId: string) => filed.filter((v) => v.frameId === frameId),
    getFrameVersion: async (frameId: string, id: string) => filed.find((v) => v.frameId === frameId && v.id === id),
    listRunActivity: async () => [],
    listRunFrameIds: async (runId: string) => filed.filter((v) => v.runId === runId),
  }
})
vi.mock('../server/resident.ts', () => ({ onFeedback: () => {}, onCardStopped: () => {} }))
vi.mock('../server/distill.ts', () => ({ onDecision: () => {} }))
vi.mock('../src/lib/posthog', () => ({ posthog: { capture: vi.fn() } }))

const api = vi.hoisted(() => ({ getRunFrames: vi.fn(), decideRunFrames: vi.fn(), deleteFrame: vi.fn() }))
vi.mock('../src/lib/api', () => ({
  api,
  ApiError: class extends Error {
    constructor(
      readonly status: number,
      readonly body: Record<string, unknown>,
    ) {
      super(String(body.error))
    }
  },
}))

const actions = await import('../server/actions.ts')
const runs = await import('../server/runs.ts')
const runFrames = await import('../server/runFrames.ts')
const runLifecycle = await import('../server/runLifecycle.ts')
const { decide, reviewFrames, refusalOf } = await import('../server/runReview.ts')
const { store } = await import('../server/store.ts')
const { ApiError } = await import('../src/lib/api')
const { useStore } = await import('../src/lib/store')
const { decideFrames, deleteFrames, isRefused, readRunFrames } = await import('../src/lib/runReview')

const ann: Actor = { name: 'Ann', kind: 'user', color: '#000' }
const agent = (runId: string): Actor => ({ name: 'Diazo', kind: 'agent', color: '#111', runId })
type Asked = { decision: 'keep' | 'revert'; frameId?: string; force?: boolean }

let canvasId = ''
let cards = 0

beforeEach(() => {
  filed.length = 0
  runs._resetRuns()
  runFrames._resetRunFrames()
  canvasId = store.createCanvas('review', 'ann').id
  vi.resetAllMocks()
  api.getRunFrames.mockImplementation(async (id: string) => ({ run: runs.getRun(id), frames: await reviewFrames(id) }))
  api.decideRunFrames.mockImplementation(async (id: string, asked: Asked) => {
    try {
      return await decide(runs.getRun(id)!, { ...asked, by: { userId: 'ann', name: 'Ann' }, actor: ann })
    } catch (err) {
      const refused = refusalOf(err)
      if (!refused) throw err
      throw new (ApiError as unknown as new (...a: unknown[]) => Error)(refused.status, refused.body)
    }
  })
  api.deleteFrame.mockImplementation(async (id: string) => actions.deleteFrame(id, ann))
})

/** An ask at work. */
function ask() {
  const card = actions.addQueuedCard(canvasId, `Card ${++cards}`, 'Ann', undefined, [], 'ann')!
  const { id } = runs.runForTask(card.id)!
  runs.moveRun(id, 'running')
  return { id, finish: () => runLifecycle.cardDone(canvasId, card) }
}

/** What these asks draw in one go; every one of them answers for it. */
function draws(execution: string, asks: readonly { id: string }[], names: readonly string[]) {
  runFrames.openExecution(
    execution,
    asks.map(({ id }) => id),
  )
  return names.map((name) => {
    const frame = actions.createFrame(canvasId, { name, html: `<p>${name}</p>` }, agent(execution))!
    for (const { id } of asks) runs.touchFrame(id, frame.id, { created: true })
    return frame.id
  })
}

function changes(execution: string, { id }: { id: string }, frameId: string) {
  runFrames.openExecution(execution, [id])
  actions.updateFrame(frameId, { html: `<p>by ${execution}</p>` }, agent(execution))
  runs.touchFrame(id, frameId, {})
}

/** The canvas as the browser has it, with these asks. */
function look(...asks: readonly { id: string }[]) {
  useStore.setState({
    runs: asks.map(({ id }) => runs.getRun(id)!),
    pendingFrames: runFrames.pendingFrames(canvasId),
    canvas: structuredClone(store.getCanvas(canvasId)!),
  } as never)
}
const later = () => new Promise((resolve) => setTimeout(resolve, 5))
const ends = (...asks: readonly { id: string }[]) =>
  asks.map(({ id }) => {
    const { state, outcome } = runs.getRun(id)!
    return outcome ?? state
  })
const names = () => store.getCanvas(canvasId)!.frames.map(({ name }) => name)
const frameOf = (id: string) => useStore.getState().canvas!.frames.find((frame) => frame.id === id)!
async function decided(on: { id: string }, asked: Parameters<typeof decideFrames>[2]) {
  return decideFrames(runs.getRun(on.id)!, await readRunFrames(on.id), asked)
}

describe('a page two asks worked on, one after the other', () => {
  /** the first makes a page, the second goes over it, and may make its own */
  async function twoAsks(...also: string[]) {
    const first = ask()
    const [login] = draws('e1', [first], ['Login'])
    first.finish()
    await later()
    const second = ask()
    changes('e2', second, login!)
    const more = draws('e2', [second], also)
    second.finish()
    look(second, first)
    expect(ends(first, second)).toEqual(['needs_review', 'needs_review'])
    return { first, second, login: login!, more }
  }

  it('is kept once, for both', async () => {
    const { first, second } = await twoAsks()
    await decided(second, { decision: 'keep' })
    expect(ends(first, second)).toEqual(['kept', 'kept'])
    expect(names()).toEqual(['Login'])
  })

  it('takes both reviews with it when it is deleted by hand', async () => {
    const { first, second, login } = await twoAsks()
    deleteFrames([frameOf(login)])
    await vi.waitFor(() => expect(ends(first, second)).toEqual(['reverted', 'done']))
    expect(names()).toEqual([])
    expect(runFrames.pendingFrames(canvasId)).toEqual({})
  })

  it('takes both with it when it is discarded in the review of the first, over what the second did', async () => {
    const { first, second } = await twoAsks()
    await expect(decided(first, { decision: 'revert' })).rejects.toMatchObject({ names: ['Login'] })
    await decided(first, { decision: 'revert', force: true })
    await vi.waitFor(() => expect(ends(first, second)).toEqual(['reverted', 'done']))
  })

  it('leaves the second what else it made to be decided on', async () => {
    const { first, second, login, more } = await twoAsks('Signup')
    deleteFrames([frameOf(login)])
    await vi.waitFor(() => expect(ends(first)).toEqual(['reverted']))
    await later()
    expect(ends(second)).toEqual(['needs_review'])
    await decided(second, { decision: 'keep', chosen: more })
    expect(ends(second)).toEqual(['kept'])
    expect(names()).toEqual(['Signup'])
  })
})

describe('one piece of work that answers several asks', () => {
  /** the cards of a plan, drawn in one go: each answers for every page */
  function threeCards() {
    const asks = [ask(), ask(), ask()]
    const pages = draws('e1', asks, ['Home', 'Pricing', 'Login'])
    for (const { finish } of asks) finish()
    look(...asks)
    return { asks, last: asks[2]!, pages }
  }

  it('is kept whole on any of them, once for all', async () => {
    const { asks, last } = threeCards()
    expect(await decided(last, { decision: 'keep' })).toMatchObject({ run: { outcome: 'kept' } })
    expect(ends(...asks)).toEqual(['kept', 'kept', 'kept'])
  })

  it('is kept one page at a time, for all of them too', async () => {
    const { asks, last, pages } = threeCards()
    await decided(last, { decision: 'keep', chosen: [pages[2]!] })
    expect(ends(...asks)).toEqual(['needs_review', 'needs_review', 'needs_review'])
    await decided(asks[0]!, { decision: 'keep' })
    expect(ends(...asks)).toEqual(['kept', 'kept', 'kept'])
  })

  it('is discarded once for all', async () => {
    const { asks, last } = threeCards()
    await decided(last, { decision: 'revert' })
    expect(ends(...asks)).toEqual(['reverted', 'reverted', 'reverted'])
    expect(names()).toEqual([])
  })

  it('is refused, not forced, when somebody else decided first', async () => {
    const { last } = threeCards()
    const frames = await readRunFrames(last.id)
    await decide(runs.getRun(last.id)!, { decision: 'keep', by: { userId: 'ben', name: 'Ben' }, actor: ann })
    const late = await decideFrames(useStore.getState().runs[2]!, frames, { decision: 'revert' }).catch((err) => err)
    expect(isRefused(late)).toBe(true)
    expect(names()).toEqual(['Home', 'Pricing', 'Login'])
  })
})
