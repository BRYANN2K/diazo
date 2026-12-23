import type { ReactNode } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { AskChip, AgentTile } from '@/components/ask/AskParts'
import { AskProse } from '@/components/ask/AskProse'
import { AskState } from '@/components/ask/AskState'
import { AskSteps } from '@/components/ask/AskSteps'
import { ReviewFrames } from '@/components/ReviewFrames'
import { FrameIcon, ImageIcon, PageIcon } from '@/components/ui/icons'
import { api } from '@/lib/api'
import { useStore } from '@/lib/store'
import type { Run, RunEvent, RunEventBody, RunFrame, RunState } from '../../shared/runs'
import type { Canvas } from '../../shared/types'

/**
 * What a conversation in Ask is made of (src/components/ask/): who speaks and
 * where their work stands, the steps, the words, the frames to decide on, the
 * chips. Cyan is the agent's, and only while it works.
 */
const meta = { title: 'Agent/Ask' } satisfies Meta
export default meta

type Story = StoryObj<typeof meta>

const START = Date.now() - 41_000

const run = (state: RunState, extra: Partial<Run> = {}): Run => ({
  id: `run_${state}`,
  canvasId: 'canvas',
  kind: 'chat',
  agent: 'Diazo',
  owner: { name: 'Ann Lee' },
  state,
  title: 'Tighten the hero headline',
  frameIds: ['hero'],
  attempt: 1,
  tokensIn: 9200,
  tokensOut: 480,
  createdAt: START,
  startedAt: START,
  ...extra,
})

const events = (bodies: RunEventBody[]): RunEvent[] =>
  bodies.map((body, i) => ({ ...body, runId: 'run', seq: i + 1, at: START + i * 4000 }) as RunEvent)

const sheet = (children: ReactNode) => (
  <div className="glass-strong flex w-[680px] max-w-full flex-col gap-4 rounded-sheet p-5">{children}</div>
)

/** An editor reads “needs your answer”, a reader “needs an answer”. */
const asEditor = () => {
  useStore.setState({ canvas: { id: 'canvas', name: 'Landing', role: 'edit', frames: [] } as unknown as Canvas })
}

export const States: Story = {
  beforeEach: asEditor,
  render: () => {
    const over = { endedAt: START + 41_000 }
    const line = (state: RunState, props: Partial<React.ComponentProps<typeof AskState>> = {}) => (
      <div key={`${state}${props.plan ?? ''}`} className="flex items-center gap-3">
        <AgentTile name="Diazo" working={state === 'running'} />
        <span className="text-body font-medium text-ink">Diazo</span>
        <AskState state={state} run={run(state)} {...props} />
      </div>
    )
    return sheet([
      line('queued', { run: run('queued') }),
      line('running'),
      line('needs_input'),
      line('needs_input', { plan: true }),
      line('needs_review', { run: run('needs_review', over) }),
      line('done', { run: run('done', { ...over, outcome: 'mixed' }) }),
      line('failed', { run: run('failed', over) }),
      line('stopped', { run: run('stopped', over), by: 'Ben' }),
    ])
  },
}

const STEPS: RunEventBody[] = [
  { type: 'state', payload: { from: 'queued', to: 'running' } },
  { type: 'step_start', payload: { stepId: 's1', tool: 'get_frame_html', summary: 'Read Hero', frameId: 'hero' } },
  { type: 'step_end', payload: { stepId: 's1', tool: 'get_frame_html', ok: true } },
  {
    type: 'steps',
    payload: { steps: ['Tighten the headline', 'Align the two columns', 'Check it at 390'], current: 1 },
  },
  {
    type: 'steps',
    payload: { steps: ['Tighten the headline', 'Align the two columns', 'Check it at 390'], current: 2 },
  },
]

/** The step the agent is at follows its run: at work, waiting for the person,
 *  failed, stopped. */
export const Steps: Story = {
  render: () =>
    sheet(
      (['running', 'needs_input', 'failed', 'stopped', 'done'] as const).map((state) => (
        <AskSteps key={state} events={events(STEPS)} state={state} />
      )),
    ),
}

export const Words: Story = {
  render: () =>
    sheet([
      <AskProse
        key="said"
        text={
          'The headline now fits on **one line** at 1440 and at 390.\n\n- the two columns share a baseline\n- `Pay yearly` leads, as you asked'
        }
      />,
      <AskProse key="saying" streaming text="Checking the tiers on a phone, the third one still" />,
    ]),
}

const landing = (title: string, ground: string) =>
  `<!doctype html><body style="margin:0;font:18px system-ui;background:${ground};color:#0c1420"><main style="padding:96px"><h1 style="font-size:84px;margin:0 0 24px">${title}</h1><p>Teams that ship on Fridays.</p></main></body>`

const left = (frameId: string, name: string, extra: Partial<RunFrame> = {}): RunFrame => ({
  frameId,
  name,
  change: 'changed',
  decision: 'pending',
  exists: true,
  editedSince: false,
  beforeVersionId: `${frameId}-before`,
  afterVersionId: `${frameId}-after`,
  ...extra,
})

/** What a run left to decide on: the frame it changed, before and after, then
 *  the ones to open, with one blue button for all. The one it made is on the
 *  canvas beside the panel: alone, it is one line. */
export const Frames: Story = {
  beforeEach: () => {
    asEditor()
    api.frameVersion = (_frameId, versionId) =>
      Promise.resolve({
        html: versionId.endsWith('before') ? landing('Pay monthly', '#ffffff') : landing('Pay yearly', '#e8efff'),
        width: 1280,
        height: 800,
      } as Awaited<ReturnType<typeof api.frameVersion>>)
  },
  render: () => {
    const frames = [left('hero', 'Hero'), left('pricing', 'Pricing'), left('login', 'Login', { change: 'created' })]
    const idle = { loading: false, deciding: undefined, decide: () => {} }
    return sheet([
      <ReviewFrames key="three" run={run('needs_review')} review={{ frames, ...idle }} canEdit />,
      <ReviewFrames key="new" run={run('needs_review')} review={{ frames: frames.slice(2), ...idle }} canEdit />,
      <ReviewFrames key="stopped" run={run('stopped')} review={{ frames: frames.slice(0, 1), ...idle }} canEdit />,
    ])
  },
}

export const Chips: Story = {
  render: () =>
    sheet(
      <span className="flex flex-wrap gap-1.5">
        <AskChip
          className="h-6"
          icon={<FrameIcon className="size-3" />}
          label="Hero"
          title="Go to Hero"
          onOpen={() => {}}
        />
        <AskChip className="h-6" icon={<FrameIcon className="size-3" />} label="Old hero" title="Off the canvas" />
        <AskChip
          className="h-6.5"
          icon={<PageIcon className="size-[13px]" />}
          label="Checkout flow"
          removeLabel="Remove Checkout flow"
          onRemove={() => {}}
        />
        <AskChip
          className="h-6.5"
          icon={<ImageIcon className="size-[13px]" />}
          label="moodboard-one.png"
          removeLabel="Remove moodboard-one.png"
          disabled
          onRemove={() => {}}
        />
      </span>,
    ),
}
