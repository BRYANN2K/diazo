import type { Presence } from '../../../shared/types'
import { PRESENT_SHORTCUT_HINT } from '../../lib/keys'
import { toggleLayers, useLayersOpen } from '../../lib/layersOpen'
import { useT } from '../../lib/i18n'
import { useStore } from '../../lib/store'
import { cn } from '@/lib/utils'
import { PeerAvatars, PresenceFace } from '../PeerAvatars'
import { Button } from '../ui/button'
import { LayersIcon, PlayIcon } from '../ui/icons'
import { Tooltip } from '../ui/tooltip'
import { CanvasName, MarkMenu, PagePicker, Reconnecting, RoleBadge } from './CanvasTitle'
import { ShortcutLabel } from './EditorBar'
import { MarkHead } from './PhoneHead'

/** A glyph inside a top island; it takes fill 2 while what it opens is open. */
const lineButton = 'press aria-pressed:bg-fill-2 aria-pressed:text-ink'

/** A top island: 40px with the bar's corners, 6px round its 28px controls (4px
 *  round the 32px ones of a phone). */
const island = 'glass pointer-events-auto flex h-10 min-w-0 items-center gap-0.5 rounded-bar p-1 md:px-1.5'

/**
 * The islands over the top of the canvas, on a phone. At the left: the Diazo mark
 * (the main menu), the canvas name and, where there is room, its page and Layers.
 * At the right: who is here (the agents too), Play and Share. On a computer the
 * heads of the two columns hold these (LeftColumn, RightHead). The gap between
 * the islands is canvas: it pans and selects.
 */
export function EditorTopBar({
  guest,
  readOnly,
  role,
  connected,
  hidden,
  me,
  others,
  playFrom,
  playFromFrame,
  onRenameSelf,
  onPlay,
  onShare,
}: {
  guest: boolean
  readOnly: boolean
  role: string
  connected: boolean
  hidden: boolean
  me: { name: string; image?: string }
  others: Presence[]
  /** the frame Play starts on, if any */
  playFrom: string | null
  /** Play starts on the selected frame rather than the flow's start */
  playFromFrame: boolean
  onRenameSelf: () => void
  onPlay: () => void
  onShare: () => void
}) {
  const t = useT()
  const isMarking = useStore((s) => s.tool === 'mark')
  const canvasId = useStore((s) => s.canvas?.id)
  /* while the pen is on, its head takes the place of the two islands */
  if (isMarking && canvasId && !hidden) return <MarkHead canvasId={canvasId} connected={connected} />
  return (
    <header
      data-editor-top=""
      className={cn(
        'pointer-events-none absolute inset-x-0 top-0 z-40 flex items-start justify-between gap-3 p-3 max-md:gap-2 max-md:p-2',
        hidden && 'hidden',
      )}
    >
      <PhoneTitle guest={guest} readOnly={readOnly} role={role} connected={connected} />
      {/* a guest has neither Share nor a face: on a phone, nothing would be left in it */}
      <div data-top-island="right" className={cn(island, 'ml-auto flex-none gap-1', guest && 'max-sm:hidden')}>
        <span
          data-presence=""
          className="flex items-center px-1 max-sm:hidden"
          title={others.map((p) => p.name).join(', ') || t('canvas.justYou')}
        >
          {!guest && (
            <Button
              variant="bare"
              size="inline"
              className="relative z-[1] rounded-full"
              title={t('canvas.youAre', { name: me.name })}
              aria-label={t('canvas.changeDisplayName')}
              onClick={onRenameSelf}
            >
              <PresenceFace name={me.name} image={me.image} who="you" size={24} />
            </Button>
          )}
          {others.length > 0 && (
            <span className={cn('flex items-center', !guest && '-ml-[3px]')}>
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
          <span className="inline-flex max-sm:hidden">
            <Button
              variant="bare"
              size="icon"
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
          <Button data-share="" className="press" onClick={onShare}>
            {t('canvas.share')}
          </Button>
        )}
      </div>
    </header>
  )
}

/** What a phone's left island holds. */
function PhoneTitle({
  guest,
  readOnly,
  role,
  connected,
}: {
  guest: boolean
  readOnly: boolean
  role: string
  connected: boolean
}) {
  const t = useT()
  const layersOpen = useLayersOpen()
  return (
    <div data-top-island="left" data-canvas-title="" className={island}>
      <MarkMenu guest={guest} />
      <CanvasName readOnly={readOnly} />
      <span aria-hidden className="flex-none px-0.5 text-body text-ink-2 max-sm:hidden">
        /
      </span>
      <PagePicker />
      <Tooltip label={<ShortcutLabel label={t('editor.layersToggle')} keys="L" />} side="bottom">
        <Button
          variant="bare"
          size="icon"
          data-layers-toggle=""
          aria-label={t('editor.layersToggle')}
          aria-pressed={layersOpen}
          className={cn(lineButton, 'flex-none max-sm:hidden')}
          onClick={toggleLayers}
        >
          <LayersIcon />
        </Button>
      </Tooltip>
      {readOnly && <RoleBadge role={role} className="mx-1" />}
      {!connected && <Reconnecting className="mx-1.5" />}
    </div>
  )
}
