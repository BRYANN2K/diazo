import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Page, TouchHandle } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot.ts'
import type { InkPoint } from '../shared/reviewInk.ts'
import type { Canvas, ElementComment, Frame } from '../shared/types.ts'
import { nextFrames } from './browser.ts'
import { EditorRig, type EditorPerson } from './editorRig.ts'
import { hear, installEar, listens } from './fakeEar.ts'
import { inkBoxes, onScreen } from './pinRig.ts'

/* Mark on a phone, with real fingers over the real server: the head and the foot, one finger
   and two, a frame shown as a picture, the keyboard, the pins, a thread and the list. Each
   person keeps one page open for their whole walk. The microphone: tests/useDictation.test.tsx. */

const HEAD = '[data-phone-head]'
const FOOT = '[data-phone-foot]'
const HINT = '[data-phone-hint]'
const WINDOW = `${FOOT} [data-mark-window]`
const FIELD = `${WINDOW} textarea`
const THREAD = `${FOOT} [data-comment-popover]`
const LIST = '[data-ask-view="comments"]'
const AGENTS = '[data-ask-page]'
const STRIP = '[data-ask-strip]'

/** Where the one thing of a frame stands. */
const PLACED = 'style="position:absolute;margin:0;left:90px;top:120px;width:120px;height:60px"'
/** Four frames of one size: a phone keeps three of them alive. */
const PAGE = `<body style="margin:0;background:#fff;font:16px/20px Arial">
  <button data-doop-id="buy" ${PLACED}>Buy</button></body>`
const FRAMES = ['One', 'Two', 'Three', 'Four'].map((name, i) => ({
  name,
  x: (i % 2) * 320,
  y: Math.floor(i / 2) * 320,
  width: 300,
  height: 300,
  html: PAGE,
}))

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))
/** Past the time in which one more stroke joins. */
const pause = () => sleep(1_600)
const poll = <T>(read: () => T) => expect.poll(read, { timeout: 8_000 })

/** Before the page loads: a keyboard that the test brings up, and frames that can be kept
 *  from answering. */
const rig153 = (page: Page) =>
  page.evaluateOnNewDocument(() => {
    let covered = 0
    const seen = Object.assign(new EventTarget(), { offsetTop: 0, offsetLeft: 0, scale: 1 })
    Object.defineProperties(seen, {
      height: { get: () => window.innerHeight - covered },
      width: { get: () => window.innerWidth },
    })
    Object.defineProperty(window, 'visualViewport', { configurable: true, get: () => seen })
    const held: MessageEvent[] = []
    let holding = false
    /* first to listen: what is held, the app never hears */
    window.addEventListener('message', (e) => {
      if (!holding || !e.source || e.source === window) return
      held.push(e)
      e.stopImmediatePropagation()
    })
    Object.assign(window, {
      keyboard(px: number) {
        covered = px
        seen.dispatchEvent(new Event('resize'))
      },
      hold() {
        holding = true
      },
      answer() {
        holding = false
        for (const e of held.splice(0)) {
          window.dispatchEvent(new MessageEvent('message', { data: e.data, source: e.source, origin: e.origin }))
        }
      },
    })
  })
type Rigged = { keyboard(px: number): void; hold(): void; answer(): void }
const keyboard = async (page: Page, px: number) => {
  await page.evaluate((px) => (window as unknown as Rigged).keyboard(px), px)
  await nextFrames(page)
}
const hold = (page: Page) => page.evaluate(() => (window as unknown as Rigged).hold())
const answer = (page: Page) => page.evaluate(() => (window as unknown as Rigged).answer())

const boxOf = (page: Page, selector: string) =>
  page.$eval(selector, (el) => {
    const { x, y, width, height, bottom, right } = el.getBoundingClientRect()
    return { x, y, width, height, bottom, right }
  })
const textOf = (page: Page, selector: string) => page.$eval(selector, (el) => (el as HTMLElement).innerText)
const shows = (page: Page, selector: string) =>
  page.$$eval(selector, (all) => all.some((el) => el.checkVisibility({ visibilityProperty: true })))
const zoomOf = (page: Page) =>
  page.$eval('.world', (el) => Number((el as HTMLElement).style.getPropertyValue('--zoom')))
const origin = (page: Page) => onScreen(page, { x: 0, y: 0 })

/** The page at rest: nothing of it has moved for a moment. */
async function still(page: Page) {
  let last = ''
  for (let i = 0; i < 100; i++) {
    const now = JSON.stringify(await origin(page))
    if (now === last) return
    last = now
    await sleep(120)
  }
  throw new Error('the page never stood still')
}

async function down(page: Page, at: InkPoint): Promise<TouchHandle> {
  return page.touchscreen.touchStart(at.x, at.y)
}
/** One finger draws through these points of the screen. */
async function finger(page: Page, points: InkPoint[]) {
  const [first, ...rest] = points
  const touch = await down(page, first!)
  for (const { x, y } of rest) await touch.move(x, y)
  await touch.end()
  await nextFrames(page)
}
/** A ring round a point of the screen, 60px wide. */
const ring = ({ x, y }: InkPoint, r = 30): InkPoint[] =>
  Array.from({ length: 13 }, (_, i) => ({ x: x + r * Math.cos(i / 1.9), y: y + r * Math.sin(i / 1.9) }))
const tap = (page: Page, at: InkPoint) => finger(page, [at])
/** The button of a frame, where it is on the screen now. */
const buy = async (page: Page, name: string) => {
  await still(page)
  const { x, y } = FRAMES.find((f) => f.name === name)!
  return onScreen(page, { x: x + 150, y: y + 150 })
}
/** The frame that has no document: a picture stands for it. */
const picture = (page: Page) =>
  page.evaluate(
    (names) => names.find((name) => !document.querySelector(`[data-frame-surface] iframe[title="${name}"]`))!,
    FRAMES.map((f) => f.name),
  )
/** The frames that have a document once the page is at rest. At 320px the whole page is so small
 *  that each frame is under the 96px of a live one: all of them are pictures. Three of them have
 *  a document for a moment before that, while the page finds its zoom. */
const atRest = (page: Page, width: number) =>
  page.waitForFunction(
    (count) => document.querySelectorAll('[data-frame-surface] iframe').length === count,
    { timeout: 20_000 },
    width < 390 ? 0 : 3,
  )

/** Types in the field of the window, which takes the keyboard when it is touched. */
async function words(page: Page, typed: string) {
  await page.tap(FIELD)
  await page.keyboard.type(typed)
}

/** What floats over the page and is neither the head, the foot nor a pin. */
const strays = (page: Page) =>
  page.$$eval('button, [role="button"], [data-zoom-controls], [data-run-cards]', (all) =>
    all
      .filter((el) => !el.closest('[data-phone-head], [data-phone-foot], .world, [data-comment-pin]'))
      .filter((el) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true }))
      .filter((el) => el.getBoundingClientRect().width > 1)
      .map((el) => el.getAttribute('aria-label') ?? el.textContent),
  )

/** What is smaller than a finger in the head and the foot, or in `within`, and what is cut there. */
const unfit = (page: Page, within = `${HEAD}, ${FOOT}`) =>
  page.evaluate((within) => {
    const inside = [...document.querySelectorAll<HTMLElement>(within)].flatMap((el) => [
      ...el.querySelectorAll<HTMLElement>('*'),
    ])
    const seen = inside.filter((el) => el.checkVisibility() && !el.closest('.sr-only'))
    const small = seen
      .filter((el) => el.matches('button, textarea, [role="button"]'))
      .map((el) => ({ el, box: el.getBoundingClientRect() }))
      .filter(({ box }) => box.width < 43.5 || box.height < 43.5)
      .map(({ el, box }) => `${el.getAttribute('aria-label') ?? el.textContent}: ${box.width}x${box.height}`)
    const cut = seen
      .filter((el) => {
        const { left, right } = el.getBoundingClientRect()
        const style = getComputedStyle(el)
        const hides = style.overflowX !== 'visible' && style.overflowX !== 'auto' && el.tagName !== 'TEXTAREA'
        return left < -0.5 || right > innerWidth + 0.5 || (hides && el.scrollWidth > el.clientWidth + 1)
      })
      .map((el) => `${el.tagName} ${el.textContent?.slice(0, 40)}`)
    return { small, cut }
  }, within)

/** A pin takes a finger 21px from its middle, on each side. */
const pinTakes = (page: Page, selector: string) =>
  page.$eval(selector, (pin) => {
    const { x, y, width, height } = pin.getBoundingClientRect()
    const [cx, cy] = [x + width / 2, y + height / 2]
    return [
      [-21, 0],
      [21, 0],
      [0, -21],
      [0, 21],
    ].every(([dx, dy]) => document.elementFromPoint(cx + dx!, cy + dy!) === pin)
  })

describe.skipIf(!findBrowserPath())('Mark on a phone', { timeout: 120_000 }, () => {
  let rig: EditorRig
  let ann: EditorPerson
  let ben: EditorPerson

  beforeAll(async () => {
    rig = await EditorRig.start()
    ann = await rig.signUp('phone-ann@test.dev', 'Ann')
    ben = await rig.signUp('phone-ben@test.dev', 'Ben')
  }, 120_000)
  afterAll(() => rig?.stop())

  async function board() {
    const send = async <T>(path: string, body: object) => (await (await ann.client.post(path, body)).json()) as T
    const { id } = await send<Canvas>('/api/canvases', { name: 'Phone' })
    for (const frame of FRAMES) await send<Frame>(`/api/canvases/${id}/frames`, frame)
    await ann.client.patch(`/api/canvases/${id}`, { linkAccess: 'comment' })
    const comments = async () => {
      const room = await ann.client.room(id)
      room.close()
      const { comments: all } = room.messages.find((m) => m.type === 'init') as unknown as {
        comments: ElementComment[]
      }
      return all.filter((c) => !c.parentId).sort((a, b) => a.at - b.at)
    }
    const count = async () => (await comments()).length
    const latest = async () => (await comments()).at(-1)!
    return { id, comments, count, latest }
  }

  async function phone(
    who: EditorPerson,
    id: string,
    width = 390,
    locale: 'en' | 'pt-BR' = 'en',
    /* an agent on a frame keeps its document, whatever its size: `rests` is false */
    { canListen = true, rests = true } = {},
  ) {
    const page = await who.visit(`/c/${id}`, { width: 1, height: 1 }, locale)
    await rig153(page)
    await installEar(page)
    if (!canListen)
      await page.evaluateOnNewDocument(() =>
        Object.assign(window, { SpeechRecognition: undefined, webkitSpeechRecognition: undefined }),
      )
    await page.setViewport({ width, height: 844, hasTouch: true, isMobile: true })
    await page.reload()
    page.setDefaultTimeout(10_000)
    await page.waitForSelector('[data-editor-bar] [data-tool="mark"]')
    /* its frames are drawn, so none of them alive is what it comes to */
    await page.waitForFunction(() => document.querySelectorAll('[data-frame-surface]').length === 4)
    await still(page)
    if (rests) await atRest(page, width)
    return page
  }
  const takeThePen = async (page: Page) => {
    await page.tap('[data-editor-bar] [data-tool="mark"]')
    await page.waitForSelector(HINT)
  }

  it.each([390, 320])('draws with one finger, moves with two, and writes in the foot, at %ipx', async (width) => {
    const { id, count, latest } = await board()
    const page = await phone(ann, id, width)
    await takeThePen(page)

    expect(await textOf(page, HEAD)).toMatch(/^Mark\s+Draw with one finger$/)
    expect(await textOf(page, HINT)).toBe('Draw on the page. Two fingers move it.')
    expect(await page.$('[data-editor-top]')).toBeNull()
    expect(await shows(page, '[data-editor-bar]')).toBe(false)
    expect(await strays(page)).toEqual([])
    expect(await unfit(page)).toEqual({ small: [], cut: [] })

    /* one finger: the window comes once no other stroke can join, and takes no keyboard */
    const first = await buy(page, 'One')
    await finger(page, ring(first))
    expect(await shows(page, WINDOW)).toBe(false)
    await page.waitForSelector(FIELD, { visible: true })
    expect(await page.$eval(FIELD, (el) => el === document.activeElement)).toBe(false)
    await poll(count).toBe(1)
    await page.waitForFunction((el) => document.querySelector(el)?.textContent?.includes('Saved'), {}, WINDOW)
    expect(await unfit(page)).toEqual({ small: [], cut: [] })
    expect(await strays(page)).toEqual([])

    /* a second finger in the middle of a stroke drops it, and the two move the page */
    await still(page)
    const zoom = await zoomOf(page)
    const one = await down(page, { x: 100, y: 200 })
    await one.move(130, 230)
    await one.move(150, 260)
    const two = await down(page, { x: 250, y: 420 })
    await one.move(120, 200)
    await two.move(300, 500)
    await two.end()
    /* the finger that is left draws nothing, however far it goes */
    await one.move(200, 420)
    await one.move(260, 460)
    await one.end()
    await nextFrames(page)
    expect(await zoomOf(page)).toBeGreaterThan(zoom)
    await pause()
    expect(await count()).toBe(1)
    expect((await latest()).ink?.strokes).toHaveLength(1)

    /* two fingers that do not move click nothing, whichever lifts first */
    for (const order of [0, 1]) {
      const touches = [await down(page, { x: 120, y: 300 }), await down(page, { x: 260, y: 380 })]
      await touches[order]!.end()
      await touches[1 - order]!.end()
      await nextFrames(page)
    }
    await pause()
    expect(await count()).toBe(1)

    /* a tap is a click, and its window is there at once, still without the keyboard */
    const second = await buy(page, 'Two')
    await tap(page, second)
    await page.waitForSelector(`${WINDOW} [data-thing-line]`, { visible: true, timeout: 1_000 })
    expect(await page.$eval(FIELD, (el) => el === document.activeElement)).toBe(false)
    await page.tap(FIELD)
    await page.keyboard.type('Bigger')
    await poll(async () => (await latest()).text).toBe('Bigger')
    expect(await count()).toBe(2)

    /* the microphone writes after the words that are there, and stops when Mark is put away */
    await page.tap(`${WINDOW} [data-window-mic]`)
    await hear(page, 'and blue')
    await poll(async () => (await latest()).text).toBe('Bigger and blue')
    expect(await listens(page)).toBe(true)

    /* the cross puts Mark away: the islands and the bar come back, and the pins stay */
    await page.tap('[data-phone-head-close]')
    await page.waitForSelector('[data-editor-top]')
    expect(await listens(page)).toBe(false)
    await hear(page, 'and blue and late')
    await page.waitForSelector(FOOT, { hidden: true })
    expect(await shows(page, '[data-editor-bar]')).toBe(true)
    expect(await page.$$('[data-comment-pin]')).toHaveLength(2)
    expect(await count()).toBe(2)
    expect((await latest()).text).toBe('Bigger and blue')
    await page.close()
  })

  it('says what is on a frame shown as a picture once it answers, and never holds the save', async () => {
    const { id, count, latest } = await board()
    const page = await phone(ann, id)
    await takeThePen(page)
    const name = await picture(page)

    /* a tap: saved with its first words, on the frame and at its point, and on the thing
       once the frame has answered */
    await hold(page)
    await tap(page, await buy(page, name))
    await words(page, 'Bigger')
    /* Enter saves at once: the frame has three seconds from the tap, also on a slow machine */
    await page.keyboard.press('Enter')
    await poll(count).toBe(1)
    expect((await latest()).targets ?? []).toEqual([])
    expect((await latest()).frameId).toBeTruthy()
    await answer(page)
    await poll(async () => (await latest()).targets?.[0]?.text).toBe('Buy')
    expect((await latest()).elementId).toBeTruthy()
    expect(await page.$$('[data-comment-pin]')).toHaveLength(1)
    expect(await count()).toBe(1)
    await ann.client.req(`/api/comments/${(await latest()).id}/mark`, { method: 'DELETE' })
    await poll(count).toBe(0)

    /* a drawing: its ink at once, then the name in the same comment */
    await atRest(page, 390)
    await pause()
    await finger(page, ring(await buy(page, name), 24))
    await poll(count).toBe(1)
    const drawn = (await latest()).id
    await poll(async () => (await latest()).targets?.[0]?.text).toBe('Buy')
    await poll(() => textOf(page, `${WINDOW} [data-thing-line]`)).toContain('Buy')
    expect((await latest()).id).toBe(drawn)
    expect(await count()).toBe(1)

    /* an answer after three seconds changes nothing: the frame has its comment, no thing */
    await atRest(page, 390)
    await pause()
    await hold(page)
    await tap(page, await buy(page, await picture(page)))
    await words(page, 'Too late')
    await poll(count).toBe(2)
    await sleep(4_000)
    await answer(page)
    await sleep(1_000)
    expect((await latest()).targets ?? []).toEqual([])
    expect((await latest()).frameId).toBeTruthy()

    /* no answer at all */
    await atRest(page, 390)
    await pause()
    await hold(page)
    await finger(page, ring(await buy(page, await picture(page)), 24))
    await poll(count).toBe(3)
    await sleep(4_000)
    expect((await latest()).targets ?? []).toEqual([])
    await poll(() => textOf(page, `${WINDOW} [data-thing-line]`)).toMatch(/Drawing/)
    expect(await textOf(page, `${WINDOW} [data-thing-line]`)).not.toMatch(/whole page/i)
    await page.close()

    /* a tab closed before the frame has answered */
    const gone = await phone(ann, id)
    await takeThePen(gone)
    await hold(gone)
    await tap(gone, await buy(gone, await picture(gone)))
    await words(gone, 'Closing')
    await gone.close({ runBeforeUnload: true })
    await poll(count).toBe(4)
    await sleep(500)
    expect(await count()).toBe(4)
  })

  it.each([390, 320])('stands on the keyboard, and the page goes up and comes back, at %ipx', async (width) => {
    const { id } = await board()
    const page = await phone(ann, id, width)
    await takeThePen(page)
    const inkBottom = async () => Math.max(...(await inkBoxes(page)).map((b) => b.y + b.height))
    const inkTop = async () => Math.min(...(await inkBoxes(page)).map((b) => b.y))

    /* a stroke near the foot: the window would cover it, so the page goes up */
    await still(page)
    const zoom = await zoomOf(page)
    const before = await origin(page)
    await finger(page, ring({ x: width / 2, y: 735 }))
    /* nothing moves while another stroke can join */
    await sleep(600)
    expect(await origin(page)).toEqual(before)
    await page.waitForSelector(FIELD, { visible: true })
    await poll(async () => (await inkBottom()) <= (await boxOf(page, FOOT)).y).toBe(true)
    await still(page)
    const lifted = await origin(page)
    expect(lifted.y).toBeLessThan(before.y)

    /* the keyboard, as it opens */
    await page.tap(FIELD)
    for (const px of [120, 220, 300]) await keyboard(page, px)
    await poll(async () => (await boxOf(page, FOOT)).bottom).toBe(844 - 300)
    await poll(async () => (await inkBottom()) <= (await boxOf(page, FOOT)).y).toBe(true)
    await still(page)
    expect((await boxOf(page, FIELD)).bottom).toBeLessThanOrEqual(544)
    expect(await inkTop()).toBeGreaterThanOrEqual((await boxOf(page, HEAD)).bottom)
    expect(await zoomOf(page)).toBe(zoom)

    /* it goes, and the page is back where it was */
    await keyboard(page, 0)
    await poll(() => origin(page)).toEqual(lifted)
    await page.tap(`${WINDOW} [data-window-stop="1"]`)
    await poll(() => origin(page)).toEqual(before)

    /* a stroke as tall as the page: its top and its pin are what one sees */
    await pause()
    await finger(page, [
      { x: 60, y: 90 },
      { x: 90, y: 300 },
      { x: 60, y: 520 },
      { x: 90, y: 770 },
    ])
    await page.waitForSelector(FIELD, { visible: true })
    await page.tap(FIELD)
    await keyboard(page, 300)
    await still(page)
    const head = await boxOf(page, HEAD)
    expect(await inkTop()).toBeGreaterThanOrEqual(head.bottom)
    expect((await boxOf(page, '[data-comment-pin]')).y).toBeGreaterThanOrEqual(head.bottom)
    expect((await boxOf(page, '[data-comment-pin]')).bottom).toBeLessThanOrEqual((await boxOf(page, FOOT)).y)
    expect(await zoomOf(page)).toBe(zoom)

    /* on its side, with the keyboard up, the head gives its room to what one drew */
    await keyboard(page, 0)
    await page.setViewport({ width: 844, height: 390, hasTouch: true, isMobile: true })
    await keyboard(page, 200)
    await page.waitForSelector(HEAD, { hidden: true })
    await poll(async () => (await boxOf(page, FIELD)).bottom <= 190).toBe(true)
    const foot = (await boxOf(page, FOOT)).y
    await poll(async () => (await boxOf(page, '[data-comment-pin]')).bottom <= foot).toBe(true)
    expect((await boxOf(page, '[data-comment-pin]')).y).toBeGreaterThanOrEqual(0)
    await keyboard(page, 0)
    await page.waitForSelector(HEAD)
    await page.close()
  })

  it.each([390, 320])('opens the nearest pin, a thread in the foot, and the list, at %ipx', async (width) => {
    const { id, count, comments } = await board()
    for (const [x, words] of [
      [110, 'Left'],
      [190, 'Right'],
    ] as const) {
      const room = await ann.client.room(id)
      room.close()
      const { canvas } = room.messages.find((m) => m.type === 'init') as unknown as { canvas: Canvas }
      const frame = canvas.frames.find((f) => f.name === 'One')!
      await ann.client.post(`/api/frames/${frame.id}/comments`, {
        selector: 'body',
        snippet: '',
        x,
        y: 60,
        text: words,
      })
    }
    const long = (await comments()).find((c) => c.text === 'Right')!
    for (let i = 0; i < 12; i++) await ann.client.post(`/api/comments/${long.id}/replies`, { text: `Answer ${i}` })
    const page = await phone(ann, id, width)
    const pin = (words: string) => `[data-comment-pin][aria-label*="${words}"]`
    const middle = async (words: string) => {
      await still(page)
      const { x, y, width, height } = await boxOf(page, pin(words))
      return { x: x + width / 2, y: y + height / 2 }
    }
    const [left, right] = [await middle('Left'), await middle('Right')]
    expect(right.x - left.x).toBeGreaterThan(20)
    expect(right.x - left.x).toBeLessThan(44)

    /* with Mark away, then with the pen: the nearest one opens, in the foot */
    for (const marking of [false, true]) {
      if (marking) await takeThePen(page)
      for (const [words, at] of [
        ['Left', { x: left.x + (right.x - left.x) / 2 - 3, y: left.y }],
        ['Right', { x: left.x + (right.x - left.x) / 2 + 3, y: left.y }],
      ] as const) {
        await tap(page, at)
        await page.waitForFunction((el, w) => document.querySelector(el)?.textContent?.includes(w), {}, THREAD, words)
      }
      /* the long one scrolls in its half of the screen */
      expect((await boxOf(page, FOOT)).height).toBeLessThanOrEqual(422)
      expect(
        await page.$eval(THREAD, (el) =>
          [...el.querySelectorAll('*')].some(
            (one) => /auto|scroll/.test(getComputedStyle(one).overflowY) && one.scrollHeight > one.clientHeight + 40,
          ),
        ),
      ).toBe(true)
      expect(await shows(page, '[data-editor-bar]')).toBe(false)
      expect(await unfit(page)).toEqual({ small: [], cut: [] })
      await page.tap(`${THREAD} [aria-label="Close"]`)
      await page.waitForSelector(THREAD, { hidden: true })
    }
    expect(await count()).toBe(2)
    expect(await pinTakes(page, pin('Right'))).toBe(true)

    /* with the pen, a finger that starts on a pin and moves draws, and the pin stays */
    const placed = async () => (await comments()).slice(0, 2).map((c) => [c.x, c.y])
    const where = await placed()
    const from = await middle('Left')
    await finger(page, [from, { x: from.x - 30, y: from.y + 40 }, { x: from.x - 40, y: from.y + 80 }])
    await poll(count).toBe(3)
    expect((await comments()).at(-1)!.ink).toBeTruthy()
    expect(await placed()).toEqual(where)
    await page.waitForSelector(FIELD, { visible: true })
    await page.tap(`${WINDOW} [data-window-stop="1"]`)
    await poll(count).toBe(2)

    /* the list takes the place of the foot, and a line of it gives it back with the thread */
    await page.tap('[data-head-comments]')
    await page.waitForSelector('[data-comments-panel], [role="dialog"] [data-comment-row]')
    expect(await shows(page, FOOT)).toBe(false)
    const row = await page.waitForSelector('[role="dialog"] ::-p-text(Left)')
    await row!.tap()
    await page.waitForFunction((el) => document.querySelector(el)?.textContent?.includes('Left'), {}, THREAD)
    await page.waitForSelector('[data-slot="sheet-content"]', { hidden: true })

    await page.close()
  })

  it.each([
    [390, 'en'],
    [320, 'en'],
    [390, 'pt-BR'],
    [320, 'pt-BR'],
  ] as const)('gives a finger every button of an agent in the thread, at %ipx in %s', async (width, locale) => {
    const { id } = await board()
    const room = await ann.client.room(id)
    room.close()
    const { canvas } = room.messages.find((m) => m.type === 'init') as unknown as { canvas: Canvas }
    /* one comment on each frame, so that no two pins are close */
    const ids: string[] = []
    for (const { id: frameId } of canvas.frames) {
      const place = { selector: 'body', snippet: '', x: 150, y: 60, text: 'Softer, and closer to the edge' }
      const res = await ann.client.post(`/api/frames/${frameId}/comments`, place)
      ids.push(((await res.json()) as ElementComment).id)
    }
    const [waits, asks, notDone, isOn] = ids as [string, string, string, string]
    const LONG = `Agent ${'with a very long name '.repeat(4)}`.slice(0, 80).trim()
    const send = (agent: string, commentIds: string[]) =>
      ann.client.post(`/api/canvases/${id}/asks`, { agent, commentIds })
    const does = (name: string, args: Record<string, unknown>) =>
      rig.callTool(ann, name, { canvas_id: id, agent_name: 'Claude Code', ...args })
    expect((await send(LONG, [waits])).status).toBe(200)
    expect((await send('Claude Code', [asks, notDone, isOn])).status).toBe(200)
    await does('get_review', { comment_ids: [asks, notDone, isOn], claim: true, include_images: false })
    const choices = [
      'Only this one',
      'Both, and those on the four other pages',
      'None',
      'WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW',
    ]
    await does('reply_to_comment', { comment_id: asks, text: 'Which ones do you want softer?', choices })
    await does('resolve_comment', { comment_id: notDone, not_done: 'The photo is not on this canvas.' })

    const page = await phone(ann, id, width, locale)
    /** Each of these is whole in the foot and under the finger, and the field has its place there. */
    const isWhole = async (selector: string, count = 1) => {
      expect(await unfit(page)).toEqual({ small: [], cut: [] })
      const foot = await boxOf(page, FOOT)
      expect(foot.height).toBeLessThanOrEqual((await page.evaluate(() => innerHeight)) / 2)
      expect((await boxOf(page, `${THREAD} textarea`)).bottom).toBeLessThanOrEqual(foot.bottom)
      const all = await page.$$(selector)
      expect(all).toHaveLength(count)
      for (const one of all) {
        await one.scrollIntoView()
        const { isUnderTheFinger, offMiddle } = await one.evaluate((el) => {
          const { x, y, width, height } = el.getBoundingClientRect()
          const words = document.createRange()
          words.selectNodeContents(el)
          const { top, bottom } = words.getBoundingClientRect()
          return {
            isUnderTheFinger: el.contains(document.elementFromPoint(x + width / 2, y + height / 2)),
            offMiddle: Math.abs((top + bottom) / 2 - (y + height / 2)),
          }
        })
        expect(isUnderTheFinger).toBe(true)
        expect(offMiddle).toBeLessThan(1.5)
      }
    }
    const open = async (comment: string, selector: string, count = 1) => {
      /* the foot of the one before may lie on this pin */
      const close = await page.$(`${THREAD} :is([aria-label="Close"], [aria-label="Fechar"])`)
      await close?.tap()
      await page.waitForSelector(THREAD, { hidden: true })
      await still(page)
      await page.tap(`[data-comment-pin="${comment}"]`)
      const inside = `${FOOT} [data-comment-popover="${comment}"] ${selector}`
      await page.waitForSelector(inside)
      await isWhole(inside, count)
      return inside
    }

    await open(waits, '[data-give-to-diazo]')
    await open(notDone, '[data-say-again]')
    const choice = await open(asks, '[data-question-choice]', 4)
    await (await page.$$(choice))[1]!.tap()
    await page.waitForSelector(choice, { hidden: true })
    await poll(() => textOf(page, THREAD)).toContain(choices[1]!)
    await page.tap(await open(isOn, '[data-ask-stop]'))
    const again = `${THREAD} [data-ask-stopped] [data-ask-again]`
    await page.waitForSelector(again)
    await isWhole(again)

    /* on a short phone, with six lines in the field: the line of the agent scrolls with the messages */
    await page.setViewport({ width, height: 568, hasTouch: true, isMobile: true })
    const give = await open(waits, '[data-give-to-diazo]')
    await page.tap(`${THREAD} textarea`)
    await page.keyboard.type('All of these, a little softer. '.repeat(10))
    await isWhole(give)
    await page.close()
  })

  it('points at a thing again with a finger, and the cross leaves it as it is', async () => {
    const { id, comments, latest } = await board()
    const room = await ann.client.room(id)
    room.close()
    const { canvas } = room.messages.find((m) => m.type === 'init') as unknown as { canvas: Canvas }
    const frame = canvas.frames.find((f) => f.name === 'One')!
    await ann.client.post(`/api/frames/${frame.id}/comments`, {
      ...{ elementId: 'buy', selector: '[data-doop-id="buy"]', snippet: '<button data-doop-id="buy">Buy</button>' },
      ...{ x: 150, y: 150, elementOrigin: { x: 90, y: 120 }, text: 'Quieter' },
    })
    const heading = PAGE.replace(/<button[^]*<\/button>/, `<h1 data-doop-id="title1" ${PLACED}>Hero</h1>`)
    await ann.client.patch(`/api/frames/${frame.id}`, { html: heading })

    const page = await phone(ann, id)
    await takeThePen(page)
    const start = async () => {
      await page.tap('[data-comment-pin]')
      await page.waitForSelector(`${THREAD} [data-gone-thing] button`)
      expect(await unfit(page)).toEqual({ small: [], cut: [] })
      await page.tap(`${THREAD} [data-gone-thing] button`)
      await page.waitForFunction((el) => document.querySelector(el)?.textContent?.includes('Tap the thing'), {}, HINT)
      await page.waitForSelector('[data-frame-surface] iframe[title="One"]')
    }

    const untouched = await comments()
    await start()
    expect(await textOf(page, HINT)).toBe('Tap the thing this comment is about.')
    await page.tap('[data-phone-head-close]')
    await page.waitForFunction((el) => document.querySelector(el)?.textContent?.includes('Draw on'), {}, HINT)
    expect(await comments()).toEqual(untouched)

    await still(page)
    await start()
    await tap(page, await buy(page, 'One'))
    await poll(async () => (await latest()).elementId).toBe('title1')
    expect(await comments()).toHaveLength(1)
    await page.close()
  })

  it.each([390, 320])('lets somebody who can only comment draw, write and read, at %ipx', async (width) => {
    const { id, count } = await board()
    /* in a browser that cannot listen, the field has no microphone */
    const page = await phone(ben, id, width, 'en', { canListen: false })
    await takeThePen(page)
    expect(await textOf(page, HEAD)).toMatch(/^Mark\s+Comment only$/)
    expect(await textOf(page, HINT)).toBe('You can draw and comment.')
    expect(await strays(page)).toEqual([])
    expect(await unfit(page)).toEqual({ small: [], cut: [] })
    await finger(page, ring(await buy(page, 'One'), 24))
    await page.waitForSelector(FIELD, { visible: true })
    await poll(count).toBe(1)
    expect(await unfit(page)).toEqual({ small: [], cut: [] })
    expect(await page.$('[data-window-mic]')).toBeNull()
    await page.tap(FIELD)
    await keyboard(page, 300)
    await poll(async () => (await boxOf(page, FIELD)).bottom <= 544).toBe(true)
    await keyboard(page, 0)

    /* two fingers move the page and draw nothing */
    await still(page)
    const zoom = await zoomOf(page)
    const touches = [await down(page, { x: 100, y: 300 }), await down(page, { x: 220, y: 380 })]
    await touches[0]!.move(60, 260)
    await touches[1]!.move(280, 430)
    for (const touch of touches) await touch.end()
    await nextFrames(page)
    expect(await zoomOf(page)).toBeGreaterThan(zoom)
    expect(await count()).toBe(1)

    /* the list, a line of it, and the thread in the foot */
    await page.tap('[data-head-comments]')
    const row = await page.waitForSelector('[role="dialog"] [data-comment-row]')
    await row!.tap()
    await page.waitForSelector(THREAD)
    await page.waitForSelector('[data-slot="sheet-content"]', { hidden: true })
    expect(await unfit(page)).toEqual({ small: [], cut: [] })
    await page.close()
  })

  it('gives somebody who can only look no pen, and a thread in the foot', async () => {
    const { id, comments } = await board()
    const room = await ann.client.room(id)
    room.close()
    const { canvas } = room.messages.find((m) => m.type === 'init') as unknown as { canvas: Canvas }
    const frame = canvas.frames.find((f) => f.name === 'One')!
    await ann.client.post(`/api/frames/${frame.id}/comments`, {
      ...{ selector: 'body', snippet: '', x: 150, y: 60, text: 'Already there' },
    })
    await ann.client.patch(`/api/canvases/${id}`, { linkAccess: 'view' })
    const look = async (who: EditorPerson) => {
      const page = await who.visit(`/c/${id}`, { width: 1, height: 1 }, 'en')
      await page.setViewport({ width: 390, height: 844, hasTouch: true, isMobile: true })
      await page.reload()
      page.setDefaultTimeout(10_000)
      await page.waitForSelector('[data-editor-bar] [data-tool="hand"]')
      expect(await page.$('[data-tool="mark"]')).toBeNull()
      expect(await page.$(HEAD)).toBeNull()
      return page
    }

    const viewer = await look(ben)
    await viewer.waitForSelector('[data-comment-pin]')
    await still(viewer)
    await viewer.tap('[data-comment-pin]')
    await viewer.waitForSelector(THREAD)
    expect(await textOf(viewer, THREAD)).toContain('Already there')
    expect(await unfit(viewer)).toEqual({ small: [], cut: [] })
    await viewer.tap(`${THREAD} [aria-label="Close"]`)
    await viewer.waitForSelector(FOOT, { hidden: true })

    /* a guest is sent no comment, so there is no pin, and no foot */
    const guest = await look(await rig.guest())
    await nextFrames(guest)
    expect(await guest.$('[data-comment-pin]')).toBeNull()
    expect(await guest.$(FOOT)).toBeNull()
    expect(await comments()).toHaveLength(1)
    await Promise.all([viewer.close(), guest.close()])
  })

  it('cuts nothing at 320px in Portuguese, and keeps a notice above the foot', async () => {
    const { id, count } = await board()
    const page = await phone(ann, id, 320, 'pt-BR')
    await takeThePen(page)
    expect(await textOf(page, HEAD)).toMatch(/^Marcar\s+Desenhe com um dedo$/)
    expect(await unfit(page)).toEqual({ small: [], cut: [] })
    await finger(page, ring(await buy(page, 'One'), 24))
    await page.waitForSelector(FIELD, { visible: true })
    await poll(count).toBe(1)
    expect(await unfit(page)).toEqual({ small: [], cut: [] })
    await page.tap(`${WINDOW} [data-window-stop="1"]`)
    const notice = await page.waitForSelector('[data-slot="toast"]', { visible: true })
    await sleep(600)
    expect((await notice!.boundingBox())!.y + (await notice!.boundingBox())!.height).toBeLessThanOrEqual(
      (await boxOf(page, FOOT)).y,
    )
    await page.close()
  })

  /* DIA-179 */
  it.each([
    {
      ...{ width: 390, locale: 'en' as const, title: 'Ask an agent', on: '3 comments on One' },
      ...{ drew: 'Drew this page, here now', now: 'Starts right away', mcp: 'By MCP' },
      ...{ copy: 'Copy for another agent', connect: 'Connect an agent', close: 'Close', closeList: 'Close Ask' },
      ...{ waits: 'Waiting for Claude Code', works: 'Claude Code is on 1 of 3', see: 'See them' },
    },
    {
      ...{ width: 320, locale: 'pt-BR' as const, title: 'Pedir a um agente', on: '3 comentários em One' },
      ...{ drew: 'Desenhou esta página, aqui agora', now: 'Começa agora mesmo', mcp: 'Por MCP' },
      ...{
        copy: 'Copiar para outro agente',
        connect: 'Conectar um agente',
        close: 'Fechar',
        closeList: 'Fechar Perguntar',
      },
      ...{ waits: 'Aguardando Claude Code', works: 'Claude Code está no 1 de 3', see: 'Ver todos' },
    },
  ])('asks an agent from the list, and says on one line where it is, at $width px', async (says) => {
    const fits = { small: [], cut: [] }
    const { id, comments } = await board()
    const calls = (name: string, args: Record<string, unknown>) =>
      rig.callTool(ann, name, { canvas_id: id, agent_name: 'Claude Code', ...args })
    const { frames } = (await (await ann.client.get(`/api/canvases/${id}`)).json()) as Canvas
    const frame = frames.find((f) => f.name === 'One')!
    /* its status opens its run, which keeps the frames it writes */
    await calls('set_status', { status: 'Drawing' })
    await calls('edit_frame_html', { frame_id: frame.id, old_str: '>Buy<', new_str: '>Buy it<' })
    for (const [at, text] of ['Bigger', 'Darker', 'Rounder'].entries())
      await ann.client.post(`/api/frames/${frame.id}/comments`, {
        ...{ selector: 'body', snippet: '', x: 40 + 100 * at, y: 40, text },
      })
    const asked = async () => (await comments()).map((c) => c.targetAgent)
    const page = await phone(ann, id, says.width, says.locale, { rests: false })
    const reader = await phone(ben, id, says.width, says.locale, { rests: false })
    const settled = (on: Page) =>
      on.waitForFunction(() =>
        document
          .getAnimations()
          .every((a) => a.playState !== 'running' || a.effect!.getTiming().iterations === Infinity),
      )
    const linesOf = async (on: Page, at: string) => (await textOf(on, at)).split(/\n+/).filter(Boolean)

    /* somebody who can only comment has the list, and nobody to ask */
    for (const on of [page, reader]) {
      await takeThePen(on)
      await on.tap('[data-head-comments]')
      await on.waitForSelector(LIST)
      await settled(on)
    }
    expect(await reader.$('[data-ask-an-agent]')).toBeNull()
    await reader.tap(`[aria-label="${says.closeList}"]`)
    await reader.waitForSelector(LIST, { hidden: true })

    /* the button opens a page as large as the screen */
    const button = '[data-ask-an-agent="3"]'
    expect((await boxOf(page, button)).height).toBeGreaterThanOrEqual(44)
    await page.tap(button)
    await page.waitForSelector(`${AGENTS} [data-ask-agent="Claude Code"]`)
    await settled(page)
    expect(await boxOf(page, AGENTS)).toMatchObject({ x: 0, y: 0, width: says.width, height: 844 })
    expect(await linesOf(page, AGENTS)).toEqual([
      ...[says.title, says.on, 'Claude Code', says.drew, 'Diazo', says.now],
      ...[says.copy, says.connect, says.mcp],
    ])
    expect(await unfit(page, AGENTS)).toEqual(fits)

    /* the cross asks nobody, and the list is there */
    await page.tap(`${AGENTS} [data-phone-head-close]`)
    await page.waitForSelector(AGENTS, { hidden: true })
    expect(await shows(page, button)).toBe(true)
    expect(await asked()).toEqual([undefined, undefined, undefined])

    /* a choice asks, and gives the canvas back: the pins have their square, the foot its strip */
    await page.tap(button)
    await page.waitForSelector(`${AGENTS} [data-ask-agent="Claude Code"]`)
    await settled(page)
    await page.tap(`${AGENTS} [data-ask-agent="Claude Code"]`)
    await page.waitForSelector(LIST, { hidden: true })
    expect(await page.$(AGENTS)).toBeNull()
    for (const on of [page, reader]) {
      await on.waitForSelector(`${FOOT} ${STRIP}`)
      await settled(on)
      expect(await linesOf(on, STRIP)).toEqual([says.waits, says.see])
      expect(await unfit(on)).toEqual(fits)
      await poll(() => on.$$eval('[data-agent-square]', (all) => all.length)).toBe(3)
    }
    expect(await asked()).toEqual(['Claude Code', 'Claude Code', 'Claude Code'])

    /* a thread in the foot takes its place */
    await still(page)
    await page.tap('[data-comment-pin]')
    await page.waitForSelector(THREAD)
    expect(await page.$(STRIP)).toBeNull()
    await page.tap(`${THREAD} [aria-label="${says.close}"]`)
    await page.waitForSelector(`${FOOT} ${STRIP}`)

    /* with Mark away it is over the bar, and what stands there is over it */
    const ids = (await comments()).map((c) => c.id)
    await calls('get_review', { comment_ids: ids, claim: true, include_images: false })
    for (const on of [page, reader]) {
      await on.tap('[data-phone-head-close]')
      await on.waitForSelector('[data-bar-dock] [data-ask-strip="running"]')
      await settled(on)
      expect(await linesOf(on, STRIP)).toEqual([says.works, says.see])
      const strip = await boxOf(on, STRIP)
      expect([strip.x, strip.right]).toEqual([12, says.width - 12])
      expect(strip.bottom).toBeLessThanOrEqual((await boxOf(on, '[data-editor-bar]')).y)
      expect((await boxOf(on, '[data-zoom-controls]')).bottom).toBeLessThanOrEqual(strip.y)
      expect(await unfit(on, STRIP)).toEqual(fits)
      expect(await on.$$eval('[data-run-card-title]', (all) => all.map((el) => el.textContent))).not.toContain(
        'Claude Code on your comments',
      )
    }

    /* it opens the list, where an editor alone has Stop */
    for (const on of [page, reader]) {
      await on.tap('[data-see-comments]')
      await on.waitForSelector(LIST)
      await settled(on)
    }
    expect(await reader.$('[data-ask-stop]')).toBeNull()
    expect((await boxOf(page, '[data-ask-stop]')).height).toBeGreaterThanOrEqual(44)
    await page.tap('[data-ask-stop]')
    await poll(asked).toEqual([undefined, undefined, undefined])
    await Promise.all([page.close(), reader.close()])
  })
})
