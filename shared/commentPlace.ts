import { frameDesignPoint, frameWorldPoint, type TurnedRect } from './frameRotation.ts'
import { framePageId } from './pages.ts'
import {
  boxOf,
  clipBox,
  commentFrameId,
  isPointedAgain,
  roundBox,
  toLocal,
  unionBox,
  type InkBox,
  type InkPoint,
  type InkStroke,
  type MarkInk,
} from './reviewInk.ts'
import type { Canvas, ElementComment } from './types.ts'

/**
 * Where a comment is now: its page, its point on the canvas and its ink. The pin,
 * the ink, the camera, a link and an agent all ask here, so they agree. A comment
 * about a frame follows it when it is moved, turned, resized or sent to another
 * page; one that is off every frame stays where it was left.
 */

/** The strokes of a drawing where they are on the canvas now. */
export function inkNow(ink: MarkInk, frame: TurnedRect | undefined): readonly InkStroke[] {
  const { local, strokes, turn } = ink
  if (!frame || !local) return strokes
  const points = turn === undefined ? local.map((line) => unturned(line, frame)) : local
  return strokes.map((stroke, i) => {
    const own = points[i]
    return own ? { ...stroke, points: own.map((p) => frameWorldPoint(p, frame)) } : stroke
  })
}

/** The same strokes in the px of the frame, its turn undone: the axes of its HTML and of
 *  its picture, which is never turned. */
export const inkOnFrame = (ink: MarkInk, frame: TurnedRect): InkStroke[] =>
  inkNow(ink, frame).map((stroke) => ({ ...stroke, points: toLocal(stroke.points, frame) }))

/** The bounds of some strokes. */
export const inkBox = (strokes: readonly InkStroke[]): InkBox => unionBox(strokes.map((s) => boxOf(s.points)))

/** Where the pin of a drawing stands: the top right of its ink. */
export const inkCorner = (box: InkBox): InkPoint => ({ x: box.x + box.width, y: box.y })

/** What a comment says of its place. */
export type Placed = Pick<ElementComment, 'frameId' | 'pageId' | 'x' | 'y' | 'ink'>

export interface CommentPlace {
  pageId: string
  /** the point its pin is on, in world px */
  point: InkPoint
  /** its frame is hidden, and it with it */
  hidden: boolean
  /** the ink of a drawing, in world px */
  strokes?: readonly InkStroke[]
}

/** The page a comment is on now: the one its frame is on, else the one it was left on. */
export function commentPageId(
  canvas: Pick<Canvas, 'id' | 'pages' | 'frames'>,
  comment: Pick<Placed, 'frameId' | 'pageId' | 'ink'>,
): string | undefined {
  const frameId = commentFrameId(comment)
  const frame = canvas.frames.find((f) => f.id === frameId)
  return frame ? framePageId(canvas, frame) : comment.pageId
}

/** Where a thread is now. `onFrame` is the point of a clicked one in its frame's px
 *  when something knows better than what was saved: the thing under it may have moved.
 *  Null when its frame is not on the canvas, or when no point is known. */
export function commentPlace(
  canvas: Pick<Canvas, 'id' | 'pages' | 'frames'>,
  comment: Placed,
  onFrame?: InkPoint,
): CommentPlace | null {
  const frameId = commentFrameId(comment)
  const frame = canvas.frames.find((f) => f.id === frameId)
  if (frameId !== undefined && !frame) return null
  const pageId = commentPageId(canvas, comment)
  if (pageId === undefined) return null
  const hidden = !!frame?.hidden
  if (comment.ink && !isPointedAgain(comment)) {
    const strokes = inkNow(comment.ink, frame)
    return { pageId, hidden, strokes, point: inkCorner(inkBox(strokes)) }
  }
  const own = onFrame ?? savedPoint(comment)
  if (!own) return null
  return { pageId, hidden, point: frame ? frameWorldPoint(own, frame) : own }
}

function savedPoint({ x, y }: Placed): InkPoint | undefined {
  return x === undefined || y === undefined ? undefined : { x, y }
}

/** The box of a comment in numbers, for an agent: its ink, cut to the frame when it runs
 *  past it, or the point of a click. In the px of its frame, its turn undone; world px off
 *  every frame. Null when no point is known. */
export function commentBox(comment: Placed, frame: TurnedRect | undefined): InkBox | null {
  if (!comment.ink || isPointedAgain(comment)) {
    const point = savedPoint(comment)
    return point ? roundBox({ ...point, width: 0, height: 0 }) : null
  }
  if (!frame) return roundBox(inkBox(comment.ink.strokes))
  const box = inkBox(inkOnFrame(comment.ink, frame))
  return roundBox(clipBox(box, { x: 0, y: 0, width: frame.width, height: frame.height }) ?? box)
}

/* ---- drawings from before December 2026 ---- */

/** Points measured from the corner of a frame whose turn was left out, in its own axes. */
const unturned = (points: readonly InkPoint[], frame: TurnedRect): InkPoint[] =>
  points.map((p) => frameDesignPoint({ x: frame.x + p.x, y: frame.y + p.y }, frame))

/** Such a drawing with its turn written down, so that it follows its frame from now
 *  on. How far the frame was turned under the pen was not kept: it is taken as it is
 *  now, which leaves the ink where one sees it. Undefined when nothing is missing. */
export function settledInk(ink: MarkInk, frame: TurnedRect): MarkInk | undefined {
  if (!ink.local || ink.turn !== undefined) return undefined
  const turn = frame.rotation ?? 0
  if (!turn) return { ...ink, turn }
  const local = ink.local.map((line) => unturned(line, frame))
  return { ...ink, local, localBbox: unionBox(local.map(boxOf)), turn }
}
