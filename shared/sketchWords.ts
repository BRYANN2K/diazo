/**
 * What a sketch is made of: "a photo, two lines and a button".
 *
 * The same two steps as `strokeWords.ts`, and neither touches the page nor the server:
 * 1. `readSketch`: from the strokes of one comment, facts. They are small, stored as
 *    JSON with the comment, and hold no place.
 * 2. `personSketch` and `agentSketch`: from the facts alone, the words.
 *
 * It knows three shapes. One stroke that is none of them, and it gives no parts: a wrong
 * answer is worse than none.
 */
import type { Locale } from './locales.ts'
import { MAX_STROKES, boxGap, boxOf, isLoop, type InkBox, type InkPoint, type InkStroke } from './reviewInk.ts'
import {
  PHRASES,
  area,
  bottom,
  evenly,
  holds,
  isRecord,
  lengthOf,
  middle,
  right,
  twiceInside,
  type Leg,
  type Noun,
} from './strokeWords.ts'

/* ---- the facts ---- */

export const SKETCH_KINDS = ['photo', 'line', 'button'] as const
export type SketchKind = (typeof SKETCH_KINDS)[number]

/** Each kind once, in the order one meets them. Empty when it is not sure. */
export interface SketchFacts {
  parts: Array<{ kind: SketchKind; count: number }>
}

/* ---- the limits ---- */

/** A line is at least this many times wider than it is tall. */
const LINE_FLAT = 4
/** The ink of a line for its width: a hand goes back a little at the end, a word written
 *  by hand goes up, down and back all along. */
const LINE_INK = 1.4
/** A button is at least this many times wider than it is tall. Under it, a photo. */
const BUTTON_WIDE = 1.5
/** Wider than this for its height, a closed stroke is a line that comes back. */
const FLAT = 20
/** Two lines cross when they meet this far from the ends of both, for their length. Nearer,
 *  one only starts on the other. */
const CROSSES = [0.1, 0.9] as const
/** How many points of a line are looked at to know whether it crosses another. */
const DETAIL = 61
/** The ground inside a closed stroke, for the ground of its box: 0.79 in a round, 0.5 in
 *  a triangle, about none in a cross. A loop made twice round counts twice. */
const FILLED = [0.65, 2.3] as const
/** Under this, a stroke that ends where it began went round nothing: a cross in one go. */
const CLOSED = [0.3, Infinity] as const
/** A closed stroke this large for the box, in it or beside it, is another box. */
const OTHER_BOX = 0.7
/** The box is a stroke too: this many can be its parts. */
const MAX_PARTS = MAX_STROKES - 1
/** A line this much wider than the box goes through it. */
const THROUGH_BOX = 1.1
/** Two parts may go over each other by this share of their size and still be side by side. */
const LOOSE = 0.1

/* ---- step one: from the strokes to the facts ---- */

interface Shape {
  box: InkBox
  /** the part of a line that can cross another, straight piece by straight piece */
  heart: Leg[]
  isClosed: boolean
  kind?: SketchKind
}

function isClosed(
  stroke: InkStroke,
  box: InkBox,
  shortest: number,
  [least, most]: readonly [number, number] = FILLED,
): boolean {
  if (stroke.kind !== 'pen' || !isLoop(stroke.points)) return false
  const thin = Math.min(box.width, box.height)
  if (thin <= shortest || Math.max(box.width, box.height) > thin * FLAT) return false
  const filled = twiceInside(stroke.points) / 2 / area(box)
  return filled >= least && filled <= most
}

/** The stroke that is the box of a sketch: the largest closed one, whatever its shape, for a
 *  box may be drawn last, round what it holds. The size that an agent reads, the place where
 *  one more stroke joins and the parts all go by it: a closed stroke that is no box for the
 *  parts leaves none. Closed strokes of `shortest` or less are dots. */
export function boxStroke<S extends InkStroke>(strokes: readonly S[], shortest = 0): S | undefined {
  let largestYet: { stroke: S; size: number } | undefined
  for (const stroke of strokes) {
    const box = boxOf(stroke.points)
    if (!isClosed(stroke, box, shortest, CLOSED)) continue
    if (!largestYet || area(box) > largestYet.size) largestYet = { stroke, size: area(box) }
  }
  return largestYet?.stroke
}

function kindOf(stroke: InkStroke, box: InkBox, closed: boolean, shortest: number): SketchKind | undefined {
  if (stroke.kind !== 'pen') return undefined
  if (closed) {
    if (box.width >= box.height * BUTTON_WIDE) return 'button'
    return box.height < box.width * BUTTON_WIDE ? 'photo' : undefined
  }
  const isFlat = box.width > shortest && box.width >= box.height * LINE_FLAT
  return isFlat && lengthOf(stroke.points) <= box.width * LINE_INK ? 'line' : undefined
}

function heartOf(points: readonly InkPoint[]): Leg[] {
  const all = evenly(points, DETAIL)
  const [from, to] = CROSSES.map((share) => Math.round(share * (all.length - 1)))
  const heart = all.slice(from, to! + 1)
  return heart.slice(1).map((p, i): Leg => [heart[i]!, p])
}

function shapeOf(stroke: InkStroke, shortest: number): Shape {
  const { points } = stroke
  const box = boxOf(points)
  const closed = isClosed(stroke, box, shortest)
  const kind = kindOf(stroke, box, closed, shortest)
  return { box, heart: closed ? [] : heartOf(points), isClosed: closed, ...(kind ? { kind } : {}) }
}

const largest = (shapes: readonly Shape[]) =>
  shapes.reduce<Shape | undefined>((most, s) => (most && area(most.box) >= area(s.box) ? most : s), undefined)

/** Whether a stroke can be a part of the sketch in this box. */
function belongs(part: Shape, box: InkBox, limit: number): boolean {
  if (boxGap(part.box, box) > limit) return false
  if (!part.isClosed) return part.box.width <= box.width * THROUGH_BOX
  return area(part.box) < area(box) * OTHER_BOX
}

/** Which side of a piece a point is on. */
const side = ([a, b]: Leg, p: InkPoint) => Math.sign((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x))
const meets = (a: Leg, b: Leg) => side(a, b[0]) !== side(a, b[1]) && side(b, a[0]) !== side(b, a[1])

/** Two lines that cross are a cross, and no part of anything. It is their ink that has to
 *  cross, and not the way from end to end: two arcs may cross and end side by side. */
const isCross = (a: Shape, b: Shape) =>
  boxGap(a.box, b.box) === 0 && a.heart.some((piece) => b.heart.some((other) => meets(piece, other)))

/** The groups that an empty band parts from one another, in order. */
function bands(shapes: readonly Shape[], span: (box: InkBox) => [number, number]): Shape[][] {
  const spans = shapes
    .map((shape) => {
      const [from, to] = span(shape.box)
      const loose = (to - from) * LOOSE
      return { shape, from: from + loose, to: to - loose }
    })
    .sort((a, b) => a.from - b.from)
  const groups: Shape[][] = []
  let end = -Infinity
  for (const { shape, from, to } of spans) {
    if (from > end) groups.push([])
    groups[groups.length - 1]!.push(shape)
    end = Math.max(end, to)
  }
  return groups
}

/** The columns from left to right, each one from top to bottom, and so on inside each. */
function inColumns(shapes: readonly Shape[]): Shape[] {
  if (shapes.length < 2) return [...shapes]
  const columns = bands(shapes, (b) => [b.x, right(b)])
  if (columns.length > 1) return columns.flatMap(inColumns)
  const rows = bands(shapes, (b) => [b.y, bottom(b)])
  if (rows.length > 1) return rows.flatMap(inColumns)
  return [...shapes].sort((a, b) => middle(a.box).x - middle(b.box).x)
}

/** The smallest closed shape that `part` is on: the button of a word, the photo of a button. */
function holderOf(part: Shape, shapes: readonly Shape[]): Shape | undefined {
  const holders = shapes.filter(
    (s) =>
      s !== part && s.isClosed && holds(s.box, middle(part.box)) && (!part.isClosed || area(s.box) > area(part.box)),
  )
  return holders.sort((a, b) => area(a.box) - area(b.box))[0]
}

/** In columns, and what holds something comes just before what it holds. */
function inOrder(shapes: readonly Shape[]): Shape[] {
  const holders = new Map(shapes.map((s) => [s, holderOf(s, shapes)]))
  const heldBy = (holder: Shape | undefined): Shape[] =>
    inColumns(shapes.filter((s) => holders.get(s) === holder)).flatMap((s) => [s, ...heldBy(s)])
  return heldBy(undefined)
}

/**
 * The parts of a sketch, one for each stroke but the box and the dots, in the order one reads them.
 * None when it is not sure. `limit` is how far from the box a stroke may be and still
 * belong to it, in the px of the page: 24px of the screen, divided by the zoom. When it
 * is no number, or there are more strokes than a comment holds, it is not sure either.
 */
export function sketchParts(strokes: readonly InkStroke[], limit: number): SketchKind[] {
  /* a press that stayed still is one point: it is no part, and takes nothing from the others */
  const drawn = strokes.filter((s) => s.points.length > 1)
  if (!Number.isFinite(limit) || drawn.length > MAX_STROKES) return []
  /* half the limit is 12px of the screen: shorter than that, a dot */
  const shapes = drawn.map((s) => shapeOf(s, limit / 2))
  const box = largest(shapes.filter((s) => s.isClosed))
  if (!box) return []
  const parts = shapes.filter((s) => s !== box)
  const isSure =
    parts.every((p) => p.kind && belongs(p, box.box, limit)) &&
    parts.some((p) => holds(box.box, middle(p.box))) &&
    !parts.some((p, i) => parts.slice(i + 1).some((other) => isCross(p, other)))
  return isSure ? inOrder(parts).flatMap((p) => p.kind ?? []) : []
}

/** What the strokes of one comment are made of, to save with it. */
export function readSketch(strokes: readonly InkStroke[], limit: number): SketchFacts {
  const counts = new Map<SketchKind, number>()
  for (const kind of sketchParts(strokes, limit)) counts.set(kind, (counts.get(kind) ?? 0) + 1)
  return { parts: Array.from(counts, ([kind, count]) => ({ kind, count })) }
}

/* ---- what was saved, read again ---- */

const isSketchKind = (value: unknown): value is SketchKind => SKETCH_KINDS.some((kind) => kind === value)

const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_PARTS

/** Facts from the database or from a browser. A kind from a later version is left aside.
 *  Null for what no version writes: no parts, a wrong number, a kind given twice,
 *  more parts in all than one comment has strokes for. */
export function parseSketch(value: unknown): SketchFacts | null {
  if (!isRecord(value) || !Array.isArray(value.parts)) return null
  const parts: SketchFacts['parts'] = []
  let total = 0
  for (const part of value.parts as unknown[]) {
    if (!isRecord(part) || typeof part.kind !== 'string' || !isCount(part.count)) return null
    const { kind, count } = part
    total += count
    if (total > MAX_PARTS) return null
    if (!isSketchKind(kind)) continue
    if (parts.some((p) => p.kind === kind)) return null
    parts.push({ kind, count })
  }
  return { parts }
}

/* ---- step two: the words ---- */

interface SketchPhrases {
  kinds: Record<SketchKind, Noun>
  /** one to ten, for a noun; from eleven on, figures */
  numbers: (of: Noun) => readonly string[]
  and: string
  looksLike: (parts: string) => string
}

const SKETCH_PHRASES: Record<Locale, SketchPhrases> = {
  en: {
    kinds: {
      photo: { one: 'Photo', many: 'photos' },
      line: { one: 'Line', many: 'lines' },
      button: PHRASES.en.kinds.button,
    },
    numbers: () => ['a', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'],
    and: 'and',
    looksLike: (parts) => `Looks like ${parts}.`,
  },
  'pt-BR': {
    kinds: {
      photo: { one: 'Foto', many: 'fotos', feminine: true },
      line: { one: 'Linha', many: 'linhas', feminine: true },
      button: PHRASES['pt-BR'].kinds.button,
    },
    numbers: ({ feminine }) => [
      ...(feminine ? ['uma', 'duas'] : ['um', 'dois']),
      ...['três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove', 'dez'],
    ],
    and: 'e',
    looksLike: (parts) => `Parece ${parts}.`,
  },
}

/** "a photo", "two lines", "12 lines" */
function counted({ parts }: SketchFacts, { kinds, numbers }: SketchPhrases): string[] {
  return parts.map(({ kind, count }) => {
    const noun = kinds[kind]
    return `${numbers(noun)[count - 1] ?? count} ${count === 1 ? noun.one.toLowerCase() : noun.many}`
  })
}

export interface SketchWords {
  /** "Looks like a photo, two lines and a button." */
  sentence: string
  /** "a photo, two lines and a button" */
  short: string
}

/** What a person reads, in their language. Null without parts: there is nothing to say. */
export function personSketch(facts: SketchFacts, locale: Locale): SketchWords | null {
  const phrases = SKETCH_PHRASES[locale]
  const all = counted(facts, phrases)
  const last = all.pop()
  if (!last) return null
  const short = all.length ? `${all.join(', ')} ${phrases.and} ${last}` : last
  return { sentence: phrases.looksLike(short), short }
}

/** What an agent reads: "a photo, two lines, a button". Null without parts. */
export function agentSketch(facts: SketchFacts): string | null {
  return counted(facts, SKETCH_PHRASES.en).join(', ') || null
}
