import type { Page } from 'puppeteer-core'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { findBrowserPath } from '../server/screenshot.ts'
import type { Canvas, ElementComment, Frame } from '../shared/types.ts'
import { EditorRig, type EditorPerson } from './editorRig.ts'
import { pinOf, THREAD, THREAD_FIELD } from './pinRig.ts'
import { COMMENTS } from './rightHeadRig.ts'

/* "Open again", with the pointer and the keys, for everybody on the canvas, and what a link to
   a solved comment shows. What the server does: tests/openAgain.test.ts, tests/comments.test.ts. */

const NOTICE = '[data-slot="toast"]'
const NOTICE_ACTION = '[data-slot="toast-action"]'
const OPEN_AGAIN = '[data-open-again]'
const LINES = '[data-comment-row]'

/** The words of each line of the list, in the tab that is open. */
const listed = (page: Page) => page.$$eval(`${LINES} [data-row-words]`, (all) => all.map((el) => el.textContent))
const openTab = (page: Page) =>
  page.evaluate(
    () => [...document.querySelectorAll('[aria-pressed="true"], [aria-selected="true"]')].map((el) => el.textContent), // prettier-ignore
  )
const notice = async (page: Page) => {
  await page.waitForSelector(NOTICE)
  return page.$$eval(NOTICE, (all) => all.map((el) => el.textContent))
}
const button = (words: string, inside = '') => `${inside} ::-p-xpath(.//button[starts-with(., "${words}")])`

describe.skipIf(!findBrowserPath())('a solved comment, opened again', { timeout: 40_000 }, () => {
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

  const post = async <T>(path: string, body: object = {}, by = ann) =>
    (await (await by.client.post(path, body)).json()) as T

  /** Two pages, a frame on the second, and on it a comment with an answer, solved. */
  async function board(linkAccess: 'view' | 'comment' = 'comment') {
    const { id, pages: first } = await post<Canvas>('/api/canvases', { name: 'Again' })
    const second = `${id}:second`
    const pages = [{ ...first![0]!, name: 'First' }, { id: second, name: 'Second' }] // prettier-ignore
    await ann.client.put(`/api/canvases/${id}/pages`, { pages, expectedPages: first })
    const html = '<body style="margin:0"><h1 style="margin:0;height:300px">Notes</h1></body>'
    const at = { x: 0, y: 0, width: 600, height: 300 }
    const frame = await post<Frame>(`/api/canvases/${id}/frames`, { name: 'Hero', pageId: second, html, ...at })
    await ann.client.patch(`/api/canvases/${id}`, { linkAccess })
    const place = { selector: 'h1', snippet: '', x: 300, y: 150 }
    const comment = await post<ElementComment>(`/api/frames/${frame.id}/comments`, { ...place, text: 'Too small' })
    await post(`/api/comments/${comment.id}/replies`, { text: 'I agree' })
    const solve = () => post(`/api/comments/${comment.id}/resolve`)
    await solve()
    const linkTo = (which: string) => `${id}?frame=${frame.id}&comment=${which}`
    return { id, frame, comment, solve, link: linkTo(comment.id), linkTo }
  }
  const secondPage = async (page: Page) => {
    await page.click('[title="Second"]')
    await page.waitForSelector('[data-frame-surface] iframe')
  }
  const showsNoPin = (page: Page) => page.$('[data-comment-pin]').then((el) => !el)

  it('from its line, with the keys: the pin and the answers are back for everybody', async () => {
    const on = await board()
    const [page, other] = await Promise.all([ben.open(on.id), ann.open(on.id)])
    for (const of of [page, other]) await secondPage(of)
    expect(await showsNoPin(page)).toBe(true)
    await page.click(COMMENTS)
    await page.locator('[data-comments-tab="resolved"]').click()
    await page.waitForSelector(LINES)
    expect(await listed(page)).toEqual(['Too small'])
    expect(await page.$(OPEN_AGAIN)).toBeNull()
    await page.focus(LINES)
    await page.keyboard.press('Enter')
    await page.waitForSelector(OPEN_AGAIN)
    for (let i = 0; i < 12 && !(await page.$(`${OPEN_AGAIN}:focus`)); i++) await page.keyboard.press('Tab')
    await page.keyboard.press('Enter')

    for (const of of [page, other]) await of.waitForSelector(pinOf('Too small'))
    await page.waitForSelector(LINES, { hidden: true })
    await other.click(COMMENTS)
    await expect.poll(() => listed(other)).toEqual(['Too small'])
    await other.click(pinOf('Too small'))
    await other.waitForFunction((el) => document.querySelector(el)?.textContent?.includes('I agree'), {}, THREAD)
    expect(await page.$(NOTICE)).toBeNull()
  })

  it('from its thread, where Solve was, which keeps the keyboard', async () => {
    const on = await board()
    await post(`/api/comments/${on.comment.id}/open-again`)
    const page = await ben.open(on.link)
    await page.waitForSelector(THREAD_FIELD)
    expect(await page.$(OPEN_AGAIN)).toBeNull()
    /* somebody else solves it while one reads it */
    await on.solve()
    await page.waitForSelector(`${THREAD} ${OPEN_AGAIN}`)
    expect(await page.$(button('Solve', THREAD))).toBeNull()
    await page.click(`${THREAD} ${OPEN_AGAIN}`)
    await page.waitForSelector(button('Solve', THREAD))
    expect(await page.$(OPEN_AGAIN)).toBeNull()
    expect(await page.evaluate((el) => !!document.activeElement?.closest(el), THREAD)).toBe(true)
  })

  it('a link to it goes to its place and says that it is solved, and "Show it" opens the list on its line', async () => {
    const on = await board()
    const page = await ben.open(on.link)
    expect(await notice(page)).toEqual(['This comment is solvedShow it'])
    await page.waitForSelector('[data-frame-surface] iframe')
    expect(await page.$(THREAD)).toBeNull()
    await page.click(NOTICE_ACTION)
    await page.waitForSelector(`${LINES}[aria-current="true"]`)
    expect(await listed(page)).toEqual(['Too small'])
    expect((await openTab(page)).some((words) => words?.startsWith('Solved'))).toBe(true)
    /* the link is read once: one stays on the page where one goes */
    await page.click('[title="First"]')
    await page.waitForSelector('[data-frame-surface]', { hidden: true })
    await new Promise((done) => setTimeout(done, 300))
    expect(await page.$('[data-frame-surface]')).toBeNull()
  })

  it('a link to one that nobody has says so, on its frame', async () => {
    const on = await board()
    const page = await ben.open(on.linkTo('never-there'))
    expect(await notice(page)).toEqual(['This comment is not here any more.'])
    await page.waitForSelector('[data-frame-surface] iframe')
  })

  it('who can only look, and a guest, read the notice and cannot open it', async () => {
    const on = await board('view')
    const page = await ben.open(on.link)
    expect(await notice(page)).toEqual(['This comment is solvedShow it'])
    await page.click(NOTICE_ACTION)
    await page.waitForSelector(LINES)
    expect(await page.$(OPEN_AGAIN)).toBeNull()

    const guest = await rig.guest()
    const [solved, gone] = [await guest.open(on.link), await guest.open(on.linkTo('never-there'))]
    expect(await notice(solved)).toEqual(['This comment is solved'])
    expect(await notice(gone)).toEqual(['This comment is not here any more.'])
    for (const of of [solved, gone]) await of.waitForSelector('[data-frame-surface] iframe')
  })
})
