// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { filterOf, type ListedRun, type RunListQuery } from '../shared/runList'
import type { Run, RunEvent, RunState } from '../shared/runs'
import type { Canvas } from '../shared/types'

/* The Runs tab as a person uses it: narrow it, open a run, act on it, come
   back to where they were (src/components/runs). */

const calls = vi.hoisted(() => ({
  listRunPage: vi.fn(),
  getRun: vi.fn(),
  getRunFrames: vi.fn(() => Promise.resolve({ frames: [] })),
  stopRun: vi.fn(() => Promise.resolve({})),
  retryCard: vi.fn(() => Promise.resolve({})),
  setCardRoute: vi.fn(),
}))
vi.mock('../src/lib/posthog', () => ({ posthog: { capture: vi.fn() } }))
vi.mock('../src/components/PromptBar', () => ({ PromptBar: () => <div data-prompt-bar="" /> }))
vi.mock('../src/components/DuelCards', () => ({ DuelCards: () => null }))
vi.mock('../src/lib/workspaceName', () => ({ useWorkspaceName: () => 'Studio Demo' }))
vi.mock('../src/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/lib/api')>()
  return { ...actual, api: { ...actual.api, ...calls } }
})

const { ApiError } = await import('../src/lib/api')
const { useStore } = await import('../src/lib/store')
const { RunsPanel } = await import('../src/components/runs/RunsPanel')
const { RunsDot } = await import('../src/components/runs/RunsDot')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLDivElement
let root: Root
let rows: ListedRun[]
/* a list is kept per canvas for as long as the page lives: each case has its own */
let canvasId = 'c0'
let cases = 0

const NOW = new Date(2026, 11, 21, 15).getTime()
const row = (id: string, state: RunState, minutesAgo: number, extra: Partial<ListedRun> = {}): ListedRun => ({
  id,
  canvasId,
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
  createdAt: NOW - minutesAgo * 60_000,
  startedAt: NOW - minutesAgo * 60_000,
  ...(filterOf(state) === 'settled' ? { endedAt: NOW - minutesAgo * 60_000 + 48_000 } : {}),
  ...extra,
})

beforeEach(async () => {
  canvasId = `c${++cases}`
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
  vi.setSystemTime(NOW)
  vi.clearAllMocks()
  calls.listRunPage.mockImplementation((_id: string, { filter, agent }: RunListQuery) => {
    const mine = rows.filter((run) => !agent || run.agent === agent)
    const count = (f: string) => mine.filter((run) => filterOf(run.state) === f).length
    return Promise.resolve({
      runs: mine.filter((run) => !filter || filterOf(run.state) === filter).sort((a, b) => b.createdAt - a.createdAt),
      counts: { needs_me: count('needs_me'), working: count('working'), settled: count('settled') },
      totals: { runs: 3, costUsd: 9.99 },
    })
  })
  calls.getRun.mockImplementation((id: string) =>
    Promise.resolve({ run: rows.find((run) => run.id === id), events: [opened(id)] }),
  )
  rows = [
    row('ask', 'needs_input', 4),
    row('works', 'running', 1, { agent: 'Codex', costUsd: 0.05 }),
    row('waits', 'queued', 0, { startedAt: undefined, queuePosition: 1 }),
    row('kept', 'done', 60, { costUsd: 0.38, tokensIn: 41_200, tokensOut: 6800, effort: 'high', model: 'x/model' }),
    row('broke', 'failed', 60 * 26, { agent: 'Codex', error: 'lost its session' }),
  ]
  open('edit')
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.useRealTimers()
})

function open(role: 'edit' | 'view') {
  const canvas = { id: canvasId, role, pages: [{ id: 'p', name: 'Page' }], frames: [] } as unknown as Canvas
  useStore.setState({ canvas, runs: [], runHeard: null, runEvents: {}, runEventsFloor: {}, tasks: [], notice: null })
}
const opened = (runId: string) =>
  ({ runId, seq: 1, at: NOW, type: 'state', payload: { from: null, to: 'queued' } }) as RunEvent

const $ = <T extends HTMLElement = HTMLElement>(selector: string) => container.querySelector<T>(selector)
const listed = () => [...container.querySelectorAll<HTMLElement>('[data-run-row]')].map((el) => el.dataset.runRow)
const press = (el: HTMLElement | null) => act(async () => el!.click())
const show = () =>
  act(async () =>
    root.render(
      <>
        <RunsDot canvasId={canvasId} />
        <RunsPanel canvasId={canvasId} />
      </>,
    ),
  )
const hear = (run: Run) => act(async () => useStore.getState().upsertRun(run))
const detail = async (id: string) => {
  await show()
  await press($(`[data-run-row="${id}"]`))
}

describe('the list', () => {
  it('groups what needs a person, what works, then the days, with the server’s counts', async () => {
    await show()
    const groups = [...container.querySelectorAll('[data-run-group]')].map((el) => el.getAttribute('aria-label'))
    expect(groups).toEqual(['Needs you', 'Working', 'Earlier today', 'Yesterday'])
    expect(listed()).toEqual(['ask', 'works', 'waits', 'kept', 'broke'])
    const counts = [...container.querySelectorAll('[data-run-count]')].map((el) => el.textContent)
    expect(counts).toEqual(['5', '1', '2', '2'])
    expect($('[data-run-row="waits"]')!.textContent).toContain('next in line')
    expect($('[data-run-row="broke"]')!.textContent).toContain('lost its session')
    expect($('[data-runs-foot]')!.textContent).toBe('3 runs today·Studio Demo')
  })

  it('never shows what a run cost', async () => {
    await show()
    expect(container.textContent).not.toMatch(/\$|cost/i)
  })

  it('narrows to a filter, and says so when it holds nothing', async () => {
    await show()
    await press($('[data-run-filter="working"]'))
    expect(listed()).toEqual(['works', 'waits'])
    rows = rows.filter((run) => run.state !== 'needs_input')
    await press($('[data-run-filter="needs_me"]'))
    await vi.waitFor(() => expect($('[data-runs-empty]')).not.toBeNull())
  })

  it('moves a run, the counts and the tab’s dot as the room tells, without a reload', async () => {
    rows = [row('a', 'queued', 0, { startedAt: undefined, queuePosition: 1 })]
    await show()
    expect($('[data-runs-dot]')!.dataset.runsDot).toBe('off')
    for (const state of ['running', 'needs_review', 'done'] as const) {
      rows = [row('a', state, 0)]
      await hear(rows[0]!)
      expect($('[data-run-row="a"]')!.dataset.runState).toBe(state)
      expect($('[data-runs-dot]')!.dataset.runsDot).toBe(state === 'needs_review' ? 'on' : 'off')
    }
  })

  it('teaches with nothing to list, and offers to try again when it could not be read', async () => {
    rows = []
    await show()
    expect($('[data-runs-empty]')).not.toBeNull()
    act(() => root.unmount())

    vi.spyOn(console, 'error').mockImplementation(() => {})
    canvasId = `c${++cases}`
    open('edit')
    root = createRoot(container)
    calls.listRunPage.mockRejectedValueOnce(new Error('down'))
    await show()
    expect($('[data-runs-failed]')).not.toBeNull()
    rows = [row('a', 'done', 1)]
    await press($('[data-runs-failed] button'))
    expect(listed()).toEqual(['a'])
  })
})

describe('one run', () => {
  it('opens in the list’s place and gives the filter and the focus back', async () => {
    await show()
    await press($('[data-run-filter="settled"]'))
    await press($('[data-run-row="broke"]'))
    expect($('[data-run-detail]')!.dataset.runDetail).toBe('failed')
    expect(document.activeElement).toBe($('[data-run-back]'))
    await act(async () => {
      $('[data-run-back]')!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      )
    })
    expect($('[data-run-detail]')).toBeNull()
    expect(document.activeElement).toBe($('[data-run-row="broke"]'))
    expect($('[data-run-filter="settled"]')!.dataset.state).toBe('on')
    expect(listed()).toEqual(['kept', 'broke'])
  })

  it('says what it took: the cost to an editor only, and nothing nobody gave', async () => {
    await detail('kept')
    expect($('[data-run-figures]')!.textContent).toBe(
      'Modelx/modelDuration0:48Tokens41k in · 6.8k outCost$0.380EffortHigh',
    )
    act(() => root.unmount())
    open('view')
    root = createRoot(container)
    await detail('kept')
    expect($('[data-run-figures]')!.textContent).not.toMatch(/Cost|\$/)
    expect($('[data-prompt-bar]')).toBeNull()
  })

  it('leaves out an outside agent’s model, tokens and effort', async () => {
    await detail('broke')
    expect($('[data-run-figures]')!.textContent).toBe('Duration0:48')
  })

  it('says at the top why it failed, and that no step was kept', async () => {
    calls.getRun.mockImplementation((id: string) =>
      Promise.resolve({ run: rows.find((run) => run.id === id), events: [] }),
    )
    await detail('broke')
    expect($('[data-run-why]')!.textContent).toBe('lost its session')
    expect($('[data-run-story]')!.textContent).toBe('No steps were recorded for this run.')
  })

  it('offers what its state allows, and a viewer nothing', async () => {
    const offered = async (id: string) => {
      await press($('[data-run-back]'))
      await press($(`[data-run-row="${id}"]`))
      return ['stop', 'retry', 'route'].filter((name) => $(`[data-run-${name}]`))
    }
    await detail('kept')
    expect(await offered('works')).toEqual(['stop'])
    expect($('[data-run-stop]')!.textContent).toBe('Stop')
    expect(await offered('waits')).toEqual(['stop', 'route'])
    expect($('[data-run-stop]')!.textContent).toBe('Cancel')
    expect(await offered('broke')).toEqual(['retry'])
    await press($('[data-run-retry]'))
    expect(calls.retryCard).toHaveBeenCalledWith(canvasId, 'card_broke')
    act(() => open('view'))
    expect(await offered('works')).toEqual([])
  })

  it('leaves a waiting card for an outside agent, and says who took it when it is too late', async () => {
    await detail('waits')
    const choose = async (words: string) => {
      const trigger = $('[data-run-route]')!
      await act(async () => {
        trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
      })
      const items = [...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')]
      await press(items.find((el) => el.textContent!.includes(words)) ?? null)
    }
    calls.setCardRoute.mockResolvedValueOnce({})
    await choose('Codex')
    expect(calls.setCardRoute).toHaveBeenCalledWith(canvasId, 'card_waits', { to: 'outside', agent: 'Codex' })
    calls.setCardRoute.mockRejectedValueOnce(
      new ApiError(409, JSON.stringify({ error: 'Claude Code already took this card' })),
    )
    await choose('Any outside agent')
    expect($('[data-run-problem]')!.textContent).toBe('Claude Code already took this card')
  })

  it('follows the run while it is open', async () => {
    await detail('works')
    const step = {
      runId: 'works',
      seq: 2,
      at: NOW,
      type: 'step_start',
      payload: { stepId: 's', tool: 'edit_frame_html', summary: 'Edit Pricing' },
    } as RunEvent
    await act(async () => useStore.getState().addRunEvents('works', [opened('works'), step]))
    expect($('[data-run-story]')!.textContent).toContain('Edit Pricing')
    expect($('[data-run-live]')).not.toBeNull()
    await hear({ ...rows[1]!, state: 'done', endedAt: NOW })
    expect($('[data-run-detail]')!.dataset.runDetail).toBe('done')
    expect($('[data-run-stop]')).toBeNull()
  })

  it('says which of its own steps the agent is on, on its row and once open', async () => {
    const steps = ['Header', 'Pricing table', 'Check on a phone']
    const on = (index: number) =>
      hear({ ...rows[1]!, progress: { index, total: steps.length, label: steps[index - 1]! } })
    await show()
    expect(container.textContent).not.toMatch(/\d of \d/)
    await on(1)
    expect($('[data-run-row="works"]')!.textContent).toContain('Working · 1 of 3')
    await detail('works')
    await on(2)
    expect($('[data-run-standing]')!.textContent).toBe('Working · 2 of 3')
    expect($('[role="status"]')!.textContent).toContain('Pricing table')
    const said = { runId: 'works', seq: 2, at: NOW, type: 'steps', payload: { steps, current: 2 } } as RunEvent
    await act(async () => useStore.getState().addRunEvents('works', [opened('works'), said]))
    expect($('[data-run-line="step"]')!.textContent).toContain('Step 2 of 3: Pricing table')
  })

  it('says when the run is gone', async () => {
    calls.getRun.mockRejectedValue(new ApiError(404, '{"error":"not found"}'))
    await show()
    const { openRun } = await import('../src/lib/runsView')
    act(() => openRun(canvasId, 'nowhere'))
    await vi.waitFor(() => expect($('[data-run-detail] [role="alert"]')).not.toBeNull())
  })
})
