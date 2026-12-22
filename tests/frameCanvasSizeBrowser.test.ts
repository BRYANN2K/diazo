import { beforeEach, describe, expect, it } from 'vitest'
import type { Frame, Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot'
import { fixtureUrl, pagePerTest } from './browser'

type Message = { type: string; reqId?: string; html?: string }
/* the replay fixture collects every frame message on window.messages; the
   cast is inlined because puppeteer serialises each callback's source */
type Fixture = { messages: Message[]; testReady: boolean }
/* what the test pages below put on their own window */
type Art = { size(width: number, height: number): void; paint(): void; painted: number }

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

/* A script that draws in a canvas sets its size on the element, where the
   frame's HTML has none. A change to the page is applied to the live
   document, and used to take that size away with the drawing: the canvas
   went back to 300 x 150 while its script kept drawing at the old scale. */
describe.skipIf(!findBrowserPath())('a canvas sized by the page’s own script', () => {
  const pages = pagePerTest()
  let page: Page
  let frame: Frame
  let seq = 0
  beforeEach(async () => {
    seq = 0
    page = await pages.open()
    /* two pixels a point, where the canvas's pixels and its box differ */
    await page.setViewport({ width: 900, height: 700, deviceScaleFactor: 2 })
    await page.goto(fixtureUrl('frameReplay.html'))
    await page.waitForFunction(
      () =>
        (window as unknown as Fixture).testReady &&
        (window as unknown as Fixture).messages.some((m) => m.type === 'doop:frame-ready'),
      { timeout: 60_000 },
    )
    frame = page.frames().find((one) => one !== page.mainFrame())!
  }, 60_000)

  async function send(message: Record<string, unknown>) {
    await page.evaluate(
      (message) => document.querySelector('iframe')!.contentWindow!.postMessage(message, '*'),
      message,
    )
  }
  async function ask(message: Record<string, unknown>) {
    const reqId = `canvas-${++seq}`
    await send({ ...message, reqId })
    await page.waitForFunction((id) => (window as unknown as Fixture).messages.some((m) => m.reqId === id), {}, reqId)
  }
  /** Shows a version of the page, as an edit, an undo and a redo all do. */
  const render = (html: string) => ask({ type: 'doop:html', html })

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

  it('drops a width tried from the panel at the next render, and finds the script’s again', async () => {
    await render(artPage({ box: true }))
    await ask({ type: 'doop:style', selector: '#art', styles: { width: '260px' } })
    expect(await box()).toEqual([260, 100])
    await render(artPage({ box: true, title: 'An edit' }))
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
      await send({ type: 'doop:edit', on: true })
      await send({ type: 'doop:edit', on: false })
    })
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
