import { beforeEach, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import type { AgentTask } from '../shared/types'
import { findBrowserPath } from '../server/screenshot'
import { aRun, asked } from './askRows'
import { nextFrames, pagePerTest } from './browser'
import { boxOf, CLAUDE, FLOATING, headOf, room } from './rightHeadRig'

/* What an editor has while the tab Agent is not in view (DIA-96): the cards of the
   agents at work above the bar. And what Agent starts with: "Getting started",
   over the start of a conversation (DIA-180). */

const COLUMN = '[data-right-column]'
const FIRST_STEPS = `${COLUMN} [data-getting-started]`
const CARD = '[data-run-card]'
const tab = (value: 'settings' | 'agent') => `${COLUMN} [role="tab"][id$="-trigger-${value}"]`
const button = (words: string) => `${FIRST_STEPS} ::-p-xpath(.//button[normalize-space(.)="${words}"])`

describe.skipIf(!findBrowserPath())('while the tab Agent is out of view', { timeout: 40_000 }, () => {
  const pages = pagePerTest()
  let page: Page
  let head: ReturnType<typeof headOf>
  beforeEach(async () => {
    page = await pages.open()
    page.setDefaultTimeout(10_000)
    head = headOf(page)
  })

  const seen = (selector: string) =>
    page.$$eval(selector, (all) => all.some((el) => el.checkVisibility({ visibilityProperty: true })))
  const choose = async (value: 'settings' | 'agent') => {
    await page.locator(tab(value)).click()
    await page.waitForSelector(`${tab(value)}[aria-selected="true"]`)
    await nextFrames(page)
  }
  const hideAll = async () => {
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    await page.keyboard.down('Meta')
    await page.keyboard.press('.')
    await page.keyboard.up('Meta')
    await nextFrames(page)
  }
  /** Each step, with a line through its name once it is done. */
  const steps = () =>
    page.$$eval(`${FIRST_STEPS} span`, (all) =>
      all
        .filter((el) => /your own agent|Give it a task/.test(el.textContent) && !el.children.length)
        .map((el) => getComputedStyle(el).textDecorationLine === 'line-through'),
    )

  describe('"Getting started"', () => {
    it.each([
      ['docked', {}],
      ['floating', FLOATING],
    ])(
      'is over the start of Agent, with the left column open or not, and never over the canvas: %s',
      async (_, storage) => {
        await head.open({ storage })
        await choose('agent')
        const first = (await page.waitForSelector(FIRST_STEPS, { visible: true }))!
        const [card, column, line, start] = [
          await boxOf(page, FIRST_STEPS),
          await boxOf(page, COLUMN),
          await boxOf(page, `${COLUMN} [data-ask-line]`),
          await boxOf(page, `${COLUMN} ::-p-xpath(.//*[normalize-space(text())="What should change?"])`),
        ]
        expect(card.left).toBeGreaterThanOrEqual(column.left)
        expect(card.right).toBeLessThanOrEqual(column.right)
        /* right under Runs, which its last words send to, and the question after it */
        expect(card.top - line.bottom).toBeGreaterThanOrEqual(0)
        expect(card.top - line.bottom).toBeLessThan(24)
        expect(start.top).toBeGreaterThan(card.bottom)
        /* all of it, the field included, with nothing to scroll */
        expect((await boxOf(page, `${COLUMN} [data-ask-field]`)).bottom).toBeLessThanOrEqual(900)
        const scrolls = await page.$eval(
          FIRST_STEPS,
          (el) => el.parentElement!.scrollHeight - el.parentElement!.clientHeight,
        )
        expect(scrolls).toBe(0)
        expect(await first.evaluate((el) => getComputedStyle(el).boxShadow)).toBe('none')
        expect(await seen('[data-layers-panel]')).toBe(true)
        const said = () => page.evaluate(() => document.body.innerText.split('Getting started').length - 1)
        expect(await said()).toBe(1)
        await page.evaluate(() => window.canvasPageHarness.set({ columnOpen: false }))
        await nextFrames(page)
        expect(await seen(FIRST_STEPS)).toBe(true)
        expect(await said()).toBe(1)
        /* it stays with a frame picked, and the settings of the page have it no more */
        await page.click('[data-frame-name]')
        await nextFrames(page)
        expect(await seen(FIRST_STEPS)).toBe(true)
        await head.set({ selectedId: null, selectedIds: [] })
        await choose('settings')
        expect(await said()).toBe(0)
        await choose('agent')
        /* a conversation takes its place, and a new one brings it back */
        await head.set({ chat: [asked('q1', 'Warmer', Date.now())] })
        await page.locator('[data-ask-recent]').click()
        await page.waitForSelector(FIRST_STEPS, { hidden: true })
        await page.locator('[data-ask-new]').click()
        await page.waitForSelector(FIRST_STEPS, { visible: true })
      },
    )

    it('ticks what an agent did while Design or a list was in view, then is put away for good', async () => {
      await head.open()
      await choose('agent')
      await page.waitForSelector(FIRST_STEPS)
      expect(await steps()).toEqual([false, false])
      await choose('settings')
      const task: AgentTask = { id: 't', agentName: CLAUDE.name, color: '', status: 'Drawing', startedAt: 1 }
      await head.set(room(CLAUDE))
      await head.set({ rightList: { of: 'comments', folded: false } })
      expect(await seen(FIRST_STEPS)).toBe(false)
      await head.set({ tasks: [task] })
      await head.set({ tasks: [], presences: {}, rightList: null })
      await choose('agent')
      expect(await steps()).toEqual([true, true])
      expect(await page.$eval(FIRST_STEPS, (el) => el.textContent)).toContain('step by step, open Runs, above.')

      await page.locator(button('Got it')).click()
      await page.waitForSelector(FIRST_STEPS, { hidden: true })
      expect(await seen(`${COLUMN} ::-p-text(What should change?)`)).toBe(true)
      const kept = await page.evaluate(() => localStorage.getItem('doop:onboarding')!)
      expect(JSON.parse(kept)).toEqual({ connected: true, tasked: true, dismissed: true })
      await head.open({ storage: { 'doop:onboarding': kept } })
      await choose('agent')
      await page.waitForSelector(`${COLUMN} ::-p-text(What should change?)`)
      expect(await page.$(FIRST_STEPS)).toBeNull()
    })

    it('leaves the Connect window open when it goes, and the keyboard in the field after the cross', async () => {
      await head.open()
      await choose('agent')
      await page.locator(button('Connect AI')).click()
      await page.waitForSelector('[role="dialog"]', { visible: true })
      /* a list takes its place, and an agent comes */
      await head.set({ rightList: { of: 'comments', folded: false }, ...room(CLAUDE) })
      await page.waitForSelector(FIRST_STEPS, { hidden: true })
      expect(await seen('[role="dialog"]')).toBe(true)
      await page.keyboard.press('Escape')
      await page.waitForSelector('[role="dialog"]', { hidden: true })

      await head.set({ rightList: null })
      await page.waitForSelector(FIRST_STEPS, { visible: true })
      expect(await steps()).toEqual([true, false])
      await page.focus(`${FIRST_STEPS} button[aria-label="Dismiss"]`)
      await page.keyboard.press('Enter')
      await page.waitForSelector(FIRST_STEPS, { hidden: true })
      await expect.poll(() => page.evaluate(() => !!document.activeElement!.closest('[data-ask-field]'))).toBe(true)
    })

    it('is an editor’s, and on a phone the button at the top left and its sheet', async () => {
      await head.open()
      for (const role of ['comment', 'view'] as const) {
        await page.evaluate((role) => window.canvasPageHarness.get().setRole(role), role)
        /* on the conversation, where an editor has it: the comments would not have it anyway */
        await head.set({ readerColumnOpen: true, readerShows: 'agent' })
        await page.waitForSelector(`${COLUMN} [data-ask-start]`, { visible: true })
        expect(await page.evaluate(() => document.body.innerText.includes('Getting started'))).toBe(false)
      }
      await head.open({ width: 390, height: 800 })
      const opens = '::-p-xpath(//button[starts-with(normalize-space(.),"Getting started")])'
      const { x, y, width, height } = (await (await page.waitForSelector(opens))!.boundingBox())!
      expect([x, y]).toEqual([12, 12])
      /* its end: the island with the name of the canvas lies over its start */
      await page.mouse.click(x + width - 12, y + height / 2)
      const sheet = (await page.waitForSelector('[role="dialog"]', { visible: true }))!
      expect(await sheet.evaluate((el) => el.textContent)).toContain('Two steps to bring your own agent')
      await page.locator('::-p-xpath(//button[normalize-space(.)="Dismiss checklist"])').click()
      await page.waitForSelector(opens, { hidden: true })
    })
  })

  it('the cards of the agents show, and only then, and keep their count meanwhile', async () => {
    await head.open()
    await choose('settings')
    await head.set({ runs: [aRun('running', { id: 'a' }), aRun('needs_input', { id: 'b', chatMessageId: 'q2' })] })
    await page.waitForSelector(CARD, { visible: true })
    const is = async (shown: boolean, when: string) => {
      await nextFrames(page)
      expect(await seen(CARD), when).toBe(shown)
    }
    await choose('agent')
    await is(false, 'on Agent')
    for (const askView of ['runs', 'activity'] as const) {
      await head.set({ askView })
      await is(false, `on ${askView}`)
      /* what waits is told by the tab, whatever it shows */
      const told = await page.$eval(tab('agent'), (el) => el.getAttribute('aria-label'))
      expect(told, askView).toBe('Agent, a run waits for an answer')
    }
    for (const of of ['comments', 'memory'] as const) {
      await head.set({ rightList: { of, folded: false } })
      await is(true, `with ${of} in the place of the tabs`)
    }
    await head.set({ rightList: null })
    await is(false, 'with the list closed')
    await page.locator('[data-right-toggle]').click()
    await is(true, 'with the column folded')
    await page.locator('[data-right-toggle]').click()
    await is(false, 'with the column back')
    /* one that ends out of sight is not told as new later */
    await head.set({ runs: [aRun('needs_input', { id: 'b', chatMessageId: 'q2' })] })
    await choose('settings')
    await is(true, 'on Design')
    expect(await page.$$(CARD)).toHaveLength(1)
    await hideAll()
    await is(false, 'with everything hidden')
    await hideAll()
    await is(true, 'with everything back')
    await head.set({ tool: 'mark' })
    await is(false, 'while one marks')
    await head.set({ tool: 'select' })
    await is(true, 'with Mark put away')

    /* somebody who cannot edit has the conversation in the same place */
    await page.evaluate(() => window.canvasPageHarness.get().setRole('comment'))
    await is(true, 'for a commenter, with nothing open')
    await head.set({ readerColumnOpen: true })
    await is(true, 'for a commenter, on the comments')
    await head.set({ readerShows: 'agent' })
    await is(false, 'for a commenter, on the conversation')
  })
})
