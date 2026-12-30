/**
 * Ink: what a person draws over the canvas. The strokes drawn together are
 * one open comment, saved at once: the root of a thread with its ink, the
 * elements under it, and words if somebody writes some. Everybody sees it.
 *
 * Until December 2026 a drawing belonged to a review, with a colour and an
 * intent. Those marks are kept as they are, and the agents that were sent one
 * still read it with `get_review`; nothing makes a new one.
 *
 * Everything here is pure: the browser (drawing, grouping, hit-test) and the
 * server (brief, images, summaries) share it, and the tests run it as is.
 */
import { frameDesignPoint, type TurnedRect } from './frameRotation.ts'
import { isAskId } from './asks.ts'
import type { MovePlace } from './commentFacts.ts'
import type { Sketch } from './sketch.ts'
import type { StrokeFacts } from './strokeWords.ts'
import type { ElementComment } from './types.ts'

/* ---- colours and intents ---- */

export type MarkColor = 'red' | 'green' | 'blue'
export type MarkIntent = 'fix' | 'keep' | 'idea'

export const MARK_COLORS: readonly MarkColor[] = ['red', 'green', 'blue']
const MARK_INTENTS: readonly MarkIntent[] = ['fix', 'keep', 'idea']

/** A colour is an intent shortcut: red fix, green keep, blue idea or question. */
export const INTENT_OF_COLOR: Readonly<Record<MarkColor, MarkIntent>> = { red: 'fix', green: 'keep', blue: 'idea' }
export const COLOR_OF_INTENT: Readonly<Record<MarkIntent, MarkColor>> = { fix: 'red', keep: 'green', idea: 'blue' }

/** The ink of a review's marks in `get_review`'s images. */
export const INK_HEX: Readonly<Record<MarkColor, string>> = { red: '#e5322d', green: '#15924a', blue: '#2563eb' }

export function isMarkColor(value: unknown): value is MarkColor {
  return typeof value === 'string' && (MARK_COLORS as readonly string[]).includes(value)
}

export function isMarkIntent(value: unknown): value is MarkIntent {
  return typeof value === 'string' && (MARK_INTENTS as readonly string[]).includes(value)
}

/* ---- geometry ---- */

export interface InkPoint {
  x: number
  y: number
}

export interface InkBox {
  x: number
  y: number
  width: number
  height: number
}

/** A pen stroke is freehand; an arrow is a straight line from its first point (the tail) to its last (the head). */
export type InkStrokeKind = 'pen' | 'arrow'

/** What a stroke lies on: something light or dark in a frame, or the page of the
 *  canvas, which is light or dark for each person who looks. */
export type InkGround = 'light' | 'dark' | 'page'

/** The ground of a stroke that lies on several: dark or unknown wins, so that no
 *  part of it is lost, then the page. */
export function groundOfAll(grounds: readonly (InkGround | undefined)[]): InkGround | undefined {
  if (grounds.includes('dark')) return 'dark'
  if (!grounds.length || grounds.includes(undefined)) return undefined
  return grounds.includes('page') ? 'page' : 'light'
}

export function isInkGround(value: unknown): value is InkGround {
  return value === 'light' || value === 'dark' || value === 'page'
}

export interface InkStroke {
  kind: InkStrokeKind
  /** world coordinates, simplified */
  points: InkPoint[]
  /** read when it was drawn; absent when nobody could tell */
  ground?: InkGround
}

/** The ink of one mark. World coordinates always; when the mark was drawn
 *  over a frame, the same strokes in that frame's design px too, with the
 *  frame revision they were drawn on. */
export interface MarkInk {
  /** only on the mark of a review */
  color?: MarkColor
  strokes: InkStroke[]
  /** every stroke's world bounds */
  bbox: InkBox
  /** the frame under the mark's first stroke */
  frameId?: string
  /** the `updatedAt` of the frame as it was drawn on; the id given to the
   *  element under the ink is not a change, and moves it along */
  frameVersion?: number
  /** the strokes in that frame's px, from its top-left and in its own axes when it
   *  is turned (an arrow may run past its edge). The ink follows its frame through
   *  them (shared/commentPlace.ts) */
  local?: InkPoint[][]
  /** `local`'s bounds */
  localBbox?: InkBox
  /** how far the frame was turned when `local` was worked out, 0 included. Absent on
   *  a drawing from before December 2026, whose `local` left the turn out */
  turn?: number
  /** it is a sketch of something that is not on the page yet (shared/sketch.ts) */
  sketch?: Sketch
}

export type TargetRelation = 'encloses' | 'crosses' | 'points'

/** What a mark is about: an element of an HTML frame, or a region of a
 *  pasted image. Boxes are frame px. The first element under the ink is given a
 *  `data-doop-id` when it has none, so the comment keeps it; the others keep
 *  the id they carry, or their positional path. */
export interface MarkTarget {
  frameId: string
  kind: 'element' | 'image-region'
  relation: TargetRelation
  /** the element's `data-doop-id`, when it carries one */
  elementId?: string
  /** the positional CSS path, when it carries no id */
  selector?: string
  tag?: string
  /** the element's text, collapsed, at most 80 characters */
  text?: string
  /** whether the element had its id for itself: the last one that has a shared id may be
   *  another. The server notes it when the frame changes, and the tab of a drawing that comes
   *  late when it saw several. Nothing for a frame that changed before this was noted */
  idWas?: 'own' | 'shared'
  /** on its way to the server only: how many elements with its id looked like it in the tab.
   *  More than the HTML has, and a script of the page made some */
  alike?: number
  bbox: InkBox
  /** on the first target: what the ink or the click says (shared/commentFacts.ts) */
  facts?: StrokeFacts
  /** beside the facts of a move: where it goes */
  goes?: MovePlace
  /** in a comment on several things: what was said of this one (shared/commentThings.ts) */
  alone?: StrokeFacts
  /** where this one was clicked, in the px of its frame */
  click?: ThingClick
  /** a short hash of its HTML when somebody commented on it (server/changedThings.ts) */
  was?: string
  /** set while its HTML is not what it was then */
  changed?: ThingChange
}

/** The last change of a thing. */
export interface ThingChange {
  /** the hash of its HTML since */
  now: string
  at: number
  /** who made it; missing when nobody knows, and then nothing is said */
  by?: string
  /** their account, for a person */
  userId?: string
}

/** A click on a thing: its point, where the thing was then, and the start of its HTML. */
export interface ThingClick {
  x: number
  y: number
  origin?: InkPoint
  snippet?: string
}

/** Another frame a stroke ended on: a reference to match, or where something goes. */
export interface MarkRef {
  frameId: string
  /** the area around the stroke's end, frame px */
  region: InkBox
  /** the referenced frame is a pasted image */
  image?: boolean
}

export type ReviewStatus = 'draft' | 'sent' | 'done'

export function isReviewStatus(value: unknown): value is ReviewStatus {
  return value === 'draft' || value === 'sent' || value === 'done'
}

/** An ask (shared/asks.ts), or a batch of marks one person drew on one page, from before a drawing was a
 *  comment. A `draft` was never sent: its marks are open comments like any
 *  other. The marks of a `sent` one are with the agents until they are done. */
export interface Review {
  id: string
  canvasId: string
  pageId: string
  status: ReviewStatus
  authorName: string
  authorUserId?: string
  createdAt: number
  sentAt?: number
  doneAt?: number
}

/** A drawn comment: a root comment carrying ink, of a review or not. */
export type MarkComment = ElementComment & { ink: MarkInk }

export function isMark(comment: ElementComment): comment is MarkComment {
  return comment.ink !== undefined && !comment.parentId
}

/** Whether a drawing was put on another thing since ("Point at it again"): it stands there as
 *  a click does, by its `frameId`, which no other drawing has. Its ink is kept, and shows no more. */
export const isPointedAgain = (comment: Pick<ElementComment, 'ink' | 'frameId'>): boolean =>
  comment.ink !== undefined && comment.frameId !== undefined

/** A drawn comment that is still where its ink is. */
export const isOnItsInk = (comment: ElementComment): comment is MarkComment =>
  isMark(comment) && !isPointedAgain(comment)

/** A mark of a review, from before a drawing was a comment. */
export type ReviewMark = MarkComment & { intent: MarkIntent; reviewId: string }

export function isReviewMark(comment: ElementComment): comment is ReviewMark {
  return isMark(comment) && comment.reviewId !== undefined && !isAskId(comment.reviewId) && comment.intent !== undefined
}

/** The frame a thread is about: the one it was clicked on, or drawn over. */
export function commentFrameId(comment: Pick<ElementComment, 'frameId' | 'ink'>): string | undefined {
  return comment.frameId ?? comment.ink?.frameId
}

export function boxOf(points: readonly InkPoint[]): InkBox {
  if (!points.length) return { x: 0, y: 0, width: 0, height: 0 }
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const p of points) {
    minX = Math.min(minX, p.x)
    minY = Math.min(minY, p.y)
    maxX = Math.max(maxX, p.x)
    maxY = Math.max(maxY, p.y)
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
}

export function unionBox(boxes: readonly InkBox[]): InkBox {
  return boxOf(
    boxes.flatMap((b) => [
      { x: b.x, y: b.y },
      { x: b.x + b.width, y: b.y + b.height },
    ]),
  )
}

/** The gap between two boxes, 0 when they touch or overlap. */
export function boxGap(a: InkBox, b: InkBox): number {
  const dx = Math.max(0, a.x - (b.x + b.width), b.x - (a.x + a.width))
  const dy = Math.max(0, a.y - (b.y + b.height), b.y - (a.y + a.height))
  return Math.hypot(dx, dy)
}

export function padBox(box: InkBox, pad: number): InkBox {
  return { x: box.x - pad, y: box.y - pad, width: box.width + pad * 2, height: box.height + pad * 2 }
}

export function clipBox(box: InkBox, bounds: InkBox): InkBox | null {
  const x = Math.max(box.x, bounds.x)
  const y = Math.max(box.y, bounds.y)
  const right = Math.min(box.x + box.width, bounds.x + bounds.width)
  const bottom = Math.min(box.y + box.height, bounds.y + bounds.height)
  return right > x && bottom > y ? { x, y, width: right - x, height: bottom - y } : null
}

export function roundBox(box: InkBox): InkBox {
  return { x: Math.round(box.x), y: Math.round(box.y), width: Math.round(box.width), height: Math.round(box.height) }
}

function inBox(p: InkPoint, box: InkBox): boolean {
  return p.x >= box.x && p.x <= box.x + box.width && p.y >= box.y && p.y <= box.y + box.height
}

function distanceToSegment(p: InkPoint, a: InkPoint, b: InkPoint): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const length = dx * dx + dy * dy
  const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length))
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy))
}

/** Ramer–Douglas–Peucker: drop the points that sit within `tolerance` of the line through their neighbours. */
export function simplifyStroke(points: readonly InkPoint[], tolerance: number): InkPoint[] {
  if (points.length <= 2) return points.map((p) => ({ x: p.x, y: p.y }))
  const keep = new Array<boolean>(points.length).fill(false)
  keep[0] = true
  keep[points.length - 1] = true
  const stack: Array<[number, number]> = [[0, points.length - 1]]
  for (let span = stack.pop(); span; span = stack.pop()) {
    const [first, last] = span
    let farthest = -1
    let distance = tolerance
    for (let i = first + 1; i < last; i++) {
      const d = distanceToSegment(points[i]!, points[first]!, points[last]!)
      if (d > distance) {
        distance = d
        farthest = i
      }
    }
    if (farthest < 0) continue
    keep[farthest] = true
    stack.push([first, farthest], [farthest, last])
  }
  return points.filter((_, i) => keep[i]).map((p) => ({ x: round2(p.x), y: round2(p.y) }))
}

function round2(n: number): number {
  return Math.round(n * 100) / 100
}

/** The SVG path of a stroke: a pen is smoothed through the midpoints of its
 *  segments (quadratic curves), an arrow is its straight line. */
export function inkPathData(stroke: { kind: InkStrokeKind; points: readonly InkPoint[] }): string {
  const pts = stroke.points
  const first = pts[0]
  if (!first) return ''
  const last = pts[pts.length - 1]!
  if (stroke.kind === 'arrow' || pts.length < 3) {
    return pts.length === 1
      ? `M${fmt(first.x)} ${fmt(first.y)}l0.01 0`
      : `M${fmt(first.x)} ${fmt(first.y)}L${fmt(last.x)} ${fmt(last.y)}`
  }
  let d = `M${fmt(first.x)} ${fmt(first.y)}`
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i]!
    const next = pts[i + 1]!
    d += `Q${fmt(p.x)} ${fmt(p.y)} ${fmt((p.x + next.x) / 2)} ${fmt((p.y + next.y) / 2)}`
  }
  return d + `L${fmt(last.x)} ${fmt(last.y)}`
}

function fmt(n: number): string {
  return String(Math.round(n * 10) / 10)
}

/** The two barbs of an arrow head at `head`, pointing away from `tail`. */
export function arrowHead(tail: InkPoint, head: InkPoint, size: number): [InkPoint, InkPoint] {
  const angle = Math.atan2(head.y - tail.y, head.x - tail.x)
  const spread = Math.PI / 7
  return [
    { x: head.x - size * Math.cos(angle - spread), y: head.y - size * Math.sin(angle - spread) },
    { x: head.x - size * Math.cos(angle + spread), y: head.y - size * Math.sin(angle + spread) },
  ]
}

/** The SVG path of an arrow's head. */
export function arrowHeadPathData(stroke: InkStroke, size: number): string {
  const tail = stroke.points[0]
  const head = stroke.points[stroke.points.length - 1]
  if (stroke.kind !== 'arrow' || !tail || !head || (tail.x === head.x && tail.y === head.y)) return ''
  const [a, b] = arrowHead(tail, head, size)
  return `M${fmt(a.x)} ${fmt(a.y)}L${fmt(head.x)} ${fmt(head.y)}L${fmt(b.x)} ${fmt(b.y)}`
}

/* ---- grouping: strokes drawn close in time and space are one comment ---- */

/** The most strokes one comment holds; the next one starts another comment. */
export const MAX_STROKES = 40
/** The most points one stroke is sent with. */
export const MAX_POINTS = 2_000

/** A stroke joins the mark being drawn when it starts within this long of the last one ending… */
export const GROUP_WINDOW_MS = 1400
/** …and within this many screen px of the mark's ink. */
export const GROUP_GAP_PX = 90

export interface OpenMark {
  /** how many strokes it holds */
  strokes: number
  /** world bounds of its strokes so far */
  bbox: InkBox
  /** when its last stroke ended (ms) */
  endedAt: number
}

/** Whether a new stroke belongs to the mark still open, or starts the next one. */
export function joinsMark(open: OpenMark | null, next: { bbox: InkBox; startedAt: number }, zoom: number): boolean {
  if (!open || open.strokes >= MAX_STROKES) return false
  if (next.startedAt - open.endedAt > GROUP_WINDOW_MS) return false
  return boxGap(open.bbox, next.bbox) * zoom <= GROUP_GAP_PX
}

/* ---- numbering ---- */

/** Each review mark's number in its review: 1, 2, 3… in the order they were drawn. */
export function markNumbers(comments: readonly ElementComment[]): Map<string, number> {
  const byReview = new Map<string, ElementComment[]>()
  for (const c of comments) {
    if (!isReviewMark(c)) continue
    const list = byReview.get(c.reviewId) ?? []
    list.push(c)
    byReview.set(c.reviewId, list)
  }
  const numbers = new Map<string, number>()
  for (const list of byReview.values()) {
    list.sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1))
    list.forEach((c, i) => numbers.set(c.id, i + 1))
  }
  return numbers
}

/* ---- hit-test ---- */

/** One element of a frame's live document, as the frame runtime measured it (frame px). */
export interface InkElement {
  /** index of the nearest listed ancestor, -1 at the top */
  parent: number
  elementId?: string
  /** other elements of the document have the same id */
  sharesId?: boolean
  /** then, how many of them look like it, itself too */
  alike?: number
  selector: string
  tag: string
  text: string
  box: InkBox
}

/** Tags that are the page itself, never what a mark is about. */
const PAGE_TAGS = new Set(['html', 'body'])

/** A pen stroke whose ends meet (relative to its size) encloses what is inside it. */
export function isLoop(points: readonly InkPoint[]): boolean {
  if (points.length < 4) return false
  const box = boxOf(points)
  const size = Math.max(box.width, box.height)
  if (size < 12) return false
  const first = points[0]!
  const last = points[points.length - 1]!
  return Math.hypot(last.x - first.x, last.y - first.y) <= Math.max(18, size * 0.3)
}

function insidePolygon(p: InkPoint, polygon: readonly InkPoint[]): boolean {
  let inside = false
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i]!
    const b = polygon[j]!
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}

function area(box: InkBox): number {
  return box.width * box.height
}

/** Sample points of a box: corners, edge midpoints, centre (inset a little so a hairline loop still counts). */
function boxSamples(box: InkBox): InkPoint[] {
  const inset = Math.min(box.width, box.height) * 0.08
  const xs = [box.x + inset, box.x + box.width / 2, box.x + box.width - inset]
  const ys = [box.y + inset, box.y + box.height / 2, box.y + box.height - inset]
  return xs.flatMap((x) => ys.map((y) => ({ x, y })))
}

/** Keep the outermost of the chosen elements: drop any whose ancestor is chosen too. */
function outermost(chosen: ReadonlySet<number>, elements: readonly InkElement[]): number[] {
  return [...chosen].filter((i) => {
    for (let p = elements[i]!.parent; p >= 0; p = elements[p]!.parent) if (chosen.has(p)) return false
    return true
  })
}

/** Points along a stroke, every `step` px, so a long straight segment counts for its length. */
export function densify(points: readonly InkPoint[], step: number): InkPoint[] {
  const out: InkPoint[] = []
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!
    out.push(a)
    const b = points[i + 1]
    if (!b) break
    const n = Math.floor(Math.hypot(b.x - a.x, b.y - a.y) / step)
    for (let k = 1; k < n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n })
  }
  return out
}

/** The smallest element (not the page) holding `p`, padded by `slack`. */
function deepestAt(p: InkPoint, elements: readonly InkElement[], slack = 0): number {
  let best = -1
  for (let i = 0; i < elements.length; i++) {
    const el = elements[i]!
    if (PAGE_TAGS.has(el.tag) || !inBox(p, padBox(el.box, slack))) continue
    if (best < 0 || area(el.box) < area(elements[best]!.box)) best = i
  }
  return best
}

/** How much of a stroke lies in a box, 0 to 1. */
export function inkInside(points: readonly InkPoint[], box: InkBox): number {
  const ink = densify(points, 4)
  return ink.length ? ink.filter((p) => inBox(p, box)).length / ink.length : 0
}

export interface StrokeHit {
  relation: TargetRelation
  /** indexes into the elements passed in */
  elements: number[]
}

/**
 * What one stroke is about, in a frame whose elements were measured:
 * - a loop encloses the outermost elements mostly inside it;
 * - an arrow points at the element under its head;
 * - any other stroke (a strike, a cross, an underline) crosses the smallest
 *   element that holds most of its ink, so a strike through a line of text
 *   lands on that text and a big X over a card lands on the card.
 * Empty when the ink is over nothing but the page.
 */
export function hitTestStroke(
  stroke: { kind: InkStrokeKind; points: readonly InkPoint[] },
  elements: readonly InkElement[],
): StrokeHit {
  const points = stroke.points
  if (!points.length) return { relation: 'crosses', elements: [] }
  if (stroke.kind === 'arrow') {
    const head = points[points.length - 1]!
    const at = deepestAt(head, elements, 4)
    return { relation: 'points', elements: at < 0 ? [] : [at] }
  }
  if (isLoop(points)) {
    const chosen = new Set<number>()
    elements.forEach((el, i) => {
      if (PAGE_TAGS.has(el.tag) || el.box.width < 1 || el.box.height < 1) return
      const samples = boxSamples(el.box)
      const inside = samples.filter((s) => insidePolygon(s, points)).length
      if (inside >= samples.length - 1) chosen.add(i)
    })
    const picked = outermost(chosen, elements)
      .sort((a, b) => area(elements[b]!.box) - area(elements[a]!.box))
      .slice(0, 4)
    if (picked.length) return { relation: 'encloses', elements: picked }
    /* a loop drawn inside one element (round a word of a paragraph) is about that element */
    const centre = boxOf(points)
    const at = deepestAt({ x: centre.x + centre.width / 2, y: centre.y + centre.height / 2 }, elements)
    return { relation: 'encloses', elements: at < 0 ? [] : [at] }
  }
  const ink = densify(points, 4)
  const inkBox = boxOf(points)
  let best = -1
  elements.forEach((el, i) => {
    if (PAGE_TAGS.has(el.tag)) return
    /* a strike overshoots the text it strikes: allow a margin around the element */
    const slack = Math.max(6, Math.min(el.box.height * 0.5, 24))
    const held = ink.filter((p) => inBox(p, padBox(el.box, slack))).length / ink.length
    if (held < 0.75) return
    /* an element far narrower than the ink is a word inside the struck line, not the line */
    if (el.box.width + slack * 2 < inkBox.width * 0.6) return
    if (best < 0 || area(el.box) < area(elements[best]!.box)) best = i
  })
  return { relation: 'crosses', elements: best < 0 ? [] : [best] }
}

function elementTarget(frameId: string, el: InkElement, relation: TargetRelation): MarkTarget {
  return {
    frameId,
    kind: 'element',
    relation,
    ...(el.elementId ? { elementId: el.elementId } : { selector: el.selector }),
    tag: el.tag,
    ...(el.text ? { text: el.text } : {}),
    bbox: roundBox(el.box),
  }
}

/** The targets of a mark's strokes over one HTML frame, deduplicated, in stroke order. */
export function elementTargets(
  frameId: string,
  strokes: ReadonlyArray<{ kind: InkStrokeKind; points: readonly InkPoint[] }>,
  elements: readonly InkElement[],
): MarkTarget[] {
  const seen = new Set<number>()
  const targets: MarkTarget[] = []
  for (const stroke of strokes) {
    const hit = hitTestStroke(stroke, elements)
    for (const i of hit.elements) {
      if (seen.has(i)) continue
      seen.add(i)
      targets.push(elementTarget(frameId, elements[i]!, hit.relation))
    }
  }
  return targets
}

/** The relation a stroke would have over a picture, where there are no elements. */
export function strokeRelation(stroke: { kind: InkStrokeKind; points: readonly InkPoint[] }): TargetRelation {
  if (stroke.kind === 'arrow') return 'points'
  return isLoop(stroke.points) ? 'encloses' : 'crosses'
}

/** A pasted image has no DOM: the target is the region the ink covers, clipped to the image. */
export function imageRegionTarget(
  frameId: string,
  strokes: ReadonlyArray<{ kind: InkStrokeKind; points: readonly InkPoint[] }>,
  size: { width: number; height: number },
): MarkTarget | null {
  const first = strokes[0]
  if (!first) return null
  const points = strokes.flatMap((s) => (s.kind === 'arrow' ? s.points.slice(-1) : s.points))
  const region = clipBox(padBox(boxOf(points), 12), { x: 0, y: 0, width: size.width, height: size.height })
  if (!region) return null
  return { frameId, kind: 'image-region', relation: strokeRelation(first), bbox: roundBox(region) }
}

/** The area of a referenced frame around where a stroke ended (frame px). */
export function refRegion(end: InkPoint, size: { width: number; height: number }): InkBox {
  const side = Math.max(120, Math.min(400, Math.min(size.width, size.height) * 0.5))
  const box = { x: end.x - side / 2, y: end.y - side / 2, width: side, height: side }
  return roundBox(clipBox(box, { x: 0, y: 0, width: size.width, height: size.height }) ?? box)
}

/* ---- frames under the ink ---- */

export interface InkFrame extends TurnedRect {
  id: string
  hidden?: boolean
  /** a pasted image (a standalone image element) rather than an HTML design */
  image?: boolean
}

/** Whether a world point is on a frame, as it is drawn: a turned one is hit in its own axes. */
function isOnFrame(p: InkPoint, frame: TurnedRect): boolean {
  return inBox(frameDesignPoint(p, frame), { x: 0, y: 0, width: frame.width, height: frame.height })
}

/** The top-most visible frame under a world point; `frames` are back to front. */
export function frameAt<F extends InkFrame>(p: InkPoint, frames: readonly F[]): F | undefined {
  for (let i = frames.length - 1; i >= 0; i--) {
    const f = frames[i]!
    if (!f.hidden && isOnFrame(p, f)) return f
  }
  return undefined
}

/** World points in a frame's own px, its turn taken out. */
export function toLocal(points: readonly InkPoint[], frame: TurnedRect): InkPoint[] {
  return points.map((p) => {
    const { x, y } = frameDesignPoint(p, frame)
    return { x: round2(x), y: round2(y) }
  })
}

/** The refs of a mark: each stroke that starts on one frame and ends on another names the second. */
export function strokeRefs(strokes: readonly InkStroke[], frames: readonly InkFrame[]): MarkRef[] {
  const refs: MarkRef[] = []
  for (const stroke of strokes) {
    const start = stroke.points[0]
    const end = stroke.points[stroke.points.length - 1]
    if (!start || !end || stroke.points.length < 2) continue
    const from = frameAt(start, frames)
    const to = frameAt(end, frames)
    if (!from || !to || from.id === to.id || refs.some((r) => r.frameId === to.id)) continue
    refs.push({
      frameId: to.id,
      region: refRegion(frameDesignPoint(end, to), to),
      ...(to.image ? { image: true } : {}),
    })
  }
  return refs
}

/** The frame a mark is about: the one under its first stroke's start, else
 *  under that stroke's end (an arrow drawn from empty canvas onto a frame). */
export function markFrame<F extends InkFrame>(strokes: readonly InkStroke[], frames: readonly F[]): F | undefined {
  for (const stroke of strokes) {
    const start = stroke.points[0]
    const end = stroke.points[stroke.points.length - 1]
    const found = (start && frameAt(start, frames)) || (end && frameAt(end, frames))
    if (found) return found
  }
  return undefined
}

/** What each stroke says about the mark's own frame, as hit-test input:
 *  - a stroke that leaves the frame for another one (a ref) points at where it starts;
 *  - a stroke that arrives on the frame from outside points at where it ends;
 *  - a stroke that never touches the frame says nothing about it. */
export function strokesOnFrame(
  strokes: readonly InkStroke[],
  frame: InkFrame,
  frames: readonly InkFrame[],
): InkStroke[] {
  const out: InkStroke[] = []
  for (const stroke of strokes) {
    const start = stroke.points[0]
    const end = stroke.points[stroke.points.length - 1]
    if (!start || !end) continue
    const from = frameAt(start, frames)?.id
    const to = frameAt(end, frames)?.id
    if (from === frame.id && to === frame.id) out.push(stroke)
    else if (from === frame.id) out.push({ kind: 'arrow', points: [end, start] })
    else if (to === frame.id) out.push({ kind: 'arrow', points: [start, end] })
  }
  return out
}

/** A pasted screenshot: a standalone element whose one child is its image
 *  (shared/canvasImage.ts writes it). Read from the HTML, cheaply. */
export function isImageElementHtml(html: string): boolean {
  return /<body\b[^>]*\bdata-doop-canvas-element\b[^>]*>\s*<img\b[^>]*\bdata-doop-drawing="image"[^>]*>\s*<\/body>/i.test(
    html,
  )
}

/* ---- what agents read ---- */

export type MarkStatus = 'open' | 'claimed' | 'failed' | 'resolved'

export function markStatus(c: ElementComment): MarkStatus {
  if (c.resolvedAt) return 'resolved'
  if (c.failedAt) return 'failed'
  if (c.claimedBy) return 'claimed'
  return 'open'
}

/** What a comment is about, for an agent: what was drawn on it, or a click. */
export type BriefTarget = (MarkTarget | (Omit<MarkTarget, 'relation' | 'bbox'> & { relation: 'clicked' })) & {
  /** in a comment on several things: what is said of this one */
  shows?: string
}

/** One line of the thread under a comment. */
export interface BriefAnswer {
  commentId: string
  author: string
  text: string
  at: string
  /** what could be pressed under it, when it asked something */
  choices?: string[]
  /** the code of the two ideas that it gave, A then B, while one can still be taken */
  ideas?: string[]
}

export interface BriefEntry {
  n: number
  /** only an old mark has the two */
  intent?: MarkIntent
  color?: MarkColor
  /** the frame the comment is about; null off every frame */
  frame: string | null
  frameName?: string
  frameVersion?: number
  /** the frame changed since the mark was drawn */
  frameChanged?: boolean
  targets: BriefTarget[]
  refs: MarkRef[]
  note: string
  author: string
  status: MarkStatus
  /** the agent that has it, or had it when it stopped */
  claimedBy?: string
  commentId: string
  /** the ink's bounds, or the point of a click, where they are now: in the px of the
   *  frame, its turn undone (world px off every frame); null when it has no place */
  bbox: InkBox | null
  strokes: Array<{ kind: InkStrokeKind; points: number }>
  replies: number
  answers: BriefAnswer[]
}

export interface ReviewHead {
  id: string
  canvasId: string
  pageId: string
  status: ReviewStatus
  author: string
  sentAt?: string
  /** the agent that was asked, on an ask */
  agent?: string
}

export function reviewHead(review: Review, agent?: string): ReviewHead {
  return {
    id: review.id,
    canvasId: review.canvasId,
    pageId: review.pageId,
    status: review.status,
    author: review.authorName,
    ...(review.sentAt ? { sentAt: new Date(review.sentAt).toISOString() } : {}),
    ...(agent ? { agent } : {}),
  }
}

/** What the brief needs of a frame: its name and its revision. */
export interface BriefFrame {
  name: string
  updatedAt: number
}

/** A comment as an agent reads it, drawn or left by a click. `n` is its number in the
 *  answer, in the words and on the pictures; `box` is where it is now (`commentBox`,
 *  shared/commentPlace.ts); `answers` is its thread, oldest first. */
export function briefEntry(
  comment: ElementComment,
  n: number,
  {
    box,
    frame,
    targets = comment.targets ?? [],
    answers = [],
  }: { box: InkBox | null; frame?: BriefFrame; targets?: BriefTarget[]; answers?: readonly ElementComment[] },
): BriefEntry {
  const mark = isOnItsInk(comment) ? comment : undefined
  const version = mark?.ink.frameVersion
  const color = comment.ink?.color ?? (comment.intent && COLOR_OF_INTENT[comment.intent])
  return {
    n,
    ...(comment.intent ? { intent: comment.intent } : {}),
    ...(color ? { color } : {}),
    frame: commentFrameId(comment) ?? null,
    ...(frame ? { frameName: frame.name } : {}),
    ...(version !== undefined ? { frameVersion: version } : {}),
    ...(frame && version !== undefined && frame.updatedAt !== version ? { frameChanged: true } : {}),
    targets,
    refs: comment.refs ?? [],
    note: comment.text,
    author: comment.from,
    status: markStatus(comment),
    ...(comment.claimedBy ? { claimedBy: comment.claimedBy } : {}),
    commentId: comment.id,
    bbox: box,
    strokes: mark?.ink.strokes.map((s) => ({ kind: s.kind, points: s.points.length })) ?? [],
    replies: answers.length,
    answers: answers.map((a) => ({
      commentId: a.id,
      author: a.from,
      text: a.text,
      at: new Date(a.at).toISOString(),
      ...(a.question?.choices.length ? { choices: a.question.choices } : {}),
      ...(a.question?.kind === 'ideas' && !a.question.ended ? { ideas: a.question.ideas.map(({ html }) => html) } : {}),
    })),
  }
}

/** A short line naming what a target is, for lists and summaries. `region` is
 *  what the reader's language calls a part of an image. */
export function targetLabel(target: MarkTarget, region = 'image region'): string {
  if (target.kind === 'image-region') return region
  const text = target.text ? ` “${target.text.length > 40 ? target.text.slice(0, 39) + '…' : target.text}”` : ''
  return `${target.tag ?? 'element'}${text}`
}

/** The `ink` field `get_comments` adds to a drawn comment: enough to know what
 *  it is without the stroke points. The mark of a review has its number, its
 *  colour and its intent too (`get_review` has the rest). `bbox` is where it is now, and
 *  `frame` its frame now, which may have another design. */
export function inkSummary(mark: MarkComment, n: number | undefined, bbox: InkBox | null, frame?: BriefFrame) {
  const { frameVersion } = mark.ink
  const changed = frame !== undefined && frameVersion !== undefined && frame.updatedAt !== frameVersion
  return {
    ...(n !== undefined ? { n } : {}),
    ...(mark.ink.color ? { color: mark.ink.color } : {}),
    ...(mark.intent ? { intent: mark.intent } : {}),
    frame: mark.ink.frameId ?? null,
    ...(frameVersion !== undefined ? { frameVersion } : {}),
    ...(changed ? { frameChanged: true } : {}),
    strokes: mark.ink.strokes.map((s) => s.kind),
    bbox,
    targets: (mark.targets ?? []).map((t) => ({
      kind: t.kind,
      relation: t.relation,
      /* an image alone on the canvas, under ink that is on no frame */
      ...(t.frameId !== mark.ink.frameId ? { frameId: t.frameId } : {}),
      ...(t.elementId ? { elementId: t.elementId } : {}),
      ...(t.selector ? { selector: t.selector } : {}),
      ...(t.tag ? { tag: t.tag } : {}),
      ...(t.text ? { text: t.text } : {}),
    })),
    refs: (mark.refs ?? []).map((r) => r.frameId),
  }
}
