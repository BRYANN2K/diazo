// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { COMPONENTS_PAGE } from '../shared/pages'
import type { Run, RunState } from '../shared/runs'
import type { Frame } from '../shared/types'
import { CANVAS, aCanvas, aFrame, aRun, asked } from './askRows'

/**
 * The camera of an ask: once, to the first page it makes, for the ask that made
 * it, and never away from a page the person chose.
 */

const api = vi.hoisted(() => ({ retryChatAsk: vi.fn(), launchChatPlan: vi.fn(), answerRun: vi.fn() }))
vi.mock('../src/lib/api', () => ({ api, ApiError: class extends Error {}, errorMessage: String }))
vi.mock('../src/lib/posthog', () => ({ posthog: { capture: vi.fn() } }))
const { flyToOwnAsk, launchPlan, retryAsk, watchAsk } = await import('../src/lib/askFlight')
const { answerRun } = await import('../src/lib/runAnswer')
const { useStore } = await import('../src/lib/store')

const PAGES = [
  { id: 'p', name: 'Page 1' },
  { id: 'parts', name: COMPONENTS_PAGE },
  { id: 'notes', name: 'Notes' },
]
const button = aFrame('button', { pageId: 'parts' })
const login = aFrame('login')
const signup = aFrame('signup')

const canvasOf = (frames: Frame[]) => aCanvas('edit', { pages: PAGES, frames })
/** what the room sends: the canvas, and the runs with the frames they made */
const now = (frames: Frame[], ...runs: Run[]) => useStore.setState({ canvas: canvasOf(frames), runs })
const of = (ask: string, state: RunState, frameIds: string[] = []) =>
  aRun(state, { id: `run_${ask}`, chatMessageId: ask, frameIds })
const flownTo = () => {
  const { flyTo } = useStore.getState()
  return flyTo && 'frameId' in flyTo ? flyTo.frameId : undefined
}

beforeEach(() => {
  vi.resetAllMocks()
  useStore.setState({ canvas: canvasOf([]), activePageId: 'p', runs: [], chat: [], flyTo: null } as never)
})
/* another canvas ends every watch */
afterEach(() => useStore.setState({ canvas: aCanvas('edit', { id: 'elsewhere' }) }))

describe('the camera of an ask', () => {
  it('goes to its page once, not to what comes after', () => {
    watchAsk(CANVAS, 'q1')
    now([button], of('q1', 'running', ['button']))
    expect(flownTo()).toBeUndefined()
    now([button, login], of('q1', 'running', ['button', 'login']))
    expect(flownTo()).toBe('login')
    now([button, login, signup], of('q1', 'running', ['button', 'login', 'signup']))
    expect(flownTo()).toBe('login')
  })

  it('arrives by itself: it gives way to whoever is writing on a phone', () => {
    watchAsk(CANVAS, 'q1')
    now([login], of('q1', 'running', ['login']))
    expect(useStore.getState().flyTo).toMatchObject({ frameId: 'login', arrives: true })
  })

  it('is not for what somebody else puts on the canvas meanwhile', () => {
    watchAsk(CANVAS, 'q1')
    now([aFrame('theirs')], of('q1', 'running'))
    expect(flownTo()).toBeUndefined()
    now([aFrame('theirs'), login], of('q1', 'running', ['login']))
    expect(flownTo()).toBe('login')
  })

  it('is each ask’s own', () => {
    watchAsk(CANVAS, 'q1')
    watchAsk(CANVAS, 'q2')
    now([login], of('q1', 'running', ['login']), of('q2', 'queued'))
    expect(flownTo()).toBe('login')
    now([login, signup], of('q1', 'needs_review', ['login']), of('q2', 'running', ['signup']))
    expect(flownTo()).toBe('signup')
  })

  it('stays where it is when the ask is stopped with only components made', () => {
    watchAsk(CANVAS, 'q1')
    now([button], of('q1', 'running', ['button']))
    now([button], of('q1', 'stopped', ['button']))
    expect(flownTo()).toBeUndefined()
  })

  it('leaves the person on the page they went to', () => {
    watchAsk(CANVAS, 'q1')
    useStore.setState({ activePageId: 'notes' })
    now([login], of('q1', 'running', ['login']))
    expect(flownTo()).toBeUndefined()
  })

  it('goes on from a page it took them to itself', () => {
    watchAsk(CANVAS, 'q1')
    watchAsk(CANVAS, 'q2')
    const card = aFrame('card', { pageId: 'notes' })
    now([card], of('q1', 'running', ['card']), of('q2', 'queued'))
    expect(flownTo()).toBe('card')
    useStore.setState({ activePageId: 'notes' })
    now([card, login], of('q1', 'needs_review', ['card']), of('q2', 'running', ['login']))
    expect(flownTo()).toBe('login')
  })
})

describe('an ask that goes on', () => {
  it('gets the camera again on a Retry, for the page it had not made', async () => {
    now([button], of('q1', 'stopped', ['button']))
    void retryAsk({ id: 'q1', canvasId: CANVAS })
    expect(api.retryChatAsk).toHaveBeenCalledWith('q1')
    /* the end of the first try is not the end of this one */
    now([button], of('q1', 'stopped', ['button']))
    now([button], of('q1', 'running', ['button']))
    now([button, login], of('q1', 'running', ['button', 'login']))
    expect(flownTo()).toBe('login')
  })

  it('gets it once its question is answered, however long that took', async () => {
    const waiting = of('q1', 'needs_input')
    now([], waiting)
    api.answerRun.mockResolvedValue({ run: { ...waiting, state: 'queued' } })
    await answerRun(waiting.id, { option: 'Teams' })
    now([login], of('q1', 'running', ['login']))
    expect(flownTo()).toBe('login')
  })

  it('goes to the first screen of a plan that was approved', async () => {
    const line = asked('q1', 'three screens', 1)
    api.launchChatPlan.mockResolvedValue({ ...line, plan: { taskIds: ['card_1', 'card_2'] } })
    await launchPlan(line)
    const card = (taskId: string, state: RunState, frameIds: string[]) =>
      aRun(state, { id: `run_${taskId}`, taskId, frameIds, chatMessageId: undefined as never })
    now([aFrame('other')], card('card_9', 'running', ['other']))
    expect(flownTo()).toBeUndefined()
    now([aFrame('other'), login], card('card_1', 'running', ['login']))
    expect(flownTo()).toBe('login')
  })

  it('is not taken twice by a canvas loaded again', () => {
    useStore.setState({ chat: [asked('q1', 'a login page', 1, { fromUserId: 'ann' })] })
    watchAsk(CANVAS, 'q1')
    now([login], of('q1', 'running', ['login']))
    expect(flownTo()).toBe('login')
    useStore.setState({ flyTo: null })
    flyToOwnAsk(CANVAS, 'ann')
    now([login], of('q1', 'needs_review', ['login']))
    expect(flownTo()).toBeUndefined()
  })
})
