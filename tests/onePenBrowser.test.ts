import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { KeyInput, Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot.ts'
import type { Canvas, ElementComment, Frame } from '../shared/types.ts'
import { ASKS, BAR, LINE } from './barStackRig.ts'
import { nextFrames } from './browser.ts'
import { openSettings } from './doors.ts'
import { EditorRig, frameDrawn, type EditorPerson } from './editorRig.ts'
import { centre, holdJoining, onScreen, stillBox } from './pinRig.ts'

/* One tool to point and to draw (docs/DESIGN.md, "What one draws"), with the real pointer
   and keys over the real server: what each press leaves, on what, and that it picks
   nothing. Each person keeps one page open for the whole walk. What tells a click from a
   stroke: tests/tools.test.ts. What the window does: tests/markWindowBrowser.test.ts. */

const WINDOW = '[data-mark-window]'
const FIELD = `${WINDOW} textarea`
const MARK = `${BAR} [data-tool="mark"]`
const MARK_ON = `${MARK}[aria-pressed="true"]`
const HOW = `${LINE} [data-tool-how]`
const FIRST = 'Click a thing, or draw on it.'
const SAVED = 'It is saved. Draw the next one, or stop here.'

const HTML = `<body style="margin:0;background:#fff;font:16px/20px Arial">
  <h1 data-doop-id="title1" style="position:absolute;margin:0;left:40px;top:40px;width:300px;height:60px">Hero</h1>
  <button data-doop-id="door01" style="position:absolute;left:40px;top:140px;width:120px;height:40px" data-doop-on="click" data-doop-action="navigate">Start</button>
  <video data-doop-id="film01" controls style="position:absolute;left:40px;top:220px;width:200px;height:100px;background:#ddd"></video>
  <div data-doop-id="out001" style="position:absolute;left:500px;top:300px;width:300px;height:80px;background:#ddd">Out</div></body>`
const PLAIN = '<body style="margin:0;background:#fff"></body>'

const FRAMES = {
  landing: { name: 'Landing', x: 0, y: 0, width: 600, height: 400, html: HTML },
  held: { name: 'Held', x: 700, y: 0, width: 300, height: 200, html: PLAIN, locked: true },
  under: { name: 'Under', x: 700, y: 300, width: 200, height: 150, html: PLAIN },
  over: { name: 'Over', x: 800, y: 350, width: 200, height: 150, html: PLAIN },
  turned: { name: 'Turned', x: 60, y: 480, width: 200, height: 120, html: PLAIN, rotation: 20 },
  thin: { name: 'A name far longer than its frame', x: 400, y: 480, width: 60, height: 120, html: PLAIN },
  /* nothing in it yet: there is no document to ask */
  empty: { name: 'Empty', x: 520, y: 480, width: 120, height: 120, html: '' },
}
type Name = keyof typeof FRAMES

describe.skipIf(!findBrowserPath())('one tool to click and to draw', { timeout: 90_000 }, () => {
  let rig: EditorRig
  let ann: EditorPerson
  let ben: EditorPerson

  beforeAll(async () => {
    rig = await EditorRig.start()
    ann = await rig.signUp('one-ann@test.dev', 'Ann')
    ben = await rig.signUp('one-ben@test.dev', 'Ben')
  }, 120_000)
  afterEach(() => rig.closePages())
  afterAll(() => rig?.stop())

  async function board(linkAccess: 'view' | 'comment') {
    const send = async <T>(path: string, body: object) => (await (await ann.client.post(path, body)).json()) as T
    const { id } = await send<Canvas>('/api/canvases', { name: 'One tool' })
    const ids = {} as Record<Name, string>
    for (const [name, frame] of Object.entries(FRAMES))
      ids[name as Name] = (await send<Frame>(`/api/canvases/${id}/frames`, frame)).id
    await ann.client.patch(`/api/canvases/${id}`, { linkAccess })
    const comments = async () => {
      const room = await ann.client.room(id)
      room.close()
      return (room.messages.find((m) => m.type === 'init') as unknown as { comments: ElementComment[] }).comments
    }
    return { id, ids, comments }
  }

  async function open(who: EditorPerson, id: string, viewport = { width: 1440, height: 900 }) {
    const page = await who.open(id, viewport)
    await frameDrawn(page, 'Landing')
    page.setDefaultTimeout(8_000)
    return page
  }
  const press = async (page: Page, key: KeyInput) => {
    await page.keyboard.press(key)
    await nextFrames(page)
  }
  const toolOn = (page: Page) =>
    page.$eval(`${BAR} [data-tool][aria-pressed="true"]`, (el) => (el as HTMLElement).dataset.tool)
  const isTyping = (page: Page) =>
    page.waitForFunction((field) => document.activeElement === document.querySelector(field), {}, FIELD)
  const closed = (page: Page) => page.waitForSelector(WINDOW, { hidden: true })
  const how = (page: Page) => page.$eval(HOW, (el) => el.textContent)
  /** What is picked, and what each column shows. */
  const picked = (page: Page) =>
    page.evaluate(() => ({
      frames: document.querySelectorAll('[data-frame-selection]').length,
      rows: [...document.querySelectorAll('[data-layers-panel] [aria-selected="true"]')].map((el) => el.textContent),
      right: document.querySelector('[data-right-column]')?.getAttribute('data-right-column') ?? null,
    }))

  it.each(['an editor', 'somebody who can only comment'])('leaves what each press means, for %s', async (who) => {
    const { id, ids, comments } = await board('comment')
    const page = await open(who === 'an editor' ? ann : ben, id)
    const at = (name: Name, x: number, y: number) => onScreen(page, { x: FRAMES[name].x + x, y: FRAMES[name].y + y })
    const nameOf = async (name: Name) => {
      const box = (await (await page.$(`[data-frame-title="${ids[name]}"]`))!.boundingBox())!
      /* a turned name leans in its upright box: its middle is on it */
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    }
    if (who === 'an editor') {
      await openSettings(page)
      /* its small bar, over it, keeps its own presses: it lies on nothing that is clicked below */
      const out = await at('landing', 540, 360)
      await page.mouse.click(out.x, out.y)
      await page.waitForSelector('[data-element-size]')
    }
    const before = await picked(page)

    /* either key takes the tool, and the pointer is the pencil over the frames */
    await press(page, 'c')
    expect(await toolOn(page)).toBe('mark')
    await press(page, 'v')
    await press(page, 'm')
    await page.waitForSelector(MARK_ON)
    for (const over of ['.stage', '[data-frame-surface]', '[data-frame-title]'])
      expect(await page.$eval(over, (el) => getComputedStyle(el).cursor)).toMatch(/^url\(.+\) 2 39, crosshair$/)
    expect(await how(page)).toBe(FIRST)

    /* the point of the page, and what the comment is on */
    const clicks: [string, () => Promise<{ x: number; y: number }>, object][] = [
      ['a thing', () => at('landing', 300, 80), { frameId: ids.landing, elementId: 'title1' }],
      ['a link of a prototype', () => at('landing', 60, 170), { frameId: ids.landing, elementId: 'door01' }],
      ['a video', () => at('landing', 140, 250), { frameId: ids.landing, elementId: 'film01' }],
      ['a thing half out', () => at('landing', 560, 340), { frameId: ids.landing, elementId: 'out001' }],
      ['the ground', () => at('landing', 450, 200), { frameId: ids.landing, x: 450, y: 200 }],
      ['the name', () => nameOf('landing'), { frameId: ids.landing, x: 12, y: 12 }],
      ['a locked frame', () => at('held', 150, 100), { frameId: ids.held, x: 150, y: 100 }],
      ['the name of a locked frame', () => nameOf('held'), { frameId: ids.held, x: 12, y: 12 }],
      ['the frame on top', () => at('under', 150, 100), { frameId: ids.over, x: 50, y: 50 }],
      ['a turned frame', () => at('turned', 100, 60), { frameId: ids.turned, x: 100, y: 60 }],
      ['the name of a turned frame', () => nameOf('turned'), { frameId: ids.turned, x: 12, y: 12 }],
      ['a name longer than its frame', () => nameOf('thin'), { frameId: ids.thin, x: 12, y: 12 }],
      ['a frame with no document', () => at('empty', 60, 60), { frameId: ids.empty, x: 60, y: 60 }],
      ['the canvas', () => at('landing', 650, 440), { x: 650, y: 440 }],
    ]
    for (const [what, where, on] of clicks) {
      const { x, y } = await where()
      await page.mouse.click(x, y)
      await isTyping(page)
      await page.keyboard.type(what)
      expect(await picked(page), what).toEqual(before)
      /* the first sentence, until the server has the words */
      if (what === 'a thing') {
        expect(await how(page)).toBe(FIRST)
        await page.waitForFunction((el, said) => document.querySelector(el)?.textContent === said, {}, HOW, SAVED)
      }
      await press(page, 'Enter')
      await closed(page)
      expect(await picked(page), `${what}, once its window is closed`).toEqual(before)
      await expect.poll(async () => (await comments()).some(({ text }) => text === what), { message: what }).toBe(true)
      const comment = (await comments()).find(({ text }) => text === what)!
      expect(comment, what).toMatchObject(
        'x' in on && 'y' in on
          ? { ...on, x: expect.closeTo(on.x as number, -0.5), y: expect.closeTo(on.y as number, -0.5) }
          : on,
      )
      expect(!!comment.frameId, what).toBe('frameId' in on)
      if (!('elementId' in on)) expect(comment.elementId, what).toBeUndefined()
      expect(comment.ink, what).toBeUndefined()
    }

    /* a click where nothing is said leaves nothing, and the next one opens its own window */
    const [here, there] = [await at('landing', 420, 60), await at('turned', 30, 100)]
    await page.mouse.click(here.x, here.y)
    await isTyping(page)
    const first = await page.$eval(WINDOW, (el) => el.getBoundingClientRect().x)
    await page.mouse.click(there.x, there.y)
    await page.waitForFunction(
      (el, x) => Math.abs((document.querySelector(el)?.getBoundingClientRect().x ?? x) - x) > 5,
      {},
      WINDOW,
      first,
    )
    await press(page, 'Escape')
    await closed(page)
    expect(await comments()).toHaveLength(clicks.length)

    /* what draws goes 4px away, also when it comes back; an "i" and its dot are one drawing */
    const draw = async (from: { x: number; y: number }, reach: number, back = 0) => {
      await page.mouse.move(from.x, from.y)
      await page.mouse.down()
      await page.mouse.move(from.x, from.y + reach, { steps: 4 })
      if (back) await page.mouse.move(from.x, from.y + reach - back, { steps: 4 })
      await page.mouse.up()
    }
    const drawings = async () => (await comments()).filter(({ ink }) => ink)
    const stem = await at('landing', 420, 80)
    const release = await holdJoining(page)
    await draw(stem, 40)
    await isTyping(page)
    await page.mouse.click(stem.x, stem.y - 20)
    await page.waitForFunction(() => document.querySelectorAll('[data-ink] path').length === 2)
    await release()
    await expect.poll(drawings, { timeout: 8_000 }).toHaveLength(1)
    const [letter] = await drawings()
    expect(letter!.ink!.strokes.map(({ kind, points }) => [kind, points.length > 1])).toEqual([
      ['pen', true],
      ['pen', false],
    ])
    await page.waitForFunction((el, said) => document.querySelector(el)?.textContent === said, {}, HOW, SAVED)
    await press(page, 'Escape')
    await closed(page)
    await draw(await at('held', 60, 60), 12, 12)
    await isTyping(page)
    await expect.poll(drawings, { timeout: 8_000 }).toHaveLength(2)
    expect(await picked(page)).toEqual(before)

    /* Escape: the stroke under the pen, the window, then the tool */
    await press(page, 'Escape')
    await closed(page)
    const free = await at('landing', 420, 200)
    await draw(free, 30)
    await isTyping(page)
    await page.mouse.move(free.x + 40, free.y)
    await page.mouse.down()
    await page.mouse.move(free.x + 80, free.y + 20, { steps: 4 })
    await press(page, 'Escape')
    await page.mouse.up()
    expect([await toolOn(page), !!(await page.$(WINDOW))]).toEqual(['mark', true])
    await press(page, 'Escape')
    await closed(page)
    expect(await toolOn(page)).toBe('mark')
    await press(page, 'Escape')
    expect(await toolOn(page)).toBe('select')
    await expect.poll(drawings, { timeout: 8_000 }).toHaveLength(3)
    expect(await comments()).toHaveLength(clicks.length + 3)
    expect(await picked(page)).toEqual(before)
  })

  /* ---- several things in one comment ---- */

  const LINES = '[data-about-line="thing"]'
  const PIN = '[data-comment-pin], [data-click-pin]'
  /** Where each thing of the open comment has its line, on the canvas, from the left. */
  const linesOn = async (page: Page, count: number) => {
    await page.waitForFunction((el, n) => document.querySelectorAll(el).length === n, {}, LINES, count)
    await nextFrames(page)
    const zero = await onScreen(page, { x: 0, y: 0 })
    const zoom = (await onScreen(page, { x: 100, y: 0 })).x - zero.x
    const boxes = await page.$$eval(LINES, (all) => all.map((el) => el.getBoundingClientRect().toJSON() as DOMRect))
    return boxes
      .map(({ x, y, width }) => [x - zero.x, y - zero.y, width].map((n) => Math.round((n * 100) / zoom)))
      .sort(([a = 0, b = 0], [c = 0, d = 0]) => b - d || a - c)
  }
  const heading = (page: Page) => page.$eval(`${WINDOW} [data-thing-line]`, (el) => (el as HTMLElement).innerText)
  const headIs = (page: Page, words: RegExp) => expect.poll(() => heading(page), { timeout: 8_000 }).toMatch(words)
  const shiftClick = async (page: Page, { x, y }: { x: number; y: number }) => {
    await page.keyboard.down('Shift')
    await page.mouse.click(x, y)
    await page.keyboard.up('Shift')
    await nextFrames(page)
  }
  /** The point of the canvas under the middle of the only pin. */
  const pinSpot = async (page: Page) => {
    const [at, zero, far] = [
      centre(await stillBox(page, PIN)),
      await onScreen(page, { x: 0, y: 0 }),
      await onScreen(page, { x: 100, y: 0 }),
    ]
    const zoom = (far.x - zero.x) / 100
    return [Math.round((at.x - zero.x) / zoom), Math.round((at.y - zero.y) / zoom)]
  }
  /** A click and a pin are on whole pixels of the screen, so a little beside on the canvas. */
  const pinIsAt = (page: Page, wanted: number[]) =>
    expect
      .poll(async () => (await pinSpot(page)).map((n, i) => (Math.abs(n - wanted[i]!) <= 3 ? wanted[i] : n)), {
        timeout: 8_000,
      })
      .toEqual(wanted)
  const TITLE = [40, 40, 300]
  const DOOR = [40, 140, 120]
  const FILM = [40, 220, 200]

  it('adds a thing to the comment one writes with Shift and a click, and takes it out with another', async () => {
    const { id, ids, comments } = await board('comment')
    const page = await open(ann, id)
    const other = await open(ben, id)
    const at = (name: Name, x: number, y: number) => onScreen(page, { x: FRAMES[name].x + x, y: FRAMES[name].y + y })
    await press(page, 'm')

    /* with no window open it is a plain click */
    await shiftClick(page, await at('landing', 60, 150))
    await isTyping(page)
    expect(await linesOn(page, 1)).toEqual([DOOR])
    /* before its first word nothing is on the server, and the window, its field and its words stay */
    await shiftClick(page, await at('landing', 330, 90))
    expect(await linesOn(page, 2)).toEqual([TITLE, DOOR])
    expect(await heading(page)).toMatch(/^2 things\s+one comment for both$/)
    await pinIsAt(page, [330, 90])
    expect(await comments()).toEqual([])
    await isTyping(page)
    await page.keyboard.type('Same size')
    await expect.poll(comments, { timeout: 8_000 }).toMatchObject([{ text: 'Same size', elementId: 'title1' }])
    expect((await comments())[0]!.targets!.map(({ elementId }) => elementId)).toEqual(['door01', 'title1'])
    await other.waitForSelector(PIN)
    await pinIsAt(other, [330, 90])

    /* once it is saved: one more, seen by another person without a reload, then out again */
    await shiftClick(page, await at('landing', 140, 250))
    expect(await linesOn(page, 3)).toEqual([TITLE, DOOR, FILM])
    await headIs(page, /^3 things\s+one comment for all$/)
    await pinIsAt(other, [140, 250])
    /* on the same point, where its pin is now */
    await shiftClick(page, await at('landing', 140, 250))
    expect(await linesOn(page, 2)).toEqual([TITLE, DOOR])
    await pinIsAt(other, [330, 90])
    await shiftClick(page, await at('landing', 60, 60))
    expect(await linesOn(page, 1)).toEqual([DOOR])
    await headIs(page, /^Start/)
    /* the last one stays */
    await shiftClick(page, await at('landing', 60, 170))
    expect(await linesOn(page, 1)).toEqual([DOOR])
    await isTyping(page)
    expect(await page.$eval(FIELD, (el) => (el as HTMLTextAreaElement).value)).toBe('Same size')
    await expect.poll(async () => (await comments())[0]!.targets, { timeout: 8_000 }).toHaveLength(1)
    expect(await comments()).toMatchObject([{ elementId: 'door01', text: 'Same size' }])

    /* on another frame and on the canvas it is a plain click: one more comment, on that */
    for (const [where, on] of [
      [await at('turned', 100, 60), ids.turned],
      [await at('landing', 650, 440), undefined],
    ] as const) {
      const before = (await comments()).length
      await shiftClick(page, where)
      await page.waitForFunction((el) => document.querySelector<HTMLTextAreaElement>(el)?.value === '', {}, FIELD)
      await page.keyboard.type(`On ${on ?? 'the canvas'}`)
      await expect.poll(comments, { timeout: 8_000 }).toHaveLength(before + 1)
      expect((await comments()).find(({ text }) => text === `On ${on ?? 'the canvas'}`)?.frameId).toBe(on)
    }
    await press(page, 'Enter')
    await closed(page)
    const first = (await comments()).find(({ text }) => text === 'Same size')!
    expect(first.targets).toHaveLength(1)

    /* no word at the end: nothing is left anywhere. */
    await page.mouse.click(...(Object.values(await at('landing', 140, 250)) as [number, number]))
    await isTyping(page)
    await shiftClick(page, await at('landing', 330, 90))
    await linesOn(page, 2)
    await press(page, 'Escape')
    await closed(page)
    expect(await page.$$(PIN)).toHaveLength(3)
    expect(await comments()).toHaveLength(3)
  })

  it('takes a thing that is under its own window, which is out of the way of a pointer with Shift, and never of a capital letter', async () => {
    const { id, comments } = await board('comment')
    const button = (left: number, words: string) =>
      `<button style="position:absolute;left:${left}px;top:40px;width:120px;height:40px">${words}</button>`
    const html = `<body style="margin:0;background:#fff">${button(40, 'Start')}${button(180, 'Tour')}</body>`
    await ann.client.post(`/api/canvases/${id}/frames`, { ...FRAMES.landing, name: 'Pair', y: 700, html })
    const page = await open(ann, id)
    const at = (x: number, y: number) => onScreen(page, { x, y: 700 + y })
    const isOver = (p: { x: number; y: number }) =>
      page.evaluate((w, x, y) => !!document.elementFromPoint(x, y)?.closest(w), WINDOW, p.x, p.y)
    const isSeen = () => page.$eval(WINDOW, (el) => el.checkVisibility({ opacityProperty: true }))
    await press(page, 'm')
    const [start, tour] = [await at(60, 60), await at(240, 60)]
    await page.mouse.click(start.x, start.y)
    await isTyping(page)
    expect(await isOver(tour)).toBe(true)
    await page.keyboard.down('Shift')
    await page.mouse.move(tour.x, tour.y)
    expect([await isOver(tour), await isSeen()]).toEqual([false, false])
    await page.mouse.click(tour.x, tour.y)
    await linesOn(page, 2)
    await page.keyboard.up('Shift')
    expect(await isSeen()).toBe(true)
    /* it never lost the keyboard */
    await page.keyboard.type('Same')
    await page.keyboard.press('ArrowLeft')
    await page.keyboard.press('ArrowLeft')
    await expect.poll(async () => (await comments())[0]?.targets, { timeout: 8_000 }).toHaveLength(2)
    /* the pointer at rest over the name in its head: Shift alone is a capital, and it does not blink */
    const line = (await (await page.$(`${WINDOW} [data-thing-line]`))!.boundingBox())!
    const rest = { x: line.x + 10, y: line.y + line.height / 2 }
    await page.mouse.move(rest.x, rest.y)
    await page.evaluate((w) => {
      const seen = { blinks: 0 }
      new MutationObserver(() => seen.blinks++).observe(document.querySelector(w)!, { attributeFilter: ['data-aside'] })
      Object.assign(window, { seen })
    }, WINDOW)
    await page.keyboard.down('Shift')
    await page.keyboard.type('L')
    await nextFrames(page)
    expect(await isSeen()).toBe(true)
    expect(await page.evaluate(() => (window as unknown as { seen: { blinks: number } }).seen.blinks)).toBe(0)
    /* pressed there without a move, it goes to what is under it, here a thing or the ground */
    const before = (await page.$$('[data-about-line]')).length
    await page.mouse.down()
    await page.mouse.up()
    await page.waitForFunction((n) => document.querySelectorAll('[data-about-line]').length !== n, {}, before)
    await page.keyboard.up('Shift')
    expect(await isSeen()).toBe(true)
    /* the cursor is where it was, between two letters */
    await page.keyboard.type('x')
    const words = () => page.$eval(FIELD, (el) => (el as HTMLTextAreaElement).value)
    expect(await words()).toBe('SaLxme')
    const count = (await page.$$('[data-about-line]')).length
    /* over its words Shift is for the text: they are picked, and nothing is added */
    const field = (await (await page.$(FIELD))!.boundingBox())!
    await page.mouse.click(field.x + 4, field.y + field.height / 2)
    await page.keyboard.down('Shift')
    await page.mouse.click(field.x + field.width - 20, field.y + field.height / 2)
    await page.keyboard.up('Shift')
    expect(
      await page.$eval(FIELD, (el) => {
        const { selectionStart, selectionEnd } = el as HTMLTextAreaElement
        return [selectionStart, selectionEnd]
      }),
    ).toEqual([0, 6])
    expect(await page.$$('[data-about-line]')).toHaveLength(count)
  })

  it('adds to what one drew at once, keeps the pin at the ink, says when it has twelve, and keeps them without a network', async () => {
    const { id, comments } = await board('comment')
    const rows = Array.from(
      { length: 14 },
      (_, i) =>
        `<button style="position:absolute;left:20px;top:${10 + 27 * i}px;width:100px;height:20px">B${i}</button>`,
    )
    const html = `<body style="margin:0;background:#fff">${rows.join('')}</body>`
    const many = await (
      await ann.client.post(`/api/canvases/${id}/frames`, { ...FRAMES.landing, name: 'Many', x: 0, y: 700, html })
    ).json()
    const page = await open(ann, id)
    await page.click(`[data-layer-row="${String((many as Frame).id)}"]`).catch(() => {})
    const button = (i: number) => onScreen(page, { x: 60, y: 700 + 20 + 27 * i })
    await press(page, 'm')
    const [from, to] = [await button(0), await onScreen(page, { x: 200, y: 720 })]
    await page.mouse.move(from.x - 45, from.y)
    await page.mouse.down()
    await page.mouse.move(to.x, to.y, { steps: 6 })
    await page.mouse.up()
    await isTyping(page)
    await expect.poll(comments, { timeout: 8_000 }).toHaveLength(1)
    const [drawn] = await comments()
    const spot = await pinSpot(page)
    await shiftClick(page, await button(1))
    await linesOn(page, 2)
    /* at once, with no word */
    await expect.poll(async () => (await comments())[0]!.targets, { timeout: 8_000 }).toHaveLength(2)
    const [both] = await comments()
    expect(both).toMatchObject({ text: '', ink: { strokes: drawn!.ink!.strokes } })
    expect(both!.targets!.every(({ elementId }) => !!elementId)).toBe(true)
    expect(await pinSpot(page)).toEqual(spot)
    for (let i = 2; i < 12; i++) await shiftClick(page, await button(i))
    await linesOn(page, 12)
    await headIs(page, /one comment for all$/)
    await shiftClick(page, await button(12))
    const foot = () => page.$eval('#mark-window-foot', (el) => (el as HTMLElement).innerText)
    await expect.poll(foot, { timeout: 8_000 }).toContain('Twelve things at most.')
    expect(await page.$$(LINES)).toHaveLength(12)
    await expect.poll(async () => (await comments())[0]!.targets, { timeout: 8_000 }).toHaveLength(12)

    /* what is taken out without a network waits in this browser, also over a reload */
    await page.setOfflineMode(true)
    await shiftClick(page, await button(11))
    await linesOn(page, 11)
    expect(await foot()).not.toContain('Twelve')
    await expect.poll(foot, { timeout: 8_000 }).toContain('Saved on this computer')
    expect((await comments())[0]!.targets).toHaveLength(12)
    await page.setOfflineMode(false)
    await page.reload()
    await expect.poll(async () => (await comments())[0]!.targets, { timeout: 15_000 }).toHaveLength(11)
    expect(await comments()).toHaveLength(1)
  })

  it('leaves a press alone that moves the canvas or is for something else', async () => {
    const { id, comments } = await board('comment')
    const page = await open(ann, id)
    await press(page, 'm')
    const spot = await onScreen(page, { x: 450, y: 200 })
    await page.mouse.click(spot.x, spot.y, { button: 'middle' })
    await page.mouse.click(spot.x, spot.y, { button: 'right' })
    await page.waitForSelector('[role="menu"]')
    await press(page, 'Escape')
    await page.waitForSelector('[role="menu"]', { hidden: true })
    await page.keyboard.down('Space')
    await page.mouse.click(spot.x, spot.y)
    await page.keyboard.up('Space')
    /* a second finger while the first one stands still: neither is a dot, nor a click */
    const first = await page.touchscreen.touchStart(spot.x, spot.y)
    const second = await page.touchscreen.touchStart(spot.x + 60, spot.y)
    await second.end()
    await first.end()
    await page.click(`${BAR} [data-tool="mark"]`)
    await page.click(HOW)
    /* longer than a frame has to say what is there */
    await new Promise((done) => setTimeout(done, 1_200))
    expect(await toolOn(page)).toBe('mark')
    /* the line lets the pointer through: that last click is the one of the page under it */
    await press(page, 'Escape')
    await closed(page)
    expect(await comments()).toEqual([])
  })

  it('is on a phone a tap that clicks and a finger that draws', async () => {
    const { id, ids, comments } = await board('comment')
    const page = await open(ann, id, { width: 390, height: 844 })
    expect(await page.$$eval(`${BAR} [data-tool]`, (all) => all.map((el) => (el as HTMLElement).dataset.tool))).toEqual(
      ['select', 'hand', 'mark', 'frame', 'rectangle', 'circle', 'text'],
    )
    await page.click(MARK)
    await page.waitForSelector(MARK_ON)
    const box = (await (await page.$(`[data-frame-title="${ids.landing}"] ~ [data-frame-surface]`))!.boundingBox())!
    const spot = { x: box.x + box.width * 0.75, y: box.y + box.height * 0.4 }
    /* 6px away is still a tap */
    const tap = await page.touchscreen.touchStart(spot.x, spot.y)
    await tap.move(spot.x + 6, spot.y)
    await tap.end()
    /* the window is the foot, and the keyboard comes when one touches the field */
    await page.waitForSelector(`[data-phone-foot] ${FIELD}`, { visible: true })
    expect(await page.$eval(FIELD, (el) => el === document.activeElement)).toBe(false)
    await page.click(FIELD)
    await page.keyboard.type('Tapped')
    await expect.poll(comments, { timeout: 8_000 }).toMatchObject([{ text: 'Tapped', frameId: ids.landing }])
    await press(page, 'Escape')
    await closed(page)
    const finger = await page.touchscreen.touchStart(spot.x - 60, spot.y)
    for (let i = 1; i <= 4; i++) await finger.move(spot.x - 60 + 12 * i, spot.y)
    await finger.end()
    await page.waitForSelector(WINDOW)
    await expect.poll(async () => (await comments()).filter(({ ink }) => ink), { timeout: 8_000 }).toHaveLength(1)
  })

  it('keeps Comment over a thing that is picked, and asks beside it with Ask, which leaves no comment', async () => {
    const { id, comments } = await board('comment')
    const small = (words: string) => `::-p-xpath(//*[@data-comment-ui]//button[contains(., "${words}")])`
    const pickTitle = async (page: Page, at = { x: 200, y: 70 }) => {
      const { x, y } = await onScreen(page, at)
      await page.mouse.click(x, y)
      await nextFrames(page)
      /* the first click may only pick the frame */
      if (!(await page.waitForSelector(small('Ask'), { timeout: 2_000 }).catch(() => null)))
        await page.mouse.click(x, y)
      return page.waitForSelector(small('Ask'))
    }
    const page = await open(ann, id)
    await pickTitle(page)
    await page.locator('[data-element-bar] button[aria-label="Comment"]').click()
    await isTyping(page)
    await page.keyboard.type('Bigger')
    await press(page, 'Enter')
    await closed(page)
    await expect.poll(comments, { timeout: 8_000 }).toMatchObject([{ text: 'Bigger', elementId: 'title1' }])

    /* beside the pin, which lies where one clicked and opens its thread */
    await (await pickTitle(page, { x: 300, y: 70 }))!.click()
    await page.waitForSelector(`${ASKS} textarea`)
    expect(await page.$eval(`${ASKS} [data-ask-beside-tag]`, (el) => el.textContent)).toBe('Hero')
    expect(await page.$(WINDOW)).toBeNull()

    const phone = await open(ann, id, { width: 900, height: 800 })
    /* beside the pin again */
    await (await pickTitle(phone, { x: 300, y: 70 }))!.click()
    await phone.waitForFunction(() => !!document.activeElement?.closest('[data-ask-field]'))
    expect(await phone.$(ASKS)).toBeNull()
    expect(await comments()).toHaveLength(1)
  })

  it('is neither for somebody who can only look nor for a guest, whose M and C do nothing', async () => {
    const { id, comments } = await board('view')
    for (const who of [ben, await rig.guest()]) {
      const page = await open(who, id)
      const before = await toolOn(page)
      expect(await page.$(MARK)).toBeNull()
      for (const key of ['m', 'c'] as const) {
        await press(page, key)
        expect(await toolOn(page)).toBe(before)
      }
      const { x, y } = await onScreen(page, { x: 450, y: 200 })
      await page.mouse.click(x, y)
      await nextFrames(page)
      expect(await page.$(WINDOW)).toBeNull()
    }
    expect(await comments()).toEqual([])
  })
})
