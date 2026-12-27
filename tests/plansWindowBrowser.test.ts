import { expect, it, describe } from 'vitest'
import type { Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot'
import { fixtureUrl, nextFrames, pagePerTest } from './browser'

/* The window of the plans keeps the room of what comes with its workspace: the
   note and the button of the owner, or the words that send a member to them.
   Skipped without a Chromium. */

type Rig = { openPlans(locale: string): void; answer(role: string): void }

const LAST_WORDS = { en: 'Talk to us', 'pt-BR': 'Fale com a gente' }

/** Where the title, the row of the seats and what stands under it are, and how tall the window is.
 *  Nothing stands under the line of the receipts, the last one: on a phone it only makes the page longer. */
function places(page: Page, words: string) {
  return page.evaluate((under) => {
    const dialog = document.querySelector('[role="dialog"]')!
    const link = [...dialog.querySelectorAll('a')].find((a) => a.textContent === under)!
    const top = (el: Element) => Math.round(el.getBoundingClientRect().top)
    return {
      title: top(dialog.querySelector('h2')!),
      seats: top(dialog.querySelector('[data-plan-seats]')!),
      under: top(link),
      height: Math.round(dialog.getBoundingClientRect().height),
    }
  }, words)
}

describe.skipIf(!findBrowserPath())('the window of the plans in Chromium', { timeout: 30_000 }, () => {
  const pages = pagePerTest()

  it('moves nothing when its workspace comes, for the owner or a member', async () => {
    const page = await pages.open()
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }])
    await page.goto(fixtureUrl('plansWindow.html'))
    await page.waitForFunction(() => 'openPlans' in window)
    await page.evaluate(() => document.fonts.ready)
    const before: Record<string, unknown> = {}
    const after: Record<string, unknown> = {}
    for (const width of [1440, 390])
      for (const locale of ['en', 'pt-BR'] as const)
        for (const role of ['owner', 'member']) {
          const at = `${role}, ${locale}, ${width}px`
          await page.setViewport({ width, height: width === 390 ? 844 : 900 })
          await page.evaluate((l) => (window as unknown as Rig).openPlans(l), locale)
          await page.waitForFunction(() => document.querySelectorAll('[role="dialog"] ul').length === 3)
          await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))))
          before[at] = await places(page, LAST_WORDS[locale])
          await page.evaluate((r) => (window as unknown as Rig).answer(r), role)
          await page.waitForFunction(() =>
            document.querySelector('[role="dialog"] h2')?.textContent?.includes('Fieldnote'),
          )
          await nextFrames(page)
          const words = await page.$eval('[role="dialog"]', (el) => el.textContent!)
          expect(words.includes('sam@fieldnote.example'), at).toBe(role === 'owner')
          after[at] = await places(page, LAST_WORDS[locale])
        }
    expect(after).toEqual(before)
  })
})
