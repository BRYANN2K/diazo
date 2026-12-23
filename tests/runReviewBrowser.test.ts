import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot.ts'
import { EditorRig, type EditorPerson } from './editorRig.ts'
import { createFrame, editFrame, isChatTurn, RunBoard, startDesign } from './runRig.ts'

/* The whole loop in the real editor, over the real server and a stub model: a
   card asks, the person picks an answer on its run, the same run builds, and
   the person keeps one frame and reverts the other. */

const SHOTS = process.env.RUN_REVIEW_SHOTS

describe.skipIf(!findBrowserPath())('a run that waits, in the editor', { timeout: 60_000 }, () => {
  let rig: EditorRig
  let ann: EditorPerson
  let page: Page
  let board: RunBoard

  beforeAll(async () => {
    rig = await EditorRig.start()
    ann = await rig.signUp('run-review-browser@test.dev', 'Ann')
    await rig.stub.connect(ann.client)
    board = await RunBoard.open(ann.client, 'Waiting')
  }, 120_000)

  afterAll(() => rig?.stop())

  const shot = async (name: string) => {
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` })
  }

  it('answers its question, then keeps one frame and reverts the other', async () => {
    const hero = await board.addFrame('Hero')
    rig.stub.says((turn) => {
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
    page = await ann.open(board.canvasId)
    const card = await board.queueCard('Design the pricing')
    const asked = await board.runOf(card, 'needs_input')

    /* the canvas says so, and its Answer opens the run on its question */
    await page.waitForSelector('[data-run-card="needs_input"]')
    await page.locator('[data-run-card="needs_input"] ::-p-text(Answer)').click()
    await page.waitForSelector('[data-run-detail="needs_input"] [data-run-option="Yearly"]')
    await shot('question')
    await page.locator('[data-run-option="Yearly"]').click()

    await page.waitForSelector('[data-run-detail="needs_review"] [data-run-frame="pending"]')
    await shot('review')
    await page.locator('[data-run-detail] [aria-label="Keep Pricing"]').click()
    await page.waitForSelector('[data-run-detail] [data-run-frame="kept"]')
    await page.locator('[data-run-detail] [aria-label="Revert Hero"]').click()
    await page.waitForSelector('[data-run-detail="done"]')
    await shot('decided')

    const done = await board.runOf(card, 'done')
    expect(done).toMatchObject({ id: asked.id, attempt: 1, outcome: 'mixed' })
    const frames = await board.frames()
    expect(frames.map((frame) => frame.name).sort()).toEqual(['Hero', 'Pricing'])
    expect(frames.find((frame) => frame.id === hero.id)?.html).toContain('<h1>Hero</h1>')
  })

  it('keeps the keyboard in the large before and after, off the page behind it', async () => {
    const over = await RunBoard.open(ann.client, 'Compared')
    const { id, y } = await over.addFrame('Hero')
    rig.stub.says((turn) => {
      if (isChatTurn(turn)) return { calls: [startDesign('Warmer')] }
      return turn.since.length === 0
        ? { calls: [editFrame(id, '<h1>Hero</h1>', '<h1>Warm hero</h1>')] }
        : { text: 'It is warmer.' }
    })
    await over.runOf(await over.ask('Make it warmer'), 'needs_review')
    page = await ann.open(over.canvasId)
    await page.locator('[data-frame-title]').click()
    await page.waitForSelector('[data-frame-size]')
    await page.locator('[data-ask]').click()
    await page.locator('[aria-label="Compare Hero before and after"]').click()
    await page.waitForSelector('[data-frame-compare]')
    for (const key of ['ArrowDown', 'Delete', 'Backspace', 'v'] as const) await page.keyboard.press(key)
    await shot('compare')
    await page.keyboard.press('Escape')
    await page.waitForSelector('[data-frame-compare]', { hidden: true })
    /* still there, still picked, and moved by the same key once it is back */
    await page.waitForSelector('[data-frame-size]')
    expect(await over.frame(id)).toMatchObject({ y })
  })

  it('is as tall as its story, and gives the list its height back', async () => {
    rig.stub.says(() => ({ text: 'The footer is fine.' }))
    page = await ann.open(board.canvasId)
    const run = await board.runOf(await board.ask('Is the footer fine?'), 'done')
    await page.locator('[data-ask]').click()
    await page.locator('[data-ask-runs]').click()
    await page.waitForSelector(`[data-run-row="${run.id}"]`)
    const height = () =>
      page.$eval('[data-ask-sheet]', async (sheet) => {
        await Promise.allSettled(sheet.getAnimations().map((ease) => ease.finished))
        return sheet.getBoundingClientRect().height
      })
    const list = await height()

    await page.locator(`[data-run-row="${run.id}"]`).click()
    await page.waitForSelector('[data-run-detail="done"][data-run-read]')
    expect(await height()).toBeLessThan(list)
    await shot('short')

    await page.locator('[data-run-back]').click()
    await page.waitForSelector('[data-run-detail]', { hidden: true })
    expect(await height()).toBe(list)
  })

  it.each([
    { on: 'a computer', width: 1400, height: 760 },
    { on: 'a phone', width: 390, height: 700 },
  ])('keeps what decides on its frames in sight, on $on', async ({ on, width, height }) => {
    const warm = await RunBoard.open(ann.client, 'Warmer')
    const names = ['Home', 'Pricing', 'Checkout', 'Footer']
    const frames = await Promise.all(names.map((name) => warm.addFrame(name)))
    rig.stub.says((turn) => {
      if (isChatTurn(turn)) return { calls: [startDesign('Warmer')] }
      return turn.since.length === 0
        ? { calls: frames.map(({ id, name }) => editFrame(id, `<h1>${name}</h1>`, `<h1>Warm ${name}</h1>`)) }
        : { text: 'All of them are warmer.' }
    })
    await warm.runOf(await warm.ask('Make them all warmer'), 'needs_review')
    page = await ann.open(warm.canvasId, { width, height })
    await page.locator('[data-ask]').click()
    await page.locator('[data-ask-runs]').click()
    await page.locator('[data-run-row]').click()
    await page.waitForSelector('[data-run-detail="needs_review"] [data-run-frame="pending"]')
    const reach = await page.evaluate(async () => {
      const panel = document.querySelector('[data-run-detail]')!.closest('[data-ask-sheet], [role="dialog"]')!
      await Promise.allSettled(panel.getAnimations().map((ease) => ease.finished))
      const hit = (selector: string) => {
        const el = document.querySelector(selector)!
        const { left, top, width: w, height: h } = el.getBoundingClientRect()
        return el.contains(document.elementFromPoint(left + w / 2, top + h / 2))
      }
      return { keep: hit('[data-run-keep]'), revert: hit('[data-run-revert]') }
    })
    await shot(`many-${on.split(' ')[1]}`)
    expect(reach).toEqual({ keep: true, revert: true })
  })
})
