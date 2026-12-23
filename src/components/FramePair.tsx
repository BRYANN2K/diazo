import { useEffect, useMemo, useState } from 'react'
import type { FrameSides, ReadSide } from '@/hooks/use-frame-sides'
import { cn } from '@/lib/utils'
import { isCanvasElement } from '../lib/drawing'
import { fitPair, type FrameSide, type Size } from '../lib/framePair'
import { useT } from '../lib/i18n'
import { stillPage } from '../lib/stillPage'
import { frostedSurface } from './ui/icon-button'
import { FrameIcon } from './ui/icons'
import { Skeleton } from './ui/skeleton'

/** A page that never says it is loaded is shown all the same. */
const SHOWN_ANYWAY_MS = 800

/** A state of a frame as a page to look at: its HTML at its own size, drawn at
 *  `scale`. Nothing in it can be reached, and it holds still unless it
 *  `plays`. */
export function StillFrame({
  side,
  scale,
  title,
  plays = false,
}: {
  side: FrameSide
  scale: number
  title: string
  plays?: boolean
}) {
  const [shown, setShown] = useState(false)
  const page = useMemo(() => stillPage(side.html, { plays }), [side.html, plays])
  useEffect(() => {
    const timer = window.setTimeout(() => setShown(true), SHOWN_ANYWAY_MS)
    return () => window.clearTimeout(timer)
  }, [])
  const shape = isCanvasElement(side.html)
  return (
    <div className="relative flex-none" style={{ width: side.width * scale, height: side.height * scale }}>
      {!shown && <Skeleton className="absolute inset-0 rounded-none" />}
      <iframe
        title={title}
        srcDoc={page}
        sandbox="allow-scripts"
        tabIndex={-1}
        loading="lazy"
        onLoad={() => setShown(true)}
        className={cn(
          'pointer-events-none absolute top-0 left-0 origin-top-left border-0 transition-opacity duration-base',
          !shown && 'opacity-0',
          /* a page has white under it; a shape stands on the canvas, and would
             get a white ground of its own in another scheme than its page's */
          shape ? 'bg-canvas scheme-light' : 'bg-white',
        )}
        style={{ width: side.width, height: side.height, transform: `scale(${scale})` }}
      />
    </div>
  )
}

/** What stands in for a picture there is none of; `label` where it is all there
 *  is to see. */
export function NoPicture({ label, className }: { label?: string; className?: string }) {
  return (
    <span
      {...(label ? { role: 'img', 'aria-label': label, title: label } : {})}
      className={cn('grid size-full place-items-center bg-fill-2 text-ink-3', className)}
    >
      <FrameIcon className="size-4" />
    </span>
  )
}

/** The two sides of a change, in the order they are read; a frame that was
 *  made has only what it became. */
export function sidesOf({ before, after }: FrameSides, created: boolean): { side: ReadSide; after: boolean }[] {
  return created
    ? [{ side: after, after: true }]
    : [
        { side: before, after: false },
        { side: after, after: true },
      ]
}

export const isRead = (side: ReadSide): side is FrameSide => !!side

/** The edge of what an agent left for a person to decide on. */
export const LEFT_EDGE = 'ring-1 ring-signal/60'

/** Room under a short picture for the word on it, and the height from which a
 *  picture has that room itself. */
const LABEL_ROOM = 26
const LABEL_FITS = 96
const LABEL_WIDTH = 64

/** Before and after, small and at one scale, each within `box`; a frame that
 *  was made alone, without a word on it. */
export function FramePair({
  sides,
  created,
  box,
  pending,
}: {
  sides: FrameSides
  created: boolean
  box: Size
  /** nobody has decided on it: its new state wears the blue edge */
  pending: boolean
}) {
  const t = useT()
  const shown = sidesOf(sides, created)
  const { scale, boxes } = fitPair(shown.map(({ side }) => side).filter(isRead), box)
  /* a side still on its way, or that is not there, is as big as the other */
  const spare = boxes[0] ?? { width: box.width, height: box.width * 0.625 }
  let drawn = 0
  return (
    <div className="flex items-start gap-2">
      {shown.map(({ side, after }) => {
        const { width, height } = side ? boxes[drawn++]! : spare
        const label = t(after ? 'replay.after' : 'replay.before')
        return (
          <figure
            key={label}
            data-frame-side={after ? 'after' : 'before'}
            className={cn(
              'relative m-0 flex flex-none justify-center overflow-hidden rounded-tag bg-fill',
              after && pending ? LEFT_EDGE : 'shadow-ring',
            )}
            style={{
              width: created ? width : Math.max(width, LABEL_WIDTH),
              height: created ? height : Math.max(height, Math.min(height + LABEL_ROOM, LABEL_FITS)),
            }}
          >
            {side && <StillFrame side={side} scale={scale} title={label} />}
            {side === undefined && <Skeleton className="size-full rounded-none" />}
            {side === null && <NoPicture label={t('panels.runFrameNoPicture')} />}
            {!created && (
              <figcaption
                className={cn(
                  frostedSurface,
                  'absolute bottom-1.5 left-1.5 rounded-tag px-1.5 text-caption/[16px] text-ink',
                )}
              >
                {label}
              </figcaption>
            )}
          </figure>
        )
      })}
    </div>
  )
}
