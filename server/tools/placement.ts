import type { Canvas, Frame } from '../../shared/types.ts'
import { pageFrames } from '../../shared/pages.ts'

/* Where a resident run puts a frame it creates without a position. */

export interface FramePlacement {
  pageId: string
  /** a canvas comment's pin — a new frame lands beside it */
  near?: { x: number; y: number }
}

/* a new frame beside a pin: this far to its right, and this far down from
   anything it would otherwise overlap */
const BESIDE_PIN = 40
const PLACE_STEP = 40

/** A spot for a `width`×`height` frame to the right of `near` that does not
 *  overlap any frame already on the page: it moves down in steps until it
 *  is clear, so a crowded spot never hides the new frame under an old one. */
export function placeBeside(
  near: { x: number; y: number },
  size: { width: number; height: number },
  frames: Frame[],
): { x: number; y: number } {
  const x = near.x + BESIDE_PIN
  const overlaps = (y: number) =>
    frames.some((f) => x < f.x + f.width && x + size.width > f.x && y < f.y + f.height && y + size.height > f.y)
  let y = near.y
  while (overlaps(y)) y += PLACE_STEP
  return { x, y }
}

/** What the create_frame tool asks for, placed: the model's own x/y win,
 *  otherwise the run's placement (the comment's page, and beside its pin). */
export function createFrameInput(
  raw: { name?: string; width?: number; height?: number; html: string; x?: number; y?: number },
  placement: FramePlacement | undefined,
  canvas: Canvas | undefined,
) {
  const size = { width: Number(raw.width) || 800, height: Number(raw.height) || 500 }
  const chosen = Number.isFinite(raw.x) && Number.isFinite(raw.y) ? { x: Number(raw.x), y: Number(raw.y) } : undefined
  const beside =
    !chosen && placement?.near && canvas
      ? placeBeside(placement.near, size, pageFrames(canvas, placement.pageId))
      : undefined
  return {
    name: String(raw.name || 'Frame'),
    ...size,
    html: raw.html,
    ...(placement ? { pageId: placement.pageId } : {}),
    ...(chosen ?? beside ?? {}),
  }
}
