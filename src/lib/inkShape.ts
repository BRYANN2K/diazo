import { arrowHead, type InkPoint, type InkStroke } from '../../shared/reviewInk'

/** Ink keeps a readable width at every zoom: 6 world px, never under 6 screen px. */
export const INK_PX = 6
/** The barbs of an arrow, which grow with its line. */
export const HEAD_SIZE = 24

/** The lines one sees of some strokes, the head of an arrow included, in world px. */
export function inkLines(strokes: readonly InkStroke[], zoom: number): readonly (readonly InkPoint[])[] {
  return strokes.flatMap(({ kind, points }) => {
    const [tail, head] = [points[0], points.at(-1)]
    if (kind !== 'arrow' || !tail || !head) return [points]
    const [a, b] = arrowHead(tail, head, HEAD_SIZE * Math.max(1, 1 / zoom))
    return [
      [tail, head],
      [a, head, b],
    ]
  })
}
