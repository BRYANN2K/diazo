import { beforeEach, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot'
import { nextFrames, pagePerTest } from './browser'
import { canvasFrame, prepareCanvasPage, showCanvasPage } from './canvasPageFixture'

/* The commands that a role or a window does not have (docs/DESIGN.md, "The shell of the
   editor"), in the main menu and in the palette, and what a menu does with the keys of
   the canvas. The "…" of the left column: tests/leftColumnBrowser.test.ts. */

const FRAMES = ['one', 'two', 'three'].map((id, i) =>
  canvasFrame({ id, name: id, x: i * 500, y: 0, width: 400, height: 300 }),
)
const MENU = '[role="menu"]'
const MAIN = '[data-canvas-title] [aria-haspopup="menu"]'
const row = (words: string) =>
  `::-p-xpath(//*[starts-with(@role,"menuitem")][starts-with(normalize-space(.),"${words}")])`

describe.skipIf(!findBrowserPath())('the rows of the menus', { timeout: 40_000 }, () => {
  const pages = pagePerTest()
  let page: Page

  beforeEach(async () => {
    page = await pages.open()
    page.setDefaultTimeout(10_000)
    await page.setViewport({ width: 1440, height: 900 })
    await prepareCanvasPage(page)
    await showCanvasPage(page, FRAMES)
  })

  const press = async (...keys: Parameters<Page['keyboard']['press']>[0][]) => {
    for (const key of keys) await page.keyboard.press(key)
    await nextFrames(page)
  }
  const closeMenus = async () => {
    for (let left = 3; left && (await page.$(MENU)); left--) await press('Escape')
    await page.waitForSelector(MENU, { hidden: true })
  }
  /** One submenu of the main menu, opened with the keys. */
  async function openMain(menu: string) {
    await page.locator(MAIN).click()
    await page.waitForSelector(row(menu))
    await page.focus(row(menu))
    await press('ArrowRight')
    await page.waitForFunction((menu) => document.querySelectorAll(menu).length === 2, {}, MENU)
  }
  /** The tick of a row in the View menu, or nothing where it is not there. */
  async function ticks(...names: string[]) {
    await openMain('View')
    const read = await Promise.all(
      names.map(async (name) => {
        const found = await page.$(row(name))
        return found && found.evaluate((el) => el.getAttribute('aria-checked') === 'true' && !el.ariaDisabled)
      }),
    )
    await closeMenus()
    return read
  }
  async function palette(words: string) {
    await page.keyboard.down('Meta')
    await page.keyboard.press('k')
    await page.keyboard.up('Meta')
    await page.waitForSelector('[cmdk-input]')
    await page.keyboard.type(words)
    await nextFrames(page)
    /* one row offers the words themselves to the agent */
    const found = await page.$$eval('[cmdk-item]:not([data-value^="ask "])', (all) => all.map((el) => el.textContent))
    await press('Escape')
    await page.waitForSelector('[cmdk-input]', { hidden: true })
    return found.some((text) => text.includes(words))
  }
  const becomes = async (role: 'edit' | 'comment' | 'view') => {
    await page.evaluate((role) => window.canvasPageHarness.get().setRole(role), role)
    await nextFrames(page)
  }

  it('turn Prototype mode and Motion on from View, ticked while they are, where one may', async () => {
    expect(await ticks('Prototype mode', 'Motion')).toEqual([false, false])
    for (const name of ['Prototype mode', 'Motion']) {
      await openMain('View')
      await page.locator(row(name)).click()
      await page.waitForSelector(MENU, { hidden: true })
    }
    await page.waitForSelector('[data-slot="motion-timeline"]')
    expect(await page.evaluate(() => window.canvasPageHarness.get().prototypeMode)).toBe(true)
    expect(await ticks('Prototype mode', 'Motion')).toEqual([true, true])
    expect([await palette('Prototype mode'), await palette('Motion')]).toEqual([true, true])

    await becomes('comment')
    expect(await ticks('Prototype mode', 'Motion')).toEqual([true, null])
    expect(await palette('Motion')).toBe(false)
    await becomes('edit')

    await page.setViewport({ width: 900, height: 900 })
    await page.waitForSelector('[data-top-island="left"]')
    expect(await ticks('Prototype mode', 'Motion')).toEqual([null, null])
    expect([await palette('Prototype mode'), await palette('Motion')]).toEqual([false, false])

    await page.setViewport({ width: 1440, height: 900 })
    await showCanvasPage(page, FRAMES, '?guest')
    expect(await ticks('Prototype mode', 'Motion')).toEqual([false, null])
  })

  it('say why Version history is off, to the pointer and to the keys, in the two menus that have it', async () => {
    const WHY = 'Select one frame to see its versions'
    const HISTORY = row('Show version history')
    const tip = () => page.waitForSelector(`::-p-xpath(//*[@role="tooltip"][contains(.,"${WHY}")])`)
    await openMain('File')
    await page.hover(HISTORY)
    await tip()
    await closeMenus()

    await openMain('File')
    /* the arrows go through it */
    await press('End')
    for (let left = 20; left; left--) {
      if (await page.$eval(HISTORY, (el) => el === document.activeElement)) break
      await press('ArrowUp')
    }
    await tip()
    expect(await page.$eval(HISTORY, (el) => [el.ariaDisabled, !!el.getAttribute('aria-describedby')])).toEqual([
      'true',
      true,
    ])
    /* it does nothing, and the menu stays */
    await press('Enter')
    expect(await page.$$(MENU)).toHaveLength(2)
    expect(await page.$('[role="dialog"]')).toBeNull()
    await closeMenus()

    /* and in the "…" of a phone */
    await page.setViewport({ width: 900, height: 900 })
    await page.locator('[data-editor-more]').click()
    await page.waitForSelector(HISTORY)
    await page.hover(HISTORY)
    await tip()
    await closeMenus()
    await page.setViewport({ width: 1440, height: 900 })

    await page.evaluate(() => window.canvasPageHarness.set({ selectedId: 'one', selectedIds: ['one'] }))
    await openMain('File')
    expect(await page.$eval(HISTORY, (el) => el.ariaDisabled)).toBeNull()
  })

  it('close with one Esc, and what is picked stays picked until the next', async () => {
    const pick = (...ids: string[]) =>
      page.evaluate((ids) => window.canvasPageHarness.set({ selectedId: ids.at(-1), selectedIds: ids }), ids)
    const picked = () => page.evaluate(() => window.canvasPageHarness.get().selectedIds)
    const open = (trigger: string) => async () => {
      await page.locator(trigger).click()
      await page.waitForSelector(MENU)
    }
    const menus = {
      'the main menu': open(MAIN),
      'one of its submenus': () => openMain('File'),
      'the menu of the pages': open('[data-page-picker]'),
    }
    /* with less motion a menu is gone at the press, and the key goes on to the window */
    for (const value of ['no-preference', 'reduce']) {
      await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value }])
      for (const [name, show] of Object.entries(menus)) {
        await pick('one')
        await show()
        await press('Escape')
        await page.waitForSelector(MENU, { hidden: true })
        expect(await picked(), `${name}, ${value}`).toEqual(['one'])
        await press('Escape')
        expect(await picked(), `${name}, ${value}, the next Esc`).toEqual([])
      }
      /* the tip of a row that is off closes first, and lets go of nothing either */
      await pick('one', 'two')
      await openMain('File')
      await page.focus(row('Show version history'))
      await page.waitForSelector('[role="tooltip"]')
      await press('Escape')
      expect(await picked(), `the tip, ${value}`).toEqual(['one', 'two'])
      await closeMenus()
      expect(await picked(), `after the tip, ${value}`).toEqual(['one', 'two'])
    }
  })

  it('keep Home, End and the letters of the tools from the canvas', async () => {
    await page.evaluate(() =>
      window.canvasPageHarness.set({ selectedId: 'two', selectedIds: ['two'], columnOpen: true }),
    )
    const canvas = () =>
      page.evaluate(() => {
        const { selectedIds, tool } = window.canvasPageHarness.get()
        return [...selectedIds, tool]
      })
    for (const menu of [MAIN, '[data-column-menu]', '[data-zoom-controls] [aria-haspopup="menu"]']) {
      await page.locator(menu).click()
      await page.waitForSelector(MENU)
      if (menu.includes('zoom')) await press('ArrowDown')
      await press('End', 'Home', 'h', 't')
      expect(await canvas(), menu).toEqual(['two', 'select'])
      await page.locator(menu).click()
      await page.waitForSelector(MENU, { hidden: true })
    }
    /* and the keys are the canvas's again */
    await page.evaluate(() => (document.activeElement as HTMLElement).blur())
    await press('End')
    expect(await canvas()).toEqual(['three', 'select'])
  })
})
