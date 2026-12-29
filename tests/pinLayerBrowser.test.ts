import { beforeEach, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot.ts'
import type { InkStroke, MarkColor } from '../shared/reviewInk.ts'
import type { ElementComment, Frame } from '../shared/types.ts'
import { nextFrames, pagePerTest } from './browser.ts'
import { CARDS, boxesOf, groupOf, runs, still } from './barStackRig.ts'
import { canvasFrame, prepareCanvasPage, showCanvasPage } from './canvasPageFixture.ts'
import {
  apart,
  centre,
  focusName,
  inkBoxes,
  inkUnder,
  onScreen,
  pinEdges,
  pinNames,
  pinOf,
  pointAt,
  stillBox,
  THREAD,
  TIP,
  TIP_BOX,
  waitForInk,
} from './pinRig.ts'
import { screenPixels } from './screenPixels.ts'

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

type Line = [number, number][]
/** A loop as a hand draws one, round a box. */
const loop = (x: number, y: number, width: number, height: number): Line =>
  Array.from({ length: 41 }, (_, i) => {
    const turn = (i / 40) * 2 * Math.PI
    return [x + (width / 2) * (1 + Math.cos(turn)), y + (height / 2) * (1 + Math.sin(turn))]
  })
/** A drawing of now: on a frame in the px of the frame, or off every frame. */
function drawing(id: string, lines: Line[], more: { on?: Frame; kind?: InkStroke['kind'] } = {}) {
  const local = lines.map((line) => line.map(([x, y]) => ({ x, y })))
  const all = local.flat()
  const [x, y] = [Math.min(...all.map((p) => p.x)), Math.min(...all.map((p) => p.y))]
  const box = { x, y, width: Math.max(...all.map((p) => p.x)) - x, height: Math.max(...all.map((p) => p.y)) - y }
  return note(id, {
    ...{ pageId: 'c:page1', x, y },
    ink: {
      color: 'red',
      strokes: local.map((points) => ({ kind: more.kind ?? 'pen', points, ground: 'light' })),
      bbox: box,
      ...(more.on && { frameId: more.on.id, local, localBbox: box, turn: more.on.rotation ?? 0 }),
    },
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
  const openColumns = async () => {
    await set({ columnOpen: true, rightColumnOpen: true })
    await page.waitForSelector('[data-right-column]')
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
    /* and the page has no number, no note and no count of them. What the checks found is told to a screen
       reader in the line over the frame, once they have run: nobody sees it */
    await page.waitForSelector('[data-frame-title] .sr-only')
    await page.addStyleTag({ content: '[data-frame-title] .sr-only { display: none }' })
    expect(await page.$eval('.stage', (el) => (el as HTMLElement).innerText.match(/\b[1-9]\b/))).toBeNull()
  })

  const rest = () => page.evaluate(() => window.canvasPageHarness.settled())
  /** Sharp, or the pixels that are not: a black one first, as many as a line of 1px has on this
   *  screen, then almost the colour of the pin. A round side leaves a little of its neighbours. */
  const sharpness = (edges: Record<string, string[]>, density = 1) =>
    Object.fromEntries(
      Object.entries(edges).map(([side, line]) => {
        const light = line.map((one) => parseInt(one.slice(1, 3), 16))
        const wide = Math.floor(density)
        const isSharp =
          light.length >= wide &&
          light.every((red, i) => (i < wide ? red <= 0x38 : i === wide && (red >= 0xc0 || density % 1 > 0)))
        return [side, isSharp ? 'sharp' : line.join(' ')]
      }),
    )
  const SHARP = { left: 'sharp', right: 'sharp', top: 'sharp', bottom: 'sharp' }

  it('has an edge of one black pixel, at any zoom and any place, once the canvas is still', async () => {
    const on = frame('one', 0, { height: 600, width: 600 })
    const clicked = note('clicked', { frameId: 'one', x: 101.37, y: 150.61 })
    const drawn = drawing('drawn', [loop(60.3, 350.2, 200.4, 60.9)], { on })
    await show([on], [clicked, drawn])
    const sides = async (words: string) => sharpness(await pinEdges(page, pinOf(words), 1))
    const edges = async () => {
      await rest()
      return [await sides('clicked'), await sides('drawn')]
    }
    for (const zoom of [0.71, 1, 1.37]) {
      await set({ viewport: { x: 420.33, y: 100.71, zoom } })
      expect(await edges(), `zoom ${zoom}`).toEqual([SHARP, SHARP])
    }

    /* its frame goes elsewhere, takes another size, is turned */
    await set({ viewport: { x: 420.33, y: 100.71, zoom: 0.71 } })
    for (const more of [{ x: 13.4, y: 7.7 }, { width: 640.5 }, { rotation: 7 }]) {
      const frames = [{ ...on, ...more }]
      await page.evaluate((frames) => {
        const { canvas } = window.canvasPageHarness.get()
        window.canvasPageHarness.set({ canvas: { ...canvas!, frames } })
      }, frames)
      expect((await edges())[1], JSON.stringify(more)).toEqual(SHARP)
    }

    /* the pin is under somebody's hand, and left there */
    await set({ comments: [{ ...clicked, x: 133.33, y: 98.2 }, drawn] })
    expect((await edges())[0], 'put elsewhere').toEqual(SHARP)
    await page.setViewport({ width: 1307, height: 811 })
    expect(await edges(), 'another window').toEqual([SHARP, SHARP])
  })

  it.each([1.25, 1.5, 2])('has it on a screen of %s pixels for one', async (density) => {
    await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: density })
    await show([frame('one', 0)], [note('clicked', { frameId: 'one', x: 101.37, y: 150.61 })])
    for (const zoom of [0.71, 1.37]) {
      await set({ viewport: { x: 420.33, y: 100.71, zoom } })
      await rest()
      const edges = await pinEdges(page, pinOf('clicked'), density)
      expect(sharpness(edges, density), `zoom ${zoom}`).toEqual(SHARP)
    }
  })

  const LONG =
    'mais discreto, só um link, e com menos peso que o botão verde ao lado, para que a pessoa veja primeiro o outro'
  const turned = frame('one', 0, { rotation: 30 })
  const TIPS: [string, ElementComment, { x?: number; y?: number; zoom?: number; frames?: Frame[] }][] = [
    ['a loop', drawing('d', [loop(0, 0, 170, 60)]), {}],
    [
      'a line',
      drawing('d', [
        [
          [0, 0],
          [90, 2],
          [200, 0],
        ],
      ]),
      {},
    ],
    [
      'an arrow',
      drawing(
        'd',
        [
          [
            [0, 160],
            [180, 0],
          ],
        ],
        { kind: 'arrow' },
      ),
      {},
    ],
    [
      'an arrow that points down',
      drawing(
        'd',
        [
          [
            [180, 0],
            [0, 160],
          ],
        ],
        { kind: 'arrow' },
      ),
      {},
    ],
    [
      'several strokes',
      drawing('d', [
        loop(0, 0, 90, 40),
        [
          [40, 90],
          [150, 70],
        ],
      ]),
      {},
    ],
    ['a loop, close', drawing('d', [loop(0, 0, 60, 20)]), { zoom: 4 }],
    ['a loop, from far', drawing('d', [loop(0, 0, 500, 200)]), { zoom: 0.3 }],
    [
      'ink as big as a frame',
      drawing('d', [loop(2, 2, 396, 296)], { on: frame('one', 0) }),
      { frames: [frame('one', 0)] },
    ],
    ['a loop bigger than the window', drawing('d', [loop(-900, 0, 1200, 1100)]), { x: 780, y: 120 }],
    ['a frame that is turned', drawing('d', [loop(100, 100, 170, 60)], { on: turned }), { frames: [turned] }],
    ['the right column', drawing('d', [loop(0, 0, 170, 60)]), { x: 915 }],
    ['the left column', drawing('d', [loop(0, 0, 60, 40)]), { x: 300 }],
    ['the head', drawing('d', [loop(0, 0, 170, 60)]), { y: 85 }],
    ['the bar', drawing('d', [loop(0, 0, 170, 60)]), { y: 755 }],
    ['three lines', { ...drawing('d', [loop(0, 0, 170, 60)]), text: LONG, from: 'Inês', fromUserId: 'i' }, {}],
    [
      'three lines, in a corner',
      { ...drawing('d', [loop(0, 0, 90, 60)]), text: LONG, from: 'Inês', fromUserId: 'i' },
      { x: 990, y: 740 },
    ],
  ]
  it('opens its tip off what was drawn, and between the columns, for each shape and each place', async () => {
    await show([frame('one', 0)], [note('first', { frameId: 'one', x: 1, y: 1 })])
    await openColumns()
    for (const [name, comment, { x = 600, y = 300, zoom = 1, frames = [] }] of TIPS) {
      /* in steps, as a hand: a tip waits to see where the pointer goes */
      await page.mouse.move(330, 880, { steps: 4 })
      await page.waitForSelector(TIP_BOX, { hidden: true })
      await page.evaluate(
        (comments, frames, viewport) => {
          const { canvas } = window.canvasPageHarness.get()
          window.canvasPageHarness.set({ comments, viewport, canvas: { ...canvas!, frames } })
        },
        [comment],
        frames,
        { x, y, zoom },
      )
      await pointAt(page, '[data-comment-pin]')
      await page.waitForSelector(TIP)
      await waitForInk(page, 1)
      const tip = await stillBox(page, TIP_BOX)
      expect(await inkUnder(page, tip), name).toBe(0)
      expect(apart(tip, await stillBox(page, '[data-comment-pin]')), `${name}: its pin`).toBe(true)
      for (const side of ['[data-left-column]', '[data-right-column]', '[data-editor-bar]'])
        expect(apart(tip, await stillBox(page, side)), `${name}: ${side}`).toBe(true)
      expect(tip.y, `${name}: the head`).toBeGreaterThanOrEqual(48)
    }
  }, 60_000)

  it('keeps its tip off the ink with the keyboard, and while the camera moves', async () => {
    await show([frame('one', 2000)], [drawing('d', [loop(0, 0, 170, 60)])])
    await openColumns()
    await page.mouse.move(330, 880)
    for (let i = 0; i < 150 && !(await focusName(page))?.includes('Tester: d'); i++) await page.keyboard.press('Tab')
    await page.waitForSelector(TIP)
    const pin = await page.$('[data-comment-pin]')
    const steps = [
      { x: 500, y: 250, zoom: 1 },
      { x: 930, y: 250, zoom: 1 },
      { x: 930, y: 750, zoom: 1 },
      { x: 500, y: 400, zoom: 1.8 },
    ]
    for (const viewport of steps) {
      await set({ viewport })
      const tip = await stillBox(page, TIP_BOX)
      const said = JSON.stringify({ viewport, tip })
      expect(await inkUnder(page, tip), said).toBe(0)
      expect(apart(tip, await stillBox(page, '[data-comment-pin]')), said).toBe(true)
      expect(apart(tip, await stillBox(page, '[data-right-column]')), said).toBe(true)
    }
    expect(await pin!.evaluate((el) => el === document.activeElement)).toBe(true)
  })

  it('keeps the tip of a click under its pin', async () => {
    await show([frame('one', 0)], [note('here', { frameId: 'one', x: 200, y: 150 })])
    await pointAt(page, pinOf('here'))
    await page.waitForSelector(TIP)
    const [tip, pin] = [await stillBox(page, TIP_BOX), await stillBox(page, pinOf('here'))]
    expect(Math.abs(centre(tip).x - centre(pin).x)).toBeLessThanOrEqual(1)
    expect(Math.round(tip.y - pin.y - pin.height)).toBe(7)
  })

  it('has one square at its top right corner that says who is on it, whole at every zoom, over its neighbours', async () => {
    const claude = (claimedAt?: number) => ({
      ...{ forAgent: true as const, targetAgent: 'Claude Code' },
      ...(claimedAt && { claimedBy: 'Claude Code', claimedAt }),
    })
    const on = { frameId: 'one', y: 150 }
    await show(
      [frame('one', 0)],
      [
        note('waits', { ...on, x: 60, at: 1, ...claude() }),
        note('in hand', { ...on, x: 130, at: 2, ...claude(5) }),
        note('after', { ...on, x: 200, at: 3, ...claude(6), from: 'Rui Costa', fromUserId: 'rui' }),
        note('stopped', { ...on, x: 270, at: 4, ...claude(4), failedAt: 9, failureReason: 'It went away.' }),
        note('free', { ...on, x: 340, at: 5 }),
        /* a corner of the frame, half out of it, and a newer pin that lies on the corner of the first */
        note('edge', { frameId: 'one', x: 400, y: 0, at: 6, ...claude() }),
        note('neighbour', { frameId: 'one', x: 70, y: 138, at: 7 }),
      ],
    )
    const COLOURS = { waits: '#ffffff', 'in hand': '#10cbff', after: '#ffffff', stopped: '#b4232c', edge: '#ffffff' }
    for (const zoom of [1, 4]) {
      await set({ viewport: { x: 300, y: 200, zoom } })
      await rest()
      for (const [words, colour] of Object.entries(COLOURS)) {
        const pin = await stillBox(page, pinOf(words))
        if (pin.x > 1300 || pin.y > 800) continue
        /* 10px with an edge of one black pixel, 3px out of the pin */
        const square = await screenPixels(page, { x: pin.x + 17, y: pin.y - 3, width: 10, height: 10 })
        expect([square[5]![5], square[0]![5], square[5]![9]], `${words} at ${zoom}`).toEqual([
          colour,
          '#0b0b0c',
          '#0b0b0c',
        ])
      }
    }
    await set({ viewport: { x: 300, y: 200, zoom: 0.3 } })
    const sizes = await page.$$eval('[data-agent-square]', (all) =>
      all.map((el) => Math.round(el.getBoundingClientRect().width)),
    )
    expect(sizes).toEqual([10, 10, 10, 10, 10])
    /* the pins keep their letter and their colour, and their names say the squares */
    const pins = await page.$$eval('[data-comment-pin]', (all) =>
      all.map((el) => `${el.textContent} ${el.getAttribute('aria-label')}`).sort(),
    )
    expect(pins).toEqual([
      'R Rui Costa: after. Next for Claude Code',
      'T Tester: edge. Waiting for Claude Code',
      'T Tester: free',
      'T Tester: in hand. Claude Code is on it',
      'T Tester: neighbour',
      'T Tester: stopped. Claude Code did not finish',
      'T Tester: waits. Waiting for Claude Code',
    ])
  })

  it('shows the ink of the comment an agent is on, then of the next one, and hides it with the pins', async () => {
    const line = (at: number): Line => [
      [40, at],
      [240, at],
    ]
    const taken = (id: string, at: number, claimedAt: number) => ({
      ...drawing(id, [line(at)], { on: frame('one', 0) }),
      ...{ forAgent: true as const, targetAgent: 'Diazo', claimedBy: 'Diazo', claimedAt },
    })
    const [one, two] = [taken('one', 80, 1), taken('two', 180, 2)]
    await show([frame('one', 0)], [two, one])
    const top = async () => {
      await waitForInk(page, 1)
      return Math.round((await inkBoxes(page))[0]!.y)
    }
    expect(await top()).toBe(280)
    await set({ comments: [two, { ...one, resolvedAt: 5, resolvedBy: 'Diazo' }] })
    expect(await top()).toBe(380)
    /* twice: this browser keeps the choice, for the tests after this one too */
    for (const shown of [0, 1]) {
      await page.keyboard.down('Shift')
      await page.keyboard.press('KeyC')
      await page.keyboard.up('Shift')
      await waitForInk(page, shown)
    }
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

    await page.keyboard.press('m')
    await isTool('mark')
    await page.click(pinOf('here'))
    await page.waitForSelector(`${THREAD} textarea`)
    /* a click on a pin with Mark opens it, and leaves no second one */
    expect(await page.$('[data-mark-window]')).toBeNull()
    await page.click(`${THREAD} textarea`)
    await page.keyboard.type('@')
    await page.waitForSelector('[data-mention-list]')
    await page.keyboard.press('Escape')
    await page.waitForSelector('[data-mention-list]', { hidden: true })
    expect(await page.$(THREAD)).not.toBeNull()
    await page.keyboard.press('Escape')
    await page.waitForSelector(THREAD, { hidden: true })
    await isTool('mark')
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

  it('hides with ⇧C, and shows while Mark is on, taken by either of its keys', async () => {
    await show([frame('one', 0)], [note('here', { frameId: 'one', x: 200, y: 150 })])
    const toggle = async () => {
      await page.keyboard.down('Shift')
      await page.keyboard.press('KeyC')
      await page.keyboard.up('Shift')
    }
    await toggle()
    await page.waitForSelector('[data-comment-pin]', { hidden: true })
    for (const key of ['m', 'c'] as const) {
      await page.keyboard.press(key)
      await isTool('mark')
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
