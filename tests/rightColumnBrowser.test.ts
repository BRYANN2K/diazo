import { beforeEach, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import type { Frame } from '../shared/types'
import { findBrowserPath } from '../server/screenshot'
import { nextFrames, pagePerTest } from './browser'
import { canvasFrame, prepareCanvasPage, showCanvasPage } from './canvasPageFixture'
import { openSettings } from './doors'
import type { Run } from '../shared/runs'
import { aRun } from './askRows'
import { boxOf, FACES, FLOATING, HEAD, headOf } from './rightHeadRig'

/* The one column at the right of the editor: the settings of what is picked, or the
   page, in the page of the canvas, with a real pointer and real keys. */

const HTML = `<!doctype html><html><head><style>body { margin: 0 } h1, p { position: absolute; left: 40px; margin: 0; width: 300px; height: 80px }</style></head>
<body><h1 id="title" style="top: 40px">Title</h1><p id="words" style="top: 200px">Words</p></body></html>`
const FRAMES: Frame[] = [
  { ...canvasFrame({ id: 'one', name: 'One', x: 0, y: 0, width: 800, height: 500 }), html: HTML },
  { ...canvasFrame({ id: 'two', name: 'Two', x: 0, y: 700, width: 800, height: 500 }), html: HTML },
]
const PAGES = [
  { id: 'c:page1', name: 'Home' },
  { id: 'c:page2', name: 'Flows' },
]
const COLUMN = '[data-right-column]'
/* what is under its two tabs, on the first one */
const SETTINGS = `${COLUMN} [role="tabpanel"][id$="-content-settings"]`
const LEFT = '[data-layers-panel]'
const OPEN_PAGE = '[data-page-id="c:page1"] > button'
const LAYOUTS: [string, Record<string, string>][] = [
  ['docked', {}],
  ['floating', FLOATING],
]
/* a point of the canvas that no frame and no column covers, at any width */
const EMPTY = { x: 380, y: 720 }
const FOLD = `${HEAD} [data-right-toggle]`
const FOLDED = { 'doop:right-column': 'closed' }
const RULERS = { 'doop:rulers': '1' }
/* how wide the two columns are, the left one first, and the canvas between them */
const WIDTHS: [string, number, Record<string, string>, number, number, number][] = [
  ['docked', 1440, {}, 292, 320, 828],
  ['docked', 901, {}, 264, 317, 320],
  ['docked, rulers', 901, RULERS, 264, 297, 320],
  ['floating', 1440, FLOATING, 292, 320, 780],
  ['floating', 901, FLOATING, 264, 269, 320],
  ['floating, rulers', 901, { ...FLOATING, ...RULERS }, 264, 268, 301],
  ['floating, rulers', 920, { ...FLOATING, ...RULERS }, 264, 268, 320],
]

describe.skipIf(!findBrowserPath())('the right column', { timeout: 30_000 }, () => {
  const pages = pagePerTest()
  let page: Page
  let head: ReturnType<typeof headOf>
  /** what the page asked the server to save */
  let saved: { path: string; body: Record<string, unknown> }[]

  beforeEach(async () => {
    page = await pages.open()
    page.setDefaultTimeout(8_000)
    head = headOf(page)
    saved = []
    page.on('requestfinished', (request) => {
      const path = new URL(request.url()).pathname
      /* the page sends the checks of a frame by itself, when it has the time */
      if (request.method() === 'GET' || !path.startsWith('/api/') || path.endsWith('/lint')) return
      const text = request.postData()
      saved.push({ path, body: text?.startsWith('{') ? JSON.parse(text) : {} })
    })
  })

  async function open(width = 1440, storage: Record<string, string> = {}, height = 900) {
    await head.open({ width, height, storage, frames: FRAMES })
    await head.canvas({ pages: PAGES }, FRAMES)
    await page.waitForSelector('[data-frame-title]')
  }
  const shown = () =>
    page.evaluate(() => document.querySelector('[data-right-column]')?.getAttribute('data-right-column'))
  const shows = (what: string | undefined) => expect.poll(shown, { timeout: 5_000 }).toBe(what)
  const surfaces = () => page.$$('[data-frame-surface]')
  /** A click on an element of the first frame. */
  async function clickOn(id: 'title' | 'words') {
    const box = (await (await surfaces())[0]!.boundingBox())!
    const y = id === 'title' ? 80 : 240
    await page.mouse.click(box.x + box.width * (100 / 800), box.y + box.height * (y / 500))
  }
  /** Resolves when the next click on a frame is over. The page waits a quarter of a
   *  second for a second click, then asks the frame what is under the first one and
   *  picks it: what a key let go of in between is picked again. */
  const clickOver = () =>
    page.evaluate(
      () =>
        new Promise<void>((over) => {
          window.addEventListener('message', function heard({ data }) {
            if (data?.type !== 'doop:probe-result') return
            window.removeEventListener('message', heard)
            over()
          })
        }),
    )
  const titles = () => page.$$('[data-frame-name]')
  const pickFrame = async () => (await titles())[0]!.click()
  const letGo = () => page.mouse.click(EMPTY.x, EMPTY.y)
  const pickBoth = async () => {
    await pickFrame()
    await page.keyboard.down('Shift')
    await (await titles())[1]!.click()
    await page.keyboard.up('Shift')
  }
  const PICKS: Record<'frame' | 'element' | 'page' | 'frames', () => Promise<unknown>> = {
    frame: pickFrame,
    frames: pickBoth,
    async element() {
      await pickFrame()
      const over = clickOver()
      await clickOn('title')
      await shows('element')
      await page.waitForSelector(`${COLUMN} input[aria-label="Width"]`)
      await over
      await nextFrames(page)
    },
    page: () => page.click(OPEN_PAGE),
  }
  const KINDS = Object.keys(PICKS) as (keyof typeof PICKS)[]
  const state = <T>(read: string) => page.evaluate(`window.canvasPageHarness.get().${read}`) as Promise<T>
  const words = () => page.$eval(SETTINGS, (el) => el.textContent)
  const kept = () => page.evaluate(() => localStorage.getItem('doop:right-column'))
  const chord = async (key: string, shift = false) => {
    const mod = await page.evaluate(() => (/mac/i.test(navigator.platform) ? 'Meta' : 'Control'))
    const keys = [mod, ...(shift ? ['Shift'] : [])] as ('Meta' | 'Control' | 'Shift')[]
    for (const one of keys) await page.keyboard.down(one)
    await page.keyboard.press(key as 'z')
    for (const one of keys) await page.keyboard.up(one)
  }
  const pageSettings = async () => {
    /* let go of what is picked, then the tab Design: they have no door of their own */
    await head.set({ selectedId: null, selectedIds: [], selectedElement: null })
    if (!(await page.$(COLUMN))) await page.click(FOLD)
    await openSettings(page)
  }
  const focused = () => page.evaluate(() => document.activeElement?.getAttribute('aria-label'))

  describe('what it opens on', () => {
    const TABS = `${COLUMN} [role="tablist"]:first-of-type > [role="tab"]`
    const tabs = () =>
      page.$$eval(TABS, (all) =>
        all.map((one) => `${one.textContent}${one.getAttribute('aria-selected') === 'true' ? ' (open)' : ''}`),
      )

    it.each([
      ['English', {}, ['Design (open)', 'Agent']],
      ['Portuguese', { 'doop-locale': 'pt-BR' }, ['Design (open)', 'Agente']],
    ])('is Design, before Agent, on the settings of the page: %s', async (_, storage, expected) => {
      await open(1440, storage)
      expect(await tabs()).toEqual(expected)
      expect(await shown()).toBe('page')
      expect(await words()).toContain('Home')
      /* the keyboard is the canvas's */
      expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true)
      await page.keyboard.press('r')
      await expect.poll(() => state<string>('tool')).toBe('rectangle')
      await page.keyboard.press('v')

      /* a reload forgets that one left it on Agent */
      await page.locator(`${TABS}:last-child`).click()
      await shows('agent')
      await showCanvasPage(page, FRAMES, '', 'stored')
      expect(await tabs()).toEqual(expected)
      expect(await shown()).toBe('page')
    })

    it('stays on the tab one is on, whatever one picks', async () => {
      await open()
      for (const kind of KINDS) {
        await head.set({ selectedId: null, selectedIds: [], selectedElement: null })
        await PICKS[kind]()
        await shows(kind)
      }
      await page.locator(`${TABS}:last-child`).click()
      for (const pick of [PICKS.frame, () => clickOn('title'), PICKS.frames, PICKS.page]) {
        await pick()
        await nextFrames(page)
        expect(await shown()).toBe('agent')
      }
    })

    it.each([
      ['English', 'en'],
      ['Portuguese', 'pt-BR'],
    ])('holds both names and the square whole at 268px, and neither tab moves: %s', async (_, locale) => {
      await open(901, { ...FLOATING, ...RULERS, 'doop-locale': locale })
      expect((await boxOf(page, COLUMN)).right - (await boxOf(page, COLUMN)).left).toBe(268)
      const read = () =>
        page.$$eval(TABS, (all) =>
          all.map((el) => {
            const name = document.createRange()
            name.selectNodeContents(el.firstChild!)
            const { left, right } = name.getBoundingClientRect()
            const box = el.getBoundingClientRect()
            const mark = el.querySelector('[data-slot="row-mark"]')?.getBoundingClientRect()
            return {
              at: { left: box.left, top: box.top, name: left },
              end: Math.max(right, mark?.right ?? 0),
              box: box.right,
              mark: mark ? [mark.width, mark.height] : null,
              isCut: el.scrollWidth > el.clientWidth,
            }
          }),
        )
      const before = await read()
      const column = await boxOf(page, COLUMN)
      for (const runState of ['needs_input', 'running'] as const) {
        await head.set({ runs: [aRun(runState)] })
        const now = await read()
        expect(now.map((tab) => tab.at)).toEqual(before.map((tab) => tab.at))
        expect(now.map((tab) => tab.mark)).toEqual([null, [10, 10]])
        for (const tab of now) {
          expect(tab.isCut).toBe(false)
          expect(tab.end).toBeLessThanOrEqual(tab.box)
          expect(tab.box).toBeLessThanOrEqual(column.right - 10)
        }
      }
      await head.set({ runs: [] })
      expect(await read()).toEqual(before)
    })
  })

  describe('its place', () => {
    it.each(
      [1440, 1024, 901].flatMap((width) =>
        LAYOUTS.flatMap(([layout, storage]) => KINDS.map((kind) => ({ width, layout, storage, kind }))),
      ),
    )('at $width, $layout, for a $kind', async ({ width, layout, storage, kind }) => {
      await open(width, storage)
      expect(await shown()).toBe('page')
      await PICKS[kind]()
      await shows(kind)
      const air = layout === 'docked' ? 0 : 12
      const box = await boxOf(page, COLUMN)
      expect(box).toMatchObject({ top: air, right: width - air, bottom: 900 - air })
      const look = await page.$eval(COLUMN, (el) => {
        const css = getComputedStyle(el)
        const probe = document.body.appendChild(document.createElement('div'))
        probe.className = 'bg-paper border-line'
        const { backgroundColor: paper, borderTopColor: line } = getComputedStyle(probe)
        probe.remove()
        return {
          paper: css.backgroundColor === paper,
          line: css.borderLeftColor === line ? css.borderLeftWidth : 'another colour',
          corners: css.borderRadius,
          crosses: el.querySelectorAll('[aria-label="Close"]').length,
          first: [...el.children].find((child) => child.getBoundingClientRect().height)!.getBoundingClientRect().top,
        }
      })
      expect(look).toMatchObject({ paper: true, corners: layout === 'docked' ? '0px' : '12px', crosses: 0 })
      if (layout === 'docked') expect(look.line).toBe('1px')
      const above = await boxOf(page, HEAD)
      expect(look.first).toBe(above.bottom)
      expect([above.left, above.right]).toEqual([box.left, box.right])
    })

    it.each(WIDTHS)('%s at %i: the left one is, the right one is, and the canvas between', async (...row) => {
      const [, width, storage, leftWidth, rightWidth, between] = row
      await open(width, storage)
      const read = async () => {
        const [left, right, above] = [await boxOf(page, LEFT), await boxOf(page, COLUMN), await boxOf(page, HEAD)]
        const air = storage['doop:panel-layout'] ? 24 : width === 901 && storage['doop:rulers'] ? 20 : 0
        return [
          ...[left.right - left.left, right.right - right.left, above.right - above.left],
          right.left - left.right - air,
        ]
      }
      expect(await read()).toEqual([leftWidth, rightWidth, rightWidth, between])
      /* folding one never changes the other */
      await page.click(FOLD)
      await shows(undefined)
      expect((await boxOf(page, LEFT)).right - (await boxOf(page, LEFT)).left).toBe(leftWidth)
      expect((await boxOf(page, HEAD)).right - (await boxOf(page, HEAD)).left).toBe(rightWidth)
      await page.click(FOLD)
      await page.keyboard.press('l')
      await page.waitForSelector(LEFT, { hidden: true })
      expect((await boxOf(page, COLUMN)).right - (await boxOf(page, COLUMN)).left).toBe(rightWidth)
    })
  })

  describe('its button', () => {
    it('folds it and opens it again, and stays at its place to the pixel', async () => {
      for (const [, storage] of LAYOUTS)
        for (const width of [1440, 901]) {
          await open(width, storage)
          const at = await boxOf(page, FOLD)
          expect(at.left - (await boxOf(page, HEAD)).left).toBe(10)
          for (const [name, next] of [
            ['Fold the right column', undefined],
            ['Open the right column', 'page'],
          ]) {
            expect(await page.$eval(FOLD, (el) => [el.getAttribute('aria-label'), el.ariaExpanded])).toEqual([
              name,
              null,
            ])
            expect(await head.tip(FOLD)).toBe(name)
            await page.click(FOLD)
            await shows(next)
            expect(await boxOf(page, FOLD)).toEqual(at)
          }
        }
    })

    it('lies on the colour of the ground when the column is folded', async () => {
      await open(1440, FOLDED)
      await head.canvas({ pages: [{ ...PAGES[0], background: '#ffd400' }] }, FRAMES)
      const ground = () =>
        page.$eval(FOLD, (button) => {
          let el: Element | null = button
          while (el && getComputedStyle(el).backgroundColor === 'rgba(0, 0, 0, 0)') el = el.parentElement
          return [getComputedStyle(el!).backgroundColor, !!el!.closest('[data-people-head]')]
        })
      expect(await ground()).toEqual(['rgb(255, 212, 0)', true])
    })

    it('is folded for every canvas until it is pressed again, whatever one picks', async () => {
      await open()
      expect(await kept()).toBeNull()
      await page.click(FOLD)
      await shows(undefined)
      expect(await kept()).toBe('closed')
      const steps = { frame: PICKS.frame, element: () => clickOn('title'), frames: PICKS.frames, page: letGo }
      for (const [kind, pick] of Object.entries(steps)) {
        await pick()
        await nextFrames(page)
        expect(await shown(), kind).toBeUndefined()
      }
      await page.reload()
      await page.waitForFunction(() => !!window.canvasPageHarness)
      await head.canvas({ id: 'other', pages: [{ id: 'o1', name: 'Other' }] }, [])
      expect(await shown()).toBeUndefined()
      await page.click(FOLD)
      await shows('page')
      expect(await kept()).toBe('open')
    })

    it('opens on the settings of the page once nothing is picked', async () => {
      await open(1440, FOLDED)
      await PICKS.frame()
      await pageSettings()
      await shows('page')
      expect(await state('selectedIds')).toEqual([])
      expect(await kept()).toBe('open')
    })

    it.each([
      ['nothing', {}, 'page'],
      ['something else', { 'doop:right-column': '{"a":1}' }, 'page'],
      ['that it is closed', FOLDED, undefined],
    ])('reads from the browser %s before the first paint', async (_what, storage, first) => {
      await prepareCanvasPage(page)
      await page.evaluateOnNewDocument(
        (storage) => {
          localStorage.clear()
          for (const [key, value] of Object.entries(storage)) localStorage.setItem(key, value as string)
          const seen: (string | null)[] = []
          Object.assign(window, { seen })
          const read = () => {
            if (document.querySelector('[data-people-head]'))
              seen.push(document.querySelector('[data-right-column]') && 'page')
            requestAnimationFrame(read)
          }
          requestAnimationFrame(read)
        },
        storage as Record<string, string>,
      )
      await page.setViewport({ width: 1440, height: 900 })
      await showCanvasPage(page, FRAMES, '', 'stored')
      await nextFrames(page)
      const seen = await page.evaluate(() => (window as unknown as { seen: (string | null)[] }).seen)
      expect(new Set(seen)).toEqual(new Set([first ?? null]))
      /* the first camera is in the middle of what is left */
      const middle = await page.$$eval('[data-frame-surface]', (all) => {
        const boxes = all.map((el) => el.getBoundingClientRect())
        return (Math.min(...boxes.map((b) => b.left)) + Math.max(...boxes.map((b) => b.right))) / 2
      })
      expect(middle).toBeCloseTo((292 + (first ? 1120 : 1440)) / 2, 0)
    })

    it('is open, and folds, in a browser that cannot keep it', async () => {
      await page.evaluateOnNewDocument(() => {
        for (const name of ['getItem', 'setItem'] as const) {
          const real = Storage.prototype[name] as (...args: string[]) => string | null
          Storage.prototype[name] = function (this: Storage, ...args: string[]) {
            if (args[0] === 'doop:right-column') throw new Error('no storage')
            return real.apply(this, args)
          }
        }
      })
      await prepareCanvasPage(page)
      await page.setViewport({ width: 1440, height: 900 })
      await showCanvasPage(page, FRAMES, '', 'stored')
      await shows('page')
      await page.click(FOLD)
      await shows(undefined)
    })

    it('is not what ⌘., a role or a small window choose', async () => {
      await open()
      await chord('.')
      expect(await page.$eval(COLUMN, (el) => el.checkVisibility())).toBe(false)
      await chord('.')
      expect(await page.$eval(COLUMN, (el) => el.checkVisibility())).toBe(true)
      await page.evaluate(`window.canvasPageHarness.get().setRole('view')`)
      await shows(undefined)
      await page.evaluate(`window.canvasPageHarness.get().setRole('edit')`)
      await shows('page')
      await page.setViewport({ width: 800, height: 900 })
      await shows(undefined)
      await page.setViewport({ width: 1440, height: 900 })
      await shows('page')
      expect(await kept()).toBeNull()
    })
  })

  describe('with Agent open', () => {
    const agent = () => page.$eval(`${COLUMN} [role="tab"][id$="-trigger-agent"]`, (el) => el.ariaSelected)
    const openAsk = async () => {
      await chord('/')
      await page.waitForSelector(`${COLUMN} [data-ask-field]`, { visible: true })
    }

    it.each(LAYOUTS)('%s, it stands where the settings were, also when it was folded', async (_what, layout) => {
      await open(1440, layout)
      const before = await boxOf(page, COLUMN)
      await openAsk()
      await shows('agent')
      expect(await agent()).toBe('true')
      expect(await boxOf(page, COLUMN)).toEqual(before)
      await open(1440, { ...layout, ...FOLDED })
      await shows(undefined)
      await openAsk()
      expect(await boxOf(page, COLUMN)).toEqual(before)
      expect(await kept()).toBe('open')
    })

    it.each(LAYOUTS)('%s, its button folds it, and brings Agent back', async (_what, layout) => {
      await open(1440, layout)
      await openAsk()
      expect(await page.$eval(FOLD, (el) => el.getAttribute('aria-label'))).toBe('Fold the right column')
      await page.click(FOLD)
      await shows(undefined)
      expect(await kept()).toBe('closed')
      expect(await page.$eval(FOLD, (el) => el.getAttribute('aria-label'))).toBe('Open the right column')
      await page.click(FOLD)
      await shows('agent')
    })

    it.each(LAYOUTS)(
      '%s, its other tab brings the settings of the page, also when it was folded',
      async (_, layout) => {
        for (const folded of [false, true]) {
          await open(1440, layout)
          await openAsk()
          if (folded) await page.click(FOLD)
          await pageSettings()
          await shows('page')
          expect(await kept()).toBe('open')
        }
      },
    )
  })

  describe('what is picked', () => {
    it.each(KINDS)('of a %s: Esc and a click on the empty canvas show the page', async (kind) => {
      await open()
      for (const away of [() => page.keyboard.press('Escape'), letGo]) {
        await PICKS[kind]()
        await shows(kind)
        await away()
        await shows('page')
        expect(await state('selectedIds')).toEqual([])
        /* with nothing picked, once more changes nothing */
        await away()
        await nextFrames(page)
        expect(await shown()).toBe('page')
      }
    })

    it('says how many frames are picked and nothing else, with ⌘A, a box and ⇧, then back to one and none', async () => {
      await open()
      const only = async () => {
        await shows('frames')
        expect(await words()).toBe('2 frames selected')
        expect(await page.$$(`${SETTINGS} :is(button, input, select, textarea)`)).toHaveLength(0)
        expect(await state<string[]>('selectedIds')).toHaveLength(2)
      }
      await chord('a')
      await only()
      await page.keyboard.press('Escape')
      await shows('page')
      const first = (await (await surfaces())[0]!.boundingBox())!
      const last = (await (await surfaces())[1]!.boundingBox())!
      await page.mouse.move(first.x - 40, first.y + 30)
      await page.mouse.down()
      await page.mouse.move(last.x + 60, last.y + 60, { steps: 6 })
      await page.mouse.up()
      await only()
      await letGo()
      await pickBoth()
      await only()
      await page.keyboard.down('Shift')
      await (await titles())[1]!.click()
      await page.keyboard.up('Shift')
      await shows('frame')
      await page.keyboard.press('Escape')
      await shows('page')
    })

    it('shows the last of several elements', async () => {
      await open()
      await PICKS.element()
      await page.keyboard.down('Shift')
      await clickOn('words')
      await page.keyboard.up('Shift')
      await expect.poll(() => state<string[]>('selectedElements').then((all) => all.length)).toBe(2)
      await shows('element')
      expect(await words()).toContain('Words')
    })

    it('follows an element to its parent, and to its frame', async () => {
      await open()
      await PICKS.element()
      await page.keyboard.down('Shift')
      await page.keyboard.press('Enter')
      await page.keyboard.up('Shift')
      await shows('frame')
      await page.keyboard.press('Enter')
      await shows('element')
    })

    it('is hidden with the chrome, and comes back with what was typed', async () => {
      await open()
      await pickFrame()
      await shows('frame')
      await head.set({ uiHidden: true })
      expect(await page.$eval(COLUMN, (el) => el.checkVisibility())).toBe(false)
      await head.set({ uiHidden: false })
      expect(await page.$eval(COLUMN, (el) => el.checkVisibility())).toBe(true)
    })
  })

  describe('a right click on the canvas', () => {
    const pressRight = async (at: 'title' | 'words' | 'nothing') => {
      const box = (await (await surfaces())[0]!.boundingBox())!
      const [x, y] = { title: [100, 80], words: [100, 240], nothing: [600, 400] }[at]
      await page.mouse.click(box.x + (box.width * x!) / 800, box.y + (box.height * y!) / 500, { button: 'right' })
      await page.waitForSelector('[role="menu"]')
      await page.waitForFunction(() => !document.querySelector('[role="menu"]')!.textContent!.includes('Finding'))
    }
    const menuGone = () => page.waitForSelector('[role="menu"]', { hidden: true })
    const layerName = () => page.$eval(`${COLUMN} [title*=" in "]`, (el) => el.getAttribute('title'))

    it.each([
      ['nothing', 'page', async () => {}],
      ['the frame', 'frame', () => pickFrame()],
      ['two frames', 'frames', () => pickBoth()],
    ] as const)('with %s picked, holds what it showed until the menu closes', async (_what, before, pick) => {
      await open()
      await pick()
      await shows(before)
      await pressRight('title')
      await nextFrames(page)
      expect(await shown()).toBe(before)
      expect(await state('selectedElement')).toBeTruthy()
      await page.keyboard.press('Escape')
      await menuGone()
      await shows('element')
      expect(await layerName()).toMatch(/^Title /)
    })

    it('holds the settings of one element while the menu is on another', async () => {
      await open()
      await PICKS.element()
      await pressRight('words')
      expect(await layerName()).toMatch(/^Title /)
      await page.mouse.click(EMPTY.x, EMPTY.y)
      await menuGone()
      await expect.poll(layerName).toMatch(/^Words /)
    })

    it('shows the frame when the pointer was on no element', async () => {
      await open()
      await pressRight('nothing')
      expect(await shown()).toBe('page')
      await page.keyboard.press('Escape')
      await menuGone()
      await shows('frame')
    })

    it.each([
      ['deletes the element', 'Delete', 'frame'],
      ['duplicates it, which picks the copy', 'Duplicate', 'element'],
    ])('with a line that %s', async (_what, line, after) => {
      await open()
      await pressRight('title')
      expect(await shown()).toBe('page')
      await page.locator(`::-p-xpath(//*[@role="menuitem"][contains(.,"${line}")])`).click()
      await menuGone()
      await shows(after)
    })

    it('shows the page when what it held is deleted while the menu is open', async () => {
      await open()
      await pickFrame()
      await shows('frame')
      await (await titles())[0]!.click({ button: 'right' })
      await page.waitForSelector('[role="menu"]')
      expect(await shown()).toBe('frame')
      /* somebody else deletes it, or the menu does: the room tells both the same way */
      await head.canvas({ pages: PAGES }, FRAMES.slice(1))
      await shows('page')
    })

    it('lets go of what it held when somebody else deletes it', async () => {
      await open()
      await pickFrame()
      await (await titles())[1]!.click({ button: 'right' })
      await page.waitForSelector('[role="menu"]')
      expect(await page.$eval(`${COLUMN} [aria-label="Frame name"]`, (el) => (el as HTMLInputElement).value)).toBe(
        'One',
      )
      await page.evaluate(`window.canvasPageHarness.get().removeFrame('one')`)
      await expect
        .poll(() => page.$eval(`${COLUMN} [aria-label="Frame name"]`, (el) => (el as HTMLInputElement).value))
        .toBe('Two')
    })

    it('in Layers it picks at once', async () => {
      await open()
      await page.click('[data-layers-panel] [role="treeitem"]', { button: 'right' })
      await page.waitForSelector('[role="menu"]')
      await shows('frame')
    })
  })

  describe('the page', () => {
    it('has its name and how many frames it has, every one of them and no other', async () => {
      await open()
      expect(await words()).toMatch(/^HomePage, 2 frames/)
      const elsewhere = {
        ...canvasFrame({ id: 'far', name: 'Far', x: 0, y: 0, width: 80, height: 80 }),
        pageId: 'c:page2',
      }
      const third = { ...elsewhere, id: 'three', pageId: 'c:page1', x: 5000 }
      await page.evaluate(
        (all) => all.forEach((f) => window.canvasPageHarness.get().upsertFrame(f)),
        [elsewhere, third],
      )
      await expect.poll(words).toMatch(/^HomePage, 3 frames/)
      await page.click('[data-page-id="c:page2"] > button')
      await expect.poll(words).toMatch(/^FlowsPage, 1 frame(?!s)/)
      await page.evaluate(`window.canvasPageHarness.get().removeFrame('far')`)
      await expect.poll(words).toMatch(/^FlowsPage, no frames/)
    })

    it.each([
      [0, 'Página, sem frames'],
      [1, 'Página, 1 frame'],
      [2, 'Página, 2 frames'],
    ])('counts %i in Portuguese', async (count, said) => {
      await open(1440, { 'doop-locale': 'pt-BR' })
      await head.canvas({ pages: PAGES }, FRAMES.slice(0, count))
      expect(await page.$eval('[data-page-frames]', (el) => el.textContent)).toBe(said)
    })

    it('shows with a click on its name in Layers, which lets go of what is picked', async () => {
      await open()
      for (const kind of ['frame', 'element', 'frames'] as const) {
        await PICKS[kind]()
        await shows(kind)
        await page.click(OPEN_PAGE)
        await shows('page')
        expect(await state('selectedIds')).toEqual([])
        await new Promise((done) => setTimeout(done, 600))
      }
    })

    it.each(['Enter', 'Space'] as const)('shows with %s on its name', async (key) => {
      await open()
      await PICKS.frame()
      await shows('frame')
      await page.focus(OPEN_PAGE)
      /* after the pointer Space drags the canvas; reached by the keyboard, it presses */
      await page.keyboard.press('Shift')
      await page.keyboard.press(key)
      await shows('page')
    })

    it('leaves its name to a double click, with the focus and what is typed', async () => {
      await open()
      await PICKS.frame()
      await (await page.$(OPEN_PAGE))!.click({ count: 2, delay: 30 })
      await page.waitForSelector('[data-page-id] input')
      await page.keyboard.type('Start')
      await shows('page')
      expect(await focused()).toBe('Page name')
      expect(await page.$eval('[data-page-id] input', (el) => (el as HTMLInputElement).value)).toBe('Start')
      await page.keyboard.press('Enter')
      await expect.poll(() => saved.some(({ body }) => JSON.stringify(body).includes('Start'))).toBe(true)
    })

    it('is the one that one goes to', async () => {
      await open()
      await pickFrame()
      await page.click('[data-page-id="c:page2"] > button')
      await expect.poll(words).toMatch(/^Flows/)
      expect(await state('activePageId')).toBe('c:page2')
    })
  })

  describe('⌘Z after a new background', () => {
    const SWATCH = `${COLUMN} input[type="color"]`
    const colour = () => state<string | undefined>('canvas.pages[0].background')
    const asked = () => saved.filter(({ path }) => path.includes('background')).map(({ body }) => body.color)
    /* the picker is the system's, out of reach of a pointer: these are the events it sends */
    const shades = (all: string[], change: 'at the end' | 'each time') =>
      page.$eval(
        SWATCH,
        async (el, all, change) => {
          const input = el as HTMLInputElement
          const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
          for (const [at, shade] of all.entries()) {
            set.call(input, shade)
            input.dispatchEvent(new Event('input', { bubbles: true }))
            if (change === 'each time' || at === all.length - 1)
              input.dispatchEvent(new Event('change', { bubbles: true }))
            await new Promise((done) => setTimeout(done, 16))
          }
        },
        all,
        change,
      )
    const DRAG = Array.from({ length: 20 }, (_, at) => `#${(0x102030 + at * 0x050301).toString(16)}`)

    const goesBack = async (from: string | undefined, to: string) => {
      await expect.poll(colour).toBe(to)
      await chord('z')
      await expect.poll(colour).toBe(from)
      await expect.poll(() => asked().at(-1)).toBe(from ?? null)
      /* a key pressed while a step is on its way to the server is not heard */
      await nextFrames(page)
      await chord('z', true)
      await expect.poll(colour).toBe(to)
      await expect.poll(() => asked().at(-1)).toBe(to)
      await nextFrames(page)
    }

    it('takes back a colour chosen in the picker, with the focus still on the swatch', async () => {
      await open()
      await page.focus(SWATCH)
      await shades(['#336699'], 'at the end')
      await goesBack(undefined, '#336699')
      expect(await focused()).toBe('Pick background')
      /* a second one is a step of its own */
      await new Promise((done) => setTimeout(done, 600))
      await shades(['#993366'], 'at the end')
      await goesBack('#336699', '#993366')
    })

    it.each(['at the end', 'each time'] as const)(
      'takes back a whole drag in the picker, in a browser that says "change" %s',
      async (change) => {
        await open()
        await page.focus(SWATCH)
        await shades(DRAG, change)
        await goesBack(undefined, DRAG.at(-1)!)
        await chord('z')
        await expect.poll(colour).toBe(undefined)
      },
    )

    it('takes back a colour typed, then Enter', async () => {
      await open()
      await page.click(`${COLUMN} input[aria-label="Background"]`, { count: 3 })
      await page.keyboard.type('#aa3311')
      await page.keyboard.press('Enter')
      await goesBack(undefined, '#aa3311')
    })
  })

  describe('somebody who cannot edit', () => {
    it.each(['comment', 'view'])('sees no settings with the role "%s", and keeps the head', async (role) => {
      await open()
      await head.canvas({ pages: PAGES, role }, FRAMES)
      const box = (await (await surfaces())[0]!.boundingBox())!
      await page.mouse.click(box.x + 30, box.y + 160)
      await expect.poll(() => state('selectedIds')).toEqual(['one'])
      expect(await shown()).toBeUndefined()
      await page.click(OPEN_PAGE)
      await nextFrames(page)
      expect(await shown()).toBeUndefined()
      expect(await state('selectedIds')).toEqual(['one'])
      expect(await boxOf(page, HEAD)).toMatchObject({ left: 1120, right: 1440 })
      const [fold, face] = [await boxOf(page, FOLD), await boxOf(page, `${FACES} button`)]
      expect(fold.left).toBeGreaterThanOrEqual(1120)
      expect(face.left).toBeGreaterThanOrEqual(fold.right)
    })

    it('has no column as a guest, and a head as wide', async () => {
      await head.open({ guest: true })
      expect(await shown()).toBeUndefined()
      expect(await page.$(FOLD)).toBeNull()
      expect(await boxOf(page, HEAD)).toMatchObject({ left: 1120, right: 1440 })
    })

    it.each(KINDS)('loses it with a %s picked when the role changes, and finds it again', async (kind) => {
      await open()
      await PICKS[kind]()
      await shows(kind)
      const role = (to: string) => page.evaluate(`window.canvasPageHarness.get().setRole('${to}')`)
      await role('view')
      await shows(undefined)
      await role('edit')
      await shows(kind)
    })
  })

  describe('what is on the page', () => {
    it.each([1440, 901].flatMap((width) => LAYOUTS.map(([layout, storage]) => ({ width, layout, storage }))))(
      'does not move when it folds, opens and changes, at $width, $layout',
      async ({ width, storage }) => {
        await open(width, storage)
        const places = () =>
          page.$$eval('[data-frame-surface]', (all) =>
            all.map((el) => {
              const { x, y, width, height } = el.getBoundingClientRect()
              return [x, y, width, height]
            }),
          )
        const before = await places()
        expect(before).toHaveLength(2)
        for (const kind of KINDS) {
          await PICKS[kind]()
          await shows(kind)
          expect(await places()).toEqual(before)
          for (const next of [undefined, kind]) {
            await page.click(FOLD)
            await shows(next)
            expect(await places()).toEqual(before)
          }
          await letGo()
          await shows('page')
          expect(await places()).toEqual(before)
        }
      },
    )

    it('keeps 320px between the two columns from 901px up, and the left one takes its width back', async () => {
      for (const [layout, storage] of LAYOUTS)
        for (const rulers of [false, true]) {
          const wanted = JSON.stringify({ layers: 420 })
          await open(1440, { ...storage, 'doop:canvas-panel-widths': wanted })
          await head.set({ rulers })
          await pickFrame()
          await shows('frame')
          const wide = (await boxOf(page, LEFT)).right
          for (const width of [901, 920, 960, 1024]) {
            await page.setViewport({ width, height: 900 })
            await nextFrames(page)
            const [left, right] = [await boxOf(page, LEFT), await boxOf(page, COLUMN)]
            /* 24px of air beside the floating ones, which with the rulers at 901px are in the 320 */
            const least = layout === 'floating' && rulers && width === 901 ? 325 : 320
            expect(right.left - left.right, `${layout} ${width} ${rulers}`).toBeGreaterThanOrEqual(least)
            expect(left.right - left.left).toBeGreaterThanOrEqual(264)
            if (width === 901) expect(left.right - left.left).toBeLessThan(420)
          }
          /* a press on its edge that moves nothing chooses nothing */
          await page.setViewport({ width: 901, height: 900 })
          await nextFrames(page)
          await page.mouse.move((await boxOf(page, LEFT)).right - 3, 500)
          await page.mouse.down()
          await page.mouse.move((await boxOf(page, LEFT)).right - 3, 503)
          await page.mouse.up()
          await page.setViewport({ width: 1440, height: 900 })
          await expect.poll(async () => (await boxOf(page, LEFT)).right).toBe(wide)
          expect(await page.evaluate(() => localStorage.getItem('doop:canvas-panel-widths'))).toBe(wanted)
        }
    })
  })

  describe('its fields', () => {
    const field = (name: string) => `${COLUMN} input[aria-label="${name}"]`
    const valueOf = (name: string) => page.$eval(field(name), (el) => (el as HTMLInputElement).value)
    async function type(name: string, value: string) {
      await page.click(field(name), { count: 3 })
      await page.keyboard.type(value)
    }
    const keeps = (text: string) =>
      expect.poll(() => saved.some(({ body }) => JSON.stringify(body).includes(text)), { timeout: 5_000 }).toBe(true)

    it.each([
      ['a number of a frame', 'frame', 'Width', '777', '"width":777'],
      ['the name of a frame', 'frame', 'Frame name', 'Renamed', 'Renamed'],
      ['the colour of a frame', 'frame', 'Fill color', '#aa3311', 'rgb(170, 51, 17)'],
      ['a number of an element', 'element', 'Width', '123', 'width: 123px'],
      ['a length of an element', 'element', 'Minimum width', '45', 'min-width: 45px'],
      ['the colour of an element', 'element', 'Fill color', '#aa3311', 'rgb(170, 51, 17)'],
      ['the colour of the page', 'page', 'Background', '#aa3311', '#aa3311'],
    ] as const)('keep %s typed just before a click on the empty canvas', async (_what, kind, name, typed, found) => {
      await open()
      await PICKS[kind]()
      await shows(kind)
      await page.waitForSelector(`${field(name)}:not([disabled])`)
      await type(name, typed)
      await letGo()
      await shows('page')
      await keeps(found)
    })

    it.each([
      ['a frame', 'frame'],
      ['an element', 'element'],
    ] as const)('keep the HTML of %s', async (_what, kind) => {
      await open(1440, { 'doop:inspector-html': '1', 'doop:element-panel-tab': 'html' })
      await (kind === 'frame' ? pickFrame() : pickFrame().then(() => clickOn('title')))
      await shows(kind)
      const area = (await page.waitForSelector(`${SETTINGS} textarea`))!
      await area.evaluate((el) => {
        const text = el as HTMLTextAreaElement
        text.scrollIntoView()
        text.focus()
        text.setSelectionRange(text.value.indexOf('Title') + 5, text.value.indexOf('Title') + 5)
      })
      await page.keyboard.type('-typed')
      await letGo()
      await shows('page')
      await keeps('Title-typed')
    })

    it.each([
      ['frame', 'Width', '777'],
      ['frame', 'Frame name', 'Renamed'],
      ['frame', 'Fill color', '#aa3311'],
      ['element', 'Width', '777'],
      ['element', 'Minimum width', '45'],
      ['element', 'Fill color', '#aa3311'],
      ['page', 'Background', '#aa3311'],
    ] as const)('take the old value back with Esc: %s, %s', async (kind, name, typed) => {
      await open()
      await PICKS[kind]()
      await page.waitForSelector(`${field(name)}:not([disabled])`)
      const before = await valueOf(name)
      await type(name, typed)
      expect(await valueOf(name)).toBe(typed)
      await page.keyboard.press('Escape')
      await expect.poll(() => valueOf(name)).toBe(before)
      /* the canvas has the keyboard, and what is picked stays picked until the next Esc */
      expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true)
      expect(await shown()).toBe(kind)
      await page.keyboard.press('t')
      await expect.poll(() => state('tool')).toBe('text')
      await page.keyboard.press('v')
      await page.keyboard.press('Escape')
      await shows('page')
      expect(saved).toEqual([])
    })
  })

  describe('Esc in one of its fields', () => {
    const field = (name: string) => `${COLUMN} input[aria-label="${name}"]`
    const valueOf = (name: string) => page.$eval(field(name), (el) => (el as HTMLInputElement).value)
    const onCanvas = () => expect.poll(() => page.evaluate(() => document.activeElement === document.body)).toBe(true)

    it('gives the keyboard back at once, changed or not, whatever the field', async () => {
      await open()
      await PICKS.element()
      /* a number that nobody touched, a value that is not one, and a colour that is not one */
      for (const [name, typed] of [
        ['Width', ''],
        ['Width', 'wide'],
        ['Fill color', 'not a colour'],
      ] as const) {
        const before = await valueOf(name)
        await page.click(field(name), { count: 3 })
        if (typed) await page.keyboard.type(typed)
        await page.keyboard.press('Escape')
        await onCanvas()
        expect(await valueOf(name), `${name}, ${typed}`).toBe(before)
        expect(await shown()).toBe('element')
      }
      /* a list that is closed is a field too. Esc in an open one is the list's own (layers over the canvas) */
      await page.focus(`${COLUMN} [role="combobox"]`)
      await page.keyboard.press('Escape')
      await onCanvas()
      expect(await shown()).toBe('element')
      expect(await state('selectedElement')).toBeTruthy()
      expect(saved).toEqual([])
    })

    it('leaves the keys of the tools, / and ⌘Z to the canvas right after', async () => {
      await open()
      await pickFrame()
      await page.click(field('Width'), { count: 3 })
      await page.keyboard.type('777')
      await page.keyboard.press('Enter')
      await expect.poll(() => state('canvas.frames[0].width')).toBe(777)
      await page.click(field('Height'), { count: 3 })
      await page.keyboard.type('12')
      await page.keyboard.press('Escape')
      await onCanvas()
      for (const [key, tool] of [
        ['f', 'frame'],
        ['t', 'text'],
        ['v', 'select'],
      ] as const) {
        await page.keyboard.press(key)
        await expect.poll(() => state('tool')).toBe(tool)
      }
      await chord('z')
      await expect.poll(() => state('canvas.frames[0].width')).toBe(FRAMES[0]!.width)
      await page.keyboard.press('/')
      await page.waitForSelector('[data-ask-beside]')
      expect(await state('selectedIds')).toEqual(['one'])
    })

    it('keeps its own way in the search of Layers and in the field of Agent', async () => {
      await open()
      await pickFrame()
      await page.click(`${LEFT} input[aria-label="Search layers"]`)
      await page.keyboard.type('Ho')
      await page.keyboard.press('Escape')
      expect(await state('selectedIds')).toEqual(['one'])
      await page.click(`${COLUMN} [role="tab"][id$="-trigger-agent"]`)
      await page.click(`${COLUMN} textarea`)
      await page.keyboard.type('half a sentence')
      await page.keyboard.press('Escape')
      await onCanvas()
      expect(await page.$eval(`${COLUMN} textarea`, (el) => (el as HTMLTextAreaElement).value)).toBe('half a sentence')
      expect(await state('selectedIds')).toEqual(['one'])
    })
  })

  describe('its menus', () => {
    const TOKENS = `${COLUMN} button[aria-label="Use a token"]`
    const pressEsc = async (open: string) => {
      await page.keyboard.press('Escape')
      await page.waitForSelector(open, { hidden: true })
    }

    it('close alone with Esc', async () => {
      await open()
      await pickFrame()
      await page.click(`${COLUMN} button[aria-label="More actions"]`)
      await page.waitForSelector('[role="menu"]')
      await pressEsc('[role="menu"]')
      expect(await shown()).toBe('frame')
      for (const menu of ['[data-column-menu]', `${HEAD} [data-zoom-controls] button`]) {
        await page.click(menu)
        await page.waitForSelector('[role="menu"]')
        await pressEsc('[role="menu"]')
        expect(await shown(), menu).toBe('frame')
      }
      await PICKS.element()
      await page.$eval(TOKENS, (el) => el.scrollIntoView({ block: 'center' }))
      await page.hover(TOKENS)
      await page.click(TOKENS)
      await page.waitForSelector('[data-slot="popover-content"]')
      await page.click('button[aria-label="Create a token from this value"]')
      await page.waitForFunction(() => document.querySelectorAll('[data-slot="popover-content"]').length === 2)
      await page.keyboard.press('Escape')
      await page.waitForFunction(() => document.querySelectorAll('[data-slot="popover-content"]').length === 1)
      await pressEsc('[data-slot="popover-content"]')
      expect(await shown()).toBe('element')
      expect(await state('selectedElement')).toBeTruthy()
    })

    it.each([
      [1440, 900],
      [901, 600],
    ])('open beside it, whole, in a window of %i by %i', async (width, height) => {
      await open(width, {}, height)
      const inPlace = async () => {
        await page.waitForSelector('[data-slot="popover-content"]')
        const box = await boxOf(page, '[data-slot="popover-content"]')
        expect(box.right).toBeLessThanOrEqual((await boxOf(page, COLUMN)).left)
        expect(box.right).toBeGreaterThan((await boxOf(page, COLUMN)).left - 30)
        expect(box.left).toBeGreaterThanOrEqual(0)
        expect(box.top).toBeGreaterThanOrEqual(0)
        expect(box.bottom).toBeLessThanOrEqual(height)
        await pressEsc('[data-slot="popover-content"]')
      }
      await pickFrame()
      await page.locator(`${COLUMN} [data-testid="code-link"] button`).click()
      await inPlace()
      await PICKS.element()
      for (const token of (await page.$$(TOKENS)).slice(0, 4)) {
        await token.evaluate((el) => el.scrollIntoView({ block: 'center' }))
        await token.hover()
        await token.click()
        await inPlace()
      }
    })
  })

  describe('with what else is on the canvas', () => {
    /** What enters or moves has done so; what goes round for ever does not count. */
    const still = async () => {
      await nextFrames(page)
      await page.evaluate(() =>
        Promise.allSettled(
          document
            .getAnimations()
            .filter((one) => Number.isFinite(one.effect?.getComputedTiming().endTime ?? Infinity))
            .map((one) => one.finished),
        ).then(() => {}),
      )
    }
    /** Where the two columns end, for what must stay between them. */
    const between = async (selector: string, what: string) => {
      const [left, right] = [await boxOf(page, LEFT), await boxOf(page, COLUMN)]
      const box = await boxOf(page, selector)
      expect(box.right - box.left, what).toBeGreaterThan(20)
      expect(box.left, what).toBeGreaterThanOrEqual(left.right)
      expect(box.right, what).toBeLessThanOrEqual(right.left)
    }
    const SIZES = WIDTHS.map(([name, width, storage]) => [name, width, storage] as const)

    it.each(SIZES)('%s at %i, the timeline and Memory stay between the columns', async (_name, width, storage) => {
      await open(width, storage)
      await PICKS.frame()
      await shows('frame')
      await head.set({
        proposals: [{ id: 'm', canvasId: 'c', status: 'pending', text: 'Use green', at: 1 }],
        decisions: [
          { id: 'd', canvasId: 'c', text: 'Every button of the app is green '.repeat(4), at: Date.now() + 5_000 },
        ],
      })
      await page.click('[data-canvas-title] [aria-haspopup="menu"]')
      for (const name of ['View', 'Motion'])
        await page.locator(`::-p-xpath(//*[starts-with(@role,"menuitem")][starts-with(.,"${name}")])`).click()
      await page.waitForSelector('[data-slot="motion-timeline"]')
      expect(await shown()).toBe('frame')
      /* what holds them moves to its place in a moment */
      await still()
      for (const one of [
        '[data-slot="motion-timeline"]',
        '::-p-xpath(//button[contains(.,"Memory suggestion")]/..)',
        '::-p-xpath(//button[contains(.,"Saved to Memory")])',
      ])
        await between(one, one)
    })

    it.each(SIZES)('%s at %i, the notices and the card of a new version too', async (name, width, storage) => {
      await page.evaluateOnNewDocument(() => {
        const heard: ((event: unknown) => void)[] = []
        Object.assign(window, {
          __DOOP_UPDATE_CARD__: true,
          __TAURI__: {
            event: {
              listen: (event: string, handler: (event: unknown) => void) => {
                if (event.includes('update')) heard.push(handler)
                return Promise.resolve(() => {})
              },
            },
            core: { invoke: () => Promise.resolve(null) },
          },
          offerUpdate: () => heard.forEach((handler) => handler({ payload: { version: '9.9.9', current: '9.9.8' } })),
        })
      })
      await open(width, storage)
      await page.evaluate('window.offerUpdate()')
      const CARD = 'section[aria-labelledby="update-card-title"]'
      await page.waitForSelector(CARD)
      for (const text of ['Saved', 'Could not save the background of the page, '.repeat(5)]) {
        await head.set({ notice: { text, at: Date.now(), busy: false } })
        await still()
        await between('[data-slot=toast]', `${name}, ${text}`)
        await between(CARD, name)
      }
      /* back at the edge of the window when it is folded */
      await page.click(FOLD)
      await expect.poll(async () => Math.round(width - (await boxOf(page, '[data-slot=toast]')).right)).toBe(24)
      expect(Math.round(width - (await boxOf(page, CARD)).right)).toBe(24)
    })

    const RUN = (id: string, state: Run['state'], patch: Partial<Run> = {}): Run => ({
      ...{ id, canvasId: 'c', kind: 'task', agent: 'Claude Code', owner: { name: 'Tester' }, state, taskId: id },
      ...{ title: 'Make the landing page warmer and keep one call to action for the people who come from a search' },
      ...{
        frameIds: ['one'],
        attempt: 1,
        tokensIn: 0,
        tokensOut: 0,
        createdAt: Date.now(),
        startedAt: Date.now() - 65e3,
      },
      ...(state === 'failed' ? { endedAt: Date.now() } : {}),
      ...patch,
    })
    const ago = (ms: number) => ({ startedAt: Date.now() - ms })
    /** What a card can have to say at its longest, two cards at a time. */
    const CARDS = (): Run[][] => [
      [RUN('queued', 'queued'), RUN('left', 'queued', { route: { to: 'outside' } })],
      [
        RUN('running', 'running', ago(5 * 3_600_000)),
        RUN('step', 'running', { ...ago(5 * 3_600_000), progress: { index: 10, total: 12, label: 'The footer' } }),
      ],
      [RUN('now', 'needs_input', ago(0)), RUN('minutes', 'needs_input', ago(59.5 * 60_000))],
      [RUN('planned', 'needs_input', ago(0)), RUN('needs_review', 'needs_review')],
      /* the last ones: they keep their card a while */
      [
        RUN('failed', 'failed', ago(5 * 3_600_000)),
        RUN('stopped', 'stopped', { ...ago(5 * 3_600_000), endedAt: Date.now() }),
      ],
    ]
    it.each(
      ['en', 'pt-BR'].flatMap((locale) =>
        SIZES.flatMap(([name, width, storage]) => [{ locale, name, width, storage }]),
      ),
    )(
      'in $locale, $name at $width, a card keeps its state and its button whole',
      async ({ locale, width, storage }) => {
        await open(width, { ...storage, 'doop-locale': locale })
        await PICKS.frame()
        await shows('frame')
        await head.set({
          runEvents: { planned: [{ id: 1, runId: 'planned', at: 1, type: 'plan', payload: { status: 'proposed' } }] },
        })
        for (const runs of CARDS()) {
          /* a run that was over before one looked has no card */
          await head.set({
            runs: runs.map((run) => ({ ...run, state: run.state === 'queued' ? 'queued' : 'running' })),
          })
          await head.set({ runs })
          for (const { id: state } of runs) {
            const card = `[data-run-id="${state}"]`
            await page.waitForSelector(card)
            await between(card, `${state} ${width}`)
            const parts = await page.$eval(card, (el) => {
              /* its own words, not those for a screen reader before them */
              const whole = (one: Element) => {
                const words = document.createRange()
                words.selectNode(one.lastChild!)
                const [box, inside] = [one.getBoundingClientRect(), words.getBoundingClientRect()]
                const edge = el.getBoundingClientRect()
                return inside.width > 0 && inside.right <= box.right + 0.5 && box.right <= edge.right
              }
              /* the space between the dot and the state, which a class can take away */
              const said = el.querySelector('[data-run-card-state]')?.firstChild
              const space = document.createRange()
              if (said) {
                space.setStart(said, 0)
                space.setEnd(said, 1)
              }
              /* the time is whole on the line, or it is not there: only when the state leaves it no room */
              const line = el.querySelector('[data-run-card-meta]')!.getBoundingClientRect()
              const time = el.querySelector('[data-run-card-time]')?.getBoundingClientRect()
              const needs = (time?.width ?? 0) + (el.querySelector('[data-run-card-state]')?.scrollWidth ?? 0)
              return {
                time: !time || (time.top < line.bottom - 4 ? time.right <= line.right + 0.5 : needs > line.width - 24),
                action: whole(el.querySelector('[data-run-card-action]')!),
                apart: !said || space.getBoundingClientRect().width > 1,
                state: whole(el.querySelector('[data-run-card-state], [data-run-card-meta] > :first-child')!),
                title: el.querySelector('[data-run-card-title]')!.getBoundingClientRect().width > 40,
              }
            })
            expect(parts, `${state} at ${width} in ${locale}`).toEqual({
              time: true,
              action: true,
              apart: true,
              state: true,
              title: true,
            })
          }
        }
      },
    )

    it('keeps what is typed when Mark takes the click', async () => {
      await open()
      await PICKS.element()
      await page.keyboard.press('m')
      const width = `${COLUMN} input[aria-label="Width"]`
      await page.click(width, { count: 3 })
      await page.keyboard.type('123')
      await letGo()
      await expect.poll(() => JSON.stringify(saved), { timeout: 5_000 }).toContain('width: 123px')
    })

    it('leaves the find bar in the middle of the window', async () => {
      await open()
      await pickFrame()
      await shows('frame')
      const mod = await page.evaluate(() => (/mac/i.test(navigator.platform) ? 'Meta' : 'Control'))
      await page.keyboard.down(mod)
      await page.keyboard.press('f')
      await page.keyboard.up(mod)
      const find = '[role="search"][aria-label]'
      await page.waitForSelector(find)
      const box = await boxOf(page, find)
      expect((box.left + box.right) / 2).toBeCloseTo(720, 0)
    })

    it.each([900, 390])('is not there at %ipx: a frame has its sheet, with a cross', async (width) => {
      await open(width)
      await head.set({ viewport: { x: 60, y: 200, zoom: 0.36 } })
      await pickFrame()
      await page.waitForSelector('[role="dialog"] [aria-label="Frame name"]')
      expect(await shown()).toBeUndefined()
      await page.click('[role="dialog"] [aria-label="Close"]')
      await expect.poll(() => state('selectedIds')).toEqual([])
    })
  })
})
