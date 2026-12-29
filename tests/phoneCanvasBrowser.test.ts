import { beforeEach, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import type { MemoryProposal } from '../shared/types'
import type { Run } from '../shared/runs'
import { findBrowserPath } from '../server/screenshot'
import { en } from '../src/lib/i18n/en'
import { ptBR } from '../src/lib/i18n/pt-BR'
import { LOCALE_STORAGE_KEY } from '../src/lib/i18n/locale'
import { entered, nextFrames, pagePerTest } from './browser'
import { canvasFrame, openCanvasPage } from './canvasPageFixture'

/* The canvas page under a finger, at the two narrowest phones: what floats over
   the canvas can be pressed, and a menu says in its rows what a tooltip says to
   a mouse. */

const FRAME = { ...canvasFrame({ id: 'f', name: 'Card', x: 40, y: 200, width: 300, height: 200 }), locked: true }
const PROPOSAL: MemoryProposal = {
  id: 'p',
  guideName: 'buttons',
  rule: '- One black button per view.',
  rationale: 'You picked it twice.',
  basedOn: [],
  at: 1,
  status: 'pending',
}
const RUN: Run = {
  id: 'r',
  canvasId: 'c',
  kind: 'chat',
  agent: 'Diazo',
  owner: { name: 'Tester' },
  state: 'running',
  title: 'A warmer card',
  frameIds: [],
  attempt: 1,
  tokensIn: 0,
  tokensOut: 0,
  createdAt: 1,
}

const START = '[data-getting-started]'
const MENU = '[role="menu"]'

describe.skipIf(!findBrowserPath())('the canvas on a phone', { timeout: 30_000 }, () => {
  const pages = pagePerTest()
  let page: Page

  beforeEach(async () => {
    page = await pages.open()
  })

  async function open(locale: string, height = 700) {
    await page.setViewport({ width: 390, height, hasTouch: true })
    await page.evaluateOnNewDocument((key, picked) => localStorage.setItem(key, picked), LOCALE_STORAGE_KEY, locale)
    await openCanvasPage(page, [FRAME])
  }

  /** What a finger meets on the button, corners and middle, and what lies on any of it. */
  const start = () =>
    page.evaluate((selector) => {
      const button = document.querySelector(selector)!
      const box = button.getBoundingClientRect()
      const at = [
        [box.left + 6, box.top + 6],
        [box.right - 6, box.top + 6],
        [box.left + 6, box.bottom - 6],
        [box.right - 6, box.bottom - 6],
        [(box.left + box.right) / 2, (box.top + box.bottom) / 2],
      ] as const
      const others = {
        name: '[data-top-island="left"]',
        share: '[data-top-island="right"]',
        notice: '[data-chrome-layer] > div > .glass',
        run: '[data-run-card]',
        bar: '[data-editor-bar]',
        zoom: '[data-zoom-controls]',
      }
      return {
        words: button.textContent?.trim(),
        pressed: at.every(([x, y]) => button.contains(document.elementFromPoint(x, y))),
        inside: box.left >= 0 && box.right <= innerWidth,
        under: Object.entries(others).flatMap(([name, other]) => {
          const it = document.querySelector(other)?.getBoundingClientRect()
          if (!it?.width) return [`no ${name}`]
          const apart = it.right <= box.left || it.left >= box.right || it.bottom <= box.top || it.top >= box.bottom
          return apart ? [] : [name]
        }),
      }
    }, START)

  it.each([
    ['en', en.canvas],
    ['pt-BR', ptBR.canvas],
  ])('opens Getting started, clear of everything around it, in %s', async (locale, words) => {
    await open(locale)
    await page.evaluate((proposals, runs) => window.canvasPageHarness.set({ proposals, runs }), [PROPOSAL], [RUN])
    await entered(page, '[data-run-card]')
    for (const width of [390, 360]) {
      await page.setViewport({ width, height: 700, hasTouch: true })
      await nextFrames(page)
      const clear = { words: `${words.gettingStarted}0/2`, pressed: true, inside: true, under: [] }
      expect(await start(), `at ${width}px`).toEqual(clear)
    }

    /* a drawing tool says how to draw in this place, and gives it back */
    await page.evaluate(() => window.canvasPageHarness.set({ tool: 'rectangle' }))
    await page.waitForSelector('[data-drawing-hint]')
    expect(await page.$(START)).toBeNull()
    await page.evaluate(() => window.canvasPageHarness.set({ tool: 'select' }))

    await page.waitForSelector(START)
    await page.tap(START)
    await page.waitForSelector('[data-slot="sheet-content"]')
    const sheet = await page.$eval('[data-slot="sheet-content"]', (el) => el.textContent)
    expect(sheet).toContain(words.gettingStartedDescription)
    expect(sheet).toContain(words.stepConnect)
  })

  /** The rows that are off, each with its words, and those whose words do not all show. */
  const off = () =>
    page.$$eval(`${MENU} [role^="menuitem"][aria-disabled="true"]`, (rows) =>
      rows.map((row) => (row as HTMLElement).innerText.replace(/\n+/g, ' | ')),
    )
  /** The menu against the window, and whether a finger can bring its last row in. */
  const fit = () =>
    page.$eval(MENU, (menu) => {
      const box = menu.getBoundingClientRect()
      const long = menu.scrollHeight > menu.clientHeight + 1
      menu.scrollTop = menu.scrollHeight
      const last = [...menu.querySelectorAll('[role^="menuitem"]')].at(-1)!.getBoundingClientRect()
      const cut = [...menu.querySelectorAll('[role^="menuitem"] > span')].filter(
        (el) => el.scrollWidth > el.clientWidth,
      )
      const inside = box.top >= 0 && box.bottom <= innerHeight && box.left >= 0 && box.right <= innerWidth
      return { inside, long, lastSeen: last.top >= box.top && last.bottom <= box.bottom, cut: cut.length }
    })

  it.each([
    ['en', 390, 700, en, false],
    ['pt-BR', 360, 500, ptBR, true],
  ] as const)('writes in the row why it is off, in %s at %ipx by %i', async (locale, width, height, words, long) => {
    await open(locale, height)
    await page.setViewport({ width, height, hasTouch: true })
    await nextFrames(page)
    const { stage, common, actions, editor } = words

    /* the event that a finger held on the name of a locked frame sends */
    const title = (await (await page.$('[data-frame-title]'))!.boundingBox())!
    await page.mouse.click(title.x + 12, title.y + title.height / 2, { button: 'right' })
    await entered(page, MENU)
    const locked = stage.menuFrameLocked
    const rows = (await off()).map((row) => row.split(' | ').slice(0, 2))
    expect(rows).toEqual([
      [common.cut, locked],
      [stage.paste, stage.menuNoFrameToPaste],
      [stage.deleteFrame, locked],
    ])
    expect(await fit()).toEqual({ inside: true, long, lastSeen: true, cut: 0 })
    await page.keyboard.press('Escape')
    await page.waitForSelector(MENU, { hidden: true })

    /* "…", with nothing picked */
    await page.evaluate(() => window.canvasPageHarness.set({ selectedId: null, selectedIds: [] }))
    await page.tap('[data-editor-more]')
    await entered(page, MENU)
    expect(await off()).toContain(`${actions.versionHistory} | ${editor.versionHistoryReason}`)
    expect(await fit()).toMatchObject({ inside: true, lastSeen: true, cut: 0 })
  })

  it.each([
    ['en', 390, en],
    ['pt-BR', 320, ptBR],
  ] as const)('opens a submenu that one reads whole, in %s at %ipx', async (locale, width, words) => {
    await open(locale)
    await page.setViewport({ width, height: 700, hasTouch: true })
    await page.evaluate(() => window.canvasPageHarness.set({ selectedId: null, selectedIds: [] }))
    await nextFrames(page)
    await page.tap(`[aria-label="${words.actions.mainMenu}"]`)
    await entered(page, MENU)
    await page.locator(`::-p-xpath(//*[@role="menuitem"][normalize-space()="${words.actions.menuFile}"])`).click()
    const SUBMENU = '[data-slot="dropdown-menu-sub-content"]'
    await entered(page, SUBMENU)
    const seen = await page.$eval(SUBMENU, (menu) => {
      const box = menu.getBoundingClientRect()
      const reason = menu.querySelector('[aria-disabled="true"] > span > span')!
      const text = reason.getBoundingClientRect()
      return {
        inside: box.left >= 0 && box.right <= innerWidth,
        reason: reason.textContent,
        read: text.left >= box.left && text.right <= box.right && reason.scrollWidth <= reason.clientWidth,
      }
    })
    expect(seen).toEqual({ inside: true, reason: words.editor.versionHistoryReason, read: true })
  })

  /** A finger that goes down, moves if told to, stays a second and goes up. */
  async function hold(x: number, y: number, moved = 0) {
    const finger = await page.touchscreen.touchStart(x, y)
    if (moved) await finger.move(x, y + moved)
    await new Promise((done) => setTimeout(done, 1000))
    await finger.end()
    await nextFrames(page)
  }
  /** The first words of every menu that is open. */
  const menus = () =>
    page.$$eval(MENU, (all) => all.map((menu) => menu.querySelector('[role^="menuitem"]')!.textContent))

  it('opens one menu under a held finger, its reasons in reach, and none on the canvas for a reader', async () => {
    await open('en')
    const title = (await (await page.$('[data-frame-title]'))!.boundingBox())!
    const at = [title.x + 12, title.y + title.height / 2] as const

    await hold(...at)
    expect(await menus(), 'on a frame').toEqual([expect.stringContaining(en.common.copy)])
    await entered(page, MENU)
    const reasons = await page.$$eval(`${MENU} [aria-disabled="true"]`, (rows) =>
      rows.map((row) => {
        const reason = row.querySelector(':scope > span > span')
        const box = reason?.getBoundingClientRect()
        const met = box && document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
        return [reason?.textContent, met === reason]
      }),
    )
    const { menuFrameLocked, menuNoFrameToPaste } = en.stage
    expect(reasons).toEqual([
      [menuFrameLocked, true],
      [menuNoFrameToPaste, true],
      [menuFrameLocked, true],
    ])
    await page.keyboard.press('Escape')
    await page.waitForSelector(MENU, { hidden: true })

    await hold(330, 140)
    expect(await menus(), 'on the empty canvas').toEqual([expect.stringContaining(en.stage.paste)])
    await page.keyboard.press('Escape')
    await page.waitForSelector(MENU, { hidden: true })

    await hold(330, 140, 60)
    expect(await menus(), 'after a finger that moves').toEqual([])

    /* who can only look or comment has nothing in the menu of the canvas; the one of a frame stays */
    for (const role of ['view', 'comment'] as const) {
      await page.evaluate((role) => {
        const frames = window.canvasPageHarness.frames()
        const canvas = { id: 'c', name: 'Canvas', frames, role, createdAt: 0, updatedAt: 0 }
        window.canvasPageHarness.set({ canvas })
      }, role)
      await hold(330, 140)
      expect(await menus(), `on the empty canvas, to ${role}`).toEqual([])
    }
    await page.mouse.click(330, 140, { button: 'right' })
    await nextFrames(page)
    expect(await menus(), 'after a right click, to comment').toEqual([])
    /* that finger moved the canvas, and the frame with it */
    await hold(at[0], at[1] + 60)
    expect(await menus(), 'on a frame, to comment').toEqual([expect.stringContaining(en.common.copy)])
  })
})
