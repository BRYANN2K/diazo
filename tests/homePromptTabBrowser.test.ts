import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot'
import { EditorRig, type EditorPerson } from './editorRig'

/* The canvas that a prompt on Home has just made opens on Agent, where the work or
   what went wrong is told; after that it opens on Design, as every canvas does. */

const COLUMN = '[data-right-column]'
const FIELD = `${COLUMN} [data-ask-field] textarea`
const BRIEF = 'A pricing page for a bakery'
const DESIGN = ['Design (open)', 'Agent']
const AGENT = ['Design', 'Agent (open)']
const DESKTOP = { width: 1400, height: 900 }

const tabs = (page: Page) =>
  page.$$eval(`${COLUMN} [role="tablist"][aria-label="Right column"] [role="tab"]`, (all) =>
    all.map((one) => `${one.textContent}${one.getAttribute('aria-selected') === 'true' ? ' (open)' : ''}`),
  )

/** The page is told each tab that was open, from its first paint on. */
const watchTabs = (page: Page) =>
  page.evaluateOnNewDocument(() => {
    const opened: string[] = []
    Object.assign(window, { opened })
    const read = () => {
      const open = document.querySelector('[data-right-column] [role="tab"][aria-selected="true"]')?.textContent
      if (open && opened.at(-1) !== open) opened.push(open)
      requestAnimationFrame(read)
    }
    requestAnimationFrame(read)
  })
const opened = (page: Page) => page.evaluate(() => (window as unknown as { opened: string[] }).opened)

/** The server refuses the card that carries the brief. */
const refuseCards = (page: Page) =>
  page.evaluateOnNewDocument(() => {
    const send = window.fetch
    window.fetch = (input, init) =>
      init?.method === 'POST' && String(input).endsWith('/cards')
        ? Promise.resolve(Response.json({ error: 'The queue is full' }, { status: 503 }))
        : send(input, init)
  })

/** The desktop app, which opens a canvas in a tab of its own. */
const asDesktop = (page: Page) =>
  page.evaluateOnNewDocument(() => Object.assign(window, { __DOOP_DESKTOP__: '0.14.0' }))

const canvasIn = async (page: Page) => {
  await page.waitForFunction(() => {
    const name = document.querySelector('[data-canvas-title]')?.textContent
    return location.pathname.startsWith('/c/') && !!name && !name.includes('…')
  })
  await page.waitForSelector(COLUMN)
}

describe.skipIf(!findBrowserPath())('a canvas made by a prompt on Home', { timeout: 60_000 }, () => {
  let rig: EditorRig
  let maya: EditorPerson
  beforeAll(async () => {
    rig = await EditorRig.start()
    maya = await rig.signUp('maya-home@test.dev', 'Maya')
    await rig.stub.connect(maya.client)
    rig.stub.says(() => ({ text: 'Done.' }))
  }, 120_000)
  afterEach(() => rig?.closePages())
  afterAll(() => rig?.stop())

  async function prompt(...before: ((page: Page) => Promise<unknown>)[]): Promise<Page> {
    const page = await maya.visit('/', DESKTOP, 'en', {}, async (page) => {
      for (const prepare of [watchTabs, ...before]) await prepare(page)
    })
    await page.locator('[data-slot="home-hero"] textarea').fill(BRIEF)
    await page.keyboard.press('Enter')
    await canvasIn(page)
    return page
  }

  const SHELLS: [string, ((page: Page) => Promise<unknown>)[]][] = [
    ['a browser', []],
    ['the desktop app', [asDesktop]],
  ]

  it.each(SHELLS)('opens on Agent when the prompt left, then on Design: %s', async (_, shell) => {
    const page = await prompt(...shell)
    const made = new URL(page.url()).pathname
    expect(await tabs(page)).toEqual(AGENT)
    expect(await opened(page)).toEqual(['Agent'])
    await page.waitForSelector(FIELD, { visible: true })

    /* the next time: by the history, then by a reload */
    await page.goBack()
    await page.waitForSelector('[data-slot="home-hero"]')
    await page.goForward()
    await canvasIn(page)
    expect(await tabs(page)).toEqual(DESIGN)
    expect(new URL(page.url()).pathname).toBe(made)
  })

  it.each(SHELLS)('opens on Agent with the error and the words when it did not leave: %s', async (_, shell) => {
    const page = await prompt(refuseCards, ...shell)
    expect(await tabs(page)).toEqual(AGENT)
    await page.waitForSelector(`${COLUMN} ::-p-text(The queue is full)`, { visible: true })
    expect(await page.$eval(FIELD, (el) => (el as HTMLTextAreaElement).value)).toContain(BRIEF)

    await page.reload()
    await canvasIn(page)
    expect(await tabs(page)).toEqual(DESIGN)
  })

  it('leaves the other canvases on Design', async () => {
    const page = await prompt()
    await page.goBack()
    await page.waitForSelector('[data-slot="home-hero"]')
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    await page.keyboard.press('n')
    await canvasIn(page)
    expect(await tabs(page)).toEqual(DESIGN)
  })
})
