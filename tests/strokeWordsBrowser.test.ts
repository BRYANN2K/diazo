import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot.ts'
import type { InkPoint } from '../shared/reviewInk.ts'
import type { Canvas, ElementComment, Frame } from '../shared/types.ts'
import { EditorRig, type EditorPerson } from './editorRig.ts'
import { centre, pinOf, pointAt, THREAD, TIP, type Box } from './pinRig.ts'

/* What a stroke or a click shows, in words, on a real page: drawn with the real pointer
   over the real editor and server. What needs no page is in strokeWords.test.ts. */

const WINDOW = '[data-mark-window]'
const LINE = '[data-thing-line]'

const card = (id: string, title: string, words: string) =>
  `<div id="${id}" style="background:#fff;border-radius:8px;padding:12px;height:76px;box-sizing:border-box"><p style="margin:0 0 6px;font-weight:700">${title}</p><p style="margin:0">${words}</p></div>`
const LANDING = `<body style="margin:0;background:#f7f4ec;font:14px/18px Arial">
<main style="padding:20px 24px;height:560px;box-sizing:border-box">
<p id="small" style="margin:0;width:max-content">New: AI tags for every interview</p>
<h1 id="title" style="margin:12px 0;width:380px;font-size:34px;line-height:42px">Every customer interview, searchable by Monday.</h1>
<button id="start" style="height:36px;padding:0 16px;border:0;background:#1f5c43;color:#fff"><span id="label">Start free</span></button>
<div id="board" style="margin-top:20px;width:400px;background:#ece7da;padding:12px;display:flex;flex-direction:column;gap:12px">
${card('one', 'Onboarding call, Priya', 'We almost gave up during setup.')}
${card('two', 'Churn interview, Marco', 'Our analysts live in spreadsheets.')}
${card('three', 'Discovery, Lena', 'I take notes on my phone.')}
</div></main></body>`
const PRICING = '<body style="margin:0;background:#fff;font:14px Arial"><h1 style="margin:24px">Pricing</h1></body>'

describe.skipIf(!findBrowserPath())('what a stroke shows, on a page', { timeout: 60_000 }, () => {
  let rig: EditorRig
  let ann: EditorPerson
  let ben: EditorPerson

  beforeAll(async () => {
    rig = await EditorRig.start()
    ann = await rig.signUp('words-ann@test.dev', 'Ann')
    ben = await rig.signUp('words-ben@test.dev', 'Ben')
  }, 120_000)
  afterAll(() => rig?.stop())

  async function board() {
    const send = async <T>(path: string, body: object) => (await (await ann.client.post(path, body)).json()) as T
    const { id } = await send<Canvas>('/api/canvases', { name: 'Words' })
    const frame = (name: string, x: number, width: number, html: string) =>
      send<Frame>(`/api/canvases/${id}/frames`, { name, x, y: 0, width, height: 560, html })
    const landing = await frame('Landing Hero', 0, 480, LANDING)
    await frame('Pricing', 560, 200, PRICING)
    await ann.client.patch(`/api/canvases/${id}`, { linkAccess: 'comment' })
    const saved = async () => {
      const room = await ann.client.room(id)
      room.close()
      const { canvas, comments } = room.messages.find((m) => m.type === 'init') as unknown as {
        canvas: Canvas
        comments: ElementComment[]
      }
      return { comments, html: canvas.frames.find((f) => f.id === landing.id)!.html }
    }
    return { id, landing, saved }
  }

  /** The document of a frame, found by its place: the first one is the furthest left. */
  async function iframeOf(page: Page, name: string) {
    await page.waitForFunction(() => document.querySelectorAll('[data-frame-surface] iframe').length === 2)
    const all = await page.$$('[data-frame-surface] iframe')
    const boxes = await Promise.all(all.map(async (el) => ({ el, x: (await el.boundingBox())!.x })))
    boxes.sort((a, b) => a.x - b.x)
    return boxes[name === 'Landing Hero' ? 0 : 1]!.el
  }

  /** Where things of the page are on the screen: `words` is a part of the text of one. */
  async function measured(page: Page, name: string) {
    const surface = await iframeOf(page, name)
    const at = (await surface.boundingBox())!
    const inside = (await surface.contentFrame())!
    await inside.waitForSelector('#three')
    return async (selector: string, words?: string): Promise<Box> => {
      const { box, width } = await inside.evaluate(
        (el, part) => {
          const thing = document.querySelector(el)!
          const range = document.createRange()
          range.selectNodeContents(thing)
          const text = thing.firstChild
          if (part && text) {
            const from = text.textContent!.indexOf(part)
            range.setStart(text, from)
            range.setEnd(text, from + part.length)
          }
          const { x, y, width: w, height: h } = (part ? range : thing).getBoundingClientRect()
          return { box: { x, y, width: w, height: h }, width: innerWidth }
        },
        selector,
        words,
      )
      const zoom = at.width / width
      return { x: at.x + box.x * zoom, y: at.y + box.y * zoom, width: box.width * zoom, height: box.height * zoom }
    }
  }

  async function draw(page: Page, [first, ...rest]: InkPoint[]) {
    await page.mouse.move(first!.x, first!.y)
    await page.mouse.down()
    for (const { x, y } of rest) await page.mouse.move(x, y, { steps: 4 })
    await page.mouse.up()
  }
  const loopRound = ({ x, y, width, height }: Box, pad = 7): InkPoint[] =>
    Array.from({ length: 25 }, (_, i) => {
      const a = (i / 24) * Math.PI * 2
      return {
        x: x + width / 2 + (width / 2 + pad * 2) * Math.cos(a),
        y: y + height / 2 + (height / 2 + pad) * Math.sin(a),
      }
    })
  const inside = ({ x, y, width, height }: Box, across: number, down: number) => ({
    x: x + width * across,
    y: y + height * down,
  })

  /** What the window says, once it says it: the frame answers a moment after the pen. */
  const says = (page: Page, words: string[]) =>
    page
      .waitForFunction(
        (line, wanted) =>
          JSON.stringify([...document.querySelectorAll(`${line} > span`)].map((el) => el.textContent)) === wanted,
        { timeout: 5_000 },
        `${WINDOW} ${LINE}`,
        JSON.stringify(words),
      )
      .catch(async () => {
        const said = await page.$$eval(`${WINDOW} ${LINE} > span`, (all) => all.map((el) => el.textContent))
        expect(said).toEqual(words)
      })
  async function close(page: Page) {
    await page.keyboard.press('Escape')
    await page.waitForSelector(WINDOW, { hidden: true })
  }

  it('says the name of the thing, then the gesture, in the window', async () => {
    const { id } = await board()
    const page = await ann.open(id, { width: 1440, height: 900 })
    page.setDefaultTimeout(5_000)
    const boxOf = await measured(page, 'Landing Hero')
    const other = (await (await iframeOf(page, 'Pricing')).boundingBox())!
    const [one, two, three] = [await boxOf('#one'), await boxOf('#two'), await boxOf('#three')]
    const small = await boxOf('#small')
    await page.keyboard.press('m')

    await draw(page, loopRound(await boxOf('#title', 'by Monday.')))
    await says(page, ['Title', '“by Monday.”'])
    await close(page)
    await draw(page, [inside(small, -0.02, 0.5), inside(small, 1.02, 0.5)])
    await says(page, ['Small line', 'goes away'])
    await close(page)
    await draw(page, [inside(three, 0.7, 0.5), inside(one, 0.8, 0.2)])
    await says(page, ['Card', 'moves to the top'])
    await close(page)
    await draw(page, [inside(one, 0.7, 0.5), inside(two, 0.8, 0.8)])
    await says(page, ['Card', 'moves below “Churn interview, Marco…”'])
    await close(page)
    await draw(page, [centre(await boxOf('#start')), inside(other, 0.5, 0.4)])
    await says(page, ['Start free', 'opens Pricing'])
    await close(page)

    /* a click on the words of the button is on the button, and one beside everything on the page */
    await page.keyboard.press('c')
    const label = centre(await boxOf('#label'))
    await page.mouse.click(label.x, label.y)
    await says(page, ['Start free', 'button'])
    await close(page)
    const ground = inside(await boxOf('#title'), 1.1, 0.5)
    await page.mouse.click(ground.x, ground.y)
    await says(page, ['Landing Hero', 'the whole page'])
    await close(page)
  })

  it('says the same in the list, the thread and the tip, to each in their language', async () => {
    const { id, landing, saved } = await board()
    const page = await ann.open(id, { width: 1440, height: 900 })
    page.setDefaultTimeout(5_000)
    const boxOf = await measured(page, 'Landing Hero')
    const [one, three, small, title] = [
      await boxOf('#one'),
      await boxOf('#three'),
      await boxOf('#small'),
      await boxOf('#title'),
    ]
    await page.keyboard.press('m')
    await draw(page, [inside(small, -0.02, 0.5), inside(small, 1.02, 0.5)])
    await says(page, ['Small line', 'goes away'])
    await close(page)
    await draw(page, [inside(three, 0.7, 0.5), inside(one, 0.8, 0.2)])
    await says(page, ['Card', 'moves to the top'])
    await close(page)
    await page.keyboard.press('c')
    const label = centre(await boxOf('#label'))
    await page.mouse.click(label.x, label.y)
    await page.waitForSelector(WINDOW)
    await page.keyboard.type('Bigger')
    await page.keyboard.press('Enter')
    await page.waitForSelector(WINDOW, { hidden: true })
    await expect.poll(async () => (await saved()).comments.length).toBe(3)

    /* what moves is the first thing, with an id in its code, and the facts say where it goes */
    const drawn = await saved()
    const move = drawn.comments.find((c) => c.targets?.[0]?.facts?.does === 'move')!
    const [mover] = move.targets!
    expect(mover).toMatchObject({ elementId: expect.any(String), facts: { where: 'top' }, goes: { side: 'over' } })
    expect(drawn.html).toMatch(new RegExp(`<div[^>]*id="three"[^>]*data-doop-id="${mover!.elementId}"`))
    const clicked = drawn.comments.find((c) => c.text === 'Bigger')!
    expect(clicked.targets).toMatchObject([
      { elementId: clicked.elementId, facts: { does: 'point', thing: { kind: 'button', text: 'Start free' } } },
    ])
    expect(drawn.html).toMatch(new RegExp(`id="start"[^>]*data-doop-id="${clicked.elementId}"`))

    /* dragged to another thing, it is about that one */
    await page.keyboard.press('v')
    await pointAt(page, pinOf('Bigger'))
    await page.mouse.down()
    const onTitle = inside(title, 0.3, 0.3)
    await page.mouse.move(onTitle.x, onTitle.y, { steps: 6 })
    await page.mouse.up()
    const now = async () => (await saved()).comments.find((c) => c.id === clicked.id)!
    await expect.poll(async () => (await now()).targets?.[0]?.facts).toMatchObject({ thing: { kind: 'title' } })
    expect((await now()).targets).toHaveLength(1)
    expect((await now()).targets![0]!.elementId).not.toBe(clicked.elementId)

    /* a new name in Layers changes nothing of what was said that day */
    const { html } = await saved()
    const named = html.replace('id="small"', 'id="small" data-doop-name="Announcement"')
    expect(named).not.toBe(html)
    await ann.client.patch(`/api/frames/${landing.id}`, { html: named })

    const said = async (of: Page, words: string) => {
      await pointAt(of, pinOf(words))
      const tip = await of.waitForSelector(TIP)
      expect(await tip!.evaluate((el) => el.textContent)).toContain(words)
      await of.click(pinOf(words))
      const thread = await of.waitForSelector(THREAD)
      expect(await thread!.$eval('li', (el) => el.textContent)).toContain(words)
      await of.keyboard.press('Escape')
      await of.waitForSelector(THREAD, { hidden: true })
      await of.click('[data-head-comments]')
      await of.waitForFunction(
        (line) => [...document.querySelectorAll('[role=button] .line-clamp-3')].some((el) => el.textContent === line),
        {},
        words,
      )
    }
    await said(page, 'Small line, goes away')
    const other = await ben.visit(`/c/${id}`, { width: 1440, height: 900 }, 'pt-BR')
    other.setDefaultTimeout(5_000)
    await said(other, 'Texto pequeno, para remover')
  })
})
