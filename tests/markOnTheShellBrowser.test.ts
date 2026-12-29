import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { KeyInput, Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot.ts'
import { readSliders } from '../shared/sliders.ts'
import type { Canvas, ElementComment, Frame } from '../shared/types.ts'
import { ASKS, BAR, LINE } from './barStackRig.ts'
import { nextFrames } from './browser.ts'
import { openSettings } from './doors.ts'
import { EditorRig, type EditorPerson } from './editorRig.ts'
import { fourThings, HEIGHT, PickedFrame, PLACE, WIDTH, type Thing } from './gripRig.ts'
import { apart, centre, onScreen, pinOf, stillBox, THREAD } from './pinRig.ts'
import { COMMENTS } from './rightHeadRig.ts'
import { countOf, screenPixels } from './screenPixels.ts'

/* Mark in the editor with its two columns, over the real server, with the pointer and
   the keys: the window and the threads keep out of the columns, one never covers what
   one has just opened, and Esc puts one thing away at a time. Then with the sliders of a
   frame: the squares on the things they move, beside the pins and under the pen. */

const WINDOW = '[data-mark-window]'
const LEFT = '[data-layers-panel]'
const COLUMN = '[data-right-column]'
const LIST = `${COLUMN} [data-ask-view="comments"]`
const NAMES = '[role="listbox"]'
const PICKED = '[data-element-size]'
const SIZE = { width: 1440, height: 900 }
const HTML = `<body style="margin:0;background:#fff">
  <h1 data-doop-id="title" style="margin:0;height:120px">Hero</h1>
  <p data-doop-id="words" style="margin:0;height:480px">Words</p></body>`

const ROOM = pinOf('More room')
/* what the agent left in gripRig */
const LEFT_BY_AGENT = { '--water': '40', '--space': '20' }

describe.skipIf(!findBrowserPath())('Mark in the editor with two columns', { timeout: 60_000 }, () => {
  let rig: EditorRig
  let ann: EditorPerson
  let ben: EditorPerson

  beforeAll(async () => {
    rig = await EditorRig.start({ env: { REQUIRE_EMAIL_VERIFICATION: 'false' } })
    ann = await rig.signUp('shell-ann@test.dev', 'Ann')
    ben = await rig.signUp('shell-ben@test.dev', 'Ben')
  }, 120_000)
  afterEach(() => rig.closePages())
  afterAll(() => rig?.stop())

  const send = async <T>(path: string, body: object, by = ann) => {
    const res = await by.client.post(path, body)
    expect(res.status, path).toBeLessThan(300)
    return (await res.json()) as T
  }
  /** The comments of a canvas, as somebody who comes in finds them. */
  const commentsOf = async (canvasId: string) => {
    const room = await ann.client.room(canvasId)
    room.close()
    return (room.messages.find((m) => m.type === 'init') as unknown as { comments: ElementComment[] }).comments
  }

  /** A frame of 900 by 600 with a title, which Ben found too small. */
  async function board() {
    const { id } = await send<Canvas>('/api/canvases', { name: 'Shell' })
    await ann.client.patch(`/api/canvases/${id}`, { linkAccess: 'edit' })
    const size = { x: 0, y: 0, width: 900, height: 600 }
    const frame = await send<Frame>(`/api/canvases/${id}/frames`, { name: 'Hero', ...size, html: HTML })
    const at = { x: 300, y: 60, selector: '[data-doop-id="title"]', elementId: 'title', snippet: 'Hero' }
    await send<ElementComment>(`/api/frames/${frame.id}/comments`, { ...at, text: 'Too small' }, ben)
    const page = await ann.open(id, SIZE)
    /* a page that opens may need longer than what one does on it */
    await page.waitForSelector('[data-frame-surface] iframe')
    page.setDefaultTimeout(8_000)
    await page.waitForSelector(pinOf('Too small'))
    /* what is picked is told there */
    await openSettings(page)
    return { page, comments: () => commentsOf(id) }
  }

  const press = async (page: Page, ...keys: KeyInput[]) => {
    for (const key of keys) await page.keyboard.press(key)
    await nextFrames(page)
  }
  /** Turn the wheel over the canvas until this point of it is there on the screen. */
  async function pan(page: Page, point: { x: number; y: number }, to: { x: number; y: number }) {
    const now = await onScreen(page, point)
    await page.mouse.move(700, 300)
    await page.mouse.wheel({ deltaX: now.x - to.x, deltaY: now.y - to.y })
    await expect.poll(async () => Math.round((await onScreen(page, point)).x)).toBe(Math.round(to.x))
  }
  async function stroke(page: Page, from: { x: number; y: number }, { lift = true } = {}) {
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(from.x + 90, from.y + 12, { steps: 6 })
    if (lift) await page.mouse.up()
  }
  /** Whole between the two columns, over the bar and the line of a tool. */
  async function isClear(page: Page, selector: string) {
    const box = await stillBox(page, selector)
    for (const other of [LEFT, COLUMN, BAR, LINE])
      if (await page.$(other)) expect(apart(box, await stillBox(page, other)), `${selector} on ${other}`).toBe(true)
    expect(box.y).toBeGreaterThanOrEqual(0)
    return box
  }
  /** Click the title in the frame, and wait until its line and its small bar know it. */
  async function pickTitle(page: Page) {
    const at = await onScreen(page, { x: 120, y: 60 })
    await page.mouse.click(at.x, at.y)
    await page.waitForSelector(`${COLUMN}[data-right-column="element"], ${COLUMN}[data-right-column="frame"]`)
    if (!(await page.$(`${COLUMN}[data-right-column="element"]`))) await page.mouse.click(at.x, at.y)
    await page.waitForSelector(`${COLUMN}[data-right-column="element"]`)
    await page.waitForSelector(PICKED)
  }

  it('writes on what goes under the right column, and its row in the list brings the pin back', async () => {
    const { page, comments } = await board()
    await page.click(COMMENTS)
    await page.waitForSelector(LIST)
    const column = await stillBox(page, COLUMN)
    /* the right half of the frame is under the column */
    await pan(page, { x: 450, y: 0 }, { x: column.x, y: 200 })
    await press(page, 'm')
    await stroke(page, { x: column.x - 110, y: 420 })
    await page.waitForSelector(`${WINDOW} textarea:focus`)
    await isClear(page, WINDOW)
    await page.keyboard.type('More air')
    await page.waitForSelector(`${LIST} ::-p-text(More air)`)
    await press(page, 'Enter')
    await page.waitForSelector(WINDOW, { hidden: true })
    await expect.poll(async () => (await comments()).map((c) => c.text).sort()).toEqual(['More air', 'Too small'])
    await press(page, 'v')

    /* far under the column, then its row */
    await pan(page, { x: 450, y: 0 }, { x: column.x + 300, y: 200 })
    expect(apart(await stillBox(page, pinOf('More air')), column)).toBe(false)
    await page.click(`${LIST} ::-p-text(More air)`)
    const open = await page.waitForSelector(`${WINDOW}, ${THREAD}`)
    const opened = (await open!.evaluate((el) => el.matches('[data-mark-window]'))) ? WINDOW : THREAD
    await isClear(page, pinOf('More air'))
    await isClear(page, opened)
    expect(await page.$(LIST)).not.toBeNull()
  })

  it('puts one thing away with each Esc, from the stroke under the pen to what is picked', async () => {
    const { page, comments } = await board()
    await pickTitle(page)
    const now = () =>
      page.evaluate(
        (parts) => parts.flatMap(([name, selector]) => (document.querySelector(selector!) ? [name] : [])),
        [
          ['names', NAMES],
          ['window', WINDOW],
          ['thread', THREAD],
          ['line', ASKS],
          ['mark', '[data-tool="mark"][aria-pressed="true"]'],
          ['picked', `${COLUMN}[data-right-column="element"]`],
        ],
      )
    const esc = async (...left: string[]) => {
      await press(page, 'Escape')
      await expect.poll(now, { message: `left: ${left.join(', ')}` }).toEqual(left)
    }

    /* Mark, over a thing that is picked */
    await press(page, 'm')
    expect(await now()).toEqual(['mark', 'picked'])
    const at = await onScreen(page, { x: 200, y: 400 })
    await stroke(page, at, { lift: false })
    await esc('mark', 'picked')
    await page.mouse.up()
    expect(await comments()).toHaveLength(1)
    await stroke(page, at)
    await page.waitForSelector(`${WINDOW} textarea:focus`)
    await page.keyboard.type('Warmer @')
    await page.waitForSelector(NAMES)
    await esc('window', 'mark', 'picked')
    await esc('mark', 'picked')
    await esc('picked')

    /* the line that asks, with its list */
    await press(page, '/')
    await page.waitForSelector(ASKS)
    await page.keyboard.type('@')
    await page.waitForSelector(`${ASKS} [data-ask-menu]`)
    await press(page, 'Escape')
    await page.waitForSelector(`${ASKS} [data-ask-menu]`, { hidden: true })
    expect(await now()).toEqual(['line', 'picked'])
    await esc('picked')

    /* a thread, with the tool and without */
    await page.click(pinOf('Too small'))
    await page.waitForSelector(THREAD)
    expect(await now()).toEqual(['thread', 'picked'])
    await esc('picked')
    await press(page, 'm')
    await page.click(pinOf('Too small'))
    await page.waitForSelector(THREAD)
    await esc('mark', 'picked')
    await esc('picked')
    await esc()
  })

  it('has one thing at a time beside an element: its line, or the thread of its pin', async () => {
    const { page } = await board()
    await pickTitle(page)
    await press(page, '/')
    await page.waitForSelector(ASKS)
    await page.keyboard.type('Bigger')
    await page.click(pinOf('Too small'))
    await page.waitForSelector(THREAD)
    await page.waitForSelector(ASKS, { hidden: true })
    const thread = await isClear(page, THREAD)
    /* what one sees of it is what the pointer finds */
    const { x, y } = centre(thread)
    expect(await page.evaluate((x, y, el) => !!document.elementFromPoint(x, y)?.closest(el), x, y, THREAD)).toBe(true)

    /* and back, from the bar, with the words that were not sent */
    await page.click(`${BAR} [data-ask]`)
    await page.waitForSelector(ASKS)
    await page.waitForSelector(THREAD, { hidden: true })
    expect(await page.$eval(`${ASKS} textarea`, (el) => (el as HTMLTextAreaElement).value)).toBe('Bigger')
    await press(page, 'Escape')

    /* the pin with the keyboard */
    await page.focus(pinOf('Too small'))
    await press(page, 'Enter')
    await page.waitForSelector(THREAD)
    expect(await page.$(ASKS)).toBeNull()
  })

  it('keeps the window whose words nobody has, and never brings it back on the line that asks', async () => {
    const { page } = await board()
    /* a browser whose room is full: it keeps no comment, so the window has to */
    await page.evaluate(() => {
      const { setItem } = Storage.prototype
      Storage.prototype.setItem = function (key, value) {
        if (key.startsWith('doop:comment:')) throw new DOMException('full', 'QuotaExceededError')
        setItem.call(this, key, value)
      }
    })
    await pickTitle(page)
    const wrong = `${WINDOW} [role="alert"]`
    let failed = 0
    await page.setRequestInterception(true)
    page.on('request', (request) => {
      if (request.method() !== 'GET' && /\/marks$/.test(new URL(request.url()).pathname)) {
        failed++
        return void request.abort('connectionrefused')
      }
      void request.continue()
    })
    await press(page, 'm')
    await stroke(page, await onScreen(page, { x: 200, y: 400 }))
    /* one asks before the server has failed to answer: the window waits for the line to close */
    await page.waitForSelector(`${WINDOW} textarea:focus`)
    await page.click(`${BAR} [data-ask]`)
    await page.waitForSelector(ASKS)
    await page.waitForSelector('[data-drawn-pin]')
    await page.keyboard.type('Warmer')
    await expect.poll(() => failed, { timeout: 8_000 }).toBeGreaterThan(0)
    await nextFrames(page)
    expect(await page.$(WINDOW)).toBeNull()
    expect(await page.$eval(`${ASKS} textarea`, (el) => (el as HTMLTextAreaElement).value)).toBe('Warmer')
    await press(page, 'Escape')
    await page.waitForSelector(wrong, { visible: true })

    /* and while it says so, no line opens */
    await page.click(`${BAR} [data-ask]`)
    await nextFrames(page)
    expect(await page.$(ASKS)).toBeNull()
    expect(await page.$(WINDOW)).not.toBeNull()
    await isClear(page, WINDOW)
  })

  /* ---- with sliders ---- */

  /** A picked frame with four sliders. Ben's comment is on the very thing that one of them moves. */
  async function sliderBoard() {
    const { id } = await send<Canvas>('/api/canvases', { name: 'Sliders' })
    await ann.client.patch(`/api/canvases/${id}`, { linkAccess: 'edit' })
    const size = { x: 0, y: 0, width: WIDTH, height: HEIGHT }
    const frame = await send<Frame>(`/api/canvases/${id}/frames`, { name: 'Things', ...size, html: fourThings() })
    await send<ElementComment>(`/api/frames/${frame.id}/comments`, { ...PLACE['--space'](), text: 'More room' }, ben)
    const page = await ann.visit(`/c/${id}?frame=${frame.id}`, SIZE, 'en', { 'doop:right-column': 'open' })
    page.setDefaultTimeout(10_000)
    await page.waitForSelector('[data-grip="--space"]')
    await page.waitForSelector(ROOM)
    await openSettings(page)
    const things = new PickedFrame(page, frame)
    const saved = async (variable: Thing) => {
      const { html } = (await (await ann.client.get(`/api/frames/${frame.id}`)).json()) as Frame
      const slider = readSliders(html).sliders.find((one) => one.variable === variable)
      return slider && { text: slider.text, isSet: slider.setBy !== null }
    }
    /** Take a square and go this far. */
    const pull = async (variable: Thing, by: { x: number; y: number }, { lift = true } = {}) => {
      const from = (await things.middle(variable))!
      await page.mouse.move(from.x, from.y)
      await page.mouse.down()
      await page.mouse.move(from.x + by.x, from.y + by.y, { steps: 6 })
      await nextFrames(page)
      if (lift) await page.mouse.up()
    }
    return { page, things, saved, pull, comments: () => commentsOf(id) }
  }
  async function undo(page: Page) {
    const mod = await page.evaluate(() => (/mac/i.test(navigator.platform) ? 'Meta' : 'Control'))
    await page.keyboard.down(mod)
    await page.keyboard.press('z')
    await page.keyboard.up(mod)
  }

  it('has a square over the pin at its place, near and far, and under it once the pin is open', async () => {
    const { page, things, saved, pull } = await sliderBoard()
    /** How many of the 49 pixels in the middle of the square have its colour. */
    const seen = async (colour: string) => {
      const { x, y } = (await things.middle('--space'))!
      const clip = { x: Math.round(x) - 3, y: Math.round(y) - 3, width: 7, height: 7 }
      return countOf(await screenPixels(page, clip), colour)
    }
    /* the agent's value is white, then it is Ann's */
    for (const [zoom, colour, by, value] of [
      [1, '#ffffff', 40, '40'],
      [0.25, '#ffff2d', -30, '25'],
    ] as const) {
      await things.look(zoom, { x: 420, y: 480 })
      await stillBox(page, ROOM)
      await expect.poll(() => seen(colour), { message: `the square at ${zoom}` }).toBe(49)
      /* pulled from its middle, which is the middle of the pin too */
      await pull('--space', { x: by, y: -by })
      await expect.poll(() => saved('--space')).toEqual({ text: value, isSet: true })
      expect(await page.$(THREAD)).toBeNull()

      /* the pin all round it opens, and is over the square */
      const { x, y } = (await things.middle('--space'))!
      await page.mouse.click(x + 9, y)
      await page.waitForSelector(THREAD)
      await expect.poll(() => seen('#ffff2d'), { message: `the open pin at ${zoom}` }).toBe(0)
      await isClear(page, THREAD)
      await press(page, 'Escape')
      await page.waitForSelector(THREAD, { hidden: true })
    }

    /* a press on another square puts the thread away, and pulls at once */
    await things.look(1, { x: 420, y: 480 })
    const { x, y } = (await things.middle('--space'))!
    await page.mouse.click(x + 9, y)
    await page.waitForSelector(THREAD)
    await pull('--water', { x: 0, y: -40 })
    await page.waitForSelector(THREAD, { hidden: true })
    await expect.poll(() => saved('--water')).toEqual({ text: '60', isSet: true })
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true)
  })

  it('draws over a square with the pen, and pulls it with Select', async () => {
    const { page, things, saved, comments, pull } = await sliderBoard()
    await things.look(1)
    const from = (await things.middle('--water'))!
    await press(page, 'm')
    await stroke(page, from)
    /* a second stroke may still join, so it is saved a moment after the pen is up */
    await page.waitForSelector(`${WINDOW} ::-p-text(Saved)`)
    expect(await comments()).toHaveLength(2)
    expect(await saved('--water')).toEqual({ text: LEFT_BY_AGENT['--water'], isSet: false })
    /* its window goes with a press on a square, as with any other press */
    await press(page, 'Escape', 'v')
    await pull('--water', { x: 0, y: -40 })
    await expect.poll(() => saved('--water')).toEqual({ text: '60', isSet: true })
    expect(await page.$(WINDOW)).toBeNull()
    expect(await comments()).toHaveLength(2)
  })

  it('gives back two sliders with two ⌘Z, and leaves the stroke made between them with its comment', async () => {
    const { page, things, saved, comments, pull } = await sliderBoard()
    await things.look(1)
    await pull('--water', { x: 0, y: -40 })
    await expect.poll(() => saved('--water')).toEqual({ text: '60', isSet: true })
    await press(page, 'm')
    await stroke(page, await things.onScreen({ x: 300, y: 200 }))
    await page.waitForSelector(`${WINDOW} textarea:focus`)
    await page.keyboard.type('Warmer')
    await page.waitForSelector(`${WINDOW} ::-p-text(Saved)`)
    await press(page, 'Enter', 'v')
    await pull('--space', { x: 40, y: -40 })
    await expect.poll(() => saved('--space')).toEqual({ text: '40', isSet: true })

    /* the server has a value before the page knows, and until then a ⌘Z may be lost */
    await page.waitForNetworkIdle()
    await undo(page)
    await expect.poll(() => saved('--space')).toEqual({ text: LEFT_BY_AGENT['--space'], isSet: false })
    expect(await saved('--water')).toEqual({ text: '60', isSet: true })
    await page.waitForNetworkIdle()
    await undo(page)
    await expect.poll(() => saved('--water')).toEqual({ text: LEFT_BY_AGENT['--water'], isSet: false })
    expect((await comments()).map((c) => c.text).sort()).toEqual(['More room', 'Warmer'])
    await page.waitForSelector(pinOf('Warmer'))
  })

  it('brings a deleted frame back with its pin, its square and who set it', async () => {
    const { page, things, saved, pull } = await sliderBoard()
    await things.look(1)
    await pull('--water', { x: 0, y: -40 })
    await expect.poll(() => saved('--water')).toEqual({ text: '60', isSet: true })
    await press(page, 'Backspace')
    await page.waitForSelector(ROOM, { hidden: true })
    expect(await page.$('[data-grip]')).toBeNull()
    await undo(page)
    await page.waitForSelector(ROOM)
    await page.waitForSelector('[data-grip="--water"][data-grip-who="you"]')
    await expect.poll(() => saved('--water')).toEqual({ text: '60', isSet: true })
  })

  it('puts a pulled slider back, then the field that asks for one, before the pen and what is picked', async () => {
    await rig.stub.connect(ann.client)
    const { page, things, saved, pull } = await sliderBoard()
    const FIELD = '[data-tune-field] input'
    const PEN = '[data-tool="mark"][aria-pressed="true"]'
    const PICKED_FRAME = `${COLUMN}[data-right-column="frame"]`
    await things.look(1)
    await pull('--water', { x: 0, y: -40 }, { lift: false })
    expect(await things.value('--water')).toBe('60')
    await press(page, 'Escape')
    await expect.poll(() => things.value('--water')).toBe(LEFT_BY_AGENT['--water'])
    await page.mouse.up()
    expect(await saved('--water')).toEqual({ text: LEFT_BY_AGENT['--water'], isSet: false })
    expect(await page.$(PICKED_FRAME)).not.toBeNull()

    await press(page, 'm')
    await page.locator('[data-tune-plus]').click()
    await page.waitForSelector(FIELD)
    await page.keyboard.type('birds')
    await press(page, 'Escape')
    await page.waitForSelector(FIELD, { hidden: true })
    expect(await page.$(PEN)).not.toBeNull()
    await press(page, 'Escape')
    await page.waitForSelector(PEN, { hidden: true })
    expect(await page.$(PICKED_FRAME)).not.toBeNull()
    await press(page, 'Escape')
    await page.waitForSelector(PICKED_FRAME, { hidden: true })
  })
})
