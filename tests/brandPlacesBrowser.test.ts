import type { Page } from 'puppeteer-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { findBrowserPath } from '../server/screenshot.ts'
import { MARK_ELLIPSES } from '../src/lib/diazoMark.ts'
import { pagePerTest } from './browser.ts'
import { canvasFrame, prepareCanvasPage, showCanvasPage } from './canvasPageFixture.ts'
import { EditorRig, type EditorPerson } from './editorRig.ts'

/* Where Diazo's mark shows (docs/DESIGN.md, Marks): the ring in the colour of the text, at the size
   of its place, and one name for a screen reader. The red of the icons never comes in a page. */

const INK = { light: 'rgb(11, 11, 12)', dark: 'rgb(244, 244, 245)' } as const
const THEMES = ['light', 'dark'] as const
const WIDE = { width: 1440, height: 900 }
const PHONE = { width: 390, height: 844 }

/** Every mark one can see: its size, its colour, and what a screen reader says there. */
async function marks(page: Page) {
  /* the first one may be in the rail, which a phone does not show */
  await page.waitForFunction(
    () => [...document.querySelectorAll('svg[data-mark]')].some((svg) => svg.checkVisibility()),
    {
      timeout: 30_000,
    },
  )
  return page.$$eval(
    'svg[data-mark]',
    (all, ellipses) =>
      all
        .filter((svg) => svg.checkVisibility())
        .map((svg) => {
          const { width, height } = svg.getBoundingClientRect()
          const around = svg.closest('button, a')
          const own = svg.getAttribute('aria-hidden') === 'true' ? null : svg.getAttribute('aria-label')
          const colours = new Set([...svg.children].map((one) => getComputedStyle(one).fill))
          return {
            size: `${Math.round(width * 10) / 10} x ${Math.round(height * 10) / 10}`,
            colour: [...colours].join(),
            whole: svg.querySelectorAll('ellipse').length === ellipses,
            says: around
              ? around.getAttribute('aria-label') || around.textContent!.trim() || around.getAttribute('title')
              : own,
          }
        }),
    MARK_ELLIPSES.length,
  )
}
/** Until the session is read, an empty sign-in screen with the word stands where the page will be. */
const isIn = (page: Page) =>
  page.waitForFunction(
    () => document.querySelector('svg[data-mark]') && !document.querySelector('[data-slot="auth-screen"]'),
    { timeout: 30_000 },
  )
const reds = (page: Page) =>
  page.evaluate(
    () =>
      [...document.querySelectorAll('*')].filter((el) => {
        const { color, fill, backgroundColor, backgroundImage } = getComputedStyle(el)
        return /rgb\((241, 9, 83|254, 92, 142)\)/.test([color, fill, backgroundColor, backgroundImage].join())
      }).length,
  )
const mark = (size: string, theme: keyof typeof INK, says: string) => ({ size, colour: INK[theme], whole: true, says })

describe.skipIf(!findBrowserPath())('the places of the mark', { timeout: 60_000 }, () => {
  const pages = pagePerTest()
  let rig: EditorRig
  let maya: EditorPerson
  let visitor: EditorPerson
  let canvas: string
  let automation: string

  beforeAll(async () => {
    rig = await EditorRig.start()
    maya = await rig.signUp('maya@example.com', 'Maya')
    visitor = await rig.guest()
    const made = async (path: string, body: object) =>
      ((await (await maya.client.post(path, body)).json()) as { id: string }).id
    canvas = await made('/api/canvases', { name: 'Spring' })
    const schedule = { kind: 'weekly', weekday: 5, hour: 16, minute: 0, tz: 'Europe/Berlin' }
    automation = await made('/api/automations', { name: 'Friday review', schedule, steps: [] })
  }, 90_000)
  afterAll(() => rig?.stop())

  it.each(THEMES)('are in ink, at their size, with one name, in %s', async (theme) => {
    const kept = { 'doop-theme': theme }
    const open = (who: EditorPerson, path: string, view = WIDE) => who.visit(path, view, 'en', kept)
    const [home, editor, gone, robot, signIn, phone, phoneAutomations] = await Promise.all([
      open(maya, '/'),
      open(maya, `/c/${canvas}`),
      open(maya, '/c/nothing-here'),
      open(maya, `/automations/${automation}`),
      open(visitor, '/'),
      open(maya, '/', PHONE),
      open(maya, '/automations', PHONE),
    ])
    await Promise.all([home, robot, phone, phoneAutomations].map(isIn))
    await signIn.waitForSelector('[data-slot="auth-card"]', { timeout: 30_000 })
    expect(await marks(home)).toEqual([mark('24 x 24', theme, 'Diazo home')])
    await editor.waitForSelector('[data-canvas-head] svg[data-mark]', { timeout: 30_000 })
    expect(await marks(editor)).toEqual([mark('18 x 18', theme, 'Main menu')])
    await gone.waitForSelector('[data-slot="page-state-screen"]', { timeout: 30_000 })
    expect(await marks(gone)).toEqual([mark('74.3 x 22', theme, 'Diazo')])
    expect(await marks(robot)).toEqual([mark('24 x 24', theme, 'Automations')])
    expect(await marks(signIn)).toEqual([mark('74.3 x 22', theme, 'Diazo')])
    expect(await marks(phone)).toEqual([mark('22 x 22', theme, 'Diazo home')])
    expect(await marks(phoneAutomations)).toEqual([mark('74.3 x 22', theme, 'Diazo home')])
    for (const page of [home, editor, gone, robot, signIn]) expect(await reds(page)).toBe(0)

    /* the same page in the desktop app, whose strip of tabs has the mark too */
    await editor.evaluateOnNewDocument(() => Object.assign(globalThis, { __DOOP_DESKTOP__: '0.16.0' }))
    await editor.reload()
    await editor.waitForSelector('[data-canvas-head] svg[data-mark]', { timeout: 30_000 })
    expect(await marks(editor)).toEqual([mark('18 x 18', theme, 'All canvases'), mark('18 x 18', theme, 'Main menu')])
    await rig.closePages()
  })

  it.each(THEMES)(
    'are 16px in the button of a memory suggestion, and stay when the column folds, in %s',
    async (theme) => {
      const page = await pages.open()
      await page.setViewport(WIDE)
      await prepareCanvasPage(page)
      await showCanvasPage(
        page,
        [canvasFrame({ id: 'one', name: 'One', x: 0, y: 0, width: 400, height: 300 })],
        '',
        'stored',
      )
      await page.evaluate((dark) => {
        document.documentElement.classList.toggle('dark', dark)
        window.canvasPageHarness.set({
          columnOpen: true,
          proposals: [{ id: 'm', canvasId: 'c', status: 'pending', text: 'Use green', at: 1 }] as never,
        })
      }, theme === 'dark')
      const button = await page.waitForSelector('button:has(> svg[data-mark]):not([aria-haspopup])', {
        timeout: 30_000,
      })
      const says = (await button!.evaluate((el) => el.textContent))!.trim()
      const both = [mark('18 x 18', theme, 'Main menu'), mark('16 x 16', theme, says)]
      const bySize = async () => (await marks(page)).sort((a, b) => b.size.localeCompare(a.size))
      /* the words of a button change colour in a moment */
      await expect.poll(bySize, { timeout: 8_000 }).toEqual(both)
      const toggle = (open: boolean) => `[data-canvas-head] [data-column-toggle][aria-expanded="${open}"]`
      await page.click(toggle(true))
      await page.waitForSelector(toggle(false))
      await expect.poll(bySize, { timeout: 8_000 }).toEqual(both)
    },
  )
})
