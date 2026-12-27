import {
  MAX_POINTS,
  MAX_STROKES,
  boxOf,
  isInkGround,
  roundBox,
  simplifyStroke,
  toLocal,
  unionBox,
  type InkBox,
  type InkPoint,
  type InkStroke,
  type MarkInk,
  type MarkRef,
  type MarkTarget,
} from '../shared/reviewInk.ts'
import { MAX_ELEMENT_SELECTOR_CHARS, type DrawingInput } from './actions.ts'

/** What a drawing's frame must offer: where it sits now and its revision. */
export interface MarkFrame {
  id: string
  x: number
  y: number
  updatedAt: number
}

const MAX_TARGETS = 12
const MAX_REFS = 8
const MAX_NOTE = 2_000
const MAX_TEXT = 300
/* the excerpt of an element, as a click sends it */
const MAX_SNIPPET = 400
/* what a browser may name a drawing: the shape of a nanoid */
const DRAWING_ID = /^[\w-]{8,32}$/

type Parsed = DrawingInput | { error: string }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function point(value: unknown): InkPoint | null {
  return isRecord(value) && finite(value.x) && finite(value.y) ? { x: value.x, y: value.y } : null
}

function box(value: unknown): InkBox | null {
  if (!isRecord(value)) return null
  const { x, y, width, height } = value
  return finite(x) && finite(y) && finite(width) && finite(height) && width >= 0 && height >= 0
    ? roundBox({ x, y, width, height })
    : null
}

function shortText(value: unknown, most = MAX_TEXT): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, most) : undefined
}

function stroke(value: unknown): InkStroke | null {
  if (!isRecord(value) || (value.kind !== 'pen' && value.kind !== 'arrow') || !Array.isArray(value.points)) return null
  if (!value.points.length || value.points.length > MAX_POINTS) return null
  const points = value.points.map(point)
  if (points.some((p) => p === null)) return null
  const clean = points as InkPoint[]
  /* a ground nobody knows, or none (a tab opened before December 2026), is ink that hides what is under it */
  const ground = isInkGround(value.ground) ? { ground: value.ground } : {}
  /* an arrow is its two ends; a pen is kept to the detail a reader can see */
  return value.kind === 'arrow'
    ? { kind: 'arrow', points: [clean[0]!, clean[clean.length - 1]!], ...ground }
    : { kind: 'pen', points: simplifyStroke(clean, 0.75), ...ground }
}

function target(value: unknown, frameOf: (id: string) => MarkFrame | undefined): MarkTarget | null {
  if (!isRecord(value) || typeof value.frameId !== 'string' || !frameOf(value.frameId)) return null
  if (value.kind !== 'element' && value.kind !== 'image-region') return null
  if (value.relation !== 'encloses' && value.relation !== 'crosses' && value.relation !== 'points') return null
  const bbox = box(value.bbox)
  if (!bbox) return null
  const elementId = shortText(value.elementId)
  const selector = shortText(value.selector, MAX_ELEMENT_SELECTOR_CHARS)
  const tag = shortText(value.tag)
  const text = shortText(value.text)
  return {
    frameId: value.frameId,
    kind: value.kind,
    relation: value.relation,
    ...(elementId ? { elementId } : selector ? { selector } : {}),
    ...(tag ? { tag: tag.toLowerCase().slice(0, 40) } : {}),
    ...(text ? { text: text.slice(0, 80) } : {}),
    bbox,
  }
}

function ref(value: unknown, frameOf: (id: string) => MarkFrame | undefined): MarkRef | null {
  if (!isRecord(value) || typeof value.frameId !== 'string' || !frameOf(value.frameId)) return null
  const region = box(value.region)
  if (!region) return null
  return { frameId: value.frameId, region, ...(value.image === true ? { image: true } : {}) }
}

/** The frame as the pen saw it: it may have moved or changed since. */
function seenFrame(value: unknown, frame: MarkFrame): MarkFrame {
  if (!isRecord(value) || !finite(value.x) || !finite(value.y) || !finite(value.updatedAt)) return frame
  return { id: frame.id, x: value.x, y: value.y, updatedAt: value.updatedAt }
}

/**
 * A drawing as a browser sent it, checked and completed. The strokes are world
 * points; their bounds and the copy in the frame's px are worked out here. The
 * browser says where the frame was and which version it showed when the pen was
 * lifted (`frame`); without it, as from a tab opened before December 2026, the
 * frame is taken as it is now. The colour and the intent of such a tab are not
 * read. Targets and refs come from the browser (only it has the live DOM) and
 * are kept to known shapes on frames of this canvas. `gone` says that a frame is
 * deleted: what was drawn on it stays, on its page.
 */
export function parseMarkInput(
  body: unknown,
  frameOf: (id: string) => MarkFrame | undefined,
  gone: (id: string) => boolean = () => false,
): Parsed {
  if (!isRecord(body)) return { error: 'body required' }
  if (body.id !== undefined && (typeof body.id !== 'string' || !DRAWING_ID.test(body.id)))
    return { error: 'id must be 8 to 32 letters, digits, - or _' }
  if (typeof body.pageId !== 'string' || !body.pageId) return { error: 'pageId required' }
  if (!Array.isArray(body.strokes) || !body.strokes.length || body.strokes.length > MAX_STROKES)
    return { error: `strokes must hold 1 to ${MAX_STROKES} strokes` }
  const strokes = body.strokes.map(stroke)
  if (strokes.some((s) => s === null)) return { error: 'every stroke needs a kind (pen or arrow) and points' }
  const clean = strokes as InkStroke[]
  const held = typeof body.frameId === 'string' ? frameOf(body.frameId) : undefined
  if (body.frameId !== undefined && !held && !(typeof body.frameId === 'string' && gone(body.frameId)))
    return { error: 'frame not found on this canvas' }
  const frame = held && seenFrame(body.frame, held)
  const bbox = roundBox(unionBox(clean.map((s) => boxOf(s.points))))
  const local = frame ? clean.map((s) => toLocal(s.points, frame)) : undefined
  const ink: MarkInk = {
    strokes: clean,
    bbox,
    ...(frame && local
      ? {
          frameId: frame.id,
          frameVersion: frame.updatedAt,
          local,
          localBbox: roundBox(unionBox(local.map((points) => boxOf(points)))),
        }
      : {}),
  }
  const targets = (Array.isArray(body.targets) ? body.targets.slice(0, MAX_TARGETS) : [])
    .map((t) => target(t, frameOf))
    .filter((t): t is MarkTarget => t !== null)
  const refs = (Array.isArray(body.refs) ? body.refs.slice(0, MAX_REFS) : [])
    .map((r) => ref(r, frameOf))
    .filter((r): r is MarkRef => r !== null)
  const like = shortText(body.snippet, MAX_SNIPPET)
  return {
    ...(typeof body.id === 'string' ? { id: body.id } : {}),
    pageId: body.pageId,
    ink,
    targets,
    refs,
    ...(like ? { like } : {}),
  }
}

/** The new words of a drawing. */
export function parseWords(body: unknown): { text: string } | { error: string } {
  if (!isRecord(body) || typeof body.note !== 'string') return { error: 'note must be text' }
  return { text: body.note.trim().slice(0, MAX_NOTE) }
}
