/**
 * Every icon and logo file of the repository, made from the numbers of src/lib/diazoMark.ts.
 *
 *   npx tsx scripts/brand-images.ts
 *
 * Run it after a change to those numbers, and commit what it writes. Nobody edits these files by
 * hand: tests/brandImages.test.ts draws them again and compares. The files hold no date and no path.
 *
 * docs/DESIGN.md (Marks) says which image takes which tile. Each size is drawn on its own, so none is a
 * larger one made small. sharp draws them, so it needs neither a browser nor a Mac.
 */
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { LOCKUP_WIDTH, MARK_ELLIPSES, MARK_SIDE, TILE, WORD_PATH, ellipseTurn } from '../src/lib/diazoMark.ts'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

/** The rounded square of the app icons, of a box of 1024: the margin and the corner of the icons before these. */
const APP_SIDE = 1024
const APP_MARGIN = 100
const APP_CORNER = 185

const INK = '#0b0b0c'
const WHITE = '#fff'

type Ring = typeof TILE.large | typeof TILE.small

const RING = MARK_ELLIPSES.map(
  (e) => `<ellipse cx="${e.cx}" cy="${e.cy}" rx="${e.rx}" ry="${e.ry}" transform="${ellipseTurn(e)}"/>`,
).join('')

function svg(width: number, height: number, viewBox: string, content: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${viewBox}">${content}</svg>\n`
}

/** The red square with the white ring, in the box of the mark. */
function tileContent({ offset, scale }: Ring, corner: number): string {
  return (
    `<linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="${TILE.fadeFrom}" stop-color="${TILE.red}"/>` +
    `<stop offset="1" stop-color="${TILE.foot}"/></linearGradient>` +
    `<rect width="${MARK_SIDE}" height="${MARK_SIDE}" rx="${corner}" fill="url(#g)"/>` +
    `<g fill="${WHITE}" transform="translate(${offset} ${offset}) scale(${scale})">${RING}</g>`
  )
}

function tile(size: number, ring: Ring, corner: number): string {
  return svg(size, size, `0 0 ${MARK_SIDE} ${MARK_SIDE}`, tileContent(ring, corner))
}

/** What people see at 48px or less: edge to edge, with its own corners. */
const smallTile = (size: number) => tile(size, TILE.small, TILE.corner)

/** An app icon: the large tile on its rounded square, with a margin. */
function appTile(size: number): string {
  const scale = (APP_SIDE - 2 * APP_MARGIN) / MARK_SIDE
  return svg(
    size,
    size,
    `0 0 ${APP_SIDE} ${APP_SIDE}`,
    `<g transform="translate(${APP_MARGIN} ${APP_MARGIN}) scale(${scale})">${tileContent(TILE.large, APP_CORNER / scale)}</g>`,
  )
}

function lockup(colour: string): string {
  return svg(
    LOCKUP_WIDTH * 4,
    MARK_SIDE * 4,
    `0 0 ${LOCKUP_WIDTH} ${MARK_SIDE}`,
    `<title>Diazo</title><g fill="${colour}">${RING}<path d="${WORD_PATH}"/></g>`,
  )
}

function png(source: string): Promise<Buffer> {
  return sharp(Buffer.from(source)).png({ compressionLevel: 9, adaptiveFiltering: true }).toBuffer()
}

/** A PNG with no alpha channel: iOS refuses an icon that has one. */
function solidPng(source: string): Promise<Buffer> {
  return sharp(Buffer.from(source)).removeAlpha().png({ compressionLevel: 9, adaptiveFiltering: true }).toBuffer()
}

/** An .ico that holds PNG files as they are, in the order given. */
async function ico(sizes: readonly number[], draw: (size: number) => string): Promise<Buffer> {
  const images = await Promise.all(sizes.map((size) => png(draw(size))))
  const head = Buffer.alloc(6 + 16 * sizes.length)
  head.writeUInt16LE(1, 2)
  head.writeUInt16LE(sizes.length, 4)
  let offset = head.length
  for (const [i, image] of images.entries()) {
    const at = 6 + 16 * i
    /* 256 does not fit in a byte: the format writes it 0 */
    head[at] = head[at + 1] = sizes[i]! % 256
    head.writeUInt16LE(1, at + 4)
    head.writeUInt16LE(32, at + 6)
    head.writeUInt32LE(image.length, at + 8)
    head.writeUInt32LE(offset, at + 12)
    offset += image.length
  }
  return Buffer.concat([head, ...images])
}

/** The PNG entries of an .icns: their type and their side in pixels. */
const ICNS_PNG = [
  ['ic11', 32],
  ['ic12', 64],
  ['ic07', 128],
  ['ic13', 256],
  ['ic08', 256],
  ['ic14', 512],
  ['ic09', 512],
  ['ic10', 1024],
] as const
/** 16 and 32px on a plain screen: macOS wants bare colours there, and the alpha in an entry of its own. */
const ICNS_BARE = [
  ['is32', 's8mk', 16],
  ['il32', 'l8mk', 32],
] as const

function icnsEntry(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8)
  head.write(type, 'latin1')
  head.writeUInt32BE(data.length + 8, 4)
  return Buffer.concat([head, data])
}

async function icnsBare(colours: string, mask: string, size: number): Promise<Buffer[]> {
  const pixels = await sharp(Buffer.from(appTile(size)))
    .ensureAlpha()
    .raw()
    .toBuffer()
  const channel = (c: number) => Buffer.from(pixels.filter((_, i) => i % 4 === c))
  /* the format packs runs; a run of up to 128 bytes that differ is its length less one, then the bytes */
  const packed = [0, 1, 2].flatMap((c) => {
    const plain = channel(c)
    return Array.from({ length: plain.length / 128 }, (_, i) =>
      Buffer.concat([Buffer.from([127]), plain.subarray(i * 128, (i + 1) * 128)]),
    )
  })
  return [icnsEntry(colours, Buffer.concat(packed)), icnsEntry(mask, channel(3))]
}

async function icns(): Promise<Buffer> {
  const bare = await Promise.all(ICNS_BARE.map(([colours, mask, size]) => icnsBare(colours, mask, size)))
  const images = await Promise.all(ICNS_PNG.map(async ([type, size]) => icnsEntry(type, await png(appTile(size)))))
  return icnsEntry('icns', Buffer.concat([...bare.flat(), ...images]))
}

const app = (size: number) => () => png(appTile(size))
const small = (size: number) => () => png(smallTile(size))
/** What the system or the app cuts to its own shape: no corner and no transparent pixel. */
const square = (size: number, ring: Ring) => () => solidPng(tile(size, ring, 0))
const text = (source: string) => () => Promise.resolve(Buffer.from(source))

const ICONS = 'desktop/src-tauri/icons'
const WINDOWS_TILES = [30, 44, 71, 89, 107, 142, 150, 284, 310]

/** Every file this script writes, by its path in the repository. */
export const BRAND_FILES: Record<string, () => Promise<Buffer>> = {
  '.github/assets/diazo/mark.svg': text(
    svg(48, 48, `0 0 ${MARK_SIDE} ${MARK_SIDE}`, `<title>Diazo</title><g fill="${INK}">${RING}</g>`),
  ),
  '.github/assets/diazo/lockup-horizontal.svg': text(lockup(INK)),
  '.github/assets/diazo/lockup-horizontal-dark.svg': text(lockup(WHITE)),
  'public/favicon.svg': text(smallTile(32)),
  'public/favicon.ico': () => ico([16, 32, 48], smallTile),
  'public/favicon.png': small(96),
  'public/apple-touch-icon.png': square(180, TILE.large),
  'public/logo.png': small(512),
  'chrome-extension/icon-16.png': small(16),
  'chrome-extension/icon-32.png': small(32),
  'chrome-extension/icon-48.png': small(48),
  'chrome-extension/icon-128.png': app(128),
  'chrome-extension/logo.png': small(512),
  'chatgpt-plugin/assets/logo.png': small(512),
  'cursor-plugin/assets/logo.png': small(512),
  'ios/Doop/Assets.xcassets/AppIcon.appiconset/AppIcon.png': square(1024, TILE.large),
  'ios/Doop/Assets.xcassets/AppMark.imageset/AppMark.png': square(128, TILE.small),
  'desktop/app-icon.png': app(1024),
  [`${ICONS}/32x32.png`]: app(32),
  [`${ICONS}/64x64.png`]: app(64),
  [`${ICONS}/128x128.png`]: app(128),
  [`${ICONS}/128x128@2x.png`]: app(256),
  [`${ICONS}/icon.png`]: app(512),
  [`${ICONS}/StoreLogo.png`]: app(50),
  ...Object.fromEntries(WINDOWS_TILES.map((size) => [`${ICONS}/Square${size}x${size}Logo.png`, app(size)])),
  /* largest first: Tauri takes the first image for the title bar and the taskbar of Windows */
  [`${ICONS}/icon.ico`]: () => ico([256, 128, 64, 48, 40, 32, 24, 20, 16], appTile),
  [`${ICONS}/icon.icns`]: icns,
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await Promise.all(
    Object.entries(BRAND_FILES).map(async ([file, make]) => writeFileSync(path.join(ROOT, file), await make())),
  )
  console.log(`${Object.keys(BRAND_FILES).length} files written`)
}
