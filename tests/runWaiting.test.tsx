// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ROOM_REVIEWS_MAX,
  type Run,
  type RunEvent,
  type RunEventBody,
  type RunFrame,
  type RunState,
} from '../shared/runs'
import type { Canvas, ChatMessage } from '../shared/types'

/* What the editor offers a run that waits on a person (docs/runs.md): the
   answers to its question, the frames it left with Keep and Revert, and where
   they are found: the run's detail, the Runs tab, the chat and the cards. */

const calls = vi.hoisted(() => ({
  answerRun: vi.fn(),
  decideRunFrames: vi.fn(),
  getRunFrames: vi.fn(),
  getRun: vi.fn(),
  listRunPage: vi.fn(),
  stopRun: vi.fn(() => Promise.resolve({})),
  stopChatAsk: vi.fn(() => Promise.resolve({})),
  agentRunners: vi.fn(() => Promise.resolve({ runners: [] })),
  agentModels: vi.fn(() => Promise.resolve({ models: [] })),
}))
vi.mock('../src/lib/posthog', () => ({ posthog: { capture: vi.fn() } }))
vi.mock('../src/components/TeamAllowance', () => ({ isResidentLimit: () => false }))
vi.mock('../src/lib/localRepo', () => ({
  useLocalRepo: (select: (s: { status: Record<string, never> }) => unknown) => select({ status: {} }),
  refreshLocalRepo: vi.fn(() => Promise.resolve({ link: null, online: false, sameDevice: false })),
}))
vi.mock('../src/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/lib/api')>()
  return { ...actual, api: calls }
})

const { ApiError } = await import('../src/lib/api')
const { useStore } = await import('../src/lib/store')
const { receiveRuns } = await import('../src/lib/runSync')
const { ChatPanel } = await import('../src/components/ChatPanel')
const { RunDetail } = await import('../src/components/runs/RunDetail')
const { RunTimeline } = await import('../src/components/RunTimeline')
const { RunCardStack } = await import('../src/components/editor/RunCardStack')
const { groupRuns } = await import('../src/lib/runList')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  vi.clearAllMocks()
  calls.getRun.mockImplementation((id: string) =>
    Promise.resolve({ run: useStore.getState().runs.find((r) => r.id === id), events: [] }),
  )
  calls.listRunPage.mockResolvedValue({ runs: [], counts: { needs_me: 0, working: 0, settled: 0 } })
  open('edit')
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

function open(role: 'edit' | 'view') {
  const canvas = { id: 'c', role, pages: [{ id: 'p', name: 'Page' }], frames: [] } as unknown as Canvas
  useStore.setState({ canvas, runs: [], runEvents: {}, runEventsFloor: {}, chat: [], tasks: [], notice: null })
}

function run(state: RunState, extra: Partial<Run> = {}): Run {
  return {
    id: 'run_1',
    canvasId: 'c',
    kind: 'task',
    agent: 'Diazo',
    owner: { name: 'Ann' },
    state,
    title: 'Design a pricing page',
    taskId: 'card_1',
    frameIds: [],
    attempt: 1,
    tokensIn: 0,
    tokensOut: 0,
    createdAt: 1,
    startedAt: 1,
    ...extra,
  }
}

const events = (bodies: RunEventBody[], runId = 'run_1') =>
  bodies.map((body, i) => ({ ...body, runId, seq: i + 1, at: i }) as RunEvent)

const QUESTION = {
  id: 'q1',
  text: 'Which plan leads?',
  options: ['Monthly', 'Yearly'],
  suggested: 'Yearly',
  why: 'It sets the order.',
}
const asked = (payload: Partial<typeof QUESTION> & { id: string; text: string } = QUESTION) =>
  events([
    { type: 'text', payload: { delta: `I read the brief.\n\n${payload.text}` } },
    { type: 'question', payload },
  ])

const frame = (frameId: string, extra: Partial<RunFrame> = {}): RunFrame => ({
  frameId,
  name: frameId,
  change: 'changed',
  decision: 'pending',
  exists: true,
  editedSince: false,
  ...extra,
})

const buttons = () => [...document.querySelectorAll<HTMLButtonElement>('button')]
const button = (text: string) => buttons().find((el) => el.textContent?.trim() === text)
const labelled = (label: string) => buttons().find((el) => el.getAttribute('aria-label') === label)
const option = (text: string) => container.querySelector<HTMLButtonElement>(`[data-run-option="${text}"]`)
const press = (el: HTMLElement | null | undefined) => act(async () => el!.click())
const show = (node: React.ReactNode) => act(async () => root.render(node))
const showDetail = () => show(<RunDetail canvasId="c" runId="run_1" onBack={vi.fn()} />)
/** what the run leaves the person, above its timeline */
const attention = () => container.querySelector<HTMLElement>('[data-run-attention]')

function type(value: string) {
  const field = container.querySelector<HTMLInputElement>('[data-run-answer]')!
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, value)
  field.dispatchEvent(new Event('input', { bubbles: true }))
}

/** The run in the store as the room would have sent it. */
function hold(row: Run, list: RunEvent[] = []) {
  useStore.setState({ runs: [row], runEvents: { [row.id]: list } })
}

describe('a question', () => {
  it('says its words once, with its options and why, and answers with the one pressed', async () => {
    const waiting = run('needs_input')
    hold(waiting, asked())
    calls.answerRun.mockResolvedValue({ run: { ...waiting, state: 'queued' } })
    await showDetail()
    expect(attention()!.textContent!.split('Which plan leads?')).toHaveLength(2)
    expect(attention()!.textContent).toContain('It sets the order.')
    /* the timeline says it was asked, not the words before it a second time */
    expect(container.querySelector('[data-run-line="say"] [data-run-words]')?.textContent).toBe('I read the brief.')
    expect(option('Yearly')?.textContent).toContain('suggested')
    expect(option('Monthly')?.textContent).toBe('Monthly')

    await press(option('Monthly'))
    expect(calls.answerRun).toHaveBeenCalledWith('run_1', { option: 'Monthly' })
    /* it is at work again: nothing waits */
    expect(attention()).toBeNull()
  })

  it('takes an answer in words when it has no options', async () => {
    const waiting = run('needs_input')
    hold(waiting, asked({ id: 'q1', text: 'What should I build?' }))
    calls.answerRun.mockResolvedValue({ run: { ...waiting, state: 'queued' } })
    await showDetail()
    expect(container.querySelector('[data-run-option]')).toBeNull()
    expect(button('Answer')!.disabled).toBe(true)
    act(() => type('  A pricing page  '))
    await press(button('Answer'))
    expect(calls.answerRun).toHaveBeenCalledWith('run_1', { text: 'A pricing page' })
  })

  it('tells a late answer that the run went on, and reads where it stands', async () => {
    hold(run('needs_input'), asked())
    calls.answerRun.mockRejectedValue(
      new ApiError(409, JSON.stringify({ error: 'run is not waiting', run: run('running') })),
    )
    await showDetail()
    calls.getRun.mockClear()
    await press(option('Yearly'))
    expect(useStore.getState().notice?.text).toBe('This no longer waits for an answer.')
    expect(calls.getRun).toHaveBeenCalled()
  })

  it('can be stopped instead of answered', async () => {
    hold(run('needs_input'), asked())
    await showDetail()
    await press(button('Stop'))
    expect(calls.stopRun).toHaveBeenCalledWith('run_1')
  })

  it('is read, not answered, by a viewer', async () => {
    open('view')
    hold(run('needs_input'), asked())
    await showDetail()
    expect(container.textContent).toContain('Which plan leads?')
    expect(option('Yearly')?.disabled).toBe(true)
    expect(container.querySelector('[data-run-answer]')).toBeNull()
    expect(button('Stop')).toBeUndefined()
  })
})

describe('a review', () => {
  const left = run('needs_review', { frameIds: ['Hero', 'Pricing'] })
  const both = [frame('Hero'), frame('Pricing', { change: 'created' })]

  it('keeps or reverts each frame, and both at once', async () => {
    hold(left)
    calls.getRunFrames.mockResolvedValue({ run: left, frames: both })
    await showDetail()
    expect(container.querySelectorAll('[data-run-frame="pending"]')).toHaveLength(2)

    const decided = [frame('Hero', { decision: 'kept', decidedBy: 'Ann' }), both[1]!]
    calls.decideRunFrames.mockResolvedValue({ run: left, frames: decided, restored: [], deleted: [] })
    await press(labelled('Keep Hero'))
    expect(calls.decideRunFrames).toHaveBeenLastCalledWith('run_1', { decision: 'keep', frameId: 'Hero', force: false })
    expect(container.querySelectorAll('[data-run-frame="kept"]')).toHaveLength(1)
    expect(labelled('Keep Hero')).toBeUndefined()
    /* one left: its own buttons are enough */
    expect(container.querySelector('[data-run-keep-all]')).toBeNull()

    await press(labelled('Revert Pricing'))
    expect(calls.decideRunFrames).toHaveBeenLastCalledWith('run_1', {
      decision: 'revert',
      frameId: 'Pricing',
      force: false,
    })
  })

  it('decides on all of them at once', async () => {
    hold(left)
    calls.getRunFrames.mockResolvedValue({ run: left, frames: both })
    const settled = run('done', { frameIds: left.frameIds, outcome: 'kept' })
    calls.decideRunFrames.mockResolvedValue({ run: settled, frames: both, restored: [], deleted: [] })
    await showDetail()
    expect(container.querySelector('[data-run-revert-all]')).not.toBeNull()
    await press(container.querySelector<HTMLButtonElement>('[data-run-keep-all]'))
    expect(calls.decideRunFrames).toHaveBeenCalledWith('run_1', { decision: 'keep', force: false })
    /* decided: the frames say what became of them, with nothing left to press */
    expect(container.querySelector('[data-run-keep-all]')).toBeNull()
    expect(container.querySelector('[data-run-standing]')?.textContent).toBe('Done')
  })

  it('asks before it throws away edits made since', async () => {
    hold(left)
    calls.getRunFrames.mockResolvedValue({ run: left, frames: both })
    calls.decideRunFrames.mockRejectedValueOnce(
      new ApiError(409, JSON.stringify({ conflicts: [{ frameId: 'Hero', name: 'Hero' }] })),
    )
    calls.decideRunFrames.mockResolvedValueOnce({ run: left, frames: both, restored: [], deleted: [] })
    await showDetail()
    await press(labelled('Revert Hero'))
    expect(document.body.textContent).toContain('Hero changed after the agent finished.')
    await press(button('Revert anyway'))
    expect(calls.decideRunFrames).toHaveBeenLastCalledWith('run_1', {
      decision: 'revert',
      frameId: 'Hero',
      force: true,
    })
  })

  it('offers a stopped run only the way back', async () => {
    const onDecide = vi.fn()
    await show(<RunTimeline run={run('stopped')} events={[]} now={2} frames={both} onDecide={onDecide} />)
    expect(button('Keep')).toBeUndefined()
    expect(container.querySelector('[data-run-keep-all]')).toBeNull()
    await press(labelled('Revert Hero'))
    expect(onDecide).toHaveBeenCalledWith('revert', 'Hero')
  })

  it('shows a reader the decisions without the buttons', async () => {
    await show(<RunTimeline run={run('done', { outcome: 'mixed' })} events={[]} now={2} frames={both} />)
    expect(container.querySelectorAll('[data-run-frame]')).toHaveLength(2)
    expect(button('Revert')).toBeUndefined()
  })
})

describe('where they are found', () => {
  it('lists questions before reviews in the Runs tab, the oldest question and the newest review on top', () => {
    const review = (n: number) => run('needs_review', { id: `review_${n}`, createdAt: n })
    const ask = (n: number) => run('needs_input', { id: `ask_${n}`, createdAt: n })
    const rows = [ask(9), review(3), review(2), review(1), ask(0)]
    expect(groupRuns(rows).needs.map((r) => r.id)).toEqual(['ask_0', 'ask_9', 'review_3', 'review_2', 'review_1'])
  })

  it('keeps an answered ask in the chat until its frames are decided on', async () => {
    const ask: ChatMessage = {
      id: 'm1',
      canvasId: 'c',
      from: 'Ann',
      text: 'Tighten the hero',
      at: 1,
      forAgent: true,
      answeredAt: 2,
    }
    const left = run('needs_review', { kind: 'chat', taskId: undefined, chatMessageId: 'm1', frameIds: ['Hero'] })
    hold(left)
    useStore.setState({ chat: [ask] })
    calls.getRunFrames.mockResolvedValue({ run: left, frames: [frame('Hero')] })
    await show(<ChatPanel canvasId="c" />)
    expect(container.querySelector('[data-chat-run] [data-run-frame="pending"]')).not.toBeNull()
  })

  it('names a run that asks and one to review on the canvas, before work in progress', async () => {
    useStore.setState({
      runs: [
        run('needs_review', { id: 'left', taskId: 'c', createdAt: 3 }),
        run('running', { id: 'works', taskId: 'b', createdAt: 2 }),
        run('needs_input', { id: 'asks', taskId: 'a', createdAt: 1 }),
      ],
    })
    await show(<RunCardStack canvasId="c" hidden={false} onOpenAsk={vi.fn()} />)
    const cards = [...container.querySelectorAll<HTMLElement>('[data-run-card]')]
    expect(cards.map((el) => [el.dataset.runId, el.dataset.runCard])).toEqual([
      ['asks', 'needs_input'],
      ['left', 'needs_review'],
    ])
    expect(button('Answer')).toBeDefined()
    expect(button('Review')).toBeDefined()
    expect(container.querySelector('[data-runs-more]')?.textContent).toBe('1 more')
  })

  it('reads the reviews a full room left out', async () => {
    const row = (n: number) => run('needs_review', { id: `r${n}`, taskId: `t${n}`, createdAt: n })
    const inRoom = Array.from({ length: ROOM_REVIEWS_MAX }, (_, n) => row(n + 2))
    calls.listRunPage.mockResolvedValue({ runs: [...inRoom, row(1)] })
    receiveRuns('c', inRoom)
    await vi.waitFor(() => expect(useStore.getState().runs.map((r) => r.id)).toContain('r1'))
    calls.listRunPage.mockClear()
    receiveRuns('c', inRoom.slice(1))
    expect(calls.listRunPage).not.toHaveBeenCalled()
  })
})
