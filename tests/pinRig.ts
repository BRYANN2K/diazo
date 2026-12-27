import type { Page } from 'puppeteer-core'
import type { InkPoint } from '../shared/reviewInk.ts'

/* What one sees of a comment on the page of a canvas, read on the screen: its pin, its
   ink, its thread and its tip. Never the name of a class. */

export const THREAD = '[data-comment-popover]'
export const THREAD_FIELD = `${THREAD} textarea`
export const TIP = '[data-pin-tip]'

export interface Box {
  x: number
  y: number
  width: number
  height: number
}

/** A pin, by the words that its name says. */
export const pinOf = (words: string) => `[data-comment-pin][aria-label*="${words}"]`

/** The names of the pins on the page, in the order of the keyboard. */
export const pinNames = (page: Page) =>
  page.$$eval('[data-comment-pin]', (all) => all.map((el) => el.getAttribute('aria-label')))

/** Where a point of the canvas is on the screen. */
export const onScreen = (page: Page, at: InkPoint) =>
  page.evaluate(({ x, y }) => {
    const world = document.querySelector<HTMLElement>('.world')!
    const stage = document.querySelector('.stage')!.getBoundingClientRect()
    const css = parseFloat(getComputedStyle(world).zoom) || 1
    const m = new DOMMatrix(getComputedStyle(world).transform)
    const zoom = Number(world.style.getPropertyValue('--zoom'))
    return { x: stage.left + m.e * css + x * zoom, y: stage.top + m.f * css + y * zoom }
  }, at)

const boxNow = (page: Page, selector: string) =>
  page.evaluate((el) => {
    const found = document.querySelector(el)
    if (!found) return null
    const { x, y, width, height } = found.getBoundingClientRect()
    return { x, y, width, height }
  }, selector)

/** Where an element is, once it stands still: a pin lands with a spring. */
export async function stillBox(page: Page, selector: string): Promise<Box> {
  await page.waitForSelector(selector)
  let last = ''
  for (let i = 0; i < 100; i++) {
    const box = await boxNow(page, selector)
    const said = JSON.stringify(box)
    if (box && said === last) return box
    last = said
    await new Promise((done) => setTimeout(done, 40))
  }
  throw new Error(`${selector} never stood still`)
}

/** The point of the page that a pin marks: under a click its middle, off a drawing the
 *  corner that is not round. */
export async function pinPoint(page: Page, words: string, kind: 'click' | 'ink'): Promise<InkPoint> {
  const { x, y, width, height } = await stillBox(page, pinOf(words))
  return kind === 'ink' ? { x, y: y + height } : { x: x + width / 2, y: y + height / 2 }
}

export const centre = ({ x, y, width, height }: Box): InkPoint => ({ x: x + width / 2, y: y + height / 2 })

/** The boxes of the ink that shows, without the width of its line. */
export const inkBoxes = (page: Page): Promise<Box[]> =>
  page.$$eval('[data-ink] path:first-child', (all) =>
    all
      .filter((el) => (el as SVGPathElement).checkVisibility({ opacityProperty: true, visibilityProperty: true }))
      .map((el) => {
        const { x, y, width, height } = el.getBoundingClientRect()
        return { x, y, width, height }
      }),
  )

export async function waitForInk(page: Page, count: number): Promise<void> {
  await page.waitForFunction((n) => document.querySelectorAll('[data-ink]').length === n, { timeout: 5_000 }, count)
}

/** The pointer goes over a pin, and stays. */
export async function pointAt(page: Page, selector: string): Promise<void> {
  const { x, y } = centre(await stillBox(page, selector))
  await page.mouse.move(x - 30, y - 30)
  await page.mouse.move(x, y, { steps: 3 })
}

export const focusName = (page: Page) =>
  page.evaluate(() => {
    const el = document.activeElement
    return el && el !== document.body ? (el.getAttribute('aria-label') ?? el.textContent) : null
  })

export const apart = (a: Box, b: Box) =>
  a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y
