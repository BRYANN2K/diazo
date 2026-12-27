import { useLayoutEffect, useRef, useState, type ReactNode, type Ref, type RefObject } from 'react'
import { canEditOpenCanvas, roleOf, toolAllowed, useStore, type AskView } from '../../lib/store'
import { useOpenThreadCount } from '../../hooks/use-open-threads'
import { TOOLS, type Tool } from '../../lib/tools'
import { chordHint, firstChord } from '../../lib/actions/chords'
import { ACTIONS } from '../../lib/actions/registry'
import { useAgentAsksYes } from '../../lib/asksYes'
import { togglePrototypeMode, toggleTool } from '../../lib/modes'
import { useIsMobile } from '../../hooks/use-mobile'
import { useT, type PlainMessageKey } from '../../lib/i18n'
import { cn } from '@/lib/utils'
import { useAskDictation } from '../ask/AskDictation'
import { MIC_PULSE } from '../ask/AskField'
import { ActionRow, MenuGlyph, MenuKeys, MenuRow } from '../MainMenu'
import { Button } from '../ui/button'
import { Kbd } from '../ui/kbd'
import { Toolbar, ToolbarButton, ToolbarHighlight } from '../ui/toolbar'
import { Tag } from '../ui/tag'
import { Tooltip } from '../ui/tooltip'
import {
  DropdownMenu,
  DropdownMenuCaption,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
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
  SparkIcon,
  TextIcon,
  UndoStepIcon,
  VectorPathIcon,
  ZoomInIcon,
} from '../ui/icons'
import { ToolStrip } from './ToolStrip'
import { BarSeparator, askPill, barButton, barSurface, toolsSurface } from './barParts'

/* The tools of the bar, in its groups: what one points and marks with, what one draws
   with, and the switches, which have no tool. One list for a computer and a phone, and what
   follows tells the two apart. The held Zoom is in the menu of the zoom, and in the "…" of a phone. */
const TOOL_GROUPS: readonly (readonly Tool[])[] = [
  ['select', 'hand', 'mark'],
  ['frame', 'rectangle', 'circle', 'path', 'text'],
  [],
]

const TOOL_ICONS: Partial<Record<Tool, ReactNode>> = {
  select: <CursorIcon />,
  hand: <HandIcon />,
  mark: <MarkIcon />,
  frame: <FrameIcon />,
  rectangle: <BoxIcon />,
  circle: <CircleIcon />,
  path: <VectorPathIcon />,
  text: <TextIcon />,
}

const toolMeta = (id: Tool) => TOOLS.find((entry) => entry.id === id)!

/** The label of a tooltip, with each key that does the same in a cap. */
export function ShortcutLabel({ label, keys = [] }: { label: string; keys?: string | readonly string[] }) {
  return (
    <span className="flex items-center gap-2">
      {label}
      {!!keys.length && (
        <span className="-mr-1 flex gap-1">
          {[keys].flat().map((key) => (
            <Kbd key={key} className="bg-fill-2">
              {key}
            </Kbd>
          ))}
        </span>
      )}
    </span>
  )
}

/** What the "…" of a phone can open: the page's own dialogs and panels. */
export interface EditorBarMenu {
  onConnectAi?: () => void
  /** a phone has no Play in its top line: Present lives here */
  onPresent?: () => void
  /** opens Ask on one of its views */
  onOpenView: (view: AskView) => void
  onCopyId: () => void
  onCopyLink: () => void
}

interface EditorBarProps {
  canvasId: string
  guest: boolean
  /** whether what its button opens is open: the line beside what is picked, or Ask on a phone.
   *  The button closes it too */
  askPressed?: boolean
  /** the line, Ask on a phone, or there the comments of a person who cannot edit */
  onAsk: () => void
  /** the widest it can be on a computer (lib/editorShell.ts); nothing cuts it without one */
  room?: number
  menu: EditorBarMenu
  className?: string
}

/**
 * The one bar of the editor, centred at the bottom. On a computer it holds the tools
 * and Ask, and nothing else: everything around the canvas is in the two columns, the
 * head and the main menu. A phone has its own, with Talk and "…". Tools a role cannot
 * use are left out.
 */
export function EditorBar(props: EditorBarProps) {
  const phone = useIsMobile()
  /* outlives a window as narrow as a phone, so the tools come back scrolled as they were */
  const scrolledRef = useRef(0)
  return phone ? <PhoneBar {...props} /> : <ToolsBar {...props} scrolledRef={scrolledRef} />
}

/** One tool: its name and its keys under the pointer. */
function BarTool({ id }: { id: Tool }) {
  const t = useT()
  const on = useStore((s) => s.tool === id)
  const setTool = useStore((s) => s.setTool)
  const { label, keys } = toolMeta(id)
  return (
    <Tooltip label={<ShortcutLabel label={t(label)} keys={keys} />} side="top">
      <ToolbarButton
        aria-label={t(label)}
        aria-keyshortcuts={keys.join(' ')}
        aria-pressed={on}
        data-tool={id}
        className={barButton}
        onClick={() => setTool(id)}
      >
        {TOOL_ICONS[id]}
      </ToolbarButton>
    </Tooltip>
  )
}

/** Prototype mode is on beside whatever tool is in use: a switch, with no key. */
function PrototypeSwitch() {
  const t = useT()
  const on = useStore((s) => s.prototypeMode)
  const label = t('canvas.prototypeMode')
  return (
    <Tooltip label={label} side="top">
      <ToolbarButton
        aria-label={label}
        aria-pressed={on}
        data-prototype-switch=""
        className={cn(barButton, 'flex-none', on && 'bg-fill-2 hover:bg-fill-2')}
        onClick={togglePrototypeMode}
      >
        <PrototypeModeIcon />
      </ToolbarButton>
    </Tooltip>
  )
}

/** On a computer: the tools, which scroll where the room is too small, and Ask, which stays. */
function ToolsBar({
  askPressed,
  onAsk,
  room = Infinity,
  className,
  scrolledRef,
}: EditorBarProps & { scrolledRef: RefObject<number> }) {
  const t = useT()
  const role = useStore(roleOf)
  const canEdit = useStore(canEditOpenCanvas)
  const barRef = useRef<HTMLDivElement>(null)
  const askRef = useRef<HTMLButtonElement>(null)
  const [askWidth, setAskWidth] = useState(0)

  /* its word and its key change with the language and the system */
  useLayoutEffect(() => {
    const ask = askRef.current
    if (!ask) return
    const read = () => setAskWidth(ask.offsetWidth + ASK_AIR)
    read()
    const sizes = new ResizeObserver(read)
    sizes.observe(ask)
    return () => sizes.disconnect()
  }, [canEdit])

  /* only somebody who draws has the lines between the groups */
  const groups = (canEdit ? TOOL_GROUPS : [TOOL_GROUPS.flat()]).map((group) =>
    group.filter((id) => toolAllowed(id, role)),
  )
  return (
    <Toolbar
      ref={barRef}
      aria-label={t('stage.canvasTools')}
      data-editor-bar=""
      className={cn(toolsSurface, canEdit && 'pr-1', className)}
    >
      <ToolStrip
        groups={groups}
        drawTool={(id) => <BarTool key={id} id={id} />}
        modes={canEdit ? [<PrototypeSwitch key="prototype" />] : []}
        room={room - (canEdit ? askWidth : 0)}
        scrolledRef={scrolledRef}
        barRef={barRef}
        className={canEdit ? 'rounded-l-bar' : 'rounded-bar'}
      />
      {canEdit && <AskButton ref={askRef} open={askPressed} onClick={onAsk} />}
    </Toolbar>
  )
}

/** the 4px on each side of Ask */
const ASK_AIR = 8

/** The black button at the end of the bar. Outlined while Agent shows one that asks for
 *  a yes: the two looks have the same size, so nothing moves. */
function AskButton({
  ref,
  open,
  onClick,
}: {
  ref: Ref<HTMLButtonElement>
  open: boolean | undefined
  onClick: () => void
}) {
  const t = useT()
  const outlined = useAgentAsksYes()
  const chord = firstChord(action('ask-beside').keys)
  const keys = chord ? chordHint(chord) : undefined
  return (
    <Tooltip label={<ShortcutLabel label={t('actions.askBeside')} keys={keys} />} side="top">
      <Button
        ref={ref}
        data-ask=""
        variant={outlined ? 'default' : 'action'}
        aria-expanded={open}
        aria-keyshortcuts={keys}
        className="gap-2 md:h-9 md:rounded-control md:pr-2.5 md:pl-3"
        onClick={onClick}
      >
        {t('editor.ask')}
        {keys && (
          <Tag tone="you" aria-hidden>
            {keys}
          </Tag>
        )}
      </Button>
    </Tooltip>
  )
}

/** 900px and under, as it is until lot 9: Talk and Ask, the tools, then "…" with the rest. */
function PhoneBar({ canvasId, guest, askPressed, onAsk, menu, className }: EditorBarProps) {
  const t = useT()
  const tool = useStore((s) => s.tool)
  const role = useStore(roleOf)
  const canEdit = useStore(canEditOpenCanvas)
  /* Vector path is in "…" here, with the held Zoom */
  const tools = TOOL_GROUPS.flat().filter((id) => id !== 'path' && toolAllowed(id, role))
  return (
    <Toolbar aria-label={t('stage.canvasTools')} data-editor-bar="" className={cn(barSurface, className)}>
      {!guest && canEdit && <TalkAndAsk askPressed={askPressed} onAsk={onAsk} />}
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
        {tools.map((id) => (
          <BarTool key={id} id={id} />
        ))}
      </div>
      <BarSeparator />
      <MoreMenu canvasId={canvasId} guest={guest} lit={tool === 'path' || tool === 'zoom'} menu={menu} />
    </Toolbar>
  )
}

/** Talk (dictation, where the browser can) and Ask, on a phone. */
function TalkAndAsk({ askPressed, onAsk }: { askPressed: boolean | undefined; onAsk: () => void }) {
  const t = useT()
  const dictation = useAskDictation()
  const { listening } = dictation

  return (
    <>
      {dictation.supported && (
        <Tooltip label={listening ? t('editor.talkStop') : t('editor.talkTitle')} side="top">
          {/* the sheet waits for the first words */}
          <Button
            data-talk=""
            aria-pressed={listening}
            aria-label={listening ? t('editor.talkStop') : t('editor.talk')}
            className={askPill}
            onClick={dictation.toggle}
          >
            <MicIcon className={cn(listening && MIC_PULSE)} />
            {/* a phone keeps the glyph only, so the tools stay in reach */}
            <span className="max-sm:sr-only">{listening ? t('editor.talkListening') : t('editor.talk')}</span>
          </Button>
        </Tooltip>
      )}
      <Tooltip label={<ShortcutLabel label={t('editor.askTitle')} keys="/" />} side="top">
        <Button data-ask="" aria-pressed={askPressed} aria-expanded={askPressed} className={askPill} onClick={onAsk}>
          <SparkIcon />
          <span className="max-sm:sr-only">{t('editor.ask')}</span>
        </Button>
      </Tooltip>
    </>
  )
}

const action = (id: string) => ACTIONS.find((a) => a.id === id)!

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

/** "…" of a phone: everything the bar does not show, in four short groups, every row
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
  const canEdit = useStore(canEditOpenCanvas)
  const openThreads = useOpenThreadCount()
  const row = (id: string, label: PlainMessageKey, icon: ReactNode) => (
    <ActionRow action={action(id)} label={t(label)} icon={<MenuGlyph>{icon}</MenuGlyph>} />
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
          if (pointerPick.current) event.preventDefault()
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
        {canEdit && (
          <MoreToggle
            aria-label={t(pen.label)}
            aria-keyshortcuts={pen.keys[0]}
            data-tool="path"
            icon={<VectorPathIcon />}
            label={t(pen.label)}
            keys={pen.keys[0]}
            checked={tool === 'path'}
            onSelect={() => toggleTool('path')}
          />
        )}
        <MoreToggle
          icon={<ZoomInIcon />}
          label={t('editor.zoomTool')}
          keys={zoom.keys[0]}
          checked={tool === 'zoom'}
          onSelect={() => toggleTool('zoom')}
        />
        {row('prototype-mode', 'canvas.prototypeMode', <PrototypeModeIcon />)}
        <DropdownMenuSeparator />
        <MoreCaption>{t('editor.moreCanvas')}</MoreCaption>
        {row('layers-panel', 'canvas.layers', <LayersIcon />)}
        {menu.onPresent && <MenuRow icon={<PlayIcon />} label={t('actions.present')} onSelect={menu.onPresent} />}
        {!guest && canEdit && row('import', 'actions.import', <AddFileIcon />)}
        {!guest && row('export', 'actions.export', <ImagesIcon />)}
        {row('find', 'actions.find', <SearchIcon />)}
        {row('version-history', 'actions.versionHistory', <ClockIcon />)}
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
            <MenuRow icon={<CopyIcon />} label={t('canvas.copyId')} onSelect={menu.onCopyId} />
            <MenuRow icon={<LinkIcon />} label={t('canvas.copyLink')} onSelect={menu.onCopyLink} />
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        {!guest && (
          <>
            <DropdownMenuSeparator />
            <MoreCaption>{t('editor.moreAgents')}</MoreCaption>
            {menu.onConnectAi && (
              <MenuRow icon={<PlugIcon />} label={t('canvas.connectAi')} onSelect={menu.onConnectAi} />
            )}
            <MenuRow icon={<BulletListIcon />} label={t('runs.title')} onSelect={() => menu.onOpenView('runs')} />
            {canEdit && (
              <>
                <MenuRow
                  icon={<PulseIcon />}
                  label={t('editor.agentActivity')}
                  onSelect={() => menu.onOpenView('activity')}
                />
                <MenuRow
                  icon={<BookOpenIcon />}
                  label={t('editor.memory')}
                  onSelect={() => menu.onOpenView('memory')}
                />
                <MenuRow icon={<CreditCardIcon />} label={t('usage.tab')} onSelect={() => menu.onOpenView('usage')} />
              </>
            )}
            <MenuRow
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
