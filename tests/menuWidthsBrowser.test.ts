import { describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot.ts'
import { LOCALE_STORAGE_KEY } from '../src/lib/i18n/locale.ts'
import { entered, pagePerTest } from './browser.ts'
import { canvasFrame, openCanvasPage } from './canvasPageFixture.ts'
import { cutWords } from './cutWords.ts'

/* Every dropdown whose rows carry keys, on the canvas page. ⌘ is one glyph and
   Ctrl+ is five, so each platform is read on any machine. A menu has its own
   width, and may grow to 280px for a label its key leaves no room for; a longer
   label goes on a second line. A width is exact where the words leave plenty of
   room: another system draws them some pixels wider. The right-click menus are
   in elementContextMenuBrowser.test.ts. */

const FRAME = canvasFrame({ id: 'f', name: 'Pricing', x: 0, y: 0, width: 400, height: 300 })
const GROWS_TO = 280
const MENU = '[data-slot="dropdown-menu-content"]'
const SUBMENU = '[data-slot="dropdown-menu-sub-content"]'

/* the button of each menu, its width, where it may grow, and the width of its submenus */
const MENUS = [
  {
    name: 'main menu',
    trigger: '[data-canvas-title] [aria-haspopup="menu"]',
    width: 220,
    grows: ['Linux x86_64'],
    submenus: 300,
  },
  { name: '"…" of the left column', trigger: '[data-column-menu]', width: 260, grows: [] },
  {
    name: 'zoom',
    trigger: '[data-zoom-controls] [aria-haspopup="menu"]',
    width: 220,
    grows: ['MacIntel', 'Linux x86_64'],
  },
]
/* and in a window of 900px the "…" of the bar, then the one at the head of the Layers sheet */
const BAR_MENU = { name: '"…" of the bar', trigger: '[data-editor-more]', width: 260, grows: [], submenus: 260 }
const SHEET_MENU = { name: 'head of Layers', trigger: '[data-layers-view]', width: 220 }

/* the one label that needs more than 280px, in the menu of the zoom */
const LONG: Record<string, object[]> = {
  'pt-BR': [{ label: 'Ocultar cursores dos colaboradores', height: 44, keyInside: true, keyLevel: true }],
}

describe.skipIf(!findBrowserPath())('the dropdowns that carry keys', { timeout: 30_000 }, () => {
  const pages = pagePerTest()

  async function open(locale: string, platform: string): Promise<Page> {
    const page = await pages.open()
    await page.setViewport({ width: 1440, height: 1000 })
    await page.evaluateOnNewDocument(
      (platform, key, locale) => {
        Object.defineProperty(navigator, 'platform', { get: () => platform })
        localStorage.setItem(key, locale)
      },
      platform,
      LOCALE_STORAGE_KEY,
      locale,
    )
    await openCanvasPage(page, [FRAME])
    /* a toggle that is on also gives its check some of the room */
    await page.evaluate(() =>
      window.canvasPageHarness.set({ connected: true, columnOpen: true, rulers: true, outlines: true }),
    )
    return page
  }

  it.each([
    ['en', 'MacIntel'],
    ['en', 'Linux x86_64'],
    ['pt-BR', 'MacIntel'],
    ['pt-BR', 'Linux x86_64'],
  ])('cut no word and keep their width, in %s on %s', async (locale, platform) => {
    const page = await open(locale, platform)
    const problems: string[] = []

    /** Notes what is wrong with an open menu, and gives back its rows on more than one line. A row
     *  that is off says why under its label on a phone, on lines of its own (MenuReason). */
    async function read(menu: string, selector: string, own: number, most = own) {
      await entered(page, selector)
      const width = await page.$eval(selector, (el) => (el as HTMLElement).offsetWidth)
      if (width < own || width > most) problems.push(`${menu}: ${width}px wide, not ${own} to ${most}`)
      problems.push(...(await cutWords(page, [FRAME.name])).map((problem) => `${menu}: ${problem}`))
      return page.$$eval(`${selector} [role^="menuitem"]`, (rows) =>
        rows
          .filter((row) => !row.matches('[data-menu-reason]') && row.getBoundingClientRect().height > 28)
          .map((row) => {
            const words = document.createRange()
            words.selectNode(row.firstChild!)
            const label = words.getBoundingClientRect()
            const key = row.lastElementChild!.getBoundingClientRect()
            const middle = (box: DOMRect) => box.top + box.height / 2
            return {
              label: row.firstChild!.textContent,
              height: row.getBoundingClientRect().height,
              keyInside: key.left >= label.right && key.right <= row.getBoundingClientRect().right,
              keyLevel: Math.abs(middle(key) - middle(label)) <= 1,
            }
          }),
      )
    }

    /* the narrowest window of a computer: the left column is 264px wide */
    await page.setViewport({ width: 901, height: 1000 })
    await page.waitForFunction(
      () => document.querySelector('[data-layers-panel]')?.getBoundingClientRect().width === 264,
    )
    const readAll = async ({ name, trigger, width, grows, submenus }: (typeof MENUS)[number]) => {
      await page.locator(trigger).click()
      const tall = await read(name, MENU, width, grows.includes(platform) ? GROWS_TO : width)
      expect(tall, `${name}, the rows on two lines`).toEqual(name === 'zoom' ? (LONG[locale] ?? []) : [])
      const rows = await page.$$(`${MENU} [data-slot="dropdown-menu-sub-trigger"]`)
      expect(rows.length > 0, `${name} has submenus`).toBe(submenus !== undefined)
      for (const row of rows) {
        await row.focus()
        await page.keyboard.press('ArrowRight')
        expect(await read(`${name}, ${await row.evaluate((el) => el.textContent)}`, SUBMENU, submenus!)).toEqual([])
        await page.keyboard.press('ArrowLeft')
        await page.waitForSelector(SUBMENU, { hidden: true })
      }
      await page.keyboard.press('Escape')
      await page.waitForSelector(MENU, { hidden: true })
    }
    for (const menu of MENUS) await readAll(menu)

    await page.setViewport({ width: 900, height: 1000 })
    await page.waitForSelector('[data-top-island="left"]')
    await page.waitForSelector('[data-layers-panel]', { hidden: true })
    await readAll(BAR_MENU)
    await page.keyboard.press('l')
    await page.locator(SHEET_MENU.trigger).click()
    expect(await read(SHEET_MENU.name, MENU, SHEET_MENU.width), 'its rows on two lines').toEqual([])
    expect(problems, problems.join('\n')).toEqual([])
  })
})
