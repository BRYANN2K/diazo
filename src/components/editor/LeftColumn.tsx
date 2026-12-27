import type { CSSProperties, ReactNode } from 'react'
import { HEAD_H, type EditorShell } from '../../lib/editorShell'
import { useT } from '../../lib/i18n'
import { usePaper } from '../../lib/paper'
import { useStore } from '../../lib/store'
import { cn } from '@/lib/utils'
import { COLUMN_MIN } from '../../lib/panelWidths'
import { LayersPanel } from '../LayersPanel'
import { Button } from '../ui/button'
import { PanelLeftIcon } from '../ui/icons'
import { Tooltip } from '../ui/tooltip'
import { CanvasName, MarkMenu, PagePicker, Reconnecting, RoleBadge } from './CanvasTitle'
import { ShortcutLabel } from './EditorBar'

interface HeadProps {
  guest: boolean
  readOnly: boolean
  role: string
  connected: boolean
}

/**
 * The one column at the left of the editor, on a computer: which canvas this is
 * at its head, then its tabs. Its head never goes: with the column closed it
 * stays where it is, over the canvas, and its button opens the column again.
 */
export function LeftColumn({
  place,
  docked,
  hidden,
  onAddFrame,
  onResize,
  ...head
}: HeadProps & {
  place: EditorShell['column']
  docked: boolean
  /** ⌘. has hidden the chrome: display:none, so what the column holds is kept */
  hidden: boolean
  onAddFrame: () => void
  onResize: (width: number) => void
}) {
  const t = useT()
  const open = useStore((s) => s.columnOpen)
  const { left, top, bottom, width, max } = place
  return (
    <div data-left-column={open ? 'open' : 'closed'} className={cn(hidden && 'hidden')}>
      <ColumnHead {...head} open={open} style={{ left, top, maxWidth: width, ...(open && { width }) }} />
      {open && (
        <LayersPanel
          guest={head.guest}
          onAddFrame={onAddFrame}
          surface={docked ? 'docked' : 'floating'}
          style={{ left, top, bottom, paddingTop: HEAD_H }}
          resize={{ label: t('canvas.resizeLayers'), edge: 'right', width, min: COLUMN_MIN, max, onResize }}
        />
      )}
    </div>
  )
}

/** The mark, the name of the canvas, its page, what one may do here, and the
 *  button of the column. Short of room, the page is cut first, then the canvas.
 *  Over the canvas each thing lies on the colour of the ground, which cannot be
 *  seen there and keeps it readable over a frame; the rest of the head is
 *  canvas, and lets the pointer through. */
function ColumnHead({
  guest,
  readOnly,
  role,
  connected,
  open,
  style,
}: HeadProps & { open: boolean; style: CSSProperties }) {
  const t = useT()
  const paper = usePaper()
  const setColumnOpen = useStore((s) => s.setColumnOpen)
  const over = !open && paper.background
  return (
    <div
      data-canvas-head=""
      data-canvas-title=""
      {...(over && { 'data-page-colour': '', 'data-backdrop': paper.tone })}
      className="pointer-events-none absolute z-40 flex h-12 items-center gap-0.5 px-3"
      style={
        { ...style, '--head-ground': open ? 'transparent' : (paper.background ?? 'var(--ground)') } as CSSProperties
      }
    >
      <Ground className="flex-none">
        <MarkMenu guest={guest} />
      </Ground>
      <Ground>
        <CanvasName readOnly={readOnly} wide />
      </Ground>
      {/* its chevron stays when nothing else of it has room */}
      <Ground className="-ml-1 min-w-7 shrink-[1000]">
        <PagePicker className="max-w-none shrink px-1" />
      </Ground>
      {!connected ? (
        <Ground className="flex-none px-1.5">
          <Reconnecting />
        </Ground>
      ) : (
        readOnly && (
          <Ground className="flex-none">
            <RoleBadge role={role} />
          </Ground>
        )
      )}
      <Ground className={cn('flex-none', open && 'ml-auto')}>
        <Tooltip label={<ShortcutLabel label={t('editor.columnToggle')} keys="L" />} side="bottom">
          <Button
            variant="bare"
            size="icon"
            data-column-toggle=""
            aria-label={t('editor.columnToggle')}
            aria-expanded={open}
            className="press"
            onClick={() => setColumnOpen(!open)}
          >
            <PanelLeftIcon />
          </Button>
        </Tooltip>
      </Ground>
    </div>
  )
}

/** One thing of the head, on the colour of what is behind the head. */
function Ground({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <span className={cn('pointer-events-auto flex h-7 min-w-0 items-center rounded-row bg-(--head-ground)', className)}>
      {children}
    </span>
  )
}
