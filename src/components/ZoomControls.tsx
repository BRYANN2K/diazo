import { useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { useStore } from '../lib/store'
import { useIsMobile } from '../hooks/use-mobile'
import { useQuietReturn } from '../hooks/use-quiet-return'
import { ALT_KEY, MOD_KEY, SHIFT_KEY } from '../lib/keys'
import { toggleTool } from '../lib/modes'
import { parseZoomPercent } from '../lib/viewOptions'
import { cn } from '../lib/utils'
import { Ground } from './editor/HeadGround'
import { Button } from './ui/button'
import { MenuHint } from './ui/menu'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './ui/dropdown-menu'
import { ToolbarButton } from './ui/toolbar'
import { Input } from './ui/input'
import { Tooltip } from './ui/tooltip'
import { useT } from '../lib/i18n'

/* The zoom level, quiet text: on a computer in the head at the right, on a
   phone in the bottom right corner of the open canvas. It is the trigger of a menu with a field to type a level, the steps in and
   out, the preset zooms, the fits and what the canvas draws over the
   frames. The Stage writes the percentage into `labelRef` straight
   from its viewport subscription, so pan/zoom never re-renders this. */
export function ZoomControls({
  labelRef,
  hidden,
  onZoomIn,
  onZoomOut,
  onZoomTo,
  onFit,
  onFitSelection,
  slot,
}: {
  labelRef: RefObject<HTMLSpanElement | null>
  /** ⌘. has hidden the chrome: display:none, so the label ref stays mounted */
  hidden: boolean
  onZoomIn: () => void
  onZoomOut: () => void
  onZoomTo: (zoom: number) => void
  onFit: () => void
  onFitSelection: () => void
  /** on a computer, its place in the head at the right (RightHead) */
  slot: HTMLElement | null
}) {
  const t = useT()
  const isMobile = useIsMobile()
  const hasSelection = useStore((s) => s.selectedIds.length > 0)
  const rulers = useStore((s) => s.rulers)
  const zoomTool = useStore((s) => s.tool === 'zoom')
  const toggleRulers = useStore((s) => s.toggleRulers)
  const viewOptions = useStore((s) => s.viewOptions)
  const toggleViewOption = useStore((s) => s.toggleViewOption)
  const [open, setOpen] = useState(false)
  const quietReturn = useQuietReturn()
  /* the typed level, seeded with the current one each time the menu opens */
  const [draft, setDraft] = useState('')
  function onOpenChange(next: boolean) {
    if (next) setDraft(`${Math.round(useStore.getState().viewport.zoom * 100)}%`)
    setOpen(next)
  }
  function applyDraft() {
    const zoom = parseZoomPercent(draft)
    if (zoom === null) return
    onZoomTo(zoom)
    setOpen(false)
  }
  /* phones have no room for shortcut hints, and no keyboard to use them */
  const hint = (keys: string) => !isMobile && <MenuHint>{keys}</MenuHint>

  const menu = (trigger: ReactNode) => (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      {trigger}
      <DropdownMenuContent
        /* Esc closes the menu alone: what is picked keeps its settings */
        onEscapeKeyDown={(e) => e.stopPropagation()}
        side={isMobile ? 'top' : 'bottom'}
        align="end"
        width="md"
        {...(!isMobile && quietReturn.menu)}
      >
        <div className="p-1.5">
          <Input
            inputSize="sm"
            aria-label={t('canvas.zoomLevel')}
            value={draft}
            autoFocus
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              /* the menu's own keys (typeahead, arrows) stay out of the
                   field; Esc still closes the menu */
              if (e.key !== 'Escape') e.stopPropagation()
              if (e.key === 'Enter') applyDraft()
            }}
          />
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={onZoomIn}>
          {t('canvas.zoomIn')}
          {hint(`${MOD_KEY}+`)}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onZoomOut}>
          {t('canvas.zoomOut')}
          {hint(`${MOD_KEY}−`)}
        </DropdownMenuItem>
        {!isMobile && (
          <DropdownMenuCheckboxItem
            indicator="end"
            checked={zoomTool}
            keys={<MenuHint>Z</MenuHint>}
            onSelect={() => {
              /* the next click and the next key are the canvas's */
              quietReturn.skip()
              toggleTool('zoom')
            }}
          >
            <span className="min-w-0 flex-1">{t('canvas.zoomToolRow')}</span>
          </DropdownMenuCheckboxItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={onFit}>
          {t('canvas.zoomToFit')}
          {hint(`${SHIFT_KEY}1`)}
        </DropdownMenuItem>
        <DropdownMenuItem disabled={!hasSelection} onSelect={onFitSelection}>
          {t('canvas.zoomToSelection')}
          {hint(`${SHIFT_KEY}2`)}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onZoomTo(0.5)}>{t('canvas.zoomTo', { percent: 50 })}</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onZoomTo(1)}>
          {t('canvas.zoomTo', { percent: 100 })}
          {hint(`${MOD_KEY}0`)}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onZoomTo(2)}>{t('canvas.zoomTo', { percent: 200 })}</DropdownMenuItem>
        {/* phones show no rulers, so there is nothing to toggle there */}
        {!isMobile && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={toggleRulers}>
              {rulers ? t('canvas.hideRulers') : t('canvas.showRulers')}
              {hint(`${SHIFT_KEY}R`)}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => toggleViewOption('pixelGrid')}>
              {viewOptions.pixelGrid ? t('canvas.hidePixelGrid') : t('canvas.showPixelGrid')}
              {hint(`${SHIFT_KEY}'`)}
            </DropdownMenuItem>
          </>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => toggleViewOption('cursors')}>
          {viewOptions.cursors ? t('canvas.hideCursors') : t('canvas.showCursors')}
          {hint(`${MOD_KEY}${ALT_KEY}\\`)}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => toggleViewOption('comments')}>
          {viewOptions.comments ? t('canvas.hideComments') : t('canvas.showComments')}
          {hint(`${SHIFT_KEY}C`)}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )

  if (isMobile)
    return (
      <div
        data-zoom-controls=""
        /* a phone has no room beside the bar, so it sits 8px above the bar's right
           end, and the run cards leave it room (RunCardStack). A strip takes the whole
           width: the figure goes over it (AskStrip) */
        className={cn(
          'absolute right-3 bottom-[calc(60px+var(--strip-room,0px)+env(safe-area-inset-bottom))] z-[35]',
          hidden && 'hidden',
        )}
      >
        {menu(
          <DropdownMenuTrigger asChild>
            <ToolbarButton
              aria-label={t('canvas.zoomLevel')}
              /* the figure alone on the ground's own colour: the pill cannot be seen
                 over the canvas and keeps the figure readable where a frame passes
                 under it; the bar's surface comes with the pointer */
              className="h-7 min-h-0 w-auto rounded-row bg-ground px-2.5 text-caption text-ink-3 tabular-nums hover:glass hover:text-ink focus-visible:glass sm:h-7 sm:w-auto sm:px-2.5 data-[state=open]:glass data-[state=open]:text-ink"
            >
              <ZoomFigure labelRef={labelRef} />
            </ToolbarButton>
          </DropdownMenuTrigger>,
        )}
      </div>
    )
  if (!slot) return null
  return createPortal(
    /* the widest figure keeps its room, so that nothing in the head slides while
       somebody zooms; the figure ends beside the comments, and what it leaves is canvas */
    <span
      data-zoom-controls=""
      className="grid justify-items-end text-caption tabular-nums *:[grid-area:1/1] before:invisible before:px-(--head-air) before:[grid-area:1/1] before:content-['1600%']"
    >
      <Ground>
        {menu(
          <Tooltip label={t('canvas.zoomLevel')} side="bottom">
            <DropdownMenuTrigger asChild>
              <Button
                variant="bare"
                aria-label={t('canvas.zoomLevel')}
                className="px-(--head-air) text-caption font-normal data-[state=open]:bg-fill-2 data-[state=open]:text-ink md:px-(--head-air)"
              >
                <ZoomFigure labelRef={labelRef} />
              </Button>
            </DropdownMenuTrigger>
          </Tooltip>,
        )}
      </Ground>
    </span>,
    slot,
  )
}

/** The figure the Stage writes into. It writes at each step of the zoom, so a
 *  label that arrives between two steps starts with the zoom there is. */
function ZoomFigure({ labelRef }: { labelRef: RefObject<HTMLSpanElement | null> }) {
  const [first] = useState(() => `${Math.round(useStore.getState().viewport.zoom * 100)}%`)
  return <span ref={labelRef}>{first}</span>
}
