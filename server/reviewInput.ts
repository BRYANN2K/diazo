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
import { normalizeRotation, type TurnedRect } from '../shared/frameRotation.ts'
import { inkBox, inkNow } from '../shared/commentPlace.ts'
import { MAX_ELEMENT_SELECTOR_CHARS, type DrawingInput } from './actions.ts'
import { pickedIds } from './canvasPeople.ts'
import { MAX_WORDS } from '../shared/comments.ts'

/** What a drawing's frame must offer: where it is now, and its revision. */
export interface MarkFrame extends TurnedRect {
  id: string
  updatedAt: number
}

const MAX_TARGETS = 12
const MAX_REFS = 8
const MAX_TEXT = 300
/* the excerpt of an element, as a click sends it */
const MAX_SNIPPET = 400
/* what a browser may name a comment: the letters of the ids the server gives, 8 to 32 of them */
const COMMENT_ID = /^[\w-]{8,32}$/

type Parsed = DrawingInput | { error: string; gone?: 'frame' }

const TOO_LONG = { error: `These words are too long: ${MAX_WORDS} letters at most.`, limit: MAX_WORDS }

/** What a browser may say of a new comment, clicked or drawn: its id, and that its
 *  words are not finished (`done: false`). A body without either is a comment that
 *  comes whole, as from an older tab. */
export function parseArrival(
  body: unknown,
): { id?: string; unfinished?: { picked: readonly string[] } } | { error: string; limit?: number } {
  const { id, done, mentions, text, note } = isRecord(body) ? body : {}
  if (id !== undefined && (typeof id !== 'string' || !COMMENT_ID.test(id)))
    return { error: 'id must be 8 to 32 letters, digits, - or _' }
  if (done !== undefined && typeof done !== 'boolean') return { error: 'done must be true or false' }
  /* an older tab has no way to say it, and what was typed in it would be lost */
  const words = text ?? note
  if (done !== undefined && typeof words === 'string' && words.trim().length > MAX_WORDS) return TOO_LONG
  return {
    ...(typeof id === 'string' ? { id } : {}),
    ...(done === false ? { unfinished: { picked: pickedIds(mentions) } } : {}),
  }
}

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

/** The frame as the pen saw it: it may have moved, turned or changed since. An older
 *  tab does not say its size nor its turn: they are the ones it has now. */
function seenFrame(value: unknown, frame: MarkFrame): MarkFrame {
  if (!isRecord(value) || !finite(value.x) || !finite(value.y) || !finite(value.updatedAt)) return frame
  const { x, y, width, height } = value
  const place = { id: frame.id, x, y, updatedAt: seenVersion(value.updatedAt, frame) }
  if (!finite(width) || !finite(height) || width <= 0 || height <= 0)
    return { ...place, width: frame.width, height: frame.height, ...turnOf(frame.rotation) }
  return { ...place, width, height, ...turnOf(value.rotation) }
}

/** The version a browser says it showed: none that the frame has not had yet. */
const seenVersion = (value: unknown, frame: MarkFrame): number =>
  isVersion(value) ? Math.min(value, frame.updatedAt) : frame.updatedAt

const isVersion = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0

const turnOf = (value: unknown): { rotation?: number } => {
  const rotation = normalizeRotation(value)
  return rotation === undefined ? {} : { rotation }
}

/** Strokes in the world's px, as the pen drew them, with their copy in the px of the
 *  frame they are on, if any. */
function inkOnCanvas(strokes: InkStroke[], frame: MarkFrame | undefined): MarkInk {
  const bbox = roundBox(inkBox(strokes))
  if (!frame) return { strokes, bbox }
  const local = strokes.map((s) => toLocal(s.points, frame))
  return { strokes, bbox, frameId: frame.id, frameVersion: frame.updatedAt, ...inFrame(local, frame) }
}

/** Strokes in the px of a frame, its turn taken out: they are on the canvas where the
 *  frame is now. `version` is the one the pen was on. */
function inkOnFrame(drawn: InkStroke[], frame: MarkFrame, version: number): MarkInk {
  const own = inFrame(
    drawn.map(({ points }) => points.map(({ x, y }) => ({ x: round2(x), y: round2(y) }))),
    frame,
  )
  const strokes = [...inkNow({ strokes: drawn, bbox: own.localBbox, ...own }, frame)]
  return { strokes, bbox: roundBox(inkBox(strokes)), frameId: frame.id, frameVersion: version, ...own }
}

const inFrame = (local: InkPoint[][], frame: MarkFrame) => ({
  local,
  localBbox: roundBox(unionBox(local.map(boxOf))),
  turn: frame.rotation ?? 0,
})

const round2 = (n: number) => Math.round(n * 100) / 100

/**
 * A drawing as a browser sent it, checked and completed. The strokes are world
 * points, or with `strokesIn: 'frame'` points in the px of their frame, its turn
 * taken out, for a drawing that comes late: it is then on the page its frame is on.
 * Their bounds and the other copy are worked out here. The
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
  const arrival = parseArrival(body)
  if ('error' in arrival) return arrival
  const { strokesIn } = body
  if (strokesIn !== undefined && strokesIn !== 'frame') return { error: "strokesIn can only be 'frame'" }
  if (!strokesIn && (typeof body.pageId !== 'string' || !body.pageId)) return { error: 'pageId required' }
  if (!Array.isArray(body.strokes) || !body.strokes.length || body.strokes.length > MAX_STROKES)
    return { error: `strokes must hold 1 to ${MAX_STROKES} strokes` }
  const strokes = body.strokes.map(stroke)
  if (strokes.some((s) => s === null)) return { error: 'every stroke needs a kind (pen or arrow) and points' }
  const clean = strokes as InkStroke[]
  const held = typeof body.frameId === 'string' ? frameOf(body.frameId) : undefined
  const isGone = typeof body.frameId === 'string' && !held && gone(body.frameId)
  if (body.frameId !== undefined && !held && !isGone) return { error: 'frame not found on this canvas' }
  const version = isRecord(body.frame) ? body.frame.updatedAt : undefined
  if (strokesIn) {
    if (body.frameId === undefined) return { error: 'frameId required with strokes in its pixels' }
    if (!isVersion(version)) return { error: 'frame.updatedAt required with strokes in the pixels of a frame' }
    /* nobody knows where such strokes were on the canvas */
    if (!held) return { error: 'This frame is gone, so the drawing could not be saved.', gone: 'frame' }
  }
  const ink =
    strokesIn && held
      ? inkOnFrame(clean, held, seenVersion(version, held))
      : inkOnCanvas(clean, held && seenFrame(body.frame, held))
  const targets = (Array.isArray(body.targets) ? body.targets.slice(0, MAX_TARGETS) : [])
    .map((t) => target(t, frameOf))
    .filter((t): t is MarkTarget => t !== null)
  const refs = (Array.isArray(body.refs) ? body.refs.slice(0, MAX_REFS) : [])
    .map((r) => ref(r, frameOf))
    .filter((r): r is MarkRef => r !== null)
  const like = shortText(body.snippet, MAX_SNIPPET)
  /* a page that closes sends the drawing and its words at once */
  const text = arrival.unfinished && typeof body.note === 'string' ? body.note.trim() : ''
  return {
    ...arrival,
    ...(typeof body.pageId === 'string' && !strokesIn ? { pageId: body.pageId } : {}),
    ink,
    targets,
    refs,
    ...(text ? { text } : {}),
    ...(like ? { like } : {}),
  }
}

/** New words for a comment, `note`, and whether they are finished: `done` false
 *  says that they may still change. Without it they are, as from an older tab. With
 *  `done: true` alone, the words that are saved are finished. */
export function parseWords(
  body: unknown,
): { text?: string; done: boolean; picked?: readonly string[] } | { error: string; limit?: number } {
  const { note, done, mentions } = isRecord(body) ? body : {}
  if (done !== undefined && typeof done !== 'boolean') return { error: 'done must be true or false' }
  if (typeof note !== 'string' && !(note === undefined && done)) return { error: 'note must be text' }
  if (typeof note === 'string' && note.trim().length > MAX_WORDS) return TOO_LONG
  return {
    ...(typeof note === 'string' ? { text: note.trim() } : {}),
    done: done !== false,
    ...(Array.isArray(mentions) ? { picked: pickedIds(mentions) } : {}),
  }
}
