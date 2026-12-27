import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot.ts'
import type { InkPoint } from '../shared/reviewInk.ts'
import { isSketch, sketchOf } from '../shared/sketch.ts'
import type { Canvas, ElementComment, Frame } from '../shared/types.ts'
import { nextFrames } from './browser.ts'
import { EditorRig, type EditorPerson } from './editorRig.ts'
import { inkBoxes, onScreen, pinOf, pointAt, TIP_BOX, waitForInk } from './pinRig.ts'

/* A sketch, with the real pointer over the real server: one box and what it holds is one
   comment, however long one waits between two strokes. One page stays open for the whole
   walk. Which drawing is a sketch, at each limit: tests/sketch.test.ts. */

const WINDOW = '[data-mark-window]'
const FIELD = `${WINDOW} textarea`
const WORDS = `${WINDOW} [data-sketch-words]`
const HTML = `<body style="margin:0;background:#fff;font:16px/20px Arial">
  <section data-doop-id="plans" style="position:absolute;left:20px;top:20px;width:960px;height:760px;background:#f6f3ea">
    <h2 data-doop-id="title" style="position:absolute;margin:0;left:100px;top:40px;width:500px;height:50px;font-size:36px">Our plans</h2>
    <p data-doop-id="small" style="position:absolute;margin:0;left:100px;top:640px;width:400px;height:20px">Cancel when you want.</p>
  </section></body>`
const FRAME = { name: 'Pricing', x: 0, y: 0, width: 1000, height: 800, html: HTML }

/** Longer than the screen. Over the first box: a bar that stays while one scrolls and words that
 *  nobody sees. Under it: a card with its own words. Under the second: a line that sticks. */
const LONG = {
  ...FRAME,
  height: 3000,
  html: `<body style="margin:0;background:#fff;font:16px/20px Arial">
  <h2 style="position:absolute;margin:0;left:100px;top:100px;width:700px;height:50px;font-size:36px">Far above</h2>
  <div style="position:fixed;left:0;top:1330px;width:1000px;height:50px;background:#ddd">Always there</div>
  <p style="position:absolute;margin:0;left:100px;top:1300px;width:700px;height:20px;visibility:hidden">Nobody sees it</p>
  <div style="position:absolute;left:100px;top:1900px;width:800px;height:300px;background:#eee">
    <h3 style="margin:20px;font-size:24px">Inside the card</h3></div>
  <div style="position:absolute;left:100px;top:2650px;width:800px;height:200px">
    <p style="position:sticky;top:0;margin:0;font-size:20px">It sticks</p></div></body>`,
}

type Path = Array<[number, number]>
const rect = (x: number, y: number, w: number, h: number): Path => [
  [x, y],
  [x + w, y + 2],
  [x + w - 1, y + h],
  [x + 1, y + h - 2],
  [x, y + 3],
]
const circle = (x: number, y: number, r: number): Path =>
  Array.from({ length: 25 }, (_, i) => [x + r * Math.cos((i / 24) * 6.283), y + r * Math.sin((i / 24) * 6.283)])
/** The sketch of screen 094: its box, a photo, two lines and a button. */
const BOX = rect(200, 250, 600, 180)
const INSIDE: Array<[Path, string]> = [
  [circle(290, 340, 50), 'Looks like a photo.'],
  [
    [
      [400, 310],
      [600, 312],
    ],
    'Looks like a photo and a line.',
  ],
  [
    [
      [400, 360],
      [540, 358],
    ],
    'Looks like a photo and two lines.',
  ],
  [rect(650, 310, 110, 50), 'Looks like a photo, two lines and a button.'],
]
/** The server has a stroke once the frame has said what is under it, and the network has let it go. */
const poll = <T>(read: () => T) => expect.poll(read, { timeout: 8_000 })
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))

describe.skipIf(!findBrowserPath())('a sketch', { timeout: 90_000 }, () => {
  let rig: EditorRig
  let ann: EditorPerson
  let ben: EditorPerson

  beforeAll(async () => {
    rig = await EditorRig.start()
    ann = await rig.signUp('sketch-ann@test.dev', 'Ann')
    ben = await rig.signUp('sketch-ben@test.dev', 'Ben')
  }, 120_000)
  afterEach(() => rig.closePages())
  afterAll(() => rig?.stop())

  async function board(made = FRAME) {
    const send = async <T>(path: string, body: object) => (await (await ann.client.post(path, body)).json()) as T
    const { id } = await send<Canvas>('/api/canvases', { name: 'Sketches' })
    const frame = await send<Frame>(`/api/canvases/${id}/frames`, made)
    await ann.client.patch(`/api/canvases/${id}`, { linkAccess: 'comment' })
    const comments = async () => {
      const room = await ann.client.room(id)
      room.close()
      const { comments: all } = room.messages.find((m) => m.type === 'init') as unknown as {
        comments: ElementComment[]
      }
      return all.filter((c) => !c.parentId).sort((a, b) => a.at - b.at)
    }
    const counts = async () => (await comments()).map((c) => c.ink?.strokes.length)
    return { id, frame, comments, counts }
  }

  async function open(who: EditorPerson, id: string, viewport = { width: 1440, height: 900 }) {
    const page = await who.open(id, viewport)
    page.setDefaultTimeout(8_000)
    await page.waitForSelector('[data-frame-surface] iframe[title="Pricing"]')
    await page.waitForFunction(() => document.querySelector('.world')?.getAnimations().length === 0)
    return page
  }
  async function draw(page: Page, path: Path) {
    const points: InkPoint[] = []
    for (const [x, y] of path) points.push(await onScreen(page, { x, y }))
    const [first, ...rest] = points
    await page.mouse.move(first!.x, first!.y)
    await page.mouse.down()
    for (const { x, y } of rest) await page.mouse.move(x, y, { steps: 3 })
    await page.mouse.up()
    await nextFrames(page)
  }
  const says = (page: Page, words: string) =>
    page.waitForFunction((el, said) => document.querySelector(el)?.textContent === said, {}, WORDS, words)
  const saved = (page: Page) =>
    page.waitForFunction((el) => document.querySelector(el)?.textContent?.includes('Saved'), {}, WINDOW)
  const head = (page: Page) => page.$eval(`${WINDOW} [data-thing-line]`, (el) => (el as HTMLElement).innerText)
  const idOpen = (page: Page) => page.$eval(WINDOW, (el) => (el as HTMLElement).dataset.markWindow)
  /** Past the time in which any stroke joins any drawing. */
  const pause = () => sleep(1_600)

  it('is one comment, with a pause as long as one likes between two strokes', async () => {
    const { id, frame, comments, counts } = await board()
    const page = await open(ann, id)
    const other = await open(ben, id)
    await page.keyboard.press('m')
    await draw(page, BOX)
    await page.waitForSelector(FIELD)
    await poll(() => head(page)).toMatch(/^Sketch\s+in Pricing$/)
    expect(await page.$eval(WORDS, (el) => el.textContent)).toBe('')
    await saved(page)
    /* the others see its pin before one draws on */
    await other.waitForSelector(pinOf('Ann'))

    for (const [path, words] of INSIDE) {
      await sleep(3_000)
      await draw(page, path)
      await says(page, words)
      await saved(page)
    }
    expect(await counts()).toEqual([5])
    const [sketch] = await comments()
    expect(isSketch(sketch!)).toBe(true)
    expect(sketch!.targets ?? []).toEqual([])
    expect(sketchOf(sketch!)).toMatchObject({
      above: { kind: 'title', text: 'Our plans' },
      below: { text: 'Cancel when you want.' },
    })
    /* it writes nothing in the page, and draws no line round what holds it */
    const now = (await (await ann.client.get(`/api/canvases/${id}`)).json()) as Canvas
    expect(now.frames.find((f) => f.id === frame.id)).toMatchObject({ html: FRAME.html, updatedAt: frame.updatedAt })
    expect(await page.$$('[data-about-line]')).toHaveLength(0)

    /* the hand on it does nothing; one more line past the edge is still its own */
    await pause()
    const hand = await onScreen(page, { x: 480, y: 400 })
    await page.mouse.click(hand.x, hand.y)
    await nextFrames(page)
    expect(await page.$eval(FIELD, (el) => el === document.activeElement)).toBe(true)
    expect(await counts()).toEqual([5])

    /* the others see all of it when they point at its pin, and the tip says it in short */
    await pointAt(other, pinOf('Sketch, a photo, two lines and a button'))
    await waitForInk(other, 1)
    await other.waitForSelector(TIP_BOX)
    expect(await other.$eval(TIP_BOX, (el) => el.textContent)).toContain('Sketch, a photo, two lines and a button')
    expect(await inkBoxes(other)).toHaveLength(5)

    /* after a reload its window is closed and its ink is there */
    await page.keyboard.type('A quote')
    await page.keyboard.press('Enter')
    await page.waitForSelector(WINDOW, { hidden: true })
    await poll(async () => (await comments())[0]!.text).toBe('A quote')
    await page.reload()
    await pointAt(page, pinOf('A quote'))
    await waitForInk(page, 1)
    expect(await inkBoxes(page)).toHaveLength(5)
    expect(await page.$(WINDOW)).toBeNull()
  })

  it('ends with a stroke that starts beside it, or once somebody has answered', async () => {
    const { id, comments, counts } = await board()
    const page = await open(ann, id)
    await page.keyboard.press('m')
    await draw(page, BOX)
    await saved(page)
    const first = await idOpen(page)
    const zoom = await page.$eval('.world', (el) => Number((el as HTMLElement).style.getPropertyValue('--zoom')))
    /* 20px of the screen from the box, then 30, on the side where its window is not */
    const from = (px: number): Path => [
      [200 - px / zoom, 300],
      [200 - px / zoom, 380],
    ]
    await pause()
    await draw(page, from(20))
    await poll(counts).toEqual([2])
    expect(await idOpen(page)).toBe(first)
    await pause()
    await draw(page, from(30))
    await poll(counts).toEqual([2, 1])
    expect(await idOpen(page)).not.toBe(first)

    /* another sketch, that somebody answers while its window is open */
    await pause()
    await draw(page, rect(200, 480, 500, 140))
    await poll(counts).toEqual([2, 1, 1])
    const third = (await comments())[2]!
    expect(isSketch(third)).toBe(true)
    await ben.client.post(`/api/comments/${third.id}/replies`, { text: 'Nice' })
    await page.waitForFunction((el) => document.querySelector(el)?.textContent?.includes('answered'), {}, WINDOW)
    await draw(page, [
      [300, 540],
      [500, 541],
    ])
    await poll(counts).toEqual([2, 1, 1, 1])
    expect((await comments())[2]!.ink!.strokes).toHaveLength(1)
  })

  it('says what is above and below it on a page longer than the screen, and keeps it when the page changes', async () => {
    const { id, frame, comments, counts } = await board(LONG)
    const page = await open(ann, id)
    await page.keyboard.press('m')
    await draw(page, rect(150, 1420, 600, 380))
    await poll(counts).toEqual([1])
    await saved(page)
    await pause()
    await draw(page, rect(150, 2240, 600, 380))
    await poll(counts).toEqual([1, 1])
    await saved(page)
    const sides = async () => (await comments()).map((c) => [sketchOf(c)!.above, sketchOf(c)!.below])
    const card = { kind: 'card' }
    const wanted = [
      [{ text: 'Far above' }, card],
      [card, { text: 'It sticks' }],
    ]
    expect(await sides()).toMatchObject(wanted)

    const html = LONG.html.replace('Far above', 'Something else')
    expect((await ann.client.patch(`/api/frames/${frame.id}`, { html })).status).toBe(200)
    await sleep(500)
    expect(await sides()).toMatchObject(wanted)
  })

  it('loses no stroke that the server refuses, nor one of a slow network', async () => {
    const { id, comments, counts } = await board()
    const page = await open(ann, id)
    const held: Array<() => void> = []
    let isSlow = false
    await page.setRequestInterception(true)
    page.on('request', (request) => {
      const go = () => void request.continue().catch(() => {})
      const isWrite = request.method() !== 'GET' && /\/(comments|marks)(\/|$)/.test(new URL(request.url()).pathname)
      if (isSlow && isWrite) held.push(go)
      else go()
    })
    const flush = () => held.splice(0).forEach((go) => go())
    await page.keyboard.press('m')
    isSlow = true
    /* the comment itself has not left when two more strokes come */
    await draw(page, BOX)
    await poll(() => held.length).toBe(1)
    await sleep(1_000)
    await draw(page, INSIDE[1]![0])
    await sleep(1_000)
    await draw(page, INSIDE[2]![0])
    isSlow = false
    flush()
    await poll(counts).toEqual([3])
    const tops = (await comments())[0]!.ink!.local!.map((points) => Math.round(points[0]!.y / 10) * 10)
    expect(tops).toEqual([250, 310, 360])

    /* somebody answers while a stroke is on its way */
    await saved(page)
    isSlow = true
    await draw(page, INSIDE[0]![0])
    await poll(() => held.length).toBe(1)
    const [first] = await comments()
    await ben.client.post(`/api/comments/${first!.id}/replies`, { text: 'Taken' })
    isSlow = false
    flush()
    await poll(counts).toEqual([3, 1])
    await sleep(2_500)
    expect(await counts()).toEqual([3, 1])
    expect(await idOpen(page)).toBe((await comments())[1]!.id)
  })

  it('is drawn with a finger on a phone, and says it in Portuguese', async () => {
    const { id, counts } = await board()
    const viewport = { width: 390, height: 844, hasTouch: true, isMobile: true }
    const page = await ann.visit(`/c/${id}`, viewport, 'pt-BR')
    page.setDefaultTimeout(8_000)
    await page.waitForSelector('[data-frame-surface] iframe[title="Pricing"]')
    await page.waitForFunction(() => document.querySelector('.world')?.getAnimations().length === 0)
    await page.tap('[data-editor-bar] [data-tool="mark"]')
    const finger = async (path: Path) => {
      const points: InkPoint[] = []
      for (const [x, y] of path) points.push(await onScreen(page, { x, y }))
      const touch = await page.touchscreen.touchStart(points[0]!.x, points[0]!.y)
      for (const { x, y } of points.slice(1)) await touch.move(x, y)
      await touch.end()
      await nextFrames(page)
    }
    await finger(BOX)
    await poll(() => head(page)).toMatch(/^Esboço\s+em Pricing$/)
    await pause()
    await finger(rect(260, 290, 90, 90))
    await poll(counts).toEqual([2])
    await page.waitForFunction((el) => document.querySelector(el)?.textContent?.startsWith('Parece '), {}, WORDS)
  })
})
