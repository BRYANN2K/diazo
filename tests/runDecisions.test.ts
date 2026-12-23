// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RunFrame } from '../shared/runs'
import type { Canvas, Frame } from '../shared/types'
import { translateIn, type MessageKey } from '../src/lib/i18n'
import { aCanvas, aFrame, aRun } from './askRows'

const api = vi.hoisted(() => ({
  getRunFrames: vi.fn(),
  decideRunFrames: vi.fn(),
  frameVersion: vi.fn(),
  frame: vi.fn(),
  deleteFrame: vi.fn(),
  createFrame: vi.fn(),
  updateFrame: vi.fn(),
  restoreFrameVersion: vi.fn(),
}))
vi.mock('../src/lib/api', () => ({
  api,
  ApiError: class extends Error {
    constructor(
      readonly status: number,
      readonly body: Record<string, unknown>,
    ) {
      super('refused')
    }
  },
}))
vi.mock('../src/lib/posthog', () => ({ posthog: { capture: vi.fn() } }))
const { ApiError } = await import('../src/lib/api')
const { useStore } = await import('../src/lib/store')
const { clearHistory, historyEpoch, recordUpdate, redo, trackSave, undo } = await import('../src/lib/history')
const {
  EditedSinceError,
  decideFrames,
  decisionProblem,
  deleteFrames,
  holdUndo,
  isRefused,
  readRunFrames,
  recordDecided,
} = await import('../src/lib/runReview')

const say = (key: MessageKey) => translateIn('en', key)
/* the error the server's 409 comes as */
const refused = (body: Record<string, unknown> = {}) =>
  new (ApiError as unknown as new (...a: unknown[]) => Error)(409, body)

const left = (frameId: string, extra: Partial<RunFrame> = {}): RunFrame => ({
  frameId,
  name: frameId,
  change: 'created',
  decision: 'pending',
  exists: true,
  editedSince: false,
  afterVersionId: `${frameId}-left`,
  ...extra,
})
const RUN = aRun('needs_review', { frameIds: ['login', 'button'], createdAt: 100 })
/* a page, and the component made for it */
const LEFT = [left('button'), left('login')]
const canvasWith = (extra: Frame[] = []): Canvas =>
  aCanvas('edit', {
    components: [{ id: 'c-button', name: 'Button', mainFrameId: 'button' }] as unknown as Canvas['components'],
    frames: [
      aFrame('button', { html: '<button data-doop-component="c-button">Go</button>', updatedAt: 150 }),
      aFrame('login', { html: '<button data-doop-instance="c-button">Go</button>', updatedAt: 150 }),
      ...extra,
    ],
  })

const store = () => useStore.getState()
const ids = () => store().canvas!.frames.map(({ id }) => id)
const calls = () => api.decideRunFrames.mock.calls
/** what the server does with a decision: the frames of a revert leave */
function server(frames = LEFT) {
  const now = new Map(frames.map((frame) => [frame.frameId, frame.decision]))
  api.getRunFrames.mockResolvedValue({ run: RUN, frames })
  api.decideRunFrames.mockImplementation(async (id: string, { decision, frameId }) => {
    const settled = [...now.keys()].filter((one) => now.get(one) === 'pending' && (!frameId || one === frameId))
    for (const one of settled) now.set(one, decision === 'keep' ? 'kept' : 'reverted')
    const left = store().canvas!.frames.filter((frame) => decision === 'revert' && settled.includes(frame.id))
    return {
      run: { ...RUN, id, state: 'done', outcome: decision === 'keep' ? 'kept' : 'reverted' },
      frames: frames.map((frame) => ({ ...frame, decision: now.get(frame.frameId)! })),
      restored: [],
      deleted: left,
    }
  })
}

beforeEach(() => {
  vi.resetAllMocks()
  clearHistory()
  useStore.setState({
    runs: [RUN],
    pendingFrames: {},
    undone: {},
    notice: null,
    selectedIds: [],
    selectedId: null,
  } as never)
  store().setCanvas(canvasWith())
  api.deleteFrame.mockResolvedValue({})
  api.updateFrame.mockImplementation(async (id: string, patch: Partial<Frame>) => ({ ...aFrame(id), ...patch }))
  api.restoreFrameVersion.mockImplementation(async (id: string) => ({
    frame: canvasWith().frames.find((frame) => frame.id === id),
  }))
  server()
})

describe('a decision', () => {
  it('is asked in one go for all that is left', async () => {
    await decideFrames(RUN, LEFT, { decision: 'keep' })
    expect(calls()).toEqual([['run_1', { decision: 'keep', force: false }]])
    expect(store().runs[0]).toMatchObject({ state: 'done', outcome: 'kept' })
  })

  it('names the frame when others still wait', async () => {
    const frames = [...LEFT, left('signup')]
    await decideFrames(RUN, frames, { decision: 'keep', chosen: ['login'] })
    expect(calls()).toEqual([['run_1', { decision: 'keep', frameId: 'login', force: false }]])
  })

  it('takes the page off the canvas with the component made for it', async () => {
    await decideFrames(RUN, LEFT, { decision: 'revert', chosen: ['login'] })
    expect(calls()).toEqual([['run_1', { decision: 'revert', force: false }]])
    expect(ids()).toEqual([])
  })

  it('keeps the component for whoever used it since', async () => {
    store().setCanvas(canvasWith([aFrame('copy', { html: '<b data-doop-instance="c-button"></b>', updatedAt: 160 })]))
    await decideFrames(RUN, LEFT, { decision: 'revert', chosen: ['login'] })
    expect(calls().map(([, call]) => call)).toEqual([
      { decision: 'keep', frameId: 'button', force: false },
      { decision: 'revert', force: false },
    ])
    expect(ids()).toEqual(['button', 'copy'])
  })

  it('reads the pages nobody opened before it says a component is not used', async () => {
    const copy = aFrame('copy', { html: '', htmlDeferred: true, updatedAt: 160 })
    store().setCanvas(canvasWith([copy]))
    api.frame.mockResolvedValue({ ...copy, htmlDeferred: false, html: '<b data-doop-instance="c-button"></b>' })
    await decideFrames(RUN, LEFT, { decision: 'revert', chosen: ['login'] })
    expect(api.frame).toHaveBeenCalledExactlyOnceWith('copy')
    expect(calls()[0]![1]).toMatchObject({ decision: 'keep', frameId: 'button' })
  })

  it('is none when nothing waits', async () => {
    expect(await decideFrames(RUN, [left('login', { decision: 'kept' })], { decision: 'keep' })).toBeUndefined()
    expect(calls()).toEqual([])
  })
})

describe('a page earlier asks worked on too', () => {
  const EARLIER = aRun('needs_review', { id: 'run_0', frameIds: ['login'], createdAt: 50 })

  it('is kept with what they made of it, and they are settled first', async () => {
    useStore.setState({ runs: [EARLIER, RUN] })
    await decideFrames(RUN, LEFT, { decision: 'keep' })
    expect(calls()).toEqual([
      ['run_0', { decision: 'keep' }],
      ['run_1', { decision: 'keep', force: false }],
    ])
  })

  it('leaves what else they made to be decided on', async () => {
    useStore.setState({ runs: [EARLIER, RUN] })
    api.getRunFrames.mockResolvedValue({ frames: [left('login'), left('signup')] })
    await decideFrames(RUN, LEFT, { decision: 'keep' })
    expect(calls()[0]).toEqual(['run_0', { decision: 'keep', frameId: 'login' }])
  })

  it('is theirs again to decide on when the last one is discarded', async () => {
    useStore.setState({ runs: [EARLIER, RUN] })
    await decideFrames(RUN, LEFT, { decision: 'revert' })
    expect(calls().map(([id]) => id)).toEqual(['run_1'])
  })

  it('is not touched for a newer ask, nor for one on another page', async () => {
    const newer = aRun('needs_review', { id: 'run_2', frameIds: ['login'], createdAt: 200 })
    const elsewhere = aRun('needs_review', { id: 'run_3', frameIds: ['other'], createdAt: 50 })
    useStore.setState({ runs: [elsewhere, RUN, newer] })
    await decideFrames(RUN, LEFT, { decision: 'keep' })
    expect(calls().map(([id]) => id)).toEqual(['run_1'])
  })

  it('does not hold the decision back when it cannot be settled', async () => {
    useStore.setState({ runs: [EARLIER, RUN] })
    api.getRunFrames.mockRejectedValue(new Error('network'))
    await decideFrames(RUN, LEFT, { decision: 'keep' })
    expect(calls().map(([id]) => id)).toEqual(['run_1'])
  })
})

describe('what was edited since', () => {
  const edited = [left('login', { change: 'changed', editedSince: true })]

  it('is named, not lost', async () => {
    await expect(decideFrames(RUN, edited, { decision: 'revert' })).rejects.toMatchObject({ names: ['login'] })
    expect(calls()).toEqual([])
    await decideFrames(RUN, edited, { decision: 'revert', force: true })
    expect(calls()).toEqual([['run_1', { decision: 'revert', force: true }]])
  })

  it('can be kept without a word', async () => {
    await decideFrames(RUN, edited, { decision: 'keep' })
    expect(calls()).toHaveLength(1)
  })

  it('is not a version somebody put back: that is as the run left it', async () => {
    const live = store().canvas!.frames[1]!
    const { html, width, height } = live
    server(edited)
    api.frameVersion.mockResolvedValue({ html, width, height })
    expect(await readRunFrames('run_1')).toMatchObject([{ frameId: 'login', editedSince: false }])
    api.frameVersion.mockResolvedValue({ html: '<p>other</p>', width, height })
    expect(await readRunFrames('run_1')).toMatchObject([{ editedSince: true }])
    /* the same page, made taller by hand */
    api.frameVersion.mockResolvedValue({ html, width, height: height - 100 })
    expect(await readRunFrames('run_1')).toMatchObject([{ editedSince: true }])
    api.frameVersion.mockRejectedValue(new Error('gone'))
    expect(await readRunFrames('run_1')).toMatchObject([{ editedSince: true }])
  })

  it('is looked at again when only the server saw an edit', async () => {
    const frames = [left('login', { change: 'changed' })]
    server(frames)
    api.decideRunFrames.mockRejectedValueOnce(refused({ conflicts: ['login'] }))
    await decideFrames(RUN, frames, { decision: 'revert' })
    expect(calls().map(([, { force }]) => force)).toEqual([false, true])

    api.decideRunFrames.mockRejectedValueOnce(refused({ conflicts: ['login'] }))
    api.frameVersion.mockResolvedValue({ html: 'other', width: 1, height: 1 })
    api.getRunFrames.mockResolvedValue({ frames: edited })
    await expect(decideFrames(RUN, frames, { decision: 'revert' })).rejects.toBeInstanceOf(EditedSinceError)
  })
})

describe('a decision that fails', () => {
  it('is said in words, not the server’s', () => {
    expect(decisionProblem(new Error('boom'))).toBe(say('panels.runDecisionFailed'))
    expect(decisionProblem(refused())).toBe(say('panels.runDecisionLate'))
    expect(decisionProblem(refused({ lost: true }))).toBe(say('panels.runDecisionLost'))
    expect([isRefused(refused()), isRefused(new Error('boom'))]).toEqual([true, false])
  })
})

describe('an answer that does not come', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())
  const never = new Promise<never>(() => undefined)

  it('leaves the frames to be asked for again', async () => {
    api.getRunFrames.mockReturnValue(never)
    const read = expect(readRunFrames('run_1')).rejects.toThrow()
    await vi.advanceTimersByTimeAsync(10_000)
    await read
  })

  it('does not hold undo for good', async () => {
    recordUpdate('login', { x: 0 }, { x: 50 }, true)
    holdUndo(never)
    const undone = undo()
    await vi.advanceTimersByTimeAsync(9_000)
    expect(api.updateFrame).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1_000)
    await undone
    expect(api.updateFrame).toHaveBeenCalledExactlyOnceWith('login', { x: 0 })
  })
})

describe('what was taken off the canvas', () => {
  const discard = async () => {
    const since = historyEpoch()
    const decided = await decideFrames(RUN, LEFT, { decision: 'revert' })
    recordDecided([decided!], { since })
  }

  it('is offered back in one press, with the ids it had', async () => {
    await discard()
    expect(store().notice).toMatchObject({ text: say('panels.runFrameDiscarded'), undo: true })
    await undo()
    expect(api.restoreFrameVersion.mock.calls.sort()).toEqual([
      ['button', 'button-left'],
      ['login', 'login-left'],
    ])
    expect(api.createFrame).not.toHaveBeenCalled()
    expect(ids().sort()).toEqual(['button', 'login'])
    /* the run is read as one whose frames are on the canvas */
    expect([...store().undone.run_1!].sort()).toEqual(['button', 'login'])
    expect(store().notice).toBeNull()
  })

  it('shows the page again, not the component made for it', async () => {
    await discard()
    await undo()
    expect(store().selectedId).toBe('login')
  })

  it('makes a component’s main the main again', async () => {
    await discard()
    await undo()
    expect(api.updateFrame.mock.calls).toEqual([['button', { html: canvasWith().frames[0]!.html }]])
  })

  it('goes again on redo, and comes back under another id once its history is gone', async () => {
    await discard()
    await undo()
    await redo()
    expect(api.deleteFrame.mock.calls.map(([id]) => id).sort()).toEqual(['button', 'login'])
    expect(store().undone.run_1).toEqual([])

    api.restoreFrameVersion.mockClear()
    api.createFrame.mockImplementation(async (_canvas: string, made: Partial<Frame>) => ({
      ...aFrame(`${made.name}-2`),
      ...made,
    }))
    await undo()
    expect(api.restoreFrameVersion).not.toHaveBeenCalled()
    expect(ids().sort()).toEqual(['button-2', 'login-2'])
  })

  it('comes back as a new frame when its version cannot be read', async () => {
    await discard()
    api.restoreFrameVersion.mockRejectedValue(new Error('gone'))
    api.createFrame.mockImplementation(async (_canvas: string, made: Partial<Frame>) => ({
      ...aFrame(`${made.name}-2`),
      ...made,
    }))
    await undo()
    expect(ids().sort()).toEqual(['button-2', 'login-2'])
  })

  it('is no longer offered once something else was done', async () => {
    await discard()
    deleteFrames([aFrame('other')])
    expect(store().notice).toBeNull()
  })

  it('is not offered when it changed nothing: undo would take back what was done before', async () => {
    recordUpdate('login', { x: 0 }, { x: 50 }, true)
    const frame = store().canvas!.frames[1]!
    const { html, width, height } = frame
    const answer = { run: RUN, frames: [], deleted: [], restored: [{ frame, replaced: { html, width, height } }] }
    api.decideRunFrames.mockResolvedValue(answer)
    await discard()
    expect(store().notice).toBeNull()
  })

  it('is no step of another canvas, opened before the answer', async () => {
    const work = discard()
    store().setCanvas({ ...canvasWith(), id: 'other' })
    clearHistory()
    await work
    expect(ids()).toEqual(['button', 'login'])
    expect(store().notice).toBeNull()
    await undo()
    expect(api.restoreFrameVersion).not.toHaveBeenCalled()
  })
})

describe('a page deleted by hand', () => {
  /** the deletion, and all it does behind it */
  const settled = async (work: () => void) => {
    work()
    let done!: () => void
    const over = new Promise<void>((resolve) => (done = resolve))
    trackSave(Promise.resolve().then(done))
    await over
    await vi.waitFor(() => expect(api.deleteFrame.mock.calls.length + calls().length).toBeGreaterThan(0))
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
  const page = () => store().canvas!.frames.find(({ id }) => id === 'login')!
  const waits = { run_1: { login: 'created', button: 'created' } } as const

  it('is discarded when an agent made it and nobody has decided', async () => {
    useStore.setState({ pendingFrames: waits as never })
    await settled(() => deleteFrames([page()]))
    expect(calls()).toEqual([['run_1', { decision: 'revert', force: true }]])
    expect(api.deleteFrame).not.toHaveBeenCalled()
    expect(ids()).toEqual([])
    expect(store().notice).toMatchObject({ text: say('panels.runFrameDiscarded'), undo: true })
    await undo()
    expect(ids().sort()).toEqual(['button', 'login'])
  })

  it('is only deleted once it was decided on, or when the agent changed it', async () => {
    useStore.setState({ pendingFrames: { run_1: { login: 'changed' } } as never })
    await settled(() => deleteFrames([page()]))
    expect(calls()).toEqual([])
    expect(api.deleteFrame.mock.calls).toEqual([['login']])
  })

  it('leaves its component when it is cut, to be put elsewhere', async () => {
    useStore.setState({ pendingFrames: waits as never })
    await settled(() => deleteFrames([page()], { cut: true }))
    expect(calls().map(([, call]) => call)).toEqual([
      { decision: 'keep', frameId: 'button', force: true },
      { decision: 'revert', force: true },
    ])
    expect(ids()).toEqual(['button'])
    expect(store().notice).toBeNull()
  })

  it('goes all the same when its review cannot take it', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    useStore.setState({ pendingFrames: waits as never })
    api.decideRunFrames.mockRejectedValue(new Error('network'))
    await settled(() => deleteFrames([page()]))
    await vi.waitFor(() => expect(api.deleteFrame.mock.calls).toEqual([['login']]))
    log.mockRestore()
  })

  it('is discarded once, however often the key is pressed before it is gone', async () => {
    useStore.setState({ pendingFrames: waits as never })
    await settled(() => {
      deleteFrames([page()])
      deleteFrames([page()])
    })
    expect(calls()).toHaveLength(1)
    await undo()
    await undo()
    expect(api.createFrame).not.toHaveBeenCalled()
    expect(ids().sort()).toEqual(['button', 'login'])
  })

  it('goes with the others though somebody kept it a moment before', async () => {
    const signup = aFrame('signup', { updatedAt: 150 })
    store().setCanvas(canvasWith([signup]))
    server([...LEFT, left('signup', { decision: 'kept' })])
    useStore.setState({ pendingFrames: { run_1: { ...waits.run_1, signup: 'created' } } as never })
    await settled(() => deleteFrames([page(), signup]))
    expect(calls()).toEqual([['run_1', { decision: 'revert', force: true }]])
    expect(api.deleteFrame.mock.calls).toEqual([['signup']])
  })

  it('is one undo step with what was deleted beside it', async () => {
    store().setCanvas(canvasWith([aFrame('note')]))
    useStore.setState({ pendingFrames: waits as never })
    api.createFrame.mockImplementation(async (_canvas: string, made: Partial<Frame>) => ({
      ...aFrame('note-2'),
      ...made,
    }))
    await settled(() => deleteFrames([page(), store().canvas!.frames.find(({ id }) => id === 'note')!]))
    expect(api.deleteFrame.mock.calls).toEqual([['note']])
    store().removeFrame('note')
    await undo()
    expect(ids().sort()).toEqual(['button', 'login', 'note-2'])
  })
})
