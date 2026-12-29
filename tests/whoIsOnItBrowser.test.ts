import { afterAll, beforeAll, expect, describe, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot.ts'
import type { AskAnswer } from '../shared/asks.ts'
import type { Canvas, ElementComment, Frame } from '../shared/types.ts'
import { openSettings, toRuns } from './doors.ts'
import { EditorRig, type EditorPerson } from './editorRig.ts'
import { inkBoxes, onScreen, pinNames, pinOf, stillBox, THREAD, waitForInk } from './pinRig.ts'

/* Who is on a comment, over the real server: an outside agent takes three drawings and solves them
   one by one, and the two people who look at the canvas see the same, with no reload. */

const HTML = '<body style="margin:0;background:#fff"><h1 style="margin:0;height:300px">Hero</h1></body>'
const FRAME = { name: 'Hero', x: 0, y: 0, width: 400, height: 300 }
const AGENT = 'Claude Code'
const NOTES = ['Too far left', 'Too small', 'Too dark'] as const

describe.skipIf(!findBrowserPath())('who is on a comment', { timeout: 60_000 }, () => {
  let rig: EditorRig
  let ann: EditorPerson
  let ben: EditorPerson

  beforeAll(async () => {
    rig = await EditorRig.start({ env: { REQUIRE_EMAIL_VERIFICATION: 'false' } })
    ann = await rig.signUp('on-it-ann@test.dev', 'Ann')
    ben = await rig.signUp('on-it-ben@test.dev', 'Ben')
  }, 120_000)
  afterAll(() => rig?.stop())

  const line = (page: Page) =>
    page.waitForSelector(`${THREAD} [data-agent-line]`).then((el) => el!.evaluate((e) => (e as HTMLElement).innerText))

  it('takes the answer to a question with one press or with words, from the thread, the list and the runs', async () => {
    const send = async <T>(path: string, body: object) => {
      const res = await ann.client.post(path, body)
      expect(res.status, path).toBeLessThan(300)
      return (await res.json()) as T
    }
    const { id } = await send<Canvas>('/api/canvases', { name: 'Asked back' })
    const url = `/api/canvases/${id}`
    await ann.client.patch(url, { linkAccess: 'edit' })
    const frame = await send<Frame>(`${url}/frames`, { ...FRAME, html: HTML })
    const notes = ['Softer title', 'Less air', 'Rounder corners']
    const ids: string[] = []
    for (const [i, text] of notes.entries()) {
      const place = { selector: 'h1', x: 60 + i * 120, y: 60, text }
      ids.push((await send<ElementComment>(`/api/frames/${frame.id}/comments`, place)).id)
    }
    const on = { canvas_id: id, agent_name: AGENT }
    await rig.callTool(ann, 'set_status', { ...on, status: 'Looking' })
    await send(`${url}/asks`, { agent: AGENT, commentIds: ids })

    const [page, other] = [await ann.open(id), await ben.open(id)]
    const yellow = '[data-right-column] [role="tab"] [data-who="you"]'
    for (const one of [page, other]) expect(await one.$(yellow)).toBeNull()
    await rig.callTool(ann, 'get_review', { ...on, comment_ids: ids, claim: true })
    for (const comment_id of ids)
      await rig.callTool(ann, 'reply_to_comment', {
        ...on,
        comment_id,
        text: 'Only this one, or all of them?',
        choices: ['Only this', 'Both'],
      })
    for (const one of [page, other]) await one.waitForSelector(yellow)

    const CHOICE = '[data-question-choice]'
    const press = (within: string, words: string) => page.locator(`${within} ${CHOICE}::-p-text(${words})`).click()
    const gone = (one: Page, within: string) => one.waitForSelector(`${within} ${CHOICE}`, { hidden: true })
    /* in the thread of its pin, with the pointer */
    /* the three are on one element: the keys open this pin, whichever lies on top */
    await stillBox(page, pinOf(notes[0]!))
    await page.focus(pinOf(notes[0]!))
    await page.keyboard.press('Enter')
    await press(`[data-comment-popover="${ids[0]}"]`, 'Both')
    await gone(page, THREAD)
    await page.waitForFunction((el) => document.querySelector(el)?.textContent?.includes('Both'), {}, THREAD)
    await page.keyboard.press('Escape')
    /* the agent does the one that was answered: only questions are left in its run again */
    const does = async (comment_id: string) => {
      await rig.callTool(ann, 'get_review', { ...on, comment_ids: [comment_id], claim: true })
      await rig.callTool(ann, 'resolve_comment', { ...on, comment_id })
    }
    await does(ids[0]!)

    /* the card of the run, while the tab Agent is not in view: "Answer" opens the first question left */
    await openSettings(page)
    await page.locator('[data-run-card="needs_input"] [data-run-card-action]').click()
    await page.waitForSelector(`[data-comment-popover="${ids[1]}"] ${CHOICE}`)
    /* with the keys: the button, then the field of the thread has them */
    await page.focus(`[data-comment-popover="${ids[1]}"] ${CHOICE}`)
    await page.keyboard.press('Enter')
    await gone(page, THREAD)
    await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).toBe('TEXTAREA')
    await page.keyboard.press('Escape')
    await does(ids[1]!)

    /* from Runs, and then words of one's own */
    await toRuns(page)
    await page.locator('[data-right-column] [data-run-row]').click()
    await page.locator('[data-right-column] [data-run-answer]').click()
    await page.waitForSelector(`[data-comment-popover="${ids[2]}"] ${CHOICE}`)
    await page.locator(`${THREAD} textarea`).click()
    await page.keyboard.type('Only the big ones')
    await page.keyboard.press('Enter')
    for (const one of [page, other]) await one.waitForSelector(yellow, { hidden: true })
    await gone(page, THREAD)
  })

  it('goes from one to the next for everybody: the square, the words, the ink', async () => {
    const send = async <T>(path: string, body: object, by = ann) => {
      const res = await by.client.post(path, body)
      expect(res.status, path).toBeLessThan(300)
      return (await res.json()) as T
    }
    const { id, pages } = await send<Canvas>('/api/canvases', { name: 'On it' })
    const url = `/api/canvases/${id}`
    await ann.client.patch(url, { linkAccess: 'edit' })
    const frame = await send<Frame>(`${url}/frames`, { ...FRAME, html: HTML })
    const drawn: string[] = []
    for (const [i, note] of NOTES.entries()) {
      const y = 60 + i * 80
      const mark = await send<ElementComment>(`${url}/marks`, {
        pageId: pages![0]!.id,
        strokes: [
          {
            kind: 'pen',
            points: [
              { x: 60, y },
              { x: 260, y },
            ],
          },
        ],
        frameId: frame.id,
        frame: { ...FRAME, updatedAt: frame.updatedAt },
      })
      expect((await ann.client.patch(`/api/comments/${mark.id}/mark`, { note })).status).toBe(200)
      drawn.push(mark.id)
    }
    /* it has worked on the canvas, so it can be asked */
    await rig.callTool(ann, 'set_status', { canvas_id: id, status: 'Looking', agent_name: AGENT })
    const { asked } = await send<AskAnswer>(`${url}/asks`, { agent: AGENT, commentIds: drawn })
    expect(asked).toHaveLength(3)

    const both = [await ann.open(id), await ben.open(id)]
    /* Ann wrote them and asked: what the agent solved stays black for her until she opens it */
    const names = async (wanted: string[], solved: number[] = []) => {
      const black = solved.map((i) => `Ann: ${NOTES[i]}. Solved by ${AGENT}`)
      for (const [i, page] of both.entries())
        await expect.poll(async () => (await pinNames(page)).sort()).toEqual([...wanted, ...(i ? [] : black)].sort())
    }
    /** The one drawing on the page is the one at this height, on both screens. */
    const inkAt = async (y: number) => {
      for (const page of both) {
        await page.mouse.move(330, 700)
        const wanted = (await onScreen(page, { x: 60, y })).y
        await expect.poll(async () => (await inkBoxes(page)).map((box) => Math.round(box.y - wanted))).toEqual([0])
      }
    }
    await names(NOTES.map((note) => `Ann: ${note}. Waiting for ${AGENT}`))
    for (const page of both) await waitForInk(page, 0)

    const { canvas_id, agent_name } = { canvas_id: id, agent_name: AGENT }
    await rig.callTool(ann, 'get_review', { canvas_id, agent_name, comment_ids: drawn, claim: true })
    await names([
      `Ann: ${NOTES[0]}. ${AGENT} is on it`,
      `Ann: ${NOTES[1]}. Next for ${AGENT}`,
      `Ann: ${NOTES[2]}. Next for ${AGENT}`,
    ])
    await inkAt(60)

    /* the thread says the same, and an answer changes nothing of it */
    const [page] = both as [Page]
    await stillBox(page, pinOf(NOTES[1]))
    await page.click(pinOf(NOTES[1]))
    expect(await line(page)).toContain('Next')
    await send(`/api/comments/${drawn[1]}/replies`, { text: 'A little, no more' }, ben)
    await page.waitForFunction((el) => document.querySelector(el)?.textContent?.includes('no more'), {}, THREAD)
    expect(await line(page)).toContain('Next')

    /* solved: the next one, in the open thread too */
    await rig.callTool(ann, 'resolve_comment', { canvas_id, agent_name, comment_id: drawn[0] })
    await expect.poll(() => line(page)).toContain(`${AGENT} is on it`)
    await page.keyboard.press('Escape')
    await names([`Ann: ${NOTES[1]}. 1 reply. ${AGENT} is on it`, `Ann: ${NOTES[2]}. Next for ${AGENT}`], [0])
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    await inkAt(140)
    for (const comment_id of drawn.slice(1))
      await rig.callTool(ann, 'resolve_comment', { canvas_id, agent_name, comment_id })
    const last = [
      `Ann: ${NOTES[0]}. Solved by ${AGENT}`,
      `Ann: ${NOTES[1]}. 1 reply. Solved by ${AGENT}`,
      `Ann: ${NOTES[2]}. Solved by ${AGENT}`,
    ]
    await expect.poll(async () => (await pinNames(both[0]!)).sort()).toEqual(last.sort())
    await expect.poll(() => pinNames(both[1]!)).toEqual([])
    for (const one of both) await waitForInk(one, 0)
  })
})
