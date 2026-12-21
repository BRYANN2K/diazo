import { useEffect, useMemo, useState } from 'react'
import {
  isOpen,
  isWorkOver,
  openAsk,
  outsideAgent,
  runSteps,
  runText,
  type ReviewDecision,
  type Run,
  type RunEvent,
  type RunFrame,
  type RunOutcome,
  type RunState,
  type RunStep,
} from '../../shared/runs'
import { canEditOpenCanvas, useStore } from '../lib/store'
import { ApiError, api, errorMessage } from '../lib/api'
import { syncRun } from '../lib/runSync'
import { formatClock } from '../lib/agentUi'
import { useT } from '../lib/i18n'
import { cn } from '@/lib/utils'
import { useRunReview } from '@/hooks/use-run-review'
import { RunFrames } from './RunFrames'
import { RunQuestion, type RunAnswer } from './RunQuestion'
import { ConfirmDialog } from './ui/alert-dialog'
import { Button } from './ui/button'
import { CheckIcon } from './ui/icons'

/* A run as it happens (shared/runs.ts): one line for where it stands, its
   steps as they start and end, the model's words as they stream, Stop while
   it can still be stopped, then what it leaves the person: a question to
   answer, the frames to keep or revert. Presentational: RunTimeline draws a
   run and its events; LiveRunTimeline reads them from the store, catches up
   over REST and sends the answers and decisions.
   Compact Abyss scale (13 / 12px), cyan for the agent at work only, no arrows. */

/** Steps shown before the earlier ones fold into "n earlier". */
const STEPS_SHOWN = 6
/** The streamed text shows its tail: the newest words are the live ones. */
const TEXT_SHOWN = 480

const STATE_LABEL = {
  queued: 'panels.runQueued',
  running: 'panels.runWorking',
  needs_input: 'panels.runNeedsInput',
  needs_review: 'panels.runNeedsReview',
  done: 'panels.runDone',
  failed: 'panels.runFailed',
  stopped: 'panels.runStopped',
} as const satisfies Record<RunState, string>

const OUTCOME_LABEL = {
  kept: 'panels.runKeptAll',
  reverted: 'panels.runRevertedAll',
  mixed: 'panels.runMixed',
} as const satisfies Record<RunOutcome, string>

/** The state's mark: the agent's cyan only while it works. */
function StateMark({ state }: { state: RunState }) {
  if (state === 'done') return <CheckIcon aria-hidden className="size-3 text-ok" />
  if (state === 'stopped') return <span aria-hidden className="size-2 rounded-tag bg-ink-3" />
  return (
    <span
      aria-hidden
      className={cn(
        'size-2 rounded-pill',
        state === 'running' &&
          'bg-life shadow-[0_0_0_3px_var(--life-wash)] animate-[agent-pulse_1.6s_ease-in-out_infinite]',
        state === 'queued' && 'border border-ink-3',
        state === 'needs_input' && 'bg-warn',
        state === 'needs_review' && 'bg-signal',
        state === 'failed' && 'bg-danger',
      )}
    />
  )
}

function StepRow({ step }: { step: RunStep }) {
  return (
    <li data-run-step={step.status} className="flex h-5 min-w-0 items-center gap-2 text-meta">
      <span className="grid size-3 flex-none place-items-center">
        {step.status === 'done' ? (
          <CheckIcon aria-hidden className="size-3 text-ink-3" />
        ) : step.status === 'failed' ? (
          <span aria-hidden className="size-1.5 rounded-pill bg-danger" />
        ) : (
          <span aria-hidden className="size-1.5 rounded-pill bg-life animate-[agent-pulse_1.6s_ease-in-out_infinite]" />
        )}
      </span>
      <span title={step.summary} className={cn('min-w-0 truncate', step.status === 'live' ? 'text-ink' : 'text-ink-2')}>
        {step.summary}
      </span>
    </li>
  )
}

/** Who stopped the run, from its last state event. */
function stoppedBy(events: readonly RunEvent[]): string | undefined {
  for (let i = events.length - 1; i >= 0; i--) {
    const event = events[i]!
    if (event.type === 'state' && event.payload.to === 'stopped') return event.payload.by
  }
  return undefined
}

/** The words before the question they end on: a run that asked in its last
 *  words shows them once, as the question. */
function wordsBefore(text: string, question: string): string {
  let rest = text.trimEnd()
  while (question && rest.endsWith(question)) rest = rest.slice(0, -question.length).trimEnd()
  return rest
}

export interface RunTimelineProps {
  run: Run
  events: readonly RunEvent[]
  /** for the elapsed time of a running run */
  now: number
  /** shows Stop while the run is queued or running */
  onStop?: () => void
  /** the host already shows why the run failed (a task row's reason line) */
  hideError?: boolean
  /** the host already shows the question (the agent's line in the chat) */
  hideQuestion?: boolean
  /** leave out the steps and the words: only where it stands and what it asks */
  hideWork?: boolean
  /** answers the question it waits on; absent for who cannot */
  onAnswer?: (answer: RunAnswer) => Promise<void>
  /** the frames it left, when it can be decided on or was */
  frames?: readonly RunFrame[]
  /** keeps or reverts one of them, or all those pending; absent for who cannot */
  onDecide?: (decision: ReviewDecision, frameId?: string) => void
  /** a decision is on its way */
  deciding?: boolean
  /** the request's own line is drawn elsewhere (the chat bubble, the task row) */
  className?: string
}

export function RunTimeline({
  run,
  events,
  now,
  onStop,
  hideError = false,
  hideQuestion = false,
  hideWork = false,
  onAnswer,
  frames = [],
  onDecide,
  deciding = false,
  className,
}: RunTimelineProps) {
  const t = useT()
  const [allSteps, setAllSteps] = useState(false)
  const steps = useMemo(() => runSteps(events, run.state), [events, run.state])
  const said = useMemo(() => runText(events), [events])
  const ask = run.state === 'needs_input' ? openAsk(events) : undefined
  const question = ask?.type === 'question' ? ask.payload : undefined
  const text = question ? wordsBefore(said, question.text) : said
  const working = run.state === 'running'
  const shownSteps = allSteps ? steps : steps.slice(-STEPS_SHOWN)
  const folded = steps.length - shownSteps.length
  const shownText = text.length > TEXT_SHOWN ? `…${fromWord(text.slice(-TEXT_SHOWN))}` : text

  const meta: string[] = []
  /* an agent connected over MCP works it: say which one */
  const agent = outsideAgent(run)
  if (agent) meta.push(t('panels.runAgent', { name: agent }))
  if (run.state === 'stopped') {
    const by = stoppedBy(events)
    if (by) meta.push(t('panels.runStoppedBy', { name: by }))
  }
  if (run.outcome) meta.push(t(OUTCOME_LABEL[run.outcome]))
  if (steps.length) meta.push(t('panels.runSteps', { count: steps.length }))
  if (run.startedAt) meta.push(formatClock((run.endedAt ?? now) - run.startedAt))

  return (
    <section
      data-run-timeline={run.state}
      aria-label={t('panels.runTimelineLabel')}
      className={cn('flex min-w-0 flex-col gap-1', className)}
    >
      <div className="flex h-6 min-w-0 items-center gap-2">
        <span className="grid size-3 flex-none place-items-center">
          <StateMark state={run.state} />
        </span>
        <span role="status" aria-live="polite" className="flex min-w-0 items-center gap-1.5 text-meta">
          <b className={cn('flex-none font-medium', working ? 'text-life-ink' : 'text-ink')}>
            {t(ask?.type === 'plan' ? 'panels.runNeedsApproval' : STATE_LABEL[run.state])}
          </b>
          {meta.length > 0 && <span className="min-w-0 truncate text-ink-3 tabular-nums">{meta.join(' · ')}</span>}
        </span>
        {onStop && !isWorkOver(run.state) && (
          <Button
            variant="bare"
            size="sm"
            data-run-stop=""
            title={t('panels.runStopTitle')}
            className="press ml-auto h-6 flex-none gap-1.5 rounded-control px-2 text-meta text-ink-2 hover:bg-well hover:text-ink"
            onClick={(e) => {
              e.stopPropagation()
              onStop()
            }}
          >
            <span aria-hidden className="size-2 bg-current" />
            {t('panels.runStop')}
          </Button>
        )}
      </div>
      {!hideWork && steps.length > 0 && (
        <ol className="m-0 flex list-none flex-col p-0 pl-1">
          {folded > 0 && (
            <li className="flex h-5 items-center">
              <Button
                variant="bare"
                size="inline"
                className="text-meta font-normal text-ink-3 hover:text-ink"
                onClick={() => setAllSteps(true)}
              >
                {t('panels.runEarlierSteps', { count: folded })}
              </Button>
            </li>
          )}
          {shownSteps.map((step) => (
            <StepRow key={step.stepId} step={step} />
          ))}
        </ol>
      )}
      {!hideWork && shownText && (
        <p data-run-text="" className="m-0 min-w-0 pl-1 text-body break-words whitespace-pre-wrap text-ink-2">
          {shownText}
          {working && (
            <span aria-hidden className="ml-0.5 inline-block h-3 w-px translate-y-0.5 bg-life animate-pulse" />
          )}
        </p>
      )}
      {question && (
        <div className="min-w-0 pl-1">
          <RunQuestion
            key={question.id}
            question={question}
            hideText={hideQuestion}
            {...(onAnswer ? { onAnswer } : {})}
          />
        </div>
      )}
      {frames.length > 0 && (
        <div className="min-w-0 pl-1">
          <RunFrames frames={frames} state={run.state} busy={deciding} {...(onDecide ? { onDecide } : {})} />
        </div>
      )}
      {run.state === 'failed' && run.error && !hideError && (
        <p data-run-error="" className="m-0 line-clamp-3 min-w-0 pl-1 text-meta break-words text-danger">
          {run.error}
        </p>
      )}
    </section>
  )
}

/** A tail cut out of longer text, from its first whole word. */
function fromWord(tail: string): string {
  const space = tail.search(/\s/)
  return (space >= 0 ? tail.slice(space) : tail).trimStart()
}

const NO_EVENTS: RunEvent[] = []

/** A clock that ticks every second while `on`. */
function useNow(on: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!on) return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [on])
  return now
}

/** A run from the store, its missing events read over REST once on mount. An
 *  editor answers it and decides on its frames here. */
export function LiveRunTimeline({
  runId,
  onStop,
  ...shown
}: { runId: string; onStop?: () => void } & Pick<
  RunTimelineProps,
  'hideError' | 'hideQuestion' | 'hideWork' | 'className'
>) {
  const t = useT()
  const canEdit = useStore(canEditOpenCanvas)
  const run = useStore((s) => s.runs.find((r) => r.id === runId))
  const events = useStore((s) => s.runEvents[runId] ?? NO_EVENTS)
  const now = useNow(run?.state === 'running')
  useEffect(() => {
    void syncRun(runId)
  }, [runId])
  const review = useRunReview(run, events)
  if (!run) return null

  async function answer(given: RunAnswer) {
    const s = useStore.getState()
    try {
      s.upsertRun((await api.answerRun(runId, given)).run)
    } catch (err) {
      const late = err instanceof ApiError && err.status === 409
      s.pushNotice(late ? t('panels.runAnswerLate') : errorMessage(err, t('panels.runAnswerFailed')))
      if (late) void syncRun(runId, { tail: true })
    }
  }

  return (
    <>
      <RunTimeline
        run={run}
        events={events}
        now={now}
        frames={review.frames}
        deciding={review.busy}
        {...(onStop && isOpen(run.state) ? { onStop } : {})}
        {...(canEdit ? { onAnswer: answer, onDecide: review.decide } : {})}
        {...shown}
      />
      {review.failed && (
        <p className="m-0 flex items-center gap-2 pl-1 text-meta text-ink-2">
          {t('panels.runFramesFailed')}
          <Button variant="bare" size="inline" className="text-meta text-ink" onClick={review.retry}>
            {t('panels.chatRetry')}
          </Button>
        </p>
      )}
      <ConfirmDialog
        open={review.conflict !== null}
        onOpenChange={(open) => !open && review.dropConflict()}
        title={t('panels.runConflictTitle')}
        description={t('panels.runConflictDescription', { names: (review.conflict?.names ?? []).join(', ') })}
        confirmLabel={t('panels.runConflictConfirm')}
        destructive
        onConfirm={() => {
          review.dropConflict()
          review.conflict?.force()
        }}
      />
    </>
  )
}
