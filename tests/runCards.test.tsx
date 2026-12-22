// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Run, RunEvent, RunState } from '../shared/runs'
import type { AgentTask, Canvas } from '../shared/types'

/* The cards above the bar (docs/design/abyss.md): which runs have one, in what
   order, for how long, and what each lets a person do. */

const calls = vi.hoisted(() => ({
  listRunPage: vi.fn(),
  stopRun: vi.fn(() => Promise.resolve({})),
  stopTask: vi.fn(() => Promise.resolve({})),
  retryCard: vi.fn(() => Promise.resolve({})),
}))
vi.mock('../src/lib/posthog', () => ({ posthog: { capture: vi.fn() } }))
vi.mock('../src/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/lib/api')>()
  return { ...actual, api: { ...actual.api, ...calls } }
})

const { ApiError } = await import('../src/lib/api')
const { useStore } = await import('../src/lib/store')
const { RunCards, CARD_LEAVES_MS, CARD_STAYS_MS } = await import('../src/lib/runCards')
const { RunCardStack } = await import('../src/components/editor/RunCardStack')
const { runsPlace, closeRun } = await import('../src/lib/runsView')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const run = (id: string, state: RunState, createdAt = 1, extra: Partial<Run> = {}): Run => ({
  id,
  canvasId: 'c',
  kind: 'task',
  agent: 'Diazo',
  owner: { name: 'Ann' },
  state,
  title: `Title of ${id}`,
  taskId: `card_${id}`,
  frameIds: [],
  attempt: 1,
  tokensIn: 0,
  tokensOut: 0,
  createdAt,
  startedAt: createdAt,
  ...extra,
})

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(1_000_000)
  vi.clearAllMocks()
  calls.listRunPage.mockResolvedValue({ runs: [], counts: { needs_me: 0, working: 0, settled: 0 } })
})
afterEach(() => vi.useRealTimers())

describe('which runs have a card', () => {
  const order = (cards: InstanceType<typeof RunCards>) => cards.getSnapshot().map((card) => card.run.id)

  it('puts questions first, the oldest on top, then reviews, work, the queue, then what ended', () => {
    const cards = new RunCards()
    const open = [
      run('q2', 'queued', 9),
      run('q1', 'queued', 8),
      run('w', 'running', 7),
      run('r1', 'needs_review', 5),
      run('r2', 'needs_review', 6),
      run('a2', 'needs_input', 4),
      run('a1', 'needs_input', 3),
      run('will fail', 'running', 2),
      run('will end', 'running', 1),
    ]
    cards.hear(open, { all: true })
    cards.hear([run('will end', 'done', 1, { endedAt: 20 }), run('will fail', 'failed', 2, { endedAt: 10 })])
    expect(order(cards)).toEqual(['a1', 'a2', 'r2', 'r1', 'w', 'q1', 'q2', 'will fail', 'will end'])
  })

  it('never brings back what had ended before the page opened', () => {
    const cards = new RunCards()
    cards.hear([run('d', 'done'), run('f', 'failed'), run('s', 'stopped')], { all: true })
    expect(cards.getSnapshot()).toHaveLength(0)
  })

  it('lets a done and a stopped one go after 8 s, and keeps a failed one', () => {
    const cards = new RunCards()
    cards.hear([run('d', 'running'), run('s', 'running'), run('f', 'running')])
    cards.hear([run('d', 'done'), run('s', 'stopped'), run('f', 'failed')])
    vi.advanceTimersByTime(CARD_STAYS_MS - 1)
    expect(cards.getSnapshot()).toHaveLength(3)
    vi.advanceTimersByTime(1)
    expect(cards.getSnapshot().filter((card) => card.leaving)).toHaveLength(2)
    vi.advanceTimersByTime(CARD_LEAVES_MS)
    expect(order(cards)).toEqual(['f'])
    vi.advanceTimersByTime(3_600_000)
    expect(order(cards)).toEqual(['f'])
    cards.dismiss('f')
    expect(cards.getSnapshot()).toHaveLength(0)
  })

  it('holds the clock while someone looks at it, and goes on from there', () => {
    const cards = new RunCards()
    cards.hear([run('d', 'running')])
    cards.hear([run('d', 'done')])
    vi.advanceTimersByTime(5000)
    cards.hold('looked at', true)
    vi.advanceTimersByTime(60_000)
    expect(order(cards)).toEqual(['d'])
    cards.hold('looked at', false)
    vi.advanceTimersByTime(2999)
    expect(cards.getSnapshot()[0]!.leaving).toBe(false)
    vi.advanceTimersByTime(1 + CARD_LEAVES_MS)
    expect(cards.getSnapshot()).toHaveLength(0)
  })

  it('turns a failed card back into work on a retry, and forgets a run the room no longer lists', () => {
    const cards = new RunCards()
    cards.hear([run('a', 'running'), run('b', 'running')], { all: true })
    cards.hear([run('a', 'failed')])
    cards.hear([run('a', 'queued', 1, { attempt: 2 })])
    expect(
      cards
        .getSnapshot()
        .map((card) => card.run.state)
        .sort(),
    ).toEqual(['queued', 'running'])
    cards.hear([run('a', 'queued', 1, { attempt: 2 })], { all: true })
    expect(order(cards)).toEqual(['a'])
  })
})

describe('the stack', () => {
  let container: HTMLDivElement
  let root: Root
  const onOpenAsk = vi.fn()
  const show = (hidden = false) =>
    act(async () => root.render(<RunCardStack canvasId="c" hidden={hidden} onOpenAsk={onOpenAsk} />))
  const hear = (row: Run) => act(async () => useStore.getState().upsertRun(row))
  const card = (state: RunState) => container.querySelector<HTMLElement>(`[data-run-card="${state}"]`)
  const meta = (state: RunState) => card(state)!.querySelector('[data-run-card-meta]')!.getAttribute('title')
  const action = (state: RunState) => card(state)!.querySelector<HTMLButtonElement>('[data-run-card-action]')
  const bar = () => container.querySelector<HTMLElement>('[data-run-progress]')
  const press = (el: HTMLElement | null | undefined) => act(async () => el!.click())

  function open(role: 'edit' | 'view' = 'edit') {
    const canvas = {
      id: 'c',
      role,
      pages: [{ id: 'p', name: 'Page' }],
      frames: [{ id: 'f1', name: 'Pricing', x: 0, y: 0, width: 10, height: 10 }],
    } as unknown as Canvas
    useStore.setState({
      canvas,
      runs: [],
      runHeard: null,
      runEvents: {},
      runEventsFloor: {},
      tasks: [],
      notice: null,
      limitWall: false,
    })
  }

  beforeEach(() => {
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    closeRun('c')
    open()
  })
  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  it('shows no number for an agent that said no steps, whatever its card says', async () => {
    useStore.setState({
      tasks: [{ id: 'card_w', pipeline: ['designer', 'reviewer', 'polish'], stage: 1 } as unknown as AgentTask],
    })
    await show()
    await hear(run('w', 'running', 1_000_000 - 42_000))
    expect(meta('running')).toBe('Diazo · 0:42')
    expect(bar()).toBeNull()
  })

  it('says each state in its words, with its one action', async () => {
    await show()
    const at = 1_000_000 - 42_000
    const progress = { index: 2, total: 3, label: 'Pricing table' }
    await hear(run('w', 'running', at, { progress }))
    expect(meta('running')).toBe('Diazo · step 2 of 3 · 0:42')
    expect(action('running')!.textContent).toBe('Stop')
    expect(bar()!.style.transform).toBe(`scaleX(${2 / 3})`)

    /* it keeps its steps while it waits, but is on none */
    await hear(run('w', 'needs_input', at, { progress }))
    expect(card('needs_input')!.textContent).not.toMatch(/\d of \d/)
    expect(bar()).toBeNull()
    expect(action('needs_input')!.textContent).toBe('Answer')
    await hear(run('w', 'needs_review', at, { endedAt: 1_000_000 - 120_000, agent: 'Claude Code' }))
    expect(meta('needs_review')).toBe('Claude Code for Ann · 2m ago')
    expect(action('needs_review')!.textContent).toBe('Review')
    await hear(run('w', 'done', at, { endedAt: at + 72_000, outcome: 'kept' }))
    expect(meta('done')).toBe('Diazo · kept · 1:12')
    expect(action('done')).toBeNull()
    expect(card('done')!.querySelector('[data-run-dismiss]')).not.toBeNull()

    await hear(run('w', 'queued', at, { startedAt: undefined }))
    expect(action('queued')!.textContent).toBe('Cancel')
    await hear(run('w', 'failed', at, { endedAt: at + 182_000, error: 'lost its session', agent: 'Codex' }))
    expect(meta('failed')).toBe('Codex · lost its session · 3:02')
    expect(action('failed')!.textContent).toBe('Retry')
    await press(card('failed')!.querySelector<HTMLElement>('[data-run-dismiss]'))
    expect(card('failed')).toBeNull()
  })

  it('names who stopped it when the room said so, and Open shows what it did', async () => {
    await show()
    await hear(run('s', 'running'))
    const stop = { runId: 's', seq: 1, at: 5, type: 'state', payload: { from: 'running', to: 'stopped', by: 'Alex' } }
    act(() => useStore.setState({ runEvents: { s: [stop as RunEvent] } }))
    await hear(run('s', 'stopped', 1, { endedAt: 20_001 }))
    expect(meta('stopped')).toBe('Diazo · Stopped by Alex · 0:20')
    await press(action('stopped'))
    expect(runsPlace('c').runId).toBe('s')
    expect(onOpenAsk).toHaveBeenCalledWith('tasks')
  })

  it('shows two, then "n more", which opens the list and not a run left open', async () => {
    await show()
    for (const id of ['a', 'b', 'd', 'e']) await hear(run(id, 'running', 2))
    expect(container.querySelectorAll('[data-run-card]')).toHaveLength(2)
    const more = container.querySelector<HTMLElement>('[data-runs-more]')!
    expect(more.textContent).toBe('2 more')
    await press(more)
    expect(onOpenAsk).toHaveBeenCalledWith('tasks')
    expect(runsPlace('c').runId).toBeUndefined()
  })

  it('opens the detail at the question, and the chat for a plan', async () => {
    await show()
    await hear(run('q', 'needs_input'))
    await press(action('needs_input'))
    expect(runsPlace('c')).toMatchObject({ runId: 'q', toAnswer: true })
    const plan = { runId: 'q', seq: 1, at: 5, type: 'plan', payload: { id: 'p1', summary: 'Three', screens: [] } }
    act(() => useStore.setState({ runEvents: { q: [plan as unknown as RunEvent] } }))
    await press(action('needs_input'))
    expect(onOpenAsk).toHaveBeenLastCalledWith('chat')
  })

  it('keeps its count behind Ask: a done card does not come back once its time is over', async () => {
    await show()
    await hear(run('d', 'running'))
    await show(true)
    expect(container.querySelector('[data-run-cards]')).toBeNull()
    await hear(run('d', 'done'))
    await hear(run('f', 'running'))
    await hear(run('f', 'failed'))
    await act(async () => vi.advanceTimersByTime(CARD_STAYS_MS + CARD_LEAVES_MS))
    await show(false)
    expect([...container.querySelectorAll('[data-run-card]')].map((el) => el.getAttribute('data-run-id'))).toEqual([
      'f',
    ])
  })

  describe('lets a done card go', () => {
    const pointer = (el: Element, type: 'pointerover' | 'pointerout') =>
      act(async () => void el.dispatchEvent(new PointerEvent(type, { bubbles: true, relatedTarget: document.body })))
    const stack = () => container.querySelector('[data-run-cards]')!
    const ends = async (id: string) => {
      await hear(run(id, 'running'))
      await hear(run(id, 'done'))
      await act(async () => vi.advanceTimersByTime(CARD_STAYS_MS + CARD_LEAVES_MS))
    }

    it('after Ask opened from the stack, under the pointer and the focus', async () => {
      await show()
      await hear(run('q', 'needs_input'))
      await pointer(stack(), 'pointerover')
      act(() => action('needs_input')!.focus())
      await press(action('needs_input'))
      /* the section goes, and no leave and no blur come with it */
      await show(true)
      await show(false)
      await ends('d')
      expect(card('done')).toBeNull()
    })

    it('after the last card went under the pointer', async () => {
      await show()
      await hear(run('f', 'running'))
      await hear(run('f', 'failed'))
      await pointer(stack(), 'pointerover')
      act(() => useStore.setState({ runs: [] }))
      await press(card('failed')!.querySelector<HTMLElement>('[data-run-dismiss]'))
      expect(stack()).toBeNull()
      await ends('d')
      expect(card('done')).toBeNull()
    })

    it('after the button that had the focus went with its state', async () => {
      await show()
      await hear(run('w', 'running'))
      act(() => action('running')!.focus())
      await hear(run('w', 'done'))
      expect(document.activeElement).toBe(document.body)
      await act(async () => vi.advanceTimersByTime(CARD_STAYS_MS + CARD_LEAVES_MS))
      expect(card('done')).toBeNull()
    })

    it('but not while the pointer or the keyboard is on the stack', async () => {
      await show()
      await hear(run('w', 'running'))
      await pointer(stack(), 'pointerover')
      await ends('d')
      expect(card('done')).not.toBeNull()
      await pointer(stack(), 'pointerout')
      act(() => action('running')!.focus())
      await act(async () => vi.advanceTimersByTime(80_000))
      expect(card('done')).not.toBeNull()
      act(() => action('running')!.blur())
      await act(async () => vi.advanceTimersByTime(CARD_STAYS_MS))
      await act(async () => vi.advanceTimersByTime(CARD_LEAVES_MS))
      expect(card('done')).toBeNull()
    })
  })

  it('says in words why a Stop or a Retry failed', async () => {
    const notice = () => useStore.getState().notice
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await show()
    await hear(run('w', 'running'))
    calls.stopRun.mockRejectedValueOnce(new ApiError(409, JSON.stringify({ error: 'This run already ended' })))
    await press(action('running'))
    expect(notice()?.text).toBe('This run already ended')
    calls.stopRun.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await press(action('running'))
    expect(notice()?.text).toBe('That did not work. Try again.')
    /* the free tier has its own wall */
    act(() => useStore.setState({ notice: null }))
    await hear(run('w', 'failed'))
    calls.retryCard.mockRejectedValueOnce(new ApiError(403, JSON.stringify({ error: 'resident_limit' })))
    await press(action('failed'))
    expect(notice()).toBeNull()
    expect(useStore.getState().limitWall).toBe(true)
  })

  it('gives a viewer the cards without a button that would be refused', async () => {
    open('view')
    await show()
    await hear(run('a', 'running'))
    await hear(run('b', 'needs_review'))
    await hear(run('d', 'queued'))
    expect(container.querySelectorAll('[data-run-card]')).toHaveLength(2)
    expect(container.querySelector('[data-run-card-action]')).toBeNull()
    expect(container.querySelector('[data-runs-more]')).toBeNull()
    expect(container.textContent).toContain('1 more')
  })
})
