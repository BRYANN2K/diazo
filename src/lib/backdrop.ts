import { PAGE_BACKGROUND_RE, backgroundTone } from '../../shared/pageBackground'
import type { InkGround } from '../../shared/reviewInk'
import type { ResolvedTheme } from './theme'

/**
 * What is behind the marks drawn over the frames, so that they are black on a
 * light background and white on a dark one. `data-backdrop` carries the answer
 * and src/styles.css turns it into colours. The Stage sets it for the page; a
 * mark over an element sets its own.
 */

/** What a frame's runtime finds behind an element, from its parent up: the
 *  first opaque background as `#rrggbb`; `open` when there is none down to the
 *  document's own canvas; null when a picture or a filter hides the answer. */
export type Backdrop = string | null

const OPEN = 'open'

interface Box {
  x: number
  y: number
  width: number
  height: number
}

/** Whether the four sides of the line round an element fall on the page: it
 *  covers its whole frame, or goes past it on every side. With one side inside
 *  the frame, the element is on the background of its parent like any other. */
export function coversFrame(box: Box, frame: { width: number; height: number }): boolean {
  return box.x <= 0 && box.y <= 0 && box.x + box.width >= frame.width && box.y + box.height >= frame.height
}

/** The `data-backdrop` of a mark over an element. Undefined leaves the page's,
 *  which the mark inherits. Black when the background cannot be known. */
export function backdropTone(
  backdrop: Backdrop | undefined,
  {
    seeThrough,
    box,
    frame,
  }: {
    /** the frame is a standalone element: the page shows through its document */
    seeThrough?: boolean
    /** what the mark goes round, in its frame's px */
    box?: Box
    frame: { width: number; height: number }
  },
): ResolvedTheme | undefined {
  if (box && coversFrame(box, frame)) return undefined
  if (backdrop === OPEN && seeThrough) return undefined
  if (!backdrop || backdrop === OPEN) return 'light'
  return backgroundTone(backdrop)
}

/** What ink lies on, from what a frame answered. Undefined when it cannot be
 *  known: ink there hides what is under it, and is never lost on it. */
export function inkGround(backdrop: unknown, seeThrough: boolean | undefined): InkGround | undefined {
  if (backdrop === OPEN) return seeThrough ? 'page' : 'light'
  return typeof backdrop === 'string' && PAGE_BACKGROUND_RE.test(backdrop) ? backgroundTone(backdrop) : undefined
}
