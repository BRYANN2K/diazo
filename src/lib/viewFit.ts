/* Fitting world boxes into the part of the stage nothing covers. The stage
   spans the whole window, but the top bar and the floating panels sit over
   its edges; a fit measured against the full stage centres the selection
   under them. The insets say how far in from each edge the open canvas
   begins. */

export interface StageInsets {
  top: number
  right: number
  bottom: number
  left: number
}

export const NO_INSETS: StageInsets = { top: 0, right: 0, bottom: 0, left: 0 }

export interface WorldBox {
  x: number
  y: number
  width: number
  height: number
}

export interface Camera {
  x: number
  y: number
  zoom: number
}

/** the room the fitted box keeps from the visible area's edges, in screen px;
 *  on a phone it is the page that needs it */
export const FIT_PAD = 80
export const PHONE_FIT_PAD = 24

/** the room left between two insets along one axis: where it starts and how
 *  long it is. A window too narrow for the panels falls back to the whole
 *  axis rather than fitting into nothing. */
function span(size: number, start: number, end: number, pad: number): { from: number; length: number } {
  const length = size - start - end
  return length > pad * 2 ? { from: start, length } : { from: 0, length: size }
}

/** the camera that fits `box` into the stage's uncovered area, centred there,
 *  with its zoom clamped to `limits` */
export function fitBox(
  box: WorldBox,
  stage: { width: number; height: number },
  insets: StageInsets,
  limits: { min: number; max: number },
  pad = FIT_PAD,
): Camera {
  const across = span(stage.width, insets.left, insets.right, pad)
  const down = span(stage.height, insets.top, insets.bottom, pad)
  const fits = Math.min(
    (across.length - pad * 2) / Math.max(1, box.width),
    (down.length - pad * 2) / Math.max(1, box.height),
  )
  const zoom = Math.min(limits.max, Math.max(limits.min, fits))
  return {
    x: across.from + (across.length - box.width * zoom) / 2 - box.x * zoom,
    y: down.from + (down.length - box.height * zoom) / 2 - box.y * zoom,
    zoom,
  }
}

/** The box that holds them all, or nothing for none. */
export function boxAround(boxes: readonly WorldBox[]): WorldBox | undefined {
  if (!boxes.length) return undefined
  const x = Math.min(...boxes.map((box) => box.x))
  const y = Math.min(...boxes.map((box) => box.y))
  const right = Math.max(...boxes.map((box) => box.x + box.width))
  const bottom = Math.max(...boxes.map((box) => box.y + box.height))
  return { x, y, width: right - x, height: bottom - y }
}

/** How much of the box this camera shows: all of it, a part, or nothing. */
export function shownPart(
  box: WorldBox,
  { x, y, zoom }: Camera,
  stage: { width: number; height: number },
): 'whole' | 'part' | 'none' {
  const left = x + box.x * zoom
  const top = y + box.y * zoom
  const right = left + box.width * zoom
  const bottom = top + box.height * zoom
  if (right <= 0 || bottom <= 0 || left >= stage.width || top >= stage.height) return 'none'
  return left >= 0 && top >= 0 && right <= stage.width && bottom <= stage.height ? 'whole' : 'part'
}

/** Something that lies over the middle of the stage and stands on the bar (the
 *  Ask sheet), in stage px. */
export interface Cover {
  left: number
  top: number
  right: number
}

/** the room a box keeps around it beside that, in screen px */
export const CLEAR_PAD = 32
/** a strip narrower than this shows nothing worth the trip */
const CLEAR_MIN = 160

/** The parts of the stage it leaves open, as insets: above it, on its right,
 *  on its left. */
function openParts(
  stage: { width: number; height: number },
  insets: StageInsets,
  { left, top, right }: Cover,
): StageInsets[] {
  return [
    { ...insets, bottom: Math.max(insets.bottom, stage.height - top) },
    { ...insets, left: Math.max(insets.left, right) },
    { ...insets, right: Math.max(insets.right, stage.width - left) },
  ].filter((part) => Math.min(stage.width - part.left - part.right, stage.height - part.top - part.bottom) >= CLEAR_MIN)
}

/** `fitBox` in the open part where the box reads largest, or nothing when
 *  none has the room to show it. */
export function fitBeside(
  box: WorldBox,
  stage: { width: number; height: number },
  insets: StageInsets,
  limits: { min: number; max: number },
  cover: Cover,
): Camera | undefined {
  return openParts(stage, insets, cover)
    .map((part) => fitBox(box, stage, part, limits, CLEAR_PAD))
    .reduce<Camera | undefined>((best, camera) => (best && best.zoom >= camera.zoom ? best : camera), undefined)
}

/** a page drawn smaller than this is a smudge */
const READS_FROM = 0.15

/** Of several boxes, the ones to show together with that camera: all of them
 *  while they still read, else the first alone. */
export function readable<Box extends WorldBox>(
  boxes: readonly Box[],
  fit: (box: WorldBox) => Camera | undefined,
): readonly Box[] {
  const [first, ...others] = boxes
  const all = boxAround(boxes)
  if (!first || !all || !others.length) return boxes
  const camera = fit(all)
  return camera && camera.zoom < READS_FROM ? [first] : boxes
}

/** Whether that lies over a part of the box, where this camera shows it. */
export function isUnder(box: WorldBox, { x, y, zoom }: Camera, { left, top, right }: Cover): boolean {
  return y + (box.y + box.height) * zoom > top && x + (box.x + box.width) * zoom > left && x + box.x * zoom < right
}
