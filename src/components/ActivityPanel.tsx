import { useEffect, useState, type CSSProperties } from 'react'
import { canEditOpenCanvas, useStore } from '../lib/store'
import { timeAgo } from '../lib/time'
import { cn } from '@/lib/utils'
import { MemoryPanel } from './MemoryPanel'
import { UsagePanel } from './UsagePanel'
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
import { RunsDot } from './runs/RunsDot'
import { RunsPanel } from './runs/RunsPanel'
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
  const t = useT()
  /* the head folds to fit the panel's width: first the tabs not in view drop
     their labels, then Connect AI, then the open tab itself */
  const extraTab = tab === 'comments' || (canEdit && (tab === 'memory' || tab === 'usage')) ? tab : ''
  const { measure: measureHead, level: headLevel } = useFitLevel<HTMLElement>(
    3,
    [canEdit, extraTab, tab, Boolean(onConnect), t('panels.activityChat')].join('|'),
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
        {/* AgentPanelHead: Chat, Runs and Activity as icon + label tabs on a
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
                title={t('runs.tab')}
                badge={<RunsDot canvasId={canvasId} />}
              >
                {t('runs.tab')}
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
        <PanelTabPanel value="tasks" className={tabEnter}>
          <RunsPanel canvasId={canvasId} />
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
