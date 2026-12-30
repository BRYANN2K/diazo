import type { Page } from 'puppeteer-core'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { findBrowserPath } from '../server/screenshot.ts'
import type { InkPoint } from '../shared/reviewInk.ts'
import type { Canvas, ElementComment, Frame } from '../shared/types.ts'
import { nextFrames } from './browser.ts'
import { EditorRig, type EditorPerson } from './editorRig.ts'
import { apart, centre, inkBoxes, pinOf, stillBox, THREAD } from './pinRig.ts'
import { COMMENTS } from './rightHeadRig.ts'

/* The list of the comments with a real pointer, real keys and a real server: its menu and the
   one of a pin, a pin that one drags, a drawing that one goes to. What each line says:
   tests/commentsPanel.test.tsx. */

const MENU = '[data-comment-menu]'
const NOTICE = '[data-slot="toast"]'
const PIN_LINE = '[data-pin-line]'
const lineOf = (id: string) => `[data-comment-row="${id}"]`
const row = (words: string) => `${MENU} ::-p-xpath(.//*[@role="menuitem"][starts-with(., "${words}")])`

describe.skipIf(!findBrowserPath())('the list of the comments', { timeout: 60_000 }, () => {
  let rig: EditorRig
  let ann: EditorPerson
  let ben: EditorPerson

  beforeAll(async () => {
    rig = await EditorRig.start()
    ann = await rig.signUp('list-ann@test.dev', 'Ann')
    ben = await rig.signUp('list-ben@test.dev', 'Ben')
  }, 120_000)
  afterEach(() => rig.closePages())
  afterAll(() => rig?.stop())

  const post = async <T>(path: string, body: object = {}) => (await (await ann.client.post(path, body)).json()) as T

  /** One frame, with a title and a text under it. */
  async function board() {
    const { id } = await post<Canvas>('/api/canvases', { name: 'List' })
    await ann.client.patch(`/api/canvases/${id}`, { linkAccess: 'view' })
    const html =
      '<body style="margin:0;background:#fff"><h1 data-doop-id="title1" style="margin:0;height:150px">Plan it</h1><p data-doop-id="words1" style="margin:0;height:150px">Words</p></body>'
    const frame = await post<Frame>(`/api/canvases/${id}/frames`, { name: 'Hero', html, x: 0, y: 0, width: 500, height: 300 }) // prettier-ignore
    const note = (text: string, y = 60, element = 'title1') =>
      post<ElementComment>(`/api/frames/${frame.id}/comments`, { elementId: element, selector: 'h1', snippet: '', x: 250, y, text }) // prettier-ignore
    const now = async (which: string) => {
      const room = await ann.client.room(id)
      room.close()
      const init = room.messages.find((m) => m.type === 'init') as unknown as { comments: ElementComment[] }
      return init.comments.find((c) => c.id === which)
    }
    return { id, frame, note, now }
  }
  async function open(who: EditorPerson, id: string, viewport = { width: 1440, height: 900 }) {
    const page = await who.open(id, viewport)
    page.setDefaultTimeout(8_000)
    await page.waitForSelector('[data-frame-surface] iframe')
    return page
  }
  const menuWords = (page: Page) =>
    page.$$eval(`${MENU} [role="menuitem"]`, (all) => all.map((el) => el.textContent!.replace(/[↵↩]|Enter$/, '')))
  const isClosed = (page: Page, what: string) => page.waitForSelector(what, { hidden: true })

  it('has the same menu on a line and on a pin, with a right click and with the keys', async () => {
    const on = await board()
    const root = await on.note('Too loud')
    const page = await open(ann, on.id)
    await page.click(COMMENTS)
    for (const [where, open] of [
      ['a line', () => page.click(lineOf(root.id), { button: 'right' })],
      ['a pin', () => page.click(pinOf('Too loud'), { button: 'right' })],
      [
        'a line, by the keys',
        async () => {
          await page.focus(lineOf(root.id))
          await page.keyboard.down('Shift')
          await page.keyboard.press('F10')
          await page.keyboard.up('Shift')
        },
      ],
    ] as const) {
      await open()
      await page.waitForSelector(MENU)
      expect([where, await menuWords(page), (await page.$$('[role="menu"]')).length]).toEqual([
        where,
        ['Open', 'Copy the link', 'Solve'],
        1,
      ])
      await page.keyboard.press('Escape')
      await isClosed(page, MENU)
      expect(await page.$(lineOf(root.id))).not.toBeNull()
    }

    /* Solve in the menu of the pin: the line goes to the other tab, and its menu changes */
    await page.click(pinOf('Too loud'), { button: 'right' })
    await page.locator(row('Solve')).click()
    await isClosed(page, pinOf('Too loud'))
    expect((await on.now(root.id))!.resolvedBy).toBe('Ann')
    await page.click('[data-comments-tab="resolved"]')
    await page.click(lineOf(root.id), { button: 'right' })
    await page.waitForSelector(MENU)
    expect(await menuWords(page)).toEqual(['Open again', 'Go to it', 'Copy the link'])
  })

  it('opens the thread from a line, gives the keyboard back to it, and comes back where it was', async () => {
    const on = await board()
    const notes = []
    for (let i = 0; i < 20; i++) notes.push(await on.note(`Note ${i}`, 20 + i * 5))
    const page = await open(ann, on.id)
    await page.focus(COMMENTS)
    await page.keyboard.press('Enter')
    const far = lineOf(notes[2]!.id)
    await page.waitForSelector(far)
    await page.focus(far)
    await page.keyboard.press('Enter')
    await page.waitForSelector(THREAD)
    await page.keyboard.press('Escape')
    await isClosed(page, THREAD)
    const focused = () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.commentRow)
    expect(await focused()).toBe(notes[2]!.id)

    /* closed with a key, opened with a key: as far down, on the same line */
    const top = () => page.$eval(far, (el) => Math.round(el.getBoundingClientRect().top))
    const was = await top()
    await page.focus('[data-column-close]')
    await page.keyboard.press('Enter')
    await isClosed(page, far)
    await page.focus(COMMENTS)
    await page.keyboard.press('Enter')
    await page.waitForSelector(far)
    await expect.poll(focused).toBe(notes[2]!.id)
    expect(await top()).toBe(was)
  })

  it('shows what a dragged pin is over, puts it back with Esc, and says when it could not move', async () => {
    const on = await board()
    const root = await on.note('Too loud')
    const page = await open(ann, on.id)
    const pin = pinOf('Too loud')
    const from = centre(await stillBox(page, pin))
    const words = await page.$eval('[data-frame-surface]', (el) => {
      const { left, top, width, height } = el.getBoundingClientRect()
      return { x: left + width / 2, y: top + height * 0.75 }
    })
    const drag = async () => {
      const { x, y } = centre(await stillBox(page, pin))
      await page.mouse.move(x, y)
      await page.mouse.down()
      await page.mouse.move(words.x, words.y, { steps: 6 })
      await page.waitForSelector(PIN_LINE)
    }
    await drag()
    expect(await page.$eval(PIN_LINE, (el) => el.textContent)).toBe('Let go to move it. Esc puts it back.')
    /* the name of the thing under it, on black beside its line */
    await page.waitForFunction(() =>
      [...document.querySelectorAll('.stage [data-slot="tag"]')].some((el) => /Words|Text/.test(el.textContent ?? '')),
    )
    await page.keyboard.press('Escape')
    await isClosed(page, PIN_LINE)
    await page.mouse.up()
    await nextFrames(page)
    const back = centre(await stillBox(page, pin))
    expect([Math.round(back.x - from.x), Math.round(back.y - from.y)]).toEqual([0, 0])
    expect((await on.now(root.id))!.elementId).toBe('title1')
    expect(await page.$(THREAD)).toBeNull()

    /* the server does not take it */
    await page.setRequestInterception(true)
    page.on('request', (request) => {
      const isMove = request.method() === 'PATCH' && request.url().includes(`/api/comments/${root.id}`)
      void (isMove ? request.respond({ status: 500, body: '{}' }) : request.continue())
    })
    await drag()
    await page.mouse.up()
    await page.waitForSelector(NOTICE)
    expect(await page.$eval(NOTICE, (el) => el.textContent)).toBe('Could not move it. Try again.')
  })

  it('goes to a whole drawing, from its line and from its link, and never closer', async () => {
    const on = await board()
    const points: InkPoint[] = Array.from({ length: 20 }, (_, i) => ({ x: 900 + i * 150, y: i % 2 ? 1500 : 700 }))
    const page = await open(ann, on.id)
    const pageId = (await (await ann.client.get(`/api/canvases/${on.id}`)).json() as Canvas).pages![0]!.id // prettier-ignore
    const strokes = [{ kind: 'pen', points }]
    const root = await post<ElementComment>(`/api/canvases/${on.id}/marks`, { pageId, strokes })
    await ann.client.patch(`/api/comments/${root.id}/mark`, { note: 'All of this' })
    const isWhole = async (of: Page) => {
      await of.waitForSelector(THREAD)
      await stillBox(of, THREAD)
      const [ink] = await inkBoxes(of)
      const thread = await stillBox(of, THREAD)
      const { left, right } = await of.evaluate(() => ({
        left: document.querySelector('[data-left-column="open"] > *')?.getBoundingClientRect().right ?? 0,
        right: document.querySelector('[data-right-column]')?.getBoundingClientRect().left ?? innerWidth,
      }))
      return [ink!.x >= left, ink!.x + ink!.width <= right, ink!.y >= 48, ink!.y + ink!.height <= 900, apart(ink!, thread)] // prettier-ignore
    }
    await page.click(COMMENTS)
    await page.locator(lineOf(root.id)).click()
    /* once the view has stopped */
    const whole = { timeout: 5_000, interval: 200 }
    await expect.poll(() => isWhole(page), whole).toEqual([true, true, true, true, true])
    const linked = await ann.open(`${on.id}?comment=${root.id}`, { width: 1440, height: 900 })
    await expect.poll(() => isWhole(linked), whole).toEqual([true, true, true, true, true])
  })

  it('takes the tool from the empty list, on a computer and in the sheet of a phone', async () => {
    const on = await board()
    const page = await open(ann, on.id)
    await page.click(COMMENTS)
    await page.locator('[data-add-comment]').click()
    await page.waitForSelector('[data-tool="mark"][aria-pressed="true"]')

    const phone = await open(ann, on.id, { width: 390, height: 844 })
    await phone.locator('[data-editor-more]').click()
    await phone.locator('[role="menu"] > [role="menuitem"]:last-of-type').click()
    const empty = await phone.waitForSelector('[data-comments-empty]')
    expect(await empty!.evaluate((el) => el.textContent)).toBe(
      'No comments yetTake Mark, then tap a thing or draw on it.Add a comment',
    )
    await phone.locator('[data-add-comment]').click()
    await isClosed(phone, '[data-comments-empty]')
  })

  it('lets who can only look read both tabs, and nothing more', async () => {
    const on = await board()
    const [open1, solved] = [await on.note('Too loud'), await on.note('Too small', 90)]
    for (const { id } of [open1, solved]) await post(`/api/comments/${id}/replies`, { text: 'I agree' })
    await post(`/api/comments/${solved.id}/resolve`)
    const page = await open(ben, on.id)
    await page.click(COMMENTS)
    const list = '[data-ask-view="comments"]'
    await page.waitForSelector(lineOf(open1.id))
    const has = () => page.$$eval(`${list} textarea, ${list} [data-open-again]`, (all) => all.length)
    const buttons = () => page.$$eval(`${list} button`, (all) => all.map((el) => el.textContent))
    expect(await page.$eval(list, (el) => el.textContent)).toContain('I agree')
    expect([await has(), (await buttons()).filter((words) => /^Solve$/.test(words ?? ''))]).toEqual([0, []])
    await page.click('[data-comments-tab="resolved"]')
    await page.locator(lineOf(solved.id)).click()
    await page.waitForSelector('[data-go-to-it]')
    expect(await has()).toBe(0)
  })
})
