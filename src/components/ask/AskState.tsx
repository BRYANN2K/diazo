import { useMemo } from 'react'
import type { Run, RunEvent, RunOutcome, RunState } from '../../../shared/runs'
import { formatClock } from '../../lib/agentUi'
import { spentAt, timeSpent } from '../../lib/askRun'
import { useClock } from '../../lib/clock'
import { useT, type PlainMessageKey } from '../../lib/i18n'
import { canEditOpenCanvas, useStore } from '../../lib/store'
import { cn } from '@/lib/utils'
import { runTone } from '../../lib/runTone'

const WORDS: Record<Exclude<RunState, 'needs_input'>, PlainMessageKey> = {
  queued: 'ask.stateQueued',
  running: 'ask.stateWorking',
  needs_review: 'ask.stateReview',
  done: 'ask.stateDone',
  failed: 'ask.stateFailed',
  stopped: 'ask.stateStopped',
}

const OUTCOME: Record<RunOutcome, PlainMessageKey> = {
  kept: 'panels.runKeptAll',
  reverted: 'panels.runRevertedAll',
  mixed: 'panels.runMixed',
}

/** Where a piece of work stands, in one short line (mockup 06): the
 *  state, the time it has taken, how its review ended. */
export function AskState({
  state,
  run,
  outcome = run?.outcome,
  plan = false,
  by,
  className,
}: {
  state: RunState
  /** absent while the room has not told it yet */
  run?: Run
  /** how its review ended, when only a part of its frames is shown here; null
   *  leaves it out */
  outcome?: RunOutcome | null | undefined
  /** what it waits on is a plan */
  plan?: boolean
  /** who stopped it */
  by?: string
  className?: string
}) {
  const t = useT()
  const canEdit = useStore(canEditOpenCanvas)
  const waits: PlainMessageKey = plan
    ? canEdit
      ? 'ask.stateApproval'
      : 'ask.stateAnyApproval'
    : canEdit
      ? 'ask.stateAnswer'
      : 'ask.stateAnyAnswer'
  const words =
    state === 'stopped' && by
      ? t('ask.stateStoppedBy', { name: by })
      : t(state === 'needs_input' ? waits : WORDS[state])
  return (
    <span
      data-ask-state={state}
      className={cn(
        'min-w-0 truncate text-caption tabular-nums in-data-right-column:break-words in-data-right-column:whitespace-normal',
        state === 'running' ? 'text-ink' : 'text-ink-3',
        runTone(state),
        className,
      )}
    >
      <span role="status">{words}</span>
      {run && state !== 'queued' && state !== 'needs_input' && <TimeSpent run={run} />}
      {outcome && ` · ${t(OUTCOME[outcome])}`}
    </span>
  )
}

const NO_EVENTS: RunEvent[] = []

/** The time the agent has been at it, to the second. */
function TimeSpent({ run }: { run: Run }) {
  const events = useStore((s) => s.runEvents[run.id]) ?? NO_EVENTS
  const time = useMemo(() => timeSpent(run, events), [run, events])
  const words = useClock((now) => (time ? formatClock(spentAt(time, now)) : ''))
  if (!time) return null
  return (
    <>
      {' · '}
      <span {...(time.since === undefined ? {} : { role: 'timer' })}>{words}</span>
    </>
  )
}
