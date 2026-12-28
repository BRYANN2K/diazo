import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { HTTPRequest, KeyInput, Page } from 'puppeteer-core'
import type { Frame } from '../shared/types'
import { findBrowserPath } from '../server/screenshot'
import { entered, nextFrames, pagePerTest } from './browser'
import { aRun, asked } from './askRows'
import { CARDS as RUN_CARDS, CHIP, LINE as TOOL_LINE, draftReview, runs, still } from './barStackRig'
import { canvasFrame, prepareCanvasPage, showCanvasPage } from './canvasPageFixture'
import { fromMore, openSettings } from './doors'
import { EditorRig, type EditorPerson } from './editorRig'
import { HEAD } from './rightHeadRig'
import { RunBoard } from './runRig'

/* The line that asks right beside what is picked (DIA-95), in the page of the canvas
   with a real pointer and real keys: where it stands, what it covers, what closes it;
   then over the real server, what it is about, what it sends and what it keeps. */

const LINE = '[data-ask-beside]'
const FIELD = `${LINE} textarea`
const TAG = '[data-ask-beside-tag]'
const SEND = '[data-ask-beside-send]'
const PROBLEM = '[data-ask-beside-problem]'
const LIST = `${LINE} [data-ask-menu]`
const ROW = `${LIST} [role="option"]`
const CHIPS = `${LINE} [data-ask-chip]`
const KEPT = '[data-ask-beside-kept]'
const HINT = '[data-ask-hint]'
const LEFT = '[data-layers-panel]'
const COLUMN = '[data-right-column]'
const AIR = 12

interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

const boxesOf = (page: Page, selector: string): Promise<Box[]> =>
  page.$$eval(selector, (all) =>
    all
      .filter((el) => el.checkVisibility())
      .map((el) => {
        const { left, top, right, bottom } = el.getBoundingClientRect()
        return { left, top, right, bottom }
      }),
  )
async function boxOf(page: Page, selector: string): Promise<Box> {
  const [box] = await boxesOf(page, selector)
  if (!box) throw new Error(`${selector} is not on the screen`)
  return box
}
const meet = (one: Box, other: Box) =>
  one.left < other.right && other.left < one.right && one.top < other.bottom && other.top < one.bottom

const words = (page: Page) => page.$eval(FIELD, (el) => (el as HTMLTextAreaElement).value)
const isOpen = (page: Page) => page.$(LINE).then((line) => !!line)
const onField = (page: Page) => page.evaluate((field) => document.activeElement?.matches(field) ?? false, FIELD)
const onCanvas = (page: Page) => page.evaluate(() => document.activeElement === document.body)
const closed = (page: Page) => page.waitForSelector(LINE, { hidden: true })

async function press(page: Page, key: KeyInput, ...held: KeyInput[]) {
  for (const one of held) await page.keyboard.down(one)
  await page.keyboard.press(key)
  for (const one of held) await page.keyboard.up(one)
  await nextFrames(page)
}
/** Opens it with its key, and waits until it holds still. */
async function ask(page: Page) {
  await page.keyboard.press('/')
  await page.waitForSelector(`${LINE}[data-side]:not(.opacity-0)`)
  await entered(page, `${LINE} > div`)
}

const BODY = `<!doctype html><html><head><style>body { margin: 0 } h1, p { position: absolute; left: 40px; margin: 0; width: 300px; height: 40px }</style></head>
<body><h1 style="top: 40px">Title</h1><p style="top: 540px">Words</p></body></html>`
const frame = (id: string, x: number, y: number, width: number, height: number, extra: Partial<Frame> = {}): Frame => ({
  ...canvasFrame({ id, name: `Frame ${id}`, x, y, width, height }),
  html: BODY,
  ...extra,
})

describe.skipIf(!findBrowserPath())('where the line stands', { timeout: 30_000 }, () => {
  const pages = pagePerTest()
  let page: Page

  beforeEach(async () => {
    page = await pages.open()
    page.setDefaultTimeout(8_000)
  })

  const set = async (state: Record<string, unknown>) => {
    await page.evaluate((state) => window.canvasPageHarness.set(state as never), state)
    await nextFrames(page)
  }
  /** The canvas at 100%, its point 0,0 at the left column's edge under the heads. */
  async function open(frames: Frame[], { width = 1440, height = 900, at = { x: 292, y: 60 } } = {}) {
    await page.setViewport({ width, height })
    await prepareCanvasPage(page)
    await showCanvasPage(page, frames, '', 'stored')
    /* it fits the frames first, whatever we asked */
    await page.evaluate(() => window.canvasPageHarness.settled())
    await set({ viewport: { ...at, zoom: 1 } })
  }
  const pick = (...ids: string[]) => set({ selectedIds: ids, selectedId: ids.at(-1) ?? null, selectedElement: null })
  const side = () => page.$eval(LINE, (line) => line.getAttribute('data-side'))
  /** What is picked, from the px of the canvas to those of the screen. */
  const screen = (box: Box) =>
    page.evaluate((box) => {
      const { x, y, zoom } = window.canvasPageHarness.get().viewport
      return {
        left: box.left * zoom + x,
        top: box.top * zoom + y,
        right: box.right * zoom + x,
        bottom: box.bottom * zoom + y,
      }
    }, box)

  /** Whole on the screen, between the columns, and over nothing it must not cover. */
  async function standsClear(thing?: Box): Promise<Box> {
    const line = await boxOf(page, LINE)
    const window = page.viewport()!
    expect(line.left).toBeGreaterThanOrEqual(0)
    expect(line.top).toBeGreaterThanOrEqual(0)
    expect(line.right).toBeLessThanOrEqual(window.width)
    expect(line.bottom).toBeLessThanOrEqual(window.height)
    const taken = [LEFT, COLUMN, '[data-editor-bar]', HEAD, '[data-frame-size]', '[data-element-size]']
    for (const selector of taken)
      for (const box of await boxesOf(page, selector)) expect(meet(line, box), `it covers ${selector}`).toBe(false)
    if (thing) expect(meet(line, thing), 'it covers what is picked').toBe(false)
    return line
  }

  it('is 12px under a thing, its left edge on the edge of the thing', async () => {
    await open([frame('a', 40, 40, 300, 200)])
    await pick('a')
    const before = await screen({ left: 40, top: 40, right: 340, bottom: 240 })
    await ask(page)
    const thing = await screen({ left: 40, top: 40, right: 340, bottom: 240 })
    expect(thing, 'the canvas did not move').toEqual(before)
    const line = await standsClear(thing)
    expect(await side()).toBe('under')
    expect(line).toMatchObject({ left: thing.left, top: thing.bottom + AIR, right: thing.left + 440 })
    expect(await onField(page)).toBe(true)
  })

  it('is above it when there is no room under', async () => {
    await open([frame('a', 40, 300, 300, 420)])
    await pick('a')
    await ask(page)
    const thing = await screen({ left: 40, top: 300, right: 340, bottom: 720 })
    const line = await standsClear(thing)
    expect(await side()).toBe('above')
    expect(line).toMatchObject({ left: thing.left, bottom: thing.top - AIR })
  })

  it('is just above the bar with nothing picked, and what stands there goes up over it', async () => {
    await open([frame('a', 40, 40, 300, 200)])
    await pick()
    await ask(page)
    const line = await standsClear()
    expect(await side()).toBe('bar')
    const bar = await boxOf(page, '[data-editor-bar]')
    expect(line.bottom).toBe(bar.top - AIR)
    expect(Math.abs((line.left + line.right) / 2 - (bar.left + bar.right) / 2)).toBeLessThanOrEqual(1)
    expect(await page.$eval(TAG, (tag) => tag.textContent)).toBe('Page 1')
  })

  it('has the card of a run and the chip of a review over it above the bar', async () => {
    await open([frame('a', 40, 40, 300, 200)])
    const ink = { color: 'red', strokes: [], bbox: { x: 5, y: 5, width: 20, height: 20 } }
    const mark = { id: 'm', canvasId: 'c', pageId: 'c:page1', reviewId: 'r', intent: 'fix', text: 'Warmer' }
    const review = { id: 'r', canvasId: 'c', pageId: 'c:page1', status: 'draft', authorName: 'Tester' }
    await set({
      rightTab: 'settings', // a card is there while Agent is not in view
      comments: [{ ...mark, from: 'Tester', at: 1, x: 5, y: 5, ink, targets: [], refs: [] }],
      reviews: [{ ...review, authorUserId: 'u', createdAt: 0 }],
      chat: [asked('q1', 'Design it', Date.now())],
      runs: [aRun('needs_input', { id: 'r', title: 'Pricing', chatMessageId: 'q1', updatedAt: Date.now() } as never)],
    })
    await page.waitForSelector('[data-run-card]')
    const above = ['[data-run-card]', '[data-review-chip]']
    const now = () => Promise.all(above.map((selector) => boxOf(page, selector)))
    const before = await now()
    await pick()
    await ask(page)
    const line = await standsClear()
    expect(await side()).toBe('bar')
    await expect.poll(async () => Math.max(...(await now()).map(({ bottom }) => bottom))).toBe(line.top - AIR)
    for (const box of await now()) expect(meet(line, box)).toBe(false)
    await press(page, 'Escape')
    await closed(page)
    await expect.poll(now).toEqual(before)
  })

  it('brings back what ⌘. hid, and `/` stays the search of Layers and a letter in a field', async () => {
    await open([frame('a', 40, 40, 300, 200)])
    await pick('a')
    const mod = await page.evaluate(() => (/mac/i.test(navigator.platform) ? 'Meta' : 'Control'))
    await press(page, '.', mod)
    expect(await boxesOf(page, LEFT)).toEqual([])
    await ask(page)
    await standsClear(await screen({ left: 40, top: 40, right: 340, bottom: 240 }))
    await page.keyboard.type('and/or')
    expect(await words(page)).toBe('and/or')
    await press(page, 'Escape')
    await closed(page)
    await page.focus(`${LEFT} [role="tree"]`)
    await press(page, '/')
    expect(await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))).toBe('Search layers')
    expect(await isOpen(page)).toBe(false)
  })

  it('grows with the words up to five lines, then scrolls, and shows a long name whole under the pointer', async () => {
    const name = 'A landing page with a hero, prices and two calls to action'
    await open([{ ...frame('a', 40, 40, 300, 200), name }])
    await pick('a')
    await ask(page)
    const tagged = await page.$eval(`${TAG} span`, (el) => el.scrollWidth > el.clientWidth)
    expect(tagged, 'the name is cut').toBe(true)
    expect(await page.$eval(TAG, (el) => el.getAttribute('title'))).toBe(name)
    const height = () => page.$eval(FIELD, (el) => el.clientHeight)
    const one = await height()
    const heights: number[] = []
    for (let line = 2; line <= 7; line++) {
      await press(page, 'Enter', 'Shift')
      await page.keyboard.type('more')
      heights.push((await height()) / one)
    }
    expect(heights).toEqual([2, 3, 4, 5, 5, 5])
    expect(await page.$eval(FIELD, (el) => el.scrollHeight > el.clientHeight)).toBe(true)
    await standsClear(await screen({ left: 40, top: 40, right: 340, bottom: 240 }))
  })

  it('is above the bar on a frame larger than the window, and for one out of view', async () => {
    await open([frame('a', -400, -400, 3000, 3000), frame('b', 4000, 0, 300, 200)])
    for (const id of ['a', 'b']) {
      await pick(id)
      await ask(page)
      await standsClear()
      expect(await side()).toBe('bar')
      await press(page, 'Escape')
      await closed(page)
    }
  })

  it('goes round the upright box of a turned frame, and of several', async () => {
    await open([frame('a', 200, 160, 300, 200, { rotation: 30 }), frame('b', 560, 200, 100, 100)])
    /* 300 by 200, turned by 30 degrees round its middle */
    const [wide, high] = [300 * Math.cos(Math.PI / 6) + 100, 150 + 200 * Math.cos(Math.PI / 6)]
    const turned = { left: 350 - wide / 2, top: 260 - high / 2, right: 350 + wide / 2, bottom: 260 + high / 2 }
    await pick('a')
    await ask(page)
    const thing = await screen(turned)
    const line = await standsClear(thing)
    expect(Math.abs(line.top - thing.bottom - AIR)).toBeLessThanOrEqual(1)
    expect(Math.abs(line.left - thing.left)).toBeLessThanOrEqual(1)
    await press(page, 'Escape')
    await closed(page)
    await pick('a', 'b')
    await ask(page)
    expect(await page.$eval(TAG, (tag) => tag.textContent)).toBe('2 frames')
    await standsClear(await screen({ ...turned, right: 660 }))
  })

  it('keeps to the room between both columns at 901px', async () => {
    await open([frame('a', 100, 40, 200, 200)], { width: 901, at: { x: 264, y: 60 } })
    await pick('a')
    await ask(page)
    const line = await standsClear(await screen({ left: 100, top: 40, right: 300, bottom: 240 }))
    const [left, right] = [await boxOf(page, LEFT), await boxOf(page, COLUMN)]
    expect(line.left - left.right).toBeCloseTo(AIR, 0)
    expect(right.left - line.right).toBeCloseTo(AIR, 0)
  })

  it('stands beside an element, in place of its small bar and its size', async () => {
    await open([frame('a', 40, 40, 500, 640)])
    const picks = async (top: number) => {
      const at = await screen({ left: 80, top: 40 + top, right: 380, bottom: 80 + top })
      await page.mouse.click(at.left + 20, at.top + 20)
      await page.waitForSelector('[data-element-size]')
    }
    await picks(40)
    await page.waitForFunction(() =>
      [...document.querySelectorAll('button')].some((el) => el.textContent?.trim() === 'Ask AI'),
    )
    await ask(page)
    const title = await screen({ left: 80, top: 80, right: 380, bottom: 120 })
    const line = await standsClear(title)
    expect(line).toMatchObject({ left: title.left, top: title.bottom + AIR })
    expect(await page.$eval(TAG, (tag) => tag.textContent)).toBe('Title')
    expect(await page.$('[data-element-size]')).toBeNull()
    expect(await page.$$eval('button', (all) => all.some((el) => el.textContent?.trim() === 'Ask AI'))).toBe(false)
    /* Esc closes its menu alone, then the line: the element stays picked */
    await page.click(`${LINE} [data-model-chip]`)
    await page.waitForSelector('[data-model-menu]')
    await press(page, 'Escape')
    await page.waitForSelector('[data-model-menu]', { hidden: true })
    expect(await isOpen(page)).toBe(true)
    await press(page, 'Escape')
    await closed(page)
    await page.waitForSelector('[data-element-size]')
  })

  it('follows the thing as one pans and zooms, and does not shake at a limit', async () => {
    await open([frame('a', 40, 40, 300, 200)])
    await pick('a')
    await ask(page)
    await page.keyboard.type('bigger')
    const under = async () => {
      const thing = await screen({ left: 40, top: 40, right: 340, bottom: 240 })
      const line = await boxOf(page, LINE)
      return { gap: line.top - thing.bottom, left: line.left - thing.left }
    }
    await page.mouse.move(900, 600)
    await page.mouse.wheel({ deltaX: -40, deltaY: -60 })
    await expect.poll(under).toEqual({ gap: AIR, left: 0 })
    /* a pixel at a time across the limit, down and up again: it changes side once each way */
    const { bottom } = await boxOf(page, LINE)
    const floor = (await boxOf(page, '[data-editor-bar]')).top - AIR
    const sides = await page.evaluate(
      (first) => {
        const { get, set } = window.canvasPageHarness
        const seen: string[] = []
        const step = (dy: number) => {
          const { viewport } = get()
          set({ viewport: { ...viewport, y: viewport.y + dy } })
          const now = document.querySelector('[data-ask-beside]')?.getAttribute('data-side') ?? ''
          if (seen.at(-1) !== now) seen.push(now)
        }
        step(first)
        for (let turn = 0; turn < 6; turn++) for (let at = 0; at < 4; at++) step(turn % 2 ? -1 : 1)
        return seen
      },
      floor - bottom - 2,
    )
    await nextFrames(page)
    expect(await side()).toBe('above')
    expect(sides.length).toBeLessThanOrEqual(2)
    expect(await words(page)).toBe('bigger')
  })

  it('opens the menu of the model away from the thing', async () => {
    await open([frame('a', 40, 40, 300, 200), frame('b', 40, 360, 300, 360)])
    for (const id of ['a', 'b']) {
      await pick(id)
      await ask(page)
      await page.click(`${LINE} [data-model-chip]`)
      await page.waitForSelector('[data-model-menu]')
      const [menu, line] = [await boxOf(page, '[data-model-menu]'), await boxOf(page, LINE)]
      if (id === 'a') expect(menu.top).toBeGreaterThanOrEqual(line.bottom)
      else expect(menu.bottom).toBeLessThanOrEqual(line.top)
      /* Esc closes the menu first, wherever the keyboard is */
      if (id === 'b') await page.evaluate(() => (document.activeElement as HTMLElement).blur())
      await press(page, 'Escape')
      await page.waitForSelector('[data-model-menu]', { hidden: true })
      expect(await isOpen(page)).toBe(true)
      await press(page, 'Escape')
      await closed(page)
      expect(await page.evaluate(() => window.canvasPageHarness.get().selectedIds)).toEqual([id])
      expect(await onCanvas(page)).toBe(true)
    }
  })

  /** Skills enough for a list taller than there is room for. */
  const skills = (count: number) =>
    page.evaluate((count) => {
      const { canvas } = window.canvasPageHarness.get()
      const skill = (_: unknown, i: number) => ({ name: `skill-${i}`, description: 'What it is for', body: '' })
      window.canvasPageHarness.set({ canvas: { ...canvas, skills: Array.from({ length: count }, skill) } as never })
    }, count)

  it.each([
    [1440, 900],
    [901, 600],
  ])('opens its list away from the thing, whole and never on the line, at %i by %i', async (width, height) => {
    await open([frame('a', 0, 0, 200, 100)], { width, height })
    await skills(12)
    const { left, right } = await boxOf(page, LEFT).then(async (column) => ({
      left: column.right,
      right: (await boxOf(page, COLUMN)).left,
    }))
    const places = [
      [left + 40, 60],
      [right - 100, height / 2 - 50],
      [left - 150, height / 3],
      [left + 40, height - 190],
      [left + 40, height - 60],
    ]
    const sides: string[] = []
    for (const [x, y] of places) {
      await set({ viewport: { x, y, zoom: 1 } })
      await pick('a')
      await ask(page)
      await page.keyboard.type('/')
      await page.waitForSelector(`${LIST}[data-at]`)
      await nextFrames(page)
      const line = await standsClear()
      const list = await boxOf(page, LIST)
      expect(meet(line, list), 'it covers the line').toBe(false)
      for (const selector of [LEFT, COLUMN, '[data-editor-bar]', HEAD])
        for (const box of await boxesOf(page, selector)) expect(meet(list, box), `it covers ${selector}`).toBe(false)
      expect(list.top).toBeGreaterThanOrEqual(0)
      expect([list.left, list.right]).toEqual([line.left, line.right])
      expect(list.bottom - list.top).toBeGreaterThan(80)
      sides.push(`${await side()}: ${await page.$eval(LIST, (el) => (el as HTMLElement).dataset.at)}`)
      /* the last row comes in view with the key that goes up from the first */
      await press(page, 'ArrowUp')
      const last = await boxOf(page, `${ROW}[aria-selected="true"]`)
      expect(last.bottom).toBeLessThanOrEqual(list.bottom)
      expect(last.top).toBeGreaterThanOrEqual(list.top)
      await press(page, 'Escape')
      await page.waitForSelector(LIST, { hidden: true })
      expect(await words(page)).toBe('/')
      await press(page, 'Backspace')
      await press(page, 'Escape')
      await closed(page)
    }
    expect(sides[0]).toBe('under: below')
    if (height === 900) expect(sides).toContain('above: above')
  })

  it('closes its list with a press on the canvas, which picks what it is on', async () => {
    await open([frame('a', 40, 40, 300, 200), frame('b', 520, 400, 200, 200)])
    await pick('a')
    await ask(page)
    await page.keyboard.type('bigger @')
    await page.waitForSelector(LIST)
    await page.click('::-p-xpath(//*[@data-frame-name][.="Frame b"])')
    await closed(page)
    expect(await page.evaluate(() => window.canvasPageHarness.get().selectedId)).toBe('b')
    await pick('a')
    await ask(page)
    expect(await words(page)).toBe('bigger @')
  })

  it('is never covered by the cards, the chip of a review or the line of a tool', async () => {
    await open([frame('a', 40, 40, 300, 560)], { at: { x: 500, y: 60 } })
    await set({ ...draftReview, ...runs(5) })
    /* a path begun, whose line has two buttons */
    await press(page, 'p')
    await page.mouse.click(400, 300)
    await page.waitForSelector(`${TOOL_LINE} button`)
    const covered = async () => {
      await still(page)
      const line = await boxOf(page, LINE)
      const stack = await Promise.all([RUN_CARDS, CHIP, TOOL_LINE].map((selector) => boxesOf(page, selector)))
      expect(stack.map((boxes) => boxes.length > 0)).toEqual([true, true, true])
      return stack.flat().some((box) => meet(line, box))
    }
    const seen = new Set<string>()
    for (const y of [60, 30, 0, -40, -100, -200, -300, 200, 300, 400]) {
      await set({ viewport: { x: 500, y, zoom: 1 } })
      await pick('a')
      await ask(page)
      expect(await covered(), `with the thing at ${y}`).toBe(false)
      await standsClear()
      seen.add((await side())!)
      /* what one sees is what the pointer finds */
      const { left, right, top } = await boxOf(page, FIELD)
      const onTop = ([x, y]: number[]) => !!document.elementFromPoint(x!, y!)?.closest('[data-ask-beside]')
      expect(await page.evaluate(onTop, [(left + right) / 2, top + 5])).toBe(true)
      await press(page, 'Escape')
      await closed(page)
    }
    expect([...seen].sort()).toEqual(['above', 'bar', 'under'])
    /* cards that come while it stands low */
    await set({ runs: [], viewport: { x: 500, y: 60, zoom: 1 } })
    await pick('a')
    await ask(page)
    await set(runs(5))
    await expect.poll(covered).toBe(false)
  })

  it('while it is closed, lets one press of Esc let go of what is picked, a tooltip open or not', async () => {
    await open([frame('a', 40, 40, 300, 200)])
    await pick('a')
    await page.hover('[data-editor-bar] [data-ask]')
    await page.waitForSelector('[role="tooltip"]')
    await press(page, 'Escape')
    expect(await page.evaluate(() => window.canvasPageHarness.get().selectedIds)).toEqual([])
  })

  it('closes on a press anywhere else, which does what it does, and stays while one pans', async () => {
    await open([frame('a', 40, 40, 300, 200), frame('b', 500, 400, 200, 100)])
    const picked = () => page.evaluate(() => window.canvasPageHarness.get().selectedIds.join())
    const EMPTY = { x: 1080, y: 640 }
    const drag = async (button: 'left' | 'middle') => {
      await page.mouse.move(EMPTY.x, EMPTY.y)
      await page.mouse.down({ button })
      await page.mouse.move(EMPTY.x - 30, EMPTY.y - 20, { steps: 3 })
      await page.mouse.up({ button })
      await nextFrames(page)
    }
    await pick('a')
    await ask(page)
    await page.keyboard.type('wider')

    await drag('middle')
    expect(await isOpen(page)).toBe(true)
    await press(page, 'Escape')
    await closed(page)
    await press(page, 'h')
    await ask(page)
    await drag('left')
    expect(await words(page), 'with Hand').toBe('wider')
    /* back on the canvas, the space bar pans and Esc closes the line before it lets go */
    await page.evaluate(() => (document.activeElement as HTMLElement).blur())
    await press(page, 'v')
    await page.keyboard.down('Space')
    await drag('left')
    await page.keyboard.up('Space')
    expect(await isOpen(page), 'with the space bar').toBe(true)
    await press(page, 'Escape')
    await closed(page)
    expect(await picked()).toBe('a')

    /* another frame, by its name */
    await ask(page)
    await page.click('::-p-xpath(//*[@data-frame-name][.="Frame b"])')
    await closed(page)
    expect(await picked()).toBe('b')
    /* a button of the page, with one press */
    await pick('a')
    await ask(page)
    await page.click('[data-column-menu]')
    await page.waitForSelector('[role="menu"]')
    await closed(page)
    await press(page, 'Escape')
    await page.waitForSelector('[role="menu"]', { hidden: true })
    /* and its own button, which opens it too */
    await page.click('[data-ask]')
    await page.waitForSelector(LINE)
    expect(await words(page)).toBe('wider')
    await page.click('[data-ask]')
    await closed(page)
  })

  describe('the first times', () => {
    const hint = () => page.$eval(HINT, (el) => (el as HTMLElement).innerText.replace(/\s+/g, ' ')).catch(() => null)

    /** As in a browser where nobody opened the line: the tests of a file share one. */
    async function openFresh(frames: Frame[], width?: number) {
      await open(frames, width ? { width } : {})
      await page.evaluate(() => localStorage.removeItem('doop:beside-opened'))
      await showCanvasPage(page, frames, '', 'stored')
      await page.evaluate(() => window.canvasPageHarness.settled())
    }

    it('says the key, over the bar, for what is picked with Select, until the line has opened', async () => {
      await openFresh([frame('a', 40, 40, 300, 200), frame('b', 400, 40, 300, 200)])
      expect(await hint()).toBeNull()
      await pick('a')
      expect(await hint()).toBe('Frame a / to ask for a change, right beside it.')
      await still(page)
      const [line, bar] = [await boxOf(page, HINT), await boxOf(page, '[data-editor-bar]')]
      expect(bar.top - line.bottom).toBeCloseTo(AIR, 0)
      expect(Math.abs((line.left + line.right - bar.left - bar.right) / 2)).toBeLessThan(1)
      /* it is only words: the canvas is under it */
      const under = ([x, y]: number[]) => !!document.elementFromPoint(x!, y!)?.closest('.stage')
      expect(await page.evaluate(under, [line.left + 30, line.top + 10])).toBe(true)
      await pick('a', 'b')
      expect(await hint()).toContain('2 frames /')
      /* another tool, or a field: "/" is not that there */
      await press(page, 'h')
      expect(await hint()).toBeNull()
      await press(page, 'v')
      expect(await hint()).not.toBeNull()
      await pick('a')
      await openSettings(page)
      await page.waitForSelector(`${COLUMN} input[aria-label="Width"]`)
      await page.focus(`${COLUMN} input[aria-label="Width"]`)
      await page.waitForSelector(HINT, { hidden: true })
      await page.evaluate(() => (document.activeElement as HTMLElement).blur())
      await page.waitForSelector(HINT)
      /* from its button as from its key, and never again */
      await page.click('[data-ask]')
      await page.waitForSelector(LINE)
      expect(await hint()).toBeNull()
      await press(page, 'Escape')
      await closed(page)
      await showCanvasPage(page, [frame('a', 40, 40, 300, 200)], '', 'stored')
      await pick('a')
      await nextFrames(page)
      expect(await hint()).toBeNull()
    })

    it.each(['en', 'pt-BR'])('is whole between two columns at 901px, in %s', async (locale) => {
      await page.evaluateOnNewDocument((locale) => {
        localStorage.setItem('doop-locale', locale)
        localStorage.setItem('doop:panel-layout', 'floating')
        localStorage.setItem('doop:rulers', '1')
      }, locale)
      const long = 'Landing page with the long hero and two calls to action'
      await openFresh([frame('a', 40, 40, 300, 200, { name: long })], 901)
      await pick('a')
      await page.waitForSelector(HINT)
      await still(page)
      const at = await boxOf(page, HINT)
      for (const selector of [LEFT, COLUMN, '[data-editor-bar]'])
        for (const box of await boxesOf(page, selector)) expect(meet(at, box), selector).toBe(false)
      const cut = await page.$eval(HINT, (el) =>
        [...el.children].map((one) => one.scrollWidth > one.clientWidth + 1 || one.scrollHeight > one.clientHeight + 1),
      )
      /* a long name ends in "…", our words never do */
      expect(cut).toEqual([true, false, false])
    })
  })
})

/* three cards alike but for their words */
const card = (name: string) => `<p class="card">${name}</p>`
const CARDS = ['Alpha', 'Bravo', 'Charlie']
const cards = (names: string[]) =>
  `<!doctype html><html><head><style>body { margin: 0 } .card { height: 100px; margin: 10px }</style></head><body><main>${names.map(card).join('')}</main></body></html>`

describe.skipIf(!findBrowserPath())('what the line is about', { timeout: 60_000 }, () => {
  let rig: EditorRig
  let person: EditorPerson
  let board: RunBoard
  let page: Page
  let frameId: string

  beforeAll(async () => {
    rig = await EditorRig.start()
    person = await rig.signUp('beside@test.dev', 'Bea')
    await rig.stub.connect(person.client)
    rig.stub.says(() => ({ text: 'Done.' }))
  }, 120_000)
  beforeEach(async () => {
    board = await RunBoard.open(person.client, 'Beside')
    frameId = (await addFrame('Cards', 0, cards(CARDS))).id
    page = await person.open(board.canvasId, { width: 1440, height: 900 })
    page.setDefaultTimeout(4_000)
    await page.waitForSelector('[data-frame-surface]')
  })
  afterEach(() => rig?.closePages())
  afterAll(() => rig?.stop())

  async function addFrame(name: string, x: number, html = cards(['Solo'])): Promise<Frame> {
    const at = { name, x, y: 0, width: 600, height: 400, html }
    return (await (await person.client.post(`/api/canvases/${board.canvasId}/frames`, at)).json()) as Frame
  }
  const html = async () => (await board.frame(frameId))!.html
  const saves = (next: string) => person.client.patch(`/api/frames/${frameId}`, { html: next })
  const row = (name: string) =>
    `::-p-xpath(//*[@data-layers-panel]//*[@role="treeitem"][.//*[normalize-space(.)="${name}"]])`
  /** Picks a card in Layers, and gives the canvas the keyboard: in the list, `/` is its search. */
  async function pickTitle(name: string) {
    await page.locator(row(name)).click()
    await page.waitForSelector('[data-element-size]')
    await letGo()
  }
  /** Where the first frame stands on the screen. The transform of the page would not do: it
   *  changes for the same view once the zoom has settled and the page is laid out again. */
  const camera = () =>
    page.$eval('[data-frame-surface]', (el) => {
      const { left, top, width } = el.getBoundingClientRect()
      return [left, top, width].map(Math.round)
    })
  const letGo = () => page.evaluate(() => (document.activeElement as HTMLElement).blur())
  /** The frame and what is in it, open in Layers. */
  const openFrame = async () => {
    await page.locator(row('Cards')).click()
    for (let step = 0; step < 3; step++) await press(page, 'ArrowRight')
    await page.waitForSelector(row('Bravo'))
  }
  const tag = () => page.$eval(TAG, (el) => el.textContent)
  const problem = () => page.$eval(PROBLEM, (el) => el.textContent).catch(() => null)
  const asks = async () => (await board.chat()).filter((line) => !line.agent)
  const stamped = () => expect.poll(html).toContain('data-doop-id')
  /** Requests to the conversation wait, then fail, as with a server that is down. */
  async function cutOff() {
    const held: HTTPRequest[] = []
    const hold = (request: HTTPRequest) => {
      if (request.method() === 'POST' && request.url().endsWith('/chat')) held.push(request)
      else void request.continue()
    }
    await page.setRequestInterception(true)
    page.on('request', hold)
    return {
      async fail() {
        await expect.poll(() => held.length).toBe(1)
        await held.pop()!.abort()
      },
      async mend() {
        page.off('request', hold)
        await page.setRequestInterception(false)
      },
    }
  }

  it('says that the second of three cards was deleted, and sends nothing about the third', async () => {
    await openFrame()
    await pickTitle('Bravo')
    await ask(page)
    expect(await tag()).toBe('Bravo')
    await page.keyboard.type('shorter')
    await stamped()
    /* the first goes: the second has its place, and is still the one */
    const now = await html()
    await saves(now.replace(card('Alpha'), ''))
    await expect.poll(html).not.toContain('Alpha')
    await nextFrames(page)
    await expect.poll(tag).toBe('Bravo')
    expect(await problem()).toBeNull()
    await saves((await html()).replace(/<p[^>]*>Bravo<\/p>/, ''))
    await page.waitForSelector(PROBLEM)
    expect(await problem()).toContain('was deleted')
    expect(await tag()).toBe('Bravo')
    expect(await words(page)).toBe('shorter')
    await press(page, 'Enter')
    expect(await page.$eval(SEND, (el) => (el as HTMLButtonElement).disabled)).toBe(true)
    await press(page, 'Escape')
    await closed(page)
    /* and its words are not on the one that has its place */
    await pickTitle('Charlie')
    await ask(page)
    expect([await tag(), await words(page)]).toEqual(['Charlie', ''])
    expect(await asks()).toEqual([])
  })

  it('keeps the words of each thing, and closes when another is picked', async () => {
    await openFrame()
    await pickTitle('Bravo')
    await ask(page)
    await page.keyboard.type('green')
    await stamped()
    await page.locator(row('Charlie')).click()
    await closed(page)
    await letGo()
    await ask(page)
    expect([await tag(), await words(page)]).toEqual(['Charlie', ''])
    await page.keyboard.type('blue')
    await expect.poll(async () => (await html()).match(/data-doop-id/g)?.length).toBe(2)
    await press(page, 'Escape')
    await closed(page)
    /* what is before them moves: each still has its own */
    await saves((await html()).replace(card('Alpha'), card('Alpha') + card('Delta')))
    await page.waitForSelector(row('Delta'))
    for (const [name, text] of [
      ['Bravo', 'green'],
      ['Charlie', 'blue'],
      ['Delta', ''],
    ] as const) {
      await pickTitle(name)
      await ask(page)
      expect([await tag(), await words(page)]).toEqual([name, text])
      await press(page, 'Escape')
      await closed(page)
    }
  })

  it('sends about what it names, never moves the camera, and leaves Agent on what one writes there', async () => {
    /* Agent first: it leaves a watch for the next frame, and words in its field */
    const mod = await page.evaluate(() => (/mac/i.test(navigator.platform) ? 'Meta' : 'Control'))
    await press(page, '/', mod)
    const agent = `${COLUMN} [data-ask-field] textarea`
    await page.waitForSelector(agent)
    await page.type(agent, 'A first question')
    await press(page, 'Enter')
    await page.waitForSelector(`${COLUMN} [data-ask-thread]`)
    await page.waitForFunction((field) => !document.querySelector<HTMLTextAreaElement>(field)?.value, {}, agent)
    await page.type(agent, 'half a thought')
    const thread = () => page.$eval(`${COLUMN} [data-ask-thread]`, (el) => el.textContent)
    await expect.poll(thread).toMatch(/done.*Done\./)
    const before = await thread()

    await openFrame()
    await pickTitle('Bravo')
    await ask(page)
    const still = await camera()
    await page.keyboard.type('bigger')
    await press(page, 'Enter')
    await closed(page)
    expect(await onCanvas(page)).toBe(true)
    await addFrame('New', 5000)
    await page.waitForSelector(row('New'))
    await nextFrames(page)
    expect(await camera()).toEqual(still)

    const [first, second] = await asks()
    expect(second).toMatchObject({ text: 'bigger', context: { element: { frameId, label: 'Bravo' } } })
    const id = /data-doop-id="([a-z0-9]{6})"[^>]*>Bravo/.exec(await html())![1]
    expect(second!.context!.element!.selector).toBe(`[data-doop-id="${id}"]`)
    expect(second!.threadId).toBeUndefined()
    expect(first!.id).not.toBe(second!.id)
    /* Agent keeps what it had: something is written for it, and not sent */
    expect(await thread()).toBe(before)
    expect(await page.$eval(agent, (el) => (el as HTMLTextAreaElement).value)).toBe('half a thought')

    /* with nothing picked, the page goes as if one had named it */
    await page.keyboard.press('Escape')
    await page.waitForSelector('[data-element-size]', { hidden: true })
    await ask(page)
    await page.keyboard.type('calmer')
    await page.click(SEND)
    await closed(page)
    const { pages } = (await (await person.client.get(`/api/canvases/${board.canvasId}`)).json()) as {
      pages: { id: string }[]
    }
    expect((await asks()).at(-1)).toMatchObject({ text: 'calmer', context: { pages: [{ id: pages[0]!.id }] } })
  })

  it('gives an element its id with no step to undo and no change of what is picked, and ⌘Z is the canvas’s', async () => {
    await openFrame()
    await pickTitle('Bravo')
    const saved = await html()
    await press(page, 'Delete')
    await expect.poll(html).not.toContain('Bravo')
    await pickTitle('Charlie')
    await ask(page)
    await page.keyboard.type('bigger')
    await stamped()
    expect(await tag()).toBe('Charlie')
    await press(page, 'Escape')
    await closed(page)
    await page.waitForSelector('[data-element-size]')
    /* the last step is still the delete, not the id */
    const mod = await page.evaluate(() => (/mac/i.test(navigator.platform) ? 'Meta' : 'Control'))
    await press(page, 'z', mod)
    await expect.poll(async () => (await html()).replace(/ data-doop-id="[^"]*"/g, '')).toBe(saved)
    await pickTitle('Charlie')
    await ask(page)
    expect([await tag(), await words(page)]).toEqual(['Charlie', 'bigger'])
  })

  it('is the conversation of Agent as soon as it is sent, in view or behind what is in view', async () => {
    const mod = await page.evaluate(() => (/mac/i.test(navigator.platform) ? 'Meta' : 'Control'))
    const shown = () =>
      page.evaluate((at) => {
        const column = document.querySelector(at)
        if (!column) return 'folded'
        const views = [...column.querySelectorAll('[data-ask-view], [data-run-detail], [data-ask-thread]')]
        const view = views.find((el) => el.checkVisibility())
        const name = ['data-run-detail', 'data-ask-thread', 'data-ask-view'].find((one) => view?.hasAttribute(one))
        return `${column.getAttribute('data-right-column')} ${name === 'data-ask-view' ? view!.getAttribute(name) : name}`
      }, COLUMN)
    const thread = () => page.$eval(`${COLUMN} [data-ask-thread]`, (el) => el.textContent)
    await openFrame()
    await pickTitle('Bravo')
    /** Asks for `words` beside the thing: what is in view, the camera and the keyboard stay. */
    async function sends(words: string, before = '') {
      before ||= await shown()
      const still = await camera()
      await letGo()
      await ask(page)
      await page.keyboard.type(words)
      await press(page, 'Enter')
      await closed(page)
      expect(await onCanvas(page), words).toBe(true)
      if (before) await expect.poll(shown, { message: words }).toBe(before)
      expect(await camera(), words).toEqual(still)
    }

    await sends('warmer, on Agent', 'agent data-ask-thread')
    await expect.poll(thread).toMatch(/warmer, on Agent.*done.*Done\./)
    /* what the agent makes then leaves the camera alone too */
    const still = await camera()
    await addFrame('Made', 5000)
    await page.waitForSelector(row('Made'))
    await nextFrames(page)
    expect(await camera()).toEqual(still)

    const WAYS: [string, () => Promise<unknown>][] = [
      ['Settings', () => openSettings(page)],
      ['Runs', () => page.locator(`${COLUMN} [data-ask-runs]`).click()],
      ['one run', () => page.locator(`${COLUMN} [data-run-row]`).click()],
      ['the comments', () => page.locator('[data-head-comments]').click()],
      ['Memory', () => fromMore(page, 'Memory')],
      ['Usage', () => fromMore(page, 'Usage')],
      ['the folded column', () => page.locator('[data-right-toggle]').click()],
    ]
    for (const [name, go] of WAYS) {
      if (name === 'Runs') await press(page, '/', mod)
      await go()
      await nextFrames(page)
      const words = `calmer, on ${name}`
      await sends(words)
      if (name === 'Runs') continue // the next one opens a run of that list
      /* and Agent, once it is back, is on it */
      await press(page, '/', mod)
      await page.waitForSelector(`${COLUMN} [data-ask-thread]`, { visible: true })
      expect(await thread(), name).toContain(words)
      await page.keyboard.press('Escape')
    }
    expect(await asks()).toHaveLength(8)
  })

  it('is the last one sent, though one from the field of Agent took longer to leave', async () => {
    await openFrame()
    /* the first request leaves the browser when the test says so */
    let first: HTTPRequest | undefined
    await page.setRequestInterception(true)
    page.on('request', (request) => {
      if (!first && request.method() === 'POST' && request.url().endsWith('/chat')) first = request
      else void request.continue()
    })
    const field = `${COLUMN} [data-ask-field] textarea`
    const thread = () => page.$eval(`${COLUMN} [data-ask-thread]`, (el) => el.textContent)
    await page.type(field, 'from the field')
    await press(page, 'Enter')
    await expect.poll(() => !!first).toBe(true)

    await pickTitle('Bravo')
    await ask(page)
    await page.keyboard.type('from the line')
    await press(page, 'Enter')
    await closed(page)
    await page.waitForSelector(`${COLUMN} [data-ask-thread] ::-p-text(from the line)`)
    await first!.continue()
    await page.waitForFunction((at) => !document.querySelector<HTMLTextAreaElement>(at)!.value, {}, field)
    await nextFrames(page)
    expect(await thread()).toContain('from the line')
    expect(await thread()).not.toContain('from the field')
    expect((await asks()).map(({ text }) => text)).toEqual(['from the line', 'from the field'])
  })

  it('opens Agent, never opened here, on what the line asked', async () => {
    await ask(page)
    await page.keyboard.type('calmer')
    await press(page, 'Enter')
    await closed(page)
    const mod = await page.evaluate(() => (/mac/i.test(navigator.platform) ? 'Meta' : 'Control'))
    await press(page, '/', mod)
    await page.waitForSelector(`${COLUMN} ::-p-text(calmer)`)
  })

  it('keeps what could not be sent, says so once it was left, and sends it once', async () => {
    await openFrame()
    await pickTitle('Bravo')
    const server = await cutOff()
    await ask(page)
    await page.keyboard.type('bolder')
    await press(page, 'Enter')
    expect(await page.$eval(SEND, (el) => el.textContent)).toBe('Sending…')
    await server.fail()
    await page.waitForSelector(PROBLEM)
    expect(await words(page)).toBe('bolder')
    expect(await page.$eval(SEND, (el) => el.textContent)).toBe('Try again')
    /* again, and away before the answer */
    await press(page, 'Enter')
    await press(page, 'Escape')
    await closed(page)
    await server.fail()
    await page.waitForSelector('::-p-text(Your words are still there)')
    await server.mend()
    await ask(page)
    expect([await tag(), await words(page)]).toEqual(['Bravo', 'bolder'])
    /* the server has it and its answer is lost: trying again is still one request */
    await page.evaluate(() => {
      const send = window.fetch
      window.fetch = async (input, init) => {
        const answer = await send(input, init)
        if (init?.method !== 'POST' || !String(input).endsWith('/chat')) return answer
        window.fetch = send
        throw new TypeError('the answer was lost')
      }
    })
    await press(page, 'Enter')
    await expect.poll(async () => (await asks()).length).toBe(1)
    if (await isOpen(page)) await press(page, 'Enter')
    await closed(page)
    expect((await asks()).map((line) => line.text)).toEqual(['bolder'])
  })

  /* ---- its lists, its pictures and its memory (DIA-129) ---- */

  const chips = () => page.$$eval(CHIPS, (all) => all.map((el) => el.textContent))
  const rows = () => page.$$eval(ROW, (all) => all.map((el) => el.textContent))
  const addSkill = async (name: string, description: string) => {
    const made = await person.client.put(`/api/canvases/${board.canvasId}/skills/${name}`, {
      description,
      markdown: name,
    })
    expect(made.ok).toBe(true)
  }

  it('finds a skill and a frame with the keys alone, and sends them with the thing', async () => {
    await addSkill('contrast-check', 'Can everybody read it')
    const other = await addFrame('Pricing', 900)
    await page.waitForSelector(row('Pricing'))
    await openFrame()
    await pickTitle('Bravo')
    await ask(page)
    /* the one that opened it is not written, and the next one is */
    expect(await words(page)).toBe('')
    await page.keyboard.type('/')
    await page.waitForSelector(LIST)
    expect((await rows())[0]).toContain('contrast-check')
    expect(await page.$eval(LIST, (el) => el.getAttribute('aria-label'))).toBe('Skills and actions')
    await page.keyboard.type('contr')
    await press(page, 'Enter')
    expect(await words(page)).toBe('/contrast-check ')
    await page.keyboard.type('docs/a')
    expect(await page.$(LIST)).toBeNull()
    await page.keyboard.type(' like @')
    await page.waitForSelector(LIST)
    await page.keyboard.type('pri')
    await press(page, 'Tab')
    expect(await chips()).toEqual(['Pricing'])
    await press(page, 'Enter')
    await closed(page)
    const [sent] = await asks()
    expect(sent!.text).toBe('/contrast-check docs/a like')
    expect(sent!.context).toMatchObject({ element: { frameId, label: 'Bravo' }, frames: [{ id: other.id }] })
  })

  it('opens the windows of its list, and is there with its words once they close', async () => {
    await openFrame()
    await pickTitle('Bravo')
    await ask(page)
    await page.keyboard.type('two ideas /')
    for (const query of ['compare', 'connect']) {
      await page.keyboard.type(query)
      await page.waitForFunction((row) => document.querySelectorAll(row).length === 1, {}, ROW)
      await press(page, 'Enter')
      await page.waitForSelector('[role="dialog"]')
      await press(page, 'Escape')
      await page.waitForSelector('[role="dialog"]', { hidden: true })
      expect(await words(page)).toBe('two ideas ')
      await expect.poll(() => onField(page)).toBe(true)
      await page.keyboard.type('/')
    }
  })

  describe('with a picture', () => {
    let folder: string
    const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
    const file = (name: string) => {
      writeFileSync(join(folder, name), Buffer.from(PNG, 'base64'))
      return join(folder, name)
    }
    beforeAll(() => void (folder = mkdtempSync(join(tmpdir(), 'beside-'))))
    afterAll(() => rmSync(folder, { recursive: true, force: true }))
    /** A file dragged from the desktop and let go there, by the browser itself. */
    async function dropAt(x: number, y: number, path: string) {
      const session = await page.createCDPSession()
      const data = { items: [], files: [path], dragOperationsMask: 1 }
      for (const type of ['dragEnter', 'dragOver'] as const)
        await session.send('Input.dispatchDragEvent', { type, x, y, data })
      const said = await page.$('[data-ask-drop]')
      await session.send('Input.dispatchDragEvent', { type: 'drop', x, y, data })
      await session.detach()
      return !!said
    }
    const paste = (text: string) =>
      page.$eval(
        FIELD,
        (field, png, text) => {
          const bytes = Uint8Array.from(atob(png), (one) => one.charCodeAt(0))
          const clipboardData = new DataTransfer()
          clipboardData.items.add(new File([bytes], 'pasted.png', { type: 'image/png' }))
          if (text) clipboardData.setData('text/plain', text)
          const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData })
          field.dispatchEvent(event)
          return event.defaultPrevented
        },
        PNG,
        text,
      )
    const names = async () => (await board.frames()).map(({ name }) => name).sort()

    it('takes it by "+", by a drop and by a paste, and leaves the canvas what is let go beside it', async () => {
      await openFrame()
      await pickTitle('Bravo')
      await ask(page)
      const plus = `${LINE} [data-ask-plus]`
      const [at, model] = [await boxOf(page, plus), await boxOf(page, `${LINE} [data-model-chip]`)]
      expect(at.right).toBeLessThanOrEqual(model.left)
      const before = await boxOf(page, LINE)
      const chooser = page.waitForFileChooser()
      await page.click(plus)
      await page.click('::-p-xpath(//*[@data-ask-plus-menu]//*[@role="menuitem"][starts-with(., "Attach images")])')
      await (await chooser).accept([file('poster.png')])
      await expect.poll(chips).toEqual(['poster.png'])
      const line = await boxOf(page, LINE)
      expect([line.left, line.top]).toEqual([before.left, before.top])
      expect(await dropAt(line.left + 200, line.top + 20, file('mood.png'))).toBe(true)
      await expect.poll(chips).toEqual(['poster.png', 'mood.png'])
      expect(await page.$('[data-ask-drop]')).toBeNull()
      expect(await paste('')).toBe(true)
      await expect.poll(chips).toEqual(['poster.png', 'mood.png', 'pasted.png'])
      /* a cell of a sheet brings its picture, and is its words */
      expect(await paste('42 calls')).toBe(false)
      expect(await chips()).toHaveLength(3)
      await page.click('[aria-label="Remove mood.png"]')
      expect(await chips()).toEqual(['poster.png', 'pasted.png'])
      expect(await onField(page)).toBe(true)
      /* nothing is on the canvas until it is sent, but for what is let go there */
      expect(await names()).toEqual(['Cards'])
      expect(await dropAt(line.right + 60, line.top + 20, file('beside.png'))).toBe(false)
      await expect.poll(names).toEqual(['Cards', 'beside'])
    })

    it('sends it again when it failed, and puts it on the canvas once', async () => {
      await openFrame()
      await pickTitle('Bravo')
      await ask(page)
      const chooser = page.waitForFileChooser()
      await page.keyboard.type('like on this poster /att')
      await page.waitForSelector(LIST)
      await press(page, 'Enter')
      await (await chooser).accept([file('poster.png')])
      await expect.poll(chips).toEqual(['poster.png'])
      const line = await boxOf(page, LINE)
      const seen = await camera()
      const server = await cutOff()
      await press(page, 'Enter')
      await server.fail()
      await page.waitForSelector(PROBLEM)
      expect([await words(page), await chips()]).toEqual(['like on this poster ', ['poster.png']])
      await expect.poll(names).toEqual(['Cards', 'poster'])
      expect([await tag(), await camera()]).toEqual(['Bravo', seen])
      const now = await boxOf(page, LINE)
      expect([now.left, now.top]).toEqual([line.left, line.top])
      /* left, and opened again */
      await press(page, 'Escape')
      await closed(page)
      await server.mend()
      await ask(page)
      expect(await chips()).toEqual(['poster.png'])
      await press(page, 'Enter')
      await closed(page)
      expect(await names()).toEqual(['Cards', 'poster'])
      const poster = (await board.frames()).find(({ name }) => name === 'poster')!
      expect(await asks()).toHaveLength(1)
      expect((await asks())[0]!.context).toMatchObject({
        element: { label: 'Bravo' },
        attachments: [{ id: poster.id }],
      })
    })
  })

  it('has the words after a reload, on the same thing, and never for another account', async () => {
    const cat = await rig.guest()
    await cat.client.signUp(`cat-${board.canvasId}@test.dev`, 'Cat')
    await person.client.patch(`/api/canvases/${board.canvasId}`, { linkAccess: 'edit' })
    await openFrame()
    await pickTitle('Bravo')
    await ask(page)
    await page.keyboard.type('bigger, and')
    await stamped()
    /* the page knows whose words they are and what the thing is called: it keeps them from here on.
       Of this canvas: the tests before it left theirs in the same browser */
    const isKept = (canvasId: string) =>
      Object.keys(localStorage).some((key) => key.includes('beside-draft') && key.includes(canvasId))
    await page.waitForFunction(isKept, {}, board.canvasId)
    await page.keyboard.type(' closer')
    /* at once: the last letters are not lost */
    await page.reload()
    await openFrame()
    await pickTitle('Bravo')
    expect(await isOpen(page), 'it does not open by itself').toBe(false)
    await ask(page)
    expect(await words(page)).toBe('bigger, and closer')
    expect(await page.$eval(KEPT, (el) => el.textContent)).toMatch(/^Kept from \d\d:\d\d$/)
    await page.keyboard.type(' to the edge')
    expect(await page.$(KEPT)).toBeNull()
    await press(page, 'Escape')
    await closed(page)
    await pickTitle('Charlie')
    await ask(page)
    expect(await words(page)).toBe('')
    await page.reload()
    await page.waitForSelector('[data-frame-surface]')

    /* signed out by the button, then somebody else in the same browser */
    const parked = () => page.evaluate(() => Object.keys(localStorage).filter((key) => key.includes('beside-draft')))
    expect((await parked()).filter((key) => key.includes(board.canvasId))).toHaveLength(1)
    await page.evaluate(() => (location.href = '/'))
    await page.waitForNavigation()
    await page.locator('[aria-label="Account"]').click()
    await page.click('::-p-xpath(//*[@role="menuitem"][contains(., "Log out")])')
    await expect.poll(() => parked().catch(() => null)).toEqual([])
    await person.signIn(`cat-${board.canvasId}@test.dev`)
    page = await person.open(board.canvasId, { width: 1440, height: 900 })
    await page.waitForSelector('[data-frame-surface]')
    await openFrame()
    await pickTitle('Bravo')
    await ask(page)
    expect(await words(page)).toBe('')
    await person.signIn('beside@test.dev')
  })
})
