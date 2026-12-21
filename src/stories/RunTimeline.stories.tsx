import type { ReactNode } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { RunTimeline } from '@/components/RunTimeline'
import type { Run, RunEvent, RunEventBody, RunFrame, RunState } from '../../shared/runs'

/**
 * One request to the agent as it runs (docs/runs.md): its state, the steps it
 * took, the words it streamed and Stop. It sits under the ask in Chat and
 * under a task's row in Agents. Cyan is the agent's, and only while it works.
 */
const meta = { title: 'Agent/Run timeline' } satisfies Meta
export default meta

type Story = StoryObj<typeof meta>

const NOW = Date.UTC(2026, 11, 21, 10, 0, 0)

function run(state: RunState, extra: Partial<Run> = {}): Run {
  return {
    id: `run_${state}`,
    canvasId: 'canvas',
    kind: 'task',
    agent: 'Diazo',
    owner: { name: 'Ann Lee' },
    state,
    title: 'Tighten the hero headline',
    frameIds: ['hero'],
    attempt: 1,
    tokensIn: 9200,
    tokensOut: 480,
    createdAt: NOW - 30_000,
    startedAt: NOW - 24_000,
    ...extra,
  }
}

function events(runId: string, bodies: RunEventBody[]): RunEvent[] {
  return bodies.map((body, i) => ({ ...body, runId, seq: i + 1, at: NOW - 24_000 + i * 1000 }) as RunEvent)
}

const STEPS: RunEventBody[] = [
  { type: 'state', payload: { from: null, to: 'queued' } },
  { type: 'state', payload: { from: 'queued', to: 'running' } },
  { type: 'text', payload: { delta: 'Reading the hero first, so the edit keeps its structure.' } },
  { type: 'step_start', payload: { stepId: 's1', tool: 'get_frame_html', summary: 'Read Hero', frameId: 'hero' } },
  { type: 'step_end', payload: { stepId: 's1', tool: 'get_frame_html', ok: true } },
  { type: 'text', payload: { delta: 'The headline is generic. Tightening it to one line.' } },
  { type: 'step_start', payload: { stepId: 's2', tool: 'edit_frame_html', summary: 'Edit Hero', frameId: 'hero' } },
]

const frame = (children: ReactNode) => <div className="w-[360px] rounded-panel bg-surface p-3">{children}</div>

export const Running: Story = {
  render: () =>
    frame(<RunTimeline run={run('running')} events={events('run_running', STEPS)} now={NOW} onStop={() => {}} />),
}

export const Queued: Story = {
  render: () =>
    frame(
      <RunTimeline
        run={run('queued', { startedAt: undefined })}
        events={events('run_queued', STEPS.slice(0, 1))}
        now={NOW}
        onStop={() => {}}
      />,
    ),
}

export const WaitingOnYou: Story = {
  name: 'Waiting on you',
  render: () =>
    frame(
      <RunTimeline
        run={run('needs_input', { kind: 'chat', title: 'Plan a pricing page' })}
        events={events('run_needs_input', [
          ...STEPS.slice(0, 5),
          {
            type: 'question',
            payload: {
              id: 'q1',
              text: 'Three tiers or two? The brief names both.',
              options: ['Two tiers', 'Three tiers'],
              suggested: 'Three tiers',
              why: 'It sets the layout of the comparison table.',
            },
          },
          { type: 'state', payload: { from: 'running', to: 'needs_input' } },
        ])}
        now={NOW}
        onStop={() => {}}
        onAnswer={() => Promise.resolve()}
      />,
    ),
}

const LEFT: RunFrame[] = [
  { frameId: 'hero', name: 'Hero', change: 'changed', decision: 'pending', exists: true, editedSince: true },
  { frameId: 'pricing', name: 'Pricing', change: 'created', decision: 'pending', exists: true, editedSince: false },
  {
    frameId: 'footer',
    name: 'Footer',
    change: 'changed',
    decision: 'kept',
    decidedBy: 'Ann Lee',
    exists: true,
    editedSince: false,
  },
]

export const ReadyForReview: Story = {
  name: 'Ready for review',
  render: () =>
    frame(
      <RunTimeline
        run={run('needs_review', { endedAt: NOW - 2000 })}
        events={events('run_needs_review', STEPS.slice(0, 5))}
        now={NOW}
        frames={LEFT}
        onDecide={() => {}}
      />,
    ),
}

export const Done: Story = {
  render: () =>
    frame(
      <RunTimeline
        run={run('done', { endedAt: NOW - 2000 })}
        events={events('run_done', [
          ...STEPS,
          { type: 'step_end', payload: { stepId: 's2', tool: 'edit_frame_html', ok: true } },
          { type: 'frame_touched', payload: { frameId: 'hero', name: 'Hero' } },
          { type: 'text', payload: { delta: 'The hero now leads with what the page does for the reader.' } },
          { type: 'state', payload: { from: 'running', to: 'done' } },
        ])}
        now={NOW}
      />,
    ),
}

export const Failed: Story = {
  render: () =>
    frame(
      <RunTimeline
        run={run('failed', {
          endedAt: NOW - 2000,
          error: 'Diazo hit a snag before finishing. Retry when you are ready.',
        })}
        events={events('run_failed', [
          ...STEPS,
          {
            type: 'step_end',
            payload: { stepId: 's2', tool: 'edit_frame_html', ok: false, detail: 'find matched twice' },
          },
          { type: 'error', payload: { reason: 'Diazo hit a snag before finishing.', retryable: true } },
          { type: 'state', payload: { from: 'running', to: 'failed' } },
        ])}
        now={NOW}
      />,
    ),
}

export const Stopped: Story = {
  render: () =>
    frame(
      <RunTimeline
        run={run('stopped', { endedAt: NOW - 2000 })}
        events={events('run_stopped', [
          ...STEPS,
          { type: 'state', payload: { from: 'running', to: 'stopped', by: 'Ann Lee', reason: 'Stopped by Ann Lee.' } },
        ])}
        now={NOW}
        frames={LEFT.slice(0, 1)}
        onDecide={() => {}}
      />,
    ),
}

/* an agent connected over MCP: its statuses are the steps, and the line
   names it (a set_status run here; a card it claimed reads the same) */
export const OutsideAgent: Story = {
  name: 'Outside agent',
  render: () =>
    frame(
      <RunTimeline
        run={run('running', { kind: 'external', agent: 'Claude Code', title: 'Designing pricing' })}
        events={events('run_running', [
          { type: 'state', payload: { from: null, to: 'queued' } },
          { type: 'state', payload: { from: 'queued', to: 'running' } },
          { type: 'step_start', payload: { stepId: 'a', tool: 'set_status', summary: 'Designing pricing' } },
          { type: 'frame_touched', payload: { frameId: 'pricing', name: 'Pricing', created: true } },
          { type: 'step_end', payload: { stepId: 'a', tool: 'set_status', ok: true } },
          { type: 'step_start', payload: { stepId: 'b', tool: 'set_status', summary: 'Checking the tiers on mobile' } },
        ])}
        now={NOW}
        onStop={() => {}}
      />,
    ),
}
