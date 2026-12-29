import type { Page } from 'puppeteer-core'
import { nextFrames } from './browser'

/* The ways in to what the bar's "…" held until DIA-100, for a test that needs one of
   them open and does not care how. The doors themselves: tests/barDoorsBrowser.test.ts. */

const MENU = '[role="menu"]'
const COLUMN = '[data-right-column]'
const row = (words: string) => `::-p-xpath(//*[starts-with(@role,"menuitem")][.//*[starts-with(.,"${words}")]])`

/** A row of the "…" of the left column, or of the bar in a window of 900px or less. */
export async function fromMore(page: Page, words: string): Promise<void> {
  await page.locator('[data-column-menu], [data-editor-more]').click()
  await page.locator(row(words)).click()
  await page.waitForSelector(MENU, { hidden: true })
  await nextFrames(page)
}

/** The runs, from the line under the tabs of Agent. */
export async function toRuns(page: Page): Promise<void> {
  await page.keyboard.down('Meta')
  await page.keyboard.press('/')
  await page.keyboard.up('Meta')
  await runsOf(page)
}

/** The runs of somebody who cannot edit, from the same line in Conversation. */
export async function toRunsAsReader(page: Page): Promise<void> {
  await fromMore(page, 'Conversation')
  await runsOf(page)
}

async function runsOf(page: Page): Promise<void> {
  await page.locator(`${COLUMN} [data-ask-runs]`).click()
  await page.waitForSelector(`${COLUMN} [data-ask-view="runs"]`)
  await nextFrames(page)
}

/** The settings at the right, in the tab Design: the one a canvas opens on, wherever the test has been since. */
export async function openSettings(page: Page): Promise<void> {
  const tab = `${COLUMN} [role="tab"][id$="-trigger-settings"]`
  await page.locator(tab).click()
  await page.waitForSelector(`${tab}[aria-selected="true"]`)
  await nextFrames(page)
}

/** The tab Agent, pressed: a canvas opens on Design, the tab before it. */
export async function openAgentTab(page: Page): Promise<void> {
  const tab = `${COLUMN} [role="tab"][id$="-trigger-agent"]`
  await page.locator(tab).click()
  await page.waitForSelector(`${tab}[aria-selected="true"]`)
  await nextFrames(page)
}

/** Prototype mode, from the bar. */
export async function switchPrototype(page: Page): Promise<void> {
  await page.locator('[data-prototype-switch]').click()
  await nextFrames(page)
}
