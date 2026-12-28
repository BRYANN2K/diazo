import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot.ts'
import { entered } from './browser.ts'
import { openSettings } from './doors.ts'
import { EditorRig, openAgent, type EditorPerson } from './editorRig.ts'
import { roundEnds } from './roundEnds.ts'
import { RunBoard } from './runRig.ts'

/* The new shapes on the real screens, over the real server: the heights of the
   editor and of a page, the one black button of a view, a refused value, and
   nothing with round ends. The pieces one by one are in shapesBrowser.test.ts. */

const WIDE = { width: 1440, height: 900 }
const PHONE = { width: 390, height: 844 }

describe.skipIf(!findBrowserPath())('the new shapes in the app', { timeout: 60_000 }, () => {
  let rig: EditorRig
  let person: EditorPerson
  let board: RunBoard
  let frameId: string

  beforeAll(async () => {
    rig = await EditorRig.start()
    person = await rig.signUp('mina@shapes.test', 'Mina Park')
    board = await RunBoard.open(person.client, 'Shapes')
    frameId = (await board.addFrame('Pricing')).id
  }, 120_000)
  afterEach(() => rig?.closePages())
  afterAll(() => rig?.stop())

  async function visit(path: string, viewport = WIDE): Promise<Page> {
    const page = await person.visit(path, viewport, 'en')
    page.setDefaultTimeout(15_000)
    return page
  }

  async function openEditor(viewport = WIDE): Promise<Page> {
    /* on a phone, what is picked opens its sheet over all the rest */
    const picked = viewport === WIDE
    const page = await visit(`/c/${board.canvasId}${picked ? `?frame=${frameId}` : ''}`, viewport)
    await page.waitForSelector('[data-editor-bar]')
    /* a computer opens on Agent, which has a screen of its own below */
    if (picked) await openSettings(page)
    await page.waitForSelector(picked ? '[data-frame-touched]' : '[data-frame-surface]')
    await still(page)
    return page
  }

  const still = (page: Page) =>
    page.evaluate(async () => {
      await document.fonts.ready
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      const ending = document
        .getAnimations()
        .filter((one) => Number.isFinite(one.effect?.getComputedTiming().endTime ?? Infinity))
      await Promise.allSettled(ending.map((one) => one.finished))
    })

  /** height and corners, "36/8", of everything `selector` finds that one can see */
  const shapes = (page: Page, selector: string) =>
    page.$$eval(selector, (els) =>
      els
        .filter((el) => el.checkVisibility())
        .map((el) => `${el.getBoundingClientRect().height}/${parseFloat(getComputedStyle(el).borderTopLeftRadius)}`),
    )

  /** the words of the buttons filled with ink, inside `within` */
  const blackButtons = (page: Page, within = 'body') =>
    page.$$eval(`${within} :is(button, a)`, (els) => {
      const probe = document.body.appendChild(document.createElement('i'))
      probe.style.color = 'var(--ink)'
      const ink = getComputedStyle(probe).color
      probe.remove()
      return els
        .filter((el) => el.checkVisibility() && getComputedStyle(el).backgroundColor === ink)
        .map((el) => el.getAttribute('aria-label') ?? (el as HTMLElement).innerText.trim().split('\n')[0]!)
    })

  it('keeps the bottom bar at 44px and gives what it holds 36px', async () => {
    const page = await openEditor()
    expect(await shapes(page, '[data-editor-bar]')).toEqual(['44/12'])
    const held = await shapes(page, '[data-editor-bar] button')
    expect(held.length).toBeGreaterThan(5)
    expect([...new Set(held)]).toEqual(['36/8'])
    /* and the same for the bar of a review */
    await page.keyboard.press('m')
    await page.waitForSelector('[data-send-review]')
    await still(page)
    expect(await shapes(page, '[data-review-panel] [role="toolbar"]')).toEqual(['44/12'])
    expect(await shapes(page, '[data-send-review]')).toEqual(['36/8'])
  })

  it('draws the focus line of every tool of the bar whole', async () => {
    const page = await openEditor()
    await page.focus('[data-tool="hand"]')
    await page.keyboard.down('Shift')
    await page.keyboard.press('Tab')
    await page.keyboard.up('Shift')
    const held = await page.$$eval('[data-editor-bar] button', (els) => els.length)
    const seen = new Set<string>()
    for (let i = 0; i < held + 2; i++) {
      await still(page)
      const line = await page.evaluate(() => {
        const el = document.activeElement!
        const bar = el.closest('[data-editor-bar]')
        if (!bar) return null
        const css = getComputedStyle(el)
        const reach = parseFloat(css.outlineWidth) + parseFloat(css.outlineOffset)
        const [a, b] = [el.getBoundingClientRect(), bar.getBoundingClientRect()]
        /* what is left between the line and where the bar cuts what it holds */
        const room = Math.min(a.top - b.top, a.left - b.left, b.right - a.right, b.bottom - a.bottom) - reach
        return {
          name: el.getAttribute('aria-label') ?? el.textContent ?? '',
          line: `${css.outlineStyle} ${css.outlineWidth} ${css.outlineColor}`,
          whole: room >= 0,
        }
      })
      if (line) {
        expect(line, line.name).toMatchObject({ line: 'solid 2px rgb(11, 11, 12)', whole: true })
        seen.add(line.name)
      }
      await page.keyboard.press('Tab')
    }
    expect(seen.size).toBe(held)
  })

  it('keeps the face of the rail round, with its menu open too', async () => {
    const page = await visit('/')
    await page.locator('[aria-label="Account"]').click()
    await page.waitForSelector('[role="menu"]')
    await still(page)
    expect(await shapes(page, '[aria-label="Account"][data-state="open"]')).toEqual([
      expect.stringMatching(/^30\/(?!\d$)/),
    ])
  })

  it('gives the editor 28px, and a dialog opened over it 36px', async () => {
    const page = await openEditor()
    expect(await shapes(page, '[data-share]')).toEqual(['28/6'])
    expect(await page.$eval('[data-share]', (el) => getComputedStyle(el).backgroundColor)).toBe('rgb(255, 255, 255)')
    expect(await blackButtons(page)).toEqual(['Ask'])
    await page.click('[data-share]')
    await entered(page, '[data-slot="modal"]')
    await still(page)
    const dialog = '[data-slot="modal"]'
    expect(await page.$eval(dialog, (el) => el.getBoundingClientRect().width)).toBe(520)
    expect(await shapes(page, `${dialog} input:not([type=checkbox])`)).toEqual(['36/8'])
    expect(await blackButtons(page, dialog)).toEqual(['Invite'])
  })

  it('leaves the corners of a frame square, picked or not', async () => {
    const page = await openEditor()
    const corners = () =>
      page.$$eval('[data-frame-surface]', (els) =>
        els.map((el) => {
          const parts = [el, ...el.querySelectorAll('*')].filter((one) => !(one instanceof SVGElement))
          return parts.map((one) => getComputedStyle(one).borderTopLeftRadius).filter((one) => one !== '0px')
        }),
      )
    expect(await corners()).toEqual([[]])
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => !document.querySelector('[data-frame-touched]'))
    expect(await corners()).toEqual([[]])
  })

  it('says under the field why a key is refused', async () => {
    const page = await visit('/settings?pane=agent')
    /* the Connect of the row of Claude: the last one before the name of the next row */
    await page.waitForSelector('::-p-text(Claude API key)')
    await page.evaluate(() => {
      const name = [...document.querySelectorAll('*')].filter((el) => el.textContent === 'Claude API key').at(-1)!
      const button = (el: Element): Element => el.querySelector('button') ?? button(el.parentElement!)
      ;(button(name) as HTMLElement).click()
    })
    const field = await page.waitForSelector('input[type="password"]')
    await field!.type('nope')
    await page.locator('::-p-text(Save key)').click()
    await page.waitForSelector('input[aria-invalid="true"]')
    await still(page)
    const wrong = await page.$eval('input[type="password"]', (el) => {
      const reason = document.getElementById(el.getAttribute('aria-describedby')!)!
      const words = reason.firstElementChild!
      return {
        line: getComputedStyle(el).boxShadow,
        says: words.textContent,
        words: getComputedStyle(words).color,
        under: words.getBoundingClientRect().top - el.getBoundingClientRect().bottom,
      }
    })
    expect(wrong.line).toMatch(/rgb\(180, 35, 44\) 0px 0px 0px 2px/)
    expect(wrong).toMatchObject({ words: 'rgb(180, 35, 44)', under: 6 })
    expect(wrong.says).toContain('sk-ant-')
  })

  const SCREENS: Record<string, { open: (viewport: typeof WIDE) => Promise<Page>; black: string[] }> = {
    Home: {
      async open(viewport) {
        const page = await visit('/', viewport)
        await page.waitForSelector('::-p-text(Shapes)')
        return page
      },
      black: ['New canvas'],
    },
    'the editor with its main menu open': {
      async open(viewport) {
        const page = await openEditor(viewport)
        await page.locator('[data-canvas-title] [aria-haspopup="menu"]').click()
        await page.waitForSelector('[role="menu"]')
        return page
      },
      black: ['Ask'],
    },
    'the line beside what is picked': {
      async open(viewport) {
        const page = await openEditor(viewport)
        await page.locator('[data-ask]').click()
        /* a phone has the sheet of Ask in its place */
        if (viewport !== WIDE) await page.waitForSelector('[data-ask-field]')
        else {
          await page.waitForFunction(() => document.activeElement?.closest('[data-ask-beside]'))
          /* its button is grey while there is nothing to send */
          await page.keyboard.type('bigger')
        }
        return page
      },
      /* a line of its own over the canvas, and its Send */
      black: ['Send', 'Ask'],
    },
    'Agent beside the canvas': {
      async open(viewport) {
        const page = await openEditor(viewport)
        if (viewport === WIDE) await openAgent(page)
        else await page.locator('[data-ask]').click()
        await page.waitForSelector('[data-ask-field]')
        return page
      },
      /* one black button per view, plus the one that sends the field beside it
         (docs/design/interface.md, Shape, space and depth) */
      black: ['Send', 'Ask'],
    },
    'Settings on Appearance': {
      async open(viewport) {
        const page = await visit('/settings?pane=appearance', viewport)
        await page.waitForSelector('[data-slot="settings-card"]')
        return page
      },
      black: [],
    },
    'Settings on Agent keys': {
      async open(viewport) {
        const page = await visit('/settings?pane=keys', viewport)
        /* off until the keys are read */
        await page.waitForSelector('button:not(:disabled)::-p-text(Create key)')
        return page
      },
      black: ['Create key'],
    },
    Libraries: {
      async open(viewport) {
        const page = await visit('/libraries', viewport)
        await page.waitForSelector('::-p-text(New library)')
        return page
      },
      black: ['New library'],
    },
  }

  it.each(Object.keys(SCREENS))('has one black button at most and no round ends: %s', async (name) => {
    const { open, black } = SCREENS[name]!
    /* one after the other: a page that opens takes the focus, and a menu closes without it */
    for (const viewport of [WIDE, PHONE]) {
      const page = await open(viewport)
      /* what stands in for a list while it loads is not the screen */
      await page.waitForFunction(() => !document.querySelector('.animate-shimmer'))
      await still(page)
      const ends = await roundEnds(page)
      expect(ends, ends.join('\n')).toEqual([])
      if (viewport === WIDE) expect(await blackButtons(page)).toEqual(black)
    }
  })
})
