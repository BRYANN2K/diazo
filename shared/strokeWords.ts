/**
 * What a stroke means, in a few words: "Small line, goes away".
 *
 * Two steps, and neither touches the page nor the server:
 * 1. `readStrokes` and `readClick`: from the ink and the things under it, facts.
 *    They are small, stored as JSON with the comment, and never made again.
 * 2. `personWords` and `agentWords`: from the facts alone, the words.
 *
 * It never guesses. When a stroke could mean two things, or when the hand could not
 * be that precise at this zoom, the facts hold the name of the thing and no more.
 */
import { frameDesignPoint, type TurnedRect } from './frameRotation.ts'
import type { Locale } from './locales.ts'
import {
  boxGap,
  boxOf,
  frameAt,
  isLoop,
  padBox,
  simplifyStroke,
  unionBox,
  type InkBox,
  type InkElement,
  type InkFrame,
  type InkPoint,
  type InkStroke,
} from './reviewInk.ts'

/* ---- what comes in ---- */

/** Some text and where it is, frame px. */
export interface TextPiece {
  text: string
  box: InkBox
}

/**
 * One thing of a frame, measured once, when the pen rests or on a click. It is an
 * `InkElement` with more said about it, so `elementTargets` reads the same list. The
 * list is in document order, `body` first, and a parent comes before what it holds.
 * It has what is under the ink, and also every shown child of each thing that holds
 * an end of a stroke, ink on it or not: a move is told by the brothers of what moves.
 *
 * Every field below may be missing (a page that does not know it, a thing made by a
 * script): the comment beside it says what is lost, and nothing is ever made up.
 */
export interface StrokeThing extends InkElement {
  /** `data-doop-name`. Missing: nobody named it */
  name?: string
  /** the name of the component whose main (`data-doop-component`) or instance
   *  (`data-doop-instance`) it is, from the components of the canvas. Missing: none */
  component?: string
  /** the `role` attribute. Missing: the tag alone says what it is */
  role?: string
  /** what a field is called: the words of `labels[0]`, else `aria-label`, else the
   *  `value` of a submit, reset or button input. Missing: its placeholder, then "Field" */
  label?: string
  /** the `placeholder` attribute */
  placeholder?: string
  /** `getComputedStyle(el).display === 'inline'`: a few words of the text that holds
   *  it. Missing: a thing of its own */
  inline?: boolean
  /** `parseFloat(getComputedStyle(el).fontSize)`. Missing: neither a small line nor,
   *  for its size, a title */
  fontSize?: number
  /** its text as it is laid out: the text nodes in it with nothing but inline elements
   *  between, each read by a `Range` and its `getClientRects()`. The pieces of one row
   *  are put together here. Missing: how many lines it has is not known, so it never
   *  "goes away" and has no words in a loop */
  lines?: InkBox[]
  /** each word of the same text nodes, in order, by a `Range` round it. Missing: a loop
   *  round a few words only gives the name */
  words?: TextPiece[]
  /** a background, a border, an outline or a shadow that shows, by `getComputedStyle`.
   *  Missing: none, so it is no card */
  ground?: boolean
  /** it shows a picture and holds nothing: a background image. `img`, `picture`, `svg`,
   *  `video`, `canvas` and `role="img"` need not say it */
  picture?: boolean
  /** it stays at its place on the screen when the page scrolls (`position: fixed`).
   *  Missing: it is in the flow of the page */
  fixed?: boolean
  /** how many shown elements are directly in it, in the list or not. Missing: whether
   *  the list has them all is not known, so nothing moves in it */
  holds?: number
}

/** A frame of the page, with its name in Layers. */
export interface StrokeFrame extends InkFrame, Pick<TurnedRect, 'rotation'> {
  name?: string
  /** an image or a shape alone on the canvas (`data-doop-canvas-element`): it is a
   *  thing, not a page */
  alone?: boolean
}

/** What was under the pen when it was lifted. */
export interface StrokeScene {
  /** the frame the comment is on (`markFrame`). None: it is on the canvas */
  frame?: StrokeFrame
  /** the frames of the page, back to front */
  frames: readonly StrokeFrame[]
  /** the things of `frame`, in its px. None when it did not answer */
  things?: readonly StrokeThing[]
  /** screen px for one canvas px, when it was drawn */
  zoom: number
}

/* ---- what is saved ---- */

export const THING_KINDS = [
  'field',
  'button',
  'link',
  'icon',
  'image',
  'title',
  'smallLine',
  'text',
  'card',
  'part',
] as const
export type ThingKind = (typeof THING_KINDS)[number]

/** What one presses or fills. */
const isPressedKind = (kind: ThingKind) => kind === 'field' || kind === 'button' || kind === 'link'

/** A thing as it was called that day. */
export interface ThingFacts {
  kind: ThingKind
  /** given by hand in Layers */
  name?: string
  /** the name of its component */
  component?: string
  /** what it says, or what a field is called: at most 80 letters */
  text?: string
}

/** What was done, and to what. No box and no place: a page changes. */
export type Deed =
  /** a click on a thing */
  | { does: 'point'; thing: ThingFacts }
  /** a loop round a thing, or round a few words of it */
  | { does: 'circle'; thing: ThingFacts; words?: string }
  /** a loop round several, or things put `together` one by one (shared/commentThings.ts);
   *  no `kind` when they are not all the same */
  | { does: 'many'; count: number; kind?: ThingKind; together?: true }
  /** a line through a thing, or a cross over it */
  | { does: 'strike'; thing: ThingFacts }
  | { does: 'move'; thing: ThingFacts; where: 'top' | 'bottom' }
  | { does: 'move'; thing: ThingFacts; where: 'above' | 'below'; other: ThingFacts }
  /** a line from a button or a link to another frame */
  | { does: 'open'; thing: ThingFacts; to: string }
  /** a line to another frame that opens nothing; no `to` when that one has no name */
  | { does: 'line'; thing?: ThingFacts; to?: string; image?: true }
  /** a click on the ground of a frame, or on its name */
  | { does: 'page' }
  /** anything else */
  | { does: 'mark'; thing?: ThingFacts }

/** What is stored with a comment, with the name its frame had. */
export type StrokeFacts = Deed & { frame?: string }

export interface StrokeReading {
  facts: StrokeFacts
  /** the things it is about, as indexes in `things`: twelve at most, in the order of
   *  the page. What moves is the first and only one */
  things: number[]
  /** the thing a move goes above or below, also when it goes to the top or the bottom */
  beside?: number
  /** without a frame: the images and shapes of the canvas it is about */
  alone?: string[]
}

/** The most things one comment keeps. */
export const MAX_TARGETS = 12
const MAX_LETTERS = 80
/** The most letters of a text that a person reads after "moves above". */
const MAX_QUOTE = 24

/* ---- the limits ---- */

/** How far a hand trembles, screen px. */
export const HAND = 3
/** How far it goes before it trembles another way, screen px. */
const SWING = 24
/** Where a line under a text begins: at the feet of its letters. */
const UNDER = 0.9
/** Where the middle of a line of text is, from its top: over it is the head of the
 *  capitals, under it the line one writes on, where an underline is. */
const TEXT_MIDDLE = [0.2, 0.75] as const
/** The same for a box. */
const BOX_MIDDLE = [0.25, 0.75] as const
/** How much of a line of text, or of a box, a stroke goes along to be through it. */
const THROUGH = 0.85
/** How much of that ink has to be in the middle: a wave goes in and out. */
const IN_MIDDLE = 0.7
/** How much of the width and of the height of a thing a cross covers. */
const CROSSED = 0.6
/** A cross far larger than a thing is about something else. */
const CROSS_FIT = 0.3
/** A cross this large for the card that holds a text may be about the card. */
const CROSS_HOLDER = 0.35
/** A stroke is a line when its ends are this far apart, for its length: an arc is one. */
const LINE = 0.6
const STRAIGHT = 0.9
/** How often a line may turn back from its way: a bow does it once, with a hook at one
 *  of its ends twice. A wave does it at each crest and at each foot. */
const LINE_TURNS = 2
/** The least slope of a move: things are over one another, and an underline is flat. */
const MOVE_SLOPE = 0.15
/** Two things are side by side when they share more than this of their height. */
const BESIDE = 0.25
/** The words in a loop fill at least this much of it. */
const WORDS_FILL = 0.12
/** A loop as flat as this, screen px, is a line that comes back. */
const FLAT_LOOP = 9

const HEADINGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6'])
const FIELDS = new Set(['input', 'textarea', 'select'])
const PICTURES = new Set(['img', 'picture', 'svg', 'video', 'canvas'])
const PAGES = new Set(['html', 'body'])
const ICON_SIZE = 32
const TITLE_SIZE = 24
const SMALL_SIZE = 14

/* ---- geometry ---- */

export const right = (b: InkBox) => b.x + b.width
export const bottom = (b: InkBox) => b.y + b.height
export const middle = (b: InkBox): InkPoint => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 })
export const area = (b: InkBox) => b.width * b.height
export const holds = (b: InkBox, p: InkPoint) => p.x >= b.x && p.x <= right(b) && p.y >= b.y && p.y <= bottom(b)
const distance = (a: InkPoint, b: InkPoint) => Math.hypot(b.x - a.x, b.y - a.y)
const shared = (from: number, to: number, from2: number, to2: number) =>
  Math.max(0, Math.min(to, to2) - Math.max(from, from2))
export const sharedWidth = (a: InkBox, b: InkBox) => shared(a.x, right(a), b.x, right(b))
const sharedHeight = (a: InkBox, b: InkBox) => shared(a.y, bottom(a), b.y, bottom(b))
export const contains = (a: InkBox, b: InkBox) =>
  b.x >= a.x && b.y >= a.y && right(b) <= right(a) && bottom(b) <= bottom(a)
const within = (value: number, [from, to]: readonly [number, number]) => value >= from && value <= to

export function lengthOf(points: readonly InkPoint[]): number {
  let length = 0
  for (let i = 1; i < points.length; i++) length += distance(points[i - 1]!, points[i]!)
  return length
}

/** The same stroke with `count` points at equal steps, so that each one counts for as
 *  much ink, and no stroke costs more than another. */
export function evenly(points: readonly InkPoint[], count: number): InkPoint[] {
  const first = points[0]!
  const last = points[points.length - 1]!
  const step = lengthOf(points) / (count - 1)
  if (!(step > 0)) return [first]
  const out = [first]
  let walked = 0
  for (let i = 1; i < points.length && out.length < count - 1; i++) {
    const a = points[i - 1]!
    const b = points[i]!
    const span = distance(a, b)
    while (span > 0 && out.length * step <= walked + span && out.length < count - 1) {
      const t = (out.length * step - walked) / span
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })
    }
    walked += span
  }
  return [...out, last]
}

/** Where a row of numbers turns back by more than `least`, at its tops and its feet. */
function turnsOf(values: readonly number[], least: number): number[] {
  const turns: number[] = []
  let top = 0
  let foot = 0
  let way = 0
  values.forEach((value, i) => {
    if (value > values[top]!) top = i
    if (value < values[foot]!) foot = i
    if (way >= 0 && values[top]! - value > least) {
      if (way > 0) turns.push(top)
      way = -1
      foot = i
    } else if (way <= 0 && value - values[foot]! > least) {
      if (way < 0) turns.push(foot)
      way = 1
      top = i
    }
  })
  return turns
}

/** Whether a loop goes round `p`, however many times it was drawn over. */
export function goesRound(loop: readonly InkPoint[], p: InkPoint): boolean {
  let turns = 0
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const a = loop[j]!
    const b = loop[i]!
    if (a.y <= p.y === b.y <= p.y) continue
    const side = (b.x - a.x) * (p.y - a.y) - (p.x - a.x) * (b.y - a.y)
    if (b.y > a.y && side > 0) turns++
    else if (b.y < a.y && side < 0) turns--
  }
  return turns !== 0
}

/** Twice the ground inside a closed stroke. */
export function twiceInside(points: readonly InkPoint[]): number {
  let sum = 0
  for (let i = 0, j = points.length - 1; i < points.length; j = i++)
    sum += points[j]!.x * points[i]!.y - points[i]!.x * points[j]!.y
  return Math.abs(sum)
}

export type Leg = readonly [InkPoint, InkPoint]

/** Whether two straight legs cross, each well away from its own ends. */
function crossing([a, b]: Leg, [c, d]: Leg): boolean {
  const across = (b.x - a.x) * (d.y - c.y) - (b.y - a.y) * (d.x - c.x)
  if (Math.abs(across) < 1e-6) return false
  const t = ((c.x - a.x) * (d.y - c.y) - (c.y - a.y) * (d.x - c.x)) / across
  const u = ((c.x - a.x) * (b.y - a.y) - (c.y - a.y) * (b.x - a.x)) / across
  return within(t, [0.2, 0.8]) && within(u, [0.2, 0.8])
}

/** The middle of each side of a box, a little inside. Its corners do not count: a hand
 *  that goes round a box cuts them. */
function sidesOf(box: InkBox): InkPoint[] {
  const inset = Math.min(box.width, box.height) * 0.08
  const { x, y } = middle(box)
  return [
    { x, y: box.y + inset },
    { x, y: bottom(box) - inset },
    { x: box.x + inset, y },
    { x: right(box) - inset, y },
  ]
}

/** The pieces of one row of text, put together. */
function rowsOf(lines: readonly InkBox[]): InkBox[] {
  const rows: InkBox[] = []
  const pieces = lines.filter((l) => l.width > 0 && l.height > 0).sort((a, b) => a.y - b.y)
  for (const piece of pieces) {
    const last = rows[rows.length - 1]
    if (last && sharedHeight(last, piece) >= Math.min(last.height, piece.height) / 2)
      rows[rows.length - 1] = unionBox([last, piece])
    else rows.push(piece)
  }
  return rows
}

/* ---- the ink ---- */

interface Trace {
  arrow: boolean
  /** at equal steps, in the px of the frame */
  points: InkPoint[]
  start: InkPoint
  end: InkPoint
  box: InkBox
  loop: boolean
  /** how far apart its ends are, for its length without the tremble */
  straightness: number
  /** it goes from side to side: it is then no line, however long */
  wave: boolean
  /** a cross drawn in one go, with a turn */
  cross: boolean
  from?: StrokeFrame
  to?: StrokeFrame
}

/** Whether a stroke closes: its ends meet, or one goes past the other, as when a hand
 *  does not stop where it began. */
function closes(points: readonly InkPoint[], size: number): boolean {
  if (isLoop(points)) return true
  const third = Math.floor(points.length / 3)
  const meets = (end: InkPoint, others: readonly InkPoint[]) => others.some((p) => distance(end, p) <= size * 0.15)
  return meets(points[points.length - 1]!, points.slice(0, third)) || meets(points[0]!, points.slice(-third))
}

/**
 * Whether a stroke goes from one side of its way to the other, again and again, by more
 * than a hand trembles. It takes the points as they were drawn, in the px of the canvas,
 * and a tremble has one size on the screen: how long the stroke is changes nothing.
 * A stroke that comes back over a thing is read one way at a time.
 */
function isWave(points: readonly InkPoint[], zoom: number): boolean {
  const { width, height } = boxOf(points)
  const along = points.map((p) => (width >= height ? p.x : p.y))
  const ends = [0, ...turnsOf(along, Math.max(width, height) / 2), points.length - 1]
  return ends.slice(1).some((to, i) => {
    const a = points[ends[i]!]!
    const b = points[to]!
    const [dx, dy] = [b.x - a.x, b.y - a.y]
    const length = Math.hypot(dx, dy)
    if (!length) return false
    const aside = points.slice(ends[i], to + 1).map((p) => ((p.y - a.y) * dx - (p.x - a.x) * dy) / length)
    /* a hand trembles as far across as down: on a slope the two add up */
    const tremble = (2 * HAND * (Math.abs(dx) + Math.abs(dy))) / length / zoom
    return turnsOf(aside, tremble).length > LINE_TURNS
  })
}

function traceOf(stroke: InkStroke, scene: StrokeScene, detail: number): Trace {
  const { frame, frames, zoom } = scene
  const first = stroke.points[0]!
  const last = stroke.points[stroke.points.length - 1]!
  const arrow = stroke.kind === 'arrow'
  const local = (arrow ? [first, last] : stroke.points).map((p) => (frame ? frameDesignPoint(p, frame) : p))
  const points = evenly(local, detail)
  const box = boxOf(points)
  const size = Math.max(box.width, box.height)
  const plain = simplifyStroke(points, Math.max((2 * HAND) / zoom, size * 0.04))
  const legs = plain.slice(1).map((p, i): Leg => [plain[i]!, p])
  const opening = legs[0]
  const closing = legs[legs.length - 1]
  /* each leg goes from one side to the other: a loop that ends past its start does not */
  const isLong = ([a, b]: Leg) => Math.abs(b.x - a.x) >= box.width * 0.6 && Math.abs(b.y - a.y) >= box.height * 0.6
  const cross =
    !!opening &&
    !!closing &&
    (legs.length === 3 || legs.length === 4) &&
    isLong(opening) &&
    isLong(closing) &&
    crossing(opening, closing)
  const length = lengthOf(plain)
  const thickness = length ? twiceInside(points) / length : 0
  const start = points[0]!
  const end = points[points.length - 1]!
  return {
    arrow,
    points,
    start,
    end,
    box,
    loop: !arrow && !cross && closes(points, size) && thickness * zoom >= FLAT_LOOP,
    straightness: length ? distance(start, end) / length : 0,
    wave: !arrow && isWave(stroke.points, zoom),
    cross,
    from: frameAt(first, frames),
    to: frameAt(last, frames),
  }
}

const isLine = (t: Trace) => !t.loop && !t.cross && !t.wave && t.straightness >= LINE

/** Leaves out the head somebody drew at the end of a line. */
function withoutHeads(traces: readonly Trace[], zoom: number): Trace[] {
  return traces.filter((t, i) => {
    const size = Math.max(t.box.width, t.box.height)
    if (size * zoom > 48) return true
    return !traces
      .slice(0, i)
      .some(
        (line) =>
          isLine(line) &&
          size <= distance(line.start, line.end) * 0.35 &&
          boxGap(t.box, { ...line.end, width: 0, height: 0 }) * zoom <= 16,
      )
  })
}

/* ---- the things ---- */

const signs = new Intl.Segmenter()
const countOf = (text: string) => Array.from(text).length

/** The start of a text, `most` letters at most. It never ends inside a sign made of
 *  several, as a flag or a family. */
function startOf(text: string, most: number): string {
  let kept = ''
  let count = 0
  for (const { segment } of signs.segment(text)) {
    count += countOf(segment)
    if (count > most) break
    kept += segment
  }
  return kept
}

/** A text on one line, with "…" when some of it is left out. */
function short(text: string, most = MAX_LETTERS): string {
  const line = text.replace(/[\s\p{Cc}\p{Cs}]+/gu, ' ').trim()
  if (countOf(line) <= most) return line
  const kept = startOf(line, most - 1)
  return kept && kept + '…'
}

const memo = <T>(make: (i: number) => T) => {
  const known = new Map<number, T>()
  return (i: number): T => {
    if (!known.has(i)) known.set(i, make(i))
    return known.get(i)!
  }
}

/** The things of a frame, what each one is, and which one holds which. */
export class Things {
  readonly children: number[][]
  readonly parent: number[]
  private readonly list: readonly StrokeThing[]
  private readonly page?: { width: number; height: number }

  constructor(list: readonly StrokeThing[], page?: { width: number; height: number }) {
    this.list = list
    this.page = page
    this.children = list.map(() => [])
    /* a parent comes before what it holds: anything else would go round for ever */
    this.parent = list.map(({ parent }, i) => (parent >= 0 && parent < i ? parent : -1))
    this.parent.forEach((p, i) => p >= 0 && this.children[p]!.push(i))
  }

  at(i: number): StrokeThing {
    return this.list[i]!
  }

  ancestors(i: number): number[] {
    const out: number[] = []
    for (let p = this.parent[i]!; p >= 0; p = this.parent[p]!) out.push(p)
    return out
  }

  /** One of them holds the other. */
  related(a: number, b: number): boolean {
    return a === b || this.ancestors(a).includes(b) || this.ancestors(b).includes(a)
  }

  /** The lines of text in it, also those of what it holds. */
  readonly rows = memo((i): InkBox[] => {
    const own = this.at(i).lines
    return rowsOf(own?.length ? own : this.children[i]!.flatMap((c) => this.rows(c)))
  })

  private isText(i: number): boolean {
    const { lines, text, tag } = this.at(i)
    return lines ? lines.length > 0 : !!text && !this.children[i]!.length && !PAGES.has(tag)
  }

  private isPicture(i: number): boolean {
    const { tag, role, picture } = this.at(i)
    return PICTURES.has(tag) || role === 'img' || picture === true
  }

  /** A link of one line: a card that is one link, with a picture and a line, is not. */
  private isLineLink(i: number): boolean {
    const { tag, role, box } = this.at(i)
    if (tag !== 'a' && role !== 'link') return false
    const rows = this.rows(i)
    return rows.length === 1 && box.height <= rows[0]!.height * 4
  }

  readonly kind = memo((i): ThingKind => {
    const { tag, role, box, fontSize = NaN, ground, holds: held } = this.at(i)
    if (FIELDS.has(tag)) return 'field'
    if (tag === 'button' || role === 'button') return 'button'
    if (this.isLineLink(i)) return ground ? 'button' : 'link'
    if (this.isPicture(i)) return Math.max(box.width, box.height) <= ICON_SIZE ? 'icon' : 'image'
    if (HEADINGS.has(tag) || role === 'heading') return 'title'
    if (this.isText(i)) {
      if (fontSize >= TITLE_SIZE) return 'title'
      return fontSize <= SMALL_SIZE && this.rows(i).length === 1 ? 'smallLine' : 'text'
    }
    return ground && (held ?? this.children[i]!.length) > 0 ? 'card' : 'part'
  })

  isPressed(i: number): boolean {
    return isPressedKind(this.kind(i))
  }

  /** The page itself, or what covers all of it. */
  readonly isPage = memo((i): boolean => {
    const { tag, box } = this.at(i)
    if (PAGES.has(tag)) return true
    if (!this.page || (this.kind(i) !== 'card' && this.kind(i) !== 'part')) return false
    return box.x <= 2 && box.y <= 2 && right(box) >= this.page.width - 2 && bottom(box) >= this.page.height - 2
  })

  /** What one points at there: the button for its label, the drawing for its lines,
   *  the text for the few words of it in bold. */
  readonly whole = memo((i): number => {
    const up = [...this.ancestors(i).reverse(), i]
    const pressed = up.find((a) => this.isPressed(a))
    if (pressed !== undefined) return pressed
    const picture = up.find((a) => this.isPicture(a))
    if (picture !== undefined) return picture
    let text = i
    while (this.at(text).inline && this.parent[text]! >= 0 && this.at(this.parent[text]!).lines?.length)
      text = this.parent[text]!
    return text
  })

  /** A box nobody sees: no ground, no edge, no name, no text. */
  isWrapper(i: number): boolean {
    const { name, component } = this.at(i)
    return this.kind(i) === 'part' && !name && !component && this.children[i]!.length > 0
  }

  /** What one sees of a box nobody sees, when it holds one thing. */
  seen(i: number): number {
    let at = i
    while (this.isWrapper(at) && this.at(at).holds === 1) at = this.children[at]![0]!
    return this.whole(at)
  }

  /** Where one sees it: the lines of a text, and not the empty end of its box. */
  readonly box = memo((i): InkBox => {
    const kind = this.kind(i)
    const isText = kind === 'title' || kind === 'smallLine' || kind === 'text' || kind === 'link'
    const rows = isText ? this.rows(i) : []
    return rows.length ? unionBox(rows) : this.at(i).box
  })

  /** Things one can point at: no part of another, not the page. */
  readonly all = () => (this.known ??= this.list.map((_, i) => i).filter((i) => this.whole(i) === i && !this.isPage(i)))
  private known?: number[]

  /** The ones a person sees: a point between the things of a box nobody sees is on
   *  what is behind that box. */
  readonly visible = () => (this.shown ??= this.all().filter((i) => !this.isWrapper(i)))
  private shown?: number[]

  /** The smallest one under a point; of two, the one that comes last is over. */
  under(p: InkPoint): number | undefined {
    let best: number | undefined
    for (const i of this.visible())
      if (holds(this.at(i).box, p) && (best === undefined || area(this.at(i).box) <= area(this.at(best).box))) best = i
    return best
  }

  /** The largest one that holds a point and not the other. */
  largest(p: InkPoint, not: InkPoint): number | undefined {
    let best: number | undefined
    for (const i of this.all()) {
      const { box } = this.at(i)
      if (!holds(box, p) || holds(box, not)) continue
      if (best === undefined || area(box) > area(this.at(best).box)) best = i
    }
    return best
  }

  facts(i: number): ThingFacts {
    const { name, component, text, label, placeholder } = this.at(i)
    const kind = this.kind(i)
    const given = short(name ?? '')
    const made = short(component ?? '')
    /* never what is in a field: somebody may have typed it */
    const says = short((kind === 'field' ? label || placeholder : text || label) ?? '')
    return {
      kind,
      ...(given ? { name: given } : {}),
      ...(made ? { component: made } : {}),
      ...(says ? { text: says } : {}),
    }
  }
}

/* ---- step one: the facts ---- */

/** What the ink says, before it has the name of its frame. */
interface Said {
  deed: Deed
  things: number[]
  beside?: number
}

class Reader {
  readonly things: Things
  readonly zoom: number
  readonly frame?: StrokeFrame

  constructor(things: Things, zoom: number, frame?: StrokeFrame) {
    this.things = things
    this.zoom = zoom
    this.frame = frame
  }

  /** The rule of the zoom: the smallest part a stroke has to hit is twice as large as the
   *  tremble of a hand on the screen, or nobody can tell what was meant. Only a line along
   *  a whole line of text may be sure below that: see `isSurelyThrough`. */
  private canHit(size: number): boolean {
    return size * this.zoom >= 2 * HAND
  }

  read(traces: readonly Trace[]): Said {
    const loops = traces.filter((t) => t.loop)
    const lines = traces.filter((t) => !t.loop)
    const circled = loops.length ? this.circled(loops) : undefined
    if (!lines.length) return circled ?? this.onlyName(traces[0]!)
    const said = this.lines(lines)
    if (!said || said.deed.does === 'mark') return said ?? this.onlyName(traces[0]!)
    /* a loop round the thing the line is about says the same; round another, it does not */
    const same = !loops.length || (circled?.things.length === 1 && circled.things[0] === said.things[0])
    return same ? said : this.onlyName(traces[0]!)
  }

  private lines(lines: readonly Trace[]): Said | undefined {
    /* a wave strikes nothing, moves nothing and leads nowhere */
    if (lines.some((t) => t.wave)) return undefined
    const away = lines.filter((t) => t.to && t.from && t.from.id === this.frame?.id && t.to.id !== t.from.id)
    if (away.length) return away.length === lines.length ? this.toFrame(away) : undefined
    const struck = this.struck(lines)
    if (struck === 'unsure') return undefined
    if (struck !== undefined) return { deed: { does: 'strike', thing: this.things.facts(struck) }, things: [struck] }
    const [only] = lines
    return lines.length === 1 && only && (only.arrow || isLine(only)) ? this.moved(only) : undefined
  }

  /* ---- only its name ---- */

  onlyName(trace: Trace): Said {
    return this.named(this.nameUnder(trace))
  }

  private named(thing: number | undefined): Said {
    return thing === undefined
      ? { deed: { does: 'mark' }, things: [] }
      : { deed: { does: 'mark', thing: this.things.facts(thing) }, things: [thing] }
  }

  private nameUnder(trace: Trace): number | undefined {
    const { things } = this
    const inside = (f?: StrokeFrame) => f?.id === this.frame?.id
    if (trace.arrow) {
      const at = things.under(inside(trace.to) ? trace.end : trace.start)
      if (at !== undefined) return at
    } else if (!trace.loop && inside(trace.from) && trace.to && !inside(trace.to)) {
      const at = things.under(trace.start)
      if (at !== undefined) return at
    }
    /* from one side of a card to the other, it is about the card and not a text in it */
    const isCrossed = (i: number) =>
      things.kind(i) === 'card' && sharedWidth(trace.box, things.box(i)) === things.box(i).width
    const isInCrossed = (i: number) =>
      !contains(padBox(things.box(i), (2 * HAND) / this.zoom), trace.box) && things.ancestors(i).some(isCrossed)
    let best: { i: number; gap: number } | undefined
    let most: { i: number; count: number } | undefined
    for (const i of things.visible()) {
      const box = things.box(i)
      const slack = Math.max((2 * HAND) / this.zoom, Math.min(box.height * 0.5, 24))
      if (boxGap(trace.box, box) > slack) continue
      const near = padBox(box, slack)
      let held = 0
      let count = 0
      let gap = 0
      for (const p of trace.points) {
        if (holds(near, p)) held++
        if (holds(box, p)) count++
        /* a line under a text is about that text, not about the next one */
        gap += Math.max(0, p.y - bottom(box)) + 2 * Math.max(0, box.y - p.y)
      }
      const bestCount = most?.count ?? 0
      if (count > bestCount || (count && count === bestCount && area(box) <= area(things.box(most!.i))))
        most = { i, count }
      if (held < trace.points.length * 0.75 || isInCrossed(i)) continue
      const closer =
        !best ||
        (things.related(i, best.i)
          ? area(box) <= area(things.box(best.i))
          : gap < best.gap || (gap === best.gap && area(box) < area(things.box(best.i))))
      if (closer) best = { i, gap }
    }
    const found = best ?? most
    return found?.i
  }

  /* ---- a loop ---- */

  /** Things wholly in the loops, seen as people do: a box nobody sees is what it holds. */
  private enclosed(loops: readonly Trace[]): number[] {
    const { things } = this
    const inLoop = (i: number) => {
      const box = things.box(i)
      if (!(area(box) > 0)) return false
      const points = [middle(box), ...sidesOf(box)]
      return loops.some(
        (loop) =>
          sharedWidth(loop.box, box) >= box.width * 0.8 &&
          sharedHeight(loop.box, box) >= box.height * 0.8 &&
          points.every((p) => goesRound(loop.points, p)),
      )
    }
    const chosen = new Set(things.all().filter(inLoop))
    for (const i of chosen) if (things.isWrapper(i) && things.children[i]!.some((c) => chosen.has(c))) chosen.delete(i)
    return [...chosen].filter((i) => !things.ancestors(i).some((a) => chosen.has(a)))
  }

  private wordsIn(loops: readonly Trace[], i: number): number[] {
    const words = this.things.at(i).words ?? []
    return words.flatMap(({ box }, at) => {
      const centre = middle(box)
      const isIn = loops.some(
        (loop) =>
          holds(loop.box, centre) &&
          goesRound(loop.points, centre) &&
          sidesOf(box).filter((p) => goesRound(loop.points, p)).length >= 3,
      )
      return isIn ? [at] : []
    })
  }

  /** Things a loop goes through the heart of without holding them whole. */
  private cut(loops: readonly Trace[], whole: readonly number[]): number[] {
    const { things } = this
    const chosen = new Set(whole)
    const over = new Set(whole.flatMap((i) => things.ancestors(i)))
    const out: number[] = []
    for (const i of things.all()) {
      if (chosen.has(i) || things.kind(i) === 'part') continue
      const box = things.box(i)
      /* what holds them is not cut by a loop that stays in it */
      if (over.has(i) && loops.every((loop) => contains(box, loop.box))) continue
      if (!loops.some((loop) => boxGap(loop.box, box) === 0)) continue
      if (things.ancestors(i).some((a) => chosen.has(a))) continue
      const isCut = things.at(i).words?.length
        ? this.wordsIn(loops, i).length > 0
        : loops.some((loop) => goesRound(loop.points, middle(box)))
      if (isCut) out.push(i)
      /* one with others whole, or three, and nobody can tell */
      if (out.length > 2 || (whole.length && out.length)) break
    }
    /* the card that holds the text is not cut by a loop round its words */
    return out.filter((i) => !out.some((o) => o !== i && things.ancestors(o).includes(i)))
  }

  private circled(loops: readonly Trace[]): Said | undefined {
    const { things } = this
    const whole = this.enclosed(loops)
    const cut = this.cut(loops, whole)
    if (whole.length && cut.length) return undefined
    if (!whole.length) return cut.length === 1 ? this.wordsOf(loops, cut[0]!) : undefined
    if (!whole.every((i) => this.canHit(Math.min(things.box(i).width, things.box(i).height)))) return undefined
    if (whole.length === 1) return { deed: { does: 'circle', thing: things.facts(whole[0]!) }, things: whole }
    const kind = things.kind(whole[0]!)
    const same = whole.every((i) => things.kind(i) === kind)
    return {
      deed: { does: 'many', count: whole.length, ...(same ? { kind } : {}) },
      things: whole.slice(0, MAX_TARGETS),
    }
  }

  private wordsOf(loops: readonly Trace[], i: number): Said | undefined {
    const { things } = this
    if (things.isPressed(i)) return { deed: { does: 'circle', thing: things.facts(i) }, things: [i] }
    const words = things.at(i).words ?? []
    const chosen = this.wordsIn(loops, i)
    const first = chosen[0]
    if (first === undefined) return this.named(i)
    const picked = chosen.map((at) => words[at]!)
    const ground = unionBox(loops.map((loop) => loop.box))
    const isSure =
      /* one run of words: the ends of two lines are not a quote */
      chosen[chosen.length - 1]! - first === chosen.length - 1 &&
      picked.every(({ box }) => this.canHit(box.height)) &&
      picked.reduce((sum, { box }) => sum + area(box), 0) >= area(ground) * WORDS_FILL
    if (!isSure) return this.named(i)
    const all = chosen.length === words.length
    return {
      deed: {
        does: 'circle',
        thing: things.facts(i),
        ...(all ? {} : { words: short(picked.map((w) => w.text).join(' ')) }),
      },
      things: [i],
    }
  }

  /* ---- a line through, a cross ---- */

  /** A stroke that goes on far past a thing, or ends in another, is not about it. */
  private endsOn(trace: Trace, i: number): boolean {
    const { things } = this
    const box = things.box(i)
    const past = Math.max((12 * HAND) / this.zoom, box.width / 2)
    const ends = [trace.start, trace.end]
    if (!ends.every((p) => holds(padBox(box, past), p))) return false
    const inside = (-2 * HAND) / this.zoom
    return !things
      .visible()
      .some(
        (o) =>
          things.kind(o) !== 'part' &&
          ends.some((p) => holds(padBox(things.box(o), inside), p)) &&
          !things.related(o, i),
      )
  }

  /** Marks the cells of a row that a stroke goes along, in its middle. False when it is
   *  elsewhere for part of its way through the row: it is then no line through it. */
  private goesAlong(trace: Trace, row: InkBox, cells: boolean[]): boolean {
    if (boxGap(trace.box, row) > 0) return false
    const own: Array<[number, number]> = []
    let ink = 0
    let inMiddle = 0
    for (let k = 1; k < trace.points.length; k++) {
      const a = trace.points[k - 1]!
      const b = trace.points[k]!
      const x = (a.x + b.x) / 2
      const y = ((a.y + b.y) / 2 - row.y) / row.height
      if (x < row.x || x > right(row) || y < -0.5 || y > 1.5) continue
      const length = distance(a, b)
      ink += length
      if (!within(y, TEXT_MIDDLE)) continue
      inMiddle += length
      own.push([Math.min(a.x, b.x), Math.max(a.x, b.x)])
    }
    if (!inMiddle || inMiddle < ink * IN_MIDDLE) return false
    const cell = row.width / cells.length
    for (const [from, to] of own)
      for (let c = Math.max(0, Math.ceil((from - row.x) / cell - 0.5)); c < cells.length; c++) {
        if (row.x + (c + 0.5) * cell > to) break
        cells[c] = true
      }
    return true
  }

  /**
   * Whether a line through a small text is surely not one under it, nor one over it. Each
   * point is off by a tremble, but the mean height of a long line is off by far less: three
   * times its spread has to fit between that height and the feet of the letters. The
   * shorter the text or the farther the page, the less room there is, until there is none.
   */
  private isSurelyThrough(trace: Trace, row: InkBox): boolean {
    const over = trace.points.filter((p) => within(p.x, [row.x, right(row)]))
    const run = boxOf(over).width * this.zoom
    if (!run) return false
    const spread = (HAND / Math.sqrt(3)) * Math.sqrt(SWING / run)
    const mean = over.reduce((sum, p) => sum + p.y, 0) / over.length
    const centre = (TEXT_MIDDLE[0] + TEXT_MIDDLE[1]) / 2
    const off = Math.abs(mean - row.y - row.height * centre)
    return off * this.zoom + 3 * spread <= row.height * (UNDER - centre) * this.zoom
  }

  /** How much of each row is struck, or null when one of the strokes strikes none. */
  private strikes(lines: readonly Trace[], rows: readonly InkBox[]): number[] | null {
    const cells = rows.map(() => new Array<boolean>(40).fill(false))
    const eachStrikes = lines.every((t) => rows.filter((row, r) => this.goesAlong(t, row, cells[r]!)).length > 0)
    return eachStrikes ? cells.map((row) => row.filter(Boolean).length / row.length) : null
  }

  /** One straight stroke through the middle of a box, from one side to the other. For a
   *  card it goes past both: in it, it may be a line between two of the things it holds. */
  private throughBox(trace: Trace, i: number): boolean {
    if (trace.straightness < STRAIGHT) return false
    const box = this.things.box(i)
    const { start: a, end: b } = trace
    const flat = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y)
    const run = flat ? sharedWidth(trace.box, box) / box.width : sharedHeight(trace.box, box) / box.height
    if (run < (this.things.kind(i) === 'card' ? 1 : THROUGH)) return false
    /* a bow that leaves the box goes round its middle, not through it */
    const between = trace.points.filter((p) =>
      flat ? within(p.x, [box.x, right(box)]) : within(p.y, [box.y, bottom(box)]),
    )
    if (between.filter((p) => holds(box, p)).length < between.length * THROUGH) return false
    const centre = middle(box)
    const at = flat
      ? (a.y + ((centre.x - a.x) / (b.x - a.x)) * (b.y - a.y) - box.y) / box.height
      : (a.x + ((centre.y - a.y) / (b.y - a.y)) * (b.x - a.x) - box.x) / box.width
    return within(at, BOX_MIDDLE)
  }

  private struck(lines: readonly Trace[]): number | 'unsure' | undefined {
    if (lines.some((t) => t.arrow)) return undefined
    const [a, b] = lines
    const legs = (t: Trace): Leg => [t.start, t.end]
    if (lines.length === 1 && a?.cross) return this.crossed(a.box) ?? 'unsure'
    if (lines.length === 2 && isLine(a!) && isLine(b!) && crossing(legs(a!), legs(b!))) {
      const over = this.crossed(unionBox([a!.box, b!.box]))
      if (over !== undefined) return over
    }
    const { things } = this
    const near = things
      .visible()
      .filter((i) => things.kind(i) !== 'part' && lines.every((t) => boxGap(t.box, things.box(i)) === 0))
    const texts: number[] = []
    const boxes: number[] = []
    for (const i of near) {
      const kind = things.kind(i)
      const isBox = kind !== 'title' && kind !== 'smallLine' && kind !== 'text'
      const rows = isBox && !things.isPressed(i) ? [] : things.rows(i)
      const isThrough = rows.length > 0 && this.strikes(lines, rows)?.every((covered) => covered >= THROUGH)
      if (isThrough && lines.every((t) => this.endsOn(t, i))) {
        const isNear = rows.every((r) => this.canHit(r.height * (TEXT_MIDDLE[1] - TEXT_MIDDLE[0])))
        const [row, ...more] = rows
        const isSure = isNear || (!isBox && !more.length && lines.every((t) => this.isSurelyThrough(t, row!)))
        if (!isSure) return 'unsure'
        texts.push(i)
      } else if (isBox && lines.every((t) => this.throughBox(t, i) && this.endsOn(t, i))) boxes.push(i)
    }
    /* two at once, as a text and the card round it when the line goes past both its sides */
    const [thing, ...others] = [...texts, ...boxes]
    if (thing === undefined) return undefined
    if (others.length) return 'unsure'
    if (!texts.length) {
      const { width, height } = things.box(thing)
      if (!this.canHit(Math.min(width, height) * (BOX_MIDDLE[1] - BOX_MIDDLE[0]))) return 'unsure'
      /* or the card and one line of a text in it */
      const isInIt = (i: number) => i !== thing && things.ancestors(i).includes(thing)
      if (near.some((i) => isInIt(i) && this.strikes(lines, things.rows(i))?.some((c) => c >= THROUGH))) return 'unsure'
    }
    /* a link in a sentence is also a few words of it */
    if (things.at(thing).inline && things.at(things.parent[thing]!)?.lines?.length) return 'unsure'
    return thing
  }

  private crossed(cross: InkBox): number | undefined {
    const { things } = this
    const fits: Array<{ i: number; fit: number }> = []
    for (const i of things.all()) {
      const box = things.box(i)
      const wide = sharedWidth(cross, box)
      const high = sharedHeight(cross, box)
      if (things.kind(i) === 'part' || !wide || !high) continue
      if (wide < box.width * CROSSED || high < box.height * CROSSED) continue
      const isMiddle = holds(padBox(box, -Math.min(box.width, box.height) / 4), middle(cross))
      const fit = (wide * high) / (area(cross) + area(box) - wide * high)
      fits.push({ i, fit: isMiddle && this.canHit(Math.min(box.width, box.height)) ? fit : 0 })
    }
    fits.sort((a, b) => b.fit - a.fit)
    const [best, next] = fits
    if (!best || best.fit < CROSS_FIT) return undefined
    /* two that fit as well, or another one beside it under the same cross */
    if (next && next.fit > best.fit * 0.8) return undefined
    if (fits.some(({ i }) => !things.related(i, best.i))) return undefined
    /* a small cross in the middle of a card, over its text: the text, or the card? */
    const isOnHolder = things.ancestors(best.i).some((i) => {
      const box = things.box(i)
      return (
        things.kind(i) === 'card' &&
        !things.isPage(i) &&
        cross.width >= box.width * CROSS_HOLDER &&
        cross.height >= box.height * CROSS_HOLDER
      )
    })
    return isOnHolder ? undefined : best.i
  }

  /* ---- a move ---- */

  private moved(line: Trace): Said | undefined {
    const { things } = this
    const mover = things.largest(line.start, line.end)
    const target = things.largest(line.end, line.start)
    if (mover === undefined || target === undefined) return undefined
    const name = things.seen(mover)
    const where = this.whereTo(line, mover, target)
    if (!where) return this.named(name)
    const beside = things.seen(target)
    const thing = things.facts(name)
    const deed: Deed =
      where === 'top' || where === 'bottom'
        ? { does: 'move', thing, where }
        : { does: 'move', thing, where, other: things.facts(beside) }
    return { deed, things: [name], beside }
  }

  private whereTo(line: Trace, mover: number, target: number): 'top' | 'bottom' | 'above' | 'below' | undefined {
    const { things } = this
    const parent = things.parent[mover]!
    if (parent < 0 || parent !== things.parent[target]) return undefined
    const siblings = things.children[parent]!
    /* one that the page did not send could be the first, or stand beside */
    if (things.at(parent).holds !== siblings.length) return undefined
    const boxOfThing = (i: number) => things.at(i).box
    const [from, to] = [boxOfThing(mover), boxOfThing(target)]
    if (!this.canHit(to.height / 2) || !this.canHit(from.height / 2)) return undefined
    if (Math.abs(line.end.y - line.start.y) < Math.abs(line.end.x - line.start.x) * MOVE_SLOPE) return undefined
    const isBeside = (a: InkBox, b: InkBox) => sharedHeight(a, b) > Math.min(a.height, b.height) * BESIDE
    const hasNeighbour = (i: number) => siblings.some((s) => s !== i && isBeside(boxOfThing(s), boxOfThing(i)))
    if (hasNeighbour(mover) || hasNeighbour(target)) return undefined
    const past = line.end.y - middle(to).y
    if (Math.abs(past) * this.zoom < HAND) return undefined
    const above = past < 0
    /* the order one sees, which the code of the page may turn round */
    const order = [...siblings].sort((a, b) => middle(boxOfThing(a)).y - middle(boxOfThing(b)).y)
    const at = order.indexOf(target)
    if (order.indexOf(mover) === (above ? at - 1 : at + 1)) return undefined
    if (above) return at === 0 ? 'top' : 'above'
    return at === order.length - 1 ? 'bottom' : 'below'
  }

  /* ---- a line to another frame ---- */

  private toFrame(lines: readonly Trace[]): Said | undefined {
    const starts = new Set(lines.map((t) => this.startOf(t)))
    const [thing] = starts
    const { to } = lines[0]!
    if (starts.size > 1 || !to || lines.some((t) => t.to!.id !== to.id)) return undefined
    const name = short(to.name ?? '')
    const things = thing === undefined ? [] : [thing]
    const facts = thing === undefined ? undefined : this.things.facts(thing)
    const isDoor = facts?.kind === 'button' || facts?.kind === 'link'
    if (facts && isDoor && name && !to.image && !to.alone)
      return { deed: { does: 'open', thing: facts, to: name }, things }
    return {
      deed: {
        does: 'line',
        ...(facts ? { thing: facts } : {}),
        ...(name ? { to: name } : {}),
        ...(to.image ? { image: true } : {}),
      },
      things,
    }
  }

  /** What a line to another frame starts from. A button is still meant when the pen
   *  starts beside it by no more than the hand trembles. */
  private startOf({ start }: Trace): number | undefined {
    const { things } = this
    const at = things.under(start)
    if (at !== undefined && things.isPressed(at)) return this.canHitThing(at) ? at : undefined
    const near = things
      .all()
      .filter(
        (i) => things.isPressed(i) && this.canHitThing(i) && holds(padBox(things.at(i).box, HAND / this.zoom), start),
      )
    if (near.length === 1) return near[0]
    return at
  }

  private canHitThing(i: number): boolean {
    const { box } = this.things.at(i)
    return this.canHit(Math.min(box.width, box.height))
  }
}

/** An image or a shape alone on the canvas, as a thing. */
function aloneThing(frame: StrokeFrame, box: InkBox): StrokeThing {
  return {
    parent: -1,
    selector: '',
    tag: frame.image ? 'img' : 'div',
    text: '',
    box,
    ...(frame.name ? { name: frame.name } : {}),
  }
}

const boxAt = ({ width, height }: InkBox, x = 0, y = 0): InkBox => ({ x, y, width, height })

/** The reader of a scene, or null when the frame did not say what is in it. */
function readerOf({ frame, frames, things, zoom }: StrokeScene): Reader | null {
  if (!frame) {
    const alone = frames.filter((f) => !f.hidden && (f.alone || f.image))
    return new Reader(new Things(alone.map((f) => aloneThing(f, boxAt(f, f.x, f.y)))), zoom)
  }
  if (frame.alone || frame.image) return new Reader(new Things([aloneThing(frame, boxAt(frame))]), zoom, frame)
  return things ? new Reader(new Things(things, frame), zoom, frame) : null
}

function readingOf(said: Said, { frame, frames }: StrokeScene): StrokeReading {
  const facts = { ...said.deed }
  if (!frame) {
    const alone = frames.filter((f) => !f.hidden && (f.alone || f.image))
    return { facts, things: [], ...(said.things.length ? { alone: said.things.map((i) => alone[i]!.id) } : {}) }
  }
  if (frame.alone || frame.image) return { facts, things: [] }
  const name = short(frame.name ?? '')
  return {
    facts: { ...facts, ...(name ? { frame: name } : {}) },
    things: said.things,
    ...(said.beside !== undefined ? { beside: said.beside } : {}),
  }
}

/**
 * What the strokes of one comment say, in the order they were drawn, in the px of the
 * canvas. Null when the frame under them did not answer: the comment then has no
 * facts, as one from before.
 */
export function readStrokes(strokes: readonly InkStroke[], scene: StrokeScene): StrokeReading | null {
  const reader = readerOf(scene)
  if (!reader) return null
  const inked = strokes.filter((s) => s.points.length > 0)
  /* the dot of an "i" says nothing by itself, and takes nothing from what the strokes say */
  const lines = inked.filter((s) => s.points.length > 1)
  const drawn = lines.length ? lines : inked
  const detail = Math.max(48, Math.min(160, Math.floor(2400 / Math.max(1, drawn.length))))
  const traces = withoutHeads(
    drawn.map((s) => traceOf(s, scene, detail)),
    scene.zoom,
  )
  return readingOf(traces.length ? reader.read(traces) : { deed: { does: 'mark' }, things: [] }, scene)
}

/**
 * What a click says. `at` is a point of the canvas, or null for a click on the name of
 * the frame. Null on the empty canvas, and when the frame did not answer.
 */
export function readClick(at: InkPoint | null, scene: StrokeScene): StrokeReading | null {
  const { frame } = scene
  if (!frame) return null
  const isThing = frame.alone || frame.image
  if (!at && !isThing) return readingOf({ deed: { does: 'page' }, things: [] }, scene)
  const reader = readerOf(scene)
  if (!reader) return null
  const { things } = reader
  const thing = isThing ? 0 : things.under(frameDesignPoint(at!, frame))
  const said: Said =
    thing === undefined
      ? { deed: { does: 'page' }, things: [] }
      : { deed: { does: 'point', thing: things.facts(thing) }, things: [thing] }
  return readingOf(said, scene)
}

/* ---- what was saved, read again ---- */

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isKind = (value: unknown): value is ThingKind => THING_KINDS.some((kind) => kind === value)

const textIn = (value: unknown): string => (typeof value === 'string' ? short(value) : '')

export function parseThing(value: unknown): ThingFacts | undefined {
  if (!isRecord(value)) return undefined
  const name = textIn(value.name)
  const component = textIn(value.component)
  const text = textIn(value.text)
  /* a kind from a later version is still a part of the page */
  if (typeof value.kind !== 'string') return undefined
  const kind = isKind(value.kind) ? value.kind : 'part'
  return { kind, ...(name ? { name } : {}), ...(component ? { component } : {}), ...(text ? { text } : {}) }
}

function parseDeed(value: Record<string, unknown>): Deed | null {
  const thing = parseThing(value.thing)
  const to = textIn(value.to)
  const words = textIn(value.words)
  switch (value.does) {
    case 'page':
      return { does: 'page' }
    case 'many': {
      const { count, kind, together } = value
      if (typeof count !== 'number' || !Number.isInteger(count) || count < 2 || count > 1500) return null
      return {
        ...{ does: 'many', count },
        ...(isKind(kind) ? { kind } : {}),
        ...(together === true ? { together } : {}),
      }
    }
    case 'line':
      return {
        does: 'line',
        ...(thing ? { thing } : {}),
        ...(to ? { to } : {}),
        ...(value.image === true ? { image: true } : {}),
      }
    case 'point':
    case 'strike':
      return thing ? { does: value.does, thing } : null
    case 'circle':
      return thing ? { does: 'circle', thing, ...(words ? { words } : {}) } : null
    case 'open':
      return thing && to ? { does: 'open', thing, to } : null
    case 'move': {
      const { where } = value
      const other = parseThing(value.other)
      if (thing && (where === 'top' || where === 'bottom')) return { does: 'move', thing, where }
      if (thing && other && (where === 'above' || where === 'below')) return { does: 'move', thing, where, other }
      break
    }
    case 'mark':
      return { does: 'mark', ...(thing ? { thing } : {}) }
  }
  /* what a later version found: the name of its thing is still true */
  return thing ? { does: 'mark', thing } : null
}

/** Facts from the database or from a browser, kept to what this version knows. Null
 *  when nothing in them can be read: the comment is then one without facts. */
export function parseFacts(value: unknown): StrokeFacts | null {
  if (!isRecord(value)) return null
  const deed = parseDeed(value)
  const frame = textIn(value.frame)
  return deed && { ...deed, ...(frame ? { frame } : {}) }
}

/* ---- step two: the words ---- */

/** The name of a thing, then what the ink says of it. */
export interface StrokeWords {
  name: string
  says?: string
}

export interface Noun {
  one: string
  many: string
  /** how the rest of the sentence agrees with it, where a language does */
  feminine?: true
}

export interface Phrases {
  kinds: Record<ThingKind, Noun>
  things: Noun
  drawing: string
  page: string
  wholePage: string
  goesAway: string
  toTop: string
  toBottom: string
  /** a thing that is only called by its kind, after "above" and "below" */
  ofKind: (of: Noun) => string
  /** the same at the start of a sentence: "The title" */
  theKind: (of: Noun) => string
  /** one that has a name, or whose words are quoted: these are never translated */
  ofName: (name: string) => string
  above: (it: string) => string
  below: (it: string) => string
  opens: (page: string) => string
  forBoth: (of: Noun) => string
  forAll: (of: Noun) => string
}

/* Record<Locale, …> asks for every word in every language, as the Catalog type of
   src/lib/i18n does: a missing one does not compile. They are here because the
   server, which writes to agents, does not load src. */
export const PHRASES: Record<Locale, Phrases> = {
  en: {
    kinds: {
      field: { one: 'Field', many: 'fields' },
      button: { one: 'Button', many: 'buttons' },
      link: { one: 'Link', many: 'links' },
      icon: { one: 'Icon', many: 'icons' },
      image: { one: 'Image', many: 'images' },
      title: { one: 'Title', many: 'titles' },
      smallLine: { one: 'Small line', many: 'small lines' },
      text: { one: 'Text', many: 'texts' },
      card: { one: 'Card', many: 'cards' },
      part: { one: 'Part', many: 'parts' },
    },
    things: { one: 'Thing', many: 'things' },
    drawing: 'Drawing',
    page: 'Page',
    wholePage: 'the whole page',
    goesAway: 'goes away',
    toTop: 'moves to the top',
    toBottom: 'moves to the bottom',
    ofKind: (of) => of.one,
    theKind: (of) => `The ${of.one.toLowerCase()}`,
    ofName: (name) => name,
    above: (it) => `moves above ${it}`,
    below: (it) => `moves below ${it}`,
    opens: (page) => `opens ${page}`,
    forBoth: () => 'one comment for both',
    forAll: () => 'one comment for all',
  },
  'pt-BR': {
    kinds: {
      field: { one: 'Campo', many: 'campos' },
      button: { one: 'Botão', many: 'botões' },
      link: { one: 'Link', many: 'links' },
      icon: { one: 'Ícone', many: 'ícones' },
      image: { one: 'Imagem', many: 'imagens', feminine: true },
      title: { one: 'Título', many: 'títulos' },
      smallLine: { one: 'Texto pequeno', many: 'textos pequenos' },
      text: { one: 'Texto', many: 'textos' },
      card: { one: 'Card', many: 'cards' },
      part: { one: 'Área', many: 'áreas', feminine: true },
    },
    things: { one: 'Item', many: 'itens' },
    drawing: 'Desenho',
    page: 'Página',
    wholePage: 'a página inteira',
    goesAway: 'para remover',
    toTop: 'vai para o topo',
    toBottom: 'vai para o final',
    ofKind: (of) => `${of.feminine ? 'da' : 'do'} ${of.one.toLowerCase()}`,
    theKind: (of) => `${of.feminine ? 'A' : 'O'} ${of.one.toLowerCase()}`,
    ofName: (name) => `de ${name}`,
    above: (it) => `fica acima ${it}`,
    below: (it) => `fica abaixo ${it}`,
    opens: (page) => `abre ${page}`,
    forBoth: (of) => `um comentário para ${of.feminine ? 'as duas' : 'os dois'}`,
    forAll: (of) => `um comentário para ${of.feminine ? 'todas' : 'todos'}`,
  },
}

/** The words of a page often have quotes of their own. */
const unquoted = (text: string) => text.replace(/[“”]/g, '').trim()
/** Empty when there is nothing to quote. */
const quoted = (text: string) => (unquoted(text) ? `“${unquoted(text)}”` : '')
/** Dots and dashes alone tell no thing from another. */
const saysSomething = (text: string) => /[^\p{P}\p{Z}\p{C}]/u.test(text)

/** The first words of a text, whole, to tell two things of one name apart. */
function firstWords(text: string): string {
  const [first = '', ...others] = unquoted(text).split(/\s+/)
  if (countOf(first) > MAX_QUOTE) {
    const kept = startOf(first, MAX_QUOTE)
    return kept && kept + '…'
  }
  let said = first
  for (const word of others) {
    const longer = `${said} ${word}`
    if (countOf(longer) > MAX_QUOTE) return said.replace(/[,;:.…]+$/, '') + '…'
    said = longer
  }
  return said
}

/** What a thing is called, when it has more than its kind. What one presses or fills is
 *  called by what it says before its component: "Start free", and not "Button". */
export function ownName({ kind, name, component, text }: ThingFacts): string | undefined {
  return name || (isPressedKind(kind) ? text : undefined) || component
}

/** What sort of thing it is, for an agent: "small line". */
export const nounOf = ({ kind }: ThingFacts): string => PHRASES.en.kinds[kind].one.toLowerCase()

/** The name of a thing. A button, a link or a field then says what it is. */
function nameOf(thing: ThingFacts, phrases: Phrases): StrokeWords {
  const noun = phrases.kinds[thing.kind].one
  const called = ownName(thing) ?? noun
  const what = noun.toLowerCase()
  return { name: called, ...(isPressedKind(thing.kind) && called.toLowerCase() !== what ? { says: what } : {}) }
}

/** The thing a move goes beside. When it has the name of what moves, its first words. */
function besideOf(thing: ThingFacts, other: ThingFacts, phrases: Phrases): string {
  const isSame = nameOf(thing, phrases).name === nameOf(other, phrases).name
  const words = isSame ? firstWords(other.text ?? '') : ''
  if (saysSomething(words)) return phrases.ofName(quoted(words))
  const own = ownName(other)
  return own ? phrases.ofName(own) : phrases.ofKind(phrases.kinds[other.kind])
}

/** What a person reads, in their language. */
export function personWords(facts: StrokeFacts, locale: Locale): StrokeWords {
  const phrases = PHRASES[locale]
  if (facts.does === 'page') return { name: facts.frame ?? phrases.page, says: phrases.wholePage }
  if (facts.does === 'many') {
    const noun = facts.kind ? phrases.kinds[facts.kind] : phrases.things
    return {
      name: `${facts.count} ${noun.many}`,
      says: facts.count === 2 ? phrases.forBoth(noun) : phrases.forAll(noun),
    }
  }
  if (!facts.thing) return { name: phrases.drawing }
  const words = nameOf(facts.thing, phrases)
  switch (facts.does) {
    case 'circle': {
      const says = quoted(facts.words ?? '')
      return says ? { ...words, says } : words
    }
    case 'strike':
      return { ...words, says: phrases.goesAway }
    case 'open':
      return { ...words, says: phrases.opens(facts.to) }
    case 'move': {
      if ('other' in facts) return { ...words, says: phrases[facts.where](besideOf(facts.thing, facts.other, phrases)) }
      return { ...words, says: facts.where === 'top' ? phrases.toTop : phrases.toBottom }
    }
    default:
      return words
  }
}

/** The one thing of a comment at the start of a sentence: "The title", or its own name in quotes. */
export function thingInSentence(facts: StrokeFacts, locale: Locale): string | undefined {
  if (facts.does === 'page' || facts.does === 'many' || !facts.thing) return undefined
  const phrases = PHRASES[locale]
  const own = ownName(facts.thing)
  return own ? `“${own}”` : phrases.theKind(phrases.kinds[facts.thing.kind])
}

/** What an agent reads: which thing and on which frame, then what was done and what it
 *  means. The words of the person come after, and are not here. */
export function agentWords(facts: StrokeFacts): Required<StrokeWords> {
  const phrases = PHRASES.en
  const called = (thing: ThingFacts) => {
    const { name, says } = nameOf(thing, phrases)
    return says ? `${name} (${says})` : name
  }
  const on = (name: string) => (facts.frame ? `${name}, ${facts.frame}` : name)
  if (facts.does === 'page')
    return { name: facts.frame ?? phrases.page, says: 'the whole page: the comment is about all of it' }
  if (facts.does === 'many') {
    const { name } = personWords(facts, 'en')
    const how = facts.together ? 'shown' : 'circled'
    return { name: on(name), says: `${how} together: one comment for ${facts.count === 2 ? 'both' : 'all of them'}` }
  }
  const name = on(facts.thing ? called(facts.thing) : phrases.drawing)
  switch (facts.does) {
    case 'point':
      return { name, says: 'pointed at: the comment is about it' }
    case 'circle': {
      const words = quoted(facts.words ?? '')
      return {
        name,
        says: words ? `circled ${words}: the comment is about these words` : 'circled: the comment is about it',
      }
    }
    case 'strike':
      return { name, says: 'struck: take it away' }
    case 'open':
      return { name, says: `a line to ${facts.to}: it opens that page` }
    case 'line': {
      const to = `${facts.image ? 'the image ' : ''}${facts.to ?? (facts.image ? '' : 'a frame with no name')}`.trim()
      return { name, says: `a line to ${to}` }
    }
    case 'move': {
      if (!('other' in facts)) {
        const side = facts.where === 'top' ? 'above' : 'below'
        return { name, says: `a line to the ${facts.where}: move it ${side} everything in the same group` }
      }
      const { other } = facts
      const words = short(other.text ?? '', 40)
      const quote = saysSomething(words) && nameOf(other, phrases).name !== other.text ? ` ${quoted(words)}` : ''
      return { name, says: `a line to ${called(other)}${quote}: move it ${facts.where} that one` }
    }
    case 'mark':
      return { name, says: 'drawn on: the ink alone does not say what to do' }
  }
}

/** "Small line, Landing Hero. Struck: take it away" */
export function agentSentence(facts: StrokeFacts): string {
  const { name, says } = agentWords(facts)
  return `${name}. ${says.charAt(0).toUpperCase()}${says.slice(1)}`
}
