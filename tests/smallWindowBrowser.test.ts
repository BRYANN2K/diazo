import { beforeEach, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { en } from '../src/lib/i18n/en'
import { ptBR } from '../src/lib/i18n/pt-BR'
import { findBrowserPath } from '../server/screenshot'
import { nextFrames, pagePerTest } from './browser'
import { canvasFrame } from './canvasPageFixture'
import { FLOATING, boxOf, headOf } from './rightHeadRig'

/* The small bar of a text between the two columns, and the Comment tool on a frame that is
   tiny on the screen (DIA-180). */

const HTML = `<!doctype html><html><head><style>body { margin: 0; font: 40px/50px sans-serif } h1, p { position: absolute; margin: 0; font: inherit }</style></head>
<body><h1 data-doop-id="left" style="left:0;top:150px">Left</h1><h1 data-doop-id="right" style="right:0;top:150px">Right</h1><p data-doop-id="low" style="left:300px;top:300px">Low</p></body></html>`
const frame = (patch: object = {}) => ({
  ...canvasFrame({ id: 'a', name: 'A', x: 0, y: 0, width: 800, height: 400 }),
  html: HTML,
  ...patch,
})
const BAR = '[data-element-bar]'
const LEFT = '[data-layers-panel]'
const RIGHT = '[data-right-column]'
const FIELD = '[data-comment-ui] textarea'

describe.skipIf(!findBrowserPath())('in a small window', { timeout: 60_000 }, () => {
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
        sent.push({
          method: request.method(),
          path: new URL(request.url()).pathname,
          body: request.postData() ?? '',
        })
    })
  })

  const inside = async () => (await (await page.$('[data-frame-surface] iframe'))!.contentFrame())!
  /** Picks an element by the store: the way to pick it is another test's. */
  async function pick(id: string) {
    await head.set({ selectedId: null, selectedIds: [], selectedElement: null })
    await head.set({
      ...{ selectedId: 'a', selectedIds: ['a'] },
      selectedElement: { frameId: 'a', selector: `[data-doop-id="${id}"]` },
    })
    await page.waitForSelector(BAR)
    await nextFrames(page)
  }
  /** The room between the columns that are open. */
  const room = () =>
    page.evaluate(
      (left, right) => [
        document.querySelector(left)?.getBoundingClientRect().right ?? 0,
        document.querySelector(right)?.getBoundingClientRect().left ?? innerWidth,
      ],
      LEFT,
      RIGHT,
    )
  async function expectBetween(selector: string, what: string) {
    const [from, to] = (await room()) as [number, number]
    const box = await boxOf(page, selector)
    expect(box.left, `${what}: left`).toBeGreaterThanOrEqual(from - 0.5)
    expect(box.right, `${what}: right`).toBeLessThanOrEqual(to + 0.5)
    expect(box.top, `${what}: top`).toBeGreaterThanOrEqual(0)
    return box
  }
  /** Each button of the bar: its name, and whether it is what lies under the pointer. */
  const buttons = () =>
    page.$$eval(`${BAR} button`, (all) =>
      all.map((el) => {
        const { left, top, right, bottom } = el.getBoundingClientRect()
        return [
          el.getAttribute('aria-label') ?? el.textContent!.trim(),
          el.contains(document.elementFromPoint((left + right) / 2, (top + bottom) / 2)),
        ]
      }),
    )
  const isFolded = () => page.$eval(BAR, (el) => !!el.closest('[data-folded]'))
  /** Puts the corner of an element at a point of the window. */
  const putAt = async (x: number, y: number, zoom: number, corner: { x: number; y: number }) =>
    head.set({ viewport: { x: x - corner.x * zoom, y: y - corner.y * zoom, zoom } })

  it.each([
    ['en', en],
    ['pt-BR', ptBR],
  ] as const)('keeps the small bar of a text between the columns, in %s', async (locale, words) => {
    const { stage } = words
    const names = [stage.elementComment, stage.askAi, stage.code, stage.copyLinkToElement, stage.editText]
    await head.open({ width: 1024, storage: { 'doop-locale': locale }, frames: [frame()] })
    for (const width of [901, 1024, 1100]) {
      await page.setViewport({ width, height: 900 })
      await nextFrames(page)
      const [from, to] = (await room()) as [number, number]
      for (const [where, id, x, corner] of [
        ['near the right column', 'right', to - 60, { x: 700, y: 150 }],
        ['near the left column', 'left', from - 20, { x: 0, y: 150 }],
      ] as const) {
        for (const y of [400, 6]) {
          await putAt(x, y, 0.5, corner)
          await pick(id)
          const what = `${width}px, ${where}, ${y}px down`
          await expectBetween(BAR, what)
          expect(await buttons(), what).toEqual(names.map((name) => [name, true]))
        }
      }
    }
    /* one real click, and what one types is in the text */
    await page.setViewport({ width: 901, height: 900 })
    await putAt(300, 400, 0.5, { x: 0, y: 150 })
    await pick('left')
    await page.click(`${BAR} button:last-of-type`)
    const typed = async () => (await inside()).evaluate(() => (document.activeElement as HTMLElement).innerText)
    await expect.poll(typed).toBe('Left')
    await page.keyboard.type('Bonjour')
    await expect.poll(typed).toBe('Bonjour')
    /* the row of the text's format stands on it */
    await expectBetween('[role="group"][aria-label="' + stage.textFormatting + '"]', 'the format')
    await expectBetween(BAR, 'the bar while one edits')
  })

  it('keeps it there at every zoom, turned, floating, under the heads and with the columns folded', async () => {
    await head.open({ width: 901, storage: { ...FLOATING, 'doop:rulers': '1' }, frames: [frame()] })
    for (const zoom of [0.02, 1, 8]) {
      const [, to] = (await room()) as [number, number]
      await putAt(to - 30, 400, zoom, { x: 300, y: 300 })
      await pick('low')
      await expectBetween(BAR, `zoom ${zoom}`)
      expect((await buttons()).every(([, isHit]) => isHit)).toBe(true)
    }
    await head.canvas({}, [frame({ rotation: 30 })])
    await putAt(400, 300, 0.5, { x: 0, y: 0 })
    await pick('low')
    await expectBetween(BAR, 'turned')
    /* the heads stay when the columns fold */
    await head.canvas({}, [frame()])
    await head.set({ columnOpen: false, rightColumnOpen: false })
    for (const x of [30, 700]) {
      await putAt(x, 70, 0.5, { x: 0, y: 150 })
      await pick('left')
      expect(await isFolded(), 'there is room for the words').toBe(false)
      expect((await buttons()).every(([, isHit]) => isHit)).toBe(true)
    }
    /* what opens from it: the code, then the box of a comment */
    await head.set({ columnOpen: true, rightColumnOpen: true })
    const [, to] = (await room()) as [number, number]
    await putAt(to - 30, 400, 0.5, { x: 0, y: 150 })
    await pick('left')
    await page.click(`${BAR} button:nth-of-type(3)`)
    await page.waitForSelector('[data-comment-ui] pre')
    await nextFrames(page)
    await expectBetween('[data-comment-ui] div:has(> pre)', 'the code')
    await page.click(`${BAR} button:nth-of-type(1)`)
    await page.waitForSelector(FIELD)
    await nextFrames(page)
    await expectBetween('[data-comment-ui] div:has(> div > textarea)', 'the box of a comment')
  })

  it('follows the camera, folds and unfolds with the room, and does not move where it fits', async () => {
    await head.open({ width: 1440, frames: [frame()] })
    await putAt(500, 400, 0.5, { x: 0, y: 150 })
    await pick('left')
    expect(await isFolded()).toBe(false)
    /* 8px over the corner of the text, or 30 with its grips */
    const free = await boxOf(page, BAR)
    /* the frame keeps the bar 4px in from its own edge */
    expect([free.left, free.bottom].map(Math.round)).toEqual([502, 370])
    await page.setViewport({ width: 1024, height: 900 })
    await nextFrames(page)
    expect(await isFolded()).toBe(true)
    /* a glyph alone says its name in a tip, where there is a pointer that hovers */
    if (await page.evaluate(() => matchMedia('(hover: hover)').matches))
      expect(await head.tip(`${BAR} button:last-of-type`)).toBe(en.stage.editText)
    await head.set({ viewport: { x: 660, y: 325, zoom: 0.5 } })
    await expectBetween(BAR, 'after a pan')
    await page.setViewport({ width: 1440, height: 900 })
    await head.set({ viewport: { x: 500, y: 325, zoom: 0.5 } })
    expect(await isFolded()).toBe(false)
    expect(await boxOf(page, BAR)).toEqual(free)
  })

  it.each([0.08, 0.02, 1])('opens the box of a comment with one click on a frame, at %d', async (zoom) => {
    await head.open({ frames: [frame({ width: 1440, height: 900 })] })
    await head.set({ tool: 'comment', viewport: { x: 500, y: 400, zoom } })
    /* the level of detail follows the camera once it has settled */
    await page.evaluate(() => window.canvasPageHarness.settled())
    if (zoom < 1) expect(await page.$('[data-frame-surface] iframe')).toBeNull()
    /* over the word "Low" */
    await page.mouse.click(500 + 330 * zoom, 400 + 325 * zoom)
    await page.waitForSelector(FIELD)
    expect(await page.$eval(FIELD, (el) => el === document.activeElement)).toBe(true)
    await page.keyboard.type('Here')
    await page.keyboard.down('Control')
    await page.keyboard.press('Enter')
    await page.keyboard.up('Control')
    const posted = () => sent.filter(({ path }) => path.endsWith('/comments'))
    await expect.poll(posted).toHaveLength(1)
    expect(posted()[0]!.path).toBe('/api/frames/a/comments')
    expect(JSON.parse(posted()[0]!.body)).toMatchObject({ text: 'Here', elementId: 'low' })
  })

  it('waits for the HTML of a frame for a comment alone: a plain click picks the frame, however fast it comes', async () => {
    const whole = frame({ width: 1440, height: 900 })
    const coming = { ...whole, html: '', htmlDeferred: true } as typeof whole
    for (const tool of ['select', 'comment']) {
      await head.open({ frames: [coming] })
      await head.set({ tool, viewport: { x: 500, y: 400, zoom: 0.3 } })
      await page.mouse.click(500 + 330 * 0.3, 400 + 325 * 0.3)
      /* well inside the 250ms that a plain click waits for a second one */
      await head.canvas({}, [whole])
      if (tool === 'comment') await page.waitForSelector(FIELD)
      else {
        await page.waitForSelector('[data-frame-surface] iframe')
        await new Promise((done) => setTimeout(done, 600))
        expect(await page.$(BAR)).toBeNull()
        const picked = await page.evaluate(() => {
          const { selectedId, selectedElement } = window.canvasPageHarness.get()
          return { selectedId, selectedElement }
        })
        expect(picked).toEqual({ selectedId: 'a', selectedElement: null })
      }
    }
  })

  /** Before the page is opened, so that this listener comes before those of the app. From `keepBack` on,
      what the document of frame A says is kept, for the messages whose name starts with `says`. */
  const readyToHold = (says: string) =>
    page.evaluateOnNewDocument((says) => {
      let kept: MessageEvent[] | null = null
      let frameA: MessageEvent['source'] = null
      window.addEventListener('message', (event) => {
        const name = String(event.data?.type)
        if (!kept || !event.isTrusted || !name.startsWith('doop:')) return
        /* no other frame has a document until one is clicked, so the first to speak is A */
        frameA ??= event.source
        if (event.source !== frameA || !name.startsWith(says)) return
        event.stopImmediatePropagation()
        kept.push(event)
      })
      Object.assign(window, {
        keepBack: () => {
          kept = []
          frameA = null
        },
        hasKept: () => !!kept?.length,
        letGo: () => {
          const late = kept ?? []
          kept = null
          for (const { data, source, ports } of late)
            window.dispatchEvent(new MessageEvent('message', { data, source, ports: [...ports] }))
        },
      })
    }, says)

  it.each([
    ['before the document answers', 'doop:'],
    ['with the answer on its way', 'doop:probe-result'],
  ])('forgets that click with another tool, Esc, another frame, or the frame deleted, %s', async (_when, says) => {
    const other = { ...canvasFrame({ id: 'b', name: 'B', x: 3000, y: 0, width: 1440, height: 900 }), html: HTML }
    const both = [frame({ width: 1440, height: 900 }), other]
    await readyToHold(says)
    await head.open({ frames: both })
    const ends: Record<string, () => Promise<unknown>> = {
      nothing: () => Promise.resolve(),
      'another tool': () => page.keyboard.press('v'),
      Esc: () => page.keyboard.press('Escape'),
      'another frame': () => page.mouse.click(500 + 3700 * 0.02, 400 + 450 * 0.02),
      'the frame is deleted': () => head.canvas({}, [other]),
    }
    for (const [what, end] of Object.entries(ends)) {
      await head.canvas({}, both)
      await head.set({
        ...{ selectedId: null, selectedIds: [], selectedElement: null, tool: 'comment' },
        viewport: { x: 500, y: 400, zoom: 0.02 },
      })
      await page.evaluate(() => window.canvasPageHarness.settled())
      await page.waitForFunction(() => !document.querySelector('[data-frame-surface] iframe'))
      await page.evaluate('keepBack()')
      await page.mouse.click(500 + 330 * 0.02, 400 + 325 * 0.02)
      /* the document has spoken, and nobody heard it yet */
      await page.waitForFunction('hasKept()')
      expect(await page.$(FIELD), what).toBeNull()
      await end()
      if (what === 'another frame') await page.waitForSelector(FIELD)
      await page.evaluate('letGo()')
      if (what === 'nothing') await page.waitForSelector(FIELD)
      await page.evaluate(() => window.canvasPageHarness.settled())
      const boxes = await page.$$eval(FIELD, (all) => all.length)
      expect(boxes, what).toBe(what === 'nothing' || what === 'another frame' ? 1 : 0)
      if (boxes) await page.keyboard.press('Escape')
    }
  })
})
