import { beforeEach, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot'
import { pagePerTest } from './browser'
import { canvasFrame, openCanvasPage } from './canvasPageFixture'
import type { Canvas, Frame } from '../shared/types'

const BLACK = 'rgb(11, 11, 12)'
const WHITE = 'rgb(255, 255, 255)'
const YELLOW = 'rgb(255, 255, 45)'

const HTML = `<!doctype html><html><head><style>
  body { margin: 0; background: #fff }
  div { position: absolute }
  #light, #dark, #photo, #glass { width: 180px; height: 120px }
  #light { left: 20px; top: 20px; background: #eee }
  #dark { left: 220px; top: 20px; background: #101014 }
  #photo { left: 20px; top: 160px; background: #101014 linear-gradient(#123, #456) }
  #glass { left: 220px; top: 160px; background: #101014 }
  #veil { inset: 0; background: rgb(255 255 255 / 0.2) }
  .in { left: 40px; top: 40px; width: 80px; height: 40px; background: #7a7 }
</style></head><body>
  <div id="light"><div class="in" id="on-light"></div></div>
  <div id="dark"><div class="in" id="on-dark"></div></div>
  <div id="photo"><div class="in" id="on-photo"></div></div>
  <div id="glass"><div id="veil"><div class="in" id="on-veil"></div></div></div>
</body></html>`

const COVER = `<!doctype html><html><head><style>
  body { margin: 0; background: #101014 } #cover { height: 300px; background: #7a7 }
</style></head><body><div id="cover"></div></body></html>`

const MAIN: Frame = {
  ...canvasFrame({ id: 'main', name: 'Pricing', x: 0, y: 0, width: 420, height: 300 }),
  html: HTML,
}
const SIDE: Frame = {
  ...canvasFrame({ id: 'side', name: 'Cover', x: 500, y: 0, width: 420, height: 300 }),
  html: COVER,
}

/* what one picked, points at, moves or draws is a thin line, black or white by
   what is behind it (docs/design/interface.md, What is picked) */
describe.skipIf(!findBrowserPath())('the marks of what is picked', () => {
  const pages = pagePerTest()
  let page: Page

  beforeEach(async () => {
    page = await pages.open()
    page.setDefaultTimeout(10_000)
    await page.setViewport({ width: 2200, height: 1000 })
    await openCanvasPage(page, [MAIN, SIDE])
  })

  const set = (state: Record<string, unknown>) =>
    page.evaluate((state) => window.canvasPageHarness.set(state as never), state)

  /** the canvas again, on a page with this colour */
  async function reseed(patch: Partial<Canvas>, page?: string) {
    await set({
      ...(page && { activePageId: page }),
      canvas: { id: 'c', name: 'Canvas', frames: [MAIN, SIDE], role: 'edit', createdAt: 0, updatedAt: 0, ...patch },
    })
  }
  const pageColour = (background: string) => reseed({ pages: [{ id: 'first', name: 'Main', background }] }, 'first')

  /** a line's colour, its width on screen and the room between it and its thing */
  function line(selector: string) {
    return page.$eval(selector, (el) => {
      const css = getComputedStyle(el, '::before')
      const zoom = Number(getComputedStyle(el).getPropertyValue('--zoom')) || 1
      const [, colour, spread] = /^(rgb\([^)]*\)) 0px 0px 0px ([\d.]+)px$/.exec(css.boxShadow) ?? []
      return {
        colour,
        width: Math.round(Number(spread) * zoom * 100) / 100,
        gap: Math.round(-parseFloat(css.top) * zoom * 100) / 100 || 0,
      }
    })
  }

  async function pickElement(id: string, frameId = 'main') {
    await set({
      selectedId: frameId,
      selectedIds: [frameId],
      selectedElement: { frameId, selector: `#${id}` },
      selectedElements: [`#${id}`],
    })
    await page.waitForSelector('[data-element-outline]')
  }
  const pickFrames = (...ids: string[]) =>
    set({ selectedId: ids[0], selectedIds: ids, selectedElement: null, selectedElements: [] })

  const count = (selector: string) => page.$$eval(selector, (all) => all.length)
  const SQUARES = '.pick-square'

  async function over(id: string, frame = 0) {
    const surface = (await page.$$('[data-frame-surface]'))[frame]!
    const doc = (await (await surface.$('iframe'))!.contentFrame())!
    const inner = await (await doc.waitForSelector(`#${id}`))!.evaluate((el) => {
      const r = el.getBoundingClientRect()
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
    })
    const outer = await surface.evaluate((el) => {
      const r = el.getBoundingClientRect()
      return { x: r.x, y: r.y, scale: r.width / 420 }
    })
    return { x: outer.x + inner.x * outer.scale, y: outer.y + inner.y * outer.scale }
  }

  it('draws a frame in black on a light page and in white, a pixel away, on a dark one', async () => {
    await pickFrames('main')
    await page.waitForSelector('[data-frame-selection]')
    expect(await line('[data-frame-selection]')).toEqual({ colour: BLACK, width: 1, gap: 0 })
    const square = () =>
      page.$eval(SQUARES, (el) => {
        const css = getComputedStyle(el)
        return { fill: css.backgroundColor, edge: /^rgb\([^)]*\)/.exec(css.boxShadow)?.[0] }
      })
    expect(await count(SQUARES)).toBe(4)
    expect(await square()).toEqual({ fill: YELLOW, edge: BLACK })

    await pageColour('#101014')
    await expect.poll(() => line('[data-frame-selection]')).toEqual({ colour: WHITE, width: 1, gap: 1 })
    expect(await square()).toEqual({ fill: YELLOW, edge: WHITE })
  })

  it('puts the middle of each square on the corner of the line', async () => {
    for (const [colour, off] of [
      ['#ffffff', 0.5],
      ['#101014', 1.5],
    ] as const) {
      await pageColour(colour)
      await pickFrames('main')
      await page.waitForSelector('[data-frame-selection]')
      const from = await page.evaluate(() => {
        const frame = document.querySelector('[data-frame-selection]')!.getBoundingClientRect()
        const square = document.querySelector('[data-frame-resize-handle="se"] .pick-square')!.getBoundingClientRect()
        return [square.x + square.width / 2 - frame.right, square.y + square.height / 2 - frame.bottom]
      })
      expect(from[0]).toBeCloseTo(off, 1)
      expect(from[1]).toBeCloseTo(off, 1)
    }
  })

  it('reads what is behind an element from its parent up, and is black when it cannot know', async () => {
    const colours: Record<string, string | undefined> = {}
    for (const id of ['on-light', 'on-dark', 'on-photo', 'on-veil']) {
      await pickElement(id)
      await page.waitForSelector('[data-element-outline][data-backdrop]')
      await expect
        .poll(async () => (await line('[data-element-outline]')).colour)
        .toBe(id === 'on-dark' || id === 'on-veil' ? WHITE : BLACK)
      colours[id] = (await line('[data-element-outline]')).colour
    }
    /* a see-through background is passed for the opaque one behind it */
    expect(colours).toEqual({ 'on-light': BLACK, 'on-dark': WHITE, 'on-photo': BLACK, 'on-veil': WHITE })
    expect(await count(SQUARES)).toBe(4)
  })

  it('takes the colour for the page when an element covers its frame', async () => {
    await pickElement('cover', 'side')
    /* its parent is dark, but the four sides of the line are on the light page */
    await expect.poll(async () => (await line('[data-element-outline]')).colour).toBe(BLACK)
    expect(await page.$('[data-element-outline][data-backdrop]')).toBeNull()
  })

  it('shows the line alone to somebody who cannot edit, with another tool and on a locked frame', async () => {
    await pickFrames('main')
    await expect.poll(() => count(SQUARES)).toBe(4)
    await set({ tool: 'hand' })
    await expect.poll(() => count(SQUARES)).toBe(0)
    expect(await count('[data-frame-selection]')).toBe(1)
    await set({ tool: 'select' })
    await expect.poll(() => count(SQUARES)).toBe(4)
    await reseed({ role: 'view' })
    await expect.poll(() => count(SQUARES)).toBe(0)
    expect(await count('[data-frame-selection]')).toBe(1)
    await reseed({ frames: [{ ...MAIN, locked: true }, SIDE] })
    await expect.poll(() => count(SQUARES)).toBe(0)
    expect(await count('[data-frame-selection]')).toBe(1)
  })

  it('gives each of several things its line: frames keep their squares, elements have none', async () => {
    await pickFrames('main', 'side')
    await expect.poll(() => count('[data-frame-selection]')).toBe(2)
    expect(await count(SQUARES)).toBe(8)
    await set({
      selectedId: 'main',
      selectedIds: ['main'],
      selectedElement: { frameId: 'main', selector: '#on-light' },
      selectedElements: ['#on-dark', '#on-light'],
    })
    await page.waitForSelector('[data-element-outline]')
    await page.waitForSelector('[data-picked-element]')
    await expect.poll(() => count(SQUARES)).toBe(0)
    /* each on its own background */
    expect((await line('[data-element-outline]')).colour).toBe(BLACK)
    expect((await line('[data-picked-element]')).colour).toBe(WHITE)
  })

  it('shows where a hidden frame is, and brings it back', async () => {
    await reseed({ frames: [{ ...MAIN, hidden: true }, SIDE] })
    await pickFrames('main')
    await page.waitForSelector('[data-hidden-frame]')
    const words = () => page.$eval('[data-hidden-frame]', (el) => (el as HTMLElement).innerText)
    expect(await words()).toContain('Pricing is hidden')
    expect(await count(SQUARES)).toBe(0)
    const dashes = await page.$eval('[data-hidden-frame-line] rect', (el) => getComputedStyle(el).strokeDasharray)
    expect(dashes).not.toBe('none')

    /* somebody who may only look has nothing to press */
    await reseed({ role: 'view', frames: [{ ...MAIN, hidden: true }, SIDE] })
    await expect.poll(() => count('[data-hidden-frame] button')).toBe(0)
    await reseed({ frames: [{ ...MAIN, hidden: true }, SIDE] })
    await page.waitForSelector('[data-hidden-frame] button')
    expect(await words()).toContain('Show it')
    await page.click('[data-hidden-frame] button')
    await expect
      .poll(() => page.evaluate(() => !!window.canvasPageHarness.frames().find((f) => f.id === 'main')?.hidden))
      .toBe(false)
    expect(await count('[data-hidden-frame]')).toBe(0)
  })

  it('names an element under the pointer on black, with the line alone', async () => {
    await pickFrames()
    const at = await over('on-dark')
    /* each frame has a line that waits for the pointer */
    expect(await count('[data-frame-hover]')).toBe(2)
    await page.mouse.move(at.x - 2, at.y)
    await page.mouse.move(at.x, at.y, { steps: 3 })
    await page.waitForSelector('[data-hover-outline] [data-slot="tag"]')
    /* over an element, the element has it and its frame does not */
    expect(await count('[data-frame-hover]')).toBe(1)
    await expect.poll(async () => (await line('[data-hover-outline]')).colour).toBe(WHITE)
    expect(await count(SQUARES)).toBe(0)
    const tag = await page.$eval('[data-hover-outline] [data-slot="tag"]', (el) => {
      const css = getComputedStyle(el)
      return {
        words: el.textContent,
        fill: css.backgroundColor,
        ink: css.color,
        height: Math.round(el.getBoundingClientRect().height),
        corners: css.borderRadius,
        face: css.fontFamily.split(',')[0]!.replaceAll('"', ''),
      }
    })
    /* black on a dark background too, 18px tall */
    expect(tag).toEqual({
      words: 'div#on-dark',
      fill: BLACK,
      ink: WHITE,
      height: 18,
      corners: '0px',
      face: 'Share Tech Mono',
    })
  })

  it('draws the magnets by the colour of the page', async () => {
    const guide = { axis: 'v', at: 40, from: 0, to: 200 }
    await set({ snapGuides: [guide] })
    const fill = (selector: string) => page.$eval(selector, (el) => getComputedStyle(el).backgroundColor)
    await page.waitForSelector('[data-snap-guide]')
    expect(await fill('[data-snap-guide]')).toBe(BLACK)
    await pageColour('#101014')
    await expect.poll(() => fill('[data-snap-guide]')).toBe(WHITE)
    /* over an element, the background of that element wins */
    await set({ snapGuides: [{ ...guide, backdrop: 'light' }] })
    await expect.poll(() => fill('[data-snap-guide]')).toBe(BLACK)
  })

  /** the frame under test: its place on the page and what is in it */
  const only = (body: string): Frame => ({
    ...MAIN,
    html: `<!doctype html><html><head><style>body { margin: 0; background: #fff }</style></head><body>${body}</body></html>`,
  })

  /** what an element is filled with, as a screen gets it: red, green, blue and how opaque */
  const fillOf = (selector: string) =>
    page.$eval(selector, (el) => {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 1
      const pen = canvas.getContext('2d')!
      pen.fillStyle = getComputedStyle(el).backgroundColor
      pen.fillRect(0, 0, 1, 1)
      const [r = 0, , , a = 0] = pen.getImageData(0, 0, 1, 1).data
      return { ink: a === 0 ? 'none' : r < 20 ? 'black' : r > 250 ? 'white' : `red ${r}`, opacity: a / 255 }
    })

  it('gives two elements picked with real clicks a line each and no squares', async () => {
    /* one has an id, the others are named by their place, as in most designs */
    await reseed({
      frames: [only('<h1 id="title">Pricing</h1><p>Starter</p><p>Team</p>'), SIDE],
    })
    const title = await over('title')
    const team = await over('title ~ p:last-of-type')
    await page.mouse.click(title.x, title.y)
    await page.waitForSelector('[data-element-outline]')
    await expect.poll(() => count(SQUARES)).toBe(4)
    await page.keyboard.down('Shift')
    await page.mouse.click(team.x, team.y)
    await page.keyboard.up('Shift')
    await page.waitForSelector('[data-picked-element]')
    await expect.poll(() => count(SQUARES)).toBe(0)
    expect(await count('[data-element-outline]')).toBe(1)
    expect(await count('[data-picked-element]')).toBe(1)
    for (const selector of ['[data-element-outline]', '[data-picked-element]'])
      expect(await line(selector)).toEqual({ colour: BLACK, width: 1, gap: 0 })
    /* round two different things */
    const tops = await page.$$eval('[data-element-outline], [data-picked-element]', (all) =>
      all.map((el) => Math.round(el.getBoundingClientRect().top)),
    )
    expect(new Set(tops).size).toBe(2)
  })

  it('leaves the line alone round a text that is being edited', async () => {
    await reseed({ frames: [only('<h1 id="title">Pricing</h1>'), SIDE] })
    const title = await over('title')
    await page.mouse.click(title.x, title.y)
    await expect.poll(() => count(SQUARES)).toBe(4)
    await page.mouse.click(title.x, title.y, { count: 2 })
    await page.waitForSelector('[data-editing-outline]')
    const doc = (await (await page.$('[data-frame-surface] iframe'))!.contentFrame())!
    await doc.waitForSelector('#title[contenteditable]')
    expect(await count(SQUARES)).toBe(0)
    expect(await count('[data-element-outline]')).toBe(0)
    expect(await line('[data-editing-outline]')).toEqual({ colour: BLACK, width: 1, gap: 0 })
  })

  describe.each([
    ['light', '#ffffff', 'black', BLACK],
    ['dark', '#101014', 'white', WHITE],
  ] as const)('on a %s page', (_tone, background, ink, colour) => {
    beforeEach(() => pageColour(background))

    it(`draws the box one drags in ${ink}`, async () => {
      const surface = await page.$eval('[data-frame-surface]', (el) => el.getBoundingClientRect().toJSON() as DOMRect)
      const from = { x: surface.left + 40, y: surface.bottom + 160 }
      await page.mouse.move(from.x, from.y)
      await page.mouse.down()
      await page.mouse.move(from.x + 200, from.y - 60, { steps: 5 })
      await page.waitForSelector('[data-marquee]')
      expect(await line('[data-marquee]')).toMatchObject({ colour, width: 1 })
      const fill = await fillOf('[data-marquee]')
      expect(fill.opacity).toBeCloseTo(0.08, 1)
      await page.mouse.up()
    })

    it(`draws a guide in ${ink}, stronger under the pointer`, async () => {
      await reseed(
        {
          pages: [{ id: 'first', name: 'Main', background }],
          guides: [{ id: 'g', pageId: 'first', axis: 'v', at: 460 }],
        },
        'first',
      )
      await set({ rulers: true })
      await page.waitForSelector('[data-guide]')
      await page.mouse.move(5, 995)
      const rest = await fillOf('[data-guide] > div')
      expect(rest.ink).toBe(ink)
      expect(rest.opacity).toBeCloseTo(0.6, 1)
      /* a machine with no mouse, like the ones of CI, turns hover styles off */
      const mouse = await page.evaluate(() => matchMedia('(hover: hover)').matches)
      const guide = await page.$eval('[data-guide]', (el) => el.getBoundingClientRect().toJSON() as DOMRect)
      await page.mouse.move(guide.left + guide.width / 2, 700, { steps: 3 })
      await expect.poll(() => fillOf('[data-guide] > div')).toEqual({ ink, opacity: mouse ? 1 : rest.opacity })
    })

    it(`draws the frame a shape will land in, in ${ink}`, async () => {
      await reseed(
        {
          pages: [{ id: 'first', name: 'Main', background }],
          frames: [
            only(
              '<div id="shape" data-doop-drawing="rectangle" style="position:absolute;left:150px;top:100px;width:80px;height:60px;background:coral"></div>',
            ),
            SIDE,
          ],
        },
        'first',
      )
      const from = await over('shape')
      const to = await over('cover', 1)
      await page.mouse.move(from.x, from.y)
      await page.mouse.down()
      await page.mouse.move(to.x, to.y, { steps: 8 })
      await page.waitForSelector('[data-drawing-drop-target="side"]')
      expect(await line('[data-drawing-drop-target]')).toMatchObject({ colour, width: 2 })
      await page.keyboard.press('Escape')
      await page.mouse.up()
    })

    it(`draws the place an element will land in ${ink}, by what is behind that place`, async () => {
      /* the page of the canvas is the other colour, so that it cannot be what answers */
      await reseed({
        pages: [{ id: 'first', name: 'Main', background: background === '#ffffff' ? '#101014' : '#ffffff' }],
        frames: [
          only(`<div style="display:flex;gap:40px;padding:20px;background:${background}">
            <div style="width:140px;height:120px;background:${background}"><div id="moved" style="height:40px;background:coral"></div></div>
            <div style="width:140px;background:${background}"><p id="there" style="margin:0;height:60px">Here</p></div>
          </div>`),
          SIDE,
        ],
      })
      const from = await over('moved')
      const to = await over('there')
      await page.mouse.move(from.x, from.y)
      await page.mouse.down()
      await page.mouse.move(to.x, to.y + 10, { steps: 6 })
      await page.waitForSelector('[data-element-drop-indicator]')
      await page.waitForSelector('[data-element-drop-target]')
      expect(await fillOf('[data-element-drop-indicator]')).toEqual({ ink, opacity: 1 })
      expect(await line('[data-element-drop-target]')).toMatchObject({ colour, width: 1 })
      await page.keyboard.press('Escape')
      await page.mouse.up()
    })
  })
})
