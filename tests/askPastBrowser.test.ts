import { beforeEach, describe, expect, it } from 'vitest'
import type { KeyInput, Page } from 'puppeteer-core'
import type { ChatMessage } from '../shared/types'
import { findBrowserPath } from '../server/screenshot'
import { aRun, asked, told } from './askRows'
import { entered, nextFrames, pagePerTest } from './browser'
import { canvasFrame, prepareCanvasPage, showCanvasPage } from './canvasPageFixture'
import { openAgentTab } from './doors'

/* The past conversations of the tab Agent (DIA-129): the ways in, the way back, a press on a
   row, a canvas where nobody asked, and who has them. That no word is cut at the two widths of
   the column: tests/narrowAgentBrowser.test.ts. A guest: tests/agentTabRolesBrowser.test.ts. */

const LINE = '[data-ask-beside]'
const COLUMN = '[data-right-column]'
const FIELD = `${COLUMN} [data-ask-field] textarea`
const CLOCK = `${COLUMN} [data-ask-past]`
const PAST = `${COLUMN} [data-ask-view="past"]`
const BACK = `${COLUMN} [data-ask-back]`
const MENU = '[data-ask-plus-menu]'
const WORDS = 'Past conversations'
const HOUR = 3_600_000
const row = (id: string) => `${PAST} [data-ask-recent="${id}"]`
const thread = (id: string) => `${COLUMN} [data-ask-thread="${id}"]`

/** Six conversations, one an hour, the newest line first. The agent is at work in the third. */
const six = () =>
  ['Six', 'Five', 'Four', 'Three', 'Two', 'One'].map((name, i) =>
    asked(`q${6 - i}`, `${name}, warmer`, Date.now() - (i + 2) * HOUR, { answeredAt: 1 }),
  )
const AT_WORK = aRun('running', { canvasId: 'c', chatMessageId: 'q4', startedAt: 1 })
const ORDER = ['q6', 'q5', 'q4', 'q3', 'q2', 'q1']

async function press(page: Page, key: KeyInput) {
  await page.keyboard.press(key)
  await nextFrames(page)
}

describe.skipIf(!findBrowserPath())('the past conversations', { timeout: 60_000 }, () => {
  const pages = pagePerTest()
  let page: Page

  beforeEach(async () => {
    page = await pages.open()
    await page.setViewport({ width: 1440, height: 900 })
    await prepareCanvasPage(page)
    page.setDefaultTimeout(30_000)
    const frames = ['One', 'Two'].map((name, i) =>
      canvasFrame({ id: name.toLowerCase(), name, x: i * 400, y: 0, width: 300, height: 200 }),
    )
    await showCanvasPage(page, frames, '', 'stored')
    page.setDefaultTimeout(8_000)
    await page.evaluate(() => window.canvasPageHarness.settled())
    await openAgentTab(page)
  })

  async function set(state: Record<string, unknown>) {
    await page.evaluate((state) => window.canvasPageHarness.set(state as never), state)
    await nextFrames(page)
  }
  const become = async (role: string) => {
    await page.evaluate((role) => window.canvasPageHarness.get().setRole(role as never), role)
    await set({ readerColumnOpen: true, readerShows: 'agent' })
  }
  const rows = () =>
    page.$$eval(`${PAST} [data-ask-recent]`, (all) => all.map((el) => (el as HTMLElement).dataset.askRecent))
  /** What has the keyboard. */
  const keyboard = () =>
    page.evaluate(() => {
      const at = document.activeElement as HTMLElement
      if (at === document.body) return 'the canvas'
      if (at.matches('[data-right-column] [data-ask-field] textarea')) return 'the field'
      return at.matches('[data-ask-back]') ? 'the way back' : at.dataset.askRecent
    })
  const words = (selector: string) => page.$eval(selector, (el) => (el as HTMLTextAreaElement).value)
  const chips = () =>
    page.$$eval(`${COLUMN} [data-ask-field] [data-ask-chip]`, (all) => all.map((el) => el.textContent))
  const places = () => page.evaluate(() => window.canvasPageHarness.frames().map(({ id, x, y }) => ({ id, x, y })))
  const picked = () => page.evaluate(() => window.canvasPageHarness.get().selectedIds)
  /** The list is there, and the keyboard on its way back. */
  async function shown(message: string) {
    await page.waitForSelector(PAST, { visible: true })
    await expect.poll(keyboard, { message }).toBe('the way back')
  }
  async function back() {
    await page.click(BACK)
    await page.waitForSelector(PAST, { hidden: true })
  }
  async function fromPlus(box: string) {
    await page.click(`${box} [data-ask-plus]`)
    await entered(page, MENU)
    await page.click(`::-p-xpath(//*[@data-ask-plus-menu]//*[@role="menuitem"][normalize-space(.)="${WORDS}"])`)
    await page.waitForSelector(MENU, { hidden: true })
  }
  async function fromSlash(field: string) {
    await page.focus(field)
    await page.keyboard.type(' /past')
    await page.waitForSelector('[data-ask-menu] [role="option"]')
    await press(page, 'Enter')
  }
  async function openLine() {
    await page.evaluate(() => (document.activeElement as HTMLElement).blur())
    await page.evaluate(() => window.canvasPageHarness.get().select('one'))
    await nextFrames(page)
    await press(page, '/')
    await page.waitForSelector(`${LINE}[data-side]:not(.opacity-0)`)
    await entered(page, `${LINE} > div`)
  }

  it('open from the head, "+" and the list of `/` of Agent, and what was typed is there on the way back', async () => {
    await set({ chat: six(), runs: [AT_WORK] })
    /* before Runs, both at the left; its words show at 320px in English */
    const head = await page.$$eval(`${COLUMN} [data-ask-line] button`, (all) =>
      all.map((el) => ({ said: el.textContent, left: el.getBoundingClientRect().left })),
    )
    expect(head.map(({ said }) => said).slice(0, 2)).toEqual([WORDS, 'Runs'])
    expect(head[1]!.left - head[0]!.left).toBeLessThan(180)
    expect(
      await page.$eval(CLOCK, (el) => [!!el.querySelector('svg'), el.getBoundingClientRect().width > 100]),
    ).toEqual([true, true])

    await page.focus(FIELD)
    await page.keyboard.type('Half @')
    await press(page, 'Enter')
    const files = await page.$(`${COLUMN} [data-ask-field] input[type="file"]`)
    await files!.evaluate((el) => {
      const held = new DataTransfer()
      const dot = Uint8Array.from(atob('R0lGODlhAQABAAAAACw='), (c) => c.charCodeAt(0))
      held.items.add(new File([dot], 'dot.gif', { type: 'image/gif' }))
      ;(el as HTMLInputElement).files = held.files
      el.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await expect.poll(chips).toHaveLength(2)
    const held = await chips()

    const doors: [string, () => Promise<unknown>][] = [
      ['the clock', () => page.click(CLOCK)],
      ['"+"', () => fromPlus(`${COLUMN} [data-ask-field]`)],
      ['`/`', () => fromSlash(FIELD)],
    ]
    for (const [door, go] of doors) {
      await go()
      await shown(door)
      expect(await rows(), door).toEqual(ORDER)
      expect(await page.$(FIELD), door).toBeNull()
      expect(
        await page.$eval(`${COLUMN} [data-ask-line]`, (el) => [...el.children].map((one) => one.textContent)),
      ).toEqual([WORDS, 'Conversation'])
      await back()
      await expect.poll(keyboard, { message: door }).toBe('the field')
      expect([(await words(FIELD)).trim(), await chips()], door).toEqual(['Half', held])
    }

    /* one name and one place in the menu and in the list */
    await page.click(`${COLUMN} [data-ask-plus]`)
    await entered(page, MENU)
    const menu = await page.$$eval(`${MENU} > *`, (all) =>
      all.map((el) => (el.getAttribute('role') === 'separator' ? '-' : (el as HTMLElement).innerText.split('\n')[0])),
    )
    expect(menu.slice(menu.indexOf('-'))).toEqual(['-', WORDS, 'Compare models', 'Connect an agent'])
    await press(page, 'Escape')
    await page.waitForSelector(MENU, { hidden: true })
  })

  it('has rows one walks with the arrows, and a press on one opens it', async () => {
    await set({ chat: six(), runs: [AT_WORK] })
    await page.evaluate(() => window.canvasPageHarness.get().select('one'))
    const before = await places()
    await page.click(CLOCK)
    await shown('the clock')
    /* the first words, then where the work stands or the age */
    const read = await page.$$eval(`${PAST} [data-ask-recent]`, (all) =>
      all.map((el) => [
        el.children[0]!.textContent,
        el.querySelector('[data-ask-state]')?.getAttribute('data-ask-state') ?? null,
      ]),
    )
    expect(read[0]).toEqual(['Six, warmer', null])
    expect(read[2]).toEqual(['Four, warmer', 'running'])
    expect(await page.$eval(row('q6'), (el) => el.children[1]!.textContent)).toMatch(/^2\s?h/)

    await press(page, 'Tab')
    const walked = [await keyboard()]
    for (const key of ['ArrowDown', 'ArrowDown', 'ArrowUp', 'End', 'ArrowDown', 'Home', 'ArrowUp'] as const) {
      await press(page, key)
      walked.push(await keyboard())
    }
    expect(walked).toEqual(['q6', 'q5', 'q4', 'q5', 'q1', 'q1', 'q6', 'q6'])
    expect([await places(), await picked()]).toEqual([before, ['one']])

    /* a key, then the pointer: the keyboard is where Recent leaves it */
    await press(page, 'End')
    await press(page, 'Enter')
    await page.waitForSelector(thread('q1'))
    await expect.poll(keyboard).toBe('the field')
    await page.click(CLOCK)
    await shown('the clock, from a conversation')
    await page.click(row('q3'))
    await page.waitForSelector(thread('q3'))
    expect(await keyboard()).toBe('the canvas')

    /* Esc gives the canvas the keyboard, as in Runs, and closes nothing */
    await page.click(CLOCK)
    await shown('the clock, again')
    await press(page, 'Escape')
    expect([await keyboard(), await rows(), await picked()]).toEqual(['the canvas', ORDER, ['one']])
  })

  it('open from the line, whatever the column has, and the line keeps its words', async () => {
    await set({ chat: six() })
    await page.focus(FIELD)
    await page.keyboard.type('Half')
    const from: [string, Record<string, unknown>][] = [
      ['a folded column', { rightColumnOpen: false, rightList: null }],
      ['Design', { rightColumnOpen: true, rightTab: 'settings', rightList: null }],
      ['a list', { rightColumnOpen: true, rightTab: 'settings', rightList: { of: 'comments', folded: false } }],
      /* the list was left open behind Design */
      ['Design, over the list', { rightColumnOpen: true, rightTab: 'settings', rightList: null, askView: 'past' }],
    ]
    for (const [place, state] of from)
      for (const door of ['"+"', '`/`']) {
        const where = `${door}, from ${place}`
        await set({ askView: 'ask', ...state })
        await openLine()
        const field = `${LINE} textarea`
        if (!(await words(field))) await page.keyboard.type('Warmer')
        expect((await words(field)).trim(), where).toBe('Warmer')
        await (door === '"+"' ? fromPlus(LINE) : fromSlash(field))
        await page.waitForSelector(LINE, { hidden: true })
        await shown(where)
        expect(await rows(), where).toEqual(ORDER)
        expect(await picked(), where).toEqual(['one'])
      }
    await page.click(row('q2'))
    await page.waitForSelector(thread('q2'))
    expect(await words(FIELD)).toBe('Half')
    await openLine()
    expect((await words(`${LINE} textarea`)).trim()).toBe('Warmer')
  })

  it('follow what is said meanwhile, and the row with the keyboard keeps it', async () => {
    const chat = six()
    await set({ chat, runs: [AT_WORK] })
    await page.click(CLOCK)
    await shown('the clock')
    for (const key of ['Tab', 'ArrowDown', 'ArrowDown', 'ArrowDown'] as const) await press(page, key)
    expect(await keyboard()).toBe('q3')
    const say = (lines: ChatMessage[]) => set({ chat: lines })
    const answer = told('a1', 'Done', Date.now(), { threadId: 'q1' })
    await say([answer, ...chat])
    expect([await rows(), await keyboard()]).toEqual([['q1', 'q6', 'q5', 'q4', 'q3', 'q2'], 'q3'])
    await say([asked('q7', 'Seven', Date.now()), answer, ...chat])
    expect([await rows(), await keyboard()]).toEqual([['q7', 'q1', 'q6', 'q5', 'q4', 'q3', 'q2'], 'q3'])
    /* its own row is the one that goes up */
    await say([told('a3', 'Done', Date.now(), { threadId: 'q3' }), answer, ...chat])
    expect([(await rows())[0], await keyboard()]).toEqual(['q3', 'q3'])
    await set({ runs: [{ ...AT_WORK, state: 'needs_input' }] })
    expect(await page.$eval(row('q4'), (el) => el.textContent)).toContain('needs your answer')
    await set({ runs: [{ ...AT_WORK, state: 'done' }] })
    expect(await page.$(`${row('q4')} [data-ask-state]`)).toBeNull()
    /* it left the log */
    await say(chat.filter(({ id }) => id !== 'q3'))
    await expect.poll(keyboard).toBe('the way back')

    /* as many as the canvas keeps */
    await say(Array.from({ length: 200 }, (_, i) => asked(`n${i}`, `Ask ${i}`, Date.now() - i * HOUR)))
    expect(await rows()).toHaveLength(200)
    await page.focus(row('n0'))
    await press(page, 'End')
    const last = await page.$eval(row('n199'), (el) => {
      const { bottom, height } = el.getBoundingClientRect()
      return [el === document.activeElement, bottom <= innerHeight, height]
    })
    expect(last).toEqual([true, true, 32])

    await say([])
    expect(await page.$eval(PAST, (el) => (el as HTMLElement).innerText.trim())).toBe('Nothing asked yet')
  })

  it.each(['comment', 'view'])('are there for somebody whose role is %s, with their way back', async (role) => {
    await set({ chat: six(), runs: [AT_WORK] })
    await become(role)
    const head = `${COLUMN} [data-ask-line]`
    expect(await page.$eval(head, (el) => el.querySelector('h2')!.textContent)).toBe('Conversation')
    expect(await page.$$eval(`${head} button`, (all) => all.slice(0, 2).map((el) => el.textContent))).toEqual([
      WORDS,
      'Runs',
    ])
    await page.click(CLOCK)
    await shown(role)
    expect(await rows()).toEqual(ORDER)
    expect(await page.$(`${COLUMN} [data-column-close]`)).not.toBeNull()
    await back()
    await page.click(CLOCK)
    await shown(role)
    await press(page, 'Tab')
    /* the cross is after the way back */
    await press(page, 'Tab')
    await press(page, 'ArrowDown')
    await press(page, 'Enter')
    await page.waitForSelector(thread('q5'))
    /* who only looks has no field: the canvas has it, as after Recent */
    await expect.poll(keyboard).toBe(role === 'comment' ? 'the field' : 'the canvas')
    if (role === 'view') return
    /* the list of `/` of who only comments is the one of before */
    await page.keyboard.type('/')
    await page.waitForSelector('[data-ask-menu]')
    expect(await page.$$eval('[data-ask-menu] [role="option"]', (all) => all.map((el) => el.textContent))).toEqual([
      'New thread',
    ])
  })

  it('are not in the sheet of a small window: it has the conversation', async () => {
    await set({ chat: six(), runs: [AT_WORK] })
    await page.click(CLOCK)
    await shown('the clock')
    for (const role of ['edit', 'view']) {
      await page.setViewport({ width: 900, height: 900 })
      await page.waitForSelector(COLUMN, { hidden: true })
      await become(role)
      await set({ askSheetOpen: true })
      await page.waitForSelector(':is([data-ask-thread], [data-ask-start])', { visible: true })
      expect(await page.$('[data-ask-past], [data-ask-view]'), role).toBeNull()
      expect(await page.$eval('[data-ask-heading]', (el) => el.textContent), role).toBe('Ask')
      if (role === 'edit') {
        await page.focus('[data-ask-field] textarea')
        await page.keyboard.type('/')
        await page.waitForSelector('[data-ask-menu]')
        expect(
          await page.$$eval('[role="option"]', (all) => all.some((el) => el.textContent === 'Past conversations')),
        ).toBe(false)
        await press(page, 'Backspace')
      }
      await page.setViewport({ width: 1440, height: 900 })
      await page.waitForSelector(PAST, { visible: true })
    }
  })
})
