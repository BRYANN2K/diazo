/* Where the line beside what is picked stands (docs/design/interface.md). Pure:
   boxes in, one place out, in px from the top left of the stage. */

import { HEAD_H, type EditorShell } from './editorShell'

export interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

/** Under the thing, above it, or just above the bar. */
export type BesideSide = 'under' | 'above' | 'bar'

export interface BesidePlace {
  side: BesideSide
  left: number
  top: number
}

/** The air round the line: from the thing, a column, a head and the bar. */
export const BESIDE_AIR = 12
export const BESIDE_W = 440
/** How much more than it needs a better side must have before the line leaves the
 *  side it is on. Without it, a thing held at the limit would make it jump there and
 *  back with each pixel. */
export const BESIDE_SPARE = 24

export interface BesideRoom {
  /** the canvas between the columns, from the top of the window to the bar */
  view: Box
  /** the two heads, which stay with their column closed */
  heads: readonly Box[]
  /** the middle of the bar */
  middle: number
  /** what stands above the bar, where it is with no line under it: the cards of the
   *  agents, the chip of a review, the line of a tool */
  stack?: readonly Box[]
}

/** What the columns, the bar and the heads leave of a stage of this size. */
export function besideRoom(
  { shows, column, head, bar }: EditorShell,
  { width, height }: { width: number; height: number },
): BesideRoom {
  const view = { left: shows.left, top: shows.top, right: width - shows.right, bottom: height - shows.bottom }
  return {
    view,
    middle: bar.middle,
    heads: [
      { left: column.left, top: column.top, right: column.left + column.width, bottom: column.top + HEAD_H },
      { left: width - head.right - head.width, top: head.top, right: width - head.right, bottom: head.top + HEAD_H },
    ],
  }
}

/** 440px, or what the room between the columns leaves. */
export function besideWidth(view: Pick<Box, 'left' | 'right'>): number {
  return Math.max(0, Math.min(BESIDE_W, view.right - view.left - 2 * BESIDE_AIR))
}

const within = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max))

/** How much of the thing is in the view, on its smaller side; 0 when it is out. A line
 *  or a point has no thickness, and is in as soon as it is not outside. */
function inView(thing: Box, view: Box): number {
  const wide = Math.min(thing.right, view.right) - Math.max(thing.left, view.left)
  const high = Math.min(thing.bottom, view.bottom) - Math.max(thing.top, view.top)
  if (wide < 0 || high < 0) return 0
  const whole = Math.min(thing.right - thing.left, thing.bottom - thing.top)
  return Math.min(wide, high) >= Math.min(whole, BESIDE_SPARE) ? BESIDE_SPARE : Math.min(wide, high) + 0.5
}

/** Under the heads, or under the top of the view where none is over these columns. */
function ceilingOver(left: number, width: number, { view, heads }: BesideRoom): number {
  const over = heads.filter((head) => head.left < left + width && head.right > left)
  return Math.max(view.top, ...over.map((head) => head.bottom)) + BESIDE_AIR
}

/**
 * Under the thing, else above it, else just above the bar: also when the thing is out
 * of view, or when there is none. What stands above the bar is a floor for the first
 * two; just above the bar the line has its place, and all of that goes up over it. `was` is the side it is on, which it keeps while
 * it fits there; it goes back to a better one once that one has `BESIDE_SPARE` more
 * than it needs.
 */
export function besidePlace(
  thing: Box | null,
  height: number,
  room: BesideRoom,
  was: BesideSide | null = null,
): BesidePlace {
  const width = besideWidth(room.view)
  const { view, middle, stack = [] } = room
  const floor = view.bottom - BESIDE_AIR
  const across = (left: number) =>
    within(left, view.left + BESIDE_AIR, Math.max(view.left + BESIDE_AIR, view.right - BESIDE_AIR - width))
  const onBar: BesidePlace = { side: 'bar', left: across(middle - width / 2), top: floor - height }
  if (!thing) return onBar

  const seen = inView(thing, view)
  if (!seen || (was === 'bar' && seen < BESIDE_SPARE)) return onBar

  const left = across(thing.left)
  const ceiling = ceilingOver(left, width, room)
  const below = stack.filter((box) => box.left < left + width + BESIDE_AIR && box.right > left - BESIDE_AIR)
  const ground = Math.min(floor, ...below.map((box) => box.top - BESIDE_AIR))
  const under: BesidePlace = { side: 'under', left, top: thing.bottom + BESIDE_AIR }
  const above: BesidePlace = { side: 'above', left, top: thing.top - BESIDE_AIR - height }
  const fits = ({ side, top }: BesidePlace) => {
    const spare = was && was !== side && !(was === 'under' && side === 'above') ? BESIDE_SPARE : 0
    return top >= ceiling + spare && top + height <= ground - spare
  }
  if (fits(under)) return under
  if (fits(above)) return above
  return onBar
}

/* ---- its list ---- */

/** between the line and its list */
export const LIST_GAP = 6

export type ListSide = 'above' | 'below'

export interface ListPlace {
  side: ListSide
  /** how tall it may be: past this it scrolls */
  height: number
}

/**
 * Where the list of the line stands: on the side away from the thing, else on the other,
 * else where there is more room, and never past the heads and the bar. It keeps the side
 * it is on (`was`) while it fits there, or it would jump as its rows go. `wanted` is how
 * tall it would like to be.
 */
export function listPlace(
  { side, left, top }: BesidePlace,
  height: number,
  wanted: number,
  room: BesideRoom,
  was: ListSide | null = null,
): ListPlace {
  const spare: Record<ListSide, number> = {
    above: top - LIST_GAP - ceilingOver(left, besideWidth(room.view), room),
    below: room.view.bottom - BESIDE_AIR - (top + height + LIST_GAP),
  }
  const away: ListSide = side === 'under' ? 'below' : 'above'
  const other: ListSide = away === 'below' ? 'above' : 'below'
  const fitting = [was, away, other].find((one) => one && spare[one] >= wanted)
  const chosen = fitting ?? (spare[other] > spare[away] ? other : away)
  return { side: chosen, height: Math.max(0, Math.min(wanted, spare[chosen])) }
}

/** The upright box round all of these points. */
export function boxRound(points: readonly { x: number; y: number }[]): Box | null {
  if (!points.length) return null
  const xs = points.map(({ x }) => x)
  const ys = points.map(({ y }) => y)
  return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) }
}

/* ---- its menus ---- */

/**
 * The side of what needs `wanted` px: `first`, else the other, else where there is more
 * room. It leaves the side it is on (`was`) while it fits there only for `first`, and only
 * with `BESIDE_SPARE` to gain, as the line does. Asked again with its own answer and the
 * same room, it answers the same.
 */
function steadySide<Side extends string>(
  spare: Record<Side, number>,
  wanted: number,
  [first, second]: readonly [Side, Side],
  was: Side | null,
): Side {
  const now = was ?? first
  const other = now === first ? second : first
  const gain = was ? BESIDE_SPARE : 1
  if (now !== first && spare[first] >= wanted + gain) return first
  if (spare[now] >= wanted) return now
  const isRoomy = now === first && spare[other] >= wanted
  return isRoomy || spare[other] - spare[now] >= gain ? other : now
}

export type MenuSide = 'top' | 'bottom'

/** Which side of the line a menu opens on, `wanted` px tall: `away` from the thing, else
 *  the other, else where there is more room, and there it scrolls. */
export function menuSide(
  spare: Record<MenuSide, number>,
  wanted: number,
  away: MenuSide,
  was: MenuSide | null = null,
): MenuSide {
  return steadySide(spare, wanted, away === 'top' ? ['top', 'bottom'] : ['bottom', 'top'], was)
}

export type ListBesideSide = 'left' | 'right'

/** Which side of its menu a second panel stands on, `wanted` px wide: at the right first. */
export function listBesideSide(
  spare: Record<ListBesideSide, number>,
  wanted: number,
  was: ListBesideSide | null = null,
): ListBesideSide {
  return steadySide(spare, wanted, ['right', 'left'], was)
}
