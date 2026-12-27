import { beforeEach, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import sharp from 'sharp'
import { findBrowserPath } from '../server/screenshot'
import { fixtureUrl, nextFrames, pagePerTest } from './browser'
import { canvasFrame, prepareCanvasPage, showCanvasPage } from './canvasPageFixture'
import { screenPixels } from './screenPixels'
import type { Canvas, Frame, Presence } from '../shared/types'

/* the part of the rulers fixture's harness used here (rulersBrowser.test.ts
   declares the whole of it on Window) */
type Harness = {
  seed: (canvas: Canvas) => void
  viewport: (viewport: { x: number; y: number; zoom: number }) => void
}

/**
 * The edge where a frame's design meets the canvas. The frame's document is
 * its own layer, scaled by the canvas zoom and antialiased at its edge; white
 * painted by the page behind it, to the edge, showed through as a light 1px
 * line between a dark design and the dark canvas at many zooms.
 */

const frame = (id: string, name: string, x: number, html: string): Frame => ({
  id,
  canvasId: 'c',
  pageId: 'first',
  name,
  x,
  y: 0,
  width: 1440,
  height: 1024,
  html,
  createdAt: 0,
  updatedAt: 0,
  updatedBy: 'Tester',
})

const DARK = frame(
  'dark',
  'Dark design',
  1560,
  '<!doctype html><html><body style="margin:0;height:100vh;background:#0b1530"></body></html>',
)
/* no background of its own: it must still sit on white */
const PLAIN = frame('plain', 'Plain design', 3200, '<!doctype html><html><body><p>No background</p></body></html>')

/* zooms where the line showed before the fix, at 1 device pixel per CSS
   pixel, each with the camera at a few sub-pixel offsets: the line shows where
   the frame's edge falls between device pixels */
const ZOOMS = [0.1, 0.11, 0.13, 0.18, 0.2, 0.24, 0.29]
const OFFSETS = [0.13, 0.37, 0.62, 0.88]

describe.skipIf(!findBrowserPath())('frame edge', { timeout: 60_000 }, () => {
  const pages = pagePerTest()
  let page: Page

  const iframeBox = (name: string) =>
    page.$eval(`iframe[title="${name}"]`, (el) => {
      const r = el.getBoundingClientRect()
      return { x: r.x, y: r.y, width: r.width, height: r.height }
    })

  /** a screenshot's pixels, as brightness (mean of R, G, B) per pixel */
  async function grab(clip: { x: number; y: number; width: number; height: number }) {
    const png = await page.screenshot({ clip, type: 'png' })
    const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true })
    const at = (x: number, y: number) => {
      const i = (y * info.width + x) * 3
      return (data[i]! + data[i + 1]! + data[i + 2]!) / 3
    }
    return { at, width: info.width, height: info.height }
  }

  async function settle(zoom: number, offset = 0) {
    await page.evaluate(
      (viewport) => (window as unknown as { rulersHarness: Harness }).rulersHarness.viewport(viewport),
      { x: 300 - 1560 * zoom + offset, y: 80, zoom },
    )
    /* the layout zoom follows 250ms after the camera stops */
    await new Promise((r) => setTimeout(r, 450))
  }

  beforeEach(async () => {
    page = await pages.open()
    await page.setViewport({ width: 1200, height: 800, deviceScaleFactor: 1 })
    await page.goto(fixtureUrl('rulers.html'))
    await page.waitForFunction(() => !!(window as unknown as { rulersHarness?: unknown }).rulersHarness)
    await page.evaluate(() => document.documentElement.classList.add('dark'))
    await page.evaluate(
      (frames) =>
        (window as unknown as { rulersHarness: Harness }).rulersHarness.seed({
          id: 'c',
          name: 'Edges',
          frames,
          pages: [{ id: 'first', name: 'Main' }],
          createdAt: 0,
          updatedAt: 0,
        }),
      [DARK, PLAIN],
    )
    await page.waitForSelector('iframe[title="Dark design"]')
    await settle(0.2)
    /* the designs have rendered once the dark frame's middle is dark */
    for (let i = 0; i < 50; i++) {
      const box = await iframeBox(DARK.name)
      const { at } = await grab({
        x: Math.round(box.x + box.width / 2),
        y: Math.round(box.y + box.height / 2),
        width: 1,
        height: 1,
      })
      if (at(0, 0) < 60) break
      await new Promise((r) => setTimeout(r, 100))
    }
    /* and the plain one has its live document, holding its paragraph */
    const plain = await (await page.waitForSelector(`iframe[title="${PLAIN.name}"]`))?.contentFrame()
    if (!plain) throw new Error('The plain design has no document')
    await plain.waitForFunction(() => document.querySelector('p')?.textContent === 'No background')
  }, 120_000)

  it('shows no line lighter than both the canvas and the design along the edge', async () => {
    const worst: Record<string, number> = {}
    for (const zoom of ZOOMS)
      for (const offset of OFFSETS) {
        await settle(zoom, offset)
        const box = await iframeBox(DARK.name)
        const band = await grab({
          x: Math.floor(box.x) - 4,
          y: Math.round(box.y) + 10,
          width: 8,
          height: Math.round(box.height) - 20,
        })
        let max = 0
        for (let y = 0; y < band.height; y++)
          for (let x = 2; x < band.width - 2; x++)
            max = Math.max(max, band.at(x, y) - Math.max(band.at(x - 2, y), band.at(x + 2, y)))
        worst[`${Math.round(zoom * 100)}% +${offset}`] = Math.round(max)
      }
    /* antialiasing alone stays well under this; the line was 40-110 brighter */
    expect(Object.entries(worst).filter(([, excess]) => excess > 25)).toEqual([])
  })

  it('keeps a design without a background on white', async () => {
    await settle(0.2)
    /* still live once the camera has settled: a frame without a live document
       shows the hatched placeholder, which is not what is measured here */
    await page.waitForFunction(
      (name) => {
        const surface = document.querySelector(`iframe[title="${name}"]`)?.closest('[data-frame-surface]')
        return !!surface && !surface.querySelector('[data-frame-placeholder]')
      },
      {},
      PLAIN.name,
    )
    const box = await iframeBox(PLAIN.name)
    const point = { x: Math.round(box.x + box.width * 0.7), y: Math.round(box.y + box.height * 0.7) }
    const { at } = await grab({ ...point, width: 1, height: 1 })
    const brightness = at(0, 0)
    /* the cause of a 250 seen once on CI is not known: when it shows again,
       say what paints at that pixel */
    const painted =
      brightness === 255
        ? ''
        : await page.evaluate(
            ({ x, y }) =>
              document
                .elementsFromPoint(x, y)
                .slice(0, 8)
                .map((el) => {
                  const style = getComputedStyle(el)
                  const data = Object.keys((el as HTMLElement).dataset).join(',')
                  return `${el.tagName.toLowerCase()}[${data}] bg=${style.backgroundColor} image=${style.backgroundImage.slice(0, 60)} opacity=${style.opacity}`
                })
                .join(' > '),
            point,
          )
    expect(brightness, `what paints there: ${painted}`).toBe(255)
  })
})

/** A frame found in the code and not drawn yet, beside one like any other. */
const WAITS = {
  ...canvasFrame({ id: 'waits', name: 'Waits', x: 0, y: 0, width: 400, height: 300 }),
  html: '<!doctype html><html><head><meta name="doop-github-screen"><meta name="doop-github-placeholder"></head><body style="background:#fff"></body></html>',
}
const ANY = {
  ...canvasFrame({ id: 'any', name: 'Any', x: 450, y: 0, width: 400, height: 300 }),
  html: '<!doctype html><html><body style="background:#fff"></body></html>',
}
const holder = (activeFrameId: string): Presence => ({
  clientId: 'ines',
  userId: 'ines',
  name: 'Inès',
  kind: 'user',
  color: '#123456',
  activeFrameId,
})

describe.skipIf(!findBrowserPath())('the edge of a frame that waits to be drawn', { timeout: 60_000 }, () => {
  const pages = pagePerTest()

  for (const [theme, edge] of [
    ['light', '#c9c9cf'],
    ['dark', '#4a4a51'],
  ] as const) {
    it(`is one dashed pixel, and gives its place to the line of any frame, in ${theme}`, async () => {
      const page = await pages.open()
      await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 })
      await prepareCanvasPage(page)
      await page.evaluateOnNewDocument((theme) => localStorage.setItem('doop-theme', theme), theme)
      await showCanvasPage(page, [WAITS, ANY])
      await page.evaluate((dark) => document.documentElement.classList.toggle('dark', dark), theme === 'dark')
      const set = async (state: object) => {
        await page.evaluate((state) => window.canvasPageHarness.set(state), state)
        await nextFrames(page)
      }
      /* a small frame shows a picture and has no iframe; the two stand side by side */
      const at = (id: string) =>
        page.$$eval(
          '[data-frame-surface]',
          (all, second) => {
            const boxes = all.map((el) => el.getBoundingClientRect()).sort((a, b) => a.x - b.x)
            const { x, y } = boxes[second ? 1 : 0]!
            return { x, y }
          },
          id === 'any',
        )
      /** The four rows of pixels over the top of a frame, from the outside in, clear of its corners. */
      const over = async (id: string) => {
        const { x, y } = await at(id)
        return screenPixels(page, { x: Math.round(x) + 20, y: Math.round(y) - 4, width: 60, height: 4 })
      }
      const light = (colour: string) => parseInt(colour.slice(1, 3), 16)
      /** What each row holds: nothing, a line from end to end, or a dashed one. Between two whole
       *  zooms every line of the canvas is a little soft, so a shade is not compared to the unit. */
      const kinds = (rows: string[][]) =>
        rows.map((row) => {
          const [low, high] = [Math.min(...row.map(light)), Math.max(...row.map(light))]
          if (high - low > 30) return 'dashed'
          return Math.max(Math.abs(high - ground), Math.abs(low - ground)) > 4 ? 'line' : 'nothing'
        })
      const ground = theme === 'light' ? 0xf5 : 0x11

      for (const zoom of [0.3, 1, 2.37]) {
        await set({ viewport: { x: 60, y: 250, zoom }, selectedIds: [], presences: {} })
        /* a place with no frame, at the three zooms */
        await page.mouse.move(1060, 600)
        await page.mouse.move(1065, 605)
        /* once the camera rests, the world is laid out at a whole zoom that covers it, then drawn again */
        await page.waitForFunction(
          (zoom) => Number(document.querySelector<HTMLElement>('.world')!.style.zoom || 1) >= zoom,
          {},
          zoom,
        )
        await expect
          .poll(async () => kinds(await over('waits')), { message: `at ${zoom}`, timeout: 5000 })
          .toEqual(['nothing', 'nothing', 'nothing', 'dashed'])
        const rest = await over('waits')
        const dashes = rest[3]!.map(light)
        const strongest = theme === 'light' ? Math.min(...dashes) : Math.max(...dashes)
        expect(Math.abs(strongest - light(edge)), `at ${zoom}`).toBeLessThan(14)
        /* a dash and its gap are five pixels, so there are twelve in sixty, whatever the zoom */
        const on = dashes.map((one) => Math.abs(one - ground) > Math.abs(light(edge) - ground) * 0.7)
        const starts = on.filter((one, i) => one && !on[i - 1]).length
        expect(starts, `at ${zoom}`).toBeGreaterThanOrEqual(12)
        expect(starts, `at ${zoom}`).toBeLessThanOrEqual(13)
        if (zoom === 1) {
          /* on whole pixels each one is the edge or the ground. A machine that draws without a graphics
             card rounds some of them by two levels; a line between two pixels is half way, over 20 off */
          const off = dashes.map((one) => Math.min(Math.abs(one - light(edge)), Math.abs(one - ground)))
          expect(Math.max(...off)).toBeLessThanOrEqual(3)
          expect(on.map((one) => (one ? '-' : ' ')).join('')).toContain('---  ---  ---')
        }

        /** In this state the frame that waits has the line of any frame, in its place, and no dash.
         *  On whole pixels that is one row: its own edge does not stay under the line. */
        const likeAny = async (what: string, state: (id: string) => Promise<void>) => {
          /* each look is a picture of the page, which alone can last longer than a poll's own second */
          await state('any')
          await expect
            .poll(async () => kinds(await over('any')), { message: `${what} at ${zoom}`, timeout: 5000 })
            .toContain('line')
          const place = kinds(await over('any')).indexOf('line')
          await state('waits')
          await expect
            .poll(async () => kinds(await over('waits')).indexOf('line'), {
              message: `${what} at ${zoom}`,
              timeout: 5000,
            })
            .toBe(place)
          const shown = kinds(await over('waits'))
          expect(shown, `${what} at ${zoom}`).not.toContain('dashed')
          if (zoom === 1) expect(shown.filter((kind) => kind === 'line')).toHaveLength(1)
        }
        await likeAny('picked', (id) => set({ selectedIds: [id] }))
        await set({ selectedIds: [] })
        await likeAny('held', (id) => set({ presences: { ines: holder(id) } }))
        await set({ presences: {} })
        /* a machine with no mouse, like the ones of CI, turns hover styles off */
        if (await page.evaluate(() => matchMedia('(hover: hover)').matches))
          await likeAny('under the pointer', async (id) => {
            const box = await at(id)
            await page.mouse.move(box.x + 50, box.y + 50, { steps: 3 })
          })
      }
    })
  }
})
