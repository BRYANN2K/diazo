import type { Page } from 'puppeteer-core'
import { GROUP_WINDOW_MS, type InkPoint } from '../shared/reviewInk.ts'
import { screenPixels } from './screenPixels.ts'

/* What one sees of a comment on the page of a canvas, read on the screen: its pin, its
   ink, its thread and its tip. Never the name of a class. */

export const THREAD = '[data-comment-popover]'
export const THREAD_FIELD = `${THREAD} textarea`
export const TIP = '[data-pin-tip]'
/** The black box of the tip, and not its words alone. */
export const TIP_BOX = '[data-slot="tooltip"]'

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
  /* not over the status of a frame, at the left of a pin in its corner: that one's tip would wait */
  await page.mouse.move(x + 30, y - 30)
  await page.mouse.move(x, y, { steps: 3 })
}

export const focusName = (page: Page) =>
  page.evaluate(() => {
    const el = document.activeElement
    return el && el !== document.body ? (el.getAttribute('aria-label') ?? el.textContent) : null
  })

export const apart = (a: Box, b: Box) =>
  a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y

/** What one meets going into a pin from each side, on a white page: the pixels of the screen
 *  between the white and its colour. A round pin has a straight edge there, or close to it. */
export async function pinEdges(page: Page, selector: string, density: number): Promise<Record<string, string[]>> {
  const { x, y, width, height } = await stillBox(page, selector)
  /* a clip starts on a whole pixel at each density one tries */
  const from = { x: Math.floor((x - 5) / 4) * 4, y: Math.floor((y - 5) / 4) * 4 }
  const pixels = await screenPixels(page, { ...from, width: 40, height: 40 })
  const row = (at: number) => pixels[Math.floor((at - from.y) * density)]!
  const column = (at: number) => pixels.map((line) => line[Math.floor((at - from.x) * density)]!)
  const middle = Math.floor((width / 2) * density)
  const inwards = {
    left: row(y + height - 7).slice(0, Math.floor((x - from.x) * density) + middle / 2),
    right: row(y + height / 2)
      .slice(Math.floor((x - from.x) * density) + Math.floor(middle * 1.6))
      .reverse(),
    top: column(x + width / 2).slice(0, Math.floor((y - from.y) * density) + middle / 2),
    bottom: column(x + 7)
      .slice(Math.floor((y - from.y) * density) + Math.floor(middle * 1.6))
      .reverse(),
  }
  const isFace = (one: string) => one.slice(1, 5) === 'ffff' && one !== '#ffffff'
  return Object.fromEntries(
    Object.entries(inwards).map(([side, line]) => {
      const outside = line.slice(0, line.findIndex(isFace))
      return [side, outside.slice(outside.lastIndexOf('#ffffff') + 1)]
    }),
  )
}

/** How many points of the ink that shows are under a box: none, when one sees all of it. */
export const inkUnder = (page: Page, box: Box): Promise<number> =>
  page.$$eval(
    '[data-ink] path',
    (all, box) => {
      const zoom = Number(document.querySelector<HTMLElement>('.world')!.style.getPropertyValue('--zoom'))
      const half = 3 * Math.max(1, zoom)
      return (all as SVGPathElement[]).reduce((sum, path) => {
        const [to, long] = [path.getScreenCTM()!, path.getTotalLength()]
        const points = Array.from({ length: 200 }, (_, i) =>
          path.getPointAtLength((long * i) / 199).matrixTransform(to),
        )
        const isUnder = (p: DOMPoint) =>
          p.x > box.x - half && p.x < box.x + box.width + half && p.y > box.y - half && p.y < box.y + box.height + half
        return sum + points.filter(isUnder).length
      }, 0)
    },
    box,
  )

/** Hold the time in which one more stroke joins, and give back what lets it go on:
 *  a slow machine takes longer than that between two strokes. */
export async function holdJoining(page: Page): Promise<() => Promise<void>> {
  await page.evaluate((joining) => {
    const { setTimeout: later, clearTimeout: forget } = window
    const now = Date.now
    const at = now()
    const held = new Map<number, () => void>()
    let last = 0
    Date.now = () => at
    window.setTimeout = ((run: () => void, ms?: number, ...more: unknown[]) => {
      if (ms !== joining) return later(run, ms, ...more)
      held.set(--last, run)
      return last
    }) as typeof window.setTimeout
    window.clearTimeout = (id) => (held.delete(id as number) ? undefined : forget(id))
    const release = () => {
      Object.assign(window, { setTimeout: later, clearTimeout: forget })
      Date.now = now
      held.forEach((run) => run())
    }
    Object.assign(window, { release })
  }, GROUP_WINDOW_MS)
  return () => page.evaluate(() => (window as unknown as { release: () => void }).release())
}
