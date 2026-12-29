import { describe, expect, it } from 'vitest'
import { findBrowserPath } from '../server/screenshot.ts'
import { pagePerTest } from './browser.ts'
import { canvasFrame, openCanvasPage } from './canvasPageFixture.ts'

/* Help on a canvas: the Help menu and the command palette open the README of
   the public repository, in a new tab on the web and in the system browser
   from the desktop app. The account menu's link is in accountMenu.test.tsx. */

const README = 'https://github.com/BRYANN2K/diazo#readme'
const MENU_BUTTON = '[data-top-island="left"] [aria-haspopup="menu"]'

type Opened = Window & { opened: unknown[][]; __TAURI__?: unknown }

describe.skipIf(!findBrowserPath())('Docs, on a canvas', { timeout: 30_000 }, () => {
  const pages = pagePerTest()

  it('opens the README, from the Help menu, the palette and the desktop app', async () => {
    const page = await pages.open()
    await page.setViewport({ width: 1440, height: 900 })
    /* nothing leaves for github.com: what would open is written down */
    await page.evaluateOnNewDocument(() => {
      const w = window as unknown as Opened
      w.opened = []
      window.open = (...args) => {
        w.opened.push(['tab', ...args])
        return null
      }
    })
    await openCanvasPage(page, [canvasFrame({ id: 'f', name: 'Pricing', x: 0, y: 0, width: 400, height: 300 })])
    /* the palette runs its command a moment after it closes */
    const opened = async () => {
      await page.waitForFunction(() => (window as unknown as Opened).opened.length > 0)
      return page.evaluate(() => (window as unknown as Opened).opened.splice(0))
    }
    const fromMenu = async () => {
      await page.locator(MENU_BUTTON).click()
      await page.locator('[role="menuitem"] ::-p-text(Help)').click()
      await page.locator('[role="menuitem"] ::-p-text(Docs)').click()
      await page.waitForSelector('[role="menu"]', { hidden: true })
    }

    await fromMenu()
    expect(await opened()).toEqual([['tab', README, '_blank', 'noopener,noreferrer']])

    await page.locator(MENU_BUTTON).click()
    await page.locator('[role="menuitem"] ::-p-text(Actions…)').click()
    await page.waitForSelector('[cmdk-input]')
    await page.keyboard.type('Docs')
    await page.waitForSelector('[cmdk-item][data-selected="true"] ::-p-text(Docs)')
    await page.keyboard.press('Enter')
    expect(await opened()).toEqual([['tab', README, '_blank', 'noopener,noreferrer']])
    await page.waitForSelector('[cmdk-input]', { hidden: true })

    await page.evaluate(() => {
      const w = window as unknown as Opened
      const openUrl = async (url: string) => void w.opened.push(['system browser', url])
      w.__TAURI__ = { opener: { openUrl } }
    })
    await fromMenu()
    expect(await opened()).toEqual([['system browser', README]])
  })
})
