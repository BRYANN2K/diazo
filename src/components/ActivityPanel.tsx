import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import type { AgentTask } from '../../shared/types'
import { canEditOpenCanvas, useStore } from '../lib/store'
import { api } from '../lib/api'
import { timeAgo } from '../lib/time'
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
  CheckIcon,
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
import { DotMatrix } from './ui/dot-matrix'
import { Dot } from './ui/dot'
import { isResidentLimit } from './TeamAllowance'
import { CommentsPanel } from './CommentsPanel'
import { ChatPanel } from './ChatPanel'
import { PromptBar } from './PromptBar'
import { taskFrameId } from '../lib/taskFrame'
import { useOpenThreadCount } from '../lib/comments'
import { useT } from '@/lib/i18n'
import { useFitLevel } from '@/hooks/use-fit-level'

const emptyNote = 'px-4 py-6 text-center text-label text-ink-faint'

/* Radix mounts a tab's content on switch, so this plays once per switch */
const tabEnter =
  'data-[state=active]:animate-in data-[state=active]:fade-in-0 data-[state=active]:slide-in-from-right-1 data-[state=active]:duration-200 motion-reduce:animate-none'

/* feedback and retries are metered like any other resident task — a 403
   here means the free tier ran out, so raise the connect wall */
function reportLimit(err: unknown) {
  if (isResidentLimit(err)) useStore.getState().setLimitWall(true)
  else console.error(err)
}

function duration(t: AgentTask): string {
  const end = t.endedAt ?? Date.now()
  const s = Math.max(1, Math.round((end - t.startedAt) / 1000))
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m ${s % 60 ? `${s % 60}s` : ''}`.trim()
  return `${Math.floor(m / 60)}h ${m % 60}m`
}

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
  const working = useStore((s) => s.tasks.filter((t) => t.agentName && !t.endedAt && !t.failedAt).length)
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
          className={cn('gap-1 pr-1.5', heading && 'h-14 border-line-soft bg-transparent pr-2.5 pl-3')}
        >
          {heading && (
            <h2 data-ask-heading="" className="m-0 mr-2 flex-none text-heading font-medium text-ink">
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
              className={cn('size-8 flex-none', !onConnect && 'ml-auto')}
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
   working on or just finished, and for whom. "Show all" opens the whole
   history in the same rows, split into what is running and what is done. */
function RecentTasks() {
  const tasks = useStore((s) => s.tasks)
  const [all, setAll] = useState(false)
  /* unclaimed board cards have no agent yet, so they are not activity */
  const claimed = useMemo(() => tasks.filter((t) => t.agentName), [tasks])
  const working = useMemo(() => claimed.filter((t) => !t.endedAt && !t.failedAt), [claimed])
  const finished = useMemo(() => claimed.filter((t) => t.endedAt || t.failedAt), [claimed])
  const t = useT()

  return (
    <section aria-label={t('panels.activityRecentTasks')} className="flex flex-none flex-col pt-1.5 pb-1">
      <h3 className="flex h-7 flex-none items-center px-3 text-caption font-normal text-ink-faint">
        {t('panels.activityRecentTasks')}
      </h3>
      {claimed.length === 0 ? (
        <p className="px-3 pb-2 text-label leading-[1.45] text-ink-faint">{t('panels.activityNoTasks')}</p>
      ) : all ? (
        <>
          {working.length > 0 && <TaskGroup label={t('panels.activityWorkingOn')} tasks={working} />}
          {finished.length > 0 && <TaskGroup label={t('panels.activityWorkedOn')} tasks={finished} />}
        </>
      ) : (
        claimed.slice(0, RECENT_SHOWN).map((task) => <RecentTaskRow key={task.id} task={task} />)
      )}
      {claimed.length > RECENT_SHOWN && (
        <Button
          variant="bare"
          className="mx-1.5 mt-0.5 h-[26px] flex-none justify-start gap-1.5 self-start rounded-row px-1.5 text-caption font-normal text-ink-soft"
          aria-expanded={all}
          onClick={() => setAll((v) => !v)}
        >
          {all ? t('panels.activityShowLess') : t('panels.activityShowAll')}
          <ChevronDownIcon className={cn('size-3 text-ink-faint transition-transform', all && 'rotate-180')} />
        </Button>
      )}
    </section>
  )
}

/** A labelled run of rows in the expanded list. */
function TaskGroup({ label, tasks }: { label: string; tasks: AgentTask[] }) {
  return (
    <>
      <h4 className="flex h-6 flex-none items-center px-3 pt-1 text-caption font-normal text-ink-faint">{label}</h4>
      {tasks.map((t) => (
        <RecentTaskRow key={t.id} task={t} />
      ))}
    </>
  )
}

/** The one figure a row shows at its right end: how far a job has got, how
 *  long a running task has been at it, or how long ago a finished one ended. */
function taskTime(task: AgentTask): string {
  if (task.failedAt) return timeAgo(task.failedAt)
  if (task.endedAt) return timeAgo(task.endedAt)
  return duration(task)
}

/** One task: who, for whom, one time figure; then its mark and what it is doing.
 *  Clicking it selects the frame where the agent is (or was) working and flies
 *  the camera there, so the click shows even when the frame is already in view. */
function RecentTaskRow({ task }: { task: AgentTask }) {
  const canvasId = useStore((s) => s.canvas?.id)
  const canEdit = useStore(canEditOpenCanvas)
  const frameId = useStore((s) => taskFrameId(task, s))
  const frameName = useStore((s) => s.canvas?.frames.find((f) => f.id === frameId)?.name)
  const goToFrame = () => {
    if (!frameId) return
    const s = useStore.getState()
    s.select(frameId)
    s.requestFlyTo(frameId)
  }
  const t = useT()
  const running = !task.endedAt && !task.failedAt
  const failed = !!task.failedAt
  const reason = task.failureReason ?? t('panels.activityTaskUnfinished')
  /* a job's status already is its reason; a card's status is its brief */
  const separateReason = failed && reason !== task.status
  return (
    <div
      role={frameId ? 'button' : undefined}
      tabIndex={frameId ? 0 : undefined}
      title={frameName ? t('panels.activityGoTo', { name: frameName }) : undefined}
      onClick={goToFrame}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          goToFrame()
        }
      }}
      className={cn(
        'mx-1.5 grid animate-[chip-in_0.25s_ease] grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-[2px] rounded-control px-1.5 py-2 text-label leading-[18px]',
        frameId && 'cursor-pointer hover:bg-sub focus-visible:bg-sub focus-visible:outline-none',
      )}
    >
      <span className="flex min-w-0 items-center gap-1.5 whitespace-nowrap">
        <span className="grid size-4 flex-none place-items-center">
          <AgentIcon name={task.agentName} size={14} />
        </span>
        <b className="truncate font-medium text-ink">{task.agentName}</b>
        {task.owner && (
          <em className="truncate not-italic text-ink-faint">{t('panels.activityFor', { name: task.owner })}</em>
        )}
      </span>
      <span className="text-caption text-ink-faint tabular-nums">{taskTime(task)}</span>
      <span className="col-span-2 flex min-w-0 items-center gap-[7px] pl-[22px] text-ink-soft">
        <TaskMark task={task} />
        {/* one line, with the whole text on hover: a card's status is its
            whole brief, which must never crowd out why it failed */}
        <span
          title={task.status}
          className={cn('min-w-0 truncate', failed && !separateReason && 'text-accent-ink', task.auto && 'italic')}
        >
          {task.status}
        </span>
        {running && task.queuedBy && canvasId && canEdit && (
          <Button
            variant="ghost"
            size="pill"
            className="ml-auto flex-none"
            title={t('panels.activityStopTitle')}
            onClick={(e) => {
              e.stopPropagation()
              api.stopCard(canvasId, task.id).catch(console.error)
            }}
          >
            {t('panels.activityStop')}
          </Button>
        )}
      </span>
      {failed && (
        <span className="col-span-2 flex min-w-0 items-start gap-2 pl-[22px]">
          {separateReason && (
            <span title={reason} className="line-clamp-3 min-w-0 break-words text-accent-ink">
              {reason}
            </span>
          )}
          {task.queuedBy && canvasId && canEdit && (
            <Button
              variant="danger-solid"
              size="pill"
              className="ml-auto flex-none"
              onClick={(e) => {
                e.stopPropagation()
                api.retryCard(canvasId, task.id).catch(reportLimit)
              }}
            >
              {t('panels.activityRetry')}
            </Button>
          )}
        </span>
      )}
    </div>
  )
}

/** Where a task stands, as one 12px glyph: the working matrix, a done check,
 *  or the failure mark. */
function TaskMark({ task }: { task: AgentTask }) {
  if (task.failedAt)
    return (
      <span className="flex size-3 flex-none flex-col items-center justify-center gap-[1px] rounded-full bg-accent-ink">
        {/* drawn, not typed: a text "!" sits on the font's baseline, off centre */}
        <span className="h-[4px] w-[1.5px] rounded-full bg-white" />
        <span className="size-[1.5px] rounded-full bg-white" />
      </span>
    )
  if (task.endedAt)
    return (
      <span className="grid size-3 flex-none place-items-center rounded-full bg-ink text-paper">
        <CheckIcon className="size-[8px]" strokeWidth={2.4} />
      </span>
    )
  return <DotMatrix />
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
