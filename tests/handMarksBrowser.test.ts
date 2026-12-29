import { beforeEach, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot'
import type { Frame } from '../shared/types'
import { pagePerTest } from './browser'
import { canvasFrame, openCanvasPage } from './canvasPageFixture'

const THING = `<!doctype html><html><head><style>body { margin: 0; background: #fff }
  #b { position: absolute; left: 40px; top: 60px; width: 160px; height: 60px; background: #123 }</style></head>
  <body><div id="b"></div></body></html>`

const frames: Frame[] = [
  { ...canvasFrame({ id: 'a', name: 'Landing', x: 0, y: 0, width: 400, height: 300 }), html: THING },
  { ...canvasFrame({ id: 'b', name: 'Pricing', x: 520, y: 0, width: 400, height: 300 }), html: THING },
  { ...canvasFrame({ id: 'c', name: 'Story', x: 60, y: 420, width: 400, height: 240 }), html: THING, locked: true },
]
const SOON = { timeout: 10_000 }

/* what the canvas says while the hand measures, drags a guide, moves, resizes or meets a lock */
describe.skipIf(!findBrowserPath())('the marks of the hand', { timeout: 40_000 }, () => {
  const pages = pagePerTest()
  let page: Page

  beforeEach(async () => {
    page = await pages.open()
    page.setDefaultTimeout(10_000)
    await page.setViewport({ width: 1440, height: 900 })
    await openCanvasPage(page, frames)
    await page.evaluate(() => window.canvasPageHarness.set({ rulers: true, viewport: { x: 300, y: 130, zoom: 0.9 } }))
    await page.evaluate(() => window.canvasPageHarness.settled())
  })

  /** a place in a frame, as fractions of its size, on the screen */
  const at = (id: string, fx: number, fy: number) =>
    page.evaluate(
      (id, fx, fy) => {
        const f = window.canvasPageHarness.frames().find((frame) => frame.id === id)!
        const { viewport } = window.canvasPageHarness.get()
        const stage = document.querySelector('.stage')!.getBoundingClientRect()
        return {
          x: stage.left + viewport.x + (f.x + f.width * fx) * viewport.zoom,
          y: stage.top + viewport.y + (f.y + f.height * fy) * viewport.zoom,
        }
      },
      id,
      fx,
      fy,
    )
  const select = (id: string | null) => page.evaluate((id) => window.canvasPageHarness.get().select(id), id)
  const boxOf = async (selector: string) => (await (await page.waitForSelector(selector))!.boundingBox())!
  const middleOf = async (selector: string) => {
    const box = await boxOf(selector)
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  }
  const sizeOf = (id: string) =>
    page.evaluate((id) => {
      const f = window.canvasPageHarness.frames().find((frame) => frame.id === id)!
      return [f.x, f.y, f.width, f.height]
    }, id)
  const count = (selector: string) => page.$$eval(selector, (all) => all.length)
  const textOf = (selector: string) => page.$$eval(selector, (all) => all.map((el) => el.textContent))
  async function hold(from: { x: number; y: number }, dx: number, dy: number) {
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(from.x + dx, from.y + dy, { steps: 6 })
  }

  it('draws a dashed line round the frame one measures to, and closes each distance at both ends', async () => {
    await select('a')
    const over = await at('b', 0.5, 0.9)
    await page.mouse.move(over.x, over.y, { steps: 3 })
    await page.waitForSelector('[data-frame-hover]')
    expect(await count('[data-measure-to]')).toBe(0)
    await page.keyboard.down('Alt')
    const dashed = await boxOf('[data-measure-to]')
    const corner = await at('b', 0, 0)
    expect(dashed.x).toBeCloseTo(corner.x, 0)
    expect(dashed.y).toBeCloseTo(corner.y, 0)
    /* no other line hides it */
    expect(await count('[data-frame-hover]')).toBe(0)
    expect(await textOf('[data-measure-distance]')).toEqual(['120'])
    expect(await count('[data-measure-end]')).toBe(2)
    /* the label is beside the line, so that a short one shows its two ends */
    const [line, label] = [await boxOf('[data-measure-line]'), await boxOf('[data-measure-distance]')]
    expect(label.y + label.height).toBeLessThan(line.y)
    await page.keyboard.up('Alt')
    await page.waitForSelector('[data-measure-to]', { hidden: true })
  })

  it.each([
    ['top', 'left', { x: 700, y: 330 }],
    ['left', 'top', { x: 700, y: 330 }],
  ] as const)('writes the place of a guide from the %s ruler against the %s one', async (from, against, to) => {
    const start = await middleOf(`[data-ruler="${from}"]`)
    await page.mouse.move(start.x, start.y)
    await page.mouse.down()
    await page.keyboard.down('Alt')
    await page.mouse.move(to.x, to.y, { steps: 6 })
    const [tag, ruler] = [await boxOf('[data-guide-position]'), await boxOf(`[data-ruler="${against}"]`)]
    const gap = against === 'left' ? tag.x - ruler.x - ruler.width : tag.y - ruler.y - ruler.height
    expect(gap).toBeGreaterThan(0)
    expect(gap).toBeLessThan(10)
    const past = against === 'left' ? tag.y - to.y : tag.x - to.x
    expect(past).toBeGreaterThan(0)
    expect(past).toBeLessThan(12)
    const look = await page.$eval('[data-guide-position]', (el) => {
      const { color, backgroundColor } = getComputedStyle(el)
      return [color, backgroundColor]
    })
    expect(look).toEqual(['rgb(255, 255, 255)', 'rgb(11, 11, 12)'])
    expect(await textOf('[data-guide-line]')).toEqual([
      expect.stringMatching(/^Drop it back on the ruler to remove it\. Hold (⌥|Alt) to place it freely\.$/),
    ])
    const [line, bar] = [await boxOf('[data-guide-line]'), await boxOf('[data-bar-dock]')]
    expect(line.y).toBeLessThan(bar.y + bar.height - 40)
    await page.mouse.up()
    await page.keyboard.up('Alt')
    await page.waitForSelector('[data-guide-line]', { hidden: true })
    expect(await count('[data-guide-position]')).toBe(0)
    expect(await count('[data-guide]')).toBe(1)
  })

  it('keeps the place of a guide clear of the head of the page', async () => {
    const start = await middleOf('[data-ruler="left"]')
    const name = await middleOf('[data-column-toggle], [data-canvas-name], header button')
    await hold(start, name.x - start.x, 0)
    const tag = await middleOf('[data-guide-position]')
    expect(await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('.stage'), tag)).toBe(true)
    await page.keyboard.press('Escape')
    await page.mouse.up()
  })

  it('writes how far a moved frame is from what it lines up with, until one lets go', async () => {
    const title = await page.evaluateHandle(() =>
      [...document.querySelectorAll('[data-frame-title]')].find((el) => el.textContent.includes('Pricing')),
    )
    const box = (await title.asElement()!.boundingBox())!
    await hold({ x: box.x + 20, y: box.y + box.height / 2 }, 36, 3)
    await expect.poll(() => textOf('[data-snap-distances] [data-measure-distance]'), SOON).toEqual(['160'])
    expect(await count('[data-snap-distances] [data-measure-end]')).toBe(2)
    /* Ctrl moves it freely: it lines up with nothing */
    await page.keyboard.down('Control')
    await expect.poll(() => count('[data-snap-distances]'), SOON).toBe(0)
    await page.keyboard.up('Control')
    await expect.poll(() => count('[data-snap-distances]'), SOON).toBe(1)
    await page.mouse.up()
    await expect.poll(() => count('[data-snap-distances]'), SOON).toBe(0)
  })

  it('keeps the size a frame had as a dashed line, and Esc puts it back', async () => {
    await select('a')
    await hold(await middleOf('[data-frame-resize-handle="se"]'), 90, -45)
    const line = await boxOf('[data-start-size]')
    expect([line.width, line.height].map(Math.round)).toEqual([362, 272])
    expect(await sizeOf('a')).not.toEqual([0, 0, 400, 300])
    await page.keyboard.press('Escape')
    await expect.poll(() => sizeOf('a'), SOON).toEqual([0, 0, 400, 300])
    expect(await count('[data-start-size]')).toBe(0)
    /* the rest of the pull does nothing, and the frame stays picked */
    await page.mouse.move(900, 600)
    await page.mouse.up()
    expect(await sizeOf('a')).toEqual([0, 0, 400, 300])
    expect(await page.evaluate(() => window.canvasPageHarness.get().selectedIds)).toEqual(['a'])

    await hold(await middleOf('[data-frame-resize-handle="se"]'), 90, -45)
    await page.waitForSelector('[data-start-size]')
    await page.mouse.up()
    await expect.poll(() => count('[data-start-size]'), SOON).toBe(0)
    expect((await sizeOf('a'))[2]).toBeGreaterThan(400)
  })

  it('keeps the size an element had, in white over a dark one, and Esc puts it back', async () => {
    await select('a')
    await page.evaluate(() => window.canvasPageHarness.get().pickElements('a', ['#b']))
    await hold(await middleOf('[data-resize-handle="se"]'), 45, 18)
    const line = await boxOf('[data-start-size]')
    expect([line.width, line.height].map(Math.round)).toEqual([146, 56])
    expect(await count('[data-backdrop="dark"] [data-start-size]')).toBe(1)
    await page.keyboard.press('Escape')
    await page.waitForSelector('[data-start-size]', { hidden: true })
    await page.mouse.up()
    await expect.poll(() => textOf('[data-element-size]'), SOON).toEqual(['160 × 60'])
  })

  it('leaves no dashed line behind when one lets go before the frame has answered', async () => {
    await select('a')
    await page.evaluate(() => window.canvasPageHarness.get().pickElements('a', ['#b']))
    await page.waitForSelector('[data-resize-handle="se"]')
    /* both in one go: the size the element had is only known afterwards */
    await page.$eval('[data-resize-handle="se"]', (grip) => {
      const { x, y } = grip.getBoundingClientRect()
      const hand = { bubbles: true, cancelable: true, button: 0, pointerId: 1, clientX: x + 3, clientY: y + 3 }
      grip.dispatchEvent(new PointerEvent('pointerdown', hand))
      window.dispatchEvent(new PointerEvent('pointerup', { ...hand, clientX: x + 48, clientY: y + 21 }))
    })
    await expect.poll(() => textOf('[data-element-size]'), SOON).toEqual(['210 × 80'])
    expect(await count('[data-start-size]')).toBe(0)
  })

  it('says over a locked frame how to unlock it, and a right-click on its name does', async () => {
    const [far, title] = [await at('c', 0.1, 0.9), await at('c', 0.05, 0)]
    await page.mouse.move(far.x, far.y, { steps: 3 })
    const tip = await boxOf('[data-locked-tip] [role="tooltip"]')
    expect(await textOf('[data-locked-tip]')).toEqual(['Locked. Unlock it in Layers, or right-click its name.'])
    const corner = await at('c', 1, 0)
    expect(corner.x - tip.x - tip.width).toBeCloseTo(6, 0)
    expect(tip.y - corner.y).toBeCloseTo(6, 0)
    /* another frame has none */
    const other = await at('a', 0.5, 0.9)
    await page.mouse.move(other.x, other.y, { steps: 3 })
    await page.waitForSelector('[data-locked-tip]', { hidden: true })

    await page.mouse.click(title.x, title.y - 12, { button: 'right' })
    const row = await page.waitForSelector('[role="menuitem"] ::-p-text(Unlock)')
    await row!.click()
    const locked = () => page.evaluate(() => !!window.canvasPageHarness.frames().find((f) => f.id === 'c')!.locked)
    await expect.poll(locked, SOON).toBe(false)
    await page.mouse.move(far.x, far.y, { steps: 3 })
    expect(await count('[data-locked-tip]')).toBe(0)
  })
})
