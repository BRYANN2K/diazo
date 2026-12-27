import { rotateVector } from '../../shared/frameRotation'
import { boxRound, type BesideRoom, type Box } from './besidePlace'

/* Where the small bar of an element stands (FrameView, ElementBar). It lies over the
   top left corner of the thing, as it always did, and moves only as far as the columns,
   the heads and the window ask. Pure, in px from the top left of the stage. */

interface Point {
  x: number
  y: number
}

/** The air the bar takes from an edge that pushed it. */
const AIR = 8

export interface BarBeside {
  /** the corner of the thing that the bar hangs from */
  at: Point
  /** the upright box round the thing */
  thing: Box
  /** how far the thing goes down from `at`, along its own side */
  drop: number
  /** between the bar and the thing */
  gap: number
  /** the turn of the frame, degrees clockwise: the bar turns with it */
  turn: number
  width: number
  height: number
}

/** The width of the upright box round something that is turned. */
export function turnedWidth(width: number, height: number, turn: number): number {
  const box = boxRound(cornersOf(width, 0, height).map((corner) => rotateVector(corner, turn)))
  return box ? box.right - box.left : 0
}

const cornersOf = (width: number, top: number, height: number): Point[] =>
  [0, width].flatMap((x) => [top, top + height].map((y) => ({ x, y })))

const moved = ({ left, top, right, bottom }: Box, x: number, y: number): Box => ({
  ...{ left: left + x, right: right + x, top: top + y, bottom: bottom + y },
})

/** How far a box goes sideways to be in the view: nothing when it is, and up to AIR
 *  more than it needs, little by little, so that it never jumps while one pans. */
function sideways({ left, right }: Box, view: Box): number {
  const [least, most] = [view.left - left, view.right - right]
  if (least > 0) return Math.min(least + Math.min(least, AIR), Math.max(least, most))
  if (most < 0) return Math.max(most - Math.min(-most, AIR), Math.min(most, least))
  return 0
}

/**
 * How far the bar goes from its place over the thing, in px of the screen. Sideways, into
 * the view. Under a head or the top of the window, it goes below the thing, and when the
 * thing fills the view, it stays at the top of it. When the thing is out of the view, the
 * bar goes with it.
 */
export function barShift({ at, thing, drop, gap, turn, width, height }: BarBeside, room: BesideRoom): Point {
  const { view, heads } = room
  const isSeen =
    thing.right > view.left && thing.left < view.right && thing.bottom > view.top && thing.top < view.bottom
  const boxFrom = (top: number) => boxRound(cornersOf(width, top, height).map((corner) => rotateVector(corner, turn)))!
  const home = moved(boxFrom(-gap - height), at.x, at.y)
  if (!isSeen) return { x: 0, y: 0 }

  const shifted = (box: Box) => moved(box, sideways(box, view), 0)
  const ceilingOver = (box: Box) =>
    Math.max(view.top, ...heads.filter((one) => one.left < box.right && one.right > box.left).map((one) => one.bottom))
  const from = (box: Box) => ({ x: box.left - home.left, y: box.top - home.top })

  const above = shifted(home)
  const ceiling = ceilingOver(above)
  if (above.top >= ceiling) return from(above)
  const under = shifted(moved(boxFrom(drop + gap), at.x, at.y))
  if (under.top >= ceilingOver(under) && under.bottom <= view.bottom) return from(under)
  return from(moved(above, 0, ceiling + AIR - above.top))
}
