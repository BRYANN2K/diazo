import { toLocal, GROUP_WINDOW_MS, type InkPoint } from '../../shared/reviewInk'
import { SKETCH_GAP_PX, fromBox } from '../../shared/sketch'
import type { Drawing, PenPage } from './drawings'
import { boxOfSketch, isKeptSketch, openSketch, type Kept } from './keptComments'
import { writtenComment } from './markWindow'

/**
 * Which stroke joins a sketch: one that starts in its box, or less than 24px from it on the
 * screen, while its window is open, however long one waits (docs/DESIGN.md, "What one draws").
 */

/** The comment one is writing, when it is a sketch. */
function writtenSketch(): Kept | null {
  const kept = writtenComment()
  return kept && isKeptSketch(kept) ? kept : null
}

export const isSketchOpen = () => writtenSketch() !== null

export interface SketchJoined {
  kept: Kept
  /** the sketch before the stroke */
  open: Drawing
  /** what a press that stays still is there (`markPress`) */
  sketch: { isInBox: boolean; isJustDrawn: boolean }
}

/** The open sketch, when a stroke that starts at this point of the page belongs to it. */
export function sketchToJoin(start: InkPoint, startedAt: number, page: PenPage, zoom: number): SketchJoined | null {
  const kept = writtenSketch()
  const open = kept && openSketch(kept, page)
  const box = open && boxOfSketch(open)
  const { frame } = open?.about ?? {}
  if (!open || !box || !frame) return null
  const gap = fromBox(box, toLocal([start], frame)[0]!, zoom)
  if (gap >= SKETCH_GAP_PX) return null
  return { kept, open, sketch: { isInBox: gap === 0, isJustDrawn: startedAt - open.endedAt <= GROUP_WINDOW_MS } }
}
