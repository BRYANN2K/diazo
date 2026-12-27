import { beforeEach, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot.ts'
import type { MarkColor } from '../shared/reviewInk.ts'
import type { ElementComment, Frame } from '../shared/types.ts'
import { nextFrames, pagePerTest } from './browser.ts'
import { CARDS, boxesOf, groupOf, runs, still } from './barStackRig.ts'
import { canvasFrame, prepareCanvasPage, showCanvasPage } from './canvasPageFixture.ts'
import {
  apart,
  centre,
  focusName,
  inkBoxes,
  onScreen,
  pinNames,
  pinOf,
  pointAt,
  stillBox,
  THREAD,
  TIP,
  waitForInk,
} from './pinRig.ts'

/* The layer of the pins on the real page of a canvas, with no server behind it: how a pin
   looks, what it stands over, and what a press or a key on one does with each tool. */

const HTML = '<body style="margin:0;background:#fff"><div id="a" style="height:200px">Hero</div></body>'
const frame = (id: string, x: number, more: Partial<Frame> = {}): Frame => ({
  ...canvasFrame({ id, name: id, x, y: 0, width: 400, height: 300 }),
  html: HTML,
  ...more,
})
const note = (id: string, more: Partial<ElementComment>): ElementComment => ({
  ...{ id, canvasId: 'c', from: 'Tester', fromUserId: 'u', text: id, snippet: '', at: 1 },
  ...more,
})
/** A mark of a review from before: its ink, with no turn, and the colour of what it asked. */
function oldMark(id: string, color: MarkColor, on: Frame, more: Partial<ElementComment> = {}) {
  const points = [
    { x: 60, y: 60 },
    { x: 160, y: 100 },
  ]
  return note(id, {
    pageId: 'c:page1',
    reviewId: 'r',
    intent: ({ red: 'fix', green: 'keep', blue: 'idea' } as const)[color],
    x: on.x + 60,
    y: on.y + 60,
    ink: {
      color,
      strokes: [{ kind: 'arrow', points: points.map((p) => ({ x: p.x + on.x, y: p.y + on.y })) }],
      bbox: { x: on.x + 60, y: on.y + 60, width: 100, height: 40 },
      frameId: on.id,
      local: [points],
      localBbox: { x: 60, y: 60, width: 100, height: 40 },
    },
    ...more,
  })
}

describe.skipIf(!findBrowserPath())('the layer of the pins', { timeout: 60_000 }, () => {
  const pages = pagePerTest()
  let page: Page

  beforeEach(async () => {
    page = await pages.open()
    page.setDefaultTimeout(8_000)
    await page.setViewport({ width: 1440, height: 900 })
    await prepareCanvasPage(page)
  })
  const set = async (state: Record<string, unknown>) => {
    await page.evaluate((state) => window.canvasPageHarness.set(state as never), state)
    await nextFrames(page)
  }
  async function show(frames: Frame[], comments: ElementComment[], zoom = 1) {
    await showCanvasPage(page, frames)
    await set({ comments, viewport: { x: 300, y: 200, zoom } })
    await page.waitForSelector('[data-comment-pin]')
  }
  const camera = () =>
    page.evaluate(() => {
      const world = document.querySelector<HTMLElement>('.world')!
      return new DOMMatrix(getComputedStyle(world).transform).e
    })
  const isTool = (tool: string) => page.waitForSelector(`[data-tool="${tool}"][aria-pressed="true"]`)

  it('draws one round pin of 24px at every zoom, with a letter, its author’s colour and nothing else', async () => {
    const on = frame('one', 0)
    await show(
      [on],
      [
        note('yours', { frameId: 'one', x: 40, y: 200, at: 3 }),
        oldMark('Too green', 'green', on, { from: 'Rui Costa', fromUserId: 'rui', at: 2 }),
        note('by agent', { frameId: 'one', x: 200, y: 200, from: 'Diazo', fromUserId: undefined, at: 1 }),
      ],
    )
    for (const zoom of [0.3, 1, 4]) {
      await set({ viewport: { x: 300, y: 200, zoom } })
      const read = []
      for (const words of ['yours', 'Too green', 'by agent']) {
        const { width, height } = await stillBox(page, pinOf(words))
        const look = await page.$eval(pinOf(words), (el) => {
          const css = getComputedStyle(el)
          const corners = [
            css.borderTopLeftRadius,
            css.borderTopRightRadius,
            css.borderBottomRightRadius,
            css.borderBottomLeftRadius,
          ]
          return [el.textContent, css.backgroundColor, `${css.borderTopWidth} ${css.borderTopColor}`, corners.join(' ')]
        })
        read.push([Math.round(width), Math.round(height), ...look])
      }
      const [edge, corners] = ['1px rgb(11, 11, 12)', '12px 12px 12px 3px']
      expect(read, String(zoom)).toEqual([
        [24, 24, 'T', 'rgb(255, 255, 45)', edge, corners],
        [24, 24, 'R', 'rgb(243, 196, 212)', edge, corners],
        [24, 24, 'D', 'rgb(16, 203, 255)', edge, corners],
      ])
    }
    /* the colour went: its word says what the mark was */
    expect(await pinNames(page)).toEqual(['Tester: yours', 'Rui Costa: Keep: Too green', 'Diazo: by agent'])
    /* and the page has no number, no note and no count of them */
    expect(await page.$eval('.stage', (el) => (el as HTMLElement).innerText.match(/\b[1-9]\b/))).toBeNull()
  })

  it('stands over a frame that covers its own, whole at the edge of it, the newest on top', async () => {
    const under = frame('under', 0)
    await show(
      [under, frame('above', 200, { z: 9 })],
      [
        note('covered', { frameId: 'under', x: 300, y: 150, at: 1 }),
        note('edge', { frameId: 'under', x: 0, y: 0, at: 2 }),
        note('first', { frameId: 'under', x: 100, y: 250, at: 3 }),
        note('second', { frameId: 'under', x: 100, y: 250, at: 4 }),
      ],
    )
    const onTop = async (words: string, dx = 0, dy = 0) => {
      const { x, y } = centre(await stillBox(page, pinOf(words)))
      return page.evaluate(
        (x, y) => document.elementFromPoint(x, y)?.closest('[data-comment-pin]')?.getAttribute('aria-label'),
        x + dx,
        y + dy,
      )
    }
    expect(await onTop('covered')).toBe('Tester: covered')
    for (const [dx, dy] of [
      [-8, -8],
      [8, -8],
      [8, 8],
    ])
      expect(await onTop('edge', dx, dy)).toBe('Tester: edge')
    expect(await onTop('first')).toBe('Tester: second')
    /* the one below is reached with the keyboard, and comes on top */
    await page.focus(pinOf('first'))
    expect(await onTop('first')).toBe('Tester: first')
  })

  it('follows old marks on a turned frame, and shows no ink but the one one looks at', async () => {
    const on = frame('one', 0, { rotation: 90 })
    await show([on], [oldMark('old', 'red', on)])
    await waitForInk(page, 0)
    const [from, to] = await Promise.all([onScreen(page, { x: 60, y: 60 }), onScreen(page, { x: 160, y: 100 })])
    const pin = await stillBox(page, pinOf('old'))
    expect([pin.x - to.x, pin.y + pin.height - from.y].every((d) => Math.abs(d) < 1.5)).toBe(true)
    await pointAt(page, pinOf('old'))
    await waitForInk(page, 1)
    const [ink] = await inkBoxes(page)
    expect([ink!.x - from.x, ink!.y - from.y].every((d) => Math.abs(d) < 1.5)).toBe(true)
  })

  it('moves the view to a pin out of sight that the keyboard reaches, and scrolls no box', async () => {
    await show(
      [frame('one', 0)],
      [note('here', { frameId: 'one', x: 40, y: 200, at: 2 }), note('far', { pageId: 'c:page1', x: 9_000, y: 40 })],
    )
    const before = await camera()
    await page.focus(pinOf('here'))
    await page.keyboard.press('Tab')
    expect(await focusName(page)).toBe('Tester: far')
    const { x, y } = centre(await stillBox(page, pinOf('far')))
    expect([x > 0 && x < 1440, y > 48 && y < 900]).toEqual([true, true])
    expect(await camera()).toBeLessThan(before - 5_000)
    const scrolled = await page.evaluate(() =>
      [...document.querySelectorAll('*')]
        .filter((el) => el.querySelector('.world') && (el.scrollLeft || el.scrollTop))
        .map((el) => el.className),
    )
    expect(scrolled).toEqual([])
  })

  it('leaves Tab to the next thing while one is picked, and Escape puts one thing away at a time', async () => {
    const two = '<body><p id="a" data-doop-id="aaaaaa">A</p><p id="b" data-doop-id="bbbbbb">B</p></body>'
    await show([frame('one', 0, { html: two })], [note('here', { frameId: 'one', x: 300, y: 200 })])
    await page.waitForFunction(() => document.querySelector('iframe')?.contentDocument !== undefined)
    const pick = (selector: string) =>
      set({
        selectedElement: { frameId: 'one', selector },
        selectedElements: [{ frameId: 'one', selector }],
        selectedIds: [],
      })
    await pick('#a')
    await page.keyboard.press('Tab')
    expect(await focusName(page)).toBeNull()

    await page.keyboard.press('c')
    await isTool('comment')
    await page.click(pinOf('here'))
    await page.waitForSelector(`${THREAD} textarea`)
    /* a click on a pin with the Comment tool opens it, and leaves no second one */
    expect(await page.$('[data-mark-window]')).toBeNull()
    await page.click(`${THREAD} textarea`)
    await page.keyboard.type('@')
    await page.waitForSelector(`${THREAD} [role="listbox"]`)
    await page.keyboard.press('Escape')
    await page.waitForSelector(`${THREAD} [role="listbox"]`, { hidden: true })
    expect(await page.$(THREAD)).not.toBeNull()
    await page.keyboard.press('Escape')
    await page.waitForSelector(THREAD, { hidden: true })
    await isTool('comment')
    await page.keyboard.press('Escape')
    await isTool('select')
  })

  it('lets a press on a pin move the view, draw or open, by the tool', async () => {
    await show([frame('one', 0)], [note('here', { frameId: 'one', x: 200, y: 150 })])
    const drag = async (button: 'left' | 'middle' = 'left') => {
      const at = centre(await stillBox(page, pinOf('here')))
      const before = await camera()
      await page.mouse.move(at.x, at.y)
      await page.mouse.down({ button })
      await page.mouse.move(at.x + 60, at.y + 30, { steps: 5 })
      await page.mouse.up({ button })
      await nextFrames(page)
      return Math.round((await camera()) - before)
    }
    await page.keyboard.press('h')
    await isTool('hand')
    expect(await drag()).toBe(60)
    await page.keyboard.press('v')
    await isTool('select')
    expect(await drag('middle')).toBe(60)
    await page.mouse.move(700, 700)
    await page.keyboard.down('Space')
    expect(await drag()).toBe(60)
    await page.keyboard.up('Space')
    expect(await page.$(THREAD)).toBeNull()
    /* with the pen a still press opens it, beside it, and a stroke may start on it */
    await page.keyboard.press('m')
    await isTool('mark')
    await page.mouse.move(700, 700)
    await page.click(pinOf('here'))
    await page.waitForSelector(THREAD)
    expect(apart(await stillBox(page, THREAD), await stillBox(page, pinOf('here')))).toBe(true)
    await page.keyboard.press('Escape')
    await page.waitForSelector(THREAD, { hidden: true })
    expect(await drag()).toBe(0)
    await page.waitForSelector('[data-mark-window]')
    await waitForInk(page, 1)
  })

  it('opens a thread over the cards of the agents, never under one', async () => {
    await show([frame('one', 0)], [note('low', { frameId: 'one', x: 200, y: 280 })])
    await set({ viewport: { x: 300, y: 380, zoom: 1 } })
    await page.click(pinOf('low'))
    const alone = await stillBox(page, THREAD)
    /* they come while it is open, and it goes up; they go, and it comes back */
    await set(runs(2))
    await page.waitForFunction((n) => document.querySelectorAll('[data-run-card]').length === n, {}, 2)
    await still(page)
    const thread = await stillBox(page, THREAD)
    const cards = (await groupOf(page, CARDS))!
    expect(alone.y + alone.height, 'it would lie under them').toBeGreaterThan(cards.top)
    expect(thread.y + thread.height).toBeLessThanOrEqual(cards.top)
    expect(apart(thread, await stillBox(page, pinOf('low')))).toBe(true)
    await set({ runs: [] })
    await expect.poll(async () => (await boxesOf(page, CARDS)).length).toBe(0)
    await expect.poll(async () => (await stillBox(page, THREAD)).y).toBe(alone.y)
  })

  it('hides with ⇧C, and shows while a tool leaves comments', async () => {
    await show([frame('one', 0)], [note('here', { frameId: 'one', x: 200, y: 150 })])
    const toggle = async () => {
      await page.keyboard.down('Shift')
      await page.keyboard.press('KeyC')
      await page.keyboard.up('Shift')
    }
    await toggle()
    await page.waitForSelector('[data-comment-pin]', { hidden: true })
    for (const [key, tool] of [
      ['m', 'mark'],
      ['c', 'comment'],
    ] as const) {
      await page.keyboard.press(key)
      await isTool(tool)
      await page.waitForSelector('[data-comment-pin]')
      await page.keyboard.press('v')
      await page.waitForSelector('[data-comment-pin]', { hidden: true })
    }
    await toggle()
    await page.waitForSelector('[data-comment-pin]')
  })

  it('moves the view over two hundred comments without touching one of them', async () => {
    const many = Array.from({ length: 200 }, (_, i) =>
      note(`n${i}`, { frameId: 'one', x: (i % 20) * 20, y: Math.floor(i / 20) * 30, at: i }),
    )
    await show([frame('one', 0)], many)
    expect(await page.$$('[data-comment-pin]')).toHaveLength(200)
    await page.evaluate(() => window.canvasPageHarness.settled())
    /* React writes a prop of an element each time it draws it again: one ref to follow */
    const changes = await page.evaluate(async () => {
      const layer = document.querySelector('[data-comment-pins]')!
      const fibers = () => {
        const key = Object.keys(layer).find((k) => k.startsWith('__reactFiber$'))!
        return (layer as unknown as Record<string, { child: unknown; alternate: unknown }>)[key]!
      }
      const before = [fibers().child, fibers().alternate]
      let seen = 0
      const observer = new MutationObserver((all) => (seen += all.length))
      observer.observe(layer, { subtree: true, childList: true, attributes: true, characterData: true })
      for (let i = 1; i <= 30; i++) {
        window.canvasPageHarness.set({ viewport: { x: 300 + i * 4, y: 200 + i, zoom: 1 + i / 30 } })
        await new Promise(requestAnimationFrame)
      }
      const after = [fibers().child, fibers().alternate]
      observer.disconnect()
      return { seen, same: before[0] === after[0] && before[1] === after[1] }
    })
    expect(changes).toEqual({ seen: 0, same: true })
  })

  it('says a pin once to a reader, and gives its words, also when it has none', async () => {
    await show([frame('one', 0)], [oldMark('', 'blue', frame('one', 0), { from: 'Rui Costa', fromUserId: 'rui' })])
    const [name] = await pinNames(page)
    expect(name).toMatch(/^Rui Costa: Idea: \S/)
    await pointAt(page, '[data-comment-pin]')
    await page.waitForSelector(TIP)
    expect(await page.$eval('[data-comment-pin]', (el) => el.getAttribute('aria-describedby'))).toBeNull()
  })
})
