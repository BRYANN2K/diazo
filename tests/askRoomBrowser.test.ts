import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot.ts'
import { EditorRig, type EditorPerson } from './editorRig.ts'
import { createFrame, isChatTurn, RunBoard, startDesign } from './runRig.ts'

/* The page is what the person came for. While the agent draws it and once it
   is done, it stands clear of the Ask panel; what the person does in the panel
   does not move it, and a hand on the canvas has the last word. */

const SHOTS = process.env.ASK_ROOM_SHOTS

const makeComponent = (name: string) => ({
  name: 'create_component',
  args: { name, html: `<button class="b">${name}</button>`, css: '.b{padding:12px}' },
})

/** Where a page (the first one drawn, unless told) and the panel are, once both
 *  are at rest. */
const stands = (page: Page, nth = 0) =>
  page.evaluate(async (which) => {
    const boxOf = (el: Element | null | undefined) => {
      const { left, top, right, bottom } = el?.getBoundingClientRect() ?? new DOMRect()
      return { left, top, right, bottom }
    }
    const look = () => ({
      drawn: boxOf(document.querySelectorAll('[data-frame-surface]')[which]),
      panel: boxOf(document.querySelector('[data-ask-sheet]')),
    })
    let seen = look()
    for (let still = 0; still < 45;) {
      await new Promise(requestAnimationFrame)
      const now = look()
      still = JSON.stringify(now) === JSON.stringify(seen) ? still + 1 : 0
      seen = now
    }
    return seen
  }, nth)

type Stand = Awaited<ReturnType<typeof stands>>

/** Whole in the window, with nothing of the panel over it. */
const isClear = ({ drawn, panel }: Stand, { width, height } = { width: 1400, height: 900 }) => ({
  inWindow:
    drawn.right > drawn.left && drawn.left >= 0 && drawn.top >= 0 && drawn.right <= width && drawn.bottom <= height,
  apart: drawn.bottom <= panel.top || drawn.right <= panel.left || drawn.left >= panel.right,
})
const CLEAR = { inWindow: true, apart: true }

describe.skipIf(!findBrowserPath())('Ask and the page it is about', { timeout: 60_000 }, () => {
  let rig: EditorRig
  let ann: EditorPerson
  let board: RunBoard

  beforeAll(async () => {
    rig = await EditorRig.start()
    ann = await rig.signUp('ask-room-ann@test.dev', 'Ann')
    await rig.stub.connect(ann.client)
  }, 120_000)

  beforeEach(async () => {
    board = await RunBoard.open(ann.client, 'Room')
  })

  afterEach(() => rig?.closePages())

  afterAll(() => rig?.stop())

  const shot = async (page: Page, name: string) => {
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` })
  }
  const state = (page: Page, wanted: string) => page.waitForSelector(`[data-ask-thread] [data-ask-state="${wanted}"]`)
  /** Once the line of the ask says how it ended. */
  const ended = (page: Page, how: string) =>
    page.waitForFunction(
      (word) => !!document.querySelector('[data-ask-thread] [data-ask-state]')?.textContent?.startsWith(word),
      {},
      how,
    )
  const say = async (page: Page, words: string) => {
    await page.locator('[data-ask-field] textarea').click()
    await page.keyboard.type(words)
    await page.keyboard.press('Enter')
  }

  /** A model that makes a component, then the page, and is done once told. */
  function draws(name: string) {
    let finish = () => {}
    const held = new Promise<void>((resolve) => {
      finish = resolve
    })
    rig.stub.says(async (turn) => {
      if (isChatTurn(turn)) return { calls: [startDesign(name)] }
      if (turn.since.length === 0) return { calls: [makeComponent('Submit')] }
      if (!turn.since.some((line) => line.includes('create_frame'))) return { calls: [createFrame(name)] }
      await held
      return { text: `${name} is ready.` }
    })
    return finish
  }

  it('shows the page, not its components, and keeps it clear until it is decided on', async () => {
    const finish = draws('Login')
    const page = await ann.open(board.canvasId)
    await page.locator('[data-ask]').click()
    await say(page, 'A login page')
    await page.waitForSelector('[data-frame-surface]')
    const working = await stands(page)
    await shot(page, '1-working')
    expect(isClear(working)).toEqual(CLEAR)

    finish()
    await state(page, 'needs_review')
    const left = await stands(page)
    await shot(page, '2-review')
    expect(isClear(left)).toEqual(CLEAR)
    expect(await page.$$('[data-ask-thread] [data-run-frame]')).toHaveLength(1)

    /* what the person opens in the panel does not move what they look at */
    await page.locator('[data-ask-steps-toggle]').click()
    await page.waitForSelector('[data-ask-steps]')
    await page.locator('[data-ask-field] textarea').click()
    await page.keyboard.type('Now make it darker, with the form at the right and nothing under it. '.repeat(4))
    expect((await stands(page)).drawn).toEqual(left.drawn)
    await shot(page, '3-steps')

    await page.locator('[data-ask-thread] [aria-label="Keep Login"]').click()
    await state(page, 'done')
    expect(isClear(await stands(page))).toEqual(CLEAR)
    await shot(page, '4-kept')
  })

  it('leaves the camera to the hand that took it', async () => {
    const finish = draws('Login')
    const page = await ann.open(board.canvasId)
    await page.locator('[data-ask]').click()
    await say(page, 'A login page')
    await page.waitForSelector('[data-frame-surface]')
    const { drawn } = await stands(page)
    await page.mouse.move(drawn.left + 40, drawn.top + 40)
    await page.mouse.wheel({ deltaX: 60, deltaY: 120 })
    const moved = await stands(page)
    expect(moved.drawn).not.toEqual(drawn)

    finish()
    await state(page, 'needs_review')
    expect((await stands(page)).drawn).toEqual(moved.drawn)
    await shot(page, '5-moved')
  })

  it('waits for the hand to let go of what it holds', async () => {
    const note = await board.addFrame('Note')
    let draw = () => {}
    const told = new Promise<void>((resolve) => (draw = resolve))
    rig.stub.says(async (turn) => {
      if (isChatTurn(turn)) return { calls: [startDesign('Login')] }
      if (turn.since.length > 0) return { text: 'Login is ready.' }
      await told
      return { calls: [createFrame('Login')] }
    })
    const page = await ann.open(board.canvasId)
    await page.locator('[data-ask]').click()
    await say(page, 'A login page')
    await state(page, 'running')
    const { drawn } = await stands(page)
    const zoom = (drawn.right - drawn.left) / note.width
    const title = await page.waitForSelector('[data-frame-title]')
    const at = (await title!.boundingBox())!
    const hand = { x: at.x + at.width / 2, y: at.y + at.height / 2 }
    const drag = (by: number) => page.mouse.move(hand.x, hand.y - by, { steps: 4 })
    await drag(0)
    await page.mouse.down()
    await drag(40)

    draw()
    await state(page, 'needs_review')
    await stands(page)
    await drag(80)
    await page.mouse.up()
    /* it came along with the hand, and only then did the camera go */
    expect(isClear(await stands(page, 1))).toEqual(CLEAR)
    await expect.poll(async () => (await board.frame(note.id))!.y).not.toBe(note.y)
    expect(Math.abs((await board.frame(note.id))!.y - (note.y - 80 / zoom))).toBeLessThan(10 / zoom)
  })

  it('makes room again when it is opened over the page', async () => {
    const finish = draws('Login')
    const page = await ann.open(board.canvasId)
    await page.locator('[data-ask]').click()
    await say(page, 'A login page')
    await page.waitForSelector('[data-frame-surface]')
    await page.keyboard.press('Escape')
    await page.waitForSelector('[data-ask-sheet]', { hidden: true })
    const alone = await stands(page)
    finish()
    await page.waitForSelector('[data-run-card="needs_review"]')
    await page.locator('[data-ask]').click()
    await state(page, 'needs_review')
    const beside = await stands(page)
    expect(isClear(beside)).toEqual(CLEAR)
    expect(beside.drawn.right - beside.drawn.left).toBeLessThan(alone.drawn.right - alone.drawn.left)
  })

  it('clears the page that waits on a canvas just loaded, and hands the keyboard back', async () => {
    draws('Login')()
    await board.runOf(await board.ask('A login page'), 'needs_review')
    const page = await ann.open(board.canvasId)
    await page.waitForSelector('[data-frame-surface]')
    await stands(page)
    await page.focus('[data-ask]')
    await page.keyboard.press('Enter')
    await state(page, 'needs_review')
    expect(isClear(await stands(page))).toEqual(CLEAR)
    await shot(page, '6-loaded')

    await page.keyboard.press('Escape')
    await page.waitForSelector('[data-ask-sheet]', { hidden: true })
    await page.waitForFunction(() => !!document.activeElement?.hasAttribute('data-ask'))
  })

  it('brings back a page deleted by hand with what was made for it, decided on as it was', async () => {
    draws('Login')()
    await board.runOf(await board.ask('A login page'), 'needs_review')
    const idsNow = async () => (await board.frames()).map(({ id }) => id).sort()
    const made = await idsNow()
    expect(made).toHaveLength(2)
    const page = await ann.open(board.canvasId)
    await page.locator('[data-ask]').click()
    await state(page, 'needs_review')
    const { drawn } = await stands(page)
    await page.mouse.click((drawn.left + drawn.right) / 2, (drawn.top + drawn.bottom) / 2)
    await page.waitForSelector('[data-frame-size]')
    await page.keyboard.press('Backspace')
    await ended(page, 'discarded')
    expect(await idsNow()).toEqual([])
    await shot(page, '7-deleted')

    await page.keyboard.down('Meta')
    await page.keyboard.press('z')
    await page.keyboard.up('Meta')
    await ended(page, 'kept')
    expect(await idsNow()).toEqual(made)
    expect(await page.$$('[data-ask-thread] [data-run-frame="pending"]')).toHaveLength(0)
    await shot(page, '8-undone')
  })

  it('makes way on a phone for the page that comes, and once it is decided on', async () => {
    const finish = draws('Login')
    const screen = { width: 390, height: 844 }
    const page = await ann.open(board.canvasId, screen)
    await page.locator('[data-ask]').click()
    await say(page, 'A login page')
    await page.waitForSelector('[data-ask-thread]', { hidden: true })
    expect(isClear(await stands(page), screen).inWindow).toBe(true)
    await shot(page, '9-phone')

    finish()
    await page.waitForSelector('[data-run-card="needs_review"]')
    await page.locator('[data-run-card="needs_review"] [data-run-card-action]').click()
    await page.locator('[data-ask-thread] [aria-label="Keep Login"]').click()
    await page.waitForSelector('[data-ask-thread]', { hidden: true })
    expect(isClear(await stands(page), screen).inWindow).toBe(true)
  })

  it('is as tall as the last exchange, and stays so while someone reads back', async () => {
    const long = Array.from({ length: 12 }, (_, i) => `Reason ${i + 1} is a line of its own.`).join('\n\n')
    rig.stub.says((turn) => ({ text: turn.kickoff.includes('In short?') ? 'It is calm.' : long }))
    const page = await ann.open(board.canvasId)
    await page.locator('[data-ask]').click()
    await say(page, 'Why this background?')
    await state(page, 'done')
    const all = await stands(page)
    await say(page, 'In short?')
    await page.waitForFunction(() => document.querySelectorAll('[data-ask-state="done"]').length === 2)
    const last = await stands(page)
    expect(last.panel.bottom - last.panel.top).toBeLessThan((all.panel.bottom - all.panel.top) / 2)
    /* it begins on a line, not in the middle of one */
    const cut = await page.$eval('[data-ask-scroll]', (scroller) => {
      const top = scroller.getBoundingClientRect().top
      const section = [...scroller.querySelectorAll('[data-ask-section]')].at(-1)!
      return section.getBoundingClientRect().top - top
    })
    expect(cut).toBeGreaterThanOrEqual(0)
    await shot(page, '10-last')

    /* reading back moves the words, not the panel nor what is around it */
    await page.mouse.move((last.panel.left + last.panel.right) / 2, last.panel.top + 90)
    await page.mouse.wheel({ deltaY: -120 })
    await page.waitForSelector('[data-ask-whole]')
    expect((await stands(page)).panel).toEqual(last.panel)
    await shot(page, '11-back')

    /* all of it is one press away, until something else is said */
    await page.locator('[data-ask-whole]').click()
    await page.waitForSelector('[data-ask-scroll=""]')
    const back = await stands(page)
    expect(back.panel.bottom - back.panel.top).toBeGreaterThan((all.panel.bottom - all.panel.top) * 0.9)
    await say(page, 'In short? Once more.')
    await page.waitForFunction(() => document.querySelectorAll('[data-ask-state="done"]').length === 3)
    expect((await stands(page)).panel).toEqual(last.panel)
  })
})
