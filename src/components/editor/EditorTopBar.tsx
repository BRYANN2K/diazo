import type { CSSProperties } from 'react'
import type { Presence } from '../../../shared/types'
import { useStore } from '../../lib/store'
import { api } from '../../lib/api'
import { PRESENT_SHORTCUT_HINT } from '../../lib/keys'
import { useT } from '../../lib/i18n'
import { cn } from '@/lib/utils'
import { MainMenu } from '../MainMenu'
import { DiazoMark } from '../Logo'
import { TopBarTitle } from '../TopBar'
import { PeerAvatars, PresenceFace } from '../PeerAvatars'
import { Badge } from '../ui/badge'
import { Button } from '../ui/button'
import { Tooltip } from '../ui/tooltip'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu'
import { ChevronDownIcon, LayersIcon, PlayIcon } from '../ui/icons'
import { ShortcutLabel } from './EditorBar'

/** The 32px round icon button of the top line. */
const lineButton =
  'press size-8 rounded-pill p-0 text-ink-2 hover:bg-well hover:text-ink aria-pressed:bg-well aria-pressed:text-ink [&_svg]:size-[18px]'

/**
 * The editor's top line (Abyss, mockup 08): one quiet row over the canvas,
 * no islands. On the left the Diazo mark (the main menu: home, Settings,
 * every command, help and the shortcuts), the canvas name, "/ page" and the
 * Layers toggle; on the right who is here (the agents too), Play and Share.
 * Only its controls take the pointer: the gaps pan and select as canvas.
 */
export function EditorTopBar({
  guest,
  readOnly,
  role,
  connected,
  docked,
  hidden,
  me,
  others,
  playFrom,
  playFromFrame,
  onRenameSelf,
  onPlay,
  onShare,
  style,
}: {
  guest: boolean
  readOnly: boolean
  role: string
  connected: boolean
  docked: boolean
  hidden: boolean
  me: { name: string; image?: string; color: string }
  others: Presence[]
  /** the frame Play starts on, if any */
  playFrom: string | null
  /** Play starts on the selected frame rather than the flow's start */
  playFromFrame: boolean
  onRenameSelf: () => void
  onPlay: () => void
  onShare: () => void
  style?: CSSProperties
}) {
  const t = useT()
  const layersOpen = useStore((s) => s.layersOpen)
  const setLayersOpen = useStore((s) => s.setLayersOpen)
  return (
    <header
      data-editor-top=""
      className={cn(
        'absolute inset-x-0 top-0 z-40 flex h-[72px] items-center gap-3 px-5 max-md:h-14 max-md:gap-2 max-md:px-2',
        docked
          ? 'h-14 border-b border-line-soft bg-surface max-md:h-14'
          : 'pointer-events-none [&>*]:pointer-events-auto',
        hidden && 'hidden',
      )}
      style={style}
    >
      <div className="flex min-w-0 items-center gap-1.5">
        <MainMenu
          guest={guest}
          trigger={
            <Button
              variant="bare"
              className="press size-9 flex-none rounded-control p-0 hover:bg-well data-[state=open]:bg-well"
              aria-label={t('actions.mainMenu')}
              title={t('actions.mainMenu')}
            >
              <DiazoMark size={24} tone="color" className="block" />
            </Button>
          }
        />
        <CanvasName readOnly={readOnly} />
        <span aria-hidden className="text-heading text-ink-3 max-xs:hidden">
          /
        </span>
        <PagePicker />
        <Tooltip label={<ShortcutLabel label={t('editor.layersToggle')} keys="L" />} side="bottom">
          <Button
            variant="bare"
            data-layers-toggle=""
            aria-label={t('editor.layersToggle')}
            aria-pressed={layersOpen}
            className={cn(lineButton, 'ml-1 flex-none')}
            onClick={() => setLayersOpen(!layersOpen)}
          >
            <LayersIcon />
          </Button>
        </Tooltip>
        {readOnly && (
          <Badge tone="outline" className="ml-1 flex-none" title={t('canvas.readOnlyBadgeTitle')}>
            {role === 'comment' ? t('canvas.canComment') : t('canvas.viewOnly')}
          </Badge>
        )}
        {!connected && (
          <span role="status" className="ml-1 flex-none text-caption text-danger">
            {t('canvas.reconnecting').replace(/^—\s*/, '')}
          </span>
        )}
      </div>
      <div className="ml-auto flex flex-none items-center gap-3 max-md:gap-1.5">
        <span
          data-presence=""
          className="flex items-center max-sm:hidden"
          title={others.map((p) => p.name).join(', ') || t('canvas.justYou')}
        >
          {!guest && (
            <Button
              variant="bare"
              className="relative z-[1] size-auto rounded-pill p-0 hover:bg-transparent"
              title={t('canvas.youAre', { name: me.name })}
              aria-label={t('canvas.changeDisplayName')}
              onClick={onRenameSelf}
            >
              <PresenceFace name={me.name} image={me.image} color={me.color} kind="user" size={26} />
            </Button>
          )}
          {others.length > 0 && (
            <span className={cn('flex items-center', !guest && '-ml-[7px]')}>
              <PeerAvatars others={others} />
            </span>
          )}
        </span>
        <Tooltip
          label={
            playFrom
              ? `${playFromFrame ? t('canvas.presentFromFrame') : t('canvas.presentPrototype')} · ${PRESENT_SHORTCUT_HINT}`
              : t('canvas.addFrameToPresent')
          }
          side="bottom"
          align="end"
        >
          <span className="inline-flex">
            <Button
              variant="bare"
              aria-label={t('canvas.presentPrototypeLabel')}
              disabled={!playFrom}
              className={lineButton}
              onClick={onPlay}
            >
              <PlayIcon />
            </Button>
          </span>
        </Tooltip>
        {!guest && (
          <Button variant="primary" className="press h-8 rounded-pill px-3.5 text-body" onClick={onShare}>
            {t('canvas.share')}
          </Button>
        )}
      </div>
    </header>
  )
}

/* The canvas title doubles as its rename field. */
function CanvasName({ readOnly }: { readOnly: boolean }) {
  const canvas = useStore((s) => s.canvas)
  return (
    <TopBarTitle
      editor
      readOnly={readOnly}
      loading={!canvas}
      value={canvas?.name ?? ''}
      onCommit={(name) => {
        if (!canvas) return
        api.renameCanvas(canvas.id, name).catch(console.error)
        useStore.getState().renameCanvasLocal(name)
      }}
    />
  )
}

/** "/ Website ˅": the open page, and a menu of the canvas's pages. */
function PagePicker() {
  const pages = useStore((s) => s.canvas?.pages ?? [])
  const activePageId = useStore((s) => s.activePageId)
  const setActivePage = useStore((s) => s.setActivePage)
  const t = useT()
  const active = pages.find((page) => page.id === activePageId)
  if (pages.length < 2)
    return <span className="min-w-0 truncate text-heading text-ink-2 max-xs:hidden">{active?.name ?? ''}</span>
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="bare"
          className="h-8 min-w-0 gap-1 rounded-control px-1.5 text-heading font-normal text-ink-2 hover:bg-well hover:text-ink max-xs:hidden"
          aria-label={t('canvas.pagePickerAria', { page: active?.name ?? '' })}
        >
          <span className="truncate">{active?.name ?? ''}</span>
          <ChevronDownIcon className="size-3.5 flex-none text-ink-3" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent width="md" align="start">
        <DropdownMenuRadioGroup value={activePageId ?? ''} onValueChange={setActivePage}>
          {pages.map((page) => (
            <DropdownMenuRadioItem key={page.id} value={page.id}>
              {page.name}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
