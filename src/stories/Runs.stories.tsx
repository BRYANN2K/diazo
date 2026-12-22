import type { ReactNode } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { RunCardView } from '@/components/editor/RunCardStack'
import { RunRow } from '@/components/runs/RunRow'
import { RunsPanel } from '@/components/runs/RunsPanel'
import { api } from '@/lib/api'
import { closeRun, openRun } from '@/lib/runsView'
import { useStore } from '@/lib/store'
import { filterOf, type ListedRun } from '../../shared/runList'
import type { RunEvent, RunEventBody, RunState } from '../../shared/runs'
import type { Canvas } from '../../shared/types'

/**
 * The work of every agent on a canvas (docs/runs.md): the Runs tab, one run's
 * detail, and the cards above the bar. Cyan marks an agent at work and nothing
 * else; a figure nobody gave is left out.
 */
const meta = { title: 'Agent/Runs' } satisfies Meta
export default meta

type Story = StoryObj<typeof meta>

const CANVAS = 'story'
const NOW = Date.now()
const MINUTE = 60_000

function run(state: RunState, title: string, extra: Partial<ListedRun> = {}): ListedRun {
  return {
    id: `run_${state}`,
    canvasId: CANVAS,
    kind: 'task',
    agent: 'Diazo',
    owner: { name: 'Ann Lee' },
    state,
    title,
    taskId: `card_${state}`,
    frameIds: ['hero'],
    attempt: 1,
    tokensIn: 0,
    tokensOut: 0,
    createdAt: NOW - 3 * MINUTE,
    startedAt: NOW - 3 * MINUTE,
    ...extra,
  }
}

const settled = (createdAt: number, lasted: number) => ({
  createdAt,
  startedAt: createdAt,
  endedAt: createdAt + lasted,
})

const RUNS: ListedRun[] = [
  run('needs_input', 'Redesign onboarding in three steps'),
  run('needs_review', 'Fix the three hero notes', { agent: 'Claude Code', ...settled(NOW - 9 * MINUTE, 151_000) }),
  run('running', 'Add a yearly toggle to Pricing', {
    model: 'claude-sonnet-5-5',
    effort: 'medium',
    tokensIn: 9200,
    tokensOut: 480,
    costUsd: 0.05,
    startedAt: NOW - 42_000,
    progress: { index: 3, total: 5, label: 'Pricing table' },
  }),
  run('queued', 'Draft the Emails page', { startedAt: undefined, queuePosition: 1, frameIds: [] }),
  run('failed', 'Tidy the focus states', {
    agent: 'Codex',
    error: 'The model did not answer in time.',
    ...settled(NOW - 60 * MINUTE, 12_000),
  }),
  run('stopped', 'Try a serif for the story', settled(NOW - 80 * MINUTE, 31_000)),
  run('done', 'Make the hero calmer', { outcome: 'kept', ...settled(NOW - 90 * MINUTE, 48_000) }),
]

const STEPS = ['Read the page', 'Header', 'Pricing table', 'Yearly switch', 'Check on a phone']

const EVENTS: RunEventBody[] = [
  { type: 'state', payload: { from: null, to: 'queued' } },
  { type: 'state', payload: { from: 'queued', to: 'running' } },
  { type: 'text', payload: { delta: 'Reading Pricing first, so the switch keeps the rhythm of the page.' } },
  { type: 'usage', payload: { tokensIn: 4100, tokensOut: 90 } },
  { type: 'step_start', payload: { stepId: 'a', tool: 'get_frame', summary: 'Read Pricing', frameId: 'pricing' } },
  { type: 'step_end', payload: { stepId: 'a', tool: 'get_frame', ok: true } },
  { type: 'steps', payload: { steps: STEPS, current: 3 } },
  { type: 'step_start', payload: { stepId: 'b', tool: 'edit_frame_html', summary: 'Edit Hero', frameId: 'hero' } },
]

const count = (filter: string) => RUNS.filter((row) => filterOf(row.state) === filter).length

/** The catalogue has no server: the runs above are all it answers with. */
function seed(runs: ListedRun[] = RUNS) {
  api.listRunPage = (_canvasId, { filter } = {}) =>
    Promise.resolve({
      runs: runs.filter((row) => !filter || filterOf(row.state) === filter),
      counts: runs.length
        ? { needs_me: count('needs_me'), working: count('working'), settled: count('settled') }
        : { needs_me: 0, working: 0, settled: 0 },
      totals: { runs: runs.length, tokensIn: 0, tokensOut: 0 },
    })
  api.getRun = (runId) =>
    Promise.resolve({
      run: runs.find((row) => row.id === runId)!,
      events: EVENTS.map(
        (body, i) => ({ ...body, runId, seq: i + 1, at: NOW - 42_000 + i * 4000 }) as unknown as RunEvent,
      ),
    })
  api.getRunFrames = (runId) => Promise.resolve({ run: runs.find((row) => row.id === runId)!, frames: [] })
  api.listDuels = () => Promise.resolve([])
  useStore.setState({
    canvas: {
      id: CANVAS,
      name: 'Marketing site',
      role: 'edit',
      frames: [
        { id: 'hero', name: 'Hero' },
        { id: 'pricing', name: 'Pricing' },
      ],
    } as unknown as Canvas,
    runs,
    runEvents: {},
  })
}

const NAMES = new Map([['hero', 'Hero']])
const panel = (children: ReactNode) => (
  <div className="flex h-[620px] w-[560px] flex-col overflow-hidden rounded-panel bg-surface shadow-ring">
    {children}
  </div>
)

/** RunRow: who and what on the left, where it stands and since when on the right. */
export const Rows: Story = {
  render: () => {
    seed()
    return (
      <div className="flex w-[560px] flex-col rounded-panel bg-surface p-1.5 shadow-ring">
        {RUNS.map((row) => (
          <RunRow key={row.id} run={row} names={NAMES} plan={false} tabbable onOpen={() => {}} />
        ))}
      </div>
    )
  },
}

/** RunsPanel: filters with the server's counts, the groups, the composer under them. */
export const List: Story = {
  render: () => {
    seed()
    closeRun(CANVAS)
    return panel(<RunsPanel canvasId={CANVAS} />)
  },
}

/** RunDetail, opened in the list's place: what the run took and everything that happened. */
export const Detail: Story = {
  render: () => {
    seed()
    openRun(CANVAS, 'run_running')
    return panel(<RunsPanel canvasId={CANVAS} />)
  },
}

/** RunCardView in its seven states. The stack shows two and counts the others. */
export const Cards: Story = {
  render: () => {
    seed()
    return (
      <div className="flex w-[340px] flex-col gap-1.5">
        {RUNS.map((row) => (
          <RunCardView
            key={row.id}
            canvasId={CANVAS}
            run={row}
            leaving={false}
            canEdit
            plan={false}
            onDismiss={() => {}}
            onOpenAsk={() => {}}
          />
        ))}
      </div>
    )
  },
}
