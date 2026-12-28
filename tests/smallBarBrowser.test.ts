import { beforeEach, describe, expect, it } from 'vitest'
import type { KeyInput, Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot'
import { entered, nextFrames, pagePerTest } from './browser'
import { canvasFrame } from './canvasPageFixture'
import { switchPrototype } from './doors'
import { boxOf, headOf } from './rightHeadRig'

/* The small bar over what is picked (DIA-182): what it holds and for whom, "…" against a
   right click, Ask, the bar of the text in its place, and the square that one pulls in
   Prototype mode. Where it stands is smallWindowBrowser.test.ts. */

const HTML = `<!doctype html><html><head><style>body { margin: 0; background: #fff; font: 40px/50px sans-serif } body > * { position: absolute; margin: 0; font: inherit; left: 100px; width: 300px; height: 50px }</style></head>
<body><h1 data-doop-id="text" style="top:100px">Title</h1><img data-doop-id="image" style="top:200px" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"><p data-doop-id="locked" data-doop-locked="true" style="top:300px">Locked</p><p style="top:400px">No id</p></body></html>`
const FRAMES = [
  { ...canvasFrame({ id: 'a', name: 'A', x: 0, y: 0, width: 600, height: 500 }), html: HTML },
  { ...canvasFrame({ id: 'b', name: 'B', x: 700, y: 0, width: 300, height: 500 }), html: '<body></body>' },
]
const BAR = '[data-element-bar]'
const TEXT_BAR = '[data-text-bar]'
const MORE = `${BAR} [data-element-more]`
const MENU = '[role="menu"]'
const LINE = '[data-ask-beside]'
const TAG = '[data-ask-beside-tag]'
const button = (name: string, bar = BAR) => `${bar} button[aria-label="${name}"]`

const EDITOR = ['Ask', 'Comment', 'Edit text', 'Code', 'Copy link to element', 'More']
const NO_WORDS = EDITOR.filter((name) => name !== 'Edit text')

describe.skipIf(!findBrowserPath())('the small bar over what is picked', { timeout: 60_000 }, () => {
  const pages = pagePerTest()
  let page: Page
  let head: ReturnType<typeof headOf>
  let sent: { method: string; path: string; body: string }[]

  beforeEach(async () => {
    page = await pages.open()
    page.setDefaultTimeout(8_000)
    head = headOf(page)
    sent = []
    page.on('request', (request) => {
      if (request.method() !== 'GET')
        sent.push({ method: request.method(), path: new URL(request.url()).pathname, body: request.postData() ?? '' })
    })
  })

  const camera = (zoom: number, x = 320, y = 200) => head.set({ viewport: { x, y, zoom } })
  const inside = async () => (await (await page.$('[data-frame-surface] iframe'))!.contentFrame())!
  /** Picks an element by the store. */
  async function pick(selector: string) {
    await head.set({ selectedId: null, selectedIds: [], selectedElement: null })
    await head.set({
      selectedId: 'a',
      selectedIds: ['a'],
      selectedElement: { frameId: 'a', selector },
    })
    await page.waitForSelector(BAR)
    await nextFrames(page)
  }
  const id = (name: string) => `[data-doop-id="${name}"]`
  const picked = () => page.evaluate(() => window.canvasPageHarness.get().selectedElement)
  /** The names a screen reader has, in order. The key on yellow is not said twice. */
  const names = (bar = BAR) =>
    page.$$eval(`${bar} button`, (all) =>
      all.map((el) => el.getAttribute('aria-label') ?? [...el.childNodes].find((n) => n.nodeType === 3)!.textContent),
    )
  const width = async () => {
    const { left, right } = await boxOf(page, BAR)
    return right - left
  }
  async function press(key: KeyInput) {
    await page.keyboard.press(key)
    await nextFrames(page)
  }
  /** A real click on an element of frame A, and the end of what it asks of the frame. */
  async function clickOn(x: number, y: number) {
    const over = page.evaluate(
      () =>
        new Promise<void>((done) => {
          window.addEventListener('message', function heard({ data }) {
            if (data?.type !== 'doop:probe-result') return
            window.removeEventListener('message', heard)
            done()
          })
        }),
    )
    await page.mouse.click(x, y)
    await over
    await page.waitForSelector(BAR)
    await nextFrames(page)
  }

  it('stands over the pin of a comment', async () => {
    await head.open({ frames: FRAMES })
    await camera(1)
    await pick(id('text'))
    const { left, right, top, bottom } = await boxOf(page, `${BAR} button`)
    const at = { x: (left + right) / 2, y: (top + bottom) / 2 }
    /* the pin of a click is on its point, and the frame is at 320, 200 */
    const under = { id: 'under', frameId: 'a', x: at.x - 320, y: at.y - 200, text: 'Under the bar', from: 'Ann', at: 1 }
    await head.set({ comments: [under] })
    await page.waitForSelector('[data-comment-pin="under"]')
    await nextFrames(page)
    const there = await page.evaluate(
      ({ x, y }) => ({
        isPinThere: document.elementsFromPoint(x, y).some((el) => !!el.closest('[data-comment-pin]')),
        isBarOnTop: !!document.elementFromPoint(x, y)?.closest('[data-element-bar]'),
      }),
      at,
    )
    expect(there).toEqual({ isPinThere: true, isBarOnTop: true })
  })

  it('holds what each person may do, in one order, and keeps its width at every zoom', async () => {
    await head.open({ frames: FRAMES })
    for (const zoom of [0.25, 1, 4]) {
      await camera(zoom, 400, 100)
      await pick(id('text'))
      expect(await names(), `text at ${zoom}`).toEqual(EDITOR)
      const whole = await width()
      expect(whole, `text at ${zoom}`).toBeGreaterThan(200)
      expect(whole, `text at ${zoom}`).toBeLessThanOrEqual(242.5)
      for (const other of ['image', 'locked']) {
        await pick(id(other))
        expect(await names(), `${other} at ${zoom}`).toEqual(NO_WORDS)
        expect(await width(), `${other} at ${zoom}`).toBeCloseTo(whole - 30, 0)
      }
    }

    /* the look of 532, in both themes */
    await camera(1)
    await pick(id('text'))
    const look = () =>
      page.$eval(BAR, (bar) => {
        const css = (el: Element) => getComputedStyle(el)
        const size = (el: Element) => [(el as HTMLElement).offsetWidth, (el as HTMLElement).offsetHeight]
        const glyphs = [...bar.querySelectorAll('button[aria-label]')]
        const tag = bar.querySelector('[data-slot="tag"]')!
        const probe = document.body.appendChild(document.createElement('i'))
        probe.className = 'glass-strong'
        const { backgroundColor: paper, boxShadow: shadow } = css(probe)
        probe.remove()
        return {
          height: (bar as HTMLElement).offsetHeight,
          corner: css(bar).borderTopLeftRadius,
          isMenu: css(bar).backgroundColor === paper && css(bar).boxShadow === shadow,
          said: [bar.getAttribute('role'), bar.getAttribute('aria-label')],
          buttons: [...new Set(glyphs.map((el) => size(el).join()))],
          glyphs: [...new Set(glyphs.map((el) => css(el.querySelector('svg')!).width))],
          lines: [...bar.children].flatMap((el, at) =>
            el.matches('span') ? [at, (el as HTMLElement).offsetWidth] : [],
          ),
          ask: css(bar.querySelector('button')!).fontWeight,
          key: [tag.textContent, css(tag).backgroundColor, css(tag).color],
        }
      })
    const LOOK = {
      height: 36,
      corner: '10px',
      isMenu: true,
      said: ['group', 'Commands for what is picked'],
      buttons: ['28,28'],
      glyphs: ['16px'],
      lines: [1, 1, 6, 1],
      ask: '500',
      key: ['/', 'rgb(255, 255, 45)', 'rgb(11, 11, 12)'],
    }
    expect(await look()).toEqual(LOOK)
    await page.evaluate(() => document.documentElement.classList.add('dark'))
    expect(await look()).toEqual(LOOK)
    await page.evaluate(() => document.documentElement.classList.remove('dark'))

    /* the key of a comment, and Tab from one to the next */
    expect(await page.$eval(button('Comment'), (el) => el.getAttribute('aria-keyshortcuts'))).toBe('C')
    await page.focus(`${BAR} button`)
    const walked: (string | null)[] = []
    for (const _ of EDITOR) {
      walked.push(await page.evaluate(() => document.activeElement!.getAttribute('aria-label')))
      await page.keyboard.press('Tab')
    }
    expect(walked).toEqual([null, ...EDITOR.slice(1)])
    if (await page.evaluate(() => matchMedia('(hover: hover)').matches)) {
      /* what Tab came to has its own tip, for as long as it has the keyboard */
      await page.evaluate(() => (document.activeElement as HTMLElement).blur())
      expect(await head.tip(button('Comment'))).toBe('CommentC')
      expect(await head.tip(button('Edit text'))).toBe('Edit text')
      expect(await head.tip(MORE)).toBe('More')
    }

    /* Code has fill 2 while its panel is there */
    const fill = (selector: string) => page.$eval(selector, (el) => getComputedStyle(el).backgroundColor)
    await page.mouse.move(5, 895)
    await page.focus(button('Code'))
    await press('Enter')
    await page.waitForSelector('[data-comment-ui] pre')
    await expect.poll(() => fill(button('Code'))).not.toBe(await fill(button('Copy link to element')))
    await press('Enter')
    expect(await page.$('[data-comment-ui] pre')).toBeNull()
    await expect.poll(() => fill(button('Code'))).toBe(await fill(button('Copy link to element')))

    /* who may only comment, who may only look */
    for (const [role, can] of [
      ['comment', ['Comment', 'Code', 'Copy link to element']],
      ['view', ['Code', 'Copy link to element']],
    ] as const) {
      await head.canvas({ role }, FRAMES)
      for (const what of ['text', 'image', 'locked']) {
        await pick(id(what))
        expect(await names(), `${role}, ${what}`).toEqual(can)
      }
      if (role === 'comment') expect(await width()).toBeCloseTo(96, 0)
    }
  })

  /** The rows of the open menu: words, key, whether it can run, and the lines between. */
  const rows = async () => {
    await entered(page, MENU)
    return page.$$eval(`${MENU} [role="menuitem"], ${MENU} [role="separator"]`, (all) =>
      all.map((el) =>
        el.role === 'separator' ? '-' : `${el.textContent}${el.ariaDisabled === 'true' ? ' (off)' : ''}`,
      ),
    )
  }
  const closedMenu = () => page.waitForSelector(MENU, { hidden: true })

  it('opens the menu of a right click under "…", and Esc lets go of nothing', async () => {
    await head.open({ frames: FRAMES })
    await camera(1, 320, 60)
    for (const [what, y] of [
      ['text', 100],
      ['image', 200],
      ['locked', 300],
    ] as const) {
      await page.mouse.click(320 + 150, 60 + y + 25, { button: 'right' })
      await page.waitForFunction((menu) => document.querySelectorAll(`${menu} [role="menuitem"]`).length > 5, {}, MENU)
      const right = await rows()
      expect(await page.$(BAR), 'no bar during a right click').toBeNull()
      await page.keyboard.press('Escape')
      await closedMenu()
      await page.waitForSelector(BAR)
      const thing = await picked()
      await page.click(MORE)
      expect(await rows(), what).toEqual(right)
      expect(right.length).toBeGreaterThan(15)
      const off = (words: string) => right.some((row) => row.startsWith(words) && row.endsWith('(off)'))
      expect(off('Delete element'), what).toBe(what === 'locked')
      const [menu, more] = [await boxOf(page, MENU), await boxOf(page, MORE)]
      if (what === 'text') {
        expect([menu.left - more.left, menu.top - more.bottom].map(Math.round)).toEqual([0, 8])
        expect(menu.bottom).toBeLessThanOrEqual(900)
      }
      expect(await page.$eval(MORE, (el) => getComputedStyle(el).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)')
      await press('Escape')
      await closedMenu()
      await expect.poll(() => page.evaluate((more) => document.activeElement!.matches(more), MORE)).toBe(true)
      expect(await picked()).toEqual(thing)
      expect(await page.$(BAR)).not.toBeNull()
    }

    /* by the keys: the thing does not move with the arrow, and the tip that "…" has when
       the keyboard is back does not take the next Esc */
    await pick(id('text'))
    for (const key of ['Enter', 'ArrowDown'] as const) {
      await page.focus(MORE)
      await page.keyboard.press(key)
      await rows()
      await press('Escape')
      await closedMenu()
    }
    expect(sent.filter(({ method }) => method === 'PATCH')).toEqual([])
    await page.waitForSelector('[data-slot="tooltip"]')
    await press('Escape')
    await expect.poll(picked).toBeNull()

    /* what a row leaves behind: the window of the export, then nothing for ⌘Z to miss */
    const row = (words: string) => `::-p-xpath(//*[@role="menuitem"][starts-with(normalize-space(.),"${words}")])`
    await pick(id('text'))
    await page.click(MORE)
    await page.click(row('Export…'))
    await page.waitForSelector('[role="dialog"]')
    await closedMenu()
    await press('Escape')
    await page.waitForSelector('[role="dialog"]', { hidden: true })
    expect(await page.$(BAR)).not.toBeNull()
    await page.click(MORE)
    await page.click(row('Duplicate'))
    await expect.poll(async () => (await inside()).$$eval('h1', (all) => all.length)).toBe(2)
    await page.waitForSelector(BAR)
    expect(await page.evaluate(() => document.activeElement === document.body), 'the canvas has the keys').toBe(true)
    await page.click(MORE)
    await page.click(row('Delete element'))
    await expect.poll(async () => (await inside()).$$eval('h1', (all) => all.length)).toBe(1)
  })

  it('says that the frame changed, and never acts on what took the place', async () => {
    await head.open({ frames: FRAMES })
    await camera(1, 320, 60)
    await pick('body > h1')
    await page.click(MORE)
    await rows()
    await head.canvas({}, [{ ...FRAMES[0]!, html: HTML.replace('<h1 ', '<h1>Other</h1><h1 ') }, FRAMES[1]!])
    await expect.poll(rows).toEqual(['Frame changed. Open this menu again. (off)'])
  })

  it('asks in the line beside the thing, with its name, and leaves no comment', async () => {
    await head.open({ frames: FRAMES })
    await camera(1)
    const asks = async (name: string) => {
      await page.click(`${BAR} button`)
      await page.waitForSelector(`${LINE}[data-side]`)
      expect(await page.$eval(TAG, (el) => el.textContent)).toBe(name)
      expect(await page.$(BAR)).toBeNull()
      expect(await page.evaluate(() => document.activeElement!.matches('[data-ask-beside] textarea'))).toBe(true)
      await press('Escape')
      await page.waitForSelector(LINE, { hidden: true })
      await page.waitForSelector(BAR)
    }
    /* right after the click that picked it, with an id and without */
    await clickOn(320 + 150, 200 + 125)
    await clickOn(320 + 150, 200 + 125)
    await asks('Title')
    await clickOn(320 + 150, 200 + 425)
    await asks('No id')
    /* by the key, in a frame that is turned */
    await head.canvas({}, [{ ...FRAMES[0]!, rotation: 30 }, FRAMES[1]!])
    await pick(id('image'))
    await pick(id('locked'))
    await asks('Locked')
    expect(sent.filter(({ path }) => path.endsWith('/comments'))).toEqual([])
    expect(await page.$('[data-comment-ui] textarea')).toBeNull()
  })

  it('opens the conversation on a phone', async () => {
    await head.open({ width: 800, frames: FRAMES })
    await camera(0.5, 100, 200)
    await pick(id('text'))
    expect(await names()).toEqual(EDITOR)
    await page.click(`${BAR} button`)
    await page.waitForFunction(() => window.canvasPageHarness.get().askSheetOpen)
    expect(await page.$(LINE)).toBeNull()
    expect(sent.filter(({ path }) => path.endsWith('/comments'))).toEqual([])
  })

  it.each([901, 1440])('gives its place to the bar of the text while one writes, at %dpx', async (wide) => {
    await head.open({ width: wide, frames: FRAMES })
    const right = (await boxOf(page, '[data-right-column]')).left
    /* the text goes under the right column */
    await camera(1, right - 160, 200)
    await pick(id('text'))
    const before = await boxOf(page, BAR)
    await page.click(button('Edit text'))
    await page.waitForSelector(TEXT_BAR)
    await nextFrames(page)
    expect(await page.$(BAR)).toBeNull()
    expect(await page.$$eval('[data-comment-ui] [role="group"]', (all) => all.length)).toBe(1)
    expect(await names(TEXT_BAR)).toEqual([
      'Bold',
      'Italic',
      'Underline',
      'Strikethrough',
      'Bulleted list',
      'Numbered list',
    ])
    const bar = await boxOf(page, TEXT_BAR)
    expect(200 + 100 - bar.bottom).toBeCloseTo(8, 0)
    expect(bar.bottom - bar.top).toBe(36)
    expect(bar.left).toBeGreaterThanOrEqual((await boxOf(page, '[data-layers-panel]')).right)
    expect(bar.right).toBeLessThanOrEqual(right)
    /* the caret stays in the text: bold, then a letter */
    await page.click(button('Bold', TEXT_BAR))
    await page.waitForSelector(`${button('Bold', TEXT_BAR)}[aria-pressed="true"]`)
    await page.keyboard.type('N')
    await expect.poll(async () => (await inside()).$eval('h1', (el) => (el as HTMLElement).innerText.trim())).toBe('N')
    await press('Escape')
    await page.waitForSelector(BAR)
    expect(await page.$(TEXT_BAR)).toBeNull()
    await nextFrames(page)
    expect(await boxOf(page, BAR)).toEqual(before)

    /* never the bar of the text and the box of a comment: the Comment tool ends the writing,
       and a double click with it opens the box again, not the text */
    await page.click(button('Edit text'))
    await page.waitForSelector(TEXT_BAR)
    await head.set({ tool: 'comment' })
    await page.waitForSelector(TEXT_BAR, { hidden: true })
    const text = [right - 160 + 120, 200 + 125] as const
    for (const count of [1, 2]) {
      await page.mouse.click(...text, { count })
      await page.waitForSelector('[data-comment-ui] textarea')
      expect(await page.$(TEXT_BAR), `${count} clicks`).toBeNull()
      expect(await page.$(BAR), `${count} clicks`).toBeNull()
    }
  })

  it('pulls a yellow square from the thing to another frame, and draws its link without an arrow', async () => {
    await head.open({ frames: FRAMES })
    await camera(0.5, 320, 200)
    await switchPrototype(page)
    const middle = (box: { left: number; right: number; top: number; bottom: number }) => [
      (box.left + box.right) / 2,
      (box.top + box.bottom) / 2,
    ]
    for (const zoom of [0.25, 1, 4]) {
      await camera(zoom, 330, 150 - 100 * zoom)
      await pick(id('text'))
      await page.waitForSelector('[data-proto-handle]')
      const [zone, square] = [await boxOf(page, '[data-proto-handle]'), await boxOf(page, '[data-proto-square]')]
      expect(zone.right - zone.left, `the zone at ${zoom}`).toBeCloseTo(14, 1)
      expect(square.right - square.left, `the square at ${zoom}`).toBeCloseTo(9, 1)
      const at = [330 + 400 * zoom, 150 + 25 * zoom]
      middle(zone).forEach((px, axis) => expect(px).toBeCloseTo(at[axis]!, 0))
      middle(square).forEach((px, axis) => expect(px).toBeCloseTo(at[axis]!, 0))
    }
    await camera(0.5, 320, 200)
    await pick(id('image'))
    const from = middle(await boxOf(page, '[data-proto-handle]')) as [number, number]
    const to = [320 + 800 * 0.5, 200 + 300 * 0.5] as const
    /* from the side of the zone, out of the square */
    await page.mouse.move(from[0] + 6, from[1])
    await page.mouse.down()
    await page.mouse.move(...to, { steps: 6 })
    await nextFrames(page)
    /** The widths of the line on the screen, its colours, and the middle of its end. */
    const line = () =>
      page.$eval('[data-proto-line]', (el) => {
        const { zoom } = window.canvasPageHarness.get().viewport
        const paths = [...el.querySelectorAll('path')]
        const end = el.querySelector('[data-proto-end]')!.getBoundingClientRect()
        return {
          strokes: paths.map((path) => [
            Math.round(parseFloat(getComputedStyle(path).strokeWidth) * zoom * 10) / 10,
            getComputedStyle(path).stroke,
          ]),
          heads: paths.filter((path) => path.hasAttribute('marker-end')).length,
          curve: paths.every((path) => / C /.test(path.getAttribute('d')!)),
          side: Math.round(end.width),
          end: [Math.round((end.left + end.right) / 2), Math.round((end.top + end.bottom) / 2)],
        }
      })
    const LOOK = {
      strokes: [
        [5, 'rgb(11, 11, 12)'],
        [3, 'rgb(255, 255, 45)'],
      ],
      heads: 0,
      curve: true,
      side: 9,
    }
    expect(await line()).toEqual({ ...LOOK, end: [...to] })
    expect(await page.$eval('[data-proto-over]', (el) => [el.getAttribute('data-proto-over'), el.className])).toEqual([
      'b',
      expect.stringContaining('trace-line'),
    ])
    await page.mouse.up()
    const saved = () => sent.filter(({ method, path }) => method === 'PATCH' && path === '/api/frames/a')
    await expect.poll(() => saved().length).toBe(1)
    const { html } = JSON.parse(saved()[0]!.body) as { html: string }
    expect(html).toMatch(/<img[^>]*data-doop-on="click"[^>]*data-doop-action="navigate:b"/)
    await page.waitForSelector('[data-proto-connector]')
    await nextFrames(page)
    /* on the near side of the other frame */
    expect(await line()).toEqual({ ...LOOK, end: [320 + 700 * 0.5, 200 + 80 * 0.5] })
    expect(await page.$('[data-proto-over]')).toBeNull()
    /* another thing picked: this link has today's look back */
    await pick(id('text'))
    await page.waitForSelector('path[data-proto-connector][marker-end="url(#proto-arrow)"]')
    expect(await page.$('[data-proto-line]')).toBeNull()
  })
})
