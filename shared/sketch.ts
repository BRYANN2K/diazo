/**
 * A sketch: what somebody draws where the page has nothing yet, a box and what it holds. It
 * is a drawing like the others, about no thing of the page. This file says which drawing is
 * one, which strokes join it, and what is just above and just below it. What it looks like is
 * in `sketchWords.ts`.
 *
 * A sketch is known once, when it begins, by the browser: only it has the page. What it
 * found is kept with the ink, and the facts are data, checked again by the server.
 */
import { boxGap, boxOf, isPointedAgain, toLocal, type InkBox, type InkPoint, type InkStroke } from './reviewInk.ts'
import { boxStroke, parseSketch, type SketchFacts } from './sketchWords.ts'
import {
  HAND,
  Things,
  bottom,
  contains,
  goesRound,
  holds,
  isRecord,
  middle,
  parseThing,
  readStrokes,
  sharedWidth,
  area,
  type StrokeScene,
  type StrokeThing,
  type ThingFacts,
} from './strokeWords.ts'
import type { ElementComment } from './types.ts'

/** How far from its box a stroke still belongs to a sketch, in px of the screen. The reader
 *  of its parts takes the same, divided by the zoom (`readSketch`). */
export const SKETCH_GAP_PX = 24

/** What is on one side of a sketch: a thing as it was called when the last stroke was drawn,
 *  or the end of the page. Missing when nobody knows. */
export type SketchSide = ThingFacts | 'edge'

export interface SketchPlace {
  above?: SketchSide
  below?: SketchSide
}

/** What is kept with the ink of a sketch. Its box is in its strokes (`sketchBox`). */
export interface Sketch extends SketchFacts, SketchPlace {}

/** Whether a comment is a sketch. This is the one place that says it. A sketch is about no
 *  thing, so one that was put on a thing since is none any more: it is a comment there. The
 *  server refuses to put one elsewhere, and nobody is offered to. */
export const isSketch = (comment: Inked): boolean => sketchOf(comment) !== undefined

export const sketchOf = (comment: Inked): Sketch | undefined =>
  comment.parentId || isPointedAgain(comment) ? undefined : comment.ink?.sketch

type Inked = Pick<ElementComment, 'ink' | 'parentId' | 'frameId'>

/** The box of a sketch, in the px of its strokes. */
export function sketchBox(strokes: readonly InkStroke[]): InkBox | undefined {
  const stroke = boxStroke(strokes)
  return stroke && boxOf(stroke.points)
}

/** How far a point is from the box, in px of the screen: 0 in it. */
export const fromBox = (box: InkBox, { x, y }: InkPoint, zoom: number): number =>
  boxGap(box, { x, y, width: 0, height: 0 }) * zoom

/* ---- how one begins ---- */

/** Something one sees: a box with no ground, no name and no text is nothing. */
function isSeen(things: Things, i: number): boolean {
  const { name, component, ground } = things.at(i)
  return things.kind(i) !== 'part' || !!name || !!component || !!ground
}

/** What one draws in, and not what one draws round. */
const isGround = (things: Things, i: number) => things.kind(i) === 'card' || things.kind(i) === 'part'

/**
 * Whether these strokes begin a sketch: one of them closes, with nothing in it, and none is
 * about something else. Nothing is no text, picture, button or field with its middle in the
 * stroke; the section or the card that holds all of it does not count. What DIA-140 reads as
 * a loop round something, or round a few words, stays that. The strokes are those of the
 * canvas. Never off the frames, on an image, or on a page that did not say what it holds.
 */
export function beginsSketch(strokes: readonly InkStroke[], scene: StrokeScene): boolean {
  const { frame, things: list, zoom } = scene
  if (!frame || !list || frame.alone || frame.image) return false
  const box = boxStroke(
    strokes.map((stroke) => ({ ...stroke, points: toLocal(stroke.points, frame), drawn: stroke })),
    SKETCH_GAP_PX / 2 / zoom,
  )
  if (!box) return false
  const bounds = boxOf(box.points)
  if (!holds({ x: 0, y: 0, width: frame.width, height: frame.height }, middle(bounds))) return false
  const things = new Things(list, frame)
  const isIn = (i: number) => goesRound(box.points, middle(things.box(i)))
  /* a hand goes over the edge of the card it draws in */
  const room = (2 * HAND) / zoom
  const holdsAll = ({ x, y, width, height }: InkBox) =>
    contains({ x: x - room, y: y - room, width: width + 2 * room, height: height + 2 * room }, bounds)
  if (things.visible().some((i) => isSeen(things, i) && isIn(i) && !(isGround(things, i) && holdsAll(things.box(i)))))
    return false
  return strokes.every((stroke) => {
    const said = readStrokes([stroke], scene)
    if (!said) return false
    const { facts } = said
    const seen = said.things.filter((i) => isSeen(things, i))
    if (stroke !== box.drawn) return facts.does === 'mark' && seen.every((i) => isGround(things, i))
    if (facts.does === 'circle' && facts.words) return false
    return facts.does !== 'line' && facts.does !== 'open' && !(facts.does !== 'mark' && seen.some(isIn))
  })
}

/* ---- where it goes ---- */

/**
 * What is just above the box and just below it, in the px of the frame: the nearest thing
 * that ends above it and shares some of its width, the largest one when several are inside
 * each other. `list` is all the page has at the width of the box; `isWhole` is false when
 * the page has more than it could say, so that nobody knows where it ends. What stays on the
 * screen while the page scrolls has no place between two things.
 */
export function placeOnPage(
  list: readonly StrokeThing[],
  box: InkBox,
  { zoom, page, isWhole = true }: { zoom: number; page: { width: number; height: number }; isWhole?: boolean },
): SketchPlace {
  const things = new Things(list, page)
  const isFixed = (i: number) => [i, ...things.ancestors(i)].some((a) => things.at(a).fixed)
  const slack = (2 * HAND) / zoom
  const near = things.visible().filter((i) => {
    return isSeen(things, i) && sharedWidth(things.box(i), box) > 0 && !isFixed(i)
  })
  /** `gap` is how far a thing is from the box on that side, less than 0 when it is not there. */
  function nearest(gap: (own: InkBox) => number): SketchSide | undefined {
    const there = near.filter((i) => gap(things.box(i)) >= -slack)
    let best: number | undefined
    for (const i of there) {
      const closer = best === undefined ? 1 : gap(things.box(best)) - gap(things.box(i))
      const [own, other] = [things.box(i), things.box(best ?? i)]
      /* two cards in a row end together: the one that is most over it */
      if (closer > 1 || best === undefined) best = i
      else if (closer >= -1 && sharedWidth(own, box) > sharedWidth(other, box)) best = i
    }
    if (best === undefined) return isWhole ? 'edge' : undefined
    const holders = things.ancestors(best).filter((a) => there.includes(a))
    return things.facts(holders.reduce((most, a) => (area(things.box(a)) > area(things.box(most)) ? a : most), best))
  }
  const above = nearest((own) => box.y - bottom(own))
  const below = nearest((own) => own.y - bottom(box))
  return { ...(above ? { above } : {}), ...(below ? { below } : {}) }
}

/* ---- what was sent, read again ---- */

const parseSide = (value: unknown): SketchSide | undefined => (value === 'edge' ? value : parseThing(value))

/** What a browser says of a sketch. Whatever is wrong in it is left out, and never costs a
 *  stroke. Undefined when it says nothing of one, or when no stroke is a box. */
export function parseSketchInk(value: unknown, strokes: readonly InkStroke[]): Sketch | undefined {
  if (!isRecord(value) || !boxStroke(strokes)) return undefined
  const above = parseSide(value.above)
  const below = parseSide(value.below)
  return {
    parts: parseSketch(value)?.parts ?? [],
    ...(above ? { above } : {}),
    ...(below ? { below } : {}),
  }
}
