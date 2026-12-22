import { Client as McpClient } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot.ts'
import { openBrowser, serveBuilt, type BuiltServer, type TestBrowser } from './browser.ts'
import { Client, freePort, startServer, type Server } from './harness.ts'
import { createFrame, editFrame, RUN_ENV, RunBoard } from './runRig.ts'
import { StubModel } from './stubModel.ts'

/* The whole loop in the real editor, over the real server and a stub model: a
   card above the bar asks, the person answers in the run's detail, the same run
   builds, its next card opens the review, and the person keeps one frame and
   reverts the other. Then a run of an outside agent, followed as it works. */

const SHOTS = process.env.RUN_REVIEW_SHOTS
const ACCOUNT = { email: 'run-review-browser@test.dev', name: 'Ann' }

describe.skipIf(!findBrowserPath())('a run that waits, in the editor', { timeout: 60_000 }, () => {
  let web: BuiltServer
  let server: Server
  let stub: StubModel
  let browser: TestBrowser
  let page: Page
  let board: RunBoard
  let owner: Client

  beforeAll(async () => {
    const port = await freePort()
    stub = await StubModel.start()
    web = await serveBuilt({
      '/api': { target: `http://localhost:${port}` },
      '/ws': { target: `ws://localhost:${port}`, ws: true },
      '/i': { target: `http://localhost:${port}` },
    })
    server = await startServer({ ...RUN_ENV, PORT: String(port), BETTER_AUTH_URL: web.origin })
    owner = await new Client(server).signUp(ACCOUNT.email, ACCOUNT.name)
    await stub.connect(owner)
    board = await RunBoard.open(owner, 'Waiting')
    browser = await openBrowser()
    page = await browser.newPage()
    await page.setViewport({ width: 1400, height: 900 })
    await page.goto(web.origin)
    const status = await page.evaluate(async (email) => {
      const res = await fetch('/api/auth/sign-in/email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: 'password12345' }),
      })
      return res.status
    }, ACCOUNT.email)
    expect(status).toBe(200)
  }, 120_000)

  afterAll(async () => {
    await browser?.close()
    await web?.close()
    server?.stop()
    await stub?.stop()
  })

  const shot = async (name: string) => {
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` })
  }
  /** the keyboard is on such an element, or inside one */
  const focused = (selector: string) => page.evaluate((s) => !!document.activeElement?.closest(s), selector)

  it('answers its question, then keeps one frame and reverts the other', async () => {
    const hero = await board.addFrame('Hero')
    let goOn = () => {}
    const seen = new Promise<void>((resolve) => (goOn = resolve))
    stub.says(async (turn) => {
      if (!turn.kickoff.includes('Ann picked: "Yearly"'))
        return {
          calls: [
            {
              name: 'ask_question',
              args: {
                question: 'Which plan leads?',
                options: ['Monthly', 'Yearly'],
                suggested: 'Yearly',
                why: 'It sets the order of the tiers.',
              },
            },
          ],
        }
      if (turn.since.length === 0)
        return {
          calls: [
            { name: 'set_steps', args: { steps: ['Pricing page', 'Hero headline'] } },
            createFrame('Pricing'),
            { name: 'start_step', args: { step: 2 } },
            editFrame(hero.id, '<h1>Hero</h1>', '<h1>Pay yearly</h1>'),
          ],
        }
      await seen
      return { text: 'The pricing page is ready.' }
    })
    await page.goto(`${web.origin}/c/${board.canvasId}`)
    await page.waitForSelector('[data-ask]')
    const card = await board.queueCard('Design the pricing')
    const asked = await board.runOf(card, 'needs_input')

    /* the canvas says so, and its Answer opens the run at the question */
    await page.waitForSelector('[data-run-card="needs_input"]')
    await page.locator('[data-run-card="needs_input"] ::-p-text(Answer)').click()
    await page.waitForSelector('[data-run-detail="needs_input"] [data-run-option="Yearly"]')
    expect(await focused('[data-run-option]')).toBe(true)
    await shot('question')
    await page.locator('[data-run-option="Yearly"]').click()
    await page.waitForFunction(() => !document.querySelector('[data-run-option]'))
    expect(await focused('[data-run-detail]')).toBe(true)

    /* the agent said its steps: the run says which one it is on, and when it went to each */
    await page.waitForSelector('[data-run-standing] ::-p-text(Working · 2 of 2)')
    const said = () =>
      page.$$eval('[data-run-line="step"]', (lines) => lines.map((line) => line.textContent.replace(/^[\d:]+/, '')))
    expect(await said()).toEqual(['Step 1 of 2: Pricing page', 'Step 2 of 2: Hero headline'])
    await shot('steps')
    goOn()

    /* Esc leaves the run, then Ask: the card for the review is there */
    await page.waitForSelector('[data-run-detail="needs_review"]')
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => !document.querySelector('[data-run-detail]'))
    await page.keyboard.press('Escape')
    await page.locator('[data-run-card="needs_review"] ::-p-text(Review)').click()
    await page.waitForSelector('[data-run-detail] [data-run-frame="pending"]')
    await shot('review')
    await page.locator('[data-run-detail] [aria-label="Keep Pricing"]').click()
    await page.waitForSelector('[data-run-detail] [data-run-frame="kept"]')
    expect(await focused('[data-run-attention]')).toBe(true)
    await page.locator('[data-run-detail] [aria-label="Revert Hero"]').click()
    await page.waitForSelector('[data-run-detail="done"]')
    await shot('decided')

    const done = await board.runOf(card, 'done')
    expect(done).toMatchObject({ id: asked.id, attempt: 1, outcome: 'mixed' })
    const frames = await board.frames()
    expect(frames.map((frame) => frame.name).sort()).toEqual(['Hero', 'Pricing'])
    expect(frames.find((frame) => frame.id === hero.id)?.html).toContain('<h1>Hero</h1>')
  })
  it('follows the run of an outside agent, from its card to its last line', async () => {
    const { secret } = (await (await owner.post('/api/agent-keys', { name: 'Outside' })).json()) as { secret: string }
    const agent = new McpClient({ name: 'run-review-browser', version: '1.0.0' })
    await agent.connect(
      new StreamableHTTPClientTransport(new URL('/mcp', server.base), {
        requestInit: { headers: { Authorization: `Bearer ${secret}` } },
      }),
    )
    const says = (status: string) =>
      agent.callTool({
        name: 'set_status',
        arguments: { canvas_id: board.canvasId, agent_name: 'Claude Code', status },
      })
    await page.goto(`${web.origin}/c/${board.canvasId}`)
    await page.waitForSelector('[data-ask]')
    await says('Sketching the footer')
    await page.waitForSelector('[data-run-card="running"]')
    await page.locator('[data-ask]').click()
    await page.waitForSelector('[role="tab"]')
    await page.locator('[role="tab"] ::-p-text(Runs)').click()
    await page.locator('[data-run-row] ::-p-text(Sketching the footer)').click()
    await page.waitForSelector('[data-run-detail="running"] [data-run-live]')

    await agent.callTool({
      name: 'create_frame',
      arguments: { canvas_id: board.canvasId, agent_name: 'Claude Code', ...createFrame('Footer').args },
    })
    await page.waitForSelector('[data-run-frame-chip]')
    /* it said neither its model nor its tokens: they are not there, not zero */
    const figures = await page.$eval('[data-run-figures]', (el) => (el as HTMLElement).innerText)
    expect(figures).toMatch(/^Duration\s+0:\d\d$/)
    await shot('outside')
    await says('')
    await page.waitForFunction(() => !document.querySelector('[data-run-detail="running"]'))
    await agent.close()
  })
})
