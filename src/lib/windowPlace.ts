import type { Room, WorldBox } from './viewFit'

/**
 * Where the window for two words stands: beside its thing, else under it, else
 * over it. Always whole in the room the columns and the bar leave, and never on
 * what was drawn or its pin. Everything here is in the px of the stage.
 */

export const WINDOW_W = 304
/** between the thing and the window */
export const WINDOW_GAP = 12
/** between the window and the edge of the room */
export const WINDOW_AIR = 12
/** how much the window may grow while one types, six lines and a longer foot */
export const WINDOW_GROWTH = 110

export type Side = 'right' | 'left' | 'below' | 'above'

export interface Place {
  side: Side | 'over'
  left: number
  top: number
}

const ORDER: readonly Side[] = ['right', 'left', 'below', 'above']

const between = (value: number, least: number, most: number) => Math.max(least, Math.min(value, Math.max(least, most)))

export function placeWindow({
  thing,
  room,
  height,
  before,
  width = WINDOW_W,
  ink = [],
  sides = ORDER,
}: {
  /** what must stay in sight: the ink and its pin, or the pin of a click */
  thing: WorldBox
  room: Room
  height: number
  width?: number
  /** where it stood: it changes side only when it no longer fits there */
  before?: Place['side']
  /** points of the ink, for a drawing that leaves no side free */
  ink?: readonly { x: number; y: number }[]
  /** the sides, the best one first */
  sides?: readonly Side[]
}): Place {
  const least = { left: room.left + WINDOW_AIR, top: room.top + WINDOW_AIR }
  const most = {
    left: room.left + room.width - WINDOW_AIR - width,
    top: room.top + room.height - WINDOW_AIR - height,
  }
  const inside = (left: number, top: number) => ({
    left: between(left, least.left, most.left),
    top: between(top, least.top, most.top),
  })
  const right = thing.x + thing.width + WINDOW_GAP
  const under = thing.y + thing.height + WINDOW_GAP
  const at: Record<Side, { left: number; top: number }> = {
    right: inside(right, thing.y),
    left: inside(thing.x - WINDOW_GAP - width, thing.y),
    below: inside(thing.x, under),
    above: inside(thing.x, thing.y - WINDOW_GAP - height),
  }
  const fits: Record<Side, (growth: number) => boolean> = {
    right: () => right <= most.left,
    left: () => thing.x - WINDOW_GAP - width >= least.left,
    below: (growth) => under + growth <= most.top,
    above: (growth) => thing.y - WINDOW_GAP - height - growth >= least.top,
  }
  if (before && before !== 'over' && fits[before](0)) return { side: before, ...at[before] }
  /* a place that stays good while one types is better than an earlier one that does not */
  const side = sides.find((s) => fits[s](WINDOW_GROWTH)) ?? sides.find((s) => fits[s](0))
  if (side) return { side, ...at[side] }
  return { side: 'over', ...leastCovering() }

  /** The thing takes the whole room: the corner that hides the least of it. */
  function leastCovering() {
    const corners = [
      { left: most.left, top: least.top },
      { left: most.left, top: most.top },
      { left: least.left, top: most.top },
      { left: least.left, top: least.top },
      inside((least.left + most.left) / 2, (least.top + most.top) / 2),
    ].map(({ left, top }) => inside(left, top))
    const hidden = ({ left, top }: { left: number; top: number }) =>
      ink.filter((p) => p.x >= left && p.x <= left + width && p.y >= top && p.y <= top + height).length
    return corners.reduce((best, corner) => (hidden(corner) < hidden(best) ? corner : best))
  }
}
