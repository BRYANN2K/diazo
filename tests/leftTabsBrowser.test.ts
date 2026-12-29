import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { KeyInput, Page } from 'puppeteer-core'
import type { CanvasPageInfo } from '../shared/types'
import { findBrowserPath } from '../server/screenshot'
import { fixtureUrl, nextFrames, pagePerTest } from './browser'
import { canvasFrame, prepareCanvasPage, showCanvasPage } from './canvasPageFixture'
import { openSettings } from './doors'
import { EditorRig, type EditorPerson } from './editorRig'
import { RunBoard } from './runRig'

/* The tabs of the left column (docs/design/interface.md, "The editor"): the
   pages and the layers in one, the components, the tokens and the libraries in
   the other. */

const COLUMN = '[data-layers-panel]'
const YELLOW = 'rgb(255, 255, 45)'
const CLEAR = 'rgba(0, 0, 0, 0)'
const TREE = `${COLUMN} [role="tree"]`
const PAGES = `${COLUMN} [data-testid="pages-list"]`
const SEARCH = `${COLUMN} input[aria-label="Search layers"]`
const HTML =
  '<body><main data-doop-id="m"><section data-doop-id="s"><h1 data-doop-id="h">Title</h1></section></main></body>'

const FRAMES = ['One', 'Two', 'Three'].map((name, i) => ({
  ...canvasFrame({ id: name.toLowerCase(), name, x: i * 500, y: 0, width: 400, height: 300 }),
  html: HTML,
}))
const manyFrames = (count: number) =>
  Array.from({ length: count }, (_, i) =>
    canvasFrame({
      id: `f${i}`,
      name: `Frame ${i}`,
      x: (i % 20) * 500,
      y: Math.floor(i / 20) * 400,
      width: 400,
      height: 300,
    }),
  )
const manyPages = (count: number): CanvasPageInfo[] =>
  Array.from({ length: count }, (_, i) => ({ id: `c:page${i + 1}`, name: `Page ${i + 1}` }))

const tab = (name: string) => `::-p-xpath(//*[@data-layers-panel]//*[@role="tab"][.="${name}"])`

async function press(page: Page, key: KeyInput, ...held: KeyInput[]) {
  for (const one of held) await page.keyboard.down(one)
  await page.keyboard.press(key)
  for (const one of held) await page.keyboard.up(one)
  await nextFrames(page)
}

/** Every tab of the column with whether it is the open one. */
const tabs = (page: Page) =>
  page.$$eval(`${COLUMN} [role="tab"]`, (all) =>
    all.map((one) => `${one.textContent}${one.getAttribute('aria-selected') === 'true' ? ' (open)' : ''}`),
  )
const boxOf = (page: Page, selector: string) =>
  page.$eval(selector, (el) => {
    const { left, top, right, bottom } = el.getBoundingClientRect()
    return { left, top, right, bottom }
  })
/** Where the words of a row or a tab start, in the window. */
const wordsAt = (page: Page, selector: string) =>
  page.$eval(selector, (el) => {
    const texts = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    const range = document.createRange()
    range.selectNodeContents(texts.nextNode()!)
    return Math.round(range.getBoundingClientRect().left)
  })

describe.skipIf(!findBrowserPath())('the tabs of the left column', { timeout: 30_000 }, () => {
  const pages = pagePerTest()
  let page: Page

  beforeEach(async () => {
    page = await pages.open()
    page.setDefaultTimeout(10_000)
  })

  async function open({
    width = 1440,
    height = 900,
    touch = false,
    storage = {} as Record<string, string>,
    frames = FRAMES,
    pageCount = 3,
    canvas = {},
  } = {}) {
    await page.setViewport({ width, height, hasTouch: touch })
    await prepareCanvasPage(page)
    await page.goto(fixtureUrl('canvasPage.html'))
    await page.evaluate((storage) => {
      localStorage.clear()
      for (const [key, value] of Object.entries(storage)) localStorage.setItem(key, value)
    }, storage)
    await show(frames, pageCount, canvas)
  }
  /** The canvas page again, on what this browser has saved. */
  async function show(frames = FRAMES, pageCount = 3, canvas = {}) {
    await showCanvasPage(page, frames, '', 'stored')
    await set({
      connected: true,
      canvas: { id: 'c', name: 'Kit', frames, role: 'edit', pages: manyPages(pageCount), ...canvas },
      activePageId: 'c:page1',
    })
  }
  async function set(state: Record<string, unknown>) {
    await page.evaluate((state) => window.canvasPageHarness.set(state as never), state)
    await nextFrames(page)
  }
  async function pick(id: string) {
    await set({ selectedId: id, selectedIds: [id], selectedElement: null })
  }
  const pickedRow = () =>
    page.$$eval(`[role="treeitem"][aria-selected="true"]`, (rows) =>
      rows.map((row) => row.getAttribute('data-row-key')),
    )
  const places = () => page.evaluate(() => window.canvasPageHarness.frames().map(({ id, x, y }) => ({ id, x, y })))
  const choose = async (name: string) => {
    await (await page.waitForSelector(tab(name)))!.click()
    await page.waitForSelector(tab(name).replace('][.=', '][@aria-selected="true"][.='))
    await nextFrames(page)
  }
  const hidden = (selector: string) => page.$eval(selector, (el) => !el.checkVisibility())

  it('are two, Layers first, 28px under the head, the open one on a fill', async () => {
    await open()
    expect(await tabs(page)).toEqual(['Layers (open)', 'Assets'])
    expect(
      await page.$$eval(`${COLUMN} [role="tablist"]`, (all) => all.map((el) => el.getAttribute('aria-label'))),
    ).toEqual(['Left column'])
    expect(await boxOf(page, tab('Layers'))).toMatchObject({ left: 10, top: 48, bottom: 76 })
    expect(await boxOf(page, tab('Assets'))).toMatchObject({ top: 48, bottom: 76 })
    const under = (name: string) =>
      page.$eval(tab(name), (el) => {
        const box = el.getBoundingClientRect()
        return [...el.parentElement!.querySelectorAll('*')].some((other) => {
          const { left, right } = other.getBoundingClientRect()
          const filled = !/, 0\)$|transparent/.test(getComputedStyle(other).backgroundColor)
          return filled && Math.abs(left - box.left) < 1 && Math.abs(right - box.right) < 1
        })
      })
    await expect.poll(() => under('Layers')).toBe(true)
    expect(await under('Assets')).toBe(false)
    /* the menu of views is a phone's */
    expect(await page.$('[data-layers-view]')).toBeNull()
  })

  it('open on the one used last in this browser, and Assets on its own part', async () => {
    await open()
    await choose('Assets')
    expect(await tabs(page)).toEqual(['Layers', 'Assets (open)', 'Components (open)', 'Tokens'])
    await choose('Tokens')
    await show()
    expect(await tabs(page)).toEqual(['Layers', 'Assets (open)', 'Components', 'Tokens (open)'])
    await choose('Layers')
    await show()
    expect(await tabs(page)).toEqual(['Layers (open)', 'Assets'])
    await choose('Assets')
    expect(await tabs(page)).toEqual(['Layers', 'Assets (open)', 'Components', 'Tokens (open)'])
  })

  it('change with the arrows, Home and End, which leave the canvas alone', async () => {
    await open()
    await pick('two')
    const before = await places()
    await page.focus(tab('Layers'))
    await press(page, 'ArrowRight')
    expect(await tabs(page)).toEqual(['Layers', 'Assets (open)', 'Components (open)', 'Tokens'])
    for (const key of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'] as const)
      await press(page, key)
    expect((await tabs(page)).slice(0, 2)).toEqual(['Layers', 'Assets (open)'])
    await press(page, 'ArrowRight', 'Shift')

    /* the parts of Assets the same */
    await page.focus(tab('Components'))
    await press(page, 'ArrowRight')
    expect(await tabs(page)).toEqual(['Layers', 'Assets (open)', 'Components', 'Tokens (open)'])
    await press(page, 'ArrowDown')
    await press(page, 'ArrowLeft', 'Shift')
    await press(page, 'Home')
    expect(await tabs(page)).toEqual(['Layers', 'Assets (open)', 'Components (open)', 'Tokens'])
    expect(await places()).toEqual(before)
    expect(await page.evaluate(() => document.activeElement?.textContent)).toBe('Components')
  })

  it('have the pages, then the layers, in Layers; each name starts where the last one does', async () => {
    await open()
    await pick('one')
    const order = await page.evaluate((column) => {
      const top = (el: Element | null | undefined) => el!.getBoundingClientRect().top
      const panel = document.querySelector(column)!
      const button = (name: string) => panel.querySelector(`button[aria-label="${name}"]`)
      return [
        ['pages', top(panel.querySelector('[data-pages-section]'))],
        ['open page', top(panel.querySelector('[aria-current="page"]'))],
        ['new frame', top(button('New frame'))],
        ['search', top(panel.querySelector('input[aria-label="Search layers"]'))],
        ['tree', top(panel.querySelector('[role="tree"]'))],
      ] as [string, number][]
    }, COLUMN)
    expect(order.map(([, at]) => at)).toEqual(order.map(([, at]) => at).sort((a, b) => a - b))
    for (const name of ['Add page', 'New frame', 'Collapse all'])
      expect(await hidden(`${COLUMN} button[aria-label="${name}"]`), name).toBe(false)

    /* the row of the open page: a fill, and the yellow square at its end */
    const rows = await page.$$eval(
      `${PAGES} [data-page-id]`,
      (all, yellow) => {
        return all.map((row) => {
          const box = row.getBoundingClientRect()
          const square = [...row.querySelectorAll('*')].find((el) => getComputedStyle(el).backgroundColor === yellow)
          const at = square?.getBoundingClientRect()
          return {
            height: box.height,
            fill: getComputedStyle(row).backgroundColor,
            square: at ? [Math.round(at.width), Math.round(box.right - at.right)] : null,
          }
        })
      },
      YELLOW,
    )
    expect(rows).toHaveLength(3)
    expect(rows[0]).toMatchObject({ height: 28, square: [10, 8] })
    expect(rows[0]!.fill).not.toBe(CLEAR)
    expect(rows.slice(1)).toEqual([
      { height: 28, fill: CLEAR, square: null },
      { height: 28, fill: CLEAR, square: null },
    ])

    /* 34px from the window for a page and a frame, 14px more for each level */
    const row = (key: string) => `[data-row-key="${key}"]`
    const inner = await page.$$eval('[data-row-key^="one|"]', (all) =>
      all.map((el) => el.getAttribute('data-row-key')!),
    )
    expect(await wordsAt(page, `${PAGES} [aria-current="page"]`)).toBe(34)
    expect(await wordsAt(page, row('one'))).toBe(34)
    expect(await wordsAt(page, row(inner[0]!))).toBe(48)
    expect((await boxOf(page, row('two'))).bottom - (await boxOf(page, row('two'))).top).toBe(28)
    /* a caret and a name: what a layer is stays said in its settings */
    expect(await page.$$eval(`${row(inner[0]!)} [data-icon]`, (all) => all.length)).toBe(1)
  })

  describe('with the focus on a page', () => {
    async function onPage() {
      await open()
      await pick('two')
      await page.focus(`${PAGES} [aria-current="page"]`)
    }
    const focused = () => page.evaluate(() => document.activeElement?.textContent)

    it('keeps ⌫, Delete and the arrows in the list', async () => {
      await onPage()
      const before = await places()
      await page.evaluate(() => {
        const seen: string[] = []
        Object.assign(window, { seen })
        window.addEventListener('keydown', (e) => seen.push(e.key), false)
        document.addEventListener('keydown', (e) => Object.assign(window, { last: e }), true)
      })
      const claimed = () => page.evaluate(() => (window as unknown as { last: KeyboardEvent }).last.defaultPrevented)
      for (const held of [[], ['Shift'], ['Alt'], ['Meta']] as KeyInput[][])
        for (const key of ['Backspace', 'Delete'] as const) {
          await press(page, key, ...held)
          expect(await claimed(), `${held.join()} ${key}`).toBe(true)
        }
      for (const held of [[], ['Shift'], ['Alt'], ['Shift', 'Alt']] as KeyInput[][])
        for (const key of ['ArrowLeft', 'ArrowRight'] as const) await press(page, key, ...held)
      expect(await focused()).toBe('Page 1')
      await press(page, 'ArrowDown')
      expect(await focused()).toBe('Page 2')
      await press(page, 'ArrowUp')
      await press(page, 'ArrowUp')
      expect(await focused()).toBe('Page 1')
      expect(await places()).toEqual(before)
      expect(await pickedRow()).toEqual(['two'])
      const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen)
      expect(seen.filter((key) => /^Arrow|Backspace|Delete/.test(key))).toEqual([])
    })

    it('gives the canvas ⌫ too, once the mouse has picked a frame there', async () => {
      await onPage()
      const deleted: string[] = []
      page.on('request', (request) => {
        if (request.method() === 'DELETE') deleted.push(new URL(request.url()).pathname)
      })
      await page.click(`${PAGES} [aria-current="page"]`)
      await press(page, 'Backspace')
      const { left, bottom } = await boxOf(page, '::-p-xpath(//*[@data-frame-name][.="Two"])')
      await page.mouse.click(left + 20, bottom + 60)
      await expect.poll(pickedRow).toEqual(['two'])
      expect(deleted).toEqual([])
      await press(page, 'Backspace')
      await expect.poll(() => deleted).toEqual(['/api/frames/two'])
    })

    it('gives the canvas every other key', async () => {
      await onPage()
      await press(page, 'r')
      expect(await page.$eval('button[aria-label="Rectangle"]', (el) => el.getAttribute('aria-pressed'))).toBe('true')
      await press(page, 'v')
      expect(await pickedRow()).toEqual(['two'])
      await press(page, 'Escape')
      expect(await pickedRow()).toEqual([])
      expect(await focused()).toBe('Page 1')
      /* the canvas's own "/" asks the agent; the one of the layers searches them */
      await press(page, '/')
      expect(await page.$eval(SEARCH, (el) => el === document.activeElement)).toBe(false)
      await page.waitForFunction(() => document.activeElement?.tagName === 'TEXTAREA')
      await page.focus(TREE)
      await press(page, '/')
      expect(await page.$eval(SEARCH, (el) => el === document.activeElement)).toBe(true)
      await page.focus(`${PAGES} [aria-current="page"]`)
      await press(page, 'l')
      expect(await page.$(COLUMN)).toBeNull()
    })

    it('puts a name back on Esc, and gives the row the keyboard again', async () => {
      await onPage()
      await openSettings(page)
      await page.click(`${PAGES} [data-page-id="c:page1"] > button`, { count: 2 })
      await page.waitForSelector('input[aria-label="Page name"]')
      await page.keyboard.type('Else')
      await press(page, 'Escape')
      expect(await focused()).toBe('Page 1')
      /* the click before the name showed the settings of the page; Esc ends the name alone */
      expect(await page.$('[data-right-column="page"]')).not.toBeNull()
    })

    it('lets go of nothing on Esc in a name asked for from the menu', async () => {
      await onPage()
      await page.click(`${PAGES} [aria-current="page"]`, { button: 'right' })
      await page.locator('::-p-xpath(//*[@role="menuitem"][contains(.,"Rename")])').click()
      await page.waitForSelector('input[aria-label="Page name"]')
      await page.keyboard.type('Else')
      await press(page, 'Escape')
      expect(await focused()).toBe('Page 1')
      expect(await pickedRow()).toEqual(['two'])
    })

    it('closes the menu of a page alone on Esc, and deletes nothing from it', async () => {
      await onPage()
      await page.click(`${PAGES} [aria-current="page"]`, { button: 'right' })
      await page.waitForSelector('[role="menuitem"]')
      await press(page, 'Backspace')
      await press(page, 'Escape')
      await page.waitForSelector('[role="menuitem"]', { hidden: true })
      expect(await pickedRow()).toEqual(['two'])
      expect(await places()).toHaveLength(3)
    })
  })

  it.each(['Components', 'Tokens'])('close with L from %s too, but not while one types there', async (part) => {
    await open()
    await choose('Assets')
    await choose(part)
    await page.focus(tab(part))
    await press(page, 'l')
    expect(await page.$(COLUMN)).toBeNull()
    await press(page, 'l')
    expect(await tabs(page)).toContain(`${part} (open)`)
    if (part !== 'Components') return
    const field = `${COLUMN} input[placeholder="Search components"]`
    await page.click(field)
    await press(page, 'l')
    expect(await page.$eval(field, (el) => (el as HTMLInputElement).value)).toBe('l')
  })

  it('leave Esc and ⌫ to the menu of the new token', async () => {
    await open({ storage: { 'doop:left-tab': 'assets', 'doop:assets-part': 'tokens' } })
    await pick('two')
    await page.click(`${COLUMN} button[aria-label="New token"]`)
    await page.waitForSelector('[role="menuitem"]')
    await press(page, 'Backspace')
    await press(page, 'Escape')
    await page.waitForSelector('[role="menuitem"]', { hidden: true })
    await choose('Layers')
    expect(await pickedRow()).toEqual(['two'])
  })

  describe('share the room', () => {
    it.each([
      [1, 900],
      [12, 900],
      [12, 600],
      [600, 600],
    ])('between %i pages and 300 frames, in a window %ipx high', async (pageCount, height) => {
      await open({ height, pageCount, frames: manyFrames(300) })
      const strip = await boxOf(page, tab('Layers'))
      const pagesBox = await boxOf(page, PAGES)
      const tree = await boxOf(page, TREE)
      /* each list has rows in view, one over the other, and ends in the column */
      const rowsSeen = (box: { top: number; bottom: number }) => Math.floor((box.bottom - box.top) / 28)
      expect(rowsSeen(pagesBox)).toBeGreaterThanOrEqual(Math.min(pageCount, 4))
      expect(rowsSeen(tree)).toBeGreaterThanOrEqual(6)
      expect(tree.top).toBeGreaterThan(pagesBox.bottom)
      expect(tree.bottom).toBeLessThanOrEqual(height)

      /* the wheel moves one list, and never the tabs */
      const scrolls = () =>
        page.evaluate((a, b) => [a, b].map((one) => document.querySelector(one)!.scrollTop), PAGES, TREE)
      await page.mouse.move(140, tree.top + 60)
      await page.mouse.wheel({ deltaY: 900 })
      await expect.poll(async () => (await scrolls())[1]).toBeGreaterThan(500)
      expect((await scrolls())[0]).toBe(0)
      if (pageCount > 1) {
        await page.mouse.move(140, pagesBox.top + 40)
        await page.mouse.wheel({ deltaY: 100 })
        await expect.poll(async () => (await scrolls())[0]).toBeGreaterThan(20)
      }
      expect(await boxOf(page, tab('Layers'))).toEqual(strip)

      /* a picked frame comes into view, and the pages do not move */
      const [pagesAt] = await scrolls()
      await pick('f0')
      const row = await boxOf(page, '[data-row-key="f0"]')
      expect(row.top).toBeGreaterThanOrEqual(tree.top - 1)
      expect(row.bottom).toBeLessThanOrEqual(tree.bottom + 1)
      expect((await scrolls())[0]).toBe(pagesAt)
      expect(await boxOf(page, TREE)).toEqual(tree)
    })

    it('with a filter past a hundred pages, and few rows drawn', async () => {
      await open({ pageCount: 600 })
      const drawn = () => page.$$eval(`${PAGES} [data-page-id]`, (all) => all.map((one) => one.textContent))
      expect((await drawn()).length).toBeLessThan(60)
      await set({ activePageId: 'c:page437' })
      await page.waitForSelector(`${PAGES} [data-page-id="c:page437"]`)
      const row = await boxOf(page, `${PAGES} [data-page-id="c:page437"]`)
      const list = await boxOf(page, PAGES)
      expect(row.top).toBeGreaterThanOrEqual(list.top - 1)
      expect(row.bottom).toBeLessThanOrEqual(list.bottom + 1)
      await page.click(`${COLUMN} input[aria-label="Filter pages"]`)
      await page.keyboard.type('Page 59')
      await expect.poll(async () => (await drawn()).length).toBe(11)
    })
  })

  it('come back as they were left: open rows, scroll and search', async () => {
    await open({ frames: [...manyFrames(80), ...FRAMES], height: 700 })
    await page.click('[data-row-key="three"] [data-icon]')
    await page.waitForSelector('[data-row-key^="three|"]')
    await page.$eval(TREE, (el) => el.scrollTo(0, 420))
    await choose('Assets')
    expect(await hidden(TREE)).toBe(true)
    await choose('Layers')
    expect(await page.$eval(TREE, (el) => el.scrollTop)).toBe(420)
    expect(await page.$('[data-row-key^="three|"]')).not.toBeNull()

    /* what was picked meanwhile is in view */
    await choose('Assets')
    await pick('f0')
    await choose('Layers')
    const row = await boxOf(page, '[data-row-key="f0"]')
    const tree = await boxOf(page, TREE)
    expect(row.top).toBeGreaterThanOrEqual(tree.top - 1)
    expect(row.bottom).toBeLessThanOrEqual(tree.bottom + 1)

    await page.click(SEARCH)
    await page.keyboard.type('Two')
    await choose('Assets')
    await choose('Layers')
    expect(await page.$eval(SEARCH, (el) => (el as HTMLInputElement).value)).toBe('Two')
  })

  describe.each([900, 390])('in a window of %ipx', (width) => {
    it('are not there: the sheet keeps its menu of views, and its pages at the foot', async () => {
      await open({ width, storage: { 'doop:left-tab': 'assets', 'doop:assets-part': 'tokens' } })
      await press(page, 'l')
      await page.waitForSelector(`[role="dialog"] ${COLUMN}`)
      /* it opens on Layers after a reload, whatever tab is remembered */
      expect(await page.$eval('[data-layers-view]', (el) => el.textContent)).toBe('Layers')
      expect(await page.$(`${COLUMN} [role="tab"]`)).toBeNull()
      expect(await page.$(`${COLUMN} [data-testid="pages-foot"]`)).not.toBeNull()
      await page.locator('[data-layers-view]').click()
      await page.waitForSelector('[role="menuitemradio"]')
      expect(await page.$$eval('[role="menuitemradio"]', (all) => all.map((one) => one.textContent))).toEqual([
        'Layers',
        'Components',
        'Variables',
      ])
    })
  })

  it('keep a row where it is when it is clicked, at the foot of the list too', async () => {
    /* with layers inside, which a pick made on the canvas brings into view */
    await open({ frames: manyFrames(60).map((frame) => ({ ...frame, html: HTML })) })
    await page.$eval(TREE, (el) => void (el.scrollTop = 200))
    await nextFrames(page)
    const { bottom } = await boxOf(page, TREE)
    const id = await page.$$eval(
      `${TREE} [role="treeitem"]`,
      (rows, bottom) =>
        rows
          .filter((row) => row.getBoundingClientRect().bottom <= bottom)
          .at(-1)!
          .getAttribute('data-row-key')!,
      bottom,
    )
    const before = await boxOf(page, `[data-row-key="${id}"]`)
    await page.mouse.click(before.left + 60, before.top + 14)
    await nextFrames(page)
    expect(await pickedRow()).toEqual([id])
    expect(await boxOf(page, `[data-row-key="${id}"]`)).toEqual(before)
  })

  describe('in the sheet of a phone', () => {
    const topOf = (id: string) =>
      page.$eval(`[data-row-key="${id}"]`, (el) => Math.round(el.getBoundingClientRect().top))
    const scrollTo = async (top: number) => {
      await page.$eval(TREE, (el, top) => void (el.scrollTop = top), top)
      await nextFrames(page)
    }
    /** Touches the row of a frame that lies in view: how far the row went. */
    async function touchRow(id: string) {
      const before = await topOf(id)
      await page.touchscreen.tap(140, before + 20)
      await page.waitForSelector(`[data-row-key="${id}"][aria-selected="true"]`)
      await nextFrames(page)
      return (await topOf(id)) - before
    }

    it('a row that is touched stays under the finger', async () => {
      await open({ width: 390, height: 844, touch: true, frames: manyFrames(40) })
      await press(page, 'l')
      await page.waitForSelector(`[role="dialog"] ${TREE}`)
      await page.waitForFunction(() => document.getAnimations().every((one) => one.playState !== 'running'))
      const list = await boxOf(page, TREE)
      /** the frame whose row is nearest to a part of the way down the list */
      const rowAt = (share: number) =>
        page.evaluate(
          (y) => {
            const away = (el: Element) => Math.abs(el.getBoundingClientRect().top + 20 - y)
            return [...document.querySelectorAll('[role="treeitem"][data-row-key]')]
              .filter((el) => !el.getAttribute('data-row-key')!.includes('|'))
              .sort((a, b) => away(a) - away(b))[0]!
              .getAttribute('data-row-key')!
          },
          list.top + (list.bottom - list.top) * share,
        )
      const went: Record<string, number> = {}
      await scrollTo(300)
      went['in the middle'] = await touchRow(await rowAt(0.5))
      went['lower, under the open one'] = await touchRow(await rowAt(0.8))
      await scrollTo(500)
      went['at the foot'] = await touchRow(await rowAt(0.93))
      await scrollTo(0)
      went['second, with the list at its top'] = await touchRow(await rowAt(0.12))
      await scrollTo(0)
      went['lower, with the list at its top'] = await touchRow(await rowAt(0.7))
      await scrollTo(1e6)
      went['last'] = await touchRow('f0')
      expect(went).toEqual(Object.fromEntries(Object.keys(went).map((where) => [where, 0])))
    })
  })

  it('keep their place when the window gets narrow and wide again', async () => {
    await open()
    await choose('Assets')
    await choose('Tokens')
    await page.setViewport({ width: 390, height: 844 })
    await page.waitForSelector(COLUMN, { hidden: true })
    await press(page, 'l')
    await page.waitForSelector('[data-layers-view]')
    expect(await page.$eval('[data-layers-view]', (el) => el.textContent)).toBe('Variables')
    await press(page, 'Escape')
    await page.setViewport({ width: 1440, height: 900 })
    await page.waitForSelector(tab('Assets'))
    expect(await tabs(page)).toEqual(['Layers', 'Assets (open)', 'Components', 'Tokens (open)'])
  })

  it('fit the narrowest column in Portuguese, with room to spare', async () => {
    await open({
      storage: { 'doop-locale': 'pt-BR', 'doop:canvas-panel-widths': '{"layers":264}' },
      canvas: { library: {} },
    })
    await choose('Recursos')
    expect(await tabs(page)).toEqual(['Camadas', 'Recursos (open)', 'Componentes (open)', 'Tokens', 'Bibliotecas'])
    const right = Math.max(
      ...(await page.$$eval(`${COLUMN} [role="tab"]`, (all) => all.map((one) => one.getBoundingClientRect().right))),
    )
    const column = await boxOf(page, COLUMN)
    expect(column.right).toBe(264)
    expect(right).toBeLessThanOrEqual(column.right - 10)
    expect((await boxOf(page, tab('Recursos'))).right + 80 + 4).toBeLessThanOrEqual(column.right - 10)
  })
})

/* who has what, over the real server */
describe.skipIf(!findBrowserPath())('the tabs of the left column and who looks', { timeout: 60_000 }, () => {
  let rig: EditorRig
  let maya: EditorPerson
  let board: RunBoard

  beforeAll(async () => {
    rig = await EditorRig.start()
    maya = await rig.signUp('maya-tabs@test.dev', 'Maya Olsen')
    board = await RunBoard.open(maya.client, 'Shared')
    await board.addFrame('Pricing')
    await maya.client.patch(`/api/canvases/${board.canvasId}`, { linkAccess: 'view' })
  }, 120_000)
  afterEach(() => rig?.closePages())
  afterAll(() => rig?.stop())

  const open = async (page: Page, name: string) => (await page.waitForSelector(tab(name)))!.click()
  const offers = (page: Page) =>
    page.$$eval(`${COLUMN} button[aria-label]`, (all) => all.map((one) => one.getAttribute('aria-label')))

  it('gives a guest both, to look at, and never asks for their libraries', async () => {
    const guest = await rig.guest()
    const page = await guest.open(board.canvasId)
    const asked: string[] = []
    page.on('request', (request) => asked.push(new URL(request.url()).pathname))
    await page.reload()
    await page.waitForSelector('[role="treeitem"]')
    expect(await tabs(page)).toEqual(['Layers (open)', 'Assets'])
    expect(await offers(page)).toEqual(['About this canvas', 'Collapse all'])
    /* no menu on a page or a frame, and no name to type */
    await page.click('[aria-current="page"]', { button: 'right' })
    await page.click('[aria-current="page"]', { count: 2 })
    await page.click('[role="treeitem"]', { count: 2 })
    expect(await page.$('[role="menu"], input[aria-label="Page name"], [role="treeitem"] input')).toBeNull()
    await open(page, 'Assets')
    await page.waitForSelector(tab('Tokens'))
    await new Promise((done) => setTimeout(done, 500))
    expect(await tabs(page)).toEqual(['Layers', 'Assets (open)', 'Components (open)', 'Tokens'])
    expect(asked.filter((path) => path.startsWith('/api/libraries'))).toEqual([])
  })

  it('shows Libraries once there is one, after the two others, which do not move', async () => {
    const page = await maya.open(board.canvasId)
    await open(page, 'Assets')
    await page.waitForSelector(tab('Tokens'))
    await new Promise((done) => setTimeout(done, 500))
    expect(await tabs(page)).toEqual(['Layers', 'Assets (open)', 'Components (open)', 'Tokens'])
    const before = [await boxOf(page, tab('Components')), await boxOf(page, tab('Tokens'))]

    const kit = await RunBoard.open(maya.client, 'Kit')
    await kit.addFrame('cp.button — Button')
    expect((await maya.client.post('/api/libraries', { canvasId: kit.canvasId, preset: 'sheets' })).status).toBe(201)
    await page.reload()
    await open(page, 'Libraries')
    expect([await boxOf(page, tab('Components')), await boxOf(page, tab('Tokens'))]).toEqual(before)
    await page.reload()
    await page.waitForSelector(tab('Libraries').replace('][.=', '][@aria-selected="true"][.='))
    expect(await tabs(page)).toEqual(['Layers', 'Assets (open)', 'Components', 'Tokens', 'Libraries (open)'])

    /* a guest of the library itself has no view the server would refuse */
    await maya.client.patch(`/api/canvases/${kit.canvasId}`, { linkAccess: 'view' })
    const looking = await (await rig.guest()).open(kit.canvasId)
    await open(looking, 'Assets')
    await looking.waitForSelector(tab('Tokens'))
    expect(await tabs(looking)).toEqual(['Layers', 'Assets (open)', 'Components (open)', 'Tokens'])
  })
})
