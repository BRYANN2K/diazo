/* Where the line beside what is picked stands (docs/design/interface.md). Pure:
   boxes in, one place out, in px from the top left of the stage. */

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

/**
 * Under the thing, else above it, else just above the bar: also when the thing is out
 * of view, or when there is none. `was` is the side it is on, which it keeps while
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
  const { view, heads, middle } = room
  const floor = view.bottom - BESIDE_AIR
  const across = (left: number) =>
    within(left, view.left + BESIDE_AIR, Math.max(view.left + BESIDE_AIR, view.right - BESIDE_AIR - width))
  const onBar: BesidePlace = { side: 'bar', left: across(middle - width / 2), top: floor - height }
  if (!thing) return onBar

  const seen = inView(thing, view)
  if (!seen || (was === 'bar' && seen < BESIDE_SPARE)) return onBar

  const left = across(thing.left)
  const over = heads.filter((head) => head.left < left + width && head.right > left)
  const ceiling = Math.max(view.top, ...over.map((head) => head.bottom)) + BESIDE_AIR
  const under: BesidePlace = { side: 'under', left, top: thing.bottom + BESIDE_AIR }
  const above: BesidePlace = { side: 'above', left, top: thing.top - BESIDE_AIR - height }
  const fits = ({ side, top }: BesidePlace) => {
    const spare = was && was !== side && !(was === 'under' && side === 'above') ? BESIDE_SPARE : 0
    return top >= ceiling + spare && top + height <= floor - spare
  }
  if (fits(under)) return under
  if (fits(above)) return above
  return onBar
}

/** The upright box round all of these points. */
export function boxRound(points: readonly { x: number; y: number }[]): Box | null {
  if (!points.length) return null
  const xs = points.map(({ x }) => x)
  const ys = points.map(({ y }) => y)
  return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) }
}
