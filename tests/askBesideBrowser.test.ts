import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { HTTPRequest, KeyInput, Page } from 'puppeteer-core'
import type { Frame } from '../shared/types'
import { findBrowserPath } from '../server/screenshot'
import { entered, nextFrames, pagePerTest } from './browser'
import { aRun, asked } from './askRows'
import { canvasFrame, prepareCanvasPage, showCanvasPage } from './canvasPageFixture'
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
    /* the cards keep 4px more of their own, as from the bar */
    await expect.poll(async () => Math.max(...(await now()).map(({ bottom }) => bottom))).toBe(line.top - AIR - 4)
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

  it('sends about what it names, in a conversation of its own, and never moves the camera', async () => {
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
    const camera = () => page.$eval('.stage .world', (el) => (el as HTMLElement).style.transform)
    const still = await camera()
    await page.keyboard.type('bigger')
    await press(page, 'Enter')
    await closed(page)
    expect(await onCanvas(page)).toBe(true)
    await addFrame('New', 5000)
    await page.waitForSelector(row('New'))
    await nextFrames(page)
    expect(await camera()).toBe(still)

    const [first, second] = await asks()
    expect(second).toMatchObject({ text: 'bigger', context: { element: { frameId, label: 'Bravo' } } })
    const id = /data-doop-id="([a-z0-9]{6})"[^>]*>Bravo/.exec(await html())![1]
    expect(second!.context!.element!.selector).toBe(`[data-doop-id="${id}"]`)
    expect(second!.threadId).toBeUndefined()
    expect(first!.id).not.toBe(second!.id)
    /* Agent shows what it had, and lists the new one */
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
})
