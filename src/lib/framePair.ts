/**
 * How big the two sides of a comparison are drawn. Both at one scale, so that
 * what differs between them is what changed, the size of the frame included.
 */

export interface Size {
  width: number
  height: number
}

/** A frame as it was at one moment. */
export interface FrameSide extends Size {
  html: string
}

/** As much of a frame as a picture has to show: the whole of a screen, the top
 *  of a page that goes on far below it. */
const screenOf = ({ width, height }: Size) => Math.min(height, Math.max(width * 0.625, Math.min(width * 2.2, 1100)))

const scaled = ({ width, height }: Size, scale: number): Size => ({ width: width * scale, height: height * scale })

export interface FittedPair {
  scale: number
  /** each side's box, in the order given */
  boxes: Size[]
}

/** Small pictures, none larger than `box`: the top of each side. */
export function fitPair(sides: readonly Size[], box: Size): FittedPair {
  const scale = Math.min(
    1,
    ...sides.map((side) => Math.min(box.width / Math.max(1, side.width), box.height / Math.max(1, screenOf(side)))),
  )
  return { scale, boxes: sides.map((side) => scaled({ width: side.width, height: screenOf(side) }, scale)) }
}

export interface LargePair extends FittedPair {
  /** one above the other: the sides are wide and the room is not */
  stacked: boolean
}

/**
 * The same two, as large as `room` lets them be: next to each other or one
 * above the other, whichever draws them bigger. A box is never taller than its
 * share of the room; the rest of a long page scrolls in it.
 */
export function fitLarge(sides: readonly Size[], room: Size, gap: { beside: number; above: number }): LargePair {
  const sum = (sizes: readonly number[]) => sizes.reduce((all, one) => all + one, 0)
  const width = room.width - gap.beside * (sides.length - 1)
  const height = room.height - gap.above * (sides.length - 1)
  const widths = sides.map((side) => Math.max(1, side.width))
  const screens = sides.map((side) => Math.max(1, screenOf(side)))
  const beside = Math.min(1, width / sum(widths), room.height / Math.max(...screens))
  const above = Math.min(1, room.width / Math.max(...widths), height / sum(screens))
  const stacked = above > beside
  const scale = stacked ? above : beside
  const share = (i: number) => (stacked ? (height * screens[i]!) / sum(screens) : room.height)
  return {
    scale,
    stacked,
    boxes: sides.map((side, i) => ({
      width: side.width * scale,
      height: Math.min(side.height * scale, share(i)),
    })),
  }
}
