import type { GripShape } from './frameBridge'
import type { Point } from './gripPath'
import type { Room } from './viewFit'

/* Where the label of a square stands, and the outline of a thing. No DOM here. */

/** from the middle of the square to its label: the square, its ring and 6px of air */
const LABEL_AWAY = 14
/** what the label keeps from what covers the stage */
export const LABEL_AIR = 4

/** Where the label of a square starts, whole in the room: over the square, else under it. */
export function labelAt(square: Point, size: { width: number; height: number }, room: Room): Point {
  const inside = (value: number, from: number, length: number, taken: number) =>
    Math.max(from + LABEL_AIR, Math.min(from + length - LABEL_AIR - taken, value))
  const over = square.y - LABEL_AWAY - size.height
  const y = over >= room.top + LABEL_AIR ? over : square.y + LABEL_AWAY
  return {
    x: inside(square.x - size.width / 2, room.left, room.width, size.width),
    y: inside(y, room.top, room.height, size.height),
  }
}

/** The outline of a thing about its own middle, with its round corners, for an SVG. */
export function outlinePath({ width, height, corners }: GripShape): string {
  const [w, h] = [width / 2, height / 2]
  const [[ax, ay], [bx, by], [cx, cy], [dx, dy]] = corners as [
    [number, number],
    [number, number],
    [number, number],
    [number, number],
  ]
  return [
    `M ${ax - w} ${-h} H ${w - bx} A ${bx} ${by} 0 0 1 ${w} ${by - h}`,
    `V ${h - cy} A ${cx} ${cy} 0 0 1 ${w - cx} ${h}`,
    `H ${dx - w} A ${dx} ${dy} 0 0 1 ${-w} ${h - dy}`,
    `V ${ay - h} A ${ax} ${ay} 0 0 1 ${ax - w} ${-h} Z`,
  ].join(' ')
}
