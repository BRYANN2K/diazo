import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot'
import { fixtureUrl, pagePerTest } from './browser'
import type { Frame } from '../shared/types'
import { canvasImageHtml } from '../shared/canvasImage'
import type { ElementInfo, GeometryEdit } from '../src/lib/frameBridge'

/* the fixture's harness: the same declaration as elementResizeBrowser.test.ts,
   which TypeScript merges only while the two stay identical */
declare global {
  interface Window {
    heldResizeReply: MessageEvent | null
    holdResizeReply: boolean
    elementPanelHarness: {
      seed: (frame: Frame) => void
      remote: (frame: Frame) => void
      select: (selector: string) => void
      selectFrame: () => void
      deselect: () => void
      panelOpen: () => boolean
      picked: () => string[]
      pickAlso: (selector: string) => void
      nudge: (dx: number, dy: number) => boolean
      setTool: (tool: 'select' | 'hand') => void
      setZoom: (zoom: number) => void
      undo: () => Promise<void>
      geometry: (selector: string, edit: GeometryEdit) => Promise<ElementInfo | null>
      redo: () => Promise<void>
    }
  }
}

const HTML =
  '<!doctype html><html><body style="margin:0"><div style="width:100px;height:40px;background:#ddd"></div></body></html>'

describe.skipIf(!findBrowserPath())('frame resize handles', () => {
  const pages = pagePerTest()
  let page: Page
  let saved: Frame
  let saves = 0
  const errors: string[] = []

  async function handle(name: string) {
    return page.$eval(`[data-frame-resize-handle="${name}"]`, (el) => {
      const r = el.getBoundingClientRect()
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
    })
  }
  async function drag(
    name: string,
    dx: number,
    dy: number,
    { shift = false, key }: { shift?: boolean; key?: 'Alt' | 'Meta' | 'Control' } = {},
  ) {
    const before = saves
    const from = await handle(name)
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    if (shift) await page.keyboard.down('Shift')
    /* held after the press, as a person does: ⌃ before it is a right-click on a Mac */
    if (key) await page.keyboard.down(key)
    await page.mouse.move(from.x + dx / 2, from.y + dy / 2)
    await page.mouse.move(from.x + dx, from.y + dy, { steps: 4 })
    await page.mouse.up()
    if (key) await page.keyboard.up(key)
    if (shift) await page.keyboard.up('Shift')
    await expect.poll(() => saves).toBe(before + 1)
  }
  const rect = () => ({ x: saved.x, y: saved.y, width: saved.width, height: saved.height })

  beforeEach(async () => {
    saves = 0
    page = await pages.open()
    page.setDefaultTimeout(5_000)
    page.on('pageerror', (error) => errors.push(String(error)))
    await page.setViewport({ width: 1000, height: 900 })
    await page.setRequestInterception(true)
    page.on('request', async (request) => {
      if (new URL(request.url()).pathname === '/api/frames/f' && request.method() === 'PATCH') {
        saves += 1
        saved = { ...saved, ...JSON.parse(request.postData()!) }
        await request.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(saved) })
      } else await request.continue()
    })
    await page.goto(fixtureUrl('elementPanel.html'))
    await page.waitForFunction(() => !!window.elementPanelHarness)
    saved = {
      id: 'f',
      canvasId: 'c',
      name: 'Resize',
      x: 40,
      y: 60,
      width: 600,
      height: 500,
      createdAt: 0,
      updatedAt: 0,
      updatedBy: 'Tester',
      html: HTML,
    }
    await page.evaluate((frame) => window.elementPanelHarness.seed(frame), saved)
    await page.evaluate(() => window.elementPanelHarness.selectFrame())
    await page.waitForSelector('[data-frame-resize-handles]')
  }, 60_000)

  afterEach(async () => {
    await page.screenshot({ path: '/tmp/doop-frame-resize.png' })
  })

  afterAll(() => {
    expect(errors).toEqual([])
  })

  it('wears a grip in each corner and an edge on each side, with the size underneath', async () => {
    expect(
      await page.$$eval('[data-frame-resize-handle]', (els) =>
        els.map((e) => e.getAttribute('data-frame-resize-handle')),
      ),
    ).toEqual(['n', 'e', 's', 'w', 'nw', 'ne', 'sw', 'se'])
    expect(await page.$eval('[data-frame-size]', (el) => el.textContent)).toBe('600 × 500')
    const se = await handle('se')
    const surface = await page.$eval('[data-frame-surface]', (el) => el.getBoundingClientRect().toJSON() as DOMRect)
    /* the grab zone is centred on the frame's corner, whatever is drawn in it */
    expect(se).toEqual({ x: surface.right, y: surface.bottom })
    expect(await page.$eval('[data-frame-surface]', (el) => getComputedStyle(el).outlineOffset)).toBe('-1px')
    await page.screenshot({ path: '/tmp/doop-frame-resize-grips.png' })
  })

  it('keeps the squares, the line and the grab zones at screen size when zoomed in', async () => {
    /* bounding rects are screen px: the fixture lays its world out at CSS
       zoom k and transforms by the rest, as the Stage does */
    const widthOf = (selector: string) => page.$eval(selector, (el) => el.getBoundingClientRect().width)
    const squareAt = () => widthOf('[data-frame-resize-handle="se"] > div')
    const zonesAt = async () => [
      await widthOf('[data-frame-resize-handle="se"]'),
      await widthOf('[data-frame-resize-handle="e"]'),
    ]
    const frameAt = () => page.$eval('[data-frame-surface]', (el) => el.getBoundingClientRect().width)
    /* the line is a shadow just outside the frame, which no rect measures: how
       far it spreads, times the zoom, is its size on screen */
    const lineAt = (zoom: number) =>
      page.$eval(
        '[data-frame-selection]',
        (el, z) =>
          parseFloat(/ 0px 0px 0px ([\d.]+)px/.exec(getComputedStyle(el, '::before').boxShadow)?.[1] ?? '0') * z,
        zoom,
      )
    /* somebody else's ring is an outline */
    const ringAt = async (ring: string, zoom: number) =>
      (await page.$eval(ring, (el) => parseFloat(getComputedStyle(el).outlineWidth))) * zoom
    /* somebody else at work in the frame */
    const REMOTE = '[data-frame-surface]'
    expect(await squareAt()).toBe(7)
    expect(await zonesAt()).toEqual([14, 8])
    expect(await lineAt(1)).toBe(1)
    expect(await ringAt(REMOTE, 1)).toBe(2)
    for (const zoom of [3, 16]) {
      await page.evaluate((z) => window.elementPanelHarness.setZoom(z), zoom)
      expect(await frameAt()).toBe(600 * zoom)
      expect(await squareAt()).toBeCloseTo(7, 1)
      const [corner, side] = await zonesAt()
      expect(corner).toBeCloseTo(14, 1)
      expect(side).toBeCloseTo(8, 1)
      expect(await lineAt(zoom)).toBeCloseTo(1, 2)
      expect(await ringAt(REMOTE, zoom)).toBeCloseTo(2, 3)
    }
    await page.evaluate(() => window.elementPanelHarness.setZoom(1))
    expect(await squareAt()).toBe(7)
  })

  it('drags the south-east grip, saving once and recording one undo step', async () => {
    const before = saves
    await drag('se', 50, 30)
    expect(rect()).toEqual({ x: 40, y: 60, width: 650, height: 530 })
    expect(saves - before).toBe(1)
    expect(await page.$eval('[data-frame-size]', (el) => el.textContent)).toBe('650 × 530')
    await page.evaluate(() => window.elementPanelHarness.undo())
    await expect.poll(() => rect()).toEqual({ x: 40, y: 60, width: 600, height: 500 })
  })

  it('saves a drag under the click threshold, and nothing for a click', async () => {
    const before = saves
    const from = await handle('se')
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.up()
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(from.x + 2, from.y + 1)
    await page.mouse.up()
    await expect.poll(() => saves).toBe(before + 1)
    expect(rect()).toEqual({ x: 40, y: 60, width: 602, height: 501 })
  })

  it('moves the near edge from a north-west grip and keeps the far corner still', async () => {
    await drag('nw', 20, 10)
    expect(rect()).toEqual({ x: 60, y: 70, width: 580, height: 490 })
    await drag('w', -30, 0)
    expect(rect()).toEqual({ x: 30, y: 70, width: 610, height: 490 })
    await drag('n', 0, 15)
    expect(rect()).toEqual({ x: 30, y: 85, width: 610, height: 475 })
  })

  it('keeps the aspect ratio with Shift', async () => {
    await drag('e', 300, 0, { shift: true })
    /* the height grows about the west edge's centre */
    expect(rect()).toEqual({ x: 40, y: -65, width: 900, height: 750 })
  })

  it('lets a frame shrink to a single pixel', async () => {
    await drag('se', -700, -600)
    expect(rect()).toEqual({ x: 40, y: 60, width: 1, height: 1 })
    expect(await page.$eval('[data-frame-size]', (el) => el.textContent)).toBe('1 × 1')
  })

  it('resizes from the centre with ⌥', async () => {
    await drag('se', 50, 30, { key: 'Alt' })
    expect(rect()).toEqual({ x: -10, y: 30, width: 700, height: 560 })
  })

  describe('a pasted image', () => {
    /* a 400×200 picture in its standalone shell, the way a paste places it */
    const PICTURE =
      'data:image/svg+xml,' +
      encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200"><rect width="400" height="200" fill="#3c82f6"/></svg>',
      )
    const IMAGE = canvasImageHtml(PICTURE, 'Shot')
    const CROP_KEY = process.platform === 'darwin' ? 'Meta' : 'Control'
    /* the saved markup's <img> box, read by the page's own parser */
    const imageStyle = () =>
      page.evaluate((html) => {
        const { left, top, width, height, objectFit } = new DOMParser()
          .parseFromString(html, 'text/html')
          .querySelector('img')!.style
        return { left, top, width, height, objectFit }
      }, saved.html)

    beforeEach(async () => {
      saved = { ...saved, width: 400, height: 200, html: IMAGE }
      await page.evaluate((frame) => window.elementPanelHarness.seed(frame), saved)
      await page.evaluate(() => window.elementPanelHarness.selectFrame())
      await page.waitForSelector('[data-frame-resize-handles]')
      await expect.poll(() => page.$eval('[data-frame-size]', (el) => el.textContent)).toBe('400 × 200')
    })

    it('scales in proportion from an edge, and one undo puts it back', async () => {
      await drag('e', 100, 0)
      /* the height follows about the west edge's centre */
      expect(rect()).toEqual({ x: 40, y: 35, width: 500, height: 250 })
      expect(await imageStyle()).toMatchObject({ left: '0%', top: '0%', width: '100%', height: '100%' })
      await page.evaluate(() => window.elementPanelHarness.undo())
      await expect.poll(() => rect()).toEqual({ x: 40, y: 60, width: 400, height: 200 })
      expect(saved.html).toBe(IMAGE)
    })

    it('crops with ⌘ (Ctrl elsewhere): the picture stays put while the edge cuts it, and undo restores it', async () => {
      await drag('e', -100, 0, { key: CROP_KEY })
      expect(rect()).toEqual({ x: 40, y: 60, width: 300, height: 200 })
      /* the picture keeps its 400px: a third of it now past the edge */
      const cropped = await imageStyle()
      expect(cropped).toMatchObject({ left: '0%', height: '100%' })
      expect(parseFloat(cropped.width)).toBeCloseTo(133.333, 2)
      /* the stand-in drawn during the drag goes once the document shows the crop */
      await expect.poll(() => page.$$eval('[data-frame-surface] > img', (els) => els.length)).toBe(0)
      await page.evaluate(() => window.elementPanelHarness.undo())
      await expect.poll(() => rect()).toEqual({ x: 40, y: 60, width: 400, height: 200 })
      expect(saved.html).toBe(IMAGE)
    })

    it.skipIf(process.platform !== 'darwin')('squishes with ⌃ on a Mac, stretching the picture', async () => {
      await drag('s', 0, 100, { key: 'Control' })
      expect(rect()).toEqual({ x: 40, y: 60, width: 400, height: 300 })
      expect((await imageStyle()).objectFit).toBe('fill')
    })
  })
})
