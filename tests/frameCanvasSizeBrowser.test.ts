import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import puppeteer, { type Browser, type Frame, type Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot'
import { fixtureUrl, pagePerTest, type TestPages } from './browser'

type Message = { type: string; reqId?: string; html?: string }
/* the replay fixture collects every frame message on window.messages; the
   cast is inlined because puppeteer serialises each callback's source */
type Fixture = { messages: Message[]; testReady: boolean; addFrame(): void }
/* what the test pages below put on their own window */
type Art = { size(width: number, height: number): void; paint(): void; painted: number }

/** What a key does in the text that is being edited: other words, and the event that says so. */
function typeOver(text: Element, words: string) {
  if (!(text as HTMLElement).isContentEditable) throw new Error('the text is not being edited')
  text.textContent = words
  text.dispatchEvent(new InputEvent('input', { bubbles: true }))
}

/** A page whose script gives the canvas the pixels of the screen, then draws
 *  a mark in each corner: at another size or scale the picture is another. */
function artPage({
  title = 'Before',
  canvas = '',
  box = false,
  loop = false,
}: { title?: string; canvas?: string; box?: boolean; loop?: boolean } = {}): string {
  const style = box ? '' : '#art{width:200px;height:100px}'
  return `<!doctype html><html><head><style>#art{display:block}${style}</style></head><body>
<h1>${title}</h1><section><canvas id="art"${canvas}></canvas></section><p id="after">After</p>
<script>
  var art = document.getElementById('art'), pen = art.getContext('2d'), wide = 0, high = 0
  window.painted = 0
  window.size = function (width, height) {
    wide = width; high = height
    art.width = width * devicePixelRatio
    art.height = height * devicePixelRatio
    ${box ? "art.style.width = width + 'px'; art.style.height = height + 'px'" : ''}
  }
  window.paint = function () {
    pen.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0)
    pen.clearRect(0, 0, wide, high)
    pen.fillStyle = 'rgb(200, 30, 30)'; pen.fillRect(0, 0, 20, 10)
    pen.fillStyle = 'rgb(30, 30, 200)'; pen.fillRect(wide - 20, high - 10, 20, 10)
    window.painted++
  }
  size(200, 100)
  paint()
  ${loop ? 'requestAnimationFrame(function again() { paint(); requestAnimationFrame(again) })' : ''}
</script></body></html>`
}

type Rig = Awaited<ReturnType<typeof openRig>>

/** A page with one frame in it, on a screen of this density, and the ways to talk to the frame. */
async function openRig(pages: TestPages, density: number) {
  const page = await pages.open()
  await page.setViewport({ width: 900, height: 700, deviceScaleFactor: density })
  await page.goto(fixtureUrl('frameReplay.html'))
  await frameReady(page, 1)
  const frame = page.frames().find((one) => one !== page.mainFrame())!
  let seq = 0
  /* index 0 is the frame under test, 1 the fresh one beside it */
  async function send(message: Record<string, unknown>, index = 0) {
    await page.evaluate(
      (message, index) => document.querySelectorAll('iframe')[index]!.contentWindow!.postMessage(message, '*'),
      message,
      index,
    )
  }
  async function ask(message: Record<string, unknown>, index = 0) {
    const reqId = `canvas-${++seq}`
    await send({ ...message, reqId }, index)
    await page.waitForFunction((id) => (window as unknown as Fixture).messages.some((m) => m.reqId === id), {}, reqId)
  }
  /** Shows a version of the page, as an edit, an undo and a redo all do. */
  const render = (html: string) => ask({ type: 'doop:html', html })
  /** What a frame that opens on this HTML shows; an undo asks for the same one again. */
  const loaded = new Map<string, Awaited<ReturnType<typeof look>>>()
  async function fresh(html: string, wait = 0) {
    const seen = loaded.get(html)
    if (seen) return seen
    await page.evaluate(() => {
      const fixture = window as unknown as Fixture
      fixture.messages = []
      fixture.addFrame()
    })
    await frameReady(page, 1)
    const second = page.frames().at(-1)!
    await ask({ type: 'doop:html', html }, 1)
    await pause(wait)
    await settle(second)
    const canvases = await look(second)
    await page.evaluate(() => document.querySelectorAll('iframe')[1]!.remove())
    loaded.set(html, canvases)
    return canvases
  }
  return { page, frame, send, ask, render, fresh }
}

const frameReady = (page: Page, count: number) =>
  page.waitForFunction(
    (count) =>
      (window as unknown as Fixture).testReady &&
      (window as unknown as Fixture).messages.filter((m) => m.type === 'doop:frame-ready').length >= count,
    { timeout: 60_000 },
    count,
  )

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Lets the scripts that wait for a timer or a frame draw. */
const settle = (frame: Frame) =>
  frame.evaluate(
    () =>
      new Promise<void>((resolve) =>
        setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve())), 10),
      ),
  )

/** Every canvas of a frame as a person sees it, and the colour at its middle ('' when it is empty). */
const look = (frame: Frame) =>
  frame.$$eval('canvas', (all) =>
    all.map((canvas) => {
      const { width, height } = canvas.getBoundingClientRect()
      /* read through a copy: to ask the canvas for its context is what a script does */
      const copy = document.createElement('canvas').getContext('2d')!
      copy.drawImage(canvas, canvas.width / 2, canvas.height / 2, 1, 1, 0, 0, 1, 1)
      const [red = 0, green = 0, blue = 0, alpha = 0] = copy.getImageData(0, 0, 1, 1).data
      const colour = !alpha ? '' : red > 150 ? 'red' : green > 150 ? 'green' : blue > 150 ? 'blue' : 'black'
      return { box: [width, height], pixels: [canvas.width, canvas.height], picture: canvas.toDataURL(), colour }
    }),
  )

/* A script that draws in a canvas sets its size on the element, where the
   frame's HTML has none. A change to the page is applied to the live
   document, and used to take that size away with the drawing: the canvas
   went back to 300 x 150 while its script kept drawing at the old scale. */
describe.skipIf(!findBrowserPath())('a canvas sized by the page’s own script', () => {
  const pages = pagePerTest()
  let page: Page
  let frame: Frame
  let send: Rig['send']
  let ask: Rig['ask']
  let render: Rig['render']
  beforeEach(async () => {
    /* two pixels a point, where the canvas's pixels and its box differ */
    ;({ page, frame, send, ask, render } = await openRig(pages, 2))
  }, 60_000)

  /** What the person sees of the canvas: its box, its pixels, its picture. */
  const shown = () =>
    frame.$eval('#art', (el) => {
      const canvas = el as HTMLCanvasElement
      const { width, height } = canvas.getBoundingClientRect()
      return { box: [width, height], pixels: [canvas.width, canvas.height], picture: canvas.toDataURL() }
    })
  const pixels = async () => (await shown()).pixels
  const box = async () => (await shown()).box
  const title = () => frame.$eval('h1', (el) => el.textContent)
  /** Waits until the page has drawn twice more: whatever it drew before is gone. */
  async function drawnAgain() {
    const from = await frame.evaluate(() => (window as unknown as Art).painted)
    await frame.waitForFunction((from) => (window as unknown as Art).painted >= from + 2, {}, from)
  }
  /** The document the frame sends to be saved, once `act` has edited it. */
  async function savedAfter(act: () => Promise<void>) {
    await page.evaluate(() => {
      ;(window as unknown as Fixture).messages = []
    })
    await act()
    await page.waitForFunction(() => (window as unknown as Fixture).messages.some((m) => m.type === 'doop:edited'))
    return page.evaluate(
      () => (window as unknown as Fixture).messages.filter((m) => m.type === 'doop:edited').at(-1)!.html!,
    )
  }

  it.each([
    ['drawn once', {}],
    ['drawn at every frame', { loop: true }],
    ['drawn once, its box set by the script too', { box: true }],
    ['drawn at every frame, its box set by the script too', { box: true, loop: true }],
  ])('looks the same after an edit elsewhere, its undo and its redo: %s', async (_, options) => {
    await render(artPage(options))
    const before = await shown()
    expect(before).toMatchObject({ box: [200, 100], pixels: [400, 200] })

    for (const words of ['After an edit', 'Before', 'After an edit']) {
      await render(artPage({ ...options, title: words }))
      if ('loop' in options) await drawnAgain()
      expect(await title()).toBe(words)
      expect(await shown()).toEqual(before)
    }
  })

  it('keeps a size the script gives it later', async () => {
    await render(artPage({ box: true }))
    await render(artPage({ box: true, title: 'One edit' }))
    await frame.evaluate(() => {
      ;(window as unknown as Art).size(120, 60)
      ;(window as unknown as Art).paint()
    })
    const resized = await shown()
    expect(resized).toMatchObject({ box: [120, 60], pixels: [240, 120] })

    await render(artPage({ box: true, title: 'Another edit' }))
    expect(await shown()).toEqual(resized)
  })

  it('takes a size the HTML changes, and keeps the script’s where the HTML did not change', async () => {
    const first = ' width="50" height="40"'
    await render(artPage({ canvas: first }))
    expect(await pixels()).toEqual([400, 200])
    await render(artPage({ canvas: first, title: 'Same size' }))
    expect(await pixels()).toEqual([400, 200])

    await render(artPage({ canvas: ' width="90" height="40"' }))
    expect(await pixels()).toEqual([90, 200])
  })

  it('goes back to the script’s size when a change of the HTML’s is undone', async () => {
    const wider = artPage({ box: true, canvas: ' width="90" style="width:90px"' })
    await render(artPage({ box: true }))
    await render(wider)
    expect(await shown()).toMatchObject({ box: [90, 100], pixels: [90, 200] })
    await render(artPage({ box: true }))
    expect(await shown()).toMatchObject({ box: [200, 100], pixels: [400, 200] })
    await render(wider)
    expect(await shown()).toMatchObject({ box: [90, 100], pixels: [90, 200] })
  })

  it('gives a canvas no script has sized what the HTML says, and nothing once it says nothing', async () => {
    const plain = (canvas: string) => `<section><canvas id="art"${canvas}></canvas></section>`
    await render(plain(' width="80" height="40" style="width:160px"'))
    expect(await shown()).toMatchObject({ box: [160, 80], pixels: [80, 40] })
    await render(plain(' width="60" height="40" style="width:120px"'))
    expect(await shown()).toMatchObject({ box: [120, 80], pixels: [60, 40] })
    await render(plain(''))
    expect(await shown()).toMatchObject({ box: [300, 150], pixels: [300, 150] })
  })

  it('keeps a width set from the panel until it is saved, and finds the script’s again without it', async () => {
    await render(artPage({ box: true }))
    const saved = await savedAfter(async () => {
      await ask({ type: 'doop:style', selector: '#art', styles: { width: '260px' } })
      expect(await box()).toEqual([260, 100])
      await render(artPage({ box: true, title: 'An edit' }))
      expect(await box()).toEqual([260, 100])
    })
    expect(saved).toContain('style="width: 260px;"')
    await render(artPage({ box: true, title: 'Another edit' }))
    expect(await box()).toEqual([200, 100])
  })

  it('drops the width of a drag at a render, shows the drag again, and cancels to the script’s', async () => {
    await render(artPage({ box: true }))
    await ask({ type: 'doop:style-gesture', selector: '#art', phase: 'begin' })
    await ask({ type: 'doop:style', selector: '#art', styles: { width: '230px' } })
    await ask({ type: 'doop:style', selector: '#art', styles: { width: '260px' } })
    await render(artPage({ box: true, title: 'An edit by someone else' }))
    expect(await box()).toEqual([260, 100])
    await ask({ type: 'doop:style-gesture', selector: '#art', phase: 'cancel' })
    expect(await box()).toEqual([200, 100])
    await render(artPage({ box: true, title: 'Another edit' }))
    expect(await box()).toEqual([200, 100])
  })

  it('leaves the script’s size out of a document edited by hand, and keeps the person’s', async () => {
    await render(artPage({ box: true, canvas: ' height="40"' }))
    const typed = await savedAfter(async () => {
      await send({ type: 'doop:edit', on: true, selector: 'h1' })
      await frame.$eval('h1', typeOver, 'Before noon')
      await send({ type: 'doop:edit', on: false })
    })
    expect(typed).toContain('Before noon')
    expect(typed).toContain('<canvas id="art" height="40"></canvas>')

    const dragged = await savedAfter(async () => {
      await ask({ type: 'doop:style-gesture', selector: '#art', phase: 'begin' })
      await ask({ type: 'doop:style', selector: '#art', styles: { width: '260px' } })
      await ask({ type: 'doop:style-gesture', selector: '#art', phase: 'commit' })
    })
    expect(dragged).toContain('<canvas id="art" height="40" style="width: 260px;"></canvas>')
    /* the page on screen was only read */
    expect(await shown()).toMatchObject({ box: [260, 100], pixels: [400, 200] })

    /* the drag is saved: other edits keep it, its undo finds the script's */
    await render(dragged.replace('Before', 'After the drag'))
    expect(await box()).toEqual([260, 100])
    await render(artPage({ box: true, canvas: ' height="40"' }))
    expect(await box()).toEqual([200, 100])
  })
})

type When = 'at once' | 'at every frame' | 'later'
const COLOUR = { red: 'rgb(220, 20, 20)', green: 'rgb(20, 180, 20)', blue: 'rgb(20, 20, 220)', black: 'rgb(9, 9, 9)' }
type Colour = keyof typeof COLOUR

/** A script that starts from the size it finds and draws at two pixels a point
 *  at least, as chart libraries do: run twice on one canvas, it doubles it. */
function chartScript(find: string, colour: Colour, when: When = 'at once'): string {
  const draw = `var r = Math.max(2, devicePixelRatio), w = c.width, h = c.height
    c.width = w * r; c.height = h * r; c.style.width = w + 'px'; c.style.height = h + 'px'
    var g = c.getContext('2d'); g.scale(r, r)
    function paint() { g.fillStyle = '${COLOUR[colour]}'; g.fillRect(10, 10, w - 20, h - 20) }
    paint()${when === 'at every frame' ? '; requestAnimationFrame(function again() { paint(); requestAnimationFrame(again) })' : ''}`
  return `(function () { var c = ${find}; if (!c) return
    ${when === 'later' ? `setTimeout(function () { ${draw} }, 5)` : draw} })()`
}
const inScript = (text: string) => `<script>${text}</script>`
const byId = (id: string) => `document.getElementById('${id}')`

type Card = { name: string; colour: Colour; title?: string }
const RED: Card = { name: 'rouge', colour: 'red' }
const GREEN: Card = { name: 'vert', colour: 'green' }
const BLUE: Card = { name: 'bleu', colour: 'blue' }
const NEW: Card = { name: 'noir', colour: 'black' }
/** how a canvas is told from the others: its id, its own class, or nothing of its own */
type Mark = 'id' | 'class' | 'none'
/** one script for all the cards, one in each card, or one for each card at the end of the page */
type Scripts = 'one' | 'inside' | 'end'

/** Cards with a chart each. The one script knows every card there can be, so it never changes. */
function cardPage(cards: Card[], mark: Mark, scripts: Scripts): string {
  const find = (card: Card) =>
    mark === 'id'
      ? byId(card.name)
      : mark === 'class'
        ? `document.querySelector('canvas.${card.name}')`
        : `[].map.call(document.querySelectorAll('h2'), function (h) { return h.textContent === '${card.name}' && h.nextSibling }).find(Boolean)`
  const own = (card: Card) => chartScript("document.currentScript.parentNode.querySelector('canvas')", card.colour)
  const html = cards.map((card) => {
    const attribute = mark === 'id' ? ` id="${card.name}"` : mark === 'class' ? ` class="chart ${card.name}"` : ''
    return `<section class="card"><h2>${card.title ?? card.name}</h2><canvas${attribute} width="120" height="60"></canvas>${
      scripts === 'inside' ? inScript(own(card)) : ''
    }</section>`
  })
  const after =
    scripts === 'one'
      ? inScript([RED, GREEN, BLUE, NEW].map((card) => chartScript(find(card), card.colour)).join(';'))
      : scripts === 'end'
        ? cards.map((card) => inScript(chartScript(find(card), card.colour))).join('\n')
        : ''
  return `<h1>Cards</h1>\n<main>\n${html.join('\n')}\n</main>\n<p>End</p>\n${after}`
}

describe.skipIf(!findBrowserPath()).each([1, 2])('which script draws in which canvas, at density %i', (density) => {
  /* one page plays many edits: a busy machine needs more than the usual five seconds */
  vi.setConfig({ testTimeout: 30_000 })
  const pages = pagePerTest()
  let rig: Rig
  beforeEach(async () => {
    rig = await openRig(pages, density)
  }, 60_000)

  const shown = async () => {
    await settle(rig.frame)
    return look(rig.frame)
  }
  const colours = async () => (await look(rig.frame)).map((canvas) => canvas.colour)
  /** Marks the canvases on screen, to know them again after an edit. */
  const mark = () =>
    rig.frame.$$eval('canvas', (all) => all.forEach((canvas, k) => Object.assign(canvas, { mark: k + 1 })))
  const marks = () => rig.frame.$$eval('canvas', (all) => all.map((el) => (el as { mark?: number }).mark ?? 0))
  /** Nothing of the last case stays. */
  const empty = () => rig.render('<p>Empty</p>')

  const CHART_SIZES = [
    ['the HTML', ' width="200" height="100"'],
    ['the script', ''],
  ] as const
  const WHENS: When[] = ['at once', 'at every frame', 'later']
  const chartPage = (size: string, script: string) => `<h1>Sales</h1><canvas id="a"${size}></canvas><p>End</p>${script}`

  it.each(CHART_SIZES)(
    'gives the canvas of a fresh load when its script changes, twice, and back: sized by %s',
    async (_, size) => {
      for (const when of WHENS) {
        const version = (colour: Colour) => chartPage(size, inScript(chartScript(byId('a'), colour, when)))
        for (const colour of ['blue', 'red', 'green', 'red', 'blue'] as const) {
          await rig.render(version(colour))
          const now = await shown()
          expect(now, `${when}, ${colour}`).toEqual(await rig.fresh(version(colour)))
          expect(now[0]!.colour).toBe(colour)
        }
        await empty()
      }
    },
  )

  it.each(CHART_SIZES)(
    'takes the drawing and the size away with the script, and gives them back: sized by %s',
    async (_, size) => {
      for (const when of WHENS) {
        const drawn = chartPage(size, inScript(chartScript(byId('a'), 'blue', when)))
        const bare = chartPage(size, '')
        /* first before it has touched its canvas, when it draws later */
        await rig.render(drawn)
        for (const version of [bare, drawn, bare]) {
          await rig.render(version)
          const now = await shown()
          expect(now, when).toEqual(await rig.fresh(version))
          expect(now[0]!.colour).toBe(version === drawn ? 'blue' : '')
        }
        await empty()
      }
    },
  )

  /* the script does not run again: a new size in the HTML leaves the canvas empty until a reload */
  it.each([
    ['its width and its height', ' width="400" height="200"', { box: [400, 200], pixels: [400, 200], colour: '' }],
    ['its width alone', ' width="400" height="150"', { box: [400, 150], pixels: [400, 300], colour: '' }],
    ['its height alone', ' width="300" height="220"', { box: [300, 220], pixels: [600, 220], colour: '' }],
  ])('shows the box the HTML says when it changes %s, and finds the script’s when undone', async (_, size, wanted) => {
    const script = inScript(chartScript(byId('a'), 'blue'))
    const before = chartPage(' width="300" height="150"', script)
    const after = chartPage(size, script)
    await rig.render(before)
    expect((await shown())[0]).toMatchObject({ box: [300, 150], pixels: [600, 300], colour: 'blue' })
    for (let time = 0; time < 2; time++) {
      await rig.render(after)
      const [now] = await shown()
      expect(now).toMatchObject(wanted)
      expect(now!.box).toEqual((await rig.fresh(after))[0]!.box)
      await rig.render(before)
      expect((await shown())[0]).toMatchObject({ box: [300, 150], pixels: [600, 300] })
    }
  })

  it('keeps the pixels and the drawing when the HTML changes the inline width alone', async () => {
    const script = inScript(chartScript(byId('a'), 'blue'))
    const size = ' width="300" height="150"'
    await rig.render(chartPage(size, script))
    const [before] = await shown()
    expect(before).toMatchObject({ box: [300, 150], pixels: [600, 300], colour: 'blue' })
    for (let time = 0; time < 2; time++) {
      await rig.render(chartPage(`${size} style="width:250px"`, script))
      expect((await shown())[0]).toEqual({ ...before, box: [250, 150] })
      await rig.render(chartPage(size, script))
      expect((await shown())[0]).toEqual(before)
    }
  })

  it('stops a loop that looks its canvas up at every frame, once its script changed or went', async () => {
    const loop = (colour: Colour, top: number) =>
      inScript(`(function again() { var c = ${byId('a')}
        if (c) { var g = c.getContext('2d'); g.fillStyle = '${COLOUR[colour]}'; g.fillRect(0, ${top}, 300, 100) }
        requestAnimationFrame(again) })()`)
    for (const script of [loop('red', 0), loop('blue', 50), '']) {
      const version = chartPage('', script)
      await rig.render(version)
      expect(await shown()).toEqual(await rig.fresh(version))
    }
  })

  it('leaves the other canvas as it was when one of two scripts changes', async () => {
    for (const mark_ of ['id', 'class'] as const) {
      for (const when of WHENS) {
        const attribute = (name: string) => (mark_ === 'id' ? `id="${name}"` : `class="${name}"`)
        const find = (name: string) => (mark_ === 'id' ? byId(name) : `document.querySelector('.${name}')`)
        const version = (colour: Colour) =>
          `<canvas ${attribute('a')}></canvas><canvas ${attribute('b')}></canvas>` +
          inScript(chartScript(find('a'), colour, when)) +
          inScript(chartScript(find('b'), 'blue', when))
        await rig.render(version('red'))
        const before = await shown()
        await mark()
        for (const colour of ['green', 'black', 'red'] as const) {
          await rig.render(version(colour))
          const now = await shown()
          expect(now, `${mark_}, ${when}`).toEqual(await rig.fresh(version(colour)))
          expect(now[1]).toEqual(before[1])
          /* the very element: its script did not have to run again */
          expect(await marks()).toEqual([0, 2])
        }
        await empty()
      }
    }
  })

  /* before, after, and the cards that end empty: a new card has no drawing
     when the one script of the page did not change, as nothing runs it */
  const EDITS: [string, Card[], Card[]][] = [
    ['the first of two removed', [RED, BLUE], [BLUE]],
    ['the last of two removed', [RED, BLUE], [RED]],
    ['one added before two', [RED, BLUE], [NEW, RED, BLUE]],
    ['two swapped', [RED, BLUE], [BLUE, RED]],
    ['the first of three removed', [RED, GREEN, BLUE], [GREEN, BLUE]],
    ['the last of three removed', [RED, GREEN, BLUE], [RED, GREEN]],
    ['one added before three', [RED, GREEN, BLUE], [NEW, RED, GREEN, BLUE]],
    ['two of three swapped', [RED, GREEN, BLUE], [BLUE, GREEN, RED]],
    ['the first of two removed while the other changes', [RED, BLUE], [{ ...BLUE, title: 'Other' }]],
    ['one of three removed while another changes', [RED, GREEN, BLUE], [GREEN, { ...BLUE, title: 'Other' }]],
    ['one replaced by a new one at the other end', [RED, GREEN, BLUE], [GREEN, BLUE, NEW]],
  ]
  it.each<[Mark, Scripts]>([
    ['id', 'one'],
    ['id', 'inside'],
    ['id', 'end'],
    ['class', 'one'],
    ['class', 'inside'],
    ['class', 'end'],
    ['none', 'one'],
    ['none', 'inside'],
  ])('keeps each card its own drawing: mark: %s, scripts: %s', async (told, scripts) => {
    for (const [name, before, after] of EDITS) {
      await rig.render(cardPage(before, told, scripts))
      /* these scripts draw at once: the render has answered, so they are done */
      const first = await look(rig.frame)
      expect(first.map((canvas) => canvas.colour)).toEqual(before.map((card) => card.colour))
      const [one] = first
      await mark()

      await rig.render(cardPage(after, told, scripts))
      const now = await look(rig.frame)
      const expected = after.map((card) => {
        if (card.name === NEW.name && scripts === 'one') return ''
        if (card.title && told === 'none' && scripts === 'one') return ''
        return card.colour
      })
      expect(
        now.map((canvas) => canvas.colour),
        name,
      ).toEqual(expected)
      /* what is drawn has the size it had; and a card that stayed is the same element, not one drawn again */
      now.forEach(
        (canvas, k) =>
          expected[k] && expect({ ...canvas, picture: '' }).toEqual({ ...one, picture: '', colour: expected[k] }),
      )
      expect(await marks(), name).toEqual(
        after.map((card, k) =>
          expected[k] && card.name !== NEW.name ? before.findIndex((b) => b.name === card.name) + 1 : 0,
        ),
      )
      await empty()
    }
  })

  it('keeps the drawings when an edit made in the frame comes before the one that removes a card', async () => {
    await rig.render(cardPage([RED, BLUE], 'none', 'one'))
    await rig.send({ type: 'doop:edit', on: true, selector: 'section:nth-of-type(2) > h2' })
    await rig.frame.$eval('section:nth-of-type(2) > h2', typeOver, 'Typed')
    await rig.send({ type: 'doop:edit', on: false })
    await rig.render(cardPage([{ ...BLUE, title: 'Typed' }], 'none', 'one'))
    expect(await colours()).toEqual(['blue'])
  })

  it('keeps the drawing of a card that goes into another box, and moves nothing else', async () => {
    const card = (name: string) => `<section><canvas class="k"></canvas><b>${name}</b></section>`
    const script = inScript(
      `document.querySelectorAll('canvas').forEach(function (c, k) { ${chartScript("document.querySelectorAll('canvas')[k]", 'red').replace(`'${COLOUR.red}'`, `['${COLOUR.red}', '${COLOUR.blue}'][k]`)} })`,
    )
    await rig.render(`<div>${card('One')}${card('Two')}</div><article><p>Text</p></article>${script}`)
    expect(await colours()).toEqual(['red', 'blue'])
    await mark()
    await rig.frame.evaluate(() => {
      const seen = window as unknown as { moved: string[] }
      seen.moved = []
      new MutationObserver((all) =>
        all.forEach((one) => one.removedNodes.forEach((node) => seen.moved.push(node.textContent!))),
      ).observe(document.body, { childList: true, subtree: true })
    })
    await rig.render(`<div>${card('Two')}</div><article><p>Text</p>${card('One')}</article>${script}`)
    expect(await marks()).toEqual([2, 1])
    expect(await colours()).toEqual(['blue', 'red'])
    expect(await rig.frame.evaluate(() => (window as unknown as { moved: string[] }).moved)).toEqual(['One'])
  })

  it('does not run a script again when it only moved', async () => {
    const count = (name: string) => inScript(`window.${name} = (window.${name} || 0) + 1`)
    const chart = (id: string) => `<canvas id="${id}"></canvas>`
    await rig.render(chart('a') + count('first') + count('second'))
    await rig.render(chart('a') + count('second'))
    await rig.render(chart('a') + count('second') + chart('b'))
    expect(await rig.frame.evaluate(() => (window as unknown as { second: number }).second)).toBe(1)
  })

  it('draws again what another script draws in the same canvas', async () => {
    const ground = inScript(
      `(function () { var c = ${byId('a')}; c.width = c.width * devicePixelRatio; var g = c.getContext('2d'); g.fillStyle = '${COLOUR.black}'; g.fillRect(0, 0, 60, 60) })()`,
    )
    const version = (colour: Colour) =>
      `<canvas id="a"></canvas>${ground}${inScript(`(function () { var g = ${byId('a')}.getContext('2d'); g.scale(0.5, 0.5); g.fillStyle = '${COLOUR[colour]}'; g.fillRect(80, 80, 999, 999) })()`)}`
    for (const colour of ['red', 'blue', 'red'] as const) {
      await rig.render(version(colour))
      expect(await shown(), colour).toEqual(await rig.fresh(version(colour)))
    }
  })

  /** Plays each version, and compares every canvas with the one of a fresh load. */
  async function playsLikeFresh(name: string, version: (colour: Colour) => string) {
    for (const colour of ['blue', 'red', 'green'] as const) {
      await rig.render(version(colour))
      const now = await shown()
      const fresh = await rig.fresh(version(colour))
      expect(now, `${name}, ${colour}`).toEqual(fresh)
      expect(now[0]!.colour, name).toBe(colour)
    }
    await empty()
  }
  const paintA = (colour: string) => chartScript(byId('a'), 'blue').replace(`'${COLOUR.blue}'`, colour)

  /* the browser refuses a const, a let or a class that the script declared before */
  it('gives the canvas of a fresh load when the changed script declares its names again', async () => {
    const heads: [string, (colour: Colour) => string][] = [
      ['const', (k) => `const choice = 1; ${chartScript(byId('a'), k)}`],
      ['const, its value changes', (k) => `const choice = '${COLOUR[k]}'; ${paintA('choice')}`],
      ['let', (k) => `let choice = '${COLOUR[k]}'; ${paintA('choice')}`],
      ['class', (k) => `class Chart { draw() { ${chartScript(byId('a'), k)} } }; new Chart().draw()`],
      ['use strict', (k) => `'use strict'; const choice = '${COLOUR[k]}'; ${paintA('choice')}`],
      ['ends with a comment', (k) => `const choice = '${COLOUR[k]}'; ${paintA('choice')} // end`],
      ['const, then var', (k) => `${k === 'red' ? 'var' : 'const'} choice = '${COLOUR[k]}'; ${paintA('choice')}`],
      ['later', (k) => `const choice = '${COLOUR[k]}'; setTimeout(function () { ${paintA('choice')} }, 1)`],
    ]
    for (const [name, script] of heads) await playsLikeFresh(name, (k) => chartPage('', inScript(script(k))))

    /* the script goes, and comes back */
    const drawn = chartPage('', inScript(heads[0]![1]('blue')))
    for (const version of [drawn, chartPage('', ''), drawn]) {
      await rig.render(version)
      expect(await shown()).toEqual(await rig.fresh(version))
    }
  })

  it('lets a button of the page call the functions, and read the names, of the last script', async () => {
    const button = (words: string) => `<button onclick="${words}">Draw</button>`
    const click = `document.querySelector('button').click()`
    for (const head of ['', `'use strict'; `]) {
      const script = (k: Colour) => `${head}const choice = '${COLOUR[k]}'; function draw(with_) { ${paintA('with_')} }`
      for (const words of ['draw(choice)', 'draw(choice); return false']) {
        const version = (k: Colour) => `<canvas id="a"></canvas>${button(words)}${inScript(script(k))}`
        await rig.render(version('blue'))
        await rig.render(version('red'))
        await rig.frame.evaluate(click)
        expect((await shown())[0], head + words).toMatchObject({ box: [300, 150], colour: 'red' })
        expect(await rig.frame.$eval('button', (el) => el.getAttribute('onclick'))).toBe(words)
        await empty()
      }
    }
  })

  it('hears a click once after its script changed, and not at all once it went', async () => {
    const version = (k: Colour) =>
      `<canvas id="a"></canvas>${inScript(`const choice = '${COLOUR[k]}'; ${paintA('choice')}
      function heard() { window.clicks = (window.clicks || 0) + 1 }
      addEventListener('click', heard); addEventListener('click', heard)
      document.body.addEventListener('click', { handleEvent: function () { heard() } })
      function never() { window.clicks = 99 }
      addEventListener('click', never); removeEventListener('click', never)`)}`
    const clicks = () =>
      rig.frame.evaluate(() => {
        const seen = window as unknown as { clicks: number }
        seen.clicks = 0
        document.body.click()
        return seen.clicks
      })
    for (const colour of ['blue', 'red', 'green'] as const) {
      await rig.render(version(colour))
      expect(await clicks()).toBe(2)
    }
    await rig.render('<canvas id="a"></canvas>')
    expect(await clicks()).toBe(0)
  })

  it('runs again what reads a name that the changed script declares', async () => {
    const two = '<canvas id="a"></canvas><canvas id="b"></canvas>'
    const value = (k: Colour) => `'${COLOUR[k]}'`
    const reads = paintA('choice')
    const pages: [string, (colour: Colour) => string][] = [
      ['const', (k) => inScript(`const choice = ${value(k)}`) + inScript(reads)],
      ['var', (k) => inScript(`var choice = ${value(k)}`) + inScript(reads)],
      ['window', (k) => inScript(`window.choice = ${value(k)}`) + inScript(reads)],
      ['function', (k) => inScript(`function choice() { return ${value(k)} }`) + inScript(paintA('choice()'))],
      ['a reader in strict mode', (k) => inScript(`const choice = ${value(k)}`) + inScript(`'use strict'; ${reads}`)],
      ['a chain', (k) => inScript(`const base = ${value(k)}`) + inScript('const choice = base') + inScript(reads)],
      [
        'a parameter has the name too',
        (k) => inScript(`const choice = ${value(k)}`) + inScript(`function draw(choice) { ${reads} }; draw(choice)`),
      ],
      [
        'the context is the shared name',
        (k) =>
          inScript(`const pen = ${byId('a')}.getContext('2d')`) +
          inScript(`pen.translate(90, 40); pen.fillStyle = ${value(k)}; pen.fillRect(0, 0, 150, 75)`),
      ],
      [
        'a list of the other script grows',
        (k) =>
          inScript('const points = []') +
          inScript(`points.push(${value(k)}); ${byId('a')}.width = 90 * points.length; ${paintA('points[0]')}`),
      ],
    ]
    for (const [name, scripts] of pages) await playsLikeFresh(name, (k) => two + scripts(k))

    /* the reader changes after it, then another one comes, then the name goes */
    const choice = inScript(`const choice = ${value('red')}`)
    for (const version of [
      two + inScript(`const choice = ${value('blue')}`) + inScript(reads),
      two + choice + inScript(reads),
      two + choice + inScript(`/* 2 */ ${reads}`),
      two + choice + inScript(`/* 2 */ ${reads}`) + inScript(reads.replace(byId('a'), byId('b'))),
      two + inScript(`/* 2 */ ${reads}`) + inScript(reads.replace(byId('a'), byId('b'))),
    ]) {
      await rig.render(version)
      expect(await shown(), version).toEqual(await rig.fresh(version))
    }
  })

  it('leaves alone a neighbour that only has the same words', async () => {
    const loop = `(function again() { window.ticks = (window.ticks || 0) + 1; g.fillRect(0, 0, 99, 99); requestAnimationFrame(again) })()`
    const pen = (id: string) => `${byId(id)}.getContext('2d')`
    const changed = (k: Colour) =>
      `const c = ${byId('a')}; const w = 300; const g = c.getContext('2d'); g.fillStyle = '${COLOUR[k]}'; g.fillRect(0, 0, w, 150)`
    const library = `var jobs = [], on = false; function job(f) { jobs.push(f); if (!on) { on = true; requestAnimationFrame(function again() { jobs.forEach(function (f) { f() }); requestAnimationFrame(again) }) } }`
    const neighbours: [string, (colour: Colour) => string][] = [
      ['its own names', (k) => inScript(changed(k)) + inScript(`(function () { const g = ${pen('b')}; ${loop} })()`)],
      [
        'a parameter, a comment, a text, a key',
        (k) =>
          inScript(changed(k)) +
          inScript(`/* c g w */ (function (c, g) { var o = { w: 1 }; o.w = 2; ${loop} })('c g w', ${pen('b')})`),
      ],
      [
        'the loop of one library',
        (k) =>
          inScript(library) +
          inScript(
            `job(function () { var g = ${pen('a')}; g.fillStyle = '${COLOUR[k]}'; g.fillRect(0, 0, 999, 999) })`,
          ) +
          inScript(`job(function () { window.ticks = (window.ticks || 0) + 1; ${pen('b')}.fillRect(0, 0, 99, 99) })`),
      ],
    ]
    const ticks = () => rig.frame.evaluate(() => (window as unknown as { ticks: number }).ticks)
    for (const [name, scripts] of neighbours) {
      const version = (k: Colour) => `<canvas id="a"></canvas><canvas id="b"></canvas>${scripts(k)}`
      await rig.render(version('blue'))
      await shown()
      await rig.frame.$eval('#b', (el) => Object.assign(el, { mark: 7 }))
      for (const colour of ['red', 'green', 'blue'] as const) {
        await rig.render(version(colour))
        const before = await ticks()
        expect(await shown(), `${name}, ${colour}`).toEqual(await rig.fresh(version(colour)))
        expect(await rig.frame.$eval('#b', (el) => (el as { mark?: number }).mark), name).toBe(7)
        expect(await ticks(), name).toBeGreaterThan(before)
      }
      await empty()
    }
  })

  it('leaves alone a neighbour that declares the same names', async () => {
    /* three pairs in one page, each with names of its own: the first script of a pair changes */
    const fill = (n: number, k: Colour) => `g${n}.fillStyle = '${COLOUR[k]}'; g${n}.fillRect(0, 0, c${n}.width, 999)`
    const head = (n: number, id: string) =>
      `var c${n} = ${byId(id)}; c${n}.width = 300 * devicePixelRatio; c${n}.style.width = '300px'; var g${n} = c${n}.getContext('2d')`
    const once = (id: string, k: Colour) => `${head(1, id)}; ${fill(1, k)}`
    const loop = (id: string, k: Colour) =>
      `${head(2, id)}; (function again() { window.ticks_${id} = (window.ticks_${id} || 0) + 1; ${fill(2, k)}; requestAnimationFrame(again) })()`
    const listens = (id: string, k: Colour) =>
      `var c3 = ${byId(id)}, g3; function fit_${id}() { c3.width = 300 * devicePixelRatio; c3.style.width = '300px'; g3 = c3.getContext('2d'); ${fill(3, k)} }; fit_${id}(); addEventListener('resize', fit_${id})`
    const ids = ['a', 'b', 'd', 'e', 'f', 'h']
    const version = (k: Colour) =>
      ids.map((id) => `<canvas id="${id}"></canvas>`).join('') +
      [once('a', k), once('b', 'black'), loop('d', k), loop('e', 'black'), listens('f', k), listens('h', 'black')]
        .map(inScript)
        .join('')
    const resize = (frame: Frame) => frame.evaluate(() => void dispatchEvent(new Event('resize')))
    const ticks = () => rig.frame.evaluate(() => (window as unknown as { ticks_e: number }).ticks_e)
    await rig.render(version('blue'))
    await shown()
    await mark()
    for (const colour of ['red', 'green', 'blue'] as const) {
      await rig.render(version(colour))
      const before = await ticks()
      expect(await shown(), colour).toEqual(await rig.fresh(version(colour)))
      const kept = await marks()
      expect([kept[1], kept[3], kept[5]], colour).toEqual([2, 4, 6])
      expect(await ticks(), colour).toBeGreaterThan(before)
      /* both listen, and both have the last canvas: the last script of the page has the last word */
      await resize(rig.frame)
      expect((await shown())[5], colour).toMatchObject({ box: [300, 150 / density], colour: 'black' })
    }
  })

  it('gives each script the value of the one before it when several declare the same name', async () => {
    const card = (id: string, k: Colour) =>
      inScript(`var data = '${COLOUR[k]}'`) +
      inScript(`(function () { ${paintA('data').replace(byId('a'), byId(id))} })()`)
    const three = '<canvas id="a"></canvas><canvas id="b"></canvas><canvas id="d"></canvas>'
    await playsLikeFresh('the first of three', (k) => three + card('a', k) + card('b', 'black') + card('d', 'red'))
    await playsLikeFresh('the one between', (k) => three + card('b', 'black') + card('a', k) + card('d', 'red'))
    await playsLikeFresh(
      'App goes on with what is there',
      (k) =>
        three +
        inScript(`var App = App || {}; App.colour = '${COLOUR[k]}'`) +
        inScript(`var App = App || {}; ${paintA('App.colour')}`),
    )

    /* the last script goes, and the name has the value of the one before it again */
    const draw = (id: string, k: Colour) =>
      inScript(`function draw() { ${chartScript(byId(id), k)} }; setTimeout(function () { draw() }, 1)`)
    const last = draw('b', 'red')
    for (const version of [three + draw('a', 'blue') + last, three + draw('a', 'blue')]) {
      await rig.render(version)
      expect(await shown(), version).toEqual(await rig.fresh(version))
    }
  })

  /* ---- a function of one script waits, then draws for the script that called it ---- */
  const canvases = (ids: string[]) => ids.map((id) => `<canvas id="${id}"></canvas>`).join('')
  const LATER = 'function later(ms) { return new Promise(function (ok) { setTimeout(ok, ms) }) }'
  /** Doubles the pixels it finds: a drawing too many, or on a canvas used before, shows. */
  const DOUBLE = `var c = document.getElementById(id); if (c) { c.width *= 2; var g = c.getContext('2d'); g.fillStyle = k; g.fillRect(0, 0, 9999, 9999) }`
  const FILL = DOUBLE.replace('c.width *= 2; ', '')
  const paintNow = (id: string, k: Colour) => `(function () { var id = '${id}', k = '${COLOUR[k]}'; ${FILL} })()`
  /** Plays the versions with a pause between them; the last one must be what a fresh load gives. */
  async function endsLikeFresh(what: string, versions: string[], between: number, wait: number) {
    for (const [at, version] of versions.entries()) {
      if (at) await pause(between)
      await rig.render(version)
      if (!at) await mark()
    }
    /* both wait at the same time */
    const [wanted] = await Promise.all([rig.fresh(versions.at(-1)!, wait), pause(wait)])
    expect(await shown(), what).toEqual(wanted)
  }

  it('drops what a function of another script draws late for a script that changed or went', async () => {
    const helpers =
      inScript('function later() { return new Promise(function (ok) { setTimeout(ok, 150) }) }') +
      inScript(`async function draw(k) { await later(); var id = 'a'; ${DOUBLE} }`)
    const before = canvases(['a']) + helpers + inScript(`${paintNow('a', 'red')}; draw('${COLOUR.blue}')`)
    for (const after of [inScript(paintNow('a', 'green')), ''])
      await endsLikeFresh(after ? 'it changed' : 'it went', [before, canvases(['a']) + helpers + after], 50, 250)
  })

  const PIXEL = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw=='
  const draws = `function () { ${DOUBLE} }`
  /* the body of "function draw(id, k)" */
  const LATE: Record<string, string> = {
    await: `(async function () { await later(120); ${DOUBLE} })()`,
    'two awaits': `(async function () { await later(60); await later(60); ${DOUBLE} })()`,
    'await of Promise.all': `(async function () { await Promise.all([later(120), later(9)]); ${DOUBLE} })()`,
    'for await': `(async function () { for await (var x of [later(120)]) { ${DOUBLE} } })()`,
    then: `later(120).then(${draws})`,
    finally: `later(120).finally(${draws})`,
    'a rejection': `later(120).then(function () { throw 1 }).catch(${draws})`,
    timer: `setTimeout(${draws}, 120)`,
    'a timer in a timer': `setTimeout(function () { setTimeout(${draws}, 60) }, 60)`,
    interval: `var n = 0, i = setInterval(function () { if (n++ === 3) { clearInterval(i); ${DOUBLE} } }, 30)`,
    frame: `var end = performance.now() + 120; (function again() { if (performance.now() < end) return requestAnimationFrame(again); ${DOUBLE} })()`,
    idle: `setTimeout(function () { requestIdleCallback(${draws}, { timeout: 9 }) }, 110)`,
    microtask: `setTimeout(function () { queueMicrotask(${draws}) }, 120)`,
    'image.onload': `var i = new Image(); i.onload = ${draws}; setTimeout(function () { i.src = '${PIXEL}' }, 110)`,
    'a listener': `var i = new Image(); i.addEventListener('load', ${draws}); setTimeout(function () { i.src = '${PIXEL}' }, 110)`,
    reader: `setTimeout(function () { var r = new FileReader(); r.onload = ${draws}; r.readAsText(new Blob(['1'])) }, 110)`,
    'a message': `var m = new MessageChannel(); m.port1.onmessage = ${draws}; setTimeout(function () { m.port2.postMessage(1) }, 120)`,
    animation: `document.body.animate([{ opacity: 1 }, { opacity: 1 }], 120).onfinish = ${draws}`,
    toBlob: `setTimeout(function () { document.createElement('canvas').toBlob(${draws}) }, 110)`,
    'an observer': `setTimeout(function () { new ResizeObserver(function (all, one) { one.disconnect(); ${DOUBLE} }).observe(document.body) }, 110)`,
  }
  /* for each way, in one page: a script that changes, one that goes, and a neighbour, which call the same function */
  it('follows each way to wait back to the script that called, during the wait and after it', async () => {
    const ways = Object.values(LATE)
    const page = (edited: boolean) =>
      canvases(ways.flatMap((_, n) => [`a${n}`, `b${n}`, `n${n}`])) +
      inScript(LATER) +
      ways.map((body, n) => inScript(`function draw${n}(id, k) { ${body} }`)).join('') +
      ways
        .map((_, n) => {
          const call = (id: string, k: Colour) => inScript(`draw${n}('${id}${n}', '${COLOUR[k]}')`)
          return call('a', edited ? 'green' : 'blue') + (edited ? '' : call('b', 'blue')) + call('n', 'black')
        })
        .join('')
    const alone = (edited: boolean) =>
      canvases(ways.map((_, n) => `a${n}`)) +
      inScript(LATER) +
      ways.map((body, n) => inScript(`function draw${n}(id, k) { ${body} }`)).join('') +
      ways.map((_, n) => inScript(edited ? paintNow(`a${n}`, 'green') : `draw${n}('a${n}', '${COLOUR.blue}')`)).join('')
    for (const between of [40, 300]) {
      await endsLikeFresh(`${between} ms, three callers`, [page(false), page(true)], between, 300)
      const kept = await marks()
      ways.forEach((_, n) => expect(kept[n * 3 + 2], `${Object.keys(LATE)[n]}, the neighbour`).toBe(n * 3 + 3))
      await empty()
      await endsLikeFresh(`${between} ms, one caller`, [alone(false), alone(true)], between, 300)
      await empty()
    }
  })

  it('goes on with one loop for all when the script that started it changes or goes', async () => {
    const LOOPS: Record<string, string> = {
      frame: `requestAnimationFrame(function again() { all.forEach(paint); requestAnimationFrame(again) })`,
      interval: `setInterval(function () { all.forEach(paint) }, 20)`,
      await: `(async function () { for (;;) { await later(20); all.forEach(paint) } })()`,
      'one load': `later(100).then(function () { ready = true; all.forEach(paint) })`,
    }
    const names = Object.keys(LOOPS)
    /* for each loop its own list, and two callers; the second never changes */
    const page = (first: Colour | null, second: Colour = 'black') =>
      canvases(names.flatMap((_, n) => [`a${n}`, `n${n}`])) +
      inScript(`${LATER} function paint(one) { var id = one.id, k = one.k; ${FILL} }`) +
      names
        .map(
          (name, n) =>
            inScript(
              `var add${n} = (function () { var all = [], on = false, ready = false; return function (id, k) { all.push({ id: id, k: k }); if (ready) paint(all[all.length - 1]); if (!on) { on = true; ${LOOPS[name]} } } })()`,
            ) +
            (first ? inScript(`add${n}('a${n}', '${COLOUR[first]}')`) : '') +
            inScript(`add${n}('n${n}', '${COLOUR[second]}')`),
        )
        .join('')
    for (const [what, versions] of Object.entries({
      'the first changes': [page('blue'), page('green')],
      'the first goes': [page('blue'), page(null)],
      'the first goes, then the second changes': [page('blue'), page(null), page(null, 'red')],
    })) {
      await endsLikeFresh(what, versions, 40, 200)
      if (versions.length === 2) {
        const kept = await marks()
        names.forEach((name, n) => expect(kept[n * 2 + 1], `${what}, ${name}`).toBe(n * 2 + 2))
      }
      await empty()
    }
  })

  it('draws again both parts of a canvas when one of them is drawn late by a function of another script', async () => {
    const ids = ['await', 'timer'].flatMap((way) => ['0', '1', '2', '3'].map((n) => way + n))
    const helpers = inScript(
      `${LATER} async function drawawait(id, k) { await later(100); ${DOUBLE} } function drawtimer(id, k) { setTimeout(function () { ${DOUBLE} }, 100) }`,
    )
    /* 0: the ground changes, 1: it goes, 2: the late part changes, 3: it goes */
    const page = (edited: boolean) =>
      canvases(ids) +
      helpers +
      ids
        .map((id) => {
          const [way, n] = [id.slice(0, -1), edited ? Number(id.at(-1)) : 9]
          const ground = (k: Colour) => inScript(paintNow(id, k).replace(FILL, DOUBLE))
          const late = (k: Colour) => inScript(`draw${way}('${id}', '${COLOUR[k]}')`)
          return (n === 1 ? '' : ground(n === 0 ? 'red' : 'black')) + (n === 3 ? '' : late(n === 2 ? 'green' : 'blue'))
        })
        .join('')
    for (const between of [40, 250]) {
      await endsLikeFresh(`${between} ms`, [page(false), page(true)], between, 250)
      await empty()
    }
  })

  /* ---- a script that only holds the call for later has not called ---- */
  const press = (one: Rig) =>
    one.frame.evaluate(() => document.querySelectorAll('button').forEach((button) => button.click()))

  /* AC8-dormant, AC5-replace-onclick and AC5-replace-delayed: a promise of 1.5 seconds, one page for each */
  async function playsTheThreeCases() {
    const start = inScript('window.started=0;function later(){return new Promise(function(ok){setTimeout(ok,1500)})}')
    const late = `window.started++;await later();var c=document.getElementById(id);c.width=c.width*2;c.style.width='300px';var g=c.getContext('2d');g.fillStyle=k;g.fillRect(0,0,9999,9999)`
    const byName = start + inScript(`async function draw(id,k){${late}}`)
    const toA =
      start +
      inScript(`async function draw(k){var id='a';${late}}`) +
      inScript(`function fill(k){var g=${byId('a')}.getContext('2d');g.fillStyle=k;g.fillRect(0,0,9999,9999)}`)
    const button = (does: string) => `document.getElementById('btn').onclick=function(){${does}}`
    const page = (scripts: string) =>
      `<canvas id="a" width="300" height="150"></canvas><button id="btn">Draw</button>${scripts}`
    const holds = byName + inScript(button(`draw('a','#11aa22')`))
    const calls = page(toA + inScript(`fill('#dd1111');draw('#1111dd')`))
    const CASES: Record<string, string[]> = {
      'AC8-dormant': [page(holds + inScript('/* slot */')), page(holds + inScript(`draw('a','#1111dd')`)), page(holds)],
      'AC5-replace-onclick': [calls, page(toA + inScript(`fill('#11aa22');${button(`draw('#d11d11')`)}`))],
      'AC5-replace-delayed': [
        calls,
        page(toA + inScript(`fill('#11aa22');setTimeout(function(){draw('#11aa22')},5000)`)),
      ],
    }
    await Promise.all(
      Object.entries(CASES).map(async ([name, versions]) => {
        const [edited, fresh] = await Promise.all([openRig(pages, density), openRig(pages, density)])
        const last = versions.pop()!
        for (const version of versions) await edited.render(version)
        await edited.frame.waitForFunction(() => (window as unknown as { started: number }).started >= 1)
        await Promise.all([edited.render(last), fresh.render(last)])
        for (const when of ['before the click', 'after the click']) {
          await pause(1550)
          await Promise.all([settle(edited.frame), settle(fresh.frame)])
          expect(await look(edited.frame), `${name}, ${when}`).toEqual(await look(fresh.frame))
          if (when === 'before the click') await Promise.all([press(edited), press(fresh)])
        }
      }),
    )
  }

  /* nine kinds of function: a drawing for each caller, then one for all */
  async function playsEachKind() {
    const list = (start: string) =>
      `(function () { var all = [], on = false, ready = false, t; return function (id, k) { all.push({ id: id, k: k }); if (ready) paint(all[all.length - 1]); ${start} } })()`
    const once = (start: string) => list(`if (!on) { on = true; ${start} }`)
    const own: Record<string, (name: string) => string> = {
      await: (name) => `async function ${name}(id, k) { await later(120); ${DOUBLE} }`,
      then: (name) => `function ${name}(id, k) { later(120).then(function () { ${DOUBLE} }) }`,
      const: (name) => `const ${name} = async (id, k) => { await later(120); ${DOUBLE} }`,
      class: (name) =>
        `class C${name} { constructor(id, k) { this.run(id, k) } async run(id, k) { await later(120); ${DOUBLE} } } var ${name} = function (id, k) { new C${name}(id, k) }`,
    }
    const shared: Record<string, (name: string) => string> = {
      frame: (name) =>
        `var ${name} = ${once('requestAnimationFrame(function again() { all.forEach(paint); requestAnimationFrame(again) })')}`,
      interval: (name) => `var ${name} = ${once('setInterval(function () { all.forEach(paint) }, 20)')}`,
      'await loop': (name) =>
        `var ${name} = ${once('(async function () { for (;;) { await later(20); all.forEach(paint) } })()')}`,
      'one load': (name) =>
        `var ${name} = ${once('later(120).then(function () { ready = true; all.forEach(paint) })')}`,
      debounce: (name) =>
        `var ${name} = ${list('clearTimeout(t); t = setTimeout(function () { all.forEach(paint) }, 120)')}`,
    }
    const ways = [...Object.values(own), ...Object.values(shared)]
    const helpers = inScript(`${LATER} function paint(one) { var id = one.id, k = one.k; ${FILL} }`)
    const buttons = ways.map((_, n) => `<button id="press${n}">Draw</button>`).join('')
    const all = (each: (n: number) => string) => ways.map((_, n) => each(n)).join('')
    const head = (names: string[]) =>
      canvases(ways.flatMap((_, n) => names.map((name) => name + n))) +
      buttons +
      helpers +
      all((n) => inScript(ways[n]!(`draw${n}`)))
    const call = (id: string, n: number, k: Colour) => `draw${n}('${id}${n}', '${COLOUR[k]}')`
    async function plays(what: string, versions: string[], pauses: number[]) {
      const [edited, fresh] = await Promise.all([openRig(pages, density), openRig(pages, density)])
      for (const [at, version] of versions.entries()) {
        if (at) await pause(pauses[at - 1]!)
        await edited.render(version)
      }
      await fresh.render(versions.at(-1)!)
      for (const when of ['before the click', 'after the click']) {
        await pause(220)
        /* a busy browser gives a page its next frame up to a second later */
        await Promise.all([settle(edited.frame), settle(fresh.frame)])
        const [seen, wanted] = [await look(edited.frame), await look(fresh.frame)]
        const differ = seen.flatMap((one, i) => (JSON.stringify(one) === JSON.stringify(wanted[i]) ? [] : [i]))
        expect(differ, `${what}, ${when}: the canvases that differ`).toEqual([])
        await Promise.all([press(edited), press(fresh)])
      }
    }
    /* one that only holds the call, for the same canvas; the first caller comes, and goes while its drawing is on its way */
    const held = (first: boolean) =>
      head(['a']) +
      all((n) => inScript(`document.getElementById('press${n}').onclick = function () { ${call('a', n, 'black')} }`)) +
      (first ? all((n) => inScript(call('a', n, 'blue'))) : '')
    await plays('a button', [held(false), held(true), held(false)], [40, 40])
    /* one that called long ago, for the same canvas, and its drawing is over: then the first caller comes and goes */
    const longAgo = (first: boolean) =>
      head(['a']) +
      all((n) => (n < Object.keys(own).length ? inScript(call('a', n, 'black')) : '')) +
      (first ? all((n) => (n < Object.keys(own).length ? inScript(call('a', n, 'blue')) : '')) : '')
    await plays('long ago', [longAgo(false), longAgo(true), longAgo(false)], [200, 40])
    /* n really called: after the one that starts the loop and goes, and before the one that cancels its debounce */
    const called = (last: boolean) =>
      head(['a', 'n']) +
      all((n) => {
        const first = last ? inScript(call('a', n, 'blue')) : ''
        const other = inScript(call('n', n, 'black'))
        return n === ways.length - 1 ? other + first : first + other
      })
    await plays('it called', [called(true), called(false)], [40])
  }

  it('draws late for the scripts that really called, not for one that only holds the call', async () => {
    await Promise.all([playsTheThreeCases(), playsEachKind()])
  })

  it('gives a function that others call a stand-in that the page cannot tell from it', async () => {
    const helper = inScript(`function draw(id, k) { return [arguments.length, new.target === undefined] } draw.kept = 7
      var alias = draw
      function Old(a) { this.a = a; this.isNew = new.target === Old }
      class Shape { constructor() { if (new.target === Shape) this.direct = true; this.same = this.constructor === Shape } static make() { return new this() } }
      class Closed { static #n = 5; static n() { return this.#n } }
      const arrow = (a, b = 1) => a + b
      var App = { v: 3, get() { return this.v } }`)
    const caller = inScript(`window.seen = (function () {
      class Square extends Shape {}
      var old = new Old(2), shape = new Shape()
      return JSON.stringify([draw(1, 2), draw.name, draw.length, draw.kept, draw === draw, window.draw === draw, alias === draw, draw.toString(), String(arrow),
        old, old instanceof Old, old.constructor === Old, shape, shape instanceof Shape, Shape.make() instanceof Shape, new Square(), Object.getPrototypeOf(Square) === Shape,
        String(Shape), new Closed() instanceof Closed, Closed.n(), arrow(1), arrow.name, App.get(), draw.call(3), draw.bind(1)(2), Reflect.ownKeys(draw)])
    })()`)
    const seen = async (html: string) => {
      await rig.render(html)
      return rig.frame.evaluate(() => (window as unknown as { seen: string }).seen)
    }
    /* a page without a canvas has the functions as they are */
    const real = await seen(`<p>1</p>${helper}${caller}`)
    const second = await openRig(pages, density)
    await second.render(`<canvas id="a"></canvas>${helper}${caller}`)
    expect(await second.frame.evaluate(() => (window as unknown as { seen: string }).seen)).toBe(real)
  })

  it('leaves a page its promises: a subclass, a rejection nobody handles, a constructor written over', async () => {
    const odd = inScript(`'use strict'; window.seen = (async function () {
      var said = [], unhandled = 0
      addEventListener('unhandledrejection', function () { unhandled++ })
      class Mine extends Promise {}
      var mine = Mine.resolve(3).then(function (n) { return n + 1 })
      said.push(mine instanceof Mine, mine.constructor === Mine, await mine)
      Promise.reject(1); Promise.reject(2).then(function () {}); Promise.resolve(Promise.reject(3)); Promise.all([Promise.reject(4)])
      Promise.reject(5).finally(function () {}); (async function () { throw 6 })()
      Promise.reject(7).catch(function () {}); try { await Promise.reject(8) } catch (e) { said.push(e) }
      Promise.race([]); said.push(await Promise.any([Promise.reject(9), 10]))
      await new Promise(function (ok) { setTimeout(ok, 30) }); said.push(unhandled)
      var order = [], p = Promise.resolve()
      ;(async function () { await p; order.push('a'); await p; order.push('b'); await null; order.push('c') })()
      p.then(function () { order.push('d') }).then(function () { order.push('e') }).finally(function () { order.push('f') })
      queueMicrotask(function () { order.push('g') })
      await new Promise(function (ok) { setTimeout(ok, 9) }); said.push(order.join(''))
      var own = Promise.resolve(); own.constructor = Mine
      said.push(own.constructor === Mine, p.constructor === Promise, Promise.prototype.constructor === Promise)
      Promise.prototype.constructor = Mine; said.push(p.constructor === Mine, await p)
      Promise.prototype.constructor = Promise; said.push(p.constructor === Promise)
      try { await { then: 1 }; Promise.prototype.then.call(1) } catch (e) { said.push(e.name) }
      return JSON.stringify(said)
    })()`)
    const seen = async (html: string) => {
      await rig.render(html)
      return rig.frame.evaluate(() => (window as unknown as { seen: Promise<string> }).seen)
    }
    /* a page without a canvas has the browser's own */
    const browsers = await seen(`<p>1</p>${odd}`)
    await rig.render('<canvas id="a"></canvas>')
    expect(await seen(`<canvas id="a"></canvas>${odd}`)).toBe(browsers)
  })

  /* each script waits in its own way, looks its canvas up only then, doubles it and paints it red */
  /* what they wait for is kept in window.gates: a name of the page, which stays when they go */
  const gates = 'window.gates = window.gates || []; '
  const WAITS: Record<string, (paint: string) => string> = {
    timer: (paint) => `setTimeout(function () { ${paint} }, 5000)`,
    'timer in a timer': (paint) => `setTimeout(function () { setTimeout(function () { ${paint} }, 200) }, 1)`,
    interval: (paint) => `setInterval(function () { ${paint} }, 200)`,
    frame: (paint) => `var n = 0; (function again() { if (n++ > 20) { ${paint} } requestAnimationFrame(again) })()`,
    listener: (paint) => `addEventListener('resize', function () { ${paint} })`,
    'on a property': (paint) => `window.onresize = function () { ${paint} }`,
    promise: (paint) => `${gates}new Promise(function (go) { gates.push(go) }).then(function () { ${paint} })`,
    async: (paint) => `${gates}(async function () { await new Promise(function (go) { gates.push(go) }); ${paint} })()`,
    image: (paint) =>
      `${gates}var image = new Image(); image.onload = function () { ${paint} }; gates.push(function () { image.src = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==' })`,
    observer: (paint) => `new ResizeObserver(function () { if (window.go) { ${paint} } }).observe(document.body)`,
    attribute: (paint) =>
      `${gates}new Promise(function (go) { gates.push(go) }).then(function () { ${byId('attribute')}.setAttribute('style', 'width: 600px'); ${paint} })`,
  }
  const waiting = Object.entries(WAITS)
  const waitPage = (scripts: string) =>
    waiting.map(([id]) => `<canvas id="${id}" width="60" height="30"></canvas>`).join('') + scripts
  const waiters = (colour: Colour) =>
    waiting.map(([id, wait]) => inScript(`(function () { ${wait(chartScript(byId(id), colour))} })()`)).join('')
  /** What the scripts that wait for something wait for. */
  const letGo = () =>
    rig.frame.evaluate(() => {
      const seen = window as unknown as { go: boolean; gates: (() => void)[] }
      seen.go = true
      dispatchEvent(new Event('resize'))
      document.body.style.width = '500px'
      seen.gates.forEach((open) => open())
      return seen.gates.length
    })

  it('takes the script away before it has touched its canvas, whatever it waits for', async () => {
    await rig.render(waitPage(waiters('red')))
    await new Promise((done) => setTimeout(done, 50))
    await rig.render(waitPage(''))
    expect(await letGo()).toBe(4)
    /* the timer has its five seconds */
    await new Promise((done) => setTimeout(done, 5200))
    const now = await look(rig.frame)
    const [blank] = await rig.fresh('<canvas width="60" height="30"></canvas>')
    expect(Object.fromEntries(waiting.map(([id], k) => [id, now[k]]))).toEqual(
      Object.fromEntries(waiting.map(([id]) => [id, blank])),
    )
  })

  it('draws once, at the right size, when the script changes quickly while it waits', async () => {
    const late = (colour: Colour) =>
      waitPage(
        waiting
          .map(([id]) =>
            inScript(
              `const ${id.replaceAll(' ', '_')} = 1; setTimeout(function () { ${chartScript(byId(id), colour)} }, 60)`,
            ),
          )
          .join(''),
      )
    for (const colour of ['red', 'green', 'red', 'green', 'blue'] as const) await rig.render(late(colour))
    await new Promise((done) => setTimeout(done, 200))
    const now = await look(rig.frame)
    expect(now.map(({ box, pixels, colour }) => ({ box, pixels, colour }))).toEqual(
      waiting.map(() => ({ box: [60, 30], pixels: [120, 60], colour: 'blue' })),
    )
  })

  /* a piece that ends right after <script> leaves an empty one, which the browser has not started */
  it('runs a script once when it was empty before', async () => {
    const counted = inScript(`window.runs = (window.runs || 0) + 1; ${chartScript(byId('a'), 'blue', 'later')}`)
    const runs = () =>
      rig.frame.evaluate(() => {
        const seen = window as unknown as { runs?: number }
        const count = seen.runs
        seen.runs = 0
        return count
      })
    const canvas = '<canvas id="a"></canvas>'
    for (const [before, after] of [
      ['', ''],
      ['', canvas],
      [canvas, canvas],
    ]) {
      await rig.render(`${before}<p>Text</p><script></script>`)
      const version = `${after}<p>Text</p>${counted}`
      await rig.render(version)
      expect(await shown()).toEqual(await rig.fresh(version))
      expect(await runs()).toBe(1)
      await empty()
    }
  })

  it('leaves what is not a script as it is written: an import map, data', async () => {
    const said: string[] = []
    rig.page.on('console', (message) => said.push(message.text()))
    const version =
      `<script type="importmap">{"imports":{"chart":"https://charts.example/chart.js"}}</script>` +
      `<script type="application/json">{"a":1}</script><canvas id="a"></canvas>` +
      `<script type="module">window.chart = import.meta.resolve('chart')</script>`
    await rig.render(version)
    /* where the map sends the name: it is only read, nothing is loaded */
    const chart = await rig.frame.waitForFunction(() => (window as unknown as { chart?: string }).chart, {
      timeout: 3000,
    })
    expect(await chart.jsonValue()).toBe('https://charts.example/chart.js')
    expect(await rig.frame.$eval('[type="application/json"]', (el) => el.textContent)).toBe('{"a":1}')
    expect(said).toEqual([])
  })

  it.each<[Mark, Scripts]>([
    ['id', 'one'],
    ['id', 'inside'],
    ['class', 'one'],
    ['class', 'inside'],
    ['none', 'one'],
    ['none', 'inside'],
  ])('ends like a fresh load when the page is written piece by piece: mark: %s, scripts: %s', async (told, scripts) => {
    const whole = cardPage([RED, GREEN, BLUE], told, scripts)
    const cuts = new Set(Array.from({ length: 12 }, (_, k) => Math.round((whole.length * (k + 1)) / 13)))
    for (const tag of whole.matchAll(/<script>/g)) cuts.add(tag.index + tag[0].length)
    for (const cut of [...cuts].sort((a, b) => a - b)) await rig.render(whole.slice(0, cut))
    await rig.render(whole)
    const now = await look(rig.frame)
    expect(now).toEqual(await rig.fresh(whole))
    expect(now.map((canvas) => canvas.colour)).toEqual(['red', 'green', 'blue'])
  })
})

/* A browser keeps about sixteen 3D contexts for all the frames, and takes the
   oldest away. The shared browser has none without a graphics card, so these
   tests start one that draws WebGL in software. */
describe.skipIf(!findBrowserPath())('a canvas that draws in 3D', () => {
  let browser: Browser
  beforeAll(async () => {
    browser = await puppeteer.launch({
      executablePath: findBrowserPath()!,
      args: [
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader',
        ...(process.env.CHROME_NO_SANDBOX ? ['--no-sandbox', '--disable-dev-shm-usage'] : []),
      ],
    })
  }, 60_000)
  afterAll(() => browser?.close())

  it.for(['once', 'at every frame'])(
    'keeps its context when the script of another frame changes 24 times: drawn %s',
    { timeout: 60_000 },
    async (when, context) => {
      const rig = await openRig({ open: () => browser.newPage() }, 1)
      const scene = (rgb: string) =>
        `<canvas id="a" width="200" height="100"></canvas>${inScript(`(function () {
      var gl = ${byId('a')}.getContext('webgl', { preserveDrawingBuffer: true })
      function paint() { gl.clearColor(${rgb}, 1); gl.clear(gl.COLOR_BUFFER_BIT)${when === 'once' ? '' : '; requestAnimationFrame(paint)'} }
      paint() })()`)}`
      const works = await rig.frame.evaluate(() => {
        const gl = document.createElement('canvas').getContext('webgl')
        gl?.getExtension('WEBGL_lose_context')?.loseContext()
        return !!gl
      })
      if (!works) return context.skip('this browser gives no WebGL')
      await rig.page.evaluate(() => {
        const fixture = window as unknown as Fixture
        fixture.messages = []
        fixture.addFrame()
      })
      await frameReady(rig.page, 1)
      const beside = rig.page.frames().at(-1)!
      const state = (frame: Frame) =>
        frame.$eval('canvas', (el) => (el.getContext('webgl') as WebGLRenderingContext).isContextLost())

      await rig.render(scene('0, 0.8, 0'))
      await settle(rig.frame)
      const before = await look(rig.frame)
      expect(before[0]!.colour).toBe('green')
      for (let k = 0; k < 24; k++) await rig.ask({ type: 'doop:html', html: scene(`0, 0, ${0.7 + k / 100}`) }, 1)
      await settle(beside)

      expect(await state(rig.frame)).toBe(false)
      expect(await look(rig.frame)).toEqual(before)
      expect(await state(beside)).toBe(false)
      expect((await look(beside))[0]!.colour).toBe('blue')
      await rig.page.close()
    },
  )
})
