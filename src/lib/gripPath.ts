import { textFor, type NumberSlider } from '../../shared/sliders'
import type { GripPlace } from './frameBridge'

/**
 * The value of a slider for a place of the thing it moves. The frame says where
 * the thing is for thirty values at most, and between two of them it goes
 * straight. No DOM here.
 */

export interface Point {
  x: number
  y: number
}
/** A place of the path, with its value as a number. */
export interface PathPoint extends Point {
  value: number
}

/** The frame tries the value of now by itself, so this many are left. */
const MOST_VALUES = 29

/** The values to try, those that count most first: the one the agent left, the two ends, the middle, the
 *  quarters. A slow frame that stops on the way still has the whole line, with longer straight parts. */
export function valuesToTry(slider: NumberSlider): string[] {
  const { min, max, left } = slider
  const steps = Math.min(MOST_VALUES - (left === null ? 1 : 2), Math.ceil((max - min) / slider.step))
  const order = halves(steps).map((at) => textFor(slider, min + ((max - min) * at) / steps)!)
  return [...new Set(left === null ? order : [left, ...order])].slice(0, MOST_VALUES)
}

/** 0 to `last`, the ends first, then the middle of each stretch that is left. */
function halves(last: number): number[] {
  const order = [0, last]
  const stretches: [number, number][] = [[0, last]]
  for (let stretch = stretches.shift(); stretch; stretch = stretches.shift()) {
    const [from, to] = stretch
    const middle = Math.floor((from + to) / 2)
    if (middle === from) continue
    order.push(middle)
    stretches.push([from, middle], [middle, to])
  }
  return order
}

/** The places in the order of their values, one for each. */
export function pathOf(places: readonly GripPlace[]): PathPoint[] {
  const byValue = new Map(places.map(({ value, x, y }) => [Number(value), { value: Number(value), x, y }]))
  return [...byValue.values()].sort((a, b) => a.value - b.value)
}

const apart = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)

/** Whether every place is less than `px` from every other one. */
export function staysWithin(path: readonly PathPoint[], px: number): boolean {
  return path.every((a, at) => path.slice(at + 1).every((b) => apart(a, b) < px))
}

const between = (a: PathPoint, b: PathPoint, part: number): PathPoint => ({
  value: a.value + (b.value - a.value) * part,
  x: a.x + (b.x - a.x) * part,
  y: a.y + (b.y - a.y) * part,
})

/** Where the thing is for a value. */
export function placeFor(path: readonly PathPoint[], value: number): Point | null {
  const after = path.findIndex((point) => point.value >= value)
  const [last] = path.slice(-1)
  if (after === -1) return last ?? null
  const [a, b] = [path[after - 1], path[after]!]
  return a ? between(a, b, (value - a.value) / (b.value - a.value)) : b
}

/** Two places this near are the same one: less than what the browser draws. */
const SAME_PLACE = 0.05

const within = (value: number, a: number, b: number) => Math.min(Math.max(value, Math.min(a, b)), Math.max(a, b))

interface Stretch {
  /** its nearest place */
  at: Point
  distance: number
  /** the values that put the thing there: one, or more where it does not move */
  from: number
  to: number
}

/**
 * The value that brings the thing nearest to `target`. Where the path crosses itself or comes back, two
 * places that are far apart on the line may be as near as each other, to `slack`: then it is the one nearest
 * to `now`, so the thing never leaves the part of the path that the hand follows.
 */
export function valueNear(path: readonly PathPoint[], target: Point, now: number, slack: number): number {
  const [first] = path
  if (!first) return now
  if (path.length === 1) return first.value
  const nearest = path.slice(1).map((b, index): Stretch => {
    const a = path[index]!
    const [dx, dy] = [b.x - a.x, b.y - a.y]
    const length = dx * dx + dy * dy
    /* it does not move between the two: each value is as good as the others */
    if (length < SAME_PLACE * SAME_PLACE) return { at: a, distance: apart(a, target), from: a.value, to: b.value }
    const part = within(((target.x - a.x) * dx + (target.y - a.y) * dy) / length, 0, 1)
    const at = between(a, b, part)
    return { at, distance: apart(at, target), from: at.value, to: at.value }
  })
  const reach = Math.min(...nearest.map(({ distance }) => distance)) + slack
  /* the parts of the path that come this near, each with its own nearest place */
  const parts: Stretch[] = []
  let open: Stretch | null = null
  nearest.forEach((one, at) => {
    /* the path goes away from the target between this one and the one before */
    if (apart(path[at]!, target) > reach) open = null
    if (one.distance > reach) return
    if (!open) parts.push((open = { ...one }))
    else if (apart(one.at, open.at) < SAME_PLACE) open.to = one.to
    else if (one.distance < open.distance) Object.assign(open, one)
  })
  const values = parts.map(({ from, to }) => within(now, from, to))
  return values.reduce((best, value) => (Math.abs(value - now) < Math.abs(best - now) ? value : best))
}
