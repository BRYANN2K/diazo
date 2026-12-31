import type { ElementComment } from '../shared/types.ts'
import { inkBox, inkNow, inkOnFrame } from '../shared/commentPlace.ts'
import {
  MAX_STROKES,
  roundBox,
  type InkPoint,
  type InkStroke,
  type MarkInk,
  type MarkRef,
} from '../shared/reviewInk.ts'
import { sketchOf } from '../shared/sketch.ts'
import { parseMarkInput, type MarkFrame } from './reviewInput.ts'

/**
 * One more stroke in a sketch that is saved: its author sends all of them, in the px of their
 * frame, with what the sketch looks like now. What is saved stays as it is and the new ones
 * come after it, so a request that comes twice, or late, adds nothing.
 */

/** The ink a request brings, checked. */
export interface MoreInk {
  ink: MarkInk
  refs: MarkRef[]
}

/** Why strokes cannot be added, for whoever asked. `strokes`: not to this comment, whoever asks. */
export type InkRefusal = { error: string; lock?: 'strokes' }

export const NO_MORE_STROKES = {
  error: 'Strokes are added to a sketch of your own, after the ones it has.',
  lock: 'strokes',
} as const

/** What a request says of the strokes of a comment. `frameOf` finds a frame of its canvas. */
export function parseMoreInk(
  sent: unknown,
  comment: ElementComment,
  frameOf: (id: string) => MarkFrame | undefined,
): MoreInk | InkRefusal {
  const frame = frameOf(comment.ink?.frameId ?? '')
  if (!sketchOf(comment) || !frame) return NO_MORE_STROKES
  if (typeof sent !== 'object' || sent === null) return { error: 'ink must hold the strokes of the sketch' }
  const { strokes, frame: seen, refs, sketch } = sent as Record<string, unknown>
  const body = { strokesIn: 'frame', frameId: frame.id, strokes, frame: seen, refs, sketch }
  const parsed = parseMarkInput(body, frameOf)
  if ('error' in parsed) return { error: parsed.error }
  return { ink: parsed.ink, refs: parsed.refs }
}

/* what a rounding or a simpler line may move, in px of the frame */
const SAME_PX = 2

const isNear = (a: InkPoint | undefined, b: InkPoint | undefined) =>
  !!a && !!b && Math.abs(a.x - b.x) <= SAME_PX && Math.abs(a.y - b.y) <= SAME_PX

const isSameStroke = (a: InkStroke | undefined, b: InkStroke | undefined) =>
  isNear(a?.points[0], b?.points[0]) && isNear(a?.points[a.points.length - 1], b?.points[b.points.length - 1])

/** The ink with the strokes that are new in it. `null` when there is none, `strokes` when they
 *  do not follow the ones that are saved: somebody drew on in another window. */
export function withMoreInk(comment: ElementComment, sent: MarkInk, frame: MarkFrame): MarkInk | null | 'strokes' {
  const { ink } = comment
  if (!ink) return 'strokes'
  const saved = inkOnFrame(ink, frame)
  const drawn = inkOnFrame(sent, frame)
  const both = Math.min(saved.length, drawn.length)
  if (saved.slice(0, both).some((stroke, i) => !isSameStroke(stroke, drawn[i]))) return 'strokes'
  const more = drawn.slice(saved.length)
  if (!more.length) return null
  if (saved.length + more.length > MAX_STROKES) return 'strokes'
  const local = [...saved, ...more].map(({ points }) => points)
  const turn = frame.rotation ?? 0
  const strokes = [...inkNow({ strokes: [...saved, ...more], bbox: ink.bbox, local, turn }, frame)]
  const sketch = sent.sketch ?? ink.sketch
  return {
    ...ink,
    strokes,
    bbox: roundBox(inkBox(strokes)),
    local,
    localBbox: roundBox(inkBox([...saved, ...more])),
    turn,
    ...(sent.frameVersion === undefined ? {} : { frameVersion: sent.frameVersion }),
    ...(sketch ? { sketch } : {}),
  }
}
