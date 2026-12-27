import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { BRAND_FILES } from '../scripts/brand-images.ts'
import { MARK_ELLIPSES, WORD_PATH } from '../src/lib/diazoMark.ts'

/* The icons and the logos of the repository against the numbers of the mark
   (src/lib/diazoMark.ts). They are made by scripts/brand-images.ts: when this fails after a change
   to the mark, run that script. */

const files = Object.keys(BRAND_FILES)
const ofKind = (end: string) => files.filter((file) => file.endsWith(end))

interface Picture {
  width: number
  height: number
  at: (x: number, y: number) => number[]
  data: Buffer
}
async function pictureOf(source: Buffer): Promise<Picture> {
  const { data, info } = await sharp(source).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const at = (x: number, y: number) => [...data.subarray((y * info.width + x) * 4, (y * info.width + x) * 4 + 4)]
  return { width: info.width, height: info.height, at, data }
}

/** The PNG files that an .ico holds, in its order, each with the size its entry says. */
function icoEntries(file: Buffer): { size: number; png: Buffer }[] {
  return Array.from({ length: file.readUInt16LE(4) }, (_, i) => {
    const at = 6 + 16 * i
    const offset = file.readUInt32LE(at + 12)
    return { size: file[at] || 256, png: file.subarray(offset, offset + file.readUInt32LE(at + 8)) }
  })
}
/** The entries of an .icns: their type and what they hold. */
function icnsEntries(file: Buffer): { type: string; data: Buffer }[] {
  const all: { type: string; data: Buffer }[] = []
  for (let at = 8; at < file.length; at += file.readUInt32BE(at + 4))
    all.push({ type: file.toString('latin1', at, at + 4), data: file.subarray(at + 8, at + file.readUInt32BE(at + 4)) })
  return all
}
const isPng = (data: Buffer) => data.toString('latin1', 1, 4) === 'PNG'

/** The largest difference of one channel between two pictures of one size. */
const furthest = (a: Picture, b: Picture) =>
  a.data.reduce((most, value, i) => Math.max(most, Math.abs(value - b.data[i]!)), 0)

describe('the SVG files', () => {
  const NUMBERS = MARK_ELLIPSES.map((e) => [e.cx, e.cy, e.rx, e.ry, e.turn, e.cx, e.cy].map(String))

  it.each(ofKind('.svg'))('%s has the numbers of the mark', (file) => {
    const svg = readFileSync(file, 'utf8')
    const ellipses = [
      ...svg.matchAll(
        /<ellipse cx="(.+?)" cy="(.+?)" rx="(.+?)" ry="(.+?)" transform="rotate\((\S+) (\S+) (\S+)\)"\/>/g,
      ),
    ]
    expect(ellipses.map((found) => found.slice(1))).toEqual(NUMBERS)
    expect([...svg.matchAll(/<path d="(.+?)"/g)].map(([, path]) => path)).toEqual(
      file.includes('lockup') ? [WORD_PATH] : [],
    )
  })

  it('are ink for a light page and white for a dark one', () => {
    const fills = (name: string) =>
      [...readFileSync(`.github/assets/diazo/${name}.svg`, 'utf8').matchAll(/fill="(.+?)"/g)].map(([, fill]) => fill)
    expect(fills('mark')).toEqual(['#0b0b0c'])
    expect(fills('lockup-horizontal')).toEqual(['#0b0b0c'])
    expect(fills('lockup-horizontal-dark')).toEqual(['#fff'])
  })
})

describe('the images', () => {
  it.each(files)('%s is what the script draws today', async (file) => {
    const [kept, made] = [readFileSync(file), await BRAND_FILES[file]!()]
    if (file.endsWith('.svg')) return expect(kept.toString()).toBe(made.toString())
    const parts = (data: Buffer) =>
      file.endsWith('.ico')
        ? icoEntries(data).map(({ size, png }) => ({ type: String(size), data: png }))
        : file.endsWith('.icns')
          ? icnsEntries(data)
          : [{ type: 'png', data }]
    const [before, after] = [parts(kept), parts(made)]
    expect(before.map(({ type }) => type)).toEqual(after.map(({ type }) => type))
    for (const [i, part] of before.entries()) {
      if (!isPng(part.data)) {
        expect(part.data.length).toBe(after[i]!.data.length)
        continue
      }
      const [a, b] = await Promise.all([pictureOf(part.data), pictureOf(after[i]!.data)])
      expect([a.width, a.height]).toEqual([b.width, b.height])
      /* another processor may round a pixel the other way */
      expect(furthest(a, b)).toBeLessThanOrEqual(3)
    }
  })

  it.each(ofKind('.png'))('%s is a red tile, of the size its name says', async (file) => {
    const picture = await pictureOf(readFileSync(file))
    const said = /(\d+)x\d+(@2x)?|icon-(\d+)/.exec(file)
    const NAMED: Record<string, number> = {
      ...{ 'public/favicon.png': 96, 'public/apple-touch-icon.png': 180, 'desktop/app-icon.png': 1024 },
      ...{ 'desktop/src-tauri/icons/StoreLogo.png': 50 },
      'ios/Doop/Assets.xcassets/AppIcon.appiconset/AppIcon.png': 1024,
      'ios/Doop/Assets.xcassets/AppMark.imageset/AppMark.png': 128,
    }
    const side = said ? Number(said[1] ?? said[3]) * (said[2] ? 2 : 1) : (NAMED[file] ?? 512)
    expect([picture.width, picture.height]).toEqual([side, side])
    /* the middle of the ring is empty */
    const red = [241, 9, 83, 255]
    const middle = picture.at(Math.floor(side / 2), Math.floor(side / 2))
    for (const [i, value] of middle.entries()) expect(Math.abs(value - red[i]!)).toBeLessThanOrEqual(3)
  })

  it('leave no transparent pixel where the system cuts the corners', async () => {
    for (const file of ['public/apple-touch-icon.png', ...files.filter((name) => name.startsWith('ios/'))]) {
      expect((await sharp(file).metadata()).hasAlpha, file).toBe(false)
      const { width, at } = await pictureOf(readFileSync(file))
      const last = width - 1
      for (const [x, y] of [
        [0, 0],
        [last, 0],
        [0, last],
        [last, last],
      ] as const) {
        const [r, g, b, a] = at(x, y)
        expect([r! > 235, g! < 100, b! < 150, a], `${file} at ${x},${y}`).toEqual([true, true, true, 255])
      }
    }
  })

  it('are one and the same logo in the four places that show it small', () => {
    const [first, ...others] = ofKind('/logo.png').map((file) => readFileSync(file))
    expect(others.map((file) => file.equals(first!))).toEqual([true, true, true])
  })

  /* from the top of the ring to its foot: it is a little higher than it is wide */
  it('have the ring at 76% where people see them small, and at 54% on an app icon', async () => {
    const shareOf = async (file: string) => {
      const { width, height, data } = await pictureOf(readFileSync(file))
      const white: number[] = []
      const tile: number[] = []
      for (let y = 0; y < height; y++) {
        const row = data.subarray(y * width * 4, (y + 1) * width * 4)
        let [ring, solid] = [false, false]
        for (let i = 0; i < row.length; i += 4) {
          ring ||= row[i + 1]! > 200 && row[i + 3] === 255
          solid ||= row[i + 3]! > 127
        }
        if (ring) white.push(y)
        if (solid) tile.push(y)
      }
      return Math.round(((white.at(-1)! - white[0]! + 1) / tile.length) * 100)
    }
    const APP = /src-tauri|app-icon|icon-128|AppIcon|apple-touch/
    for (const file of ofKind('.png')) {
      const side = (await sharp(file).metadata()).width
      /* one pixel at each end of the ring may be half white */
      const slack = Math.max(1, (100 * 2) / side)
      expect(Math.abs((await shareOf(file)) - (APP.test(file) ? 54 : 76)), file).toBeLessThanOrEqual(slack * 1.3)
    }
  })

  it('keep the margin and the corner of the app icons before them', async () => {
    const { at } = await pictureOf(readFileSync('desktop/app-icon.png'))
    const solid = (x: number, y: number) => at(x, y)[3]! > 127
    const row = Array.from({ length: 1024 }, (_, i) => i)
    const [across, down] = [row.filter((x) => solid(x, 512)), row.filter((y) => solid(512, y))]
    expect([across[0], across.at(-1), down[0], down.at(-1)]).toEqual([100, 923, 100, 923])
    const extension = await pictureOf(readFileSync('chrome-extension/icon-128.png'))
    const line = Array.from({ length: 128 }, (_, x) => extension.at(x, 64)[3]!)
    expect([line[11], line[13], line[114], line[116]]).toEqual([0, 255, 255, 0])
    for (const half of [line[12]!, line[115]!]) expect(Math.abs(half - 130)).toBeLessThanOrEqual(10)
    /* the corner of the icon before it: how far in a line starts, by its distance from the top */
    const start = (y: number) => row.find((x) => solid(x, 100 + y))! - 100
    for (const [y, x] of [
      [5, 141],
      [20, 101],
      [60, 49],
      [100, 21],
      [180, 0],
    ] as const)
      expect(Math.abs(start(y) - x), `${y}px down`).toBeLessThanOrEqual(1)
  })

  it('hold every size a browser, Windows and macOS ask for', async () => {
    const sizes = async (file: string) => {
      const entries = icoEntries(readFileSync(file))
      const sides = await Promise.all(entries.map(async ({ png }) => (await sharp(png).metadata()).width))
      expect(sides).toEqual(entries.map(({ size }) => size))
      return sides
    }
    expect(await sizes('public/favicon.ico')).toEqual([16, 32, 48])
    /* the largest first: Tauri shows the first one in the title bar */
    expect(await sizes('desktop/src-tauri/icons/icon.ico')).toEqual([256, 128, 64, 48, 40, 32, 24, 20, 16])
    const mac = icnsEntries(readFileSync('desktop/src-tauri/icons/icon.icns')).map(({ type }) => type)
    expect(mac.sort()).toEqual([
      'ic07',
      'ic08',
      'ic09',
      'ic10',
      'ic11',
      'ic12',
      'ic13',
      'ic14',
      'il32',
      'is32',
      'l8mk',
      's8mk',
    ])
  })

  it('say nothing but their pixels: no date, no path, no name of a program', () => {
    const chunks = (png: Buffer) => {
      const names: string[] = []
      for (let at = 8; at < png.length; at += png.readUInt32BE(at) + 12)
        names.push(png.toString('latin1', at + 4, at + 8))
      return names
    }
    for (const file of ofKind('.png'))
      expect(
        chunks(readFileSync(file)).filter((name) => !['IHDR', 'pHYs', 'IDAT', 'IEND'].includes(name)),
        file,
      ).toEqual([])
  })
})

it('has the old mark nowhere: neither its paths nor the names of what drew it', () => {
  const tracked = execFileSync(
    'git',
    ['ls-files', '-co', '--exclude-standard', 'src', 'public', 'server', '.github', 'chrome-extension'],
    {
      encoding: 'utf8',
    },
  )
  const OLD = /20\.5 17H31|5\.5 5\.5H15|M15 14H21|DiazoAgentMark|DiazoWordmark|diazo-signal|--diazo-agent|diazo-reveal/
  const text = tracked.split('\n').filter((file) => /\.(tsx?|jsx?|css|svg|html|json|md)$/.test(file))
  expect(text.length).toBeGreaterThan(500)
  expect(text.filter((file) => OLD.test(readFileSync(file, 'utf8')))).toEqual([])
})
