import { useMemo, useState } from 'react'
import type { Run } from '../../shared/runs'
import { threadOfRun } from '../lib/agentWork'
import { api } from '../lib/api'
import { openAskThread } from '../lib/askField'
import { canEditOpenCanvas, useStore } from '../lib/store'
import { runsWaiting } from '../lib/runs'
import { useT } from '../lib/i18n'
import { cn } from '@/lib/utils'
import { AgentIcon } from './AgentIcon'
import { LiveRunTimeline } from './RunTimeline'
import { Button } from './ui/button'
import { IconButton } from './ui/icon-button'
import { ChevronDownIcon } from './ui/icons'

/** Runs shown before "Show all". */
const SHOWN = 3

/** What the agent left the person, at the top of the agents' tasks: a question to
 *  answer or frames to keep or revert, one entry per run, each settled in
 *  place. Read from the runs, so one whose card or ask is long out of the logs
 *  is still here. */
export function WaitingRuns() {
  const t = useT()
  const runs = useStore((s) => s.runs)
  const waiting = useMemo(() => runsWaiting(runs), [runs])
  const [all, setAll] = useState(false)
  if (!waiting.length) return null
  return (
    <section
      aria-label={t('panels.runWaiting')}
      data-waiting-runs=""
      className="flex flex-none flex-col border-b border-line-soft pt-1.5 pb-1.5"
    >
      <h3 className="flex h-7 flex-none items-center gap-1.5 px-3.5 text-caption font-medium text-ink-3">
        {t('panels.runWaiting')}
        <span className="tabular-nums">{waiting.length}</span>
      </h3>
      {(all ? waiting : waiting.slice(0, SHOWN)).map((run) => (
        <WaitingRun key={run.id} run={run} />
      ))}
      {waiting.length > SHOWN && (
        <Button
          variant="bare"
          className="mx-1.5 h-7 flex-none justify-start gap-1.5 self-start rounded-row px-2 text-meta font-normal text-ink-2 hover:text-ink"
          aria-expanded={all}
          onClick={() => setAll((v) => !v)}
        >
          {all ? t('panels.activityShowLess') : t('panels.activityShowAll')}
          <ChevronDownIcon className={cn('size-3 text-ink-3 transition-transform', all && 'rotate-180')} />
        </Button>
      )}
    </section>
  )
}

/** One of them: the request, then what it waits on. Its steps and words stay
 *  behind the chevron. */
function WaitingRun({ run }: { run: Run }) {
  const t = useT()
  const [steps, setSteps] = useState(false)
  const canEdit = useStore(canEditOpenCanvas)
  const stops = canEdit && run.state === 'needs_input'
  return (
    <div data-waiting-run={run.id} className="flex min-w-0 flex-col px-3.5 py-1">
      <div className="flex min-w-0 items-center gap-2.5">
        <AgentIcon name={run.agent} size={16} />
        {run.chatMessageId ? (
          /* a plan is launched, changed or cancelled in its conversation */
          <Button
            variant="bare"
            size="inline"
            title={t('panels.runOpenChat')}
            className="block min-w-0 flex-1 truncate text-left text-body font-normal text-ink"
            onClick={() => openAskThread(run.canvasId, threadOfRun(run) ?? run.id)}
          >
            {run.title}
          </Button>
        ) : (
          <span title={run.title} className="min-w-0 flex-1 truncate text-body text-ink">
            {run.title}
          </span>
        )}
        <IconButton
          size="sm"
          shape="round"
          aria-expanded={steps}
          aria-label={steps ? t('panels.runHideSteps') : t('panels.runShowSteps')}
          className="size-6 flex-none"
          onClick={() => setSteps((v) => !v)}
        >
          <ChevronDownIcon className={cn('size-3 text-ink-3 transition-transform', steps && 'rotate-180')} />
        </IconButton>
      </div>
      <div className="flex min-w-0 flex-col gap-1 pl-6.5">
        <LiveRunTimeline
          runId={run.id}
          hideWork={!steps}
          {...(stops ? { onStop: () => void api.stopRun(run.id).catch(console.error) } : {})}
        />
      </div>
    </div>
  )
}
