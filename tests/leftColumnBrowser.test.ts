import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import type { Frame } from '../shared/types'
import { findBrowserPath } from '../server/screenshot'
import { entered, fixtureUrl, nextFrames, pagePerTest } from './browser'
import { canvasFrame, prepareCanvasPage, showCanvasPage } from './canvasPageFixture'
import { EditorRig, type EditorPerson } from './editorRig'
import { RunBoard } from './runRig'

/* The one column at the left of the editor (docs/design/interface.md, "The
   editor"): its place and its head, what is on the page that never moves when
   it opens or closes, and what aims at the middle of the room it leaves. */

const FRAMES = [
  canvasFrame({ id: 'one', name: 'One', x: 0, y: 0, width: 800, height: 500 }),
  canvasFrame({ id: 'two', name: 'Two', x: 900, y: 0, width: 400, height: 900 }),
]
const HEAD = '[data-canvas-head]'
const COLUMN = '[data-layers-panel]'
const TOGGLE = '[data-column-toggle]'
const BAR = '[data-editor-bar]'
const LONG_CANVAS = 'Quarterly marketing site for the northern region and everything around it'
const LONG_PAGE = 'Explorations of the second round with every variant'

type Storage = Record<string, string>
interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

const boxOf = (page: Page, selector: string): Promise<Box> =>
  page.$eval(selector, (el) => {
    const { left, top, right, bottom } = el.getBoundingClientRect()
    return { left, top, right, bottom }
  })
const middle = ({ left, right }: Pick<Box, 'left' | 'right'>) => (left + right) / 2
const isOpen = async (page: Page) => !!(await page.$(COLUMN))

async function chord(page: Page, held: 'Meta' | 'Shift', key: Parameters<Page['keyboard']['press']>[0]) {
  await page.keyboard.down(held)
  await page.keyboard.press(key)
  await page.keyboard.up(held)
}

/** Where the first frame is drawn at every frame of half a second round `move`. */
async function placesDuring(page: Page, move: () => Promise<unknown>): Promise<string[]> {
  await page.evaluate(() => {
    const seen = new Set<string>()
    const until = performance.now() + 500
    const read = () => {
      const { left, top, width } = document.querySelector('[data-frame-surface]')!.getBoundingClientRect()
      seen.add([left, top, width].map((n) => n.toFixed(2)).join(' '))
      if (performance.now() < until) requestAnimationFrame(read)
      else Object.assign(window, { places: [...seen] })
    }
    Object.assign(window, { places: null })
    read()
  })
  await move()
  const places = await page.waitForFunction(() => (window as unknown as { places: string[] | null }).places)
  return (await places.jsonValue())!
}

describe.skipIf(!findBrowserPath())('the left column', { timeout: 30_000 }, () => {
  const pages = pagePerTest()
  let page: Page

  beforeEach(async () => {
    page = await pages.open()
    page.setDefaultTimeout(10_000)
  })

  async function open({
    width = 1440,
    height = 900,
    storage = {},
    frames = FRAMES,
    search = '',
  }: {
    width?: number
    height?: number
    storage?: Storage
    frames?: Frame[]
    search?: string
  } = {}) {
    await page.setViewport({ width, height })
    await prepareCanvasPage(page)
    await page.goto(fixtureUrl('canvasPage.html'))
    await page.evaluate((storage) => {
      localStorage.clear()
      for (const [key, value] of Object.entries(storage)) localStorage.setItem(key, value)
    }, storage)
    await show(frames, search)
  }
  /** The page again, on what this browser has saved. */
  async function show(frames: Frame[] = FRAMES, search = '') {
    await showCanvasPage(page, frames, search, 'stored')
    await set({ connected: true })
  }
  async function set(state: Parameters<Window['canvasPageHarness']['set']>[0]) {
    await page.evaluate((state) => window.canvasPageHarness.set(state), state)
    await nextFrames(page)
  }
  async function name(canvas: string, pageName: string, more: object = {}) {
    await page.evaluate(
      (name, pageName, more, frames) =>
        window.canvasPageHarness.set({
          canvas: {
            ...{ id: 'c', name, frames, role: 'edit', createdAt: 0, updatedAt: 0 },
            pages: [{ id: 'c:page1', name: pageName }],
            ...more,
          } as never,
        }),
      canvas,
      pageName,
      more,
      FRAMES,
    )
    await nextFrames(page)
  }
  const FLOATING = { 'doop:panel-layout': 'floating' }

  describe('its place', () => {
    it('is open the first time, docked, 292px on paper from the top to the bottom of the window', async () => {
      await open()
      expect(await boxOf(page, COLUMN)).toEqual({ left: 0, top: 0, right: 292, bottom: 900 })
      expect(await boxOf(page, HEAD)).toEqual({ left: 0, top: 0, right: 292, bottom: 48 })
      const look = await page.$eval(COLUMN, (el) => {
        const css = getComputedStyle(el)
        const probe = document.body.appendChild(document.createElement('div'))
        probe.className = 'bg-paper border-line'
        const { backgroundColor: paper, borderTopColor: line } = getComputedStyle(probe)
        probe.remove()
        return {
          paper: css.backgroundColor === paper,
          line: [css.borderRightWidth, css.borderRightColor === line],
          others: [css.borderLeftWidth, css.borderTopWidth, css.borderBottomWidth],
        }
      })
      expect(look).toEqual({ paper: true, line: ['1px', true], others: ['0px', '0px', '0px'] })
      expect(await page.$('[data-top-island="left"]')).toBeNull()
    })

    it('keeps Floating for a browser that chose it: 12px of air, corners of 12', async () => {
      await open({ storage: FLOATING })
      expect(await boxOf(page, COLUMN)).toEqual({ left: 12, top: 12, right: 304, bottom: 888 })
      expect(await page.$eval(COLUMN, (el) => getComputedStyle(el).borderRadius)).toBe('12px')
    })

    it.each([
      ['the old default', '{"layers":252,"agents":360}', 292],
      ['a width somebody chose', '{"layers":320,"agents":360}', 320],
      ['one under the new minimum', '{"layers":230,"agents":360}', 264],
    ])('opens on %s as it should', async (_, saved, width) => {
      /* what a browser of before holds, its closed Layers included */
      await open({ storage: { 'doop:canvas-panel-widths': saved, 'doop:layers-open': '0' } })
      expect((await boxOf(page, COLUMN)).right).toBe(width)
    })

    it('is dragged by its edge from 264 to 480px, and to 35% of a small window, and keeps it', async () => {
      await open()
      const drag = async (to: number) => {
        const { right } = await boxOf(page, COLUMN)
        await page.mouse.move(right - 3, 400)
        await page.mouse.down()
        await page.mouse.move(to, 400, { steps: 4 })
        await page.mouse.up()
        await nextFrames(page)
        return (await boxOf(page, COLUMN)).right
      }
      expect(await drag(100)).toBe(264)
      expect(await drag(900)).toBe(480)
      await show()
      expect((await boxOf(page, COLUMN)).right).toBe(480)
      await page.setViewport({ width: 1100, height: 900 })
      await nextFrames(page)
      expect((await boxOf(page, COLUMN)).right).toBe(385)
    })

    it('is found closed by the browser that closed it', async () => {
      await open()
      await page.keyboard.press('l')
      await nextFrames(page)
      expect(await isOpen(page)).toBe(false)
      await show()
      expect(await isOpen(page)).toBe(false)
      await page.click(TOGGLE)
      await show()
      expect(await isOpen(page)).toBe(true)
    })
  })

  describe('its head', () => {
    it('holds the mark, the canvas, the page and the button, the button at its right end', async () => {
      await open()
      await name('Website', 'Home')
      const parts = await page.$eval(HEAD, (head) => {
        const at = (selector: string) => {
          const { left, right, top, bottom } = head.querySelector(selector)!.getBoundingClientRect()
          return { left, right, inside: top >= 0 && bottom <= 48 }
        }
        return [at('[aria-haspopup="menu"]'), at('input'), at('[data-page-picker]'), at('[data-column-toggle]')]
      })
      expect(parts.every((part) => part.inside)).toBe(true)
      for (const [at, part] of parts.slice(1).entries()) expect(part.left).toBeGreaterThanOrEqual(parts[at]!.right - 4)
      expect(parts[3]!.right).toBe(280)

      await page.click(`${HEAD} [aria-haspopup="menu"]`)
      await page.waitForSelector('[role="menu"]')
      await page.keyboard.press('Escape')
      await page.waitForSelector('[role="menu"]', { hidden: true })
      await page.click(`${HEAD} input`)
      await page.keyboard.press('End')
      await page.keyboard.type(' 2')
      await page.keyboard.press('Enter')
      expect(await page.$eval(`${HEAD} input`, (el) => el.value)).toBe('Website 2')
    })

    it('has one state at a time, and Reconnecting takes the place of the others', async () => {
      await open()
      const states = () =>
        page.$eval(HEAD, (el) =>
          ['View only', 'Can comment', 'Reconnecting…'].filter((state) => el.textContent!.includes(state)),
        )
      expect(await states()).toEqual([])
      await name('Website', 'Home', { role: 'view' })
      expect(await states()).toEqual(['View only'])
      await name('Website', 'Home', { role: 'comment' })
      expect(await states()).toEqual(['Can comment'])
      await set({ connected: false })
      expect(await states()).toEqual(['Reconnecting…'])
    })

    it.each(['en', 'pt-BR'])(
      'at 264px cuts the page first, then the canvas, never the state, in %s',
      async (locale) => {
        await open({ storage: { 'doop-locale': locale, 'doop:canvas-panel-widths': '{"layers":264}' } })
        const read = () =>
          page.$eval(HEAD, (head) => {
            const right = (el: Element) => el.getBoundingClientRect().right
            const cut = (el: Element) => el.scrollWidth > el.clientWidth
            const pick = head.querySelector('[data-page-picker] span, [data-page-name]')!
            const state = head.querySelector('[role="status"], [data-slot="badge"]')
            const button = head.querySelector('[data-column-toggle]')!
            return {
              page: cut(pick),
              canvas: cut(head.querySelector('input') ?? head.querySelector('[title]')!),
              state: state && !cut(state) && right(state) <= button.getBoundingClientRect().left,
              button: right(button),
            }
          })
        await name('Site', LONG_PAGE)
        expect(await read()).toEqual({ page: true, canvas: false, state: null, button: 252 })
        await name(LONG_CANVAS, LONG_PAGE)
        expect(await read()).toEqual({ page: true, canvas: true, state: null, button: 252 })
        for (const connected of [true, false])
          for (const role of ['view', 'comment']) {
            await set({ connected })
            await name(LONG_CANVAS, LONG_PAGE, { role })
            expect(await read()).toMatchObject({ page: true, state: true, button: 252 })
          }
      },
    )

    it('stays at its place when the column closes, and its button opens the column again', async () => {
      await open()
      const names = () => boxOf(page, `${HEAD} input`)
      const before = await names()
      await page.click(TOGGLE)
      await nextFrames(page)
      expect(await isOpen(page)).toBe(false)
      expect(await names()).toMatchObject({ left: before.left, top: before.top })
      expect(await page.$eval(HEAD, (el) => getComputedStyle(el).backgroundColor)).toBe('rgba(0, 0, 0, 0)')
      await page.click(TOGGLE)
      await nextFrames(page)
      expect(await isOpen(page)).toBe(true)
    })

    it.each([
      ['a light page', '#ffd400', 'rgb(11, 11, 12)'],
      ['a dark page', '#101820', 'rgb(255, 255, 255)'],
    ])('closed, reads on %s: each thing on the ground, in ink that shows there', async (_, background, ink) => {
      await open()
      await name('Website', 'Home', { pages: [{ id: 'c:page1', name: 'Home', background }] })
      await page.keyboard.press('l')
      await nextFrames(page)
      const looks = await page.$eval(HEAD, (head) => {
        const probe = document.body.appendChild(document.createElement('div'))
        probe.style.color = getComputedStyle(head).getPropertyValue('--head-ground')
        const ground = getComputedStyle(probe).color
        probe.remove()
        return {
          ground,
          under: [...head.children].map((el) => getComputedStyle(el).backgroundColor),
          ink: getComputedStyle(head.querySelector('input')!).color,
        }
      })
      expect(new Set(looks.under)).toEqual(new Set([looks.ground]))
      expect(looks.ground).toBe(background === '#ffd400' ? 'rgb(255, 212, 0)' : 'rgb(16, 24, 32)')
      expect(looks.ink).toBe(ink)
    })

    it('closed, lets the canvas have the pointer beside its things', async () => {
      await open()
      await name('Website', 'Home')
      await page.keyboard.press('l')
      await nextFrames(page)
      const button = await boxOf(page, TOGGLE)
      const over = (x: number, y: number) =>
        page.evaluate(
          (x, y) => {
            const el = document.elementFromPoint(x, y)!
            return { stage: !!el.closest('.stage'), head: !!el.closest('[data-canvas-head]') }
          },
          x,
          y,
        )
      expect(await over(button.right + 6, 24)).toEqual({ stage: true, head: false })
      expect(await over(120, 4)).toEqual({ stage: true, head: false })
      expect(await over(middle(button), 24)).toEqual({ stage: false, head: true })
      /* the wheel pans the page there */
      const before = await boxOf(page, '[data-frame-surface]')
      await page.mouse.move(button.right + 6, 24)
      await page.mouse.wheel({ deltaY: 50 })
      await nextFrames(page)
      expect((await boxOf(page, '[data-frame-surface]')).top).toBeLessThan(before.top)
    })
  })

  describe('what is on the page', () => {
    it.each([
      ['docked', {}],
      ['floating', FLOATING],
    ] as [string, Storage][])('never moves while the chrome does, %s', async (_, storage) => {
      await open({ storage })
      await set({ viewport: { x: 333, y: 217, zoom: 0.63 } })
      const { left, top, right } = await boxOf(page, '[data-frame-surface]')
      const place = [[left, top, right - left].map((n) => n.toFixed(2)).join(' ')]
      const moves: Record<string, () => Promise<unknown>> = {
        close: () => page.keyboard.press('l'),
        open: () => page.click(TOGGLE),
        drag: async () => {
          const edge = (await boxOf(page, COLUMN)).right - 3
          await page.mouse.move(edge, 600)
          await page.mouse.down()
          await page.mouse.move(edge + 90, 600, { steps: 6 })
          await page.mouse.up()
        },
        hide: () => chord(page, 'Meta', '.'),
        'bring back': () => chord(page, 'Meta', '.'),
        rulers: () => chord(page, 'Shift', 'R'),
        'close with the rulers': () => page.keyboard.press('l'),
      }
      for (const [move, act] of Object.entries(moves))
        expect({ [move]: await placesDuring(page, act) }).toEqual({ [move]: place })
    })

    it('hides with ⌘. the column, its head and the bar, and brings them back as they were', async () => {
      await open()
      const shown = () =>
        page.evaluate(
          (selectors) => selectors.map((s) => !!document.querySelector(s)?.checkVisibility()),
          [COLUMN, HEAD, BAR],
        )
      for (const column of [true, false]) {
        expect(await shown()).toEqual([column, true, true])
        await chord(page, 'Meta', '.')
        await nextFrames(page)
        expect(await shown()).toEqual([false, false, false])
        await chord(page, 'Meta', '.')
        await nextFrames(page)
        expect(await shown()).toEqual([column, true, true])
        await page.keyboard.press('l')
        await nextFrames(page)
      }
    })
  })

  describe('the middle of the room left', () => {
    /** the middle between the column and the settings, or the window's edge */
    const room = () =>
      page.evaluate(() => {
        const boxes = [...document.querySelectorAll('[data-slot="panel"]')].map((el) => el.getBoundingClientRect())
        const left = Math.max(0, ...boxes.filter((b) => b.left < 100).map((b) => b.right))
        const right = Math.min(innerWidth, ...boxes.filter((b) => b.left > 400).map((b) => b.left))
        return { left, right }
      })
    const frames = () =>
      page.$$eval('[data-frame-surface]', (all) => {
        const boxes = all.map((el) => el.getBoundingClientRect())
        return { left: Math.min(...boxes.map((b) => b.left)), right: Math.max(...boxes.map((b) => b.right)) }
      })
    /* a floating panel has 12px of air on its side of the canvas */
    const close = async (box: Pick<Box, 'left' | 'right'>, air: number) => {
      const { left, right } = await room()
      expect(Math.abs(middle(box) - (left + right) / 2)).toBeLessThanOrEqual(air)
    }

    it.each([
      ['docked', {}, 1],
      ['floating', FLOATING, 6],
    ] as [string, Storage, number][])('is where the page opens, fits and zooms, %s', async (_, storage, air) => {
      await open({ storage })
      await page.evaluate(() => window.canvasPageHarness.settled())
      await close(await frames(), air)
      await set({ viewport: { x: 10, y: 10, zoom: 0.4 } })
      await chord(page, 'Shift', 'Digit1')
      await page.evaluate(() => window.canvasPageHarness.settled())
      await close(await frames(), air)

      await page.click('[data-frame-title]')
      await chord(page, 'Shift', 'Digit2')
      await page.evaluate(() => window.canvasPageHarness.settled())
      const picked = () => boxOf(page, '[data-frame-surface]')
      expect((await room()).right).toBeLessThan(1440)
      await close(await picked(), air)
      /* it is in the middle, so a zoom about the middle leaves it there */
      for (const key of ['=', '-'] as const) {
        const before = await picked()
        await chord(page, 'Meta', key)
        await page.evaluate(() => window.canvasPageHarness.settled())
        const after = await picked()
        expect(after.right - after.left).not.toBeCloseTo(before.right - before.left, 0)
        await close(after, air)
      }
    })

    it('is where a link to a frame lands', async () => {
      await open({ search: '?frame=two' })
      await page.evaluate(() => window.canvasPageHarness.settled())
      const two = await page.$$eval('[data-frame-surface]', (all) => {
        const { left, right } = all[1]!.getBoundingClientRect()
        return { left, right }
      })
      await close(two, 1)
    })
  })

  describe('the bar', () => {
    const CASES = [
      [1440, {}],
      [1440, FLOATING],
      [1024, {}],
      [1024, FLOATING],
      [901, {}],
      [901, FLOATING],
    ] as [number, Storage][]

    it.each(CASES)('at %ipx stands clear of the columns, and in their middle, %o', async (width, storage) => {
      await open({ width, storage })
      const read = async () => {
        const bar = await boxOf(page, BAR)
        const panels = await page.$$eval('[data-slot="panel"]', (all) =>
          all.map((el) => {
            const { left, right } = el.getBoundingClientRect()
            return { left, right }
          }),
        )
        expect(bar.left).toBeGreaterThanOrEqual(0)
        expect(bar.right).toBeLessThanOrEqual(width)
        for (const panel of panels) expect(panel.right <= bar.left || panel.left >= bar.right).toBe(true)
        return { bar: middle(bar), panels }
      }
      const seen = [await read()]
      await page.keyboard.press('l')
      await nextFrames(page)
      seen.push(await read())
      await page.click('[data-frame-title]')
      await page.waitForSelector('[data-slot="panel"]')
      seen.push(await read())
      await page.keyboard.press('l')
      await nextFrames(page)
      seen.push(await read())

      const both = seen[3]!
      expect(both.panels).toHaveLength(2)
      const [left, right] = both.panels.sort((a, b) => a.left - b.left)
      expect(Math.abs(both.bar - (left!.right + right!.left) / 2)).toBeLessThanOrEqual(1)
      if (width === 1440) for (const { bar } of seen) expect(Math.abs(bar - both.bar)).toBeLessThanOrEqual(1)
    })

    it('scrolls sideways where the room is narrower than its tools', async () => {
      await open({ width: 901 })
      await page.click('[data-frame-title]')
      await page.waitForFunction(() => document.querySelectorAll('[data-slot="panel"]').length === 2)
      await nextFrames(page)
      /* its last tool, once one has scrolled to it, and Ask without that */
      const reached = (selector: string, scroll: boolean) =>
        page.$eval(
          selector,
          (el, scroll) => {
            if (scroll) el.scrollIntoView({ inline: 'nearest', block: 'nearest' })
            const { left, right, top, bottom } = el.getBoundingClientRect()
            return el.contains(document.elementFromPoint((left + right) / 2, (top + bottom) / 2))
          },
          scroll,
        )
      expect(await reached(`${BAR} [data-prototype-switch]`, false)).toBe(false)
      expect(await reached(`${BAR} [data-ask]`, false)).toBe(true)
      expect(await reached(`${BAR} [data-prototype-switch]`, true)).toBe(true)
      expect(await reached(`${BAR} [data-ask]`, false)).toBe(true)
    })
  })

  describe('its "…"', () => {
    const MORE = '[data-column-menu]'
    const MENU = '[data-column-menu-rows]'
    const ROW = `${MENU} [role="menuitem"]`
    const EDITOR = ['Memory', 'Usage', 'Everything that happened', '|', 'Connect an agent', '|']
    const COPIES = ['Copy the canvas link', 'Copy the canvas IDc']
    /** Each row as it reads, and "|" for a line between two groups. */
    const rows = () =>
      page.$eval(MENU, (menu) => [...menu.children].map((el) => (el.role === 'separator' ? '|' : el.textContent)))
    const places = () => page.$$eval(ROW, (all) => all.map((el) => el.getBoundingClientRect().top))
    /* a menu moves the focus a moment after the key */
    const focused = (words: string) =>
      expect.poll(() => page.evaluate(() => document.activeElement?.textContent)).toBe(words)
    const openMenu = async () => {
      await page.locator(MORE).click()
      await entered(page, MENU)
    }
    const closed = async () => {
      await page.waitForSelector(MENU, { hidden: true })
      await nextFrames(page)
    }
    const pressRow = async (words: string) => {
      await page.locator(`::-p-xpath(//*[@data-column-menu-rows]//*[@role="menuitem"][contains(.,"${words}")])`).click()
      await closed()
    }
    const picked = () => page.evaluate(() => window.canvasPageHarness.get().selectedIds)
    const inView = () =>
      page.$$eval('[data-right-column] [data-ask-view]', (all) =>
        all.filter((el) => el.checkVisibility()).map((el) => el.getAttribute('data-ask-view')),
      )
    /** The clipboard, and the server's answer about the folder when the test gives it. */
    const prepare = () =>
      page.evaluateOnNewDocument(() => {
        const state = { refused: false, copied: [] as string[], repo: [] as ((body: unknown) => void)[] }
        Object.assign(window, { stub: state })
        Object.defineProperty(navigator, 'clipboard', {
          value: {
            writeText: (text: string) =>
              state.refused ? Promise.reject(new Error('refused')) : Promise.resolve(void state.copied.push(text)),
          },
        })
        const send = window.fetch
        window.fetch = (input, init) =>
          String(input).endsWith('/canvases/c/repo')
            ? new Promise((resolve) =>
                state.repo.push((body) => resolve(Response.json(body, { status: body ? 200 : 500 }))),
              )
            : String(input).endsWith('/canvases/c/usage')
              ? Promise.resolve(Response.json({ canvasId: 'c', runs: [], total: {}, members: [], agents: [] }))
              : send(input, init)
      })
    /** The server answers every question it has about the folder; with none, it fails. */
    const folderIs = async (name: string | null | undefined) => {
      await page.evaluate(
        (answer) =>
          (window as unknown as { stub: { repo: ((b: unknown) => void)[] } }).stub.repo
            .splice(0)
            .forEach((give) => give(answer)),
        name === undefined ? null : { link: name && { linkId: 'l', name }, online: false, deviceMismatch: true },
      )
      await nextFrames(page)
    }

    it('ends the row of the tabs, and its rows go where they say, with the keys and the pointer', async () => {
      await prepare()
      await open()
      const [more, tab] = await Promise.all([MORE, `${COLUMN} [role="tab"]`].map((at) => boxOf(page, at)))
      expect([more!.right, more!.right - more!.left, more!.bottom - more!.top]).toEqual([281, 28, 28])
      expect([more!.top, more!.bottom]).toEqual([tab!.top, tab!.bottom])
      expect(await page.$eval(MORE, (el) => el.getAttribute('aria-label'))).toBe('About this canvas')
      expect(await page.$(`${HEAD} ${MORE}`)).toBeNull()

      await page.click('[data-frame-title]')
      const one = await picked()
      expect(one).toHaveLength(1)
      await page.focus(MORE)
      await page.keyboard.press('Enter')
      await page.waitForSelector(MENU)
      expect(await rows()).toEqual([...EDITOR, ...COPIES])
      await focused('Memory')
      await page.keyboard.press('ArrowDown')
      await focused('Usage')
      await page.keyboard.press('End')
      await focused('Copy the canvas IDc')
      await page.keyboard.press('Home')
      await focused('Memory')
      await page.keyboard.press('e')
      await focused('Everything that happened')
      /* and the canvas had none of them */
      expect(await picked()).toEqual(one)
      await page.keyboard.press('Escape')
      await closed()
      expect(await page.$eval(MORE, (el) => el === document.activeElement)).toBe(true)
      expect(await picked()).toEqual(one)

      /* a key gives the keyboard to what it opens */
      for (const [letter, view] of [
        ['m', 'memory'],
        ['u', 'usage'],
        ['e', 'activity'],
      ] as const) {
        await page.focus(MORE)
        await page.keyboard.press('Enter')
        await page.waitForSelector(MENU)
        await page.keyboard.press(letter)
        await focused({ memory: 'Memory', usage: 'Usage', activity: 'Everything that happened' }[view])
        await page.keyboard.press('Enter')
        await closed()
        expect(await inView()).toEqual([view])
        expect(await page.evaluate(() => !!document.activeElement?.closest('[data-right-column]')), view).toBe(true)
        expect(await picked()).toEqual(one)
      }
      for (const [words, view] of [
        ['Usage', 'usage'],
        ['Memory', 'memory'],
        ['Everything', 'activity'],
      ] as const) {
        await openMenu()
        await pressRow(words)
        expect(await inView()).toEqual([view])
      }
      await openMenu()
      await pressRow('Connect an agent')
      await page.waitForSelector('[role="dialog"]')
      await page.keyboard.press('Escape')
      await page.waitForSelector('[role="dialog"]', { hidden: true })

      const said = (words: string) =>
        page.waitForSelector(`::-p-xpath(//*[@data-slot="toast"][contains(.,"${words}")])`)
      await openMenu()
      await pressRow('Copy the canvas link')
      await said('Canvas link copied')
      await openMenu()
      await pressRow('Copy the canvas ID')
      await said('Canvas id copied')
      expect(await page.evaluate(() => (window as never as { stub: { copied: string[] } }).stub.copied)).toEqual([
        `${await page.evaluate(() => location.origin)}/c/c`,
        'c',
      ])
      await page.evaluate(() => Object.assign((window as never as { stub: object }).stub, { refused: true }))
      await openMenu()
      await pressRow('Copy the canvas ID')
      await said('Could not copy')

      /* folded, there is none, and it is back with the column */
      await page.click(TOGGLE)
      expect(await page.$(MORE)).toBeNull()
      await page.click(TOGGLE)
      expect(await page.$(MORE)).not.toBeNull()
    })

    it('has the folder that is linked, and a late answer moves no row of an open menu', async () => {
      const LONG = 'the-marketing-site-of-the-northern-region-and-everything-around-it'
      const withFolder = (name: string) => [...EDITOR.slice(0, -1), `Linked folder ${name}`, '|', ...COPIES]
      await prepare()
      await open()
      await openMenu()
      const before = await places()
      await folderIs(LONG)
      expect(await rows()).toEqual([...EDITOR, ...COPIES])
      expect(await places()).toEqual(before)
      await page.keyboard.press('Escape')
      await closed()

      await openMenu()
      expect(await rows()).toEqual(withFolder(LONG))
      const folder = await page.$eval(`${ROW} [title]`, (el) => ({
        whole: el.getAttribute('title'),
        cut: el.scrollWidth > el.clientWidth && getComputedStyle(el).textOverflow === 'ellipsis',
        lines: el.closest('[role="menuitem"]')!.getBoundingClientRect().height,
      }))
      expect(folder).toEqual({ whole: LONG, cut: true, lines: 28 })
      await pressRow(LONG)
      expect(await inView()).toEqual(['memory'])

      /* a server that fails changes nothing; one that says "no folder" takes the row away */
      await folderIs(undefined)
      await openMenu()
      expect(await rows()).toEqual(withFolder(LONG))
      await folderIs(null)
      expect(await rows()).toEqual(withFolder(LONG))
      await page.keyboard.press('Escape')
      await closed()
      await openMenu()
      expect(await rows()).toEqual([...EDITOR, ...COPIES])
    })

    it('has what one may do with each link, and is not in the sheet of a phone', async () => {
      await open()
      for (const role of ['comment', 'view'] as const) {
        await page.evaluate((role) => window.canvasPageHarness.get().setRole(role), role)
        await nextFrames(page)
        await openMenu()
        expect(await rows(), role).toEqual(['Conversation', '|', ...COPIES])
        await pressRow('Conversation')
        expect(await page.$eval('[data-right-column]', (el) => el.getAttribute('data-right-column')), role).toBe(
          'agent',
        )
        expect(!!(await page.$('[data-ask-field]')), role).toBe(role === 'comment')
      }
      await page.evaluate(() => window.canvasPageHarness.get().setRole('edit'))
      await page.setViewport({ width: 900, height: 900 })
      await page.waitForSelector(COLUMN, { hidden: true })
      await page.keyboard.press('l')
      await page.waitForSelector(COLUMN)
      expect(await page.$(MORE)).toBeNull()

      await page.setViewport({ width: 1440, height: 900 })
      await show(FRAMES, '?guest')
      await openMenu()
      expect(await rows()).toEqual(COPIES)
    })
  })

  it('leaves the settings the paper up to the top, and their first row clear of the head', async () => {
    await open()
    await page.click('[data-frame-title]')
    await page.waitForFunction(() => document.querySelectorAll('[data-slot="panel"]').length === 2)
    const seen = await page.evaluate(() => {
      const box = (el: Element) => el.getBoundingClientRect()
      const settings = [...document.querySelectorAll('[data-slot="panel"]')].find((el) => box(el).left > 400)!
      return {
        ...{ top: box(settings).top, right: box(settings).right, bottom: box(settings).bottom },
        first: Math.min(
          ...[...settings.children]
            .filter((el) => box(el).height > 0 && !el.matches('[role]'))
            .map((el) => box(el).top),
        ),
        head: box(document.querySelector('[data-people-head]')!).bottom,
      }
    })
    expect(seen).toMatchObject({ top: 0, right: 1440, bottom: 900, first: 48 })
    expect(seen.head).toBeLessThanOrEqual(seen.first)
  })

  describe('the rulers', () => {
    const rulers = async () => ({
      top: await boxOf(page, '[data-ruler="top"]'),
      left: await boxOf(page, '[data-ruler="left"]'),
      column: await boxOf(page, HEAD),
    })
    it('lie beside the docked column, and under its head when it is closed', async () => {
      await open()
      await chord(page, 'Shift', 'R')
      await nextFrames(page)
      const beside = await rulers()
      expect(beside).toMatchObject({ left: { left: 292, right: 312 }, column: { left: 0, top: 0 } })
      expect(beside.top.top).toBe(0)
      await page.keyboard.press('l')
      await nextFrames(page)
      expect(await rulers()).toMatchObject({ left: { left: 0 }, top: { top: 0 }, column: { left: 0, top: 0 } })
      const over = await page.$eval(`${HEAD} input`, (el) => {
        const { left, top } = el.getBoundingClientRect()
        return !!document.elementFromPoint(left + 10, top + 4)?.closest('[data-canvas-head]')
      })
      expect(over).toBe(true)
    })

    it('stay on the edges of the window when the column floats, which steps in past them', async () => {
      await open({ storage: FLOATING })
      await chord(page, 'Shift', 'R')
      await nextFrames(page)
      expect(await rulers()).toMatchObject({ left: { left: 0 }, top: { top: 0 }, column: { left: 32, top: 32 } })
    })
  })

  it.each([900, 390])('is not there at %ipx: Layers is a sheet that starts closed', async (width) => {
    await open({ width, height: 844, storage: { 'doop:layers-open': '1', 'doop:left-column': 'open' } })
    expect(await page.$(HEAD)).toBeNull()
    expect(await isOpen(page)).toBe(false)
    expect(await page.$('[data-top-island="left"]')).not.toBeNull()
    await page.keyboard.press('l')
    await page.waitForSelector(`[role="dialog"] ${COLUMN}`)
    expect(await page.$(`${COLUMN} [data-layers-view]`)).not.toBeNull()
    expect(await page.$(`${COLUMN} [data-testid="pages-foot"]`)).not.toBeNull()
  })
})

/* somebody who follows, and a comment, over the real server */
describe.skipIf(!findBrowserPath())('the left column and the others', { timeout: 60_000 }, () => {
  const SOON = { timeout: 15_000 }
  let rig: EditorRig
  let maya: EditorPerson
  let rui: EditorPerson
  let board: RunBoard
  let frameId: string

  beforeAll(async () => {
    rig = await EditorRig.start()
    maya = await rig.signUp('maya-column@test.dev', 'Maya Olsen')
    rui = await rig.signUp('rui-column@test.dev', 'Rui Costa')
    board = await RunBoard.open(maya.client, 'Shared')
    frameId = (await board.addFrame('Pricing')).id
    await maya.client.post(`/api/canvases/${board.canvasId}/members`, { email: 'rui-column@test.dev' })
  }, 120_000)
  afterEach(() => rig?.closePages())
  afterAll(() => rig?.stop())

  const frameAt = (page: Page) => boxOf(page, '[data-frame-surface]')

  it('reads the ID whole in the "…" at 901px in Portuguese, and the folder that somebody linked', async () => {
    await maya.client.post(`/api/canvases/${board.canvasId}/repo`, {
      linkId: crypto.randomUUID(),
      name: 'northern-site',
      deviceId: crypto.randomUUID(),
    })
    const page = await maya.visit(`/c/${board.canvasId}`, { width: 901, height: 900 }, 'pt-BR')
    const MORE = await page.waitForSelector('[data-column-menu][aria-label="Sobre este canvas"]')
    await page.waitForFunction(
      () => document.querySelector('[data-layers-panel]')?.getBoundingClientRect().width === 264,
    )
    /* the answer about the folder is there before the menu, or for the next time it opens */
    await expect
      .poll(async () => {
        await page.keyboard.press('Escape')
        await MORE!.click()
        return page.$eval('[data-column-menu-rows]', (el) => el.textContent)
      }, SOON)
      .toContain('Pasta vinculada northern-site')
    const id = await page.$eval('[data-column-menu-rows] [data-canvas-id]', (el) => {
      const box = el.getBoundingClientRect()
      const menu = el.closest('[role="menu"]')!.getBoundingClientRect()
      return {
        text: el.textContent,
        cut: el.scrollWidth > el.clientWidth,
        oneLine: el.getClientRects().length === 1 && box.height < 20,
        inside: box.right <= menu.right && menu.right <= innerWidth && menu.left >= 0,
      }
    })
    expect(id).toEqual({ text: board.canvasId, cut: false, oneLine: true, inside: true })
  })

  it('brings a linked frame to the middle of the room beside it', async () => {
    const page = await maya.visit(`/c/${board.canvasId}?frame=${frameId}`, { width: 1440, height: 900 }, 'en')
    await page.waitForSelector('[data-frame-surface]')
    await page.waitForFunction(() => document.querySelectorAll('[data-slot="panel"]').length === 2)
    await expect.poll(async () => Math.round(middle(await frameAt(page))), SOON).toBe((292 + 1440 - 320) / 2)
  })

  it('moves nothing for who follows you when yours closes; when theirs does, the follow goes on, fitted again', async () => {
    const mine = await maya.open(board.canvasId)
    const theirs = await rui.open(board.canvasId)
    await theirs.locator('[data-presence] button[aria-label*="Maya Olsen"]').click()
    await theirs.waitForSelector('[data-follow-frame]')
    await mine.mouse.move(800, 500)
    await mine.mouse.wheel({ deltaY: 60 })
    const settled = async (page: Page) => {
      let last = ''
      await expect
        .poll(async () => {
          const now = JSON.stringify(await frameAt(page))
          const same = now === last
          last = now
          await new Promise((r) => setTimeout(r, 250))
          return same
        }, SOON)
        .toBe(true)
      return frameAt(page)
    }
    const before = await settled(theirs)
    await mine.bringToFront()
    await mine.keyboard.press('l')
    await mine.waitForSelector(COLUMN, { hidden: true })
    await new Promise((r) => setTimeout(r, 600))
    expect(await frameAt(theirs)).toEqual(before)

    await theirs.bringToFront()
    await theirs.keyboard.press('l')
    await theirs.waitForSelector(COLUMN, { hidden: true })
    const after = await settled(theirs)
    expect(await theirs.$('[data-follow-frame]')).not.toBeNull()
    /* the room starts at the window's edge now: the same view, drawn larger and further left */
    expect(after.left).toBeLessThan(before.left)
    expect(after.right - after.left).toBeGreaterThan(before.right - before.left)
  })
})
