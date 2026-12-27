import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot.ts'
import type { Canvas, ElementComment, Frame } from '../shared/types.ts'
import { BAR, LINE } from './barStackRig.ts'
import { EditorRig, type EditorPerson } from './editorRig.ts'
import { pointAt } from './pinRig.ts'
import { COMMENTS } from './rightHeadRig.ts'

/* Drawing with the real pointer, in the editor and over the real server: what one
   draws is one comment of its page, whatever one does next; the others see it at
   once; and nothing drawn is lost when a save fails. */

const PIN = '[data-comment-pin]'
const THREAD = '[data-comment-popover]'
const WINDOW = '[data-mark-window]'
const TOAST = '[data-slot="toast"]'
const PAGES = ['First', 'Second']

interface Box {
  x: number
  y: number
  width: number
  height: number
}

/** Draw a wave over a frame, from a tenth of its width, `at` of its height down. */
async function stroke(page: Page, frame: Box, at = 0.5, { lift = true, length = 0.3 } = {}) {
  const from = { x: frame.x + frame.width * 0.1, y: frame.y + frame.height * at }
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  for (let i = 1; i <= 8; i++) await page.mouse.move(from.x + (frame.width * length * i) / 8, from.y + 6 * Math.sin(i))
  if (lift) await page.mouse.up()
}

const strokesShown = (page: Page) => page.$$eval('[data-ink] path', (all) => all.length)
const toolOn = (page: Page) =>
  page.$eval(`${BAR} [data-tool][aria-pressed="true"]`, (el) => (el as HTMLElement).dataset.tool)

describe.skipIf(!findBrowserPath())('drawing on the page', { timeout: 40_000 }, () => {
  let rig: EditorRig
  let ann: EditorPerson
  let ben: EditorPerson

  beforeAll(async () => {
    rig = await EditorRig.start()
    ann = await rig.signUp('draw-ann@test.dev', 'Ann')
    ben = await rig.signUp('draw-ben@test.dev', 'Ben')
  }, 120_000)
  afterEach(() => rig.closePages())
  afterAll(() => rig?.stop())

  /** A canvas of two pages with one frame on the first, shared for comments. */
  async function board() {
    const post = async <T>(path: string, body: object) => (await (await ann.client.post(path, body)).json()) as T
    const { id, pages: first } = await post<Canvas>('/api/canvases', { name: 'Drawing' })
    const url = `/api/canvases/${id}`
    const pages = [
      { ...first![0]!, name: PAGES[0]! },
      { id: `${id}:second`, name: PAGES[1]! },
    ]
    await ann.client.put(`${url}/pages`, { pages, expectedPages: first })
    const html =
      '<body style="margin:0"><h1 style="margin:0;height:300px;font-size:60px">Notes that write themselves</h1></body>'
    const frame = await post<Frame>(`${url}/frames`, {
      name: 'Landing Hero',
      x: 0,
      y: 0,
      width: 600,
      height: 300,
      html,
    })
    await ann.client.patch(url, { linkAccess: 'comment' })
    const state = async () => {
      const room = await ann.client.room(id)
      room.close()
      return room.messages.find((m) => m.type === 'init') as unknown as { canvas: Canvas; comments: ElementComment[] }
    }
    return { id, url, pages, frame, state, comments: async () => (await state()).comments }
  }
  type Board = Awaited<ReturnType<typeof board>>

  /** The canvas with the pen on, and where the frame is on the screen. */
  async function pen(who: EditorPerson, { id }: Board, viewport?: { width: number; height: number }) {
    const page = await who.open(id, viewport)
    /* a page that opens may need longer than what one does on it */
    await page.waitForSelector('[data-frame-surface] iframe')
    page.setDefaultTimeout(8_000)
    await page.keyboard.press('m')
    await page.waitForFunction(() => document.querySelector('[data-tool="mark"][aria-pressed="true"]'))
    const frame = (await (await page.waitForSelector('[data-frame-surface]'))!.boundingBox())!
    return { page, frame }
  }
  const drawn = (on: Board, count = 1, timeout = 8_000) =>
    expect.poll(() => on.comments().then((all) => all.length), { timeout }).toBe(count)

  it('strokes close together are one comment, on what is under them, for everybody at once', async () => {
    const on = await board()
    const other = await ben.open(on.id)
    const { page, frame } = await pen(ann, on)
    await stroke(page, frame, 0.3)
    await stroke(page, frame, 0.4)
    await page.waitForSelector(WINDOW)
    await other.waitForFunction((el) => document.querySelector(el)?.textContent === '1', {}, COMMENTS)
    const { comments, canvas } = await on.state()
    expect(comments).toHaveLength(1)
    const [comment] = comments
    expect(comment).toMatchObject({ from: 'Ann', text: '', pageId: on.pages[0]!.id, ink: { frameId: on.frame.id } })
    expect(comment!.ink!.strokes).toHaveLength(2)
    for (const key of ['reviewId', 'intent', 'forAgent']) expect(comment).not.toHaveProperty(key)
    const [under] = comment!.targets!
    expect(under).toMatchObject({ kind: 'element', elementId: expect.any(String) })
    expect(canvas.frames[0]!.updatedAt).toBe(comment!.ink!.frameVersion)
    expect(canvas.frames[0]!.approval ?? null).toBeNull()

    /* its words, and the list, which said what it is on until then */
    await other.click(COMMENTS)
    const listed = () => other.$$eval('[role=button] .line-clamp-3', (all) => all.map((el) => el.textContent))
    await expect.poll(listed).toEqual(['Title'])
    await page.keyboard.type('Too long')
    await page.keyboard.press('Enter')
    await page.waitForSelector(WINDOW, { hidden: true })
    await expect.poll(listed).toEqual(['Too long'])

    /* yellow for who drew it, pink for the others */
    const ink = (of: Page) => of.$eval('[data-ink] g', (el) => getComputedStyle(el).stroke)
    await other.click('[data-column-close]')
    for (const of of [page, other]) {
      await pointAt(of, PIN)
      await of.waitForSelector('[data-ink] g')
    }
    expect([await ink(page), await ink(other)]).toEqual(['rgb(255, 255, 45)', 'rgb(243, 196, 212)'])
    expect(await page.$eval(PIN, (el) => el.textContent)).toBe('A')

    /* once somebody answered, its author can no longer change or delete it */
    await ben.client.post(`/api/comments/${comment!.id}/replies`, { text: 'Agreed' })
    await page.click(PIN)
    await page.waitForFunction((el) => document.querySelector(el)?.textContent?.includes('Agreed'), {}, THREAD)
    expect(await page.$('[data-own-words], [aria-label="Delete this drawing"]')).toBeNull()
  })

  const ways: [string, (page: Page) => Promise<unknown>][] = [
    ['another page', (page) => page.click(`[title="${PAGES[1]}"]`)],
    [
      'Home',
      async (page) => {
        await page.click('[data-canvas-title] [aria-haspopup="menu"]')
        await (await page.waitForSelector('::-p-xpath(//*[@role="menuitem"][contains(., "Go to files")])'))!.click()
        await page.waitForSelector(BAR, { hidden: true })
      },
    ],
    [
      'another tool by its key',
      async (page) => {
        /* a letter is a letter while the window is open */
        await page.keyboard.press('Escape')
        await page.keyboard.press('v')
      },
    ],
    ['another tool in the bar', (page) => page.click(`${BAR} [data-tool="hand"]`)],
    [
      'a tab that closes',
      async (page) => {
        /* no hand is faster, and the frame has to say what is under the ink before it goes */
        await new Promise((done) => setTimeout(done, 100))
        await page.goto('about:blank')
      },
    ],
  ]
  it.each(ways)('a stroke followed at once by %s is one comment, where it was drawn', async (_name, leave) => {
    const on = await board()
    const { page, frame } = await pen(ann, on)
    await stroke(page, frame)
    await leave(page)
    await drawn(on)
    const [comment] = await on.comments()
    expect(comment).toMatchObject({ pageId: on.pages[0]!.id, ink: { frameId: on.frame.id } })
    expect(comment!.targets).toHaveLength(1)
    /* the time that joins strokes is over: there is still one, and no window left open */
    await new Promise((done) => setTimeout(done, 1_600))
    expect(await on.comments()).toHaveLength(1)
    expect(await page.$(WINDOW)).toBeNull()
  })

  it('Escape drops the stroke under the pen and saves the others, the next one closes their window, and one more leaves the tool', async () => {
    const on = await board()
    const { page, frame } = await pen(ann, on)
    await stroke(page, frame, 0.3)
    await stroke(page, frame, 0.4, { lift: false })
    await page.keyboard.press('Escape')
    await page.mouse.up()
    await drawn(on)
    expect((await on.comments())[0]!.ink!.strokes).toHaveLength(1)
    expect(await toolOn(page)).toBe('mark')
    expect(await page.$(WINDOW)).not.toBeNull()
    await page.keyboard.press('Escape')
    await page.waitForSelector(WINDOW, { hidden: true })
    expect(await toolOn(page)).toBe('mark')
    await page.keyboard.press('Escape')
    expect(await toolOn(page)).toBe('select')
  })

  it('two fingers drop the stroke under the first one, move the page, and save the stroke before', async () => {
    const on = await board()
    const { page, frame } = await pen(ann, on)
    await stroke(page, frame, 0.3)
    const [x, y] = [frame.x + frame.width * 0.4, frame.y + frame.height * 0.7]
    const first = await page.touchscreen.touchStart(x, y)
    for (let i = 1; i <= 4; i++) await first.move(x - 10 * i, y)
    /* the finger draws: its stroke is on the page beside the one before */
    await page.waitForFunction(() => document.querySelectorAll('[data-ink] path').length === 2)
    const second = await page.touchscreen.touchStart(x + 40, y)
    for (let i = 1; i <= 6; i++) {
      await first.move(x - 40 - 12 * i, y)
      await second.move(x + 40 + 12 * i, y)
    }
    await first.end()
    await second.end()
    await drawn(on)
    /* its window is still open, so its ink shows */
    await expect.poll(() => strokesShown(page)).toBe(1)
    const zoomed = (await (await page.$('[data-frame-surface]'))!.boundingBox())!
    expect(zoomed.width).toBeGreaterThan(frame.width * 1.5)
    /* the time that joins strokes is over: nothing more was saved */
    await new Promise((done) => setTimeout(done, 1_600))
    const comments = await on.comments()
    expect(comments).toHaveLength(1)
    expect(comments[0]!.ink!.strokes).toHaveLength(1)
    expect(await strokesShown(page)).toBe(1)
  })

  it('Shift makes no arrow, the keys of the colours are gone, and a stroke opens its window at once', async () => {
    const on = await board()
    const { page, frame } = await pen(ann, on)
    for (const key of ['1', '2', '3'] as const) await page.keyboard.press(key)
    expect(await toolOn(page)).toBe('mark')
    await page.keyboard.down('Shift')
    await stroke(page, frame, 0.5)
    await page.keyboard.up('Shift')
    const asked = Date.now()
    await page.waitForSelector(WINDOW)
    expect(Date.now() - asked).toBeLessThan(1_300)
    await drawn(on)
    const comments = await on.comments()
    expect(comments[0]!.ink!.strokes.map(({ kind }) => kind)).toEqual(['pen'])
    /* deleting it takes the ink away */
    await page.click(`${WINDOW} [aria-label="Delete this drawing"]`)
    await page.waitForFunction(() => !document.querySelector('[data-ink]'))
    await drawn(on, 0)
  })

  it('sends no words once the bin is pressed, and deletes again when the first time has no answer', async () => {
    const on = await board()
    const { page, frame } = await pen(ann, on)
    await stroke(page, frame)
    await page.waitForSelector(WINDOW)
    await drawn(on)
    /* the first deletion fails, and the answer of the next one comes long after the room has spoken */
    await page.evaluate(() => {
      const real = window.fetch
      const seen: string[] = []
      Object.assign(window, { seen })
      window.fetch = async (input, init) => {
        const method = init?.method ?? 'GET'
        if (method === 'PATCH' || method === 'DELETE') seen.push(method)
        if (method !== 'DELETE') return real(input, init)
        if (seen.filter((m) => m === 'DELETE').length === 1)
          return new Response(JSON.stringify({ error: 'no' }), { status: 500 })
        const answer = await real(input, init)
        await new Promise((done) => setTimeout(done, 800))
        seen.push('answered')
        return answer
      }
    })
    const seen = () => page.evaluate(() => (window as unknown as { seen: string[] }).seen)
    await page.keyboard.type('Too long')
    await page.click(`${WINDOW} [aria-label="Delete this drawing"]`)
    await page.waitForSelector(WINDOW, { hidden: true })
    await page.waitForFunction((el) => document.querySelector(el)?.textContent?.includes('keep trying'), {}, TOAST)
    expect(await strokesShown(page)).toBe(0)
    await expect.poll(seen, { timeout: 5_000 }).toEqual(['DELETE', 'DELETE', 'answered'])
    expect(await page.$('[data-ink], [data-mark-window]')).toBeNull()
    expect(await on.comments()).toHaveLength(0)
  })

  it('says that a drawing is saved on this computer alone, holds nobody back, and saves it once by itself', async () => {
    const on = await board()
    const { page, frame } = await pen(ann, on)
    let down = true
    await page.setRequestInterception(true)
    page.on('request', (request) => {
      if (down && request.url().endsWith('/marks')) void request.abort('connectionrefused')
      else void request.continue()
    })
    const says = (words: string) =>
      page.waitForFunction(
        (el, words) => document.querySelector<HTMLElement>(`${el} [role="status"]`)?.innerText.trim() === words,
        {},
        WINDOW,
        words,
      )
    await stroke(page, frame, 0.2)
    await says('Saved on this computer')
    expect(await page.$eval(WINDOW, (el) => el.textContent)).not.toContain('Not saved')
    /* the window closes, its pin stays on the page, and one draws the next one meanwhile */
    await page.keyboard.press('Escape')
    await page.waitForSelector(WINDOW, { hidden: true })
    await page.waitForSelector('[data-unsent="late"]')
    await stroke(page, frame, 0.8)
    await says('Saved on this computer')
    /* the ink of the one whose window is open */
    await expect.poll(() => strokesShown(page)).toBe(1)
    expect(await on.comments()).toHaveLength(0)
    down = false
    /* the page tries again by itself, twenty seconds apart at the most */
    await drawn(on, 2, 22_000)
    /* the server has it before the page knows */
    await says('Saved')
    await page.waitForFunction(() => !document.querySelector('[data-unsent]'))
    await page.keyboard.press('Escape')
    await page.waitForSelector(WINDOW, { hidden: true })
    /* a pin for each, and each once */
    await page.waitForFunction((el) => document.querySelectorAll(el).length === 2, {}, PIN)
    await stroke(page, frame, 0.5)
    await drawn(on, 3)
  })

  it('is not for somebody who can only look', async () => {
    const on = await board()
    await ann.client.patch(on.url, { linkAccess: 'view' })
    const page = await ben.open(on.id)
    await page.keyboard.press('m')
    expect(await page.$(`${BAR} [data-tool="mark"]`)).toBeNull()
    expect(await toolOn(page)).toBe('hand')
  })

  it('keeps the tools in the bar with Mark pressed at every width, and says how on a computer', async () => {
    const on = await board()
    for (const width of [1440, 901, 900, 390]) {
      const { page } = await pen(ann, on, { width, height: 844 })
      const tools = await page.$$eval(`${BAR} [data-tool]`, (all) => all.map((el) => (el as HTMLElement).dataset.tool))
      expect(tools, String(width)).toEqual([
        'select',
        'hand',
        'mark',
        'frame',
        'rectangle',
        'circle',
        ...(width > 900 ? ['path'] : []),
        'text',
      ])
      const how = await page.$eval(`${LINE} [data-tool-how]`, (el) => el.textContent).catch(() => null)
      expect(how).toBe(width > 900 ? 'Click a thing, or draw on it.' : null)
    }
  })
})
