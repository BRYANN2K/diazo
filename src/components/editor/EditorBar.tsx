import { useCallback, useEffect, useRef, type ReactNode } from 'react'
import { canEditOpenCanvas, roleOf, toolAllowed, useStore, type PanelTab } from '../../lib/store'
import { TOOLS, type Tool } from '../../lib/tools'
import { ACTIONS } from '../../lib/actions/registry'
import { useDictation } from '../../hooks/useDictation'
import { useT, type PlainMessageKey } from '../../lib/i18n'
import { cn } from '@/lib/utils'
import { ActionRow } from '../MainMenu'
import { Button } from '../ui/button'
import { Toolbar, ToolbarButton, ToolbarHighlight } from '../ui/toolbar'
import { Tooltip } from '../ui/tooltip'
import {
  DropdownMenu,
  DropdownMenuCaption,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu'
import { MenuHint } from '../ui/menu'
import {
  BoxIcon,
  CircleIcon,
  CommentIcon,
  CursorIcon,
  FrameIcon,
  HandIcon,
  MarkIcon,
  MicIcon,
  MoreHorizontalIcon,
  SparkIcon,
  TextIcon,
} from '../ui/icons'
import { ReviewBar } from './ReviewBar'

/* The bar's tools, in the order Bryan approved on mockup 08: Select and
   Hand, Mark (Review Ink), then the drawing tools, then Comment. The vector
   pen and the held Zoom live in "…" and keep their keys (P, Z). */
const BAR_TOOLS: { id: Tool; icon: ReactNode }[] = [
  { id: 'select', icon: <CursorIcon /> },
  { id: 'hand', icon: <HandIcon /> },
  { id: 'mark', icon: <MarkIcon /> },
  { id: 'frame', icon: <FrameIcon /> },
  { id: 'rectangle', icon: <BoxIcon /> },
  { id: 'circle', icon: <CircleIcon /> },
  { id: 'text', icon: <TextIcon /> },
  { id: 'comment', icon: <CommentIcon /> },
]

const toolMeta = (id: Tool) => TOOLS.find((entry) => entry.id === id)!

/** A 44px round button of the bar: the icon at 20px, a tooltip with its key. */
const barButton =
  'relative z-[1] size-11 min-h-11 min-w-11 rounded-pill text-ink-2 hover:bg-transparent hover:text-ink aria-pressed:text-ink sm:size-11 sm:min-h-11 sm:min-w-11 [&_svg]:size-5'

/** The label of a tooltip, with the key that does the same in a cap. */
export function ShortcutLabel({ label, keys }: { label: string; keys?: string }) {
  return (
    <span className="flex items-center gap-2">
      {label}
      {keys && <kbd className="font-mono text-micro text-on-ink/70">{keys}</kbd>}
    </span>
  )
}

/** What the "…" menu can open: the page's own dialogs and panels. */
export interface EditorBarMenu {
  onConnectAi?: () => void
  motionOpen?: boolean
  onToggleMotion?: () => void
  onPageSettings?: () => void
  onOpenTab: (tab: PanelTab) => void
  onCopy: (text: string, done: string) => void
}

/**
 * The one bar of the editor, centred at the bottom on glass: Talk and Ask,
 * then the canvas tools, then "…" with everything else (undo and redo, the
 * vector pen, import, export, Motion, find, history, Connect AI, canvas
 * info). While the Mark tool is on it becomes Review Ink's bar. Tools a role
 * cannot use are left out; a guest gets no Talk or Ask.
 */
export function EditorBar({
  canvasId,
  guest,
  askOpen,
  onToggleAsk,
  onDictate,
  menu,
  className,
}: {
  canvasId: string
  guest: boolean
  askOpen: boolean
  onToggleAsk: () => void
  /** Talk heard something: the page opens Ask and writes it into the composer */
  onDictate: (text: string, start: boolean) => void
  menu: EditorBarMenu
  className?: string
}) {
  const t = useT()
  const tool = useStore((s) => s.tool)
  const role = useStore(roleOf)
  const canEdit = useStore(canEditOpenCanvas)
  const setTool = useStore((s) => s.setTool)
  const tools = BAR_TOOLS.filter((entry) => toolAllowed(entry.id, role))
  /* the menu's own tools: the bar's "…" lights up while one of them is on */
  const menuTool = tool === 'path' || tool === 'zoom'

  if (tool === 'mark') return <ReviewBar className={className} />

  return (
    <Toolbar
      aria-label={t('stage.canvasTools')}
      data-editor-bar=""
      className={cn(
        'glass pointer-events-auto h-[60px] max-w-[calc(100vw-16px)] gap-1 overflow-x-auto overscroll-x-contain rounded-pill p-2 [scrollbar-width:none]',
        className,
      )}
    >
      {!guest && canEdit && (
        <AskButtons canvasId={canvasId} askOpen={askOpen} onToggleAsk={onToggleAsk} onDictate={onDictate} />
      )}
      {!guest && !canEdit && (
        <Button
          variant="bare"
          aria-pressed={askOpen}
          className="press h-11 flex-none gap-2 rounded-pill bg-well pr-5 pl-4 text-heading max-sm:px-3 font-medium text-ink hover:bg-well aria-pressed:shadow-ring"
          onClick={onToggleAsk}
        >
          <CommentIcon className="size-5" />
          {t('panels.activityComments')}
        </Button>
      )}
      {!guest && <BarSeparator />}
      {/* one fill slides between the tools; the buttons stay transparent */}
      <div className="relative flex flex-none items-center gap-1">
        <ToolbarHighlight activeKey={tool} className="rounded-pill bg-well" />
        {tools.map((entry, i) => {
          const meta = toolMeta(entry.id)
          const label = t(meta.label)
          /* Mark, then the drawing tools, then Comment, each start a group */
          const groupStart = i > 0 && (entry.id === 'mark' || entry.id === 'frame' || entry.id === 'comment')
          return (
            <span key={entry.id} className="flex items-center gap-1">
              {groupStart && <span aria-hidden className="mx-0.5 h-5 w-px bg-line" />}
              <Tooltip label={<ShortcutLabel label={label} keys={meta.key} />} side="top">
                <ToolbarButton
                  aria-label={label}
                  aria-keyshortcuts={meta.key}
                  aria-pressed={tool === entry.id}
                  data-tool={entry.id}
                  className={barButton}
                  onClick={() => setTool(entry.id)}
                >
                  {entry.icon}
                </ToolbarButton>
              </Tooltip>
            </span>
          )
        })}
      </div>
      <BarSeparator />
      <MoreMenu canvasId={canvasId} guest={guest} lit={menuTool} menu={menu} />
    </Toolbar>
  )
}

function BarSeparator() {
  return <span aria-hidden className="mx-1.5 h-[22px] w-px flex-none bg-line" />
}

/** Talk (dictation, where the browser can) and Ask (the composer sheet). */
function AskButtons({
  canvasId,
  askOpen,
  onToggleAsk,
  onDictate,
}: {
  canvasId: string
  askOpen: boolean
  onToggleAsk: () => void
  onDictate: (text: string, start: boolean) => void
}) {
  const t = useT()
  /* the first words of a session open Ask; the rest update the same draft */
  const fresh = useRef(true)
  const onTranscript = useCallback(
    (text: string) => {
      if (!text) return
      onDictate(text, fresh.current)
      fresh.current = false
    },
    [onDictate],
  )
  const dictation = useDictation({ onTranscript })
  const { listening, stop } = dictation
  /* a closed composer must not keep the microphone */
  useEffect(() => {
    if (!askOpen && listening && !fresh.current) stop()
  }, [askOpen, listening, stop])
  const reported = useRef<string | null>(null)
  useEffect(() => {
    if (!dictation.error || reported.current === dictation.error) return
    reported.current = dictation.error
    useStore.getState().pushNotice(t('editor.talkDenied', { error: dictation.error }))
  }, [dictation.error, t])

  return (
    <>
      {dictation.supported && (
        <Tooltip label={listening ? t('editor.talkStop') : t('editor.talkTitle')} side="top">
          <Button
            variant="bare"
            data-talk=""
            aria-pressed={listening}
            aria-label={listening ? t('editor.talkStop') : t('editor.talk')}
            className={cn(
              'press h-11 flex-none gap-2 rounded-pill bg-action pr-5 pl-4 text-heading max-sm:px-3 font-semibold text-on-action shadow-[inset_0_1px_0_rgb(255_255_255/0.22)] hover:bg-action hover:text-on-action',
              listening && 'shadow-[inset_0_1px_0_rgb(255_255_255/0.22),0_0_0_3px_var(--signal-wash)]',
            )}
            onClick={() => {
              if (!listening) fresh.current = true
              dictation.toggle()
            }}
          >
            <MicIcon className={cn('size-5', listening && 'animate-[status-pulse_1.6s_ease-in-out_infinite]')} />
            {/* a phone keeps the glyph only, so the tools stay in reach */}
            <span className="max-sm:sr-only">{listening ? t('editor.talkListening') : t('editor.talk')}</span>
          </Button>
        </Tooltip>
      )}
      <Tooltip label={<ShortcutLabel label={t('editor.askTitle')} keys="/" />} side="top">
        <Button
          variant="bare"
          data-ask=""
          data-canvas={canvasId}
          aria-pressed={askOpen}
          aria-expanded={askOpen}
          className="press h-11 flex-none gap-2 rounded-pill bg-well pr-5 pl-4 text-heading max-sm:px-3 font-medium text-ink hover:bg-well hover:text-ink aria-pressed:shadow-[inset_0_0_0_1px_var(--line),0_0_24px_-6px_color-mix(in_srgb,var(--life)_35%,transparent)]"
          onClick={onToggleAsk}
        >
          <SparkIcon className="size-5" />
          <span className="max-sm:sr-only">{t('editor.ask')}</span>
        </Button>
      </Tooltip>
    </>
  )
}

const action = (id: string) => ACTIONS.find((a) => a.id === id)!

/** "…": everything the bar does not show, in four short groups. */
function MoreMenu({
  canvasId,
  guest,
  lit,
  menu,
}: {
  canvasId: string
  guest: boolean
  /** a tool from the menu is on: the button shows it */
  lit: boolean
  menu: EditorBarMenu
}) {
  const t = useT()
  const tool = useStore((s) => s.tool)
  const role = useStore(roleOf)
  const canEdit = useStore(canEditOpenCanvas)
  const prototypeMode = useStore((s) => s.prototypeMode)
  const row = (id: string, label: PlainMessageKey) => <ActionRow action={action(id)} label={t(label)} />
  const pen = toolMeta('path')
  const zoom = toolMeta('zoom')
  return (
    <DropdownMenu modal={false}>
      <Tooltip label={t('editor.moreTitle')} side="top">
        <DropdownMenuTrigger asChild>
          <ToolbarButton
            aria-label={t('editor.more')}
            data-editor-more=""
            data-lit={lit ? '' : undefined}
            className={cn(barButton, 'flex-none data-[lit]:bg-well data-[lit]:text-ink data-[state=open]:bg-well')}
          >
            <MoreHorizontalIcon />
          </ToolbarButton>
        </DropdownMenuTrigger>
      </Tooltip>
      <DropdownMenuContent side="top" align="end" width="lg" sideOffset={14} data-editor-menu="">
        {canEdit && (
          <>
            <DropdownMenuCaption>{t('editor.moreEdit')}</DropdownMenuCaption>
            {row('undo', 'actions.undo')}
            {row('redo', 'actions.redo')}
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuCaption>{t('editor.moreTools')}</DropdownMenuCaption>
        {toolAllowed('path', role) && (
          <DropdownMenuCheckboxItem
            aria-label={t(pen.label)}
            aria-keyshortcuts={pen.key}
            data-tool="path"
            checked={tool === 'path'}
            onSelect={() => useStore.getState().setTool(tool === 'path' ? 'select' : 'path')}
          >
            <span className="min-w-0 flex-1 truncate">{t(pen.label)}</span>
            <MenuHint>{pen.key}</MenuHint>
          </DropdownMenuCheckboxItem>
        )}
        <DropdownMenuCheckboxItem
          checked={tool === 'zoom'}
          onSelect={() => useStore.getState().setTool(tool === 'zoom' ? 'select' : 'zoom')}
        >
          <span className="min-w-0 flex-1 truncate">{t('editor.zoomTool')}</span>
          <MenuHint>{zoom.key}</MenuHint>
        </DropdownMenuCheckboxItem>
        <DropdownMenuCheckboxItem
          checked={prototypeMode}
          onSelect={() => useStore.getState().setPrototypeMode(!prototypeMode)}
        >
          <span className="min-w-0 flex-1 truncate">{t('canvas.prototypeMode')}</span>
        </DropdownMenuCheckboxItem>
        <DropdownMenuSeparator />
        <DropdownMenuCaption>{t('editor.moreCanvas')}</DropdownMenuCaption>
        {!guest && canEdit && row('import', 'actions.import')}
        {!guest && row('export', 'actions.export')}
        {menu.onToggleMotion && (
          <DropdownMenuCheckboxItem checked={!!menu.motionOpen} onSelect={menu.onToggleMotion}>
            <span className="min-w-0 flex-1 truncate">{t('motion.open')}</span>
          </DropdownMenuCheckboxItem>
        )}
        {menu.onPageSettings && (
          <DropdownMenuItem onSelect={menu.onPageSettings}>{t('editor.pageSettings')}</DropdownMenuItem>
        )}
        {row('find', 'actions.find')}
        {row('version-history', 'actions.versionHistory')}
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>{t('editor.canvasInfo')}</DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="w-[min(260px,calc(100vw-24px))]">
            <DropdownMenuCaption>{t('editor.canvasIdCaption')}</DropdownMenuCaption>
            <p data-canvas-id="" className="m-0 truncate px-2 pb-1.5 font-mono text-caption text-ink-2 select-all">
              {canvasId}
            </p>
            <DropdownMenuItem onSelect={() => menu.onCopy(canvasId, t('canvas.idCopied'))}>
              {t('canvas.copyId')}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => menu.onCopy(`${location.origin}/c/${canvasId}`, t('canvas.linkCopied'))}>
              {t('canvas.copyLink')}
            </DropdownMenuItem>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        {!guest && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuCaption>{t('editor.moreAgents')}</DropdownMenuCaption>
            {menu.onConnectAi && (
              <DropdownMenuItem onSelect={menu.onConnectAi}>{t('canvas.connectAi')}</DropdownMenuItem>
            )}
            {canEdit && (
              <DropdownMenuItem onSelect={() => menu.onOpenTab('activity')}>
                {t('editor.agentActivity')}
              </DropdownMenuItem>
            )}
            {canEdit && (
              <DropdownMenuItem onSelect={() => menu.onOpenTab('memory')}>{t('editor.memory')}</DropdownMenuItem>
            )}
            <DropdownMenuItem onSelect={() => menu.onOpenTab('comments')}>
              {t('panels.activityComments')}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
