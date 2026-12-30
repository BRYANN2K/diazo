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
  type ThingClick,
} from '../shared/reviewInk.ts'
import { normalizeRotation, type TurnedRect } from '../shared/frameRotation.ts'
import type { MovePlace } from '../shared/commentFacts.ts'
import { isElementId } from '../shared/elementId.ts'
import { gathered, isSameThing, isTogether, uncounted } from '../shared/commentThings.ts'
import { MAX_TARGETS, parseFacts, type StrokeFacts } from '../shared/strokeWords.ts'
import { inkBox, inkNow } from '../shared/commentPlace.ts'
import { parseSketchInk } from '../shared/sketch.ts'
import { MAX_ELEMENT_SELECTOR_CHARS, type DrawingInput } from './actions.ts'
import { pickedIds } from './canvasPeople.ts'
import { MAX_WORDS } from '../shared/comments.ts'

/** What a drawing's frame must offer: where it is now, its name and its revision. */
export interface MarkFrame extends TurnedRect {
  id: string
  name?: string
  updatedAt: number
}

type FrameOf = (id: string) => MarkFrame | undefined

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

function target(value: unknown, frameOf: FrameOf): MarkTarget | null {
  if (!isRecord(value) || typeof value.frameId !== 'string' || !frameOf(value.frameId)) return null
  if (value.kind !== 'element' && value.kind !== 'image-region') return null
  if (value.relation !== 'encloses' && value.relation !== 'crosses' && value.relation !== 'points') return null
  const bbox = box(value.bbox)
  if (!bbox) return null
  const elementId = shortText(value.elementId)
  const selector = shortText(value.selector, MAX_ELEMENT_SELECTOR_CHARS)
  return {
    frameId: value.frameId,
    kind: value.kind,
    relation: value.relation,
    ...(elementId ? { elementId } : {}),
    /* an id may be on several elements: the path says which one */
    ...(selector ? { selector } : {}),
    ...(value.idWas === 'shared' ? { idWas: value.idWas } : {}),
    ...(finite(value.alike) ? { alike: value.alike } : {}),
    ...likeOf(value),
    bbox,
  }
}

/** What an element was, in its tag and its words. */
function likeOf(value: Record<string, unknown>): Pick<MarkTarget, 'tag' | 'text'> {
  const tag = shortText(value.tag)
  const text = shortText(value.text)
  return {
    ...(tag ? { tag: tag.toLowerCase().slice(0, 40) } : {}),
    ...(text ? { text: text.slice(0, 80) } : {}),
  }
}

/**
 * What the ink or the click says, as the browser measured it: known fields, short, on
 * one line. No sentence is taken from a browser, and neither is the name of a frame:
 * they are the ones the frames have here. `reached` is the names of the frames that the
 * strokes go to. Facts that lie are dropped, or lose what is not true in them; the
 * comment is saved all the same.
 */
function factsOf(value: unknown, on: MarkFrame | undefined, reached: readonly string[]): StrokeFacts | undefined {
  const facts = parseFacts(value)
  if (!facts) return undefined
  const { frame, ...deed } = facts
  const own = frame !== undefined && on?.name ? { frame: on.name } : {}
  if (deed.does !== 'open' && deed.does !== 'line') return { ...deed, ...own }
  const to = deed.to !== undefined && reached.includes(deed.to) ? deed.to : reached[0]
  if (to) return { ...deed, to, ...own }
  /* the frame it goes to is gone, or was never there */
  const { thing } = deed
  return { does: 'line', ...(thing ? { thing } : {}), ...own }
}

/** Where a move goes, in the frame of what moves. */
function placeOf(value: unknown): MovePlace | undefined {
  if (!isRecord(value) || (value.side !== 'over' && value.side !== 'under')) return undefined
  const bbox = box(value.bbox)
  const selector = shortText(value.selector, MAX_ELEMENT_SELECTOR_CHARS)
  const way = isElementId(value.elementId) ? { elementId: value.elementId } : selector ? { selector } : {}
  return bbox ? { side: value.side, ...way, ...likeOf(value), bbox } : undefined
}

/** The first target with its facts, from what the browser sent as the first. */
function withFacts([first, ...rest]: MarkTarget[], sent: unknown, frameOf: FrameOf, reached: readonly string[]) {
  if (!first || !isRecord(sent)) return first ? [first, ...rest] : []
  const facts = factsOf(sent.facts, frameOf(first.frameId), reached)
  const goes = facts?.does === 'move' ? placeOf(sent.goes) : undefined
  return [{ ...first, ...(facts ? { facts } : {}), ...(goes ? { goes } : {}) }, ...rest]
}

/** What a click, or a pin that was dragged, is about, with its facts. A click says one
 *  thing: which one it is on, or the whole page. Undefined without facts. */
export function parseClicked(targets: unknown, frame: MarkFrame): MarkTarget | undefined {
  const sent: unknown = Array.isArray(targets) ? targets[0] : undefined
  const frameOf: FrameOf = (id) => (id === frame.id ? frame : undefined)
  const first = target(sent, frameOf)
  if (!first || first.kind !== 'element') return undefined
  /* only a drawing says that its id was shared */
  const { idWas: _idWas, alike: _alike, ...thing } = first
  const [clicked] = withFacts([{ ...thing, relation: 'points' }], sent, frameOf, [])
  const does = clicked?.facts?.does
  return does === 'point' || does === 'page' ? clicked : undefined
}

function clickOf(value: unknown): ThingClick | undefined {
  const at = point(value)
  if (!at || !isRecord(value)) return undefined
  const origin = point(value.origin)
  const snippet = shortText(value.snippet, MAX_SNIPPET)
  return { ...at, ...(origin ? { origin } : {}), ...(snippet ? { snippet } : {}) }
}

/** One of the things of a comment on several, with what was said of it alone. */
function oneThing(value: unknown, frameOf: FrameOf, reached: readonly string[]): MarkTarget[] {
  const thing = target(value, frameOf)
  if (!thing || !isRecord(value)) return []
  const alone = factsOf(value.alone, frameOf(thing.frameId), reached)
  const goes = alone?.does === 'move' ? placeOf(value.goes) : undefined
  const click = clickOf(value.click)
  const said = { ...(alone ? { alone } : {}), ...(goes ? { goes } : {}) }
  if (!click) return [{ ...thing, ...said }]
  /* only a drawing says that its id was shared */
  const { idWas: _idWas, alike: _alike, ...clicked } = thing
  return [{ ...clicked, ...said, click }]
}

/** The things that somebody put together before the comment came, or null for one that
 *  says nothing of the kind. */
export function parseTogether(
  targets: unknown,
  frame: MarkFrame | undefined,
  reached: readonly string[] = [],
): MarkTarget[] | null {
  if (!frame || !Array.isArray(targets) || !isTogether({ targets: targets as MarkTarget[] })) return null
  const more = uncounted({ targets: targets as MarkTarget[] })
  const frameOf: FrameOf = (id) => (id === frame.id ? frame : undefined)
  const things = targets.slice(0, MAX_TARGETS).flatMap((t) => oneThing(t, frameOf, reached))
  return things.length ? gathered(things, more) : null
}

const HOW_MANY = { error: `A comment is on 1 to ${MAX_TARGETS} things of one frame.` }

/** What a comment is on from now on: all of its things, which are of its frame. Its author
 *  added one or took one out. */
export function parseThings(sent: unknown, frame: MarkFrame): { things: MarkTarget[] } | { error: string } {
  if (!Array.isArray(sent) || !sent.length || sent.length > MAX_TARGETS) return HOW_MANY
  const read = sent.map((value) => oneThing(value, (id) => (id === frame.id ? frame : undefined), []))
  if (read.some((one) => !one.length)) return HOW_MANY
  const things = read.flat()
  return { things: things.filter((thing, i) => things.findIndex((other) => isSameThing(other, thing)) === i) }
}

function ref(value: unknown, frameOf: FrameOf): MarkRef | null {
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

/** The strokes in the px of their frame. */
const localStrokes = ({ strokes, local }: MarkInk): InkStroke[] =>
  strokes.map((stroke, i) => ({ ...stroke, points: local?.[i] ?? stroke.points }))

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
export function parseMarkInput(body: unknown, frameOf: FrameOf, gone: (id: string) => boolean = () => false): Parsed {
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
  const { refs, targets, sketch, like } = inkThings(body, held, ink, frameOf)
  /* a page that closes sends the drawing and its words at once */
  const text = arrival.unfinished && typeof body.note === 'string' ? body.note.trim() : ''
  return {
    ...arrival,
    ...(typeof body.pageId === 'string' && !strokesIn ? { pageId: body.pageId } : {}),
    ink: { ...ink, ...(sketch ? { sketch } : {}) },
    targets,
    refs,
    ...(text ? { text } : {}),
    ...(like ? { like } : {}),
  }
}

/** What the browser read under a drawing: it comes with the ink, or a moment after it when
 *  the frame answered late. */
export function inkThings(body: unknown, held: MarkFrame | undefined, ink: MarkInk, frameOf: FrameOf) {
  const sentBody = isRecord(body) ? body : {}
  const refs = (Array.isArray(sentBody.refs) ? sentBody.refs.slice(0, MAX_REFS) : [])
    .map((r) => ref(r, frameOf))
    .filter((r): r is MarkRef => r !== null)
  const reached = refs.flatMap((r) => frameOf(r.frameId)?.name || [])
  const [sent, ...others]: unknown[] = Array.isArray(sentBody.targets) ? sentBody.targets.slice(0, MAX_TARGETS) : []
  const known = (t: unknown): MarkTarget[] => [target(t, frameOf) ?? []].flat()
  const targets = parseTogether(sentBody.targets, held, reached) ?? [
    ...withFacts(known(sent), sent, frameOf, reached),
    ...others.flatMap(known),
  ]
  /* a sketch is about no thing: what a browser says of both is about the things */
  const sketch = held && !targets.length ? parseSketchInk(sentBody.sketch, localStrokes(ink)) : undefined
  return { refs, targets, sketch, like: shortText(sentBody.snippet, MAX_SNIPPET) }
}

/** New words for a comment, `note`, new things for it, `targets` (`parseThings`), more strokes
 *  of a sketch, `ink` (`parseMoreInk`), or several of them, and whether its words are finished:
 *  `done` false says that they may still change. Without it they are, as from an older tab.
 *  With `done: true` alone, the words that are saved are finished. */
export function parseWords(
  body: unknown,
): { text?: string; done: boolean; picked?: readonly string[] } | { error: string; limit?: number } {
  const { note, done, mentions, targets, ink } = isRecord(body) ? body : {}
  if (done !== undefined && typeof done !== 'boolean') return { error: 'done must be true or false' }
  const isAlone = note === undefined && (done === true || targets !== undefined || ink !== undefined)
  if (typeof note !== 'string' && !isAlone) return { error: 'note must be text' }
  if (typeof note === 'string' && note.trim().length > MAX_WORDS) return TOO_LONG
  return {
    ...(typeof note === 'string' ? { text: note.trim() } : {}),
    done: done !== false,
    ...(Array.isArray(mentions) ? { picked: pickedIds(mentions) } : {}),
  }
}
