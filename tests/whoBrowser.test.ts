import { beforeEach, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot'
import { nextFrames, pagePerTest } from './browser'
import { canvasFrame, prepareCanvasPage, showCanvasPage } from './canvasPageFixture'
import { cutWords } from './cutWords'
import type { ElementComment, Frame, Presence } from '../shared/types'

const YELLOW = 'rgb(255, 255, 45)'
const CYAN = 'rgb(16, 203, 255)'
const PINK = 'rgb(243, 196, 212)'
const BLACK = 'rgb(11, 11, 12)'

/* what the server sends, and nothing may paint */
const SERVER = '#123456'
const SERVER_RGB = 'rgb(18, 52, 86)'

const HTML = '<!doctype html><html><body style="background:#fff"><h1 id="title">Pricing</h1></body></html>'
const frame = (id: string, x: number): Frame => ({
  ...canvasFrame({ id, name: id, x, y: 0, width: 400, height: 300 }),
  html: HTML,
})

const person = (clientId: string, name: string, patch: Partial<Presence> = {}): Presence => ({
  clientId,
  userId: `${clientId}-account`,
  name,
  kind: 'user',
  color: SERVER,
  ...patch,
})
const RUI = person('rui', 'Rui Costa')
/* the fixture's session is the account `u` */
const YOU_ELSEWHERE = person('other-tab', 'Tester', { userId: 'u' })
const CLAUDE = person('claude', 'Claude Code', { userId: undefined, kind: 'agent' })
const LONG_NAME = 'Wilhelmina Featherstonehaugh of the northern region'

/* a person and an agent have one colour each, whatever the server says
   (docs/design/interface.md, Colour) */
describe.skipIf(!findBrowserPath())('who is there, on the canvas', { timeout: 60_000 }, () => {
  const pages = pagePerTest()
  let page: Page

  const open = async (frames: Frame[], theme: 'light' | 'dark' = 'light') => {
    page = await pages.open()
    page.setDefaultTimeout(10_000)
    await page.setViewport({ width: 1440, height: 900 })
    await prepareCanvasPage(page)
    await page.evaluateOnNewDocument((theme) => localStorage.setItem('doop-theme', theme), theme)
    await showCanvasPage(page, frames)
    await set({ viewport: { x: 300, y: 250, zoom: 1 } })
  }
  const set = async (state: Record<string, unknown>) => {
    await page.evaluate((state) => window.canvasPageHarness.set(state as never), state)
    await nextFrames(page)
  }
  const room = (...presences: Presence[]) => ({ presences: Object.fromEntries(presences.map((p) => [p.clientId, p])) })
  const holding = (who: Presence, activeFrameId = 'one') => ({ ...who, activeFrameId })
  const pickFrame = async (name: string) => {
    await page.click(`[data-frame-title]:has([data-frame-name]) ::-p-text(${name})`)
    await nextFrames(page)
  }

  /** The squares round each frame: their colour, and whether they can be pulled. */
  const squares = (index = 0) =>
    page.evaluate((index) => {
      const group = document.querySelectorAll('[data-frame-surface]')[index]!.closest('.group')!
      const all = [...group.querySelectorAll('.pick-square')]
      return {
        count: all.length,
        colours: [...new Set(all.map((el) => getComputedStyle(el).backgroundColor))],
        pullable: group.querySelectorAll('[data-frame-resize-handle]').length > 0,
      }
    }, index)

  const size = (index = 0) => page.evaluate((i) => window.canvasPageHarness.frames()[i]!.width, index)

  /** Pull the bottom right corner of the first frame, with the pointer. */
  async function pullCorner() {
    const corner = await page.$eval('[data-frame-surface]', (el) => {
      const r = el.getBoundingClientRect()
      return { x: r.right, y: r.bottom }
    })
    await page.mouse.move(corner.x, corner.y)
    await page.mouse.down()
    await page.mouse.move(corner.x + 60, corner.y + 40, { steps: 4 })
    await page.mouse.up()
    await nextFrames(page)
  }

  describe('a cursor', () => {
    it.each(['light', 'dark'] as const)(
      'is an arrow in the colour of who it is, with their name in black at its lower right (%s)',
      async (theme) => {
        await open([frame('one', 0)], theme)
        await set({
          ...room(RUI, YOU_ELSEWHERE),
          cursors: { rui: { x: 100, y: 100 }, 'other-tab': { x: 100, y: 400 } },
        })
        const read = await page.$$eval('[data-cursor]', (all) =>
          all.map((el) => {
            const arrow = el.querySelector('path')!
            const tag = el.querySelector('[data-slot=tag]')!
            const [a, b] = [arrow.getBoundingClientRect(), tag.getBoundingClientRect()]
            return {
              name: tag.textContent,
              arrow: [
                getComputedStyle(arrow).fill,
                getComputedStyle(arrow).stroke,
                getComputedStyle(arrow).strokeWidth,
              ],
              tag: [getComputedStyle(tag).backgroundColor, getComputedStyle(tag).color],
              lowerRight: b.left > a.left && b.top > a.top + a.height / 2,
            }
          }),
        )
        expect(read).toEqual([
          { name: 'Rui Costa', arrow: [PINK, BLACK, '1px'], tag: [PINK, BLACK], lowerRight: true },
          { name: 'Tester', arrow: [YELLOW, BLACK, '1px'], tag: [YELLOW, BLACK], lowerRight: true },
        ])
      },
    )
  })

  describe('a frame somebody holds', () => {
    beforeEach(() => open([frame('one', 0), frame('two', 600)]))

    it('has pink squares for another person, with every tool, and nobody can pull them', async () => {
      await set(room(holding(RUI)))
      for (const tool of ['select', 'hand', 'comment']) {
        await set({ tool })
        expect(await squares(), tool).toEqual({ count: 4, colours: [PINK], pullable: false })
      }
      expect(await page.$eval('[data-frame-title] [data-frame-holders]', (el) => el.textContent)).toBe('Rui Costa')
      expect((await squares(1)).count).toBe(0)
      await set({ tool: 'select' })
      await pullCorner()
      expect(await size()).toBe(400)
    })

    it('has the squares of the agent, then yours, then theirs, and is pulled once you picked it', async () => {
      await set(room(holding(RUI)))
      await pickFrame('one')
      expect(await squares()).toEqual({ count: 4, colours: [YELLOW], pullable: true })
      await set(room(holding(RUI), holding(CLAUDE)))
      expect(await squares()).toEqual({ count: 4, colours: [CYAN], pullable: true })
      await pullCorner()
      expect(await size()).toBeGreaterThan(440)
    })

    it('has yellow squares nobody can pull when you hold it in another browser', async () => {
      await set(room(holding(YOU_ELSEWHERE)))
      expect(await squares()).toEqual({ count: 4, colours: [YELLOW], pullable: false })
    })

    it('names who holds it under the pointer when it is too small for their name', async () => {
      await set({ ...room(holding(RUI)), viewport: { x: 300, y: 250, zoom: 0.2 } })
      const mark = await page.$eval('[data-frame-title] [data-slot=row-mark][data-who=others]', (el) => ({
        title: (el as HTMLElement).title,
        shown: el.getBoundingClientRect().width,
      }))
      expect(mark).toEqual({ title: 'Rui Costa', shown: 10 })
      expect(await page.$eval('[data-frame-holders] [data-slot=tag]', (el) => el.getBoundingClientRect().width)).toBe(0)
    })

    it('tells for a moment who changed it, with their name, and no squares', async () => {
      await set({ flashes: { one: { by: RUI, at: Date.now() } } })
      const flash = await page.$eval('[data-frame-flash] [data-slot=tag]', (el) => [
        el.textContent,
        getComputedStyle(el).backgroundColor,
      ])
      expect(flash).toEqual(['Rui Costa', PINK])
      expect((await squares()).count).toBe(0)
    })
  })

  it('gives a pin the colour and the letters of who wrote it', async () => {
    await open([frame('one', 0)])
    const pin = (id: string, from: string, fromUserId: string | undefined, x: number) =>
      ({
        id,
        canvasId: 'c',
        pageId: 'first',
        x,
        y: -80,
        from,
        fromUserId,
        text: 'Look',
        at: 1,
        snippet: '',
      }) as ElementComment
    await set({
      canvas: { id: 'c', name: 'Canvas', role: 'edit', frames: [frame('one', 0)], pages: [{ id: 'first', name: 'P' }] },
      activePageId: 'first',
      ...room(CLAUDE),
      comments: [
        pin('1', 'Tester', 'u', 0),
        pin('2', 'Rui Costa', 'rui-account', 60),
        pin('3', 'Claude Code', 'u', 120),
        pin('4', 'Diazo', undefined, 180),
      ],
    })
    const pins = await page.$$eval('[data-comment-ui] > [data-who]', (all) =>
      all.map((el) => [el.textContent, getComputedStyle(el).backgroundColor, getComputedStyle(el).color]),
    )
    expect(pins).toEqual([
      ['T', YELLOW, BLACK],
      ['RC', PINK, BLACK],
      ['C', CYAN, BLACK],
      ['D', CYAN, BLACK],
    ])
  })

  describe('following somebody', () => {
    const face = (name: string) => `[data-presence] button[aria-label*="${name}"]`
    const tab = () =>
      page.$eval('[data-follow-frame]', (el) => {
        const border = getComputedStyle(el)
        const line = getComputedStyle(el.querySelector('[data-follow-line]')!)
        const hung = el.querySelector('[data-follow-tab]')!
        const stop = hung.querySelector('button')!
        const [outer, box] = [el.getBoundingClientRect(), hung.getBoundingClientRect()]
        return {
          border: [border.borderTopWidth, border.borderTopColor],
          line: [line.borderTopWidth, line.borderTopColor],
          tab: [getComputedStyle(hung).backgroundColor, getComputedStyle(hung).color],
          words: hung.querySelector('span')!.textContent,
          stop: [stop.textContent, getComputedStyle(stop).backgroundColor],
          middle: Math.abs((box.left + box.right) / 2 - (outer.left + outer.right) / 2) < 1,
          top: Math.round(box.top - outer.top),
        }
      })

    it('puts a border in their colour round the canvas, and a tab that Esc or Stop takes away', async () => {
      await open([frame('one', 0)])
      await set(room(RUI))
      await page.click(face('Rui Costa'))
      await page.waitForSelector('[data-follow-frame]')
      expect(await tab()).toEqual({
        border: ['4px', PINK],
        line: ['1px', BLACK],
        tab: [PINK, BLACK],
        words: 'Following Rui Costa',
        stop: ['Stop Esc', BLACK],
        middle: true,
        top: 0,
      })
      await page.keyboard.press('Escape')
      await page.waitForSelector('[data-follow-frame]', { hidden: true })

      await page.click(face('Rui Costa'))
      await page.click('[data-follow-tab] button')
      await page.waitForSelector('[data-follow-frame]', { hidden: true })
    })

    it('is cyan for an agent, and still says when it is idle', async () => {
      await open([frame('one', 0)])
      await set(room(holding(CLAUDE)))
      await page.click(face('Claude Code'))
      await page.waitForSelector('[data-follow-frame=agent]')
      expect(await tab()).toMatchObject({ border: ['4px', CYAN], words: 'Following Claude Code' })
      await set(room())
      expect((await tab()).words).toBe('Following Claude Code, waiting for its next frame')
    })

    it.each([1440, 1024, 375])('keeps its words whole and clear of the top line at %ipx', async (width) => {
      await open([frame('one', 0)])
      const slow = person('claude', LONG_NAME, { userId: undefined, kind: 'agent' })
      await set(room(slow))
      await page.click(face(LONG_NAME))
      await page.waitForSelector('[data-follow-tab]')
      await page.setViewport({ width, height: 812 })
      await set(room())
      const boxes = await page.evaluate(() => {
        const box = (el: Element) => el.getBoundingClientRect().toJSON() as DOMRect
        return {
          tab: box(document.querySelector('[data-follow-tab]')!),
          islands: [...document.querySelectorAll('[data-top-island], [data-canvas-head], [data-people-head]')].map(box),
        }
      })
      expect(boxes.tab.left).toBeGreaterThanOrEqual(0)
      expect(boxes.tab.right).toBeLessThanOrEqual(width)
      for (const island of boxes.islands)
        expect(
          island.right <= boxes.tab.left ||
            island.left >= boxes.tab.right ||
            island.bottom <= boxes.tab.top ||
            island.width === 0,
        ).toBe(true)
      const cut = await cutWords(page, [LONG_NAME, 'Canvas', 'one'])
      expect(cut.filter((line) => /Following|waiting|Stop|Esc/.test(line))).toEqual([])
    })
  })

  it('paints nothing with the colour the server sends', async () => {
    await open([frame('one', 0)])
    await set({
      ...room(holding(RUI), holding(CLAUDE), YOU_ELSEWHERE),
      cursors: { rui: { x: 100, y: 100 }, 'other-tab': { x: 200, y: 100 } },
      following: 'rui',
      columnOpen: true,
    })
    expect(await page.$$eval('[data-cursor]', (all) => all.length)).toBe(2)
    const painted = await page.evaluate((colour) => {
      const props = [
        'color',
        'backgroundColor',
        'borderTopColor',
        'outlineColor',
        'fill',
        'stroke',
        'boxShadow',
      ] as const
      return [...document.querySelectorAll('*')].filter((el) => {
        const css = getComputedStyle(el)
        return props.some((prop) => css[prop].includes(colour))
      }).length
    }, SERVER_RGB)
    expect(painted).toBe(0)
  })
})
