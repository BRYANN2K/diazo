import { useCallback, useEffect, useRef, type ReactNode } from 'react'
import { canEditOpenCanvas, roleOf, toolAllowed, useStore, type AskView } from '../../lib/store'
import { useOpenThreadCount } from '../../lib/comments'
import { TOOLS, type Tool } from '../../lib/tools'
import { ACTIONS, actionLabel } from '../../lib/actions/registry'
import { showRightTab } from '../../lib/askOpen'
import { phoneLayout } from '../../hooks/use-mobile'
import { useDictation } from '../../hooks/useDictation'
import { useT, type PlainMessageKey } from '../../lib/i18n'
import { cn } from '@/lib/utils'
import { ActionRow, MenuGlyph, MenuKeys } from '../MainMenu'
import { Button } from '../ui/button'
import { Kbd } from '../ui/kbd'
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
import {
  AddFileIcon,
  BookOpenIcon,
  BoxIcon,
  BulletListIcon,
  CircleIcon,
  ClapperboardIcon,
  ClockIcon,
  CommentIcon,
  CopyIcon,
  CreditCardIcon,
  CursorIcon,
  FrameIcon,
  HandIcon,
  ImagesIcon,
  InfoIcon,
  LayersIcon,
  LinkIcon,
  MarkIcon,
  MicIcon,
  MoreHorizontalIcon,
  PlayIcon,
  PlugIcon,
  PrototypeModeIcon,
  PulseIcon,
  RedoStepIcon,
  SearchIcon,
  SlidersIcon,
  SparkIcon,
  TextIcon,
  UndoStepIcon,
  VectorIcon,
  ZoomInIcon,
} from '../ui/icons'
import { ReviewBar } from './ReviewBar'
import { BarSeparator, askPill, barButton, barSurface } from './barParts'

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

/** The label of a tooltip, with the key that does the same in a cap. */
export function ShortcutLabel({ label, keys }: { label: string; keys?: string }) {
  return (
    <span className="flex items-center gap-2">
      {label}
      {keys && <Kbd className="-mr-1 bg-fill-2">{keys}</Kbd>}
    </span>
  )
}

/** What the "…" menu can open: the page's own dialogs and panels. */
export interface EditorBarMenu {
  onConnectAi?: () => void
  /** a phone has no Play in its top line: Present lives here */
  onPresent?: () => void
  motionOpen?: boolean
  onToggleMotion?: () => void
  onPageSettings?: () => void
  /** opens Ask on one of its views */
  onOpenView: (view: AskView) => void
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
  composerOpen,
  askPressed,
  onAsk,
  onTalk,
  onDictate,
  menu,
  className,
}: {
  canvasId: string
  guest: boolean
  /** the conversation, and its field, is in view */
  composerOpen: boolean
  /** whether what its button opens is open: the line beside what is picked, or Ask on a phone.
   *  The button closes it too */
  askPressed?: boolean
  /** the line, Ask on a phone, or the comments of a person who cannot edit */
  onAsk: () => void
  /** Talk is pressed, and will listen: on a computer the field comes in view first.
   *  A phone's sheet waits for the first words */
  onTalk?: () => void
  /** Talk heard something: the page writes it into the composer */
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
    <Toolbar aria-label={t('stage.canvasTools')} data-editor-bar="" className={cn(barSurface, className)}>
      {!guest && canEdit && (
        <AskButtons
          canvasId={canvasId}
          composerOpen={composerOpen}
          askPressed={askPressed}
          onAsk={onAsk}
          onTalk={onTalk}
          onDictate={onDictate}
        />
      )}
      {!guest && !canEdit && (
        <Button aria-pressed={askPressed} className={cn(askPill, 'max-sm:w-auto max-sm:px-3')} onClick={onAsk}>
          <CommentIcon />
          {t('panels.activityComments')}
        </Button>
      )}
      {!guest && <BarSeparator />}
      {/* one fill slides between the tools; the buttons stay transparent */}
      <div className="relative flex flex-none items-center">
        <ToolbarHighlight activeKey={tool} className="rounded-control bg-fill-2" />
        {tools.map((entry) => {
          const meta = toolMeta(entry.id)
          const label = t(meta.label)
          return (
            <Tooltip key={entry.id} label={<ShortcutLabel label={label} keys={meta.key} />} side="top">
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
          )
        })}
      </div>
      <BarSeparator />
      <MoreMenu canvasId={canvasId} guest={guest} lit={menuTool} menu={menu} />
    </Toolbar>
  )
}

/** Talk (dictation, where the browser can) and Ask. */
function AskButtons({
  canvasId,
  composerOpen,
  askPressed,
  onAsk,
  onTalk,
  onDictate,
}: {
  canvasId: string
  composerOpen: boolean
  askPressed: boolean | undefined
  onAsk: () => void
  onTalk: (() => void) | undefined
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
  /* a field out of view must not keep the microphone. A phone's comes with the
     first words, so it has not left before them */
  useEffect(() => {
    if (!composerOpen && listening && (onTalk || !fresh.current)) stop()
  }, [composerOpen, listening, stop, onTalk])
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
            data-talk=""
            aria-pressed={listening}
            aria-label={listening ? t('editor.talkStop') : t('editor.talk')}
            className={askPill}
            onClick={() => {
              if (!listening) {
                fresh.current = true
                onTalk?.()
              }
              dictation.toggle()
            }}
          >
            <MicIcon className={cn(listening && 'animate-[status-pulse_1.6s_ease-in-out_infinite]')} />
            {/* a phone keeps the glyph only, so the tools stay in reach */}
            <span className="max-sm:sr-only">{listening ? t('editor.talkListening') : t('editor.talk')}</span>
          </Button>
        </Tooltip>
      )}
      <Tooltip
        label={<ShortcutLabel label={t(onTalk ? 'actions.askBeside' : 'editor.askTitle')} keys="/" />}
        side="top"
      >
        <Button
          data-ask=""
          data-canvas={canvasId}
          aria-pressed={askPressed}
          aria-expanded={askPressed}
          className={askPill}
          onClick={onAsk}
        >
          <SparkIcon />
          <span className="max-sm:sr-only">{t('editor.ask')}</span>
        </Button>
      </Tooltip>
    </>
  )
}

const action = (id: string) => ACTIONS.find((a) => a.id === id)!

/** Prototype mode is also a part of the settings of a picked element. With the
 *  conversation in their place, turning it on brings them back. */
function togglePrototype(on: boolean) {
  const s = useStore.getState()
  s.setPrototypeMode(on)
  if (on && s.selectedElement && canEditOpenCanvas(s) && !phoneLayout()) showRightTab('settings')
}

/** A row of "…": its glyph, its label, its shortcut. */
function MoreRow({
  icon,
  label,
  keys,
  onSelect,
}: {
  icon: ReactNode
  label: string
  keys?: string
  onSelect: () => void
}) {
  return (
    <DropdownMenuItem onSelect={onSelect}>
      <MenuGlyph>{icon}</MenuGlyph>
      <span className="min-w-0 flex-1">{label}</span>
      {keys && <MenuKeys>{keys}</MenuKeys>}
    </DropdownMenuItem>
  )
}

/** A toggle of "…": the same row, its check before the shortcut. */
function MoreToggle({
  icon,
  label,
  keys,
  checked,
  onSelect,
  ...props
}: {
  icon: ReactNode
  label: string
  keys?: string
  checked: boolean
  onSelect: () => void
  'aria-label'?: string
  'aria-keyshortcuts'?: string
  'data-tool'?: string
}) {
  return (
    <DropdownMenuCheckboxItem
      indicator="end"
      checked={checked}
      keys={keys && <MenuKeys>{keys}</MenuKeys>}
      onSelect={onSelect}
      {...props}
    >
      <MenuGlyph>{icon}</MenuGlyph>
      <span className="min-w-0 flex-1">{label}</span>
    </DropdownMenuCheckboxItem>
  )
}

/** A group's quiet heading in "…". */
function MoreCaption({ children }: { children: ReactNode }) {
  return <DropdownMenuCaption className="font-medium text-ink-3">{children}</DropdownMenuCaption>
}

/** "…": everything the bar does not show, in four short groups, every row
 *  led by its glyph. Nothing here is a bare grey row: a command that cannot
 *  run right now says why on hover. */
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
  const openThreads = useOpenThreadCount()
  const row = (id: string, label: PlainMessageKey, icon: ReactNode, reason?: string) => (
    <ActionRow action={action(id)} label={t(label)} icon={<MenuGlyph>{icon}</MenuGlyph>} reason={reason} />
  )
  const pen = toolMeta('path')
  const zoom = toolMeta('zoom')
  /* a row picked with a pointer does not send focus back to "…": the focus
     would open its tooltip over whatever the row opened (the player, a
     panel). A keyboard pick or Esc still returns focus, as it must. */
  const pointerPick = useRef(false)
  return (
    <DropdownMenu modal={false}>
      <Tooltip label={t('editor.moreTitle')} side="top">
        <DropdownMenuTrigger asChild>
          <ToolbarButton
            aria-label={t('editor.more')}
            data-editor-more=""
            data-lit={lit ? '' : undefined}
            className={cn(barButton, 'flex-none data-[lit]:bg-fill-2 data-[lit]:text-ink data-[state=open]:bg-fill-2')}
          >
            <MoreHorizontalIcon />
          </ToolbarButton>
        </DropdownMenuTrigger>
      </Tooltip>
      <DropdownMenuContent
        side="top"
        align="end"
        width="lg"
        sideOffset={10}
        data-editor-menu=""
        /* Esc closes the menu alone: what is picked keeps its settings */
        onEscapeKeyDown={(e) => e.stopPropagation()}
        onPointerUp={() => {
          pointerPick.current = true
        }}
        onKeyDown={() => {
          pointerPick.current = false
        }}
        onCloseAutoFocus={(event) => {
          /* a list that a key opened from here has the keyboard already */
          const inList = !!document.activeElement?.closest('[data-right-list]')
          if (pointerPick.current || inList) event.preventDefault()
          pointerPick.current = false
        }}
      >
        {canEdit && (
          <>
            <MoreCaption>{t('editor.moreEdit')}</MoreCaption>
            {row('undo', 'actions.undo', <UndoStepIcon />)}
            {row('redo', 'actions.redo', <RedoStepIcon />)}
            <DropdownMenuSeparator />
          </>
        )}
        <MoreCaption>{t('editor.moreTools')}</MoreCaption>
        {toolAllowed('path', role) && (
          <MoreToggle
            aria-label={t(pen.label)}
            aria-keyshortcuts={pen.key}
            data-tool="path"
            icon={<VectorIcon />}
            label={t(pen.label)}
            keys={pen.key}
            checked={tool === 'path'}
            onSelect={() => useStore.getState().setTool(tool === 'path' ? 'select' : 'path')}
          />
        )}
        <MoreToggle
          icon={<ZoomInIcon />}
          label={t('editor.zoomTool')}
          keys={zoom.key}
          checked={tool === 'zoom'}
          onSelect={() => useStore.getState().setTool(tool === 'zoom' ? 'select' : 'zoom')}
        />
        <MoreToggle
          icon={<PrototypeModeIcon />}
          label={t('canvas.prototypeMode')}
          checked={prototypeMode}
          onSelect={() => togglePrototype(!prototypeMode)}
        />
        <DropdownMenuSeparator />
        <MoreCaption>{t('editor.moreCanvas')}</MoreCaption>
        {row('layers-panel', phoneLayout() ? 'canvas.layers' : actionLabel(action('layers-panel')), <LayersIcon />)}
        {menu.onPresent && <MoreRow icon={<PlayIcon />} label={t('actions.present')} onSelect={menu.onPresent} />}
        {!guest && canEdit && row('import', 'actions.import', <AddFileIcon />)}
        {!guest && row('export', 'actions.export', <ImagesIcon />)}
        {menu.onToggleMotion && (
          <MoreToggle
            icon={<ClapperboardIcon />}
            label={t('motion.open')}
            checked={!!menu.motionOpen}
            onSelect={menu.onToggleMotion}
          />
        )}
        {menu.onPageSettings && (
          <MoreRow icon={<SlidersIcon />} label={t('editor.pageSettings')} onSelect={menu.onPageSettings} />
        )}
        {row('find', 'actions.find', <SearchIcon />)}
        {row('version-history', 'actions.versionHistory', <ClockIcon />, t('editor.versionHistoryReason'))}
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <MenuGlyph>
              <InfoIcon />
            </MenuGlyph>
            <span className="min-w-0 flex-1">{t('editor.canvasInfo')}</span>
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="w-[min(260px,calc(100vw-24px))]">
            <MoreCaption>{t('editor.canvasIdCaption')}</MoreCaption>
            <p data-canvas-id="" className="m-0 truncate px-2.5 pb-1.5 text-caption text-ink-2 select-all">
              {canvasId}
            </p>
            <MoreRow
              icon={<CopyIcon />}
              label={t('canvas.copyId')}
              onSelect={() => menu.onCopy(canvasId, t('canvas.idCopied'))}
            />
            <MoreRow
              icon={<LinkIcon />}
              label={t('canvas.copyLink')}
              onSelect={() => menu.onCopy(`${location.origin}/c/${canvasId}`, t('canvas.linkCopied'))}
            />
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        {!guest && (
          <>
            <DropdownMenuSeparator />
            <MoreCaption>{t('editor.moreAgents')}</MoreCaption>
            {menu.onConnectAi && (
              <MoreRow icon={<PlugIcon />} label={t('canvas.connectAi')} onSelect={menu.onConnectAi} />
            )}
            <MoreRow icon={<BulletListIcon />} label={t('runs.title')} onSelect={() => menu.onOpenView('runs')} />
            {canEdit && (
              <>
                <MoreRow
                  icon={<PulseIcon />}
                  label={t('editor.agentActivity')}
                  onSelect={() => menu.onOpenView('activity')}
                />
                <MoreRow
                  icon={<BookOpenIcon />}
                  label={t('editor.memory')}
                  onSelect={() => menu.onOpenView('memory')}
                />
                <MoreRow icon={<CreditCardIcon />} label={t('usage.tab')} onSelect={() => menu.onOpenView('usage')} />
              </>
            )}
            <MoreRow
              icon={<CommentIcon />}
              label={
                openThreads ? t('panels.activityCommentsOpen', { count: openThreads }) : t('panels.activityComments')
              }
              onSelect={() => menu.onOpenView('comments')}
            />
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
