import { useEffect, useMemo, useState } from 'react'
import { approvalCategory } from '../../../shared/frameStatuses'
import type { AgentTask } from '../../../shared/types'
import { formatDuration, isFirstClick, reportLimit } from '../../lib/agentUi'
import { agentWork, retryWork, stopWork, threadOfRun, type AgentWork } from '../../lib/agentWork'
import { openAskThread } from '../../lib/askField'
import { spentAt, timeSpent, type TimeSpent } from '../../lib/askRun'
import { useClock } from '../../lib/clock'
import { goToFrame } from '../../lib/goTo'
import { useT } from '../../lib/i18n'
import { cardsWaiting, waitsOnPerson } from '../../lib/runs'
import { canEditOpenCanvas, useStore } from '../../lib/store'
import { taskFrameId } from '../../lib/taskFrame'
import { timeAgo } from '../../lib/time'
import { cn } from '@/lib/utils'
import { AgentIcon } from '../AgentIcon'
import { DuelCards } from '../DuelCards'
import { LiveRunTimeline } from '../RunTimeline'
import { WaitingRuns } from '../WaitingRuns'
import { Button } from '../ui/button'
import { ChevronDownIcon } from '../ui/icons'
import { IconButton } from '../ui/icon-button'
import { PanelBody } from '../ui/panel'
import { Pressable } from '../ui/pressable'

/** Everything agents do on the canvas, whoever asked for it and from wherever
 *  (a conversation, a plan, Home, an automation, an outside agent): the duels
 *  still open, what waits on the person, then the tasks themselves. */
export function AskWork({ canvasId }: { canvasId: string }) {
  return (
    <PanelBody className="flex flex-col pb-2">
      <DuelCards canvasId={canvasId} />
      <WaitingRuns />
      <RecentTasks />
    </PanelBody>
  )
}

/** Finished tasks shown before "Show all". */
const FINISHED_SHOWN = 5

/** What each agent is working on, then what it finished. A row that follows
 *  one by the same agent leaves its name out. */
function RecentTasks() {
  const t = useT()
  const tasks = useStore((s) => s.tasks)
  const runs = useStore((s) => s.runs)
  const [all, setAll] = useState(false)
  const { working, finished, waits } = useMemo(() => {
    /* what waits on the person has its place above (WaitingRuns) */
    const waiting = cardsWaiting(runs)
    const told = agentWork(tasks, runs).filter(({ task, ask }) => !(ask ? waitsOnPerson(ask) : waiting.has(task.id)))
    const over = ({ task }: AgentWork) => !!task.endedAt || !!task.failedAt
    return { working: told.filter((work) => !over(work)), finished: told.filter(over), waits: runs.some(waitsOnPerson) }
  }, [tasks, runs])
  /* a row's hover outlines its frame on the canvas; leaving the view lets go */
  useEffect(() => () => useStore.getState().setHoveredLayer(null), [])

  if (!working.length && !finished.length)
    return waits ? null : <p className="m-0 px-4.5 py-4 text-body text-ink-3">{t('panels.activityNoTasks')}</p>
  return (
    <>
      <TaskGroup label={t('panels.activityWorkingOn')} works={working} />
      <TaskGroup label={t('panels.activityWorkedOn')} works={all ? finished : finished.slice(0, FINISHED_SHOWN)} />
      {finished.length > FINISHED_SHOWN && (
        <Button
          variant="ghost"
          size="sm"
          className="mt-0.5 ml-2 flex-none self-start"
          aria-expanded={all}
          onClick={() => setAll((v) => !v)}
        >
          {all ? t('panels.activityShowLess') : t('panels.activityShowAll')}
          <ChevronDownIcon className={cn('size-3 transition-transform', all && 'rotate-180')} />
        </Button>
      )}
    </>
  )
}

function TaskGroup({ label, works }: { label: string; works: readonly AgentWork[] }) {
  if (!works.length) return null
  return (
    <section aria-label={label} className="flex flex-none flex-col pt-2">
      <h3 className="m-0 px-4.5 pb-1 text-meta font-normal text-ink-3">{label}</h3>
      {works.map((work, i) => (
        <TaskRow key={work.task.id} work={work} repeat={works[i - 1]?.task.agentName === work.task.agentName} />
      ))}
    </section>
  )
}

type TaskState = 'working' | 'review' | 'done' | 'failed'

const STATE_DOT: Record<TaskState, string> = {
  working: 'bg-life',
  review: 'bg-signal',
  done: 'bg-keep',
  failed: 'bg-danger',
}

const STATE_LABEL = {
  working: 'editor.taskStateWorking',
  review: 'editor.taskStateReview',
  done: 'editor.taskStateDone',
  failed: 'editor.taskStateFailed',
} as const

/** The one figure a row ends its meta with: how long a running task has been
 *  at it, or how long ago a finished one ended. */
function taskTime(task: AgentTask, spent: TimeSpent | undefined, now: number): string {
  const ended = task.failedAt ?? task.endedAt
  if (ended) return timeAgo(ended)
  return formatDuration(spent ? spentAt(spent, now) : now - task.startedAt)
}

/** One task: what it is, then who works it, for whom, where it stands. The row
 *  goes to the frame the agent is (or was) on and outlines it under the
 *  pointer, an ask's opens its conversation; the steps unfold below. */
function TaskRow({ work, repeat }: { work: AgentWork; repeat: boolean }) {
  const { task, ask } = work
  const t = useT()
  const canvasId = useStore((s) => s.canvas?.id)
  const canEdit = useStore(canEditOpenCanvas)
  const frameId = useStore((s) => taskFrameId(task, s))
  const frame = useStore((s) => s.canvas?.frames.find((f) => f.id === frameId))
  /* a card and an ask are runs (shared/runs.ts): the steps are out while it
     works, behind a chevron once it is over */
  const cardRun = useStore((s) => (task.queuedBy ? s.runs.find((r) => r.taskId === task.id)?.id : undefined))
  const runId = ask?.id ?? cardRun
  const [unfolded, setUnfolded] = useState<boolean | undefined>(undefined)
  const events = useStore((s) => (ask ? s.runEvents[ask.id] : undefined))
  const spent = useMemo(() => ask && timeSpent(ask, events ?? []), [ask, events])
  const time = useClock((now) => taskTime(task, spent, now))
  const failed = !!task.failedAt
  const running = !task.endedAt && !failed
  const state: TaskState = running
    ? 'working'
    : failed
      ? 'failed'
      : frame && approvalCategory(frame.approval) === 'review'
        ? 'review'
        : 'done'
  const expanded = !!runId && (unfolded ?? running)
  const reason = task.failureReason ?? t('panels.activityTaskUnfinished')
  /* a job's status already is its reason; a card's status is its brief */
  const separateReason = failed && reason !== task.status
  const meta = [
    repeat ? '' : task.agentName,
    task.owner ? t('panels.activityFor', { name: task.owner }) : '',
    t(STATE_LABEL[state]),
    time,
  ].filter(Boolean)
  const hover = (on: boolean) => {
    if (frameId) useStore.getState().setHoveredLayer(on ? { frameId, selector: 'body' } : null)
  }
  const thread = threadOfRun(ask)
  /* where it can be stopped or tried again from here */
  const owned = (task.queuedBy || ask) && canEdit ? canvasId : undefined
  return (
    <>
      <div
        data-recent-task={state}
        className="mx-2 flex items-start gap-1 rounded-control py-1 pr-1 hover:bg-fill has-focus-visible:bg-fill"
        onPointerEnter={() => hover(true)}
        onPointerLeave={() => hover(false)}
      >
        <Pressable
          focus="none"
          disabled={!frameId && !thread}
          title={thread ? t('panels.runOpenChat') : frame ? t('panels.activityGoTo', { name: frame.name }) : undefined}
          className="flex min-w-0 flex-1 items-start gap-2.5 px-2.5 py-0.5 disabled:cursor-default"
          onClick={() => (thread && canvasId ? openAskThread(canvasId, thread) : goToFrame(frameId))}
        >
          <span className="grid h-5 w-4 flex-none place-items-center">
            {!repeat && <AgentIcon name={task.agentName} size={16} />}
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span
              data-recent-task-title=""
              title={task.status}
              className={cn('truncate text-body text-ink', failed && !separateReason && 'text-danger')}
            >
              {task.status}
            </span>
            <span className="flex min-w-0 items-center gap-1.5 text-meta text-ink-3 tabular-nums">
              <span aria-hidden className={cn('size-1.5 flex-none rounded-pill', STATE_DOT[state])} />
              <span className="min-w-0 truncate">{meta.join(' · ')}</span>
            </span>
            {separateReason && (
              <span title={reason} className="mt-0.5 line-clamp-2 min-w-0 text-meta break-words text-danger">
                {reason}
              </span>
            )}
          </span>
        </Pressable>
        {running && owned && (
          <Button
            variant="ghost"
            size="sm"
            title={t('panels.activityStopTitle')}
            onClick={(e) => {
              if (isFirstClick(e)) void stopWork(work, owned).catch(console.error)
            }}
          >
            {t('panels.activityStop')}
          </Button>
        )}
        {failed && owned && (
          <Button
            variant="ghost"
            size="sm"
            onClick={(e) => {
              if (isFirstClick(e)) void retryWork(work, owned).catch(reportLimit)
            }}
          >
            {t('panels.activityRetry')}
          </Button>
        )}
        {runId && !running && (
          <IconButton
            data-run-toggle=""
            aria-expanded={expanded}
            aria-label={expanded ? t('panels.runHideSteps') : t('panels.runShowSteps')}
            className="size-7"
            onClick={() => setUnfolded(!expanded)}
          >
            <ChevronDownIcon className={cn('size-3 transition-transform', expanded && 'rotate-180')} />
          </IconButton>
        )}
      </div>
      {runId && expanded && <LiveRunTimeline runId={runId} hideError className="mx-2 mb-1.5 pr-2.5 pl-9" />}
    </>
  )
}
