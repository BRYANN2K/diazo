import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot.ts'
import { openBrowser, serveBuilt, type BuiltServer, type TestBrowser } from './browser.ts'
import { Client, freePort, startServer, type Server } from './harness.ts'
import { createFrame, editFrame, RUN_ENV, RunBoard } from './runRig.ts'
import { StubModel } from './stubModel.ts'

/* The whole loop in the real editor, over the real server and a stub model: a
   card asks, the person picks an answer in Ask, the same run builds, and the
   person keeps one frame and reverts the other. */

const SHOTS = process.env.RUN_REVIEW_SHOTS
const ACCOUNT = { email: 'run-review-browser@test.dev', name: 'Ann' }

describe.skipIf(!findBrowserPath())('a run that waits, in the editor', { timeout: 60_000 }, () => {
  let web: BuiltServer
  let server: Server
  let stub: StubModel
  let browser: TestBrowser
  let page: Page
  let board: RunBoard

  beforeAll(async () => {
    const port = await freePort()
    stub = await StubModel.start()
    web = await serveBuilt({
      '/api': { target: `http://localhost:${port}` },
      '/ws': { target: `ws://localhost:${port}`, ws: true },
      '/i': { target: `http://localhost:${port}` },
    })
    server = await startServer({ ...RUN_ENV, PORT: String(port), BETTER_AUTH_URL: web.origin })
    const owner = await new Client(server).signUp(ACCOUNT.email, ACCOUNT.name)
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

  it('answers its question, then keeps one frame and reverts the other', async () => {
    const hero = await board.addFrame('Hero')
    stub.says((turn) => {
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
      return turn.since.length === 0
        ? { calls: [createFrame('Pricing'), editFrame(hero.id, '<h1>Hero</h1>', '<h1>Pay yearly</h1>')] }
        : { text: 'The pricing page is ready.' }
    })
    await page.goto(`${web.origin}/c/${board.canvasId}`)
    await page.waitForSelector('[data-ask]')
    const card = await board.queueCard('Design the pricing')
    const asked = await board.runOf(card, 'needs_input')

    /* the canvas says so, and its Answer opens Ask on the question */
    await page.waitForSelector('[data-task-card="question"]')
    await page.locator('[data-task-card="question"] ::-p-text(Answer)').click()
    await page.waitForSelector('[data-waiting-runs] [data-run-option="Yearly"]')
    await shot('question')
    await page.locator('[data-run-option="Yearly"]').click()

    await page.waitForSelector('[data-waiting-runs] [data-run-frame="pending"]')
    await shot('review')
    await page.locator('[data-waiting-runs] [aria-label="Keep Pricing"]').click()
    await page.waitForSelector('[data-waiting-runs] [data-run-frame="kept"]')
    await page.locator('[data-waiting-runs] [aria-label="Revert Hero"]').click()
    await page.waitForFunction(() => !document.querySelector('[data-waiting-runs]'))
    await shot('decided')

    const done = await board.runOf(card, 'done')
    expect(done).toMatchObject({ id: asked.id, attempt: 1, outcome: 'mixed' })
    const frames = await board.frames()
    expect(frames.map((frame) => frame.name).sort()).toEqual(['Hero', 'Pricing'])
    expect(frames.find((frame) => frame.id === hero.id)?.html).toContain('<h1>Hero</h1>')
  })
})
