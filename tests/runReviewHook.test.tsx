// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RunEvent, RunFrame } from '../shared/runs'
import type { RunReview } from '../src/hooks/use-run-review'
import { translateIn } from '../src/lib/i18n'
import { aCanvas, aFrame, aRun, eventsOf } from './askRows'

/* When the frames of a review are read, and read again: somebody writes over
   one, somebody decides first, an old answer comes after a newer one. */

const api = vi.hoisted(() => ({ getRunFrames: vi.fn(), decideRunFrames: vi.fn(), updateFrame: vi.fn() }))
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
const { useRunReview } = await import('../src/hooks/use-run-review')
const { clearHistory, undo } = await import('../src/lib/history')
const { useStore } = await import('../src/lib/store')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const RUN = aRun('needs_review', { frameIds: ['login'] })
const login = (extra: Partial<RunFrame> = {}): RunFrame[] => [
  {
    frameId: 'login',
    name: 'Login',
    change: 'changed',
    decision: 'pending',
    exists: true,
    editedSince: false,
    ...extra,
  },
]
const reads = (frames: RunFrame[]) => ({ run: RUN, frames })
const store = () => useStore.getState()

let container: HTMLDivElement
let root: Root
let review: RunReview

function Probe({ events }: { events: readonly RunEvent[] }) {
  review = useRunReview(RUN, events)
  return null
}
const show = (events: readonly RunEvent[] = []) => act(async () => root.render(<Probe events={events} />))

beforeEach(() => {
  vi.resetAllMocks()
  clearHistory()
  useStore.setState({ runs: [RUN], pendingFrames: {}, undone: {}, notice: null } as never)
  store().setCanvas(aCanvas('edit', { frames: [aFrame('login', { updatedAt: 1 }), aFrame('other', { updatedAt: 1 })] }))
  api.getRunFrames.mockResolvedValue(reads(login()))
  api.updateFrame.mockImplementation(async (id: string, patch: object) => ({ ...aFrame(id), ...patch }))
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.useRealTimers()
})

describe('the frames of a review', () => {
  it('are read again once somebody has written over one', async () => {
    vi.useFakeTimers()
    await show()
    const write = (id: string, updatedAt: number) => act(async () => store().upsertFrame(aFrame(id, { updatedAt })))
    const wait = () => act(async () => void (await vi.advanceTimersByTimeAsync(1000)))
    api.getRunFrames.mockResolvedValue(reads(login({ editedSince: true })))
    await write('other', 2)
    await wait()
    expect(api.getRunFrames).toHaveBeenCalledTimes(1)
    /* once for a whole gesture */
    await write('login', 2)
    await write('login', 3)
    await wait()
    expect(api.getRunFrames).toHaveBeenCalledTimes(2)
    expect(review.frames[0]!.editedSince).toBe(true)
  })

  it('are read again when somebody else decided first, and it is said', async () => {
    await show()
    api.decideRunFrames.mockRejectedValue(new (ApiError as unknown as new (...a: unknown[]) => Error)(409, {}))
    api.getRunFrames.mockResolvedValue(reads(login({ decision: 'kept', decidedBy: 'Ben' })))
    await act(async () => review.decide('revert'))
    expect(review.frames[0]!.decidedBy).toBe('Ben')
    expect(store().notice?.text).toBe(translateIn('en', 'panels.runDecisionLate'))
    expect([review.busy, review.problem]).toEqual([false, undefined])
  })

  it('stay as they were read last, whichever answer comes last', async () => {
    const answers: ((frames: RunFrame[]) => void)[] = []
    api.getRunFrames.mockImplementation(
      () => new Promise((resolve) => answers.push((frames) => resolve(reads(frames)))),
    )
    await show()
    /* the room tells a decision before the first answer is here */
    const payload = { frameId: 'login', name: 'Login', decision: 'keep', by: 'Ben' } as const
    await show(eventsOf([{ type: 'review_decision', payload }]))
    expect(answers).toHaveLength(2)
    await act(async () => answers[1]!(login({ decision: 'kept' })))
    await act(async () => answers[0]!(login()))
    expect(review.frames[0]!.decision).toBe('kept')
  })
})

describe('undo pressed right after a decision', () => {
  it('waits for the answer, and takes that decision back', async () => {
    let answer!: (value: unknown) => void
    api.decideRunFrames.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    await show()
    await act(async () => review.decide('revert'))
    const undone = undo()
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)))
    expect(api.updateFrame).not.toHaveBeenCalled()
    const { width, height } = aFrame('login')
    const restored = [{ frame: aFrame('login'), replaced: { html: '<p>by the agent</p>', width, height } }]
    await act(async () => {
      answer({ ...reads(login({ decision: 'reverted' })), restored, deleted: [] })
      await undone
    })
    expect(api.updateFrame).toHaveBeenCalledExactlyOnceWith('login', { html: '<p>by the agent</p>' })
  })
})
