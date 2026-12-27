import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot.ts'
import type { InkGround } from '../shared/reviewInk.ts'
import type { Canvas, ElementComment, Frame } from '../shared/types.ts'
import { EditorRig, type EditorPerson } from './editorRig.ts'
import { pointAt } from './pinRig.ts'
import { screenPixels } from './screenPixels.ts'

/* What ink looks like over what it lies on, read on the screen: one reads the words
   under it on something light, and it hides nothing it would be lost on. */

const YELLOW = [255, 255, 45]
const PINK = [243, 196, 212]
const BLACK = [0, 0, 0]

const PICTURE = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"><rect width="9" height="9" fill="#fff"/></svg>')}`
const word = '<p style="margin:20px 30px;font:700 100px/1 Arial;color:#000">HHH</p>'
const body = (style: string, html: string) =>
  `<!doctype html><html><body style="margin:0;${style}">${html}</body></html>`
const box = (x: number, style: string, html = '') =>
  `<div style="position:absolute;left:${x}px;top:20px;width:110px;height:100px;font:700 30px/100px Arial;${style}">${html}</div>`

const FRAMES = {
  white: { x: 0, y: 0, html: body('background:#fff', word) },
  black: { x: 0, y: 180, html: body('background:#000', word) },
  /* words put straight on the canvas: the page is what is behind them */
  words: {
    x: 0,
    y: 360,
    html: `<!doctype html><html><body data-doop-canvas-element="true" style="margin:0"><div data-doop-drawing="text" style="height:140px">${word}</div></body></html>`,
  },
  day: {
    x: 460,
    y: 0,
    html: body(
      'background:#fff',
      box(10, 'background:#101014;color:#fff', '18:42') +
        `<img src="${PICTURE}" style="position:absolute;left:140px;top:20px;width:110px;height:100px">` +
        box(270, 'background:linear-gradient(#fff,#eee)', 'Hill'),
    ),
  },
  night: {
    x: 460,
    y: 180,
    html: body(
      'background:#101014',
      `<button style="all:unset;${'position:absolute;left:20px;top:30px;width:150px;height:80px;background:#fff;font:700 24px/80px Arial;text-align:center'}">Start</button>`,
    ),
  },
} as const
type Name = keyof typeof FRAMES
const SIZE = { width: 400, height: 140 }

describe.skipIf(!findBrowserPath())('ink over the page', { timeout: 40_000 }, () => {
  let rig: EditorRig
  let ann: EditorPerson
  let light: Page
  let dark: Page
  let canvas: Canvas
  const frameIds: Partial<Record<Name, string>> = {}

  const near = (a: readonly number[], b: readonly number[]) => a.every((v, i) => Math.abs(v - b[i]!) <= 3)
  const rgb = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16))

  /** Where a point of a frame is on the screen, in the frame's px. */
  async function onScreen(page: Page, name: Name, x: number, y: number) {
    return page.evaluate(
      (x, y) => {
        const world = document.querySelector('.world')!
        const { left, top } = document.querySelector('.stage')!.getBoundingClientRect()
        const m = new DOMMatrix(getComputedStyle(world).transform)
        const css = parseFloat(getComputedStyle(world).zoom) || 1
        const zoom = Number((world as HTMLElement).style.getPropertyValue('--zoom'))
        return { x: left + m.e * css + x * zoom, y: top + m.f * css + y * zoom, zoom }
      },
      FRAMES[name].x + x,
      FRAMES[name].y + y,
    )
  }
  /** How many times a frame has said what is under the pen. */
  const answers = (page: Page) => page.evaluate(() => (window as unknown as { answers: number }).answers)
  /** The window of the stroke before takes the pen and the wheel once its 1.4 s are
   *  over: a stroke that starts where it stands draws nothing. */
  async function closeWindow(page: Page) {
    if (!(await page.$('[data-mark-window]'))) return
    await page.keyboard.press('Escape')
    await page.waitForSelector('[data-mark-window]', { hidden: true })
  }
  type At = [Name, number, number]
  async function draw(page: Page, points: At[], { lift = true, arrow = false } = {}) {
    await closeWindow(page)
    const [first, ...rest] = await Promise.all(points.map((p) => onScreen(page, ...p)))
    if (arrow) await page.keyboard.down('Shift')
    /* a hand rests before it presses: by then the frame has said what is there, late
       when it has just opened */
    const before = await answers(page)
    await expect
      .poll(
        async () => {
          await page.mouse.move(first!.x + 1, first!.y)
          await page.mouse.move(first!.x, first!.y)
          return answers(page)
        },
        { timeout: 8_000 },
      )
      .toBeGreaterThan(before)
    await page.mouse.down()
    for (const at of rest) await page.mouse.move(at.x, at.y, { steps: 6 })
    if (lift) await page.mouse.up()
    if (arrow) await page.keyboard.up('Shift')
  }
  /** The word of a frame where a stroke crosses it: what is dark there, and what is ink. */
  async function under(page: Page, name: Name, ink: number[]) {
    const [from, to] = await Promise.all([onScreen(page, name, 34, 50), onScreen(page, name, 230, 50)])
    const [row] = await screenPixels(page, {
      x: Math.round(from.x),
      y: Math.round(from.y),
      width: Math.round(to.x - from.x),
      height: 1,
    })
    const read = row!.map(rgb)
    const share = (colour: number[]) => read.filter((p) => near(p, colour)).length / read.length
    return { word: share(BLACK) > 0.2, ink: share(ink) > 0.2, whole: share(ink) === 1 }
  }
  const READ = { word: true, ink: true, whole: false }
  const HIDDEN = { word: false, ink: true, whole: true }
  /** The same, once it is on the screen: a slow machine paints a frame after the ink over it. */
  const looks = (page: Page, name: Name, ink: number[], look: typeof READ, when?: string) =>
    expect.poll(() => under(page, name, ink), { timeout: 8_000, message: when }).toEqual(look)
  /** The same for a drawing that is saved: its ink shows while the pointer is on its pin. */
  async function savedLooks(page: Page, name: Name, ink: number[], look: typeof READ) {
    const drawing = (await drawings()).find((c) => c.ink!.frameId === frameIds[name])
    await page.bringToFront()
    await pointAt(page, `[data-comment-pin="${drawing!.id}"]`)
    await looks(page, name, ink, look)
  }
  /** Ink shows while the pointer is on its pin: here, the last thing drawn. */
  const pointAtLast = async (page: Page) => pointAt(page, `[data-comment-pin="${(await drawings()).at(-1)!.id}"]`)

  const drawings = async () => {
    const room = await ann.client.room(canvas.id)
    room.close()
    const { comments } = room.messages.find((m) => m.type === 'init') as unknown as { comments: ElementComment[] }
    return comments.sort((a, b) => a.at - b.at).filter((c) => c.ink)
  }
  const strokes = async () => (await drawings()).flatMap((c) => c.ink!.strokes)
  /** A colour given to the page, or null for the one of the theme. */
  async function pageColour(color: string | null) {
    const res = await ann.client.put(`/api/canvases/${canvas.id}/pages/${canvas.pages![0]!.id}/background`, { color })
    expect(res.status).toBe(200)
  }
  const pen = async (page: Page) => {
    await page.waitForFunction(() => document.querySelectorAll('[data-frame-surface] iframe').length === 5)
    await page.evaluate(() => {
      const count = Object.assign(window, { answers: 0 })
      window.addEventListener('message', (event) => {
        if ((event.data as { type?: string } | null)?.type === 'doop:ink-ground-result') count.answers++
      })
    })
    await page.keyboard.press('m')
    await page.waitForSelector('[data-tool="mark"][aria-pressed="true"]')
    /* a frame answers before its words are on the screen */
    for (const name of ['white', 'black', 'words'] as const)
      while (!(await under(page, name, YELLOW)).word) await new Promise((done) => setTimeout(done, 50))
  }

  beforeAll(async () => {
    rig = await EditorRig.start()
    ann = await rig.signUp('look-ann@test.dev', 'Ann')
    const ben = await rig.signUp('look-ben@test.dev', 'Ben')
    canvas = (await (await ann.client.post('/api/canvases', { name: 'Ink' })).json()) as Canvas
    for (const [name, frame] of Object.entries(FRAMES)) {
      const res = await ann.client.post(`/api/canvases/${canvas.id}/frames`, { name, ...SIZE, ...frame })
      frameIds[name as Name] = ((await res.json()) as Frame).id
      expect(frameIds[name as Name]).toBeTruthy()
    }
    await ann.client.patch(`/api/canvases/${canvas.id}`, { linkAccess: 'comment' })
    const first = await ben.visit('/', { width: 1400, height: 900 }, 'en')
    await first.evaluate(() => localStorage.setItem('doop-theme', 'dark'))
    ;[light, dark] = await Promise.all([ann.open(canvas.id), ben.open(canvas.id)])
    await Promise.all([pen(light), pen(dark)])
  }, 120_000)
  afterAll(() => rig?.stop())

  it('lets one read a black word on a white frame and on a light page, and is plain on a black one', async () => {
    /* every kind of ink the stroke has had, from the press to the saved comment */
    await light.evaluate(() => {
      const seen: string[] = []
      const read = () =>
        document.querySelectorAll('[data-ink-sheet]').forEach((el) => {
          const kind = (el as HTMLElement).dataset.inkSheet!
          if (seen.at(-1) !== kind) seen.push(kind)
        })
      new MutationObserver(read).observe(document.querySelector('.world')!, { childList: true, subtree: true })
      Object.assign(window, { seen })
    })
    await draw(
      light,
      [
        ['white', 10, 50],
        ['white', 380, 50],
      ],
      { lift: false },
    )
    const kinds = () => light.evaluate(() => (window as unknown as { seen: string[] }).seen)
    expect(await kinds()).toEqual(['see-through'])
    await looks(light, 'white', YELLOW, READ, 'under the pen')
    await light.mouse.up()
    await expect.poll(async () => (await strokes()).map((s) => s.ground), { timeout: 8_000 }).toEqual(['light'])
    expect(await kinds()).toEqual(['see-through'])
    await draw(light, [
      ['black', 10, 50],
      ['black', 380, 50],
    ])
    await draw(light, [
      ['words', 10, 50],
      ['words', 380, 50],
    ])
    await expect
      .poll(async () => (await strokes()).map((s) => s.ground), { timeout: 8_000 })
      .toEqual(['light', 'dark', 'page'])
    /* the window of the last one would stand over the pins */
    await light.keyboard.press('Enter')
    await light.waitForSelector('[data-mark-window]', { hidden: true })
    await savedLooks(light, 'white', YELLOW, READ)
    await savedLooks(light, 'black', YELLOW, HIDDEN)
    await savedLooks(light, 'words', YELLOW, READ)
  })

  it('follows the page of who looks for ink on the page, and never for ink on a frame', async () => {
    await dark.waitForFunction(() => document.querySelectorAll('[data-comment-pin]').length === 3)
    await savedLooks(dark, 'white', PINK, READ)
    await savedLooks(dark, 'black', PINK, HIDDEN)
    await savedLooks(dark, 'words', PINK, HIDDEN)
    /* a colour given to the page after the drawing is the same for everybody */
    await pageColour('#101014')
    await savedLooks(light, 'words', YELLOW, HIDDEN)
    await pageColour('#f0f0e0')
    await savedLooks(dark, 'words', PINK, READ)
    await savedLooks(light, 'white', YELLOW, READ)
    await pageColour(null)
  })

  it('reads what is behind the first thing under each stroke', async () => {
    const before = (await strokes()).length
    const drawn: [At[], InkGround | undefined, { arrow: boolean }?][] = [
      /* over the hour of a dark card, then round the card */
      [
        [
          ['day', 20, 70],
          ['day', 110, 70],
        ],
        'dark',
      ],
      [
        [
          ['day', 4, 14],
          ['day', 126, 14],
          ['day', 126, 126],
          ['day', 4, 126],
          ['day', 4, 18],
        ],
        'light',
      ],
      /* a picture, and a gradient */
      [
        [
          ['day', 150, 70],
          ['day', 240, 70],
        ],
        undefined,
      ],
      [
        [
          ['day', 280, 70],
          ['day', 370, 70],
        ],
        undefined,
      ],
      /* the word of a white button in a dark frame */
      [
        [
          ['night', 40, 70],
          ['night', 150, 70],
        ],
        'light',
      ],
      /* from one light frame to a thing on another, over the page */
      [
        [
          ['white', 380, 120],
          ['day', 260, 128],
        ],
        'page',
        { arrow: true },
      ],
      [
        [
          ['white', 380, 130],
          ['night', 300, 100],
        ],
        'dark',
        { arrow: true },
      ],
    ]
    for (const [points, , how] of drawn) await draw(light, points, how)
    await expect
      .poll(async () => (await strokes()).slice(before).map((s) => s.ground), { timeout: 8_000 })
      .toEqual(drawn.map(([, ground]) => ground))
  })

  it('is 6 wide at every zoom with no edge, and stays one yellow where two strokes cross', async () => {
    /* two strokes of one comment: only the ink of the pin one points at shows */
    const line = (from: [number, number], to: [number, number]) => ({
      kind: 'pen',
      ground: 'light',
      points: [from, to].map(([x, y]) => ({ x: FRAMES.white.x + x, y: FRAMES.white.y + y })),
    })
    const res = await ann.client.post(`/api/canvases/${canvas.id}/marks`, {
      pageId: canvas.pages![0]!.id,
      strokes: [line([270, 100], [350, 100]), line([310, 70], [310, 130])],
    })
    expect(res.status).toBeLessThan(300)
    await light.waitForSelector(`[data-comment-pin="${(await drawings()).at(-1)!.id}"]`)
    for (const wheel of [0, 300, -900]) {
      const at = await onScreen(light, 'white', 310, 100)
      await light.mouse.move(at.x, at.y)
      if (wheel) {
        await light.keyboard.down('Control')
        await light.mouse.wheel({ deltaY: wheel })
        await light.keyboard.up('Control')
        await new Promise((done) => setTimeout(done, 500))
      }
      await pointAtLast(light)
      /* the tip of the pin and its shadow lie over what is measured, and the ink stays without them */
      await light.waitForSelector('[data-pin-tip]')
      await light.keyboard.press('Escape')
      await light.waitForSelector('[data-pin-tip]', { hidden: true })
      /* the ink away from the crossing and the crossing itself, in one picture */
      const look = async () => {
        const [{ x, y, zoom }, cross] = await Promise.all([
          onScreen(light, 'white', 290, 100),
          onScreen(light, 'white', 310, 100),
        ])
        const wanted = Math.max(6, 6 * zoom)
        const [left, reach] = [Math.round(x), Math.ceil(wanted)]
        const pixels = await screenPixels(light, {
          ...{ x: left, y: Math.round(y) - reach },
          ...{ width: Math.round(cross.x) - left + 1, height: reach * 2 },
        })
        const column = pixels.map((row) => rgb(row[0]!))
        const ink = column.filter((p) => near(p, YELLOW)).length
        const isWide = ink >= wanted - 2 && ink <= wanted + 1
        return { column, isWide, middle: pixels[reach]!.at(-1)!, seen: `zoom ${zoom}: ${ink} for ${wanted}` }
      }
      let last = await look()
      /* a slow machine paints the ink after the tip is gone */
      await expect
        .poll(async () => (last.isWide || (last = await look()).isWide ? 'as wide as wanted' : last.seen), {
          timeout: 8_000,
        })
        .toBe('as wide as wanted')
      const { column, middle, seen } = last
      /* from white to yellow and back, and nothing else: no edge, no shadow */
      for (const [r, g] of column) expect(Math.min(r!, g!), seen).toBeGreaterThanOrEqual(252)
      expect(near(rgb(middle), YELLOW), middle).toBe(true)
    }
  })
})
