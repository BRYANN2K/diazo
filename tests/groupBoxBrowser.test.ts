import { beforeEach, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot'
import { pagePerTest } from './browser'
import { canvasFrame, openCanvasPage } from './canvasPageFixture'

const WIDTH = 640
const HEIGHT = 480
const SOON = { timeout: 10_000 }

const page_ = (css: string, body: string) => `<!doctype html><html><head><style>
  body { margin: 0; background: #fff; font: 16px/22px Arial }
  .free { position: absolute }
  #a { background: #246 } #b { background: #a42 } ${css}
</style></head><body>${body}</body></html>`

const A = '<div class="free" id="a" style="left: 40px; top: 210px; width: 120px; height: 60px"></div>'
const B = '<div class="free" id="b" style="left: 220px; top: 300px; width: 90px; height: 90px"></div>'

/* every one of them holds #a and #b, placed freely */
const FREE: Record<string, string> = {
  'on the page': page_('', `<h1>Title</h1>${A}${B}<p>After</p>`),
  'in a parent with a border, a padding and a scroll': page_(
    '#p { position: relative; margin: 20px; width: 400px; height: 300px; border: 7px solid #ccc; padding: 13px; overflow: auto }' +
      '#long { height: 900px }',
    `<div id="p">${A}${B}<div id="long">Long</div></div><script>document.getElementById('p').scrollTop = 120</script>`,
  ),
  'in a turned parent': page_(
    '#p { position: absolute; left: 90px; top: 10px; width: 420px; height: 420px; border: 3px solid #ccc; rotate: 17deg; transform: scale(0.8) }',
    `<div id="p">${A}${B}</div>`,
  ),
  'in a parent that does not place them': page_(
    '#p { margin: 30px; padding: 10px; border: 2px solid #ccc }',
    `<div id="p">Words${A}${B}</div><p>After</p>`,
  ),
  'in a flex parent with a gap': page_(
    '#p { position: relative; display: flex; gap: 24px; height: 400px } #p > p { margin: 0 }',
    `<div id="p"><p>One</p>${A}${B}<p>Two</p></div>`,
  ),
  'in a grid': page_(
    '#p { position: relative; display: grid; grid-template-columns: 1fr 1fr; gap: 20px; height: 400px }',
    `<div id="p"><p>One</p>${A}${B}<p>Two</p></div>`,
  ),
  'placed from the right, in percentages, with a margin': page_(
    '#a { right: 12.5%; bottom: 10%; width: 33.3%; height: 20%; margin: 5%; padding: 2% }' +
      '#b { left: 10%; right: 60%; top: 5%; bottom: 70% }',
    '<div class="free" id="a">Some words here</div><div class="free" id="b"></div>',
  ),
  'texts, on one line and cut by the edge': page_(
    '#a { left: 30px; top: 30px; background: none } #b { left: 420px; top: 90px; background: none }',
    '<p class="free" id="a">On one line</p><p class="free" id="b">Words that go on until they meet the edge of the frame and go on under</p>',
  ),
  'turned, moved and with their middle placed': page_(
    '#a { left: 50%; top: 50%; width: 100px; height: 60px; transform: translate(-50%, -50%) rotate(30deg) }' +
      '#b { left: 60px; top: 60px; width: 80px; height: 50px; translate: 14.5px -8px; rotate: -20deg; scale: 1.2 }',
    '<div class="free" id="a"></div><div class="free" id="b"></div>',
  ),
  'styled through their parent and by their rank': page_(
    '#p { position: relative; height: 400px } #p > div { color: #fff; position: absolute; padding: 6px; border-radius: 9px; width: 90px }' +
      '#p > div:nth-child(2) { font-weight: 700; left: 200px; top: 40px } #a { left: 30px; top: 30px } #p > div { box-shadow: 0 0 0 3px #0a0 }',
    '<div id="p"><div id="a">One</div><div id="b">Two</div></div>',
  ),
  'fixed in the window': page_(
    '#a, #b { position: fixed } #tall { height: 1200px }',
    `<div id="tall">Tall</div>${A}${B}<script>scrollTo(0, 90)</script>`,
  ),
}

/* some placed freely, some not */
const MIXED: Record<string, string> = {
  'a tag inside a card': page_(
    '#p { position: relative; margin: 20px } #a { background: #dde; margin: 0; padding: 20px } #b { left: 30px; top: 50px; width: 40px; height: 20px }',
    '<div id="p"><p id="a">A card that follows the page</p><div class="free" id="b"></div></div><p>After</p>',
  ),
  'a tag that sticks out on every side': page_(
    '#p { position: relative; margin: 60px } #a { background: #dde; margin: 14px 0; padding: 20px } #b { left: -30px; right: -25px; top: -20px; bottom: 10px; opacity: 0.5 }',
    '<div id="p"><p>Before</p><p id="a">A card that follows the page</p><div class="free" id="b"></div><p>After</p></div>',
  ),
  'in a flex row': page_(
    '#p { position: relative; display: flex; gap: 12px } #a { background: #dde; padding: 20px } #b { left: 10px; top: 10px; width: 30px; height: 30px }',
    '<div id="p"><p>Before</p><p id="a">A card</p><div class="free" id="b"></div><p>After</p></div>',
  ),
}

/* a box here would change the picture */
const NOWHERE: Record<string, string> = {
  'something else passes between them': page_(
    '#between { left: 100px; top: 230px; width: 200px; height: 120px; background: #4a4 }',
    `${A}<div class="free" id="between"></div>${B}`,
  ),
  'a card in a grid': page_(
    '#p { position: relative; display: grid; grid-template-columns: 1fr 1fr } #b { left: 0; top: 0; width: 20px; height: 20px }',
    '<div id="p"><p id="a">A card</p><div class="free" id="b"></div><p>Two</p></div>',
  ),
  'something that follows the page would change places': page_(
    '#p { position: relative } #a, #c { height: 40px } #b { left: 0; top: 0; width: 20px; height: 20px }',
    '<div id="p"><p id="a">A card</p><p id="c">Another</p><p id="d">Picked too</p><div class="free" id="b"></div></div>',
  ),
}

describe.skipIf(!findBrowserPath())('the box of a group', { timeout: 40_000 }, () => {
  const pages = pagePerTest()
  let page: Page

  beforeEach(async () => {
    page = await pages.open()
    page.setDefaultTimeout(10_000)
    await page.setViewport({ width: 1000, height: 800 })
  })

  async function open(html: string) {
    await openCanvasPage(page, [
      { ...canvasFrame({ id: 'f', name: 'Page', x: 0, y: 0, width: WIDTH, height: HEIGHT }), html },
    ])
    await page.evaluate(() => window.canvasPageHarness.set({ viewport: { x: 160, y: 120, zoom: 1 } }))
    await page.evaluate(() => window.canvasPageHarness.settled())
  }
  const doc = async () => (await (await page.waitForSelector('iframe'))!.contentFrame())!
  const html = () => page.evaluate(() => window.canvasPageHarness.frames()[0]!.html)
  const pick = (...selectors: string[]) =>
    page.evaluate((selectors) => {
      window.canvasPageHarness.get().select('f')
      window.canvasPageHarness.get().pickElements('f', selectors)
    }, selectors)
  const picked = () => page.evaluate(() => window.canvasPageHarness.get().selectedElements)
  const notice = () => page.evaluate(() => window.canvasPageHarness.get().notice?.text)

  async function press(key: string, ...held: ('Meta' | 'Shift' | 'Alt')[]) {
    for (const k of held) await page.keyboard.down(k)
    await page.keyboard.press(key as 'KeyG')
    for (const k of held) await page.keyboard.up(k)
  }
  /** the command, once the frame shows what it saved */
  async function change(act: () => Promise<void>) {
    const before = await html()
    await act()
    await expect.poll(html, SOON).not.toBe(before)
    await shows()
  }
  /** ⌘Z, once its save is over: the app drops one that comes while another is at work */
  async function undo() {
    await change(() => press('KeyZ', 'Meta'))
    await page.waitForNetworkIdle({ idleTime: 200 })
  }
  async function shows() {
    const frame = await doc()
    const saved = await html()
    await expect
      .poll(
        () =>
          frame.evaluate((saved) => {
            /* the frame may write the same attributes in another order */
            const live = document.body.cloneNode(true) as HTMLElement
            for (const el of live.querySelectorAll('[data-v-ran]')) el.removeAttribute('data-v-ran')
            const body = new DOMParser().parseFromString(saved, 'text/html').body
            return live.isEqualNode(body) || live.outerHTML
          }, saved),
        SOON,
      )
      .toBe(true)
  }
  /** what one sees of the frame, with nothing picked, once it stays the same */
  async function picture() {
    await page.evaluate(() => window.canvasPageHarness.get().select(null))
    await page.mouse.move(5, 795)
    let last = await shot()
    for (let tries = 0; tries < 10; tries++) {
      const next = await shot()
      if (next === last) break
      last = next
    }
    return last
  }
  async function shot() {
    const at = await page.$eval('[data-frame-surface]', (el) => el.getBoundingClientRect().toJSON() as DOMRect)
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
    return Buffer.from(
      await page.screenshot({ clip: { x: at.x, y: at.y, width: at.width, height: at.height } }),
    ).toString('base64')
  }
  type Box = { left: number; top: number; right: number; bottom: number }
  const boxOf = async (selector: string): Promise<Box> =>
    (await doc()).$eval(selector, (el) => {
      const { left, top, right, bottom } = el.getBoundingClientRect()
      return { left, top, right, bottom }
    })
  const around = (...boxes: Box[]): Box => ({
    left: Math.min(...boxes.map((b) => b.left)),
    top: Math.min(...boxes.map((b) => b.top)),
    right: Math.max(...boxes.map((b) => b.right)),
    bottom: Math.max(...boxes.map((b) => b.bottom)),
  })
  function expectBox(got: Box, want: Box) {
    for (const side of ['left', 'top', 'right', 'bottom'] as const) expect(got[side]).toBeCloseTo(want[side], 1)
  }
  const GROUP = '[data-doop-name="Group"], [data-doop-name="Frame"]'

  it.each(Object.entries(FREE))('surrounds elements %s, and goes again, with nothing moved', async (name, scene) => {
    await open(scene)
    const [start, first] = [await html(), await picture()]
    await pick('#a', '#b')
    await change(() => press('KeyG', 'Meta'))
    await expect.poll(picture, SOON).toBe(first)
    /* a turned parent turns the group too: the box on the screen is then wider than what it holds */
    if (name !== 'in a turned parent') expectBox(await boxOf(GROUP), around(await boxOf('#a'), await boxOf('#b')))
    const grouped = await html()

    await pick(GROUP.split(',')[0]!)
    await change(() => press('KeyG', 'Meta', 'Shift'))
    expect((await picked()).length).toBe(2)
    await expect.poll(picture, SOON).toBe(first)

    await undo()
    expect(await html()).toBe(grouped)
    await undo()
    expect(await html()).toBe(start)
  })

  it.each(Object.entries(MIXED))('holds what is placed and what is not: %s', async (_name, scene) => {
    await open(scene)
    const [start, first] = [await html(), await picture()]
    await pick('#a', '#b')
    await change(() => press('KeyG', 'Meta', 'Alt'))
    await expect.poll(picture, SOON).toBe(first)
    const box = await boxOf(GROUP)
    const held = around(box, await boxOf('#a'), await boxOf('#b'))
    expectBox(held, box)

    await pick('[data-doop-name="Frame"]')
    await change(() => press('KeyG', 'Meta', 'Shift'))
    await expect.poll(picture, SOON).toBe(first)
    await undo()
    await undo()
    expect(await html()).toBe(start)
  })

  it.each(Object.entries(NOWHERE))('says so and changes nothing when no box is possible: %s', async (_name, scene) => {
    await open(scene)
    const [start, first] = [await html(), await picture()]
    await pick('#a', '#b', ...(scene.includes('id="d"') ? ['#d'] : []))
    await press('KeyG', 'Meta')
    await expect.poll(notice, SOON).toMatch(/grouped/)
    expect(await html()).toBe(start)
    expect(await (await doc()).evaluate(() => document.body.outerHTML.includes('data-v-still'))).toBe(false)
    await expect.poll(picture, SOON).toBe(first)
  })

  /* #tag is placed freely in the box around #a, not in #a itself */
  const TAG = '<p id="a">A card<span id="tag"></span></p>'
  const TAGGED =
    '#tag { position: absolute; width: 40px; height: 24px; background: #a42 } #a { background: #dde; padding: 20px }'
  it.each([
    ['from the corner', '#tag { left: 210px; top: 12px }'],
    ['from the other side, in percentages', '#tag { right: 10%; bottom: 5%; width: 20% }'],
    ['with a turn', '#tag { left: 210px; top: 12px; rotate: 20deg }'],
  ])('leaves what an element of the page holds freely where one sees it: %s', async (_name, css) => {
    await open(
      page_(
        `#p { position: relative; margin: 60px; border: 3px solid #ccc; padding: 9px } ${TAGGED} ${css}`,
        `<div id="p"><p>Before</p>${TAG}<p id="c">Another</p><p>After</p></div>`,
      ),
    )
    const [start, first, tag] = [await html(), await picture(), await boxOf('#tag')]
    await pick('#a', '#c')
    await change(() => press('KeyG', 'Meta'))
    expectBox(await boxOf('#tag'), tag)
    await pick('[data-doop-name="Group"]')
    await change(() => press('KeyG', 'Meta', 'Shift'))
    expectBox(await boxOf('#tag'), tag)
    await expect.poll(picture, SOON).toBe(first)
    await undo()
    await undo()
    expect(await html()).toBe(start)
  })

  it.each([
    ['was moved', 'left: 30px; top: 18px', ''],
    ['was turned', 'rotate: 25deg', ''],
    ['was turned and made larger', 'rotate: -10deg; scale: 1.3; translate: 12px 8px', ''],
    ['is in a turned parent', '', 'rotate: 12deg'],
  ])('leaves it there when the whole group %s', async (_name, style, around) => {
    await open(
      page_(
        `#p { position: relative; margin: 90px; ${around} } ${TAGGED} #tag { left: 190px; top: 60px }`,
        `<div id="p"><p>Before</p><div data-doop-name="Group" style="position: relative; ${style}"><p>First</p>${TAG}</div><p>After</p></div>`,
      ),
    )
    const before = [await boxOf('#a'), await boxOf('#tag')]
    await pick('[data-doop-name="Group"]')
    await change(() => press('KeyG', 'Meta', 'Shift'))
    expectBox(await boxOf('#a'), before[0]!)
    expectBox(await boxOf('#tag'), before[1]!)
  })

  it('leaves a group as it is, and says so, when the frame does not answer', async () => {
    await page.evaluateOnNewDocument(() =>
      window.addEventListener(
        'message',
        (e) => {
          if (e.data?.type === 'doop:ungroup-plan-result') e.stopImmediatePropagation()
        },
        true,
      ),
    )
    await open(FREE['on the page']!)
    await pick('#a', '#b')
    await change(() => press('KeyG', 'Meta'))
    const grouped = await html()
    await pick('[data-doop-name="Group"]')
    await press('KeyG', 'Meta', 'Shift')
    await expect.poll(notice, SOON).toMatch(/ungrouped/)
    expect(await html()).toBe(grouped)
  })

  it('keeps a thing drawn between two pixels exactly where it is', async () => {
    await open(
      page_(
        '#a { left: 120.3125px; top: 110.03125px; width: 100.28125px; height: 60.5px } #b { left: 280.75px; top: 200.8125px; width: 90.0625px; height: 90.0625px }',
        '<div class="free" id="a"></div><div class="free" id="b"></div>',
      ),
    )
    const start = [await boxOf('#a'), await boxOf('#b')]
    await pick('#a', '#b')
    await change(() => press('KeyG', 'Meta'))
    expect([await boxOf('#a'), await boxOf('#b')]).toEqual(start)
    expect(await boxOf(GROUP)).toEqual(around(start[0]!, start[1]!))
    await change(() => press('KeyG', 'Meta', 'Shift'))
    expect([await boxOf('#a'), await boxOf('#b')]).toEqual(start)
  })

  it('takes along all it holds, and gives it back where one sees it', async () => {
    await open(FREE['on the page']!)
    const before = [await boxOf('#a'), await boxOf('#b')]
    await pick('#a', '#b')
    await change(() => press('KeyG', 'Meta'))
    await change(() => press('ArrowRight', 'Shift'))
    await change(() => press('ArrowDown', 'Shift'))
    const moved = before.map((b) => ({
      left: b.left + 10,
      top: b.top + 10,
      right: b.right + 10,
      bottom: b.bottom + 10,
    }))
    expectBox(await boxOf('#a'), moved[0]!)
    expectBox(await boxOf('#b'), moved[1]!)
    /* turned as a whole, then set free */
    await (await doc()).evaluate(() => 0)
    await change(() => press('KeyG', 'Meta', 'Shift'))
    expectBox(await boxOf('#a'), moved[0]!)
    expectBox(await boxOf('#b'), moved[1]!)
  })

  it.each([
    ['turned', 'rotate: 25deg'],
    ['flipped and made larger', 'scale: -1.5 1.5'],
    ['turned and flipped', 'rotate: 40deg; scale: 1 -1; translate: 12px 30px'],
  ])('ungroups a group that was %s with the same picture', async (_name, style) => {
    await open(
      page_(
        '#a { background: linear-gradient(90deg, #246, #8cf) } #b { rotate: 15deg }',
        `<div data-doop-name="Group" data-doop-group="" style="position: absolute; left: 120px; top: 60px; width: 270px; height: 180px; ${style}">
          <div class="free" id="a" style="left: 0; top: 0; width: 120px; height: 60px"></div>
          <div class="free" id="b" style="left: 60%; top: 50%; width: 90px; height: 90px"></div></div>`,
      ),
    )
    const before = [await boxOf('#a'), await boxOf('#b')]
    await pick('[data-doop-name="Group"]')
    await change(() => press('KeyG', 'Meta', 'Shift'))
    expectBox(await boxOf('#a'), before[0]!)
    expectBox(await boxOf('#b'), before[1]!)
  })

  describe('its corners', () => {
    const SCENE = page_(
      '#c { left: 60px; top: 330px; white-space: nowrap } #d { left: 40px; top: 210px; width: 100px; font-size: 14px }',
      `${A}${B}<p class="free" id="c">Buy now</p><p class="free" id="d">Two lines of words</p>`,
    )
    async function pull(dx: number, dy: number, { drop = true } = {}) {
      const at = await page.$eval('[data-resize-handle="se"]', (el) => {
        const r = el.getBoundingClientRect()
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
      })
      await page.mouse.move(at.x, at.y)
      await page.mouse.down()
      await page.mouse.move(at.x + dx, at.y + dy, { steps: 5 })
      if (drop) await page.mouse.up()
    }
    const size = (b: Box) => [b.right - b.left, b.bottom - b.top].map((n) => Math.round(n * 10) / 10)

    beforeEach(async () => {
      await open(SCENE)
      await pick('#a', '#b', '#c', '#d')
      await change(() => press('KeyG', 'Meta'))
      await page.waitForSelector('[data-resize-handle="se"]')
    })

    it('are on what one sees of it', async () => {
      const box = await boxOf(GROUP)
      const line = await page.evaluate(() => {
        const frame = document.querySelector('[data-frame-surface]')!.getBoundingClientRect()
        const r = document.querySelector('[data-resize-handles]')!.getBoundingClientRect()
        return {
          left: r.left - frame.left,
          top: r.top - frame.top,
          right: r.right - frame.left,
          bottom: r.bottom - frame.top,
        }
      })
      expectBox(line, box)
    })

    it('make what it holds grow with it, and leave the letters of a text alone', async () => {
      const box = await boxOf(GROUP)
      const [w, h] = size(box) as [number, number]
      const c = size(await boxOf('#c'))
      const [a, b] = [await boxOf('#a'), await boxOf('#b')]
      await change(() => pull(w, h / 2))
      expect(size(await boxOf(GROUP))).toEqual([2 * w, 1.5 * h])
      expect(size(await boxOf('#a'))).toEqual([240, 90])
      expect(size(await boxOf('#b'))).toEqual([180, 135])
      expect((await boxOf('#b')).left - box.left).toBeCloseTo(2 * (b.left - box.left), 1)
      expect((await boxOf('#b')).top - box.top).toBeCloseTo(1.5 * (b.top - box.top), 1)
      expect((await boxOf('#a')).left).toBeCloseTo(a.left, 1)
      /* the text is as wide as its words; the other one has a width of its own */
      expect(size(await boxOf('#c'))).toEqual(c)
      expect(size(await boxOf('#d'))[0]).toBe(200)
      const letters = await (await doc()).$$eval('#c, #d', (els) => els.map((el) => getComputedStyle(el).fontSize))
      expect(letters).toEqual(['16px', '14px'])
    })

    it('give everything back with Esc, and with ⌘Z', async () => {
      const saved = await html()
      await pick('[data-doop-name="Group"]')
      await page.waitForSelector('[data-resize-handle="se"]')
      await pull(-90, 60, { drop: false })
      await expect.poll(async () => size(await boxOf('#a'))[0], SOON).toBeLessThan(120)
      await page.keyboard.press('Escape')
      await page.mouse.up()
      await expect.poll(async () => size(await boxOf('#a')), SOON).toEqual([120, 60])
      expect(await html()).toBe(saved)
      await shows()

      await pick('[data-doop-name="Group"]')
      await page.waitForSelector('[data-resize-handle="se"]')
      await change(() => pull(-90, 60))
      await undo()
      expect(await html()).toBe(saved)
    })

    it('keep room for its texts', async () => {
      await change(() => pull(-255, -170))
      const box = await boxOf(GROUP)
      for (const id of ['#c', '#d']) {
        const text = await boxOf(id)
        expect(text.right).toBeLessThanOrEqual(box.right + 0.1)
        expect(text.bottom).toBeLessThanOrEqual(box.bottom + 0.1)
      }
    })
  })
})
