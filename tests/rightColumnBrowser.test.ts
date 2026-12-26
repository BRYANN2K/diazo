import { beforeEach, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import type { Frame } from '../shared/types'
import { findBrowserPath } from '../server/screenshot'
import { nextFrames, pagePerTest } from './browser'
import { canvasFrame } from './canvasPageFixture'
import { boxOf, FLOATING, HEAD, headOf } from './rightHeadRig'

/* The one column at the right of the editor: the settings of what is picked, or
   those of the page, in the page of the canvas, with a real pointer and real keys. */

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
const LEFT = '[data-layers-panel]'
const OPEN_PAGE = '[data-page-id="c:page1"] > button'
const LAYOUTS: [string, Record<string, string>][] = [
  ['docked', {}],
  ['floating', FLOATING],
]
/* a point of the canvas that no frame and no column covers, at any width */
const EMPTY = { x: 380, y: 720 }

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
    page.on('request', (request) => {
      if (request.method() === 'GET' || !request.url().includes('/api/')) return
      const text = request.postData()
      saved.push({ path: new URL(request.url()).pathname, body: text?.startsWith('{') ? JSON.parse(text) : {} })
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
  const titles = () => page.$$('[data-frame-name]')
  const pickFrame = async () => (await titles())[0]!.click()
  const letGo = () => page.mouse.click(EMPTY.x, EMPTY.y)
  const PICKS: Record<'frame' | 'element' | 'page', () => Promise<unknown>> = {
    frame: pickFrame,
    async element() {
      await pickFrame()
      await clickOn('title')
      await shows('element')
      await page.waitForSelector(`${COLUMN} input[aria-label="Width"]`)
    },
    page: () => page.click(OPEN_PAGE),
  }
  const KINDS = Object.keys(PICKS) as (keyof typeof PICKS)[]
  const state = <T>(read: string) => page.evaluate(`window.canvasPageHarness.get().${read}`) as Promise<T>
  const focused = () => page.evaluate(() => document.activeElement?.getAttribute('aria-label'))

  describe('its place', () => {
    it.each(
      [1440, 1024, 901].flatMap((width) =>
        LAYOUTS.flatMap(([layout, storage]) => KINDS.map((kind) => ({ width, layout, storage, kind }))),
      ),
    )('at $width, $layout, for a $kind', async ({ width, layout, storage, kind }) => {
      await open(width, storage)
      expect(await shown()).toBeUndefined()
      await PICKS[kind]()
      await shows(kind)
      const air = layout === 'docked' ? 0 : 12
      const box = await boxOf(page, COLUMN)
      expect(box).toEqual({ left: width - air - 268, top: air, right: width - air, bottom: 900 - air })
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
  })

  describe('what is picked', () => {
    it.each(KINDS)('of a %s: Esc puts it away, and so does a click on the empty canvas', async (kind) => {
      await open()
      for (const away of [() => page.keyboard.press('Escape'), letGo]) {
        await PICKS[kind]()
        await shows(kind)
        await away()
        await shows(undefined)
        expect(await state('selectedIds')).toEqual([])
      }
    })

    it('closes with several frames, and shows the last of several elements', async () => {
      await open()
      await pickFrame()
      await shows('frame')
      await page.keyboard.down('Shift')
      await (await titles())[1]!.click()
      await page.keyboard.up('Shift')
      await shows(undefined)
      expect(await state<string[]>('selectedIds')).toHaveLength(2)
      await letGo()
      await PICKS.element()
      await page.keyboard.down('Shift')
      await clickOn('words')
      await page.keyboard.up('Shift')
      await expect.poll(() => state<string[]>('selectedElements').then((all) => all.length)).toBe(2)
      await shows('element')
      expect(await page.$eval(COLUMN, (el) => el.textContent)).toContain('Words')
    })

    it('waits for the menu of a right click that picks a frame', async () => {
      await open()
      const box = (await (await surfaces())[0]!.boundingBox())!
      await page.mouse.click(box.x + 200, box.y + 160, { button: 'right' })
      await page.waitForSelector('[role="menu"]')
      expect(await shown()).toBeUndefined()
      expect(await state('selectedIds')).toEqual(['one'])
      await page.keyboard.press('Escape')
      await page.waitForSelector('[role="menu"]', { hidden: true })
      expect(await state('selectedIds')).toEqual(['one'])
      await shows('frame')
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

  describe('the settings of the page', () => {
    it('open with a click on its name, which lets go of what is picked', async () => {
      await open()
      await PICKS.element()
      await page.click(OPEN_PAGE)
      await shows('page')
      expect(await state('selectedIds')).toEqual([])
      expect(await page.$eval(COLUMN, (el) => el.textContent)).toContain('Home')
      /* the same page again: they stay */
      await new Promise((done) => setTimeout(done, 600))
      await page.click(OPEN_PAGE)
      await shows('page')
    })

    it.each(['Enter', 'Space'] as const)('open with %s on it', async (key) => {
      await open()
      await page.focus(OPEN_PAGE)
      await page.keyboard.press(key)
      await shows('page')
      await page.keyboard.press('Escape')
      await shows(undefined)
    })

    it('end with a pick, and do not come back after it', async () => {
      await open()
      await page.click(OPEN_PAGE)
      await shows('page')
      await pickFrame()
      await shows('frame')
      await page.keyboard.press('Escape')
      await shows(undefined)
    })

    it('leave the name to a double click, with the focus and what is typed', async () => {
      await open()
      const name = (await page.$(OPEN_PAGE))!
      await name.click({ count: 2, delay: 30 })
      await page.waitForSelector('[data-page-id] input')
      await page.keyboard.type('Start')
      await shows('page')
      expect(await focused()).toBe('Page name')
      expect(await page.$eval('[data-page-id] input', (el) => (el as HTMLInputElement).value)).toBe('Start')
      await page.keyboard.press('Enter')
      await expect.poll(() => saved.some(({ body }) => JSON.stringify(body).includes('Start'))).toBe(true)
    })

    it('do not open from the name of another page, whose settings follow once they are open', async () => {
      await open()
      await pickFrame()
      await page.click('[data-page-id="c:page2"] > button')
      await shows(undefined)
      expect(await state('activePageId')).toBe('c:page2')
      await new Promise((done) => setTimeout(done, 600))
      await page.click('[data-page-id="c:page2"] > button')
      await shows('page')
      await page.click(OPEN_PAGE)
      await expect.poll(() => state('activePageId')).toBe('c:page1')
      await shows('page')
      expect(await page.$eval(COLUMN, (el) => el.textContent)).toContain('Home')
    })

    it('do not open from a double click on another page, which renames it', async () => {
      await open()
      await (await page.$('[data-page-id="c:page2"] > button'))!.click({ count: 2, delay: 30 })
      await page.waitForSelector('[data-page-id="c:page2"] input')
      expect(await shown()).toBeUndefined()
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
      expect(await boxOf(page, HEAD)).toMatchObject({ left: 1172, right: 1440 })
    })

    it.each(KINDS)(
      'loses those of a %s when the role changes, and those of the page do not come back',
      async (kind) => {
        await open()
        await PICKS[kind]()
        await shows(kind)
        const role = (to: string) => page.evaluate(`window.canvasPageHarness.get().setRole('${to}')`)
        await role('view')
        await shows(undefined)
        await role('edit')
        await shows(kind === 'page' ? undefined : kind)
      },
    )
  })

  describe('what is on the page', () => {
    it.each([1440, 901].flatMap((width) => LAYOUTS.map(([layout, storage]) => ({ width, layout, storage }))))(
      'does not move when it opens and closes, at $width, $layout',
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
          await letGo()
          await shows(undefined)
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
            expect(right.left - left.right, `${layout} ${width} ${rulers}`).toBeGreaterThanOrEqual(320)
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
    const kept = (text: string) =>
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
      await shows(undefined)
      await kept(found)
    })

    it.each([
      ['a frame', 'frame'],
      ['an element', 'element'],
    ] as const)('keep the HTML of %s', async (_what, kind) => {
      await open(1440, { 'doop:inspector-html': '1', 'doop:element-panel-tab': 'html' })
      await (kind === 'frame' ? pickFrame() : pickFrame().then(() => clickOn('title')))
      await shows(kind)
      const area = (await page.waitForSelector(`${COLUMN} textarea`))!
      await area.evaluate((el) => {
        const text = el as HTMLTextAreaElement
        text.scrollIntoView()
        text.focus()
        text.setSelectionRange(text.value.indexOf('Title') + 5, text.value.indexOf('Title') + 5)
      })
      await page.keyboard.type('-typed')
      await letGo()
      await shows(undefined)
      await kept('Title-typed')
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
      expect(await focused()).toBe(name)
      expect(await shown()).toBe(kind)
      saved.length = 0
      await letGo()
      await shows(undefined)
      expect(saved).toEqual([])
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
      for (const menu of ['[data-editor-more]', `${HEAD} [data-zoom-controls] button`]) {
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
    it.each(LAYOUTS)('%s, the timeline and the suggestion of Memory stay between the columns', async (_l, storage) => {
      for (const width of [1440, 901]) {
        await open(width, storage)
        await head.set({ proposals: [{ id: 'm', canvasId: 'c', status: 'pending', text: 'Use green', at: 1 }] })
        await page.click('[data-editor-more]')
        await page.locator('::-p-xpath(//*[starts-with(@role,"menuitem")][contains(.,"Motion")])').click()
        await page.waitForSelector('[data-slot="motion-timeline"]')
        for (const kind of ['frame', 'page'] as const) {
          await PICKS[kind]()
          await shows(kind)
          const [left, right] = [await boxOf(page, LEFT), await boxOf(page, COLUMN)]
          const memory = '::-p-xpath(//button[contains(.,"Memory suggestion")]/..)'
          await expect.poll(async () => (await boxOf(page, memory)).right).toBeLessThanOrEqual(right.left)
          for (const one of ['[data-slot="motion-timeline"]', memory]) {
            const box = await boxOf(page, one)
            expect(box.left, `${one} ${width}`).toBeGreaterThanOrEqual(left.right)
            expect(box.right).toBeLessThanOrEqual(right.left)
          }
        }
      }
    })

    it('keeps what is typed when the Comment tool takes the click', async () => {
      await open()
      await PICKS.element()
      await page.keyboard.press('c')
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
