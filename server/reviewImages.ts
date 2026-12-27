import sharp from 'sharp'
import {
  INK_HEX,
  arrowHeadPathData,
  clipBox,
  inkPathData,
  padBox,
  type InkBox,
  type InkPoint,
  type MarkColor,
  type MarkInk,
  type MarkRef,
} from '../shared/reviewInk.ts'

/**
 * The pictures `get_review` returns: a frame with the ink and the clicks of its
 * comments drawn on it, each with its number in a badge (the numbers of the JSON
 * brief), and one close-up per comment. The overlay is an SVG composited onto the frame's
 * render with sharp. Digits are drawn as stroked paths, not text, so the
 * badges read the same on a server without fonts.
 */

/** A mark as the overlay draws it, in the frame's px. */
export interface OverlayMark {
  n: number
  color: MarkColor
  ink: MarkInk
}

/** A comment left by a click: the box of its thing when it is still there, and the point. */
export interface OverlayPin {
  n: number
  color: MarkColor
  box?: InkBox
  at?: InkPoint
}

/** Another mark's ref landing on this frame: a dashed box carrying that mark's number. */
export interface OverlayRef {
  n: number
  color: MarkColor
  ref: MarkRef
}

const STROKE = 3
const BADGE_R = 12

/* Digits as single-stroke paths with round caps, centreline in a 10×14
   cell: drawn with a stroke of DIGIT_WEIGHT cell units they read as plain
   bold digits. Absolute commands only (M L H V C S Z), so placing a digit
   is a scale and a shift of its numbers. */
const DIGIT_CELL = { width: 10, height: 14, advance: 10.2 }
const DIGIT_WEIGHT = 2.3
const DIGIT_GLYPHS = [
  'M5 1.5C7.6 1.5 8.6 4 8.6 7S7.6 12.5 5 12.5 1.4 10 1.4 7 2.4 1.5 5 1.5Z',
  'M3.2 4.1L6.2 1.5V12.5',
  'M1.8 4.2C1.9 2.6 3.2 1.5 5 1.5S8.2 2.6 8.2 4.3C8.2 5.7 7.4 6.7 6.2 7.8L1.8 12.5H8.4',
  'M1.9 3.1C2.6 2.1 3.7 1.5 5 1.5 6.8 1.5 8 2.6 8 4.1S6.8 6.8 4.7 6.8C7.1 6.8 8.5 8 8.5 9.7S7 12.5 5 12.5C3.4 12.5 2.2 11.8 1.5 10.7',
  'M6.6 12.5V1.5L1.4 9.3H8.7',
  'M8 1.5H2.6L2.1 6.5C2.9 5.9 3.9 5.6 5 5.6 7.1 5.6 8.5 7 8.5 9S7 12.5 4.9 12.5C3.4 12.5 2.2 11.9 1.5 10.8',
  'M7.7 2.5C7 1.8 6.1 1.5 5.1 1.5 2.8 1.5 1.5 3.8 1.5 7.4 1.5 10.6 2.9 12.5 5.1 12.5 7.2 12.5 8.5 11 8.5 9.1S7.1 5.7 5.1 5.7C3.5 5.7 2.2 6.6 1.6 8',
  'M1.5 1.5H8.5L4.2 12.5',
  'M5 6.8C3.2 6.8 2 5.7 2 4.15S3.3 1.5 5 1.5 8 2.6 8 4.15 6.8 6.8 5 6.8C2.9 6.8 1.5 8 1.5 9.65S3 12.5 5 12.5 8.5 11.3 8.5 9.65 7.1 6.8 5 6.8Z',
  'M2.3 11.5C3 12.2 3.9 12.5 4.9 12.5 7.2 12.5 8.5 10.2 8.5 6.6 8.5 3.4 7.1 1.5 4.9 1.5 2.8 1.5 1.5 3 1.5 4.9S2.9 8.3 4.9 8.3C6.5 8.3 7.8 7.4 8.4 6',
]

/** One glyph's path moved to (x0, y0) and scaled by `unit`: H takes an x,
 *  V a y, every other command x, y pairs. */
function placeGlyph(glyph: string, x0: number, y0: number, unit: number): string {
  return glyph.replace(/([MLHVCSZ])([^MLHVCSZ]*)/g, (_, command: string, args: string) => {
    const numbers = args.match(/-?\d*\.?\d+/g) ?? []
    const placed = numbers.map((value, i) => {
      const isX = command === 'H' || (command !== 'V' && i % 2 === 0)
      return r1(isX ? x0 + Number(value) * unit : y0 + Number(value) * unit)
    })
    return command + placed.join(' ')
  })
}

/** The width a number takes at `height`, for sizing its badge. */
export function numberWidth(n: number, height: number): number {
  const count = String(Math.max(0, Math.floor(n))).length
  return ((count - 1) * DIGIT_CELL.advance + DIGIT_CELL.width) * (height / DIGIT_CELL.height)
}

/** The stroke width that draws the digits of `numberPath` at `height`. */
export function numberWeight(height: number): number {
  return r1(DIGIT_WEIGHT * (height / DIGIT_CELL.height))
}

/** The path of a number in plain stroked digits, centred on (cx, cy), `height` tall. */
export function numberPath(n: number, cx: number, cy: number, height: number): string {
  const digits = String(Math.max(0, Math.floor(n)))
  const unit = height / DIGIT_CELL.height
  const left = cx - numberWidth(n, height) / 2
  return [...digits]
    .map((digit, i) =>
      placeGlyph(DIGIT_GLYPHS[Number(digit)] ?? '', left + i * DIGIT_CELL.advance * unit, cy - height / 2, unit),
    )
    .join('')
}

function r1(n: number): number {
  return Math.round(n * 10) / 10
}

/** Where a mark's badge sits: outside the top-left corner of its ink, so it
 *  does not cover what the ink marks, kept inside the frame. */
export function badgeCenter(box: InkBox, size: { width: number; height: number }): InkPoint {
  const r = BADGE_R + 2
  const off = Math.round(BADGE_R * 0.75)
  return {
    x: Math.min(Math.max(box.x - off, r), Math.max(r, size.width - r)),
    y: Math.min(Math.max(box.y - off, r), Math.max(r, size.height - r)),
  }
}

const DIGIT_HEIGHT = 12

function badge(n: number, color: MarkColor, at: InkPoint): string {
  const height = n > 9 ? DIGIT_HEIGHT - 1 : DIGIT_HEIGHT
  const radius = Math.max(BADGE_R, r1(numberWidth(n, height) / 2 + 6.5))
  return (
    `<circle cx="${r1(at.x)}" cy="${r1(at.y)}" r="${radius}" fill="${INK_HEX[color]}" stroke="#ffffff" stroke-width="2"/>` +
    `<path d="${numberPath(n, at.x, at.y, height)}" stroke="#ffffff" stroke-width="${numberWeight(height)}" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`
  )
}

/** Where the number of a click goes: at the corner of its thing, or beside the point. */
const pinBox = ({ box, at }: OverlayPin): InkBox | undefined => box ?? (at && { ...at, width: 0, height: 0 })

/** A click has no ink: its thing is in a box just outside its edge, and a ring says where
 *  the click was, so that a word in a long paragraph is found too. */
function pinMarks({ color, box, at }: OverlayPin): string[] {
  const hex = INK_HEX[color]
  const drawn: string[] = []
  if (box) {
    const { x, y, width, height } = padBox(box, 4)
    drawn.push(
      `<rect x="${r1(x)}" y="${r1(y)}" width="${r1(width)}" height="${r1(height)}" fill="none" stroke="${hex}" stroke-width="${STROKE}"/>`,
    )
  }
  if (at)
    drawn.push(
      `<circle cx="${r1(at.x)}" cy="${r1(at.y)}" r="7" fill="${hex}" fill-opacity="0.25" stroke="${hex}" stroke-width="2"/>`,
    )
  return drawn
}

/** The overlay of one frame, in its px: every mark drawn over it and every click on it,
 *  then the refs landing on it, then the badges on top. */
export function overlaySvg(
  size: { width: number; height: number },
  marks: readonly OverlayMark[],
  refs: readonly OverlayRef[] = [],
  scale = 1,
  pins: readonly OverlayPin[] = [],
): string {
  const ink: string[] = []
  const badges: string[] = []
  for (const mark of marks) {
    const local = mark.ink.local
    if (!local) continue
    const hex = INK_HEX[mark.color]
    mark.ink.strokes.forEach((stroke, i) => {
      const points = local[i] ?? []
      const shape = { kind: stroke.kind, points }
      ink.push(
        `<path d="${inkPathData(shape)}" stroke="${hex}" stroke-width="${STROKE}" stroke-linecap="round" stroke-linejoin="round" fill="none" opacity="0.92"/>`,
      )
      const head = arrowHeadPathData(shape, 14)
      if (head)
        ink.push(
          `<path d="${head}" stroke="${hex}" stroke-width="${STROKE}" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`,
        )
    })
    if (mark.ink.localBbox) badges.push(badge(mark.n, mark.color, badgeCenter(mark.ink.localBbox, size)))
  }
  for (const pin of pins) {
    const box = pinBox(pin)
    if (!box) continue
    ink.push(...pinMarks(pin))
    badges.push(badge(pin.n, pin.color, badgeCenter(box, size)))
  }
  for (const { n, color, ref } of refs) {
    const r = ref.region
    ink.push(
      `<rect x="${r.x}" y="${r.y}" width="${r.width}" height="${r.height}" fill="none" stroke="${INK_HEX[color]}" stroke-width="2" stroke-dasharray="8 6"/>`,
    )
    badges.push(badge(n, color, badgeCenter(r, size)))
  }
  const w = Math.max(1, Math.round(size.width * scale))
  const h = Math.max(1, Math.round(size.height * scale))
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${size.width} ${size.height}">` +
    ink.join('') +
    badges.join('') +
    '</svg>'
  )
}

/** The frame's render with the overlay on it. `scale` is the render's density
 *  (its px per frame px); a render cut short by the pixel budget keeps its height. */
export async function drawOverlay(
  png: Buffer,
  size: { width: number; height: number },
  scale: number,
  marks: readonly OverlayMark[],
  refs: readonly OverlayRef[] = [],
  pins: readonly OverlayPin[] = [],
): Promise<Buffer> {
  const base = await sharp(png).metadata()
  const svg = Buffer.from(overlaySvg(size, marks, refs, scale, pins))
  const drawn = await sharp(svg).png().toBuffer({ resolveWithObject: true })
  /* the render may stop short of the frame's bottom (pixel budget): cut the overlay to it */
  const layer = await sharp(drawn.data)
    .extract({
      left: 0,
      top: 0,
      width: Math.min(drawn.info.width, base.width ?? 1),
      height: Math.min(drawn.info.height, base.height ?? 1),
    })
    .png()
    .toBuffer()
  return sharp(png)
    .composite([{ input: layer, top: 0, left: 0 }])
    .png()
    .toBuffer()
}

/** A smaller copy for the overview: the long edge at most `maxEdge`. */
export async function fitImage(png: Buffer, maxEdge: number): Promise<Buffer> {
  return sharp(png).resize(maxEdge, maxEdge, { fit: 'inside', withoutEnlargement: true }).png().toBuffer()
}

/** A mark's close-up: its bounds plus a margin, cut from an overlaid render
 *  at `scale` px per frame px. Null when the mark is outside what was rendered. */
export async function cropMark(png: Buffer, box: InkBox, scale: number, maxEdge = 1200): Promise<Buffer | null> {
  const meta = await sharp(png).metadata()
  const bounds = { x: 0, y: 0, width: meta.width ?? 0, height: meta.height ?? 0 }
  const padded = padBox(box, Math.max(32, Math.min(box.width, box.height) * 0.25))
  const region = clipBox(
    { x: padded.x * scale, y: padded.y * scale, width: padded.width * scale, height: padded.height * scale },
    bounds,
  )
  if (!region || region.width < 2 || region.height < 2) return null
  return sharp(png)
    .extract({
      left: Math.floor(region.x),
      top: Math.floor(region.y),
      width: Math.max(1, Math.min(Math.round(region.width), bounds.width - Math.floor(region.x))),
      height: Math.max(1, Math.min(Math.round(region.height), bounds.height - Math.floor(region.y))),
    })
    .resize(maxEdge, maxEdge, { fit: 'inside', withoutEnlargement: true })
    .png()
    .toBuffer()
}

/** The longest side of a picture of the empty canvas. */
const PLACE_EDGE = 1200

/** A comment on the canvas, off every frame, on plain ground with the edges of the frames
 *  around it: there is nothing under it to render. `mark` has its strokes in `local`. */
export async function placePicture(
  area: InkBox,
  frames: readonly InkBox[],
  { mark, pin }: { mark?: OverlayMark; pin?: OverlayPin },
): Promise<{ png: Buffer; scale: number }> {
  const scale = Math.min(2, PLACE_EDGE / Math.max(area.width, area.height, 1))
  const shift = (p: InkPoint) => ({ x: p.x - area.x, y: p.y - area.y })
  const size = { width: area.width, height: area.height }
  const edges = frames.map(
    (f) =>
      `<rect x="${r1(f.x - area.x)}" y="${r1(f.y - area.y)}" width="${r1(f.width)}" height="${r1(f.height)}" fill="#ffffff" stroke="#8a8a90" stroke-width="2"/>`,
  )
  const marks = mark
    ? [
        {
          ...mark,
          ink: {
            ...mark.ink,
            local: mark.ink.strokes.map((s) => s.points.map(shift)),
            localBbox: { ...mark.ink.bbox, ...shift(mark.ink.bbox) },
          },
        },
      ]
    : []
  const pins = pin?.at ? [{ ...pin, at: shift(pin.at) }] : []
  const overlay = overlaySvg(size, marks, [], scale, pins)
  const ground = `<rect width="${size.width}" height="${size.height}" fill="#f5f5f5"/>${edges.join('')}`
  const svg = overlay.replace(/^(<svg[^>]*>)/, (open) => open + ground)
  return { png: await sharp(Buffer.from(svg)).png().toBuffer(), scale }
}
