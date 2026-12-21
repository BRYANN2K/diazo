import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import type { AgentTask } from '../../shared/types'
import { canEditOpenCanvas, useStore } from '../lib/store'
import { api } from '../lib/api'
import { timeAgo } from '../lib/time'
import { formatDuration, reportLimit } from '../lib/agentUi'
import { approvalCategory } from '../../shared/frameStatuses'
import { cn } from '@/lib/utils'
import { AgentIcon } from './AgentIcon'
import { MemoryPanel } from './MemoryPanel'
import { UsagePanel } from './UsagePanel'
import { DuelCards } from './DuelCards'
import {
  Panel,
  type PanelResize,
  type PanelSurface,
  PanelBody,
  PanelHeader,
  PanelIconTab,
  PanelTabPanel,
  PanelTabs,
  PanelTabsRoot,
} from './ui/panel'
import { Button } from './ui/button'
import {
  BookOpenIcon,
  ChevronDownIcon,
  CommentIcon,
  CreditCardIcon,
  MessageSquareIcon,
  MoreHorizontalIcon,
  PlugIcon,
  PulseIcon,
  SparkIcon,
  XIcon,
} from './ui/icons'
import { IconButton } from './ui/icon-button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './ui/dropdown-menu'
import { Dot } from './ui/dot'
import { CommentsPanel } from './CommentsPanel'
import { ChatPanel } from './ChatPanel'
import { PromptBar } from './PromptBar'
import { LiveRunTimeline } from './RunTimeline'
import { WaitingRuns } from './WaitingRuns'
import { cardsWaiting } from '../lib/runs'
import { taskFrameId } from '../lib/taskFrame'
import { useOpenThreadCount } from '../lib/comments'
import { useT } from '@/lib/i18n'
import { useFitLevel } from '@/hooks/use-fit-level'

const emptyNote = 'px-4 py-6 text-center text-label text-ink-faint'

/* Radix mounts a tab's content on switch, so this plays once per switch */
const tabEnter =
  'data-[state=active]:animate-in data-[state=active]:fade-in-0 data-[state=active]:slide-in-from-right-1 data-[state=active]:duration-200 motion-reduce:animate-none'

export function ActivityPanel({
  canvasId,
  onClose,
  onConnect,
  surface = 'floating',
  className,
  style,
  resize,
  heading,
}: {
  canvasId: string
  /** the panel as the editor's Ask sheet: a heading before the tabs and a
   *  close button after them, on the sheet's own glass */
  heading?: string
  onClose: () => void
  /** opens Connect AI (an editor's only; readers get no button) */
  onConnect?: () => void
  /* 'inline' when the panel is filling a mobile Sheet rather than floating */
  surface?: PanelSurface
  className?: string
  /** carries `right` while floating — the panel always hugs the right edge */
  style?: CSSProperties
  resize?: PanelResize
}) {
  const setTab = useStore((s) => s.setPanelTab)
  const canEdit = useStore(canEditOpenCanvas)
  /* a viewer reads the chat and the comments — the agent tabs stay editor-only */
  const tab = useStore((s) => (canEdit || s.panelTab === 'chat' ? s.panelTab : 'comments'))
  const [, tick] = useState(0)
  const openThreads = useOpenThreadCount()
  const working = useStore((s) => {
    const waiting = cardsWaiting(s.runs)
    return s.tasks.filter((t) => t.agentName && !t.endedAt && !t.failedAt && !waiting.has(t.id)).length
  })
  const t = useT()
  /* the head folds to fit the panel's width: first the tabs not in view drop
     their labels, then Connect AI, then the open tab itself */
  const extraTab = tab === 'comments' || (canEdit && (tab === 'memory' || tab === 'usage')) ? tab : ''
  const { measure: measureHead, level: headLevel } = useFitLevel<HTMLElement>(
    3,
    [canEdit, extraTab, tab, working > 0, Boolean(onConnect), t('panels.activityChat')].join('|'),
  )
  const fold = (value: string) => (value === tab ? headLevel >= 3 : headLevel >= 1)

  /* refresh relative timestamps and running durations */
  useEffect(() => {
    const timer = window.setInterval(() => tick((n) => n + 1), 5000)
    return () => window.clearInterval(timer)
  }, [])

  return (
    <Panel
      surface={surface}
      resize={resize}
      className={cn(
        surface === 'floating' && 'top-2.5 bottom-3.5 w-[360px] transition-[right] duration-150',
        surface === 'docked' && 'w-[360px] border-l',
        className,
      )}
      style={style}
    >
      <PanelTabsRoot value={tab} onValueChange={(next) => setTab(next as typeof tab)}>
        {/* AgentPanelHead: Chat, Agents and Activity as icon + label tabs on a
            gliding surface, the rest (Comments, Memory, Usage) behind More,
            and Connect AI moved here from the top bar */}
        <PanelHeader
          ref={measureHead}
          className={cn('gap-1 pr-1.5', heading && 'h-11 border-line-soft bg-transparent pr-2 pl-3')}
        >
          {heading && (
            <h2 data-ask-heading="" className="m-0 mr-1.5 flex-none text-body font-medium text-ink">
              {heading}
            </h2>
          )}
          <PanelTabs aria-label={t('panels.activityPanelAria')} className="min-w-0 flex-none">
            <PanelIconTab
              value="chat"
              compact={fold('chat')}
              icon={<MessageSquareIcon />}
              title={t('panels.activityChatTitle')}
            >
              {t('panels.activityChat')}
            </PanelIconTab>
            {canEdit && (
              <PanelIconTab
                value="tasks"
                compact={fold('tasks')}
                icon={<SparkIcon />}
                title={t('panels.activityAgents')}
              >
                {t('panels.activityAgents')}
                {working > 0 && (
                  <em className="ml-1.5 text-caption font-normal not-italic text-agent-ink">{working}</em>
                )}
              </PanelIconTab>
            )}
            {canEdit && (
              <PanelIconTab
                value="activity"
                compact={fold('activity')}
                icon={<PulseIcon />}
                title={t('panels.activityActivity')}
              >
                {t('panels.activityActivity')}
              </PanelIconTab>
            )}
            {/* a tab picked from More joins the strip while it is open */}
            {tab === 'comments' && (
              <PanelIconTab
                value="comments"
                compact={fold('comments')}
                icon={<CommentIcon />}
                title={t('panels.activityCommentsTitle')}
              >
                {t('panels.activityComments')}
              </PanelIconTab>
            )}
            {canEdit && tab === 'memory' && (
              <PanelIconTab
                value="memory"
                compact={fold('memory')}
                icon={<BookOpenIcon />}
                title={t('panels.activityMemoryTitle')}
              >
                {t('panels.activityMemory')}
              </PanelIconTab>
            )}
            {canEdit && tab === 'usage' && (
              <PanelIconTab value="usage" compact={fold('usage')} icon={<CreditCardIcon />} title={t('usage.tabTitle')}>
                {t('usage.tab')}
              </PanelIconTab>
            )}
          </PanelTabs>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <IconButton size="sm" aria-label={t('panels.activityMore')} className="relative size-6 flex-none">
                <MoreHorizontalIcon className="size-4" />
                {openThreads > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 grid h-[14px] min-w-[14px] place-items-center rounded-full bg-action px-[3px] font-mono text-[8px] font-medium text-on-action">
                    {openThreads > 99 ? '99+' : openThreads}
                  </span>
                )}
              </IconButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent width="md" align="end">
              <DropdownMenuItem onSelect={() => setTab('comments')}>
                <CommentIcon className="size-3.5 text-ink-2" />
                {openThreads ? t('panels.activityCommentsOpen', { count: openThreads }) : t('panels.activityComments')}
              </DropdownMenuItem>
              {canEdit && (
                <>
                  <DropdownMenuItem onSelect={() => setTab('memory')}>
                    <BookOpenIcon className="size-3.5 text-ink-2" />
                    {t('panels.activityMemory')}
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setTab('usage')}>
                    <CreditCardIcon className="size-3.5 text-ink-2" />
                    {t('usage.tab')}
                  </DropdownMenuItem>
                </>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={onClose}>
                <XIcon className="size-3.5 text-ink-2" />
                {t('panels.activityClosePanel')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          {onConnect && (
            <Button
              size="sm"
              className="ml-auto h-7 shrink-0 gap-1 px-1.75"
              onClick={onConnect}
              aria-label={headLevel >= 2 ? t('canvas.connectAi') : undefined}
              title={headLevel >= 2 ? t('canvas.connectAi') : undefined}
            >
              <PlugIcon className="size-3.5 text-ink-2" />
              {headLevel < 2 && t('canvas.connectAi')}
            </Button>
          )}
          {heading && (
            <IconButton
              size="sm"
              shape="round"
              aria-label={t('editor.askClose')}
              className={cn('size-7 flex-none', !onConnect && 'ml-auto')}
              onClick={onClose}
            >
              <XIcon className="size-4" />
            </IconButton>
          )}
        </PanelHeader>
        {/* the Agents tab is a column: what the agents are doing scrolls above,
            the prompt composer is docked underneath */}
        <PanelTabPanel value="tasks" className={tabEnter}>
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">
            {canEdit && <DuelCards canvasId={canvasId} />}
            <WaitingRuns />
            <RecentTasks />
          </div>
          {/* the composer briefs agents to change frames: editors only */}
          {canEdit && <PromptBar canvasId={canvasId} />}
        </PanelTabPanel>
        <PanelTabPanel value="chat" className={tabEnter}>
          <ChatPanel canvasId={canvasId} />
        </PanelTabPanel>
        <PanelTabPanel value="comments" className={tabEnter}>
          <CommentsPanel />
        </PanelTabPanel>
        <PanelTabPanel value="activity" className={tabEnter}>
          <ActivityList />
        </PanelTabPanel>
        <PanelTabPanel value="memory" className={tabEnter}>
          <MemoryPanel />
        </PanelTabPanel>
        <PanelTabPanel value="usage" className={tabEnter}>
          <UsagePanel canvasId={canvasId} />
        </PanelTabPanel>
      </PanelTabsRoot>
    </Panel>
  )
}

/** How many tasks the strip shows before "Show all". */
const RECENT_SHOWN = 3

/* The "Recent tasks" strip at the top of the Agents tab: what each agent is
   working on or just finished, and for whom, one calm row per task. "Show
   all" opens the whole history in the same rows, split into what is running
   and what is done. A run of rows by the same agent names it once. */
function RecentTasks() {
  const tasks = useStore((s) => s.tasks)
  const [all, setAll] = useState(false)
  const runs = useStore((s) => s.runs)
  /* unclaimed board cards have no agent yet, so they are not activity; one
     that waits on the person has its place above (WaitingRuns) */
  const claimed = useMemo(() => {
    const waiting = cardsWaiting(runs)
    return tasks.filter((t) => t.agentName && !waiting.has(t.id))
  }, [tasks, runs])
  const working = useMemo(() => claimed.filter((t) => !t.endedAt && !t.failedAt), [claimed])
  const finished = useMemo(() => claimed.filter((t) => t.endedAt || t.failedAt), [claimed])
  const t = useT()
  /* a row's hover outlines its frame on the canvas; leaving the tab lets go */
  useEffect(() => () => useStore.getState().setHoveredLayer(null), [])

  return (
    <section aria-label={t('panels.activityRecentTasks')} className="flex flex-none flex-col pt-1.5 pb-1">
      <h3 className="flex h-7 flex-none items-center px-3.5 text-caption font-medium text-ink-3">
        {t('panels.activityRecentTasks')}
      </h3>
      {claimed.length === 0 ? (
        <p className="px-3.5 pb-2 text-body text-ink-3">{t('panels.activityNoTasks')}</p>
      ) : all ? (
        <>
          {working.length > 0 && <TaskGroup label={t('panels.activityWorkingOn')} tasks={working} />}
          {finished.length > 0 && <TaskGroup label={t('panels.activityWorkedOn')} tasks={finished} />}
        </>
      ) : (
        <TaskRows tasks={claimed.slice(0, RECENT_SHOWN)} />
      )}
      {claimed.length > RECENT_SHOWN && (
        <Button
          variant="bare"
          className="mx-1.5 mt-0.5 h-7 flex-none justify-start gap-1.5 self-start rounded-row px-2 text-meta font-normal text-ink-2 hover:text-ink"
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

/** A labelled run of rows in the expanded list. */
function TaskGroup({ label, tasks }: { label: string; tasks: AgentTask[] }) {
  return (
    <>
      <h4 className="flex h-6 flex-none items-center px-3.5 pt-1 text-caption font-normal text-ink-3">{label}</h4>
      <TaskRows tasks={tasks} />
    </>
  )
}

/** Rows in order; one that follows a row by the same agent leaves its name out. */
function TaskRows({ tasks }: { tasks: AgentTask[] }) {
  return tasks.map((task, i) => (
    <RecentTaskRow key={task.id} task={task} repeat={i > 0 && tasks[i - 1]?.agentName === task.agentName} />
  ))
}

type TaskState = 'working' | 'review' | 'done' | 'failed'

const STATE_DOT: Record<TaskState, string> = {
  working: 'bg-life shadow-[0_0_6px_var(--life)]',
  review: 'bg-signal',
  done: 'bg-ok',
  failed: 'bg-danger',
}

const STATE_LABEL = {
  working: 'editor.taskStateWorking',
  review: 'editor.taskStateReview',
  done: 'editor.taskStateDone',
  failed: 'editor.taskStateFailed',
} as const

/** The one figure a row ends its meta with: how long a running task has
 *  been at it, or how long ago a finished one ended. */
function taskTime(task: AgentTask): string {
  if (task.failedAt) return timeAgo(task.failedAt)
  if (task.endedAt) return timeAgo(task.endedAt)
  return formatDuration(Date.now() - task.startedAt)
}

/** One task on one calm row: the agent's glyph, what it is doing (whole in
 *  its tooltip, cut with an ellipsis, never italic), then "agent · for whom ·
 *  state · time" with the state's dot. Clicking it selects the frame where the
 *  agent is (or was) working and flies the camera there; hovering it outlines
 *  that frame on the canvas. */
function RecentTaskRow({ task, repeat }: { task: AgentTask; repeat: boolean }) {
  const canvasId = useStore((s) => s.canvas?.id)
  const canEdit = useStore(canEditOpenCanvas)
  const frameId = useStore((s) => taskFrameId(task, s))
  const frame = useStore((s) => s.canvas?.frames.find((f) => f.id === frameId))
  /* a card is a run (shared/runs.ts): its steps unfold under the row, open
     while it works, behind a chevron once it is over */
  const runId = useStore((s) => (task.queuedBy ? s.runs.find((r) => r.taskId === task.id)?.id : undefined))
  const [unfolded, setUnfolded] = useState<boolean | undefined>(undefined)
  const goToFrame = () => {
    if (!frameId) return
    const s = useStore.getState()
    s.select(frameId)
    s.requestFlyTo(frameId)
  }
  const hover = (on: boolean) => {
    if (!frameId) return
    useStore.getState().setHoveredLayer(on ? { frameId, selector: 'body' } : null)
  }
  const t = useT()
  const running = !task.endedAt && !task.failedAt
  const failed = !!task.failedAt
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
    taskTime(task),
  ].filter(Boolean)
  return (
    <>
      <div
        role={frameId ? 'button' : undefined}
        tabIndex={frameId ? 0 : undefined}
        data-recent-task={state}
        title={frame ? t('panels.activityGoTo', { name: frame.name }) : undefined}
        onClick={goToFrame}
        onPointerEnter={() => hover(true)}
        onPointerLeave={() => hover(false)}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            goToFrame()
          }
        }}
        className={cn(
          'mx-1.5 flex animate-[chip-in_0.25s_ease] items-start gap-2.5 rounded-control px-2 py-1.5',
          frameId && 'cursor-pointer hover:bg-well focus-visible:bg-well focus-visible:outline-none',
        )}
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
            <span aria-hidden className={cn('size-1.5 flex-none rounded-full', STATE_DOT[state])} />
            <span className="min-w-0 truncate">{meta.join(' · ')}</span>
          </span>
          {separateReason && (
            <span title={reason} className="mt-0.5 line-clamp-2 min-w-0 break-words text-meta text-danger">
              {reason}
            </span>
          )}
        </span>
        {running && task.queuedBy && canvasId && canEdit && (
          <Button
            variant="bare"
            className="h-6 flex-none rounded-control px-2 text-meta text-ink-2 hover:bg-surface hover:text-ink"
            title={t('panels.activityStopTitle')}
            onClick={(e) => {
              e.stopPropagation()
              api.stopCard(canvasId, task.id).catch(console.error)
            }}
          >
            {t('panels.activityStop')}
          </Button>
        )}
        {failed && task.queuedBy && canvasId && canEdit && (
          <Button
            variant="bare"
            className="h-6 flex-none rounded-control px-2 text-meta text-ink hover:bg-surface"
            onClick={(e) => {
              e.stopPropagation()
              api.retryCard(canvasId, task.id).catch(reportLimit)
            }}
          >
            {t('panels.activityRetry')}
          </Button>
        )}
        {runId && !running && (
          <IconButton
            size="sm"
            shape="round"
            data-run-toggle=""
            aria-expanded={expanded}
            aria-label={expanded ? t('panels.runHideSteps') : t('panels.runShowSteps')}
            className="size-6 flex-none"
            onClick={(e) => {
              e.stopPropagation()
              setUnfolded(!expanded)
            }}
          >
            <ChevronDownIcon className={cn('size-3 text-ink-3 transition-transform', expanded && 'rotate-180')} />
          </IconButton>
        )}
      </div>
      {runId && expanded && <LiveRunTimeline runId={runId} hideError className="mx-1.5 mb-1.5 pr-2 pl-8" />}
    </>
  )
}

function ActivityList() {
  const activity = useStore((s) => s.activity)
  const t = useT()
  return (
    <PanelBody className="py-2">
      {activity.length === 0 && <div className={emptyNote}>{t('panels.activityEmpty')}</div>}
      {activity.map((a) => (
        <div key={a.id} className="flex animate-[chip-in_0.25s_ease] gap-2.5 px-3.5 py-2 text-label leading-[1.45]">
          {/* anything an agent does wears the agent orange, people their own colour */}
          <Dot className="mt-[5px]" style={{ background: a.actorKind === 'agent' ? 'var(--agent)' : a.actorColor }} />
          <div className="min-w-0">
            <div>
              <span className="font-medium">
                {a.actorName}
                <span className="ml-[5px] text-caption font-normal text-ink-faint">{a.actorKind}</span>
              </span>{' '}
              <span className="break-words text-ink-soft">{a.message}</span>
            </div>
            <div className="mt-0.5 text-caption text-ink-faint">{timeAgo(a.at)}</div>
          </div>
        </div>
      ))}
    </PanelBody>
  )
}
