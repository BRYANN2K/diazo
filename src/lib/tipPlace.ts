import type { Room, WorldBox } from './viewFit'

/**
 * Where the black tip of a pin stands. Under a click, as any tip. For a drawing, under
 * its ink, then beside it, and never over it: one reads the words and sees what they are
 * about. When the ink leaves no side free, the place that hides the least of it.
 * Everything here is in the px of the stage.
 */

interface Point {
  x: number
  y: number
}

/** What was drawn, as it is on the screen: the lines the pen followed, and half their width. */
export interface DrawnInk {
  lines: readonly (readonly Point[])[]
  half: number
}

export type TipSide = 'under' | 'right' | 'left' | 'above'
export interface TipPlace extends Point {
  side: TipSide | 'over'
}

/** between a tip and the edge of the ink, or the pin of a drawing */
export const TIP_GAP = 10
/** between a tip and the pin of a click, as between any tip and its button */
export const CLICK_GAP = 7
/** between a tip and the edge of the room */
export const TIP_AIR = 8
/** further from its pin than this, a tip is the last choice: one no longer sees whose it is */
const NEAR = 160
/* where one looks for a place over a drawing: round its pin, step by step */
const STEP = 24
const STEPS = 14

const ORDER: Record<'drawing' | 'click', readonly TipSide[]> = {
  drawing: ['under', 'right', 'left', 'above'],
  click: ['under', 'above', 'right', 'left'],
}

const between = (value: number, least: number, most: number) => Math.max(least, Math.min(value, Math.max(least, most)))
const grown = ({ x, y, width, height }: WorldBox, by: number): WorldBox => ({
  x: x - by,
  y: y - by,
  width: width + 2 * by,
  height: height + 2 * by,
})

/** How much of the line from `a` to `b` is inside a box. */
function lengthInside(a: Point, b: Point, box: WorldBox): number {
  let [from, to] = [0, 1]
  const sides = [
    [a.x - b.x, a.x - box.x],
    [b.x - a.x, box.x + box.width - a.x],
    [a.y - b.y, a.y - box.y],
    [b.y - a.y, box.y + box.height - a.y],
  ] as const
  for (const [run, room] of sides) {
    if (run === 0 && room <= 0) return 0
    if (run < 0) from = Math.max(from, room / run)
    if (run > 0) to = Math.min(to, room / run)
  }
  return Math.max(0, to - from) * Math.hypot(b.x - a.x, b.y - a.y)
}

/** How much of the ink a box hides, in px along its lines. */
export function hiddenInk({ lines, half }: DrawnInk, box: WorldBox): number {
  const over = grown(box, half)
  return lines.reduce(
    (sum, line) => sum + line.slice(1).reduce((part, to, i) => part + lengthInside(line[i]!, to, over), 0),
    0,
  )
}

const distance = (a: WorldBox, b: WorldBox) =>
  Math.hypot(
    Math.max(0, a.x - b.x - b.width, b.x - a.x - a.width),
    Math.max(0, a.y - b.y - b.height, b.y - a.y - a.height),
  )

export function placeTip({
  pin,
  ink,
  tip,
  room,
  before,
}: {
  pin: WorldBox
  /** none for a click */
  ink?: DrawnInk | undefined
  tip: { width: number; height: number }
  room: Room
  /** where it stood: it changes side only when it no longer fits there */
  before?: TipPlace['side'] | undefined
}): TipPlace {
  const drawn = ink?.lines.flat() ?? []
  const half = ink?.half ?? 0
  const gap = ink ? TIP_GAP : CLICK_GAP
  const edge = {
    left: Math.min(pin.x, ...drawn.map((p) => p.x - half)),
    right: Math.max(pin.x + pin.width, ...drawn.map((p) => p.x + half)),
    top: Math.min(pin.y, ...drawn.map((p) => p.y - half)),
    bottom: Math.max(pin.y + pin.height, ...drawn.map((p) => p.y + half)),
  }
  const least = { x: room.left + TIP_AIR, y: room.top + TIP_AIR }
  const most = {
    x: room.left + room.width - TIP_AIR - tip.width,
    y: room.top + room.height - TIP_AIR - tip.height,
  }
  /* the tip of a drawing ends at the middle of its pin, so it is on the side of the ink */
  const x = between(pin.x + pin.width / 2 - (ink ? tip.width : tip.width / 2), least.x, most.x)
  const y = between(pin.y, least.y, most.y)
  const at: Record<TipSide, Point> = {
    under: { x, y: edge.bottom + gap },
    right: { x: edge.right + gap, y },
    left: { x: edge.left - gap - tip.width, y },
    above: { x, y: edge.top - gap - tip.height },
  }
  const isInRoom = (p: Point) => p.x >= least.x && p.x <= most.x && p.y >= least.y && p.y <= most.y
  const boxAt = (p: Point): WorldBox => ({ ...p, ...tip })
  if (before && before !== 'over' && isInRoom(at[before])) return { side: before, ...at[before] }
  const sides = ORDER[ink ? 'drawing' : 'click'].filter((side) => isInRoom(at[side]))
  const side = sides.find((side) => distance(boxAt(at[side]), pin) <= NEAR) ?? sides[0]
  if (side) return { side, ...at[side] }

  /* the ink takes the whole room: what hides the least of it, then what is nearest its pin */
  const places = ink ? roundThePin().filter((p) => distance(boxAt(p), pin) >= CLICK_GAP) : []
  const scored = places.map((p) => ({
    ...p,
    hidden: hiddenInk(ink!, boxAt(p)),
    far: distance(boxAt(p), pin),
  }))
  const best = scored.reduce<(typeof scored)[number] | undefined>(
    (best, one) =>
      !best || one.hidden < best.hidden || (one.hidden === best.hidden && one.far < best.far) ? one : best,
    undefined,
  )
  return best ? { side: 'over', x: best.x, y: best.y } : { side: 'over', x, y: between(at.under.y, least.y, most.y) }

  function roundThePin(): Point[] {
    const steps = Array.from({ length: 2 * STEPS + 1 }, (_, i) => (i - STEPS) * STEP)
    const near = steps.flatMap((dx) =>
      steps.map((dy) => ({ x: pin.x + dx - (dx < 0 ? tip.width : 0), y: pin.y + dy - (dy < 0 ? tip.height : 0) })),
    )
    const corners = [least.x, most.x].flatMap((x) => [least.y, most.y].map((y) => ({ x, y })))
    return [...near, ...corners].filter(isInRoom)
  }
}
