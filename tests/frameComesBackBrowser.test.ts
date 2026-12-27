import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot.ts'
import type { Canvas, ElementComment, Frame } from '../shared/types.ts'
import { EditorRig, type EditorPerson } from './editorRig.ts'
import { COMMENTS } from './rightHeadRig.ts'

/* A frame deleted with the keyboard and brought back with ⌘Z, in the editor and
   over the real server: its pin, what was drawn over it and the count, in a tab
   that was there from the start, in one opened while the frame was gone, and by
   the link to each comment. The server's part is in tests/comments.test.ts. */

const PIN = '[data-comment-ui] [data-who]'
const BADGE = '[data-ink-badge]'

describe.skipIf(!findBrowserPath())('a frame brought back with undo', { timeout: 60_000 }, () => {
  let rig: EditorRig
  let ann: EditorPerson

  beforeAll(async () => {
    rig = await EditorRig.start()
    ann = await rig.signUp('back-ann@test.dev', 'Ann')
  }, 120_000)
  afterAll(() => rig?.stop())

  it('has its pin, its drawing and its count again, in both tabs and by the links', async () => {
    const send = async <T>(path: string, body: object) => (await (await ann.client.post(path, body)).json()) as T
    const canvas = await send<Canvas>('/api/canvases', { name: 'Back' })
    const pageId = canvas.pages![0]!.id
    const url = `/api/canvases/${canvas.id}`
    const shape = { html: '<h1 style="margin:40px">Hero</h1>', x: 0, y: 0, width: 400, height: 300 }
    const frame = await send<Frame>(`${url}/frames`, { name: 'Hero', ...shape })
    const pinned = await send<ElementComment>(`/api/frames/${frame.id}/comments`, { x: 60, y: 200, text: 'Too small' })
    const points = [
      { x: 40, y: 40 },
      { x: 160, y: 90 },
    ]
    const drawn = await send<ElementComment>(`${url}/marks`, {
      pageId,
      frameId: frame.id,
      strokes: [{ kind: 'pen', points }],
    })

    /** With the pen on, a page shows what was drawn. */
    const withPen = async (page: Page) => {
      await page.keyboard.press('m')
      return page
    }
    const sees = (page: Page, open: number) =>
      page.waitForFunction(
        (pin, badge, head, n) =>
          document.querySelectorAll(pin).length === Math.min(n, 1) &&
          document.querySelectorAll(badge).length === Math.min(n, 1) &&
          document.querySelector(head)?.textContent === (n ? String(n) : ''),
        { timeout: 8000 },
        PIN,
        BADGE,
        COMMENTS,
        open,
      )
    const early = await withPen(await ann.open(canvas.id))
    await sees(early, 2)

    /* the frame is picked by its name, as with the pointer */
    await early.keyboard.press('v')
    await early.click('[data-frame-title]')
    await early.keyboard.press('Backspace')
    await early.waitForSelector('[data-frame-title]', { hidden: true })
    await withPen(early)
    await sees(early, 0)
    const late = await withPen(await ann.open(canvas.id))
    await sees(late, 0)

    await early.bringToFront()
    await early.keyboard.down('Control')
    await early.keyboard.press('z')
    await early.keyboard.up('Control')
    for (const page of [early, late]) {
      await page.bringToFront()
      await sees(page, 2)
    }
    const { frames } = (await (await ann.client.get(url)).json()) as Canvas
    expect(frames.map((f) => f.id)).toEqual([frame.id])

    const size = { width: 1400, height: 900 }
    const toPin = await ann.visit(`/c/${canvas.id}?frame=${frame.id}&comment=${pinned.id}`, size, 'en')
    await toPin.waitForSelector('[data-comment-popover]')
    const toInk = await ann.visit(`/c/${canvas.id}?page=${pageId}&comment=${drawn.id}`, size, 'en')
    await toInk.waitForSelector(`[data-mark-note-open="${drawn.id}"]`)
  })
})
