/** How far a square moves from the corner it marks, so that its middle is on the
 *  middle of the line round the thing (`trace-line` in src/styles.css). */
export function squareShift(corner: { x: number; y: number }): string {
  const along = (at: number) => `calc(${at * 2 - 1} * (0.5px + var(--trace-gap, 0px)) / var(--zoom, 1))`
  return `translate(${along(corner.x)}, ${along(corner.y)})`
}
