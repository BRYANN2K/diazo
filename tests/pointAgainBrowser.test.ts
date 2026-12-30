import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot.ts'
import type { Canvas, ElementComment, Frame } from '../shared/types.ts'
import { BAR, LINE } from './barStackRig.ts'
import { nextFrames } from './browser.ts'
import { EditorRig, type EditorPerson } from './editorRig.ts'
import { onScreen, pinOf, pointAt, stillBox, THREAD, TIP } from './pinRig.ts'

/* "Point at it again", with the real pointer and keys over the real server: the thing of a
   comment left its page, and one shows where it is now. What the line says and when:
   tests/commentsPanel.test.tsx. */

const GONE = '[data-gone-thing]'
const LIST = '[data-ask-view="comments"]'
const HOW = 'Click the thing this comment is about. Esc leaves it as it is.'
const WINDOW = '[data-mark-window]'

const page = (things: string) => `<body style="margin:0;background:#fff;font:16px/20px Arial">${things}</body>`
const DOOR =
  '<button data-doop-id="door01" style="position:absolute;left:40px;top:140px;width:120px;height:40px">Start</button>'
const TITLE =
  '<h1 data-doop-id="title1" style="position:absolute;margin:0;left:40px;top:40px;width:300px;height:60px">Hero</h1>'
/* what each press falls on, in the px of the frame, which is at 0, 0 */
const ON_TITLE = { x: 100, y: 70 }
const ON_GROUND = { x: 450, y: 320 }

describe.skipIf(!findBrowserPath())('point at it again', { timeout: 90_000 }, () => {
  let rig: EditorRig
  let ann: EditorPerson
  let ben: EditorPerson

  beforeAll(async () => {
    rig = await EditorRig.start()
    ann = await rig.signUp('again-ann@test.dev', 'Ann')
    ben = await rig.signUp('again-ben@test.dev', 'Ben')
  }, 120_000)
  afterEach(() => rig.closePages())
  afterAll(() => rig?.stop())

  /** A canvas with a comment of Ben on a button, clicked or drawn, which Ann then took away. */
  async function board({ drawn = false } = {}) {
    const send = async <T>(path: string, body: object) => (await (await ann.client.post(path, body)).json()) as T
    const { id } = await send<Canvas>('/api/canvases', { name: 'Again' })
    const frame = await send<Frame>(`/api/canvases/${id}/frames`, {
      ...{ name: 'Landing', x: 0, y: 0, width: 600, height: 400, html: page(TITLE + DOOR) },
    })
    await ann.client.patch(`/api/canvases/${id}`, { linkAccess: 'comment' })
    const { pages = [] } = (await (await ann.client.get(`/api/canvases/${id}`)).json()) as Canvas
    const bbox = { x: 40, y: 140, width: 120, height: 40 }
    const made = drawn
      ? await ben.client.post(`/api/canvases/${id}/marks`, {
          ...{ pageId: pages[0]!.id, frameId: frame.id },
          strokes: [{ kind: 'pen', points: [40, 80, 120, 160].map((x) => ({ x, y: 160 })) }],
          targets: [{ frameId: frame.id, kind: 'element', relation: 'crosses', elementId: 'door01', bbox }],
        })
      : await ben.client.post(`/api/frames/${frame.id}/comments`, {
          ...{ elementId: 'door01', selector: '[data-doop-id="door01"]', snippet: DOOR, text: 'Quieter' },
          ...{ x: 60, y: 150, elementOrigin: { x: 40, y: 140 } },
        })
    const { id: commentId } = (await made.json()) as ElementComment
    if (drawn) await ben.client.patch(`/api/comments/${commentId}/mark`, { note: 'Quieter' })
    const setHtml = (html: string) => ann.client.patch(`/api/frames/${frame.id}`, { html })
    await setHtml(page(TITLE))
    const comments = async () => {
      const room = await ann.client.room(id)
      room.close()
      return (room.messages.find((m) => m.type === 'init') as unknown as { comments: ElementComment[] }).comments
    }
    return { id, commentId, comments, setHtml }
  }

  async function openList(who: EditorPerson, id: string) {
    const page = await who.open(id, { width: 1440, height: 900 })
    page.setDefaultTimeout(8_000)
    await page.waitForSelector('[data-frame-surface] iframe[title="Landing"]')
    await page.locator('[data-head-comments]').click()
    await page.waitForSelector(`${LIST} ${GONE}`)
    return page
  }
  const toolOn = (page: Page) =>
    page.$eval(`${BAR} [data-tool][aria-pressed="true"]`, (el) => (el as HTMLElement).dataset.tool)
  const line = (page: Page) => page.$eval(LINE, (el) => (el as HTMLElement).innerText).catch(() => null)
  const begin = async (page: Page, within = LIST) => {
    await page.locator(`${within} ${GONE} button`).click()
    await expect.poll(() => line(page)).toContain(HOW)
    /* the view goes to the frame */
    await stillBox(page, '[data-frame-surface]')
  }
  const press = async (page: Page, at: { x: number; y: number }) => {
    const { x, y } = await onScreen(page, at)
    await page.mouse.click(x, y)
  }

  it('moves the comment to the thing one clicks, and gives back the tool one had', async () => {
    const on = await board()
    const page = await openList(ann, on.id)
    await page.keyboard.press('h')
    expect(await toolOn(page)).toBe('hand')
    await begin(page)
    expect(await toolOn(page)).toBe('mark')
    await press(page, ON_TITLE)
    await page.waitForSelector(GONE, { hidden: true })
    expect(await toolOn(page)).toBe('hand')
    expect(await line(page)).toBeNull()
    /* the same comment of the same person, on the title now, and no other came */
    const [moved, ...others] = await on.comments()
    expect(others).toEqual([])
    expect(moved).toMatchObject({ id: on.commentId, from: 'Ben', text: 'Quieter', elementId: 'title1' })
    expect(await page.$(WINDOW)).toBeNull()
    const pin = await stillBox(page, pinOf('Quieter'))
    const at = await onScreen(page, ON_TITLE)
    expect(Math.hypot(pin.x + pin.width / 2 - at.x, pin.y + pin.height / 2 - at.y)).toBeLessThan(2)
  })

  it('puts a drawn comment on another thing, where its ink shows no more', async () => {
    const on = await board({ drawn: true })
    const page = await openList(ann, on.id)
    const [before] = await on.comments()
    const inkNow = () => page.$$eval('[data-ink]', (all) => all.length)
    await pointAt(page, pinOf('Quieter'))
    await expect.poll(inkNow, { timeout: 5_000 }).toBe(1)
    await begin(page)
    await press(page, ON_TITLE)
    await page.waitForSelector(GONE, { hidden: true })
    expect(await on.comments()).toMatchObject([
      { id: on.commentId, from: 'Ben', elementId: 'title1', ink: before!.ink },
    ])
    const at = await onScreen(page, ON_TITLE)
    const pin = await stillBox(page, pinOf('Quieter'))
    expect(Math.hypot(pin.x + pin.width / 2 - at.x, pin.y + pin.height / 2 - at.y)).toBeLessThan(2)
    await pointAt(page, pinOf('Quieter'))
    /* the tip says that the pin knows it is pointed at */
    await page.waitForSelector(TIP)
    expect(await inkNow()).toBe(0)
  })

  it('does nothing for a click on nothing and a press that moves, then takes the next click', async () => {
    const on = await board()
    const page = await openList(ann, on.id)
    const [before] = await on.comments()
    await begin(page)
    await press(page, ON_GROUND)
    await press(page, { x: 300, y: 450 })
    const from = await onScreen(page, ON_TITLE)
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(from.x + 60, from.y + 10, { steps: 4 })
    await page.mouse.up()
    /* each click asks the frame what is there: a last one that the page takes comes after them */
    await nextFrames(page)
    expect(await page.$$('[data-ink]')).toHaveLength(0)
    expect(await page.$(WINDOW)).toBeNull()
    expect(await line(page)).toContain(HOW)
    expect(await on.comments()).toEqual([before])
    await press(page, ON_TITLE)
    await page.waitForSelector(GONE, { hidden: true })
    expect((await on.comments()).map((c) => [c.id, c.elementId])).toEqual([[on.commentId, 'title1']])
  })

  it('Esc leaves it as it is, and gives back the tool one had', async () => {
    const on = await board()
    const page = await openList(ann, on.id)
    const [before] = await on.comments()
    await page.keyboard.press('h')
    await begin(page)
    await page.keyboard.press('Escape')
    await page.waitForSelector(LINE, { hidden: true })
    expect(await toolOn(page)).toBe('hand')
    expect(await page.$(`${LIST} ${GONE}`)).not.toBeNull()
    expect(await on.comments()).toEqual([before])
    /* and Mark is itself again */
    await page.keyboard.press('m')
    await expect.poll(() => line(page)).toContain('Click a thing, or draw on it.')
  })

  it('is in the thread too, which closes, for somebody who can only comment', async () => {
    const on = await board()
    const page = await openList(ben, on.id)
    /* somebody else's words open their thread: Ben answers himself first */
    await ann.client.post(`/api/comments/${on.commentId}/replies`, { text: 'Which one?' })
    await page.locator(pinOf('Quieter')).click()
    await page.waitForSelector(`${THREAD} ${GONE}`)
    await begin(page, THREAD)
    expect(await page.$(THREAD)).toBeNull()
    await press(page, ON_TITLE)
    await page.waitForSelector(GONE, { hidden: true })
    expect((await on.comments()).find((c) => !c.parentId)).toMatchObject({ elementId: 'title1', from: 'Ben' })
    expect(await page.$(THREAD)).toBeNull()
  })

  it('the line goes by itself when the thing comes back, and the pin with it', async () => {
    const on = await board()
    const page = await openList(ann, on.id)
    await on.setHtml(`<body style="margin:0">${TITLE}${DOOR.replace('left:40px', 'left:240px')}</body>`)
    await page.waitForSelector(GONE, { hidden: true })
    /* it moved, so its pin is on its corner */
    const at = await onScreen(page, { x: 240, y: 140 })
    await expect
      .poll(async () => {
        const pin = await stillBox(page, pinOf('Quieter'))
        return Math.hypot(pin.x + pin.width / 2 - at.x, pin.y + pin.height / 2 - at.y) < 2
      })
      .toBe(true)
  })
})
