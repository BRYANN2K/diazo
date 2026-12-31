import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { CDPSession, Page } from 'puppeteer-core'
import type { Automation } from '../shared/automations.ts'
import { findBrowserPath } from '../server/screenshot.ts'
import { nextFrames } from './browser.ts'
import { EditorRig, type EditorPerson } from './editorRig.ts'

/* What only a real browser has: its back and forward buttons, its own question
   on a reload and on closing, and where the keyboard is. The three answers and
   a save that fails are in automationLeave.test.tsx. */

describe.skipIf(!findBrowserPath())('leaving an automation that is not saved', { timeout: 60_000 }, () => {
  let rig: EditorRig
  let person: EditorPerson
  let automation: Automation
  let page: Page
  let cdp: CDPSession

  beforeAll(async () => {
    rig = await EditorRig.start()
    person = await rig.signUp('leave@test.dev', 'Leave')
    const made = await person.client.post('/api/automations', {
      name: 'Friday review',
      steps: [{ id: 's1', type: 'agent', title: 'Review', prompt: 'Look', roles: ['doop'], canvasId: '' }],
    })
    automation = (await made.json()) as Automation
    page = await person.visit('/automations', { width: 1280, height: 900 }, 'en')
    cdp = await page.createCDPSession()
    await openFromList()
  }, 120_000)
  afterAll(() => rig?.stop())

  const QUESTION = '[role="dialog"]'
  const PROMPT = '[data-pan-node] textarea'
  const here = () => `/automations/${automation.id}`
  const address = () => page.evaluate(() => location.pathname)
  const answer = (words: string) => page.locator(`${QUESTION} button ::-p-text(${words})`).click()

  async function openFromList() {
    await page.locator('::-p-text(Friday review)').click()
    await page.waitForSelector(PROMPT)
  }

  /** The browser's own list of places, and which one it is on. */
  async function history() {
    const { currentIndex, entries } = await cdp.send('Page.getNavigationHistory')
    return { at: currentIndex, places: entries.map((entry) => new URL(entry.url).pathname) }
  }

  /** The back button (-1) or the forward one (1), as the browser does it. */
  async function press(step: -1 | 1) {
    const { currentIndex, entries } = await cdp.send('Page.getNavigationHistory')
    await cdp.send('Page.navigateToHistoryEntry', { entryId: entries[currentIndex + step]!.id })
  }

  async function pressAndStay(step: -1 | 1, stay: () => Promise<void>) {
    const before = await history()
    await press(step)
    await page.waitForSelector(QUESTION)
    await page.waitForFunction((path) => location.pathname === path, {}, here())
    expect(await history()).toEqual(before)
    await stay()
    await page.waitForSelector(QUESTION, { hidden: true })
    await nextFrames(page)
    expect(await history()).toEqual(before)
    expect(await page.$eval(PROMPT, (el) => (el as HTMLTextAreaElement).value)).toBe('Look twice')
    expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('TEXTAREA')
  }

  it('back and forward ask, and leave the history as it was', async () => {
    /* a place after the page, so that forward leads somewhere */
    await page.locator('header button ::-p-text(Automations)').click()
    await page.waitForFunction(() => location.pathname === '/automations')
    await press(-1)
    await page.locator(PROMPT).click()
    await page.keyboard.press('End')
    await page.keyboard.type(' twice')

    const escape = () => page.keyboard.press('Escape')
    const beside = () => page.mouse.click(20, 880)
    await pressAndStay(-1, escape)
    await pressAndStay(-1, beside)
    await pressAndStay(1, escape)
    await pressAndStay(1, () => answer('Cancel'))

    /* pressed again while the question is open: still one question */
    await press(-1)
    await page.waitForSelector(QUESTION)
    await page.waitForFunction((path) => location.pathname === path, {}, here())
    await press(-1)
    await nextFrames(page)
    await page.waitForFunction((path) => location.pathname === path, {}, here())
    expect(await page.$$(QUESTION)).toHaveLength(1)
    await escape()
    await page.waitForSelector(QUESTION, { hidden: true })
  })

  it('a reload and closing the tab bring the question of the browser', async () => {
    const asked: string[] = []
    page.on('dialog', (dialog) => {
      asked.push(dialog.type())
      void dialog.dismiss()
    })
    await page.evaluate(() => location.reload())
    await expect.poll(() => asked).toEqual(['beforeunload'])
    await page.close({ runBeforeUnload: true })
    await expect.poll(() => asked).toEqual(['beforeunload', 'beforeunload'])
    expect(page.isClosed()).toBe(false)
    expect(await address()).toBe(here())
  })

  it('back leaves once one has said so, and saves first when asked', async () => {
    const { at, places } = await history()
    await press(-1)
    await answer('Leave without saving')
    await page.waitForFunction(() => location.pathname === '/automations')
    expect(await history()).toEqual({ at: at - 1, places })
    const stored = async () =>
      (await (await person.client.get(`/api/automations/${automation.id}`)).json()) as Automation
    expect((await stored()).steps[0]).toMatchObject({ prompt: 'Look' })

    await press(1)
    await page.locator(PROMPT).click()
    await page.keyboard.press('End')
    await page.keyboard.type(' again')
    await press(-1)
    await answer('Save and leave')
    await page.waitForFunction(() => location.pathname === '/automations')
    expect(await history()).toEqual({ at: at - 1, places })
    expect((await stored()).steps[0]).toMatchObject({ prompt: 'Look again' })
  })

  it('back asks in a browser without the Navigation API too', async () => {
    await page.evaluateOnNewDocument(() => Object.defineProperty(window, 'navigation', { value: undefined }))
    await page.reload()
    await openFromList()
    await page.locator(PROMPT).click()
    await page.keyboard.press('End')
    await page.keyboard.type(' more')
    const before = await history()
    await press(-1)
    await page.waitForSelector(QUESTION)
    await page.waitForFunction((path) => location.pathname === path, {}, here())
    expect(await history()).toEqual(before)
    await answer('Leave without saving')
    await page.waitForFunction(() => location.pathname === '/automations')
    expect(await history()).toEqual({ ...before, at: before.at - 1 })
  })
})
