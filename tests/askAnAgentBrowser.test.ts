import type { Page } from 'puppeteer-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { findBrowserPath } from '../server/screenshot'
import type { ElementComment } from '../shared/types'
import { nextFrames } from './browser'
import { EditorRig, type EditorPerson } from './editorRig'
import { page as html, RunBoard } from './runRig'

/* "Ask an agent", at the head of the Comments list (DIA-74), with real agents over MCP and one
   page that stays open. What the menu holds is in tests/commentsPanel.test.tsx, and what an ask
   does in tests/externalRunsHttp.test.ts. */

const BUTTON = '[data-ask-an-agent]'
const MENU = '[data-ask-agents]'
const LONG = `Agent ${'with a very long name '.repeat(4)}`.slice(0, 80).trim()

describe.skipIf(!findBrowserPath())('asking an agent for the open comments', () => {
  let rig: EditorRig
  let maya: EditorPerson
  let board: RunBoard
  let secret: string

  beforeAll(async () => {
    rig = await EditorRig.start()
    maya = await rig.signUp('maya-asks@test.dev', 'Maya')
    board = await RunBoard.open(maya.client, 'Asked')
    secret = ((await (await maya.client.post('/api/agent-keys', { name: 'Agents' })).json()) as { secret: string })
      .secret
  }, 120_000)
  afterAll(() => rig?.stop())

  /** One call of an outside agent, on Maya's key. */
  async function agentCalls(agent: string, name: string, args: Record<string, unknown>): Promise<string> {
    const res = await maya.client.req('/mcp', {
      method: 'POST',
      headers: { Accept: 'application/json, text/event-stream', Authorization: `Bearer ${secret}` },
      body: JSON.stringify({
        ...{ jsonrpc: '2.0', id: 1, method: 'tools/call' },
        params: { name, arguments: { canvas_id: board.canvasId, agent_name: agent, ...args } },
      }),
    })
    const said = await res.text()
    expect(said).not.toContain('"isError":true')
    return said
  }

  const names = (page: Page) =>
    page.$$eval('[data-ask-agent]', (all) => all.map((el) => el.getAttribute('data-ask-agent')))
  const focused = (page: Page) =>
    page.evaluate(() => document.activeElement?.getAttribute('data-ask-agent') ?? document.activeElement?.textContent)
  const press = async (page: Page, ...keys: Parameters<Page['keyboard']['press']>[0][]) => {
    for (const key of keys) await page.keyboard.press(key)
    await nextFrames(page)
  }
  const now = () => Promise.all(asked.map(({ id }) => board.commentNow(id)))
  let asked: ElementComment[] = []

  it('goes from the keys to the agent, and the list and what is picked stay', { timeout: 90_000 }, async () => {
    const page = await maya.open(board.canvasId, { width: 1440, height: 650 })
    /* its status opens its run, which keeps the frames it draws */
    await agentCalls('Claude Code', 'set_status', { status: 'Drawing the prices' })
    await agentCalls('Claude Code', 'create_frame', { name: 'Pricing', html: html('Pricing') })
    const [frame] = await board.frames()
    const note = async (text: string) =>
      (await (
        await maya.client.post(`/api/frames/${frame!.id}/comments`, { selector: 'h1', x: 5, y: 5, text })
      ).json()) as ElementComment
    asked = [await note('Bigger'), await note('Darker'), await board.comment('Closer')]

    /* Tab goes to the button, and Enter opens the menu on its first agent */
    await page.locator('[data-head-comments]').click()
    await page.waitForSelector(`${BUTTON}[data-ask-an-agent="3"]`)
    await page.focus('[data-right-column] [data-column-close]')
    await page.keyboard.down('Shift')
    await press(page, 'Tab')
    await page.keyboard.up('Shift')
    expect(await page.$eval(BUTTON, (el) => el === document.activeElement)).toBe(true)
    await press(page, 'Enter')
    await page.waitForSelector('[data-ask-agent="Claude Code"]')
    expect(await page.$eval('[data-ask-title]', (el) => el.textContent)).toBe('Who does these 3')
    expect(await names(page)).toEqual(['Claude Code', 'Diazo'])
    /* beside the column, over the canvas: it covers no comment */
    const [menu, column] = await Promise.all(
      [MENU, '[data-right-column]'].map((at) => page.$eval(at, (el) => el.getBoundingClientRect().toJSON())),
    )
    expect(menu.right).toBeLessThan(column.left)

    /* twenty more come while it is open, one with a long name: the rows there do not move */
    const more = [LONG, ...Array.from({ length: 19 }, (_, at) => `Helper ${at + 1}`)]
    for (const name of more) await agentCalls(name, 'set_status', { status: 'Looking' })
    await page.waitForFunction(() => document.querySelectorAll('[data-ask-agent]').length === 22)
    expect((await names(page)).slice(0, 2)).toEqual(['Claude Code', 'Diazo'])
    await press(page, 'End')
    expect(await focused(page)).toContain('Connect an agent')
    const inWindow = await page.evaluate(() => {
      const last = document.activeElement!.getBoundingClientRect()
      const at = document.elementFromPoint(last.left + last.width / 2, last.top + last.height / 2)
      return document.activeElement!.contains(at) && last.bottom <= innerHeight
    })
    expect(inWindow).toBe(true)
    const long = await page.$eval(`[data-ask-agent="${LONG}"] [title]`, (el) => [
      el.getAttribute('title'),
      el.scrollWidth > el.clientWidth,
    ])
    expect(long).toEqual([LONG, true])
    await press(page, 'Home')
    expect(await focused(page)).toBe('Claude Code')
    await press(page, 'd')
    expect(await focused(page)).toBe('Diazo')

    /* Esc closes the menu, and nothing else */
    await press(page, 'Escape')
    await page.waitForSelector(MENU, { hidden: true })
    expect(await page.$('[data-ask-view="comments"]')).not.toBeNull()
    expect(await page.$eval(BUTTON, (el) => el === document.activeElement)).toBe(true)

    /* one is solved meanwhile: the number follows, and the choice sends the two that are left */
    await press(page, 'Enter')
    await page.waitForSelector('[data-ask-agent="Claude Code"]')
    await maya.client.post(`/api/comments/${asked[2]!.id}/resolve`)
    await page.waitForFunction(() => document.querySelector('[data-ask-title]')?.textContent === 'Who does these 2')
    await press(page, 'Home', 'Enter')
    await page.waitForSelector('::-p-text(2 comments asked.)')
    await page.waitForSelector(MENU, { hidden: true })
    expect((await now()).map((one) => [one?.targetAgent, !!one?.resolvedAt])).toEqual([
      ['Claude Code', false],
      ['Claude Code', false],
      [undefined, true],
    ])
    /* the ask is one run from now on, hers, and it waits for the agent */
    expect((await board.runs()).filter((run) => run.kind !== 'external')).toMatchObject([
      { state: 'queued', agent: 'Claude Code', owner: { name: 'Maya' }, title: '2 comments' },
    ])

    /* nothing is left: the button is off, keeps the keyboard, and says why */
    await page.waitForSelector(`${BUTTON}[aria-disabled="true"]`)
    expect(await page.$eval(BUTTON, (el) => el === document.activeElement)).toBe(true)
    await page.waitForSelector('[role="tooltip"] ::-p-text(Every open comment already has an agent)')
    await press(page, 'Enter')
    expect(await page.$(MENU)).toBeNull()
  })
})
