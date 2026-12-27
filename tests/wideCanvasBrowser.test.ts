import { beforeEach, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot'
import { nextFrames, pagePerTest } from './browser'
import { canvasFrame } from './canvasPageFixture'
import { boxOf, FLOATING, headOf, ZOOM } from './rightHeadRig'

/* A page wider than 8% can show (DIA-180): twelve screens side by side, whole between
   the two columns when the canvas opens and with Zoom to fit, and every way down to 2%. */

const TWELVE = Array.from({ length: 12 }, (_, i) =>
  canvasFrame({ id: `f${i}`, name: `Screen number ${i + 1}`, x: i * 1520, y: 0, width: 1440, height: 900 }),
)

describe.skipIf(!findBrowserPath())('a page of twelve wide frames', { timeout: 60_000 }, () => {
  const pages = pagePerTest()
  let page: Page
  let head: ReturnType<typeof headOf>

  beforeEach(async () => {
    page = await pages.open()
    page.setDefaultTimeout(10_000)
    head = headOf(page)
  })

  const zoom = () => page.evaluate(() => window.canvasPageHarness.get().viewport.zoom)
  const settled = () => page.evaluate(() => window.canvasPageHarness.settled())
  /** How far the frames are inside what is open of the canvas: under 0, they are cut. */
  async function room() {
    const [left, right, bar, top] = await Promise.all(
      ['[data-layers-panel]', '[data-right-column]', '[data-editor-bar]', '[data-people-head]'].map((at) =>
        boxOf(page, at),
      ),
    )
    const all = await page.$$eval('[data-frame-surface]', (els) =>
      els.map((el) => el.getBoundingClientRect().toJSON() as DOMRect),
    )
    expect(all).toHaveLength(12)
    return Math.min(
      Math.min(...all.map((box) => box.left)) - left!.right,
      right!.left - Math.max(...all.map((box) => box.right)),
      Math.min(...all.map((box) => box.top)) - top!.bottom,
      bar!.top - Math.max(...all.map((box) => box.bottom)),
    )
  }
  /** The lines over the frames that lie on one another. */
  const crossed = () =>
    page.$$eval('[data-frame-title]', (els) => {
      const all = els.map((el) => el.getBoundingClientRect())
      return all.flatMap((a, i) =>
        all
          .slice(i + 1)
          .filter(
            (b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5,
          ),
      ).length
    })
  const chord = async (key: 'Digit1' | 'Minus', held: 'Shift' | 'Meta') => {
    await page.keyboard.down(held)
    await page.keyboard.press(key)
    await page.keyboard.up(held)
    await nextFrames(page)
  }

  it.each([
    ['docked', {}],
    ['floating', FLOATING],
  ])('is whole between the columns as it opens, and with Zoom to fit, %s', async (_, storage) => {
    for (const width of [1280, 1440, 1920]) {
      /* what the page does by itself: the rig moves the camera only after this */
      await head.open({ width, storage, frames: TWELVE })
      await page.reload()
      await page.waitForFunction(() => !!window.canvasPageHarness && !!document.querySelector('.stage'))
      await page.evaluate((frames) => window.canvasPageHarness.seed(frames), TWELVE)
      await page.waitForFunction(() => document.querySelectorAll('[data-frame-surface]').length === 12)
      await settled()
      expect(await room(), `${width}, opened`).toBeGreaterThan(20)
      expect(await crossed()).toBe(0)

      await head.at(1)
      await chord('Digit1', 'Shift')
      await expect.poll(room, { message: `${width}, Zoom to fit` }).toBeGreaterThan(20)
    }
  })

  it('goes down to 2% by the wheel, ⌘- and a typed number, and no further', async () => {
    await head.open({ frames: TWELVE })
    const ways: Record<string, () => Promise<unknown>> = {
      async 'the wheel'() {
        await page.mouse.move(700, 450)
        await page.keyboard.down('Control')
        for (let i = 0; i < 20; i++) await page.mouse.wheel({ deltaY: 40 })
        await page.keyboard.up('Control')
      },
      async '⌘-'() {
        for (let i = 0; i < 20; i++) await chord('Minus', 'Meta')
      },
      async 'a number in the menu'() {
        await page.click(ZOOM)
        const level = await page.waitForSelector('[role="menu"] input')
        await level!.click({ count: 3 })
        await page.keyboard.type('1')
        await page.keyboard.press('Enter')
      },
    }
    for (const [way, go] of Object.entries(ways)) {
      await head.at(0.36)
      await go()
      await expect.poll(zoom, { message: way }).toBe(0.02)
      expect(await page.$eval(ZOOM, (el) => el.textContent)).toContain('2%')
    }
    /* a frame of 29px is still moved by its middle, not made smaller by its corner */
    await head.set({ viewport: { x: 400, y: 400, zoom: 0.02 }, selectedId: 'f3', selectedIds: ['f3'] })
    const at = await boxOf(page, '[data-frame-surface]:nth-of-type(1)')
    expect(at.right - at.left).toBeLessThan(30)
    const handle = () =>
      page.evaluate(
        (x) => !!document.elementFromPoint(x, 409)?.closest('[data-frame-resize-handle]'),
        400 + 0.02 * (3 * 1520 + 720),
      )
    expect(await handle()).toBe(false)
  })

  it('does not jump when the window crosses 900px at 3%, and the next step stops at 8%', async () => {
    await head.open({ frames: TWELVE })
    await head.at(0.03)
    await page.setViewport({ width: 800, height: 900 })
    await page.waitForSelector('[data-right-column]', { hidden: true })
    await settled()
    expect(await zoom()).toBe(0.03)
    await chord('Minus', 'Meta')
    expect(await zoom()).toBe(0.08)
  })
})
