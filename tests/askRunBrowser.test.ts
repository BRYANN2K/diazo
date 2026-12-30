import type { Page } from 'puppeteer-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { findBrowserPath } from '../server/screenshot'
import type { Canvas, ElementComment } from '../shared/types'
import { nextFrames } from './browser'
import { toRuns } from './doors'
import { EditorRig, type EditorPerson } from './editorRig'
import { pinOf, stillBox, THREAD } from './pinRig'
import { RunBoard } from './runRig'

/* The comments an outside agent does as one run (DIA-170), with an agent over MCP and the pages of
   two people that stay open. What the server does is in tests/externalClaimsHttp.test.ts. */

const AGENT = 'Claude Code'
const CARD = '[data-run-card="running"]'
const LIST = '[data-ask-view="comments"]'
const STOP = '[data-ask-stop]'
const STOPPED = '[data-ask-stopped]'

describe.skipIf(!findBrowserPath())('the comments an agent does, as one run', () => {
  let rig: EditorRig
  let maya: EditorPerson
  let noe: EditorPerson

  beforeAll(async () => {
    rig = await EditorRig.start()
    maya = await rig.signUp('maya-one-run@test.dev', 'Maya')
    noe = await rig.signUp('noe-one-run@test.dev', 'Noé')
  }, 120_000)
  afterAll(() => rig?.stop())

  async function begin(...texts: string[]) {
    const board = await RunBoard.open(maya.client, 'One run')
    await maya.client.patch(`/api/canvases/${board.canvasId}`, { linkAccess: 'edit' })
    const comments: ElementComment[] = []
    const { pages } = (await (await maya.client.get(`/api/canvases/${board.canvasId}`)).json()) as Canvas
    /* apart, so that each pin can be pressed */
    for (const [at, text] of texts.entries()) {
      const place = { pageId: pages![0]!.id, x: 100 + 150 * at, y: 100 }
      const res = await maya.client.post(`/api/canvases/${board.canvasId}/comments`, { ...place, text })
      comments.push((await res.json()) as ElementComment)
    }
    const calls = (name: string, args: Record<string, unknown> = {}) =>
      rig.callTool(maya, name, { canvas_id: board.canvasId, agent_name: AGENT, ...args })
    const ask = async () => {
      const commentIds = comments.map((c) => c.id)
      const res = await maya.client.post(`/api/canvases/${board.canvasId}/asks`, { agent: AGENT, commentIds })
      const { ask: made } = (await res.json()) as { ask: { id: string } }
      await calls('get_review', { review_id: made.id, claim: true, include_images: false })
    }
    return { board, comments, calls, ask }
  }

  const words = (page: Page, selector: string) =>
    page.$$eval(selector, (all) => all.map((el) => (el as HTMLElement).innerText.replace(/\s+/g, ' ').trim()))
  /* two boxes side by side read as two words: "A softer title , 1 of 3" */
  const says = (page: Page, selector: string) =>
    page
      .$eval(selector, (el) => (el as HTMLElement).innerText.replace(/\s+/g, ' ').replace(' ,', ',').trim())
      .catch(() => '')
  const openList = async (page: Page) => {
    await page.locator('[data-head-comments]').click()
    await page.waitForSelector(LIST)
  }
  /** A real press, in the middle of what one sees. */
  async function press(page: Page, selector: string) {
    const { x, y, width, height } = await stillBox(page, selector)
    await page.mouse.click(x + width / 2, y + height / 2)
    await nextFrames(page)
  }
  const cards = (page: Page) => page.$$eval('[data-run-card]', (all) => all.length)

  it(
    'one card says whose comments, which one and how far, and Stop in the list ends it',
    { timeout: 90_000 },
    async () => {
      const { board, comments, calls, ask } = await begin('A softer title', 'More air here', 'Round the corners')
      const [hers, his] = await Promise.all([maya.open(board.canvasId), noe.open(board.canvasId)])
      await Promise.all([openList(hers), openList(his)])
      await ask()
      await Promise.all([hers, his].map((page) => page.waitForSelector(CARD)))
      const [title, meta] = ['[data-run-card-title] .sr-only', '[data-run-card-meta]']
      expect(await says(hers, title)).toBe('Claude Code on your comments')
      expect(await says(his, title)).toBe('Claude Code on Maya’s comments')
      expect(await says(hers, meta)).toContain('A softer title, 1 of 3')

      await calls('resolve_comment', { comment_id: comments[0]!.id })
      await expect.poll(() => says(hers, meta)).toContain('More air here, 2 of 3')
      /* what it says goes in the same run: still one card */
      await calls('set_status', { status: 'Giving it air' })
      expect([await cards(hers), await cards(his)]).toEqual([1, 1])

      /* the two that are left have Stop, and one press ends the whole ask */
      expect(await words(hers, `${LIST} ${STOP}`)).toEqual(['Stop', 'Stop'])
      await press(his, `${LIST} ${STOP}`)
      for (const page of [hers, his]) {
        await page.waitForFunction((at) => document.querySelectorAll(at).length === 2, {}, `${LIST} ${STOPPED}`)
        for (const line of await words(page, `${LIST} ${STOPPED}`))
          expect(line).toBe('Claude Code stopped By Noé, after less than a minute. Nothing changed. Ask again')
        expect(await page.$(STOP)).toBeNull()
      }
      expect((await board.commentNow(comments[0]!.id))?.resolvedBy).toBe(AGENT)
      for (const { id } of comments.slice(1)) {
        expect(await board.commentNow(id)).not.toHaveProperty('targetAgent')
        expect(await board.commentNow(id)).not.toHaveProperty('claimedBy')
      }

      /* Ask again, beside one comment, asks for that one: a run of its own */
      await press(hers, `${LIST} ${STOPPED} [data-ask-again]`)
      await hers.waitForFunction((at) => document.querySelectorAll(at).length === 1, {}, `${LIST} ${STOPPED}`)
      expect((await board.runs()).map((run) => [run.state, run.asked?.comments.length]).sort()).toEqual([
        ['queued', 1],
        ['stopped', 3],
      ])
    },
  )

  it('Stop is in the thread and in the run too, which has each comment', { timeout: 90_000 }, async () => {
    const { board, comments, calls, ask } = await begin('A softer title', 'More air here', 'Round the corners')
    const page = await maya.open(board.canvasId)
    await ask()
    await calls('resolve_comment', { comment_id: comments[0]!.id })

    /* the run has each of them: done, being done, next */
    await toRuns(page)
    await press(page, '[data-run-row]')
    await page.waitForSelector('[data-run-detail="running"] [data-run-comments]')
    const each = () =>
      page.$$eval('[data-run-comments] > li', (all) =>
        all.map((el) => [el.getAttribute('data-asked'), el.textContent!.trim()]),
      )
    expect(await each()).toEqual([
      ['done', 'A softer title, done'],
      ['on', 'More air here, being done'],
      ['next', 'Round the corners, next'],
    ])
    expect(await words(page, '[data-run-actions] [data-run-stop]')).toEqual(['Stop'])

    /* its thread, opened from its pin */
    await press(page, pinOf('More air here'))
    await page.waitForSelector(`${THREAD} ${STOP}`)
    await press(page, `${THREAD} ${STOP}`)
    await page.waitForSelector(`${THREAD} ${STOPPED}`)
    expect(await says(page, `${THREAD} ${STOPPED}`)).toBe(
      'Claude Code stopped By Maya, after less than a minute. Nothing changed. Ask again',
    )
    await page.waitForSelector('[data-run-detail="stopped"]')
    /* the thread stays, and its Ask again asks for this comment alone */
    await press(page, `${THREAD} [data-ask-again]`)
    await page.waitForSelector(`${THREAD} ${STOPPED}`, { hidden: true })
    await expect.poll(async () => (await board.commentNow(comments[1]!.id))?.targetAgent).toBe(AGENT)
    expect(await board.commentNow(comments[2]!.id)).not.toHaveProperty('targetAgent')
  })

  it('who can only comment reads it, with no button', { timeout: 90_000 }, async () => {
    const { board, ask } = await begin('A softer title', 'More air here')
    await maya.client.patch(`/api/canvases/${board.canvasId}`, { linkAccess: 'comment' })
    const page = await noe.open(board.canvasId)
    await press(page, pinOf('A softer title'))
    await ask()
    await page.waitForSelector(`${THREAD} ::-p-text(Claude Code is on it)`)
    expect(await page.$(STOP)).toBeNull()
    const [run] = await board.runs()
    expect((await noe.client.post(`/api/runs/${run!.id}/stop`)).status).toBe(403)
    await maya.client.post(`/api/runs/${run!.id}/stop`)
    await page.waitForSelector(`${THREAD} ${STOPPED}`)
    expect(await says(page, `${THREAD} ${STOPPED}`)).toContain('By Maya')
    expect(await page.$('[data-ask-again]')).toBeNull()
  })
})
