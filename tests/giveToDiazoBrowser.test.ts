import type { Page } from 'puppeteer-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { findBrowserPath } from '../server/screenshot'
import type { AskAnswer } from '../shared/asks'
import type { Canvas, ElementComment } from '../shared/types'
import { nextFrames } from './browser'
import { EditorRig, type EditorPerson } from './editorRig'
import { centre, pinOf, stillBox, THREAD } from './pinRig'
import { RunBoard } from './runRig'

/* "Give it to Diazo" (DIA-171) on pages that stay open, with real presses. Each person here has one
   task. What the server does is in tests/externalClaims.test.ts, and the words of a run in
   tests/waitingAsk.test.tsx. */

const LONG = `Agent ${'with a very long name '.repeat(4)}`.slice(0, 80).trim()
const LIST = '[data-ask-view="comments"]'
const LINE = '[data-agent-line]'
const GIVE = '[data-give-to-diazo]'

describe.skipIf(!findBrowserPath())('a comment that waits goes to Diazo', { timeout: 60_000 }, () => {
  let rig: EditorRig
  let maya: EditorPerson
  let noe: EditorPerson
  let board: RunBoard
  let comments: ElementComment[]

  beforeAll(async () => {
    rig = await EditorRig.start({ ownTier: 1 })
    maya = await rig.signUp('maya-gives@test.dev', 'Maya')
    noe = await rig.signUp('noe-gives@test.dev', 'Noé')
    board = await RunBoard.open(maya.client, 'Given')
    await maya.client.patch(`/api/canvases/${board.canvasId}`, { linkAccess: 'edit' })
    const { pages } = (await (await maya.client.get(`/api/canvases/${board.canvasId}`)).json()) as Canvas
    comments = []
    for (const [at, text] of ['Softer', 'Closer', 'Rounder'].entries()) {
      const place = { pageId: pages![0]!.id, x: 60 + 90 * at, y: 100 }
      const res = await maya.client.post(`/api/canvases/${board.canvasId}/comments`, { ...place, text })
      comments.push((await res.json()) as ElementComment)
    }
    const commentIds = comments.map(({ id }) => id)
    const res = await maya.client.post(`/api/canvases/${board.canvasId}/asks`, { agent: LONG, commentIds })
    expect(((await res.json()) as AskAnswer).asked).toHaveLength(3)
  }, 120_000)
  afterAll(() => rig?.stop())

  const press = async (page: Page, selector: string) => {
    const { x, y } = centre(await stillBox(page, selector))
    await page.mouse.click(x, y)
    await nextFrames(page)
  }
  const lines = (page: Page, inside: string) =>
    page.$$eval(`${inside} ${LINE}`, (all) => all.map((el) => (el as HTMLElement).innerText.replace(/\s+/g, ' ')))
  /** The whole button is in the window, on one line, and it is what one touches there. */
  const isWhole = (page: Page, selector: string, tallest = 40) =>
    page.$eval(
      selector,
      (el, tallest) => {
        const { left, right, top, bottom, height } = el.getBoundingClientRect()
        const at = document.elementFromPoint((left + right) / 2, (top + bottom) / 2)
        return (
          left >= 0 && right <= innerWidth && height <= tallest && el.scrollWidth <= el.clientWidth && el.contains(at)
        )
      },
      tallest,
    )
  /** The clock of the page goes on by so many minutes. */
  const later = (page: Page, minutes: number) =>
    page.evaluate((ms) => {
      const now = Date.now.bind(Date)
      Date.now = () => now() + ms
    }, minutes * 60_000)

  it('from the list, once; with no task left the wall opens and nothing moves', async () => {
    let answer = () => {}
    rig.stub.says(() => new Promise((done) => (answer = () => done({ text: 'Done.' }))))
    const [hers, his] = await Promise.all([maya.open(board.canvasId), noe.open(board.canvasId)])
    await hers.locator('[data-head-comments]').click()
    await hers.waitForFunction((at) => document.querySelectorAll(at).length === 3, {}, `${LIST} ${GIVE}`)
    expect((await lines(hers, LIST))[0]).toBe(`Waiting for ${LONG} Give it to Diazo`)
    expect(await isWhole(hers, `${LIST} ${GIVE}`)).toBe(true)

    /* a page that nobody touches says by itself that nobody has come */
    await later(hers, 24)
    const waited = `Waiting for ${LONG} Asked 24 min ago, not picked up yet. Give it to Diazo`
    await expect.poll(() => lines(hers, LIST)).toEqual([waited, waited, waited])

    /* two presses are one ask, and both people read who has it */
    const row = `[data-thread-row]:has([data-comment-row="${comments[0]!.id}"])`
    /* the last row of the list */
    await hers.$eval(`${row} ${GIVE}`, (el) => el.scrollIntoView({ block: 'center' }))
    const at = centre(await stillBox(hers, `${row} ${GIVE}`))
    await hers.mouse.click(at.x, at.y, { count: 2 })
    await expect.poll(async () => (await board.commentNow(comments[0]!.id))?.targetAgent).toBe('Diazo')
    await his.waitForSelector(`${pinOf('Softer')}[aria-label*="Diazo is on it"]`)
    await hers.waitForFunction((at) => document.querySelectorAll(at).length === 2, {}, `${LIST} ${GIVE}`)
    const ofDiazo = async () => (await board.runs()).filter((run) => run.asked && run.agent === 'Diazo')
    expect(await ofDiazo()).toHaveLength(1)

    /* her one task is spent */
    await press(hers, `${LIST} ${GIVE}`)
    await hers.waitForSelector('::-p-text(Your free Diazo Agent tasks are used up)')
    const left = await Promise.all(comments.slice(1).map(({ id }) => board.commentNow(id)))
    expect(left.map((one) => one?.targetAgent)).toEqual([LONG, LONG])
    expect(await ofDiazo()).toHaveLength(1)
    answer()
  })

  it('from the thread on a phone, by somebody else, and the thread stays', async () => {
    const page = await noe.open(board.canvasId, { width: 390, height: 844 })
    await press(page, pinOf('Closer'))
    await page.waitForSelector(`${THREAD} ${GIVE}`)
    /* in the foot of a phone, it takes a finger */
    expect(await isWhole(page, `${THREAD} ${GIVE}`, 44)).toBe(true)
    expect((await (await page.$(`${THREAD} ${GIVE}`))!.boundingBox())!.height).toBe(44)
    await page.focus(`${THREAD} ${GIVE}`)
    await page.keyboard.press('Enter')
    await page.waitForSelector(`${THREAD} ${GIVE}`, { hidden: true })
    await page.waitForFunction((at) => document.querySelector(at) === document.activeElement, {}, THREAD)
    const [line] = await lines(page, THREAD)
    expect(line).toMatch(/Diazo/)
    const runs = (await board.runs()).filter((run) => run.asked && run.agent === 'Diazo')
    expect(runs.map((run) => run.owner.name).sort()).toEqual(['Maya', 'Noé'])
  })

  it('who can only comment reads the line, with no button', async () => {
    await maya.client.patch(`/api/canvases/${board.canvasId}`, { linkAccess: 'comment' })
    const page = await noe.open(board.canvasId)
    await press(page, pinOf('Rounder'))
    await page.waitForSelector(`${THREAD} ${LINE}`)
    expect(await lines(page, THREAD)).toEqual([`Waiting for ${LONG} Asked just now, not picked up yet.`])
    expect(await page.$(GIVE)).toBeNull()
  })
})
