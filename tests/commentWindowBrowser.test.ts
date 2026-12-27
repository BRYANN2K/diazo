import path from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { Client as McpClient } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot.ts'
import type { Canvas, ElementComment } from '../shared/types.ts'
import { EditorRig, type EditorPerson } from './editorRig.ts'
import { until } from './harness.ts'
import { COMMENTS } from './rightHeadRig.ts'
import { RunBoard } from './runRig.ts'
import { solvesComments } from './stubModel.ts'

/* An open comment that a hundred and twenty others followed, in the editor and
   over the real server: in the tab that saw them all arrive, in the same tab
   once the server has started again, and by its link. Beside it, a request to
   Diazo of ten weeks ago, which must start nobody. */

const LATER = 120
const TEN_WEEKS = 70 * 24 * 3600_000
const THREAD = ['The title is too small', 'Agreed', 'Me too']
const ASKED = '@Diazo make the title bigger'

const POPOVER = '[data-comment-popover]'

/** The pins of the page in view: the letter, and what its name says after the words. */
const pins = (page: Page) =>
  page.$$eval('[data-comment-pin]', (all) =>
    all.map((el) => `${el.textContent} ${el.getAttribute('aria-label')?.split('. ').at(-1)}`).sort(),
  )

/** Click a pin, by the comment it is of. */
async function clickPin(page: Page, text: string) {
  const pin = await page.waitForSelector(`[data-comment-pin][aria-label*="${text}"]`)
  await pin!.click()
  await page.waitForSelector(POPOVER)
}

const said = (page: Page) => page.$eval(POPOVER, (el) => (el as HTMLElement).innerText)

/** The open threads that the list shows, by their words. Closed again after: it
 *  lies over the pins. */
async function listed(page: Page): Promise<string[]> {
  await page.click(COMMENTS)
  await page.waitForSelector('[role=button] .line-clamp-3')
  const rows = await page.$$eval('[role=button] .line-clamp-3', (all) => all.map((el) => el.textContent ?? ''))
  await page.click('[data-column-close]')
  await page.waitForSelector('[role=button] .line-clamp-3', { hidden: true })
  return rows
}

describe.skipIf(!findBrowserPath())('an open comment, a hundred and twenty comments later', { timeout: 90_000 }, () => {
  let rig: EditorRig
  let ann: EditorPerson

  beforeAll(async () => {
    rig = await EditorRig.start({ ownTier: 5 })
    ann = await rig.signUp('window-ann@test.dev', 'Ann')
  }, 120_000)

  afterAll(() => rig?.stop())

  const used = async () => ((await (await ann.client.get('/api/agent-allowance')).json()) as { used: number }).used

  it('is in the count, the list, on the page, by its link and for an agent, before and after a start', async () => {
    const board = await RunBoard.open(ann.client, 'Notes')
    const url = `/api/canvases/${board.canvasId}`
    const { pages: first } = (await (await ann.client.get(url)).json()) as Canvas
    const pages = [...first!, { id: 'later', name: 'Later' }]
    expect((await ann.client.put(`${url}/pages`, { pages, expectedPages: first })).status).toBe(200)
    const leave = async (at: { pageId: string; x: number; y: number }, text: string) =>
      (await (await ann.client.post(`${url}/comments`, { ...at, text })).json()) as ElementComment

    /* the tab is open from here to the end: it is never loaded again */
    const page = await ann.open(board.canvasId)
    const old = await leave({ pageId: first![0]!.id, x: 40, y: 40 }, THREAD[0]!)
    for (const text of THREAD.slice(1)) await ann.client.post(`/api/comments/${old.id}/replies`, { text })
    for (let i = 0; i < LATER; i++) await leave({ pageId: 'later', x: i * 30, y: 0 }, `Later ${i}`)

    const count = (n: string) =>
      page.waitForFunction((el, n) => document.querySelector(el)?.textContent === n, {}, COMMENTS, n)
    const threadIsWhole = async (on: Page) => {
      const words = await said(on)
      for (const text of THREAD) expect(words).toContain(text)
    }

    await count('1')
    expect(await pins(page)).toEqual(['A 2 replies'])
    await clickPin(page, THREAD[0]!)
    await threadIsWhole(page)
    await page.keyboard.press('Escape')
    expect(await listed(page)).toEqual([THREAD[0]])

    /* the server starts again, with a request that nobody took */
    await rig.restart(async (dataDir) => {
      const pg = new PGlite(path.join(dataDir, 'data', 'pg'))
      await pg.query(
        `INSERT INTO comments (id, canvas_id, page_id, x, y, snippet, from_name, from_user_id, text, at, for_agent, target_agent)
         SELECT 'asked', canvas_id, page_id, 300, 40, '', from_name, from_user_id, $2, $3, true, 'Diazo'
         FROM comments WHERE id = $1`,
        [old.id, ASKED, Date.now() - TEN_WEEKS],
      )
      await pg.close()
    })
    /* the open tab joins by itself: that is when a request that waits is taken */
    await count('2')
    expect(await pins(page)).toEqual(['A 2 replies', 'A Diazo did not start'])
    await clickPin(page, THREAD[0]!)
    await threadIsWhole(page)

    const linked = await ann.visit(
      `/c/${board.canvasId}?page=${first![0]!.id}&comment=${old.id}`,
      { width: 1400, height: 900 },
      'en',
    )
    await linked.waitForSelector(POPOVER)
    await threadIsWhole(linked)
    await linked.close()

    const { secret } = (await (await ann.client.post('/api/agent-keys', { name: 'Reader' })).json()) as {
      secret: string
    }
    const agent = new McpClient({ name: 'reader', version: '1.0.0' })
    await agent.connect(
      new StreamableHTTPClientTransport(new URL('/mcp', ann.client.base), {
        requestInit: { headers: { Authorization: `Bearer ${secret}` } },
      }),
    )
    const answer = await agent.callTool({ name: 'get_comments', arguments: { canvas_id: board.canvasId } })
    const read = JSON.parse((answer.content as { text: string }[])[0]!.text) as ElementComment[]
    expect(read.filter((c) => (c.parentId ?? c.id) === old.id).map((c) => c.text)).toEqual([...THREAD].reverse())
    await agent.close()

    /* nobody started, and no task was spent */
    expect([rig.stub.turns.length, await board.runs(), await used()]).toEqual([0, [], 0])
    await page.bringToFront()
    await page.keyboard.press('Escape')
    await clickPin(page, ASKED)
    const stopped = await said(page)
    expect(stopped).toContain('Diazo did not start')
    expect(stopped).toContain('No agent took this request.')

    /* Retry: one run, one task */
    rig.stub.says((turn) => solvesComments(turn))
    await page.click(`${POPOVER} button ::-p-text(Retry)`)
    await until(async () => (await board.commentNow('asked'))?.resolvedAt, 'Diazo to answer')
    expect([(await board.runs()).length, await used()]).toEqual([1, 1])
    await count('1')
  })
})
