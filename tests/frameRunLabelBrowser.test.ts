import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot.ts'
import { openBrowser, serveBuilt, type BuiltServer, type TestBrowser } from './browser.ts'
import { Client, freePort, startServer, type Server } from './harness.ts'
import { createFrame, isChatTurn, page as html, RUN_ENV, RunBoard, startDesign } from './runRig.ts'
import { StubModel } from './stubModel.ts'

/* The words of an agent on a frame's title line, in the real editor over the real server and
   a stub model: one ask goes through its question, its drawing and its review,
   and two open pages follow it without a reload. */

const SHOTS = process.env.FRAME_LABEL_SHOTS
const ACCOUNT = { email: 'frame-label-browser@test.dev', name: 'Ann' }

/** A turn the model holds until the test lets it go on. */
function gate() {
  let open = () => {}
  const passed = new Promise<void>((resolve) => (open = resolve))
  return { open, passed }
}

interface Label {
  kind: string
  words: string
  background: string
}

const CYAN = 'rgb(16, 203, 255)'
const YELLOW = 'rgb(255, 255, 45)'

/** What each frame on the page says of an agent, in words or under the pointer. */
const labels = (page: Page): Promise<Record<string, Label>> =>
  page.evaluate(() =>
    Object.fromEntries(
      [...document.querySelectorAll<HTMLElement>('[data-frame-title]')].flatMap((title) => {
        const note = title.querySelector<HTMLElement>('[data-frame-note]')
        const name = title.querySelector('[data-frame-name]')?.textContent ?? ''
        if (!note) return []
        const words = note.getAttribute('aria-label') ?? note.textContent ?? ''
        const { backgroundColor: background } = getComputedStyle(note)
        return [[name, { kind: note.dataset.frameNote ?? '', words, background }]]
      }),
    ),
  )

/** The names of the frames that wear the squares of an agent. */
const ringed = (page: Page): Promise<string[]> =>
  page.evaluate(() =>
    [...document.querySelectorAll('[data-holder-squares=agent]')].map(
      (edge) => edge.closest('.group')?.querySelector('[data-frame-name]')?.textContent ?? '',
    ),
  )

/** Wait for the page to say exactly these words, frame by frame. */
async function saysOnly(page: Page, wanted: Record<string, string>) {
  const read = async () => Object.fromEntries(Object.entries(await labels(page)).map(([name, l]) => [name, l.words]))
  await expect.poll(read, { timeout: 15_000 }).toEqual(wanted)
}

describe.skipIf(!findBrowserPath())('the label an agent’s run puts on a frame', { timeout: 60_000 }, () => {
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
    board = await RunBoard.open(owner, 'Labels')
    browser = await openBrowser()
    page = await browser.newPage()
    await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: SHOTS ? 2 : 1 })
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

  it('asks, draws, leaves its work to review, and goes away with each decision', async () => {
    const pricing = await board.addFrame('Pricing')
    await board.addFrame('Untouched')
    const rewritten = gate()
    const finished = gate()
    let turn = 0
    stub.says(async (asked) => {
      if (isChatTurn(asked)) return { calls: [startDesign('Add yearly pricing.', [pricing.id])] }
      if (!asked.kickoff.includes('answered: "Yearly"')) {
        const question = { question: 'Which plan leads?', options: ['Monthly', 'Yearly'], suggested: 'Yearly' }
        return { calls: [{ name: 'ask_question', args: question }] }
      }
      switch (turn++) {
        case 0:
          return {
            calls: [
              { name: 'set_steps', args: { steps: ['Tiers', 'Toggle', 'Check'] } },
              { name: 'begin_frame_rewrite', args: { frame_id: pricing.id } },
            ],
          }
        case 1: {
          await rewritten.passed
          return {
            calls: [
              { name: 'append_frame_rewrite', args: { frame_id: pricing.id, chunk: html('Pay yearly') } },
              { name: 'commit_frame_rewrite', args: { frame_id: pricing.id } },
              { name: 'start_step', args: { step: 2 } },
              createFrame('Pricing toggle'),
            ],
          }
        }
        default:
          await finished.passed
          return { text: 'Yearly pricing is in.' }
      }
    })

    await page.goto(`${web.origin}/c/${board.canvasId}`)
    await page.waitForSelector('[data-frame-title]')
    await page.evaluate(() => Object.assign(window, { neverReloaded: true }))
    await saysOnly(page, {})

    const ask = await board.ask('Add yearly pricing', undefined, { frames: [pricing.id] })
    const run = await board.runOf(ask, 'needs_input')
    await saysOnly(page, { Pricing: 'waits for your answer' })
    expect((await labels(page)).Pricing?.background).toBe(YELLOW)
    expect(await ringed(page)).toEqual([])
    await shot('waiting')

    /* the frame is being drawn from the moment its rewrite starts, long before it lands */
    await board.say('Yearly', ask.id)
    await saysOnly(page, { Pricing: 'Diazo, 1 of 3' })
    expect(await ringed(page)).toEqual(['Pricing'])
    expect((await labels(page)).Pricing?.background).toBe(CYAN)
    await shot('drafting')

    rewritten.open()
    await saysOnly(page, { Pricing: 'changed by Diazo', 'Pricing toggle': 'Diazo, 2 of 3' })
    const drawn = await labels(page)
    expect(drawn['Pricing toggle']?.background).toBe(CYAN)
    expect(drawn.Pricing?.background).not.toBe(CYAN)
    expect(await ringed(page)).toEqual(['Pricing toggle'])
    await shot('drafting-next')

    /* somebody who opens the canvas now reads the same */
    const late = await browser.newPage()
    await late.setViewport({ width: 1440, height: 900 })
    await late.goto(`${web.origin}/c/${board.canvasId}`)
    await saysOnly(late, { Pricing: 'changed by Diazo', 'Pricing toggle': 'Diazo, 2 of 3' })

    finished.open()
    await board.runOf(ask, 'needs_review')
    const left = { Pricing: 'changed by Diazo', 'Pricing toggle': 'new, by Diazo' }
    for (const open of [page, late]) await saysOnly(open, left)
    expect(Object.values(await labels(page)).map((label) => label.background)).not.toContain(CYAN)
    expect(await ringed(page)).toEqual([])
    await shot('review')

    const toggle = (await board.frames()).find((frame) => frame.name === 'Pricing toggle')!
    expect((await board.decide(run.id, 'keep', { frameId: toggle.id })).status).toBe(200)
    for (const open of [page, late]) await saysOnly(open, { Pricing: 'changed by Diazo' })
    expect((await board.decide(run.id, 'revert')).status).toBe(200)
    for (const open of [page, late]) await saysOnly(open, {})
    expect(await page.evaluate(() => 'neverReloaded' in window)).toBe(true)
  })

  it('holds a place for a card’s first frame, then gives it up to the frame', async () => {
    const read = gate()
    const finished = gate()
    let turn = 0
    stub.says(async () => {
      switch (turn++) {
        case 0:
          return { calls: [{ name: 'set_steps', args: { steps: ['Layout', 'Copy'] } }] }
        case 1:
          await read.passed
          return { calls: [createFrame('Checkout')] }
        default:
          await finished.passed
          return { text: 'The checkout is in.' }
      }
    })
    await page.goto(`${web.origin}/c/${board.canvasId}`)
    await page.waitForSelector('[data-frame-title]')
    const card = await board.queueCard('Design a checkout')
    const placeholder = () =>
      page.evaluate(() => document.querySelector<HTMLElement>('[data-ghost-title]')?.innerText ?? null)
    await expect.poll(placeholder, { timeout: 15_000 }).toBe('Diazo\nWorks here next')
    await shot('placeholder')

    read.open()
    await expect.poll(() => ringed(page), { timeout: 15_000 }).toEqual(['Checkout'])
    expect(await placeholder()).toBeNull()

    finished.open()
    await board.runOf(card, 'needs_review', 'done')
    await expect.poll(() => ringed(page), { timeout: 15_000 }).toEqual([])
  })
})
