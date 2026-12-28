import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot.ts'
import { readSliders } from '../shared/sliders.ts'
import type { Frame } from '../shared/types.ts'
import { nextFrames } from './browser.ts'
import { openSettings } from './doors.ts'
import { clickTitle, EditorRig, showTitle, type EditorPerson } from './editorRig.ts'
import { fourThings, HEIGHT, PickedFrame, PLACE, WIDTH, type Point, type Thing } from './gripRig.ts'
import { RunBoard } from './runRig.ts'

/* The square on the thing that a slider moves, pulled with a real pointer in the real editor. The sums
   of the path are in gripPath.test.ts. */

const SOON = { timeout: 15_000 }
const LABEL = '[data-grip-label]'
const LINE = '[data-tune-says]'
const RANGE = { '--time': 16, '--water': 100, '--corner': 120, '--space': 60 }
const STEP = { '--time': 0.25, '--water': 1, '--corner': 1, '--space': 1 }

describe.skipIf(!findBrowserPath())('the things that sliders move', { timeout: 60_000 }, () => {
  let rig: EditorRig
  let maya: EditorPerson
  let rui: EditorPerson
  let agentKey: string
  let board: RunBoard
  let frame: Frame
  let things: PickedFrame

  beforeAll(async () => {
    rig = await EditorRig.start()
    maya = await rig.signUp('maya-grip@test.dev', 'Maya Olsen')
    rui = await rig.signUp('rui-grip@test.dev', 'Rui Costa')
    const key = await maya.client.post('/api/agent-keys', { name: 'drawer' })
    agentKey = ((await key.json()) as { secret: string }).secret
  }, 120_000)
  beforeEach(async () => {
    board = await RunBoard.open(maya.client, 'Grips')
    frame = await add('Things', fourThings())
  })
  afterEach(() => rig?.closePages())
  afterAll(() => rig?.stop())

  /* ---- the page ---- */

  async function add(name: string, html: string): Promise<Frame> {
    const body = { name, width: WIDTH, height: HEIGHT, html }
    return (await (await maya.client.post(`/api/canvases/${board.canvasId}/frames`, body)).json()) as Frame
  }
  const patch = async (more: Record<string, unknown>) => {
    expect((await maya.client.patch(`/api/frames/${frame.id}`, more)).ok).toBe(true)
  }
  async function open({
    person = maya,
    kept = { 'doop:slider-pulled': '1' } as Record<string, string>,
    width = 1440,
    grips = true,
    /* who can only look has no settings */
    canEdit = true,
  } = {}) {
    const page = await person.visit(`/c/${board.canvasId}?frame=${frame.id}`, { width, height: 900 }, 'en', {
      'doop:right-column': 'open',
      ...kept,
    })
    page.setDefaultTimeout(15_000)
    await page.waitForSelector('iframe[title="Things"]')
    if (canEdit && width > 900) await openSettings(page)
    if (grips) await page.waitForSelector('[data-grip="--time"]')
    things = new PickedFrame(page, frame)
    return page
  }
  /** In a browser where nobody has changed a slider yet. */
  async function openFresh(how: { width?: number; grips?: boolean } = {}) {
    const page = await open({ kept: {}, ...how })
    await page.evaluate(() => localStorage.removeItem('doop:slider-pulled'))
    await page.reload()
    if ((how.width ?? 1440) > 900) await openSettings(page)
    await page.waitForSelector(how.grips === false ? '[data-frame-selection]' : '[data-grip="--time"]')
    return page
  }
  const squares = (page: Page) =>
    page.$$eval('[data-grip]', (all) => all.map((el) => (el as HTMLElement).dataset.grip!).sort())
  const box = (page: Page, selector: string) =>
    page.$eval(selector, (el) => el.getBoundingClientRect().toJSON() as DOMRect)
  const words = (page: Page, selector: string) =>
    page.$eval(selector, (el) => [...el.children].map((one) => one.textContent)).catch(() => null)
  const savedHtml = async () => ((await (await maya.client.get(`/api/frames/${frame.id}`)).json()) as Frame).html
  const saved = async (variable: Thing) =>
    readSliders(await savedHtml()).sliders.find((slider) => slider.variable === variable)!.text
  function savesOf(page: Page) {
    const saves: string[] = []
    page.on('request', (request) => {
      if (request.method() === 'PATCH') saves.push(request.postData() ?? '')
    })
    return saves
  }
  async function chord(page: Page, key: 'z') {
    const mod = await page.evaluate(() => (/mac/i.test(navigator.platform) ? 'Meta' : 'Control'))
    await page.keyboard.down(mod)
    await page.keyboard.press(key)
    await page.keyboard.up(mod)
  }
  async function agent(name: string, args: Record<string, unknown>) {
    const res = await maya.client.req('/mcp', {
      method: 'POST',
      headers: { Accept: 'application/json, text/event-stream', Authorization: `Bearer ${agentKey}` },
      body: JSON.stringify({
        ...{ jsonrpc: '2.0', id: 1, method: 'tools/call' },
        params: { name, arguments: { agent_name: 'Claude Code', frame_id: frame.id, ...args } },
      }),
    })
    const { result } = (await res.json()) as { result: { isError?: boolean } }
    expect(result.isError ?? false).toBe(false)
  }

  /** Press on a thing, `off` its middle, and go to this place of the frame. The hand is still down. */
  async function pullTo(page: Page, thing: Thing, to: Point, off = { x: 4, y: -3 }) {
    const from = (await things.middle(thing))!
    const end = await things.onScreen(to)
    await page.mouse.move(from.x + off.x, from.y + off.y)
    await page.mouse.down()
    await page.mouse.move(end.x + off.x, end.y + off.y, { steps: 6 })
    await nextFrames(page)
    return { from, end: { x: end.x + off.x, y: end.y + off.y } }
  }
  /** Pull it sideways on the screen, as one does what hardly moves. */
  async function pullBy(page: Page, thing: Thing, by: Point) {
    const from = (await things.middle(thing))!
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(from.x + by.x, from.y + by.y, { steps: 6 })
    await nextFrames(page)
  }

  /* ---- pulling ---- */

  const TO: [Thing, number][] = [
    ['--time', 17.5],
    ['--water', 72],
    ['--corner', 88],
  ]
  /** Each thing pulled to a place, and the value read at once: the sun is still on its way. */
  async function pullAll(page: Page, zoom: number) {
    for (const [thing, target] of TO) {
      const now = Number(await things.value(thing))
      /* back and forth, so that each zoom has a way to go */
      const wanted = Math.abs(now - target) < 1 ? target - RANGE[thing] / 4 : target
      await things.look(zoom, PLACE[thing]((now + wanted) / 2))
      const [low, high] = [PLACE[thing](now), PLACE[thing](wanted)]
      const reach = Math.hypot(high.x - low.x, high.y - low.y)
      const onePixel = Math.abs(wanted - now) / (reach * zoom)
      const hardlyMoves = thing === '--corner' && zoom < 0.5
      if (hardlyMoves) await pullBy(page, thing, { x: ((wanted - now) / RANGE[thing]) * 240, y: 0 })
      else await pullTo(page, thing, high)
      await expect.poll(() => things.value(thing), SOON).not.toBe(String(now))
      const value = Number(await things.value(thing))
      const label = `${thing} at ${zoom}: ${value}, not ${wanted}`
      expect(Math.abs(value - wanted), label).toBeLessThanOrEqual(Math.max(STEP[thing], onePixel) + 0.001)
      expect(!!(await page.$('[data-grip-path]')), label).toBe(!hardlyMoves)
      await page.mouse.up()
      await expect.poll(() => saved(thing), SOON).toBe(String(value))
      expect(Number(await things.value(thing))).toBe(value)
    }
    /* the space between two boxes: up and right for more */
    await things.look(zoom, PLACE['--space']())
    const now = Number(await things.value('--space'))
    const by = now > 30 ? -1 : 1
    await pullBy(page, '--space', { x: by * 40, y: by * -40 })
    await expect.poll(() => things.value('--space'), SOON).toBe(String(now + by * 20))
    expect(await page.$('[data-grip-path]')).toBeNull()
    await page.mouse.up()
    await expect.poll(() => saved('--space'), SOON).toBe(String(now + by * 20))
  }

  it('follow the hand at 25, 100 and 200%', async () => {
    const page = await open()
    for (const zoom of [1, 0.25, 2]) {
      await things.look(zoom)
      for (const name of ['--time', '--space']) {
        const { width, height } = await box(page, things.grip(name))
        expect([width, height].map((size) => Math.round(size * 10) / 10)).toEqual([11, 11])
      }
      await pullAll(page, zoom)
    }
  })

  it('follow the hand on a frame turned by 30 degrees', async () => {
    await patch({ rotation: 30 })
    frame = { ...frame, rotation: 30 }
    const page = await open()
    await pullAll(page, 1)
    /* the squares stand on their things there too */
    for (const [thing] of TO) {
      const place = await things.onScreen(PLACE[thing](Number(await things.value(thing))))
      await expect
        .poll(async () => {
          const at = (await things.middle(thing))!
          return Math.hypot(at.x - place.x, at.y - place.y)
        }, SOON)
        .toBeLessThan(1)
    }
  })

  it('show their name and value, where they can go and where the agent had left them', async () => {
    const page = await open()
    await things.look(1)
    expect(await page.$(LABEL)).toBeNull()
    const sun = (await things.middle('--time'))!
    /* caught from 12px on each side, and not from further */
    await page.mouse.move(sun.x + 15, sun.y)
    expect(await page.$(LABEL)).toBeNull()
    await page.mouse.move(sun.x + 11, sun.y + 11)
    await page.waitForSelector(LABEL)
    expect(await words(page, LABEL)).toEqual(['Time', '13:00'])
    expect(await page.$('[data-hover-outline]')).toBeNull()

    await pullTo(page, '--time', PLACE['--time'](17))
    expect(await words(page, LABEL)).toEqual(['Time', '17:00'])
    /* its row goes with it */
    expect(await page.$eval('[data-tune-row="--time"] [role="slider"]', (el) => el.getAttribute('aria-valuenow'))).toBe(
      '17',
    )
    const outline = await box(page, '[data-grip-outline]')
    const left = await things.onScreen(PLACE['--time'](13))
    expect(outline.width).toBeCloseTo(60, 0)
    expect([outline.x + outline.width / 2, outline.y + outline.height / 2].map(Math.round)).toEqual(
      [left.x, left.y].map(Math.round),
    )
    const path = await box(page, '[data-grip-path]')
    expect(path.width).toBeCloseTo(600, -1)
    /* over the square, and whole beside a column */
    await expect
      .poll(async () => (await box(page, LABEL)).bottom - (await things.middle('--time'))!.y, SOON)
      .toBeCloseTo(-14, -0.5)
    await page.mouse.up()
    await page.mouse.move(sun.x, 890)
    expect(await page.$(LABEL)).toBeNull()
    const html = await savedHtml()
    expect(html).not.toMatch(/data-grip|doop-still/)

    await things.look(1, { x: WIDTH - 40, y: 300 })
    const { right } = await box(page, '[data-layers-panel]')
    const near = await things.middle('--water')
    expect(near).not.toBeNull()
    await page.evaluate(
      (by) =>
        document
          .querySelector('.stage')!
          .dispatchEvent(new WheelEvent('wheel', { deltaX: by, bubbles: true, cancelable: true })),
      near!.x - right - 20,
    )
    await nextFrames(page)
    const water = (await things.middle('--water'))!
    await page.mouse.move(water.x + 5, water.y)
    await page.waitForSelector(LABEL)
    expect((await box(page, LABEL)).left).toBeGreaterThanOrEqual(right + 4)
  })

  it('have the keys of the row, one save and one step of ⌘Z', async () => {
    const page = await open()
    await things.look(1)
    const saves = savesOf(page)
    await page.keyboard.down('Shift')
    await pullTo(page, '--water', PLACE['--water'](66))
    await page.keyboard.up('Shift')
    await expect.poll(() => things.value('--water'), SOON).toBe('70')
    await page.keyboard.press('Escape')
    await expect.poll(() => things.value('--water'), SOON).toBe('40')
    await page.mouse.up()
    /* its square is back too */
    const place = await things.onScreen(PLACE['--water'](40))
    await expect.poll(async () => Math.abs((await things.middle('--water'))!.y - place.y) < 1, SOON).toBe(true)

    await page.keyboard.down('Alt')
    await pullTo(page, '--water', PLACE['--water'](90))
    await expect.poll(() => things.value('--water'), SOON).toBe('45')
    await page.keyboard.up('Alt')
    /* ⌫ is not for the frame while one pulls */
    await page.keyboard.press('Backspace')
    expect(saves).toEqual([])
    await page.mouse.up()
    await expect.poll(() => saved('--water'), SOON).toBe('45')
    await expect.poll(() => saves.length, SOON).toBe(1)
    expect(await page.$eval('[data-grip="--water"]', (el) => (el as HTMLElement).dataset.gripWho)).toBe('you')
    await chord(page, 'z')
    await expect.poll(() => saved('--water'), SOON).toBe('40')
    /* the one of the pull, and the one of ⌘Z */
    await expect.poll(() => saves.length, SOON).toBe(2)
    expect(await page.$eval('[data-grip="--water"]', (el) => (el as HTMLElement).dataset.gripWho)).toBe('left')
  })

  it('are left alone by a press that goes nowhere, a right click and a double click', async () => {
    const page = await open()
    await things.look(1)
    const saves = savesOf(page)
    const picked = () => page.$('[data-element-selection], [data-element-toolbar]')
    const sun = (await things.middle('--time'))!
    await page.mouse.click(sun.x, sun.y)
    await new Promise((done) => setTimeout(done, 400))
    expect([await squares(page), await picked(), saves.length, await things.value('--time')]).toEqual([
      ['--corner', '--space', '--time', '--water'],
      null,
      0,
      '13',
    ])
    await page.mouse.click(sun.x, sun.y, { button: 'right' })
    await page.waitForSelector('[role="menu"]')
    await page.keyboard.press('Escape')
    await page.waitForSelector('[role="menu"]', { hidden: true })
    /* the element under it is picked, so the squares go */
    await page.mouse.click(sun.x, sun.y, { count: 2 })
    await page.waitForSelector('[data-grip]', { hidden: true })
    expect(saves).toEqual([])
  })

  it('keep the value when the hand is taken off them, and leave no square behind', async () => {
    const page = await open()
    await things.look(1)
    await pullTo(page, '--water', PLACE['--water'](60))
    /* a menu does not open under a hand that pulls */
    await page.evaluate(() => {
      const open = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
      document.querySelector('[data-frame-surface]')!.dispatchEvent(open)
    })
    expect(await page.$('[role="menu"]')).toBeNull()
    await page.evaluate(() => window.dispatchEvent(new Event('blur')))
    await expect.poll(() => saved('--water'), SOON).toBe('60')
    expect(await page.$('[data-grip-path]')).toBeNull()
    await page.mouse.up()

    /* locked by somebody else */
    await pullTo(page, '--water', PLACE['--water'](30))
    await patch({ locked: true })
    await page.waitForSelector('[data-grip]', { hidden: true })
    expect(await page.$(LABEL)).toBeNull()
    await page.mouse.up()
    await expect
      .poll(async () => (await saved('--water')) === '30' || !!(await page.$('[data-slot="toast"]')), SOON)
      .toBe(true)
    await patch({ locked: false })
    await page.waitForSelector('[data-grip]')

    /* deleted */
    await pullTo(page, '--water', PLACE['--water'](80))
    await maya.client.req(`/api/frames/${frame.id}`, { method: 'DELETE' })
    await page.waitForSelector('[data-grip]', { hidden: true })
    expect(await page.$(LABEL)).toBeNull()
    await page.waitForSelector('[data-slot="toast"]')
    await page.mouse.up()
  })

  /* ---- when they are there ---- */

  it('show on what one sees, once for each slider of the frame', async () => {
    await patch({
      html: fourThings(`<div class="sun" data-doop-grip="--time" style="left:100px"></div>
        <p data-doop-grip="--nothing">No slider of that name</p>
        <style>.on-none .water{display:none}.on-hidden .two{visibility:hidden}.on-clear .card{opacity:0}
        .on-cut .lake{overflow:hidden}.on-cut .water i{top:-300px}.on-out .sun{left:-90px}</style>`),
    })
    const page = await open()
    await things.look(1)
    const all = ['--corner', '--space', '--time', '--water']
    expect(await squares(page)).toEqual(all)
    const inside = (await (await page.$('iframe[title="Things"]'))!.contentFrame())!
    for (const [name, gone] of [
      ['on-none', '--water'],
      ['on-hidden', '--space'],
      ['on-clear', '--corner'],
      ['on-cut', '--water'],
      ['on-out', '--time'],
    ] as const) {
      await inside.evaluate((name) => (document.body.className = name), name)
      await expect.poll(() => squares(page), { ...SOON, message: name }).toEqual(all.filter((one) => one !== gone))
      await inside.evaluate(() => (document.body.className = ''))
      await expect.poll(() => squares(page), SOON).toEqual(all)
    }
    /* for the pointer alone */
    expect(
      await page.$$eval(
        ':is([data-frame-grips], [data-grip-squares]) :is(button, a, [tabindex], [role])',
        (found) => found.length,
      ),
    ).toBe(0)
    expect(await page.$eval('[data-frame-grips]', (el) => el.getAttribute('aria-hidden'))).toBe('true')
  })

  it('show with Select, on one frame that one may edit', async () => {
    await add('Other', '<p>Nothing to pull</p>')
    const page = await open()
    const none = () => page.waitForSelector('[data-grip]', { hidden: true })
    const some = () => page.waitForSelector('[data-grip="--time"]')
    for (const key of ['h', 'c', 't'] as const) {
      await page.keyboard.press(key)
      await none()
      await page.keyboard.press('v')
      await some()
    }
    const second = await showTitle(page, 1)
    await page.keyboard.down('Shift')
    await page.mouse.click(second.x, second.y)
    await page.keyboard.up('Shift')
    await none()
    await page.keyboard.press('Escape')
    await page.waitForSelector('[data-frame-selection]', { hidden: true })
    await clickTitle(page, 0)
    await some()
    /* an agent draws it */
    /* long enough to come in pieces, and one element: a row of Layers for each line would hold the page up */
    const drawn = 'The new page, drawn by an agent. '.repeat(1_500)
    await agent('set_frame_html', { html: fourThings(`<p>${drawn}</p>`) })
    await none()
    await some()
    /* it plays */
    await page.click('[data-head-play]')
    await none()
    await page.keyboard.press('Escape')
    await some()
    /* a film plays, over the same page */
    const film = '[data-slot="motion-timeline"]'
    /* the main menu, then View: the bar of a computer has no "…" */
    await page.locator('[data-canvas-title] [aria-haspopup="menu"]').click()
    for (const name of ['View', 'Motion'])
      await page.locator(`::-p-xpath(//*[starts-with(@role,"menuitem")][starts-with(.,"${name}")])`).click()
    await page.locator(`${film} ::-p-text(Start a film)`).click()
    await page.waitForSelector(`${film} [aria-label="Play"]:enabled`)
    await some()
    await page.click(`${film} [aria-label="Play"]`)
    await none()
    await page.click(`${film} [aria-label="Pause"]`)
    await some()

    /* somebody with a link: the role is the link's */
    for (const [link, sees] of [
      ['view', []],
      ['comment', []],
      ['edit', ['--corner', '--space', '--time', '--water']],
    ] as const) {
      expect((await maya.client.patch(`/api/canvases/${board.canvasId}`, { linkAccess: link })).ok).toBe(true)
      const theirs = await open({ person: rui, kept: {}, grips: false, canEdit: link === 'edit' })
      await theirs.waitForSelector('[data-frame-selection]')
      await theirs.waitForFunction(() => document.querySelector('iframe[title="Things"]')!.clientWidth > 0)
      await new Promise((done) => setTimeout(done, 800))
      expect([link, await squares(theirs), !!(await theirs.$(LINE))]).toEqual([link, sees, sees.length > 0])
    }
  })

  it('are not there at 900px and under, nor the line', async () => {
    const page = await openFresh({ width: 900, grips: false })
    await page.waitForSelector('[data-frame-selection]')
    await new Promise((done) => setTimeout(done, 600))
    expect([await squares(page), await page.$(LINE)]).toEqual([[], null])
  })

  it('keep their square while they move by themselves, and say nothing while they are still', async () => {
    const page = await open()
    await things.look(1)
    const count = () =>
      page.evaluate(() => {
        const heard = window as unknown as { heard?: number }
        if (heard.heard === undefined) {
          heard.heard = 0
          addEventListener('message', (e: MessageEvent<{ type?: string }>) => {
            if (e.data?.type === 'doop:grips-moved') heard.heard! += 1
          })
        }
        return heard.heard
      })
    await count()
    await new Promise((done) => setTimeout(done, 500))
    expect(await count()).toBe(0)
    const inside = (await (await page.$('iframe[title="Things"]'))!.contentFrame())!
    await inside.evaluate(() => {
      const sun = document.querySelector<HTMLElement>('.sun')!
      const rise = [{ transform: 'none' }, { transform: 'translateY(60px)' }]
      sun.animate(rise, { duration: 400, fill: 'forwards' })
    })
    const wanted = await things.onScreen({ x: PLACE['--time'](13).x, y: PLACE['--time'](13).y + 60 })
    await expect.poll(async () => Math.round((await things.middle('--time'))!.y), SOON).toBe(Math.round(wanted.y))
    expect(await count()).toBeGreaterThan(3)
    /* a hand still pulls the slider, from where the thing is now */
    await pullTo(page, '--time', { x: PLACE['--time'](16).x, y: PLACE['--time'](16).y + 60 })
    expect(Math.abs(Number(await things.value('--time')) - 16)).toBeLessThanOrEqual(0.25)
    await page.keyboard.press('Escape')
    await page.mouse.up()
  })

  it('are caught beside a corner of the frame and the pin of a comment, and so are these', async () => {
    await patch({
      html: fourThings(
        '<style>.lake{left:-100px;bottom:0}.water i{top:200px!important;margin-top:calc(var(--water)*-2px + 80px)}</style>',
      ).replace('.water{', '.water{height:200px!important;'),
    })
    const comment = { text: 'More room here', ...PLACE['--space']() }
    expect((await maya.client.post(`/api/frames/${frame.id}/comments`, comment)).ok).toBe(true)
    const page = await open()
    await things.look(1, { x: 500, y: 450 })
    const pin = '[data-comment-pin]'
    await page.waitForSelector(pin)
    const space = (await things.middle('--space'))!
    await page.mouse.move(space.x, space.y)
    await page.waitForSelector(LABEL)
    /* a hand on the pin beside the square opens the comment, which is then over the square */
    await page.mouse.move(space.x + 9, space.y)
    await page.waitForSelector(LABEL, { hidden: true })
    await page.mouse.click(space.x + 9, space.y)
    await page.waitForSelector(`${pin}[aria-expanded="true"]`)
    await page.mouse.move(space.x, space.y)
    await nextFrames(page)
    expect(await page.$(LABEL)).toBeNull()
    await page.mouse.click(space.x + 9, space.y)
    await page.waitForSelector(`${pin}[aria-expanded="false"]`)
    await page.waitForSelector('[data-grip="--space"]')

    await things.look(1, { x: 200, y: 400 })
    const corner = await things.onScreen({ x: 0, y: HEIGHT })
    const square = (await things.middle('--water'))!
    expect(Math.hypot(square.x - corner.x, square.y - corner.y)).toBeLessThan(1)
    /* the square is on top, on its own 11px */
    await page.mouse.move(square.x, square.y)
    await page.waitForSelector(LABEL)
    /* and the corner all round it */
    await page.mouse.move(corner.x + 6.5, corner.y + 6.5)
    expect(await page.$(LABEL)).toBeNull()
    await page.mouse.down()
    await page.mouse.move(corner.x + 6.5, corner.y + 46.5, { steps: 5 })
    await page.mouse.up()
    await expect
      .poll(async () => ((await (await maya.client.get(`/api/frames/${frame.id}`)).json()) as Frame).height, SOON)
      .toBeGreaterThan(HEIGHT + 20)
  })

  /* ---- the line above the bar ---- */

  it('are said by the line above the bar, once in a browser', async () => {
    const page = await openFresh()
    await things.look(1)
    await page.waitForSelector(LINE)
    const said = () => page.$eval('[data-tune-said]', (el) => el.textContent)
    const first = ['4 sliders', 'Pull one, or pull the thing itself on the page.']
    expect(await words(page, LINE)).toEqual(first)
    expect(await said()).toBe(first.join('. '))
    /* a press that goes nowhere is not a pull */
    const sun = (await things.middle('--time'))!
    await page.mouse.click(sun.x, sun.y)
    expect(await words(page, LINE)).toEqual(first)

    await page.evaluate(() => {
      const heard = ((window as unknown as { said: string[] }).said = [] as string[])
      const region = document.querySelector('[data-tune-said]')!
      new MutationObserver(() => heard.push(region.textContent!)).observe(region, {
        ...{ childList: true, characterData: true, subtree: true },
      })
    })
    await pullTo(page, '--time', PLACE['--time'](17))
    const mod = await page.evaluate(() => (/mac/i.test(navigator.platform) ? '⌘' : 'Ctrl+'))
    const pull = ['Time', `Let go, it is kept. ${mod}Z goes back.`]
    expect(await words(page, LINE)).toEqual(pull)
    const bar = await box(page, '[data-editor-bar]')
    expect(bar.top - (await box(page, LINE)).bottom).toBeCloseTo(12, 0)
    await page.mouse.up()
    await page.waitForSelector(LINE, { hidden: true })
    expect(await page.evaluate(() => (window as unknown as { said: string[] }).said)).toEqual([pull.join('. '), ''])

    /* the row says the same */
    const row = await box(page, '[data-tune-row="--water"]')
    await page.mouse.move(row.x + row.width / 2, row.y + 21)
    await page.mouse.down()
    await page.mouse.move(row.x + row.width / 2 + 40, row.y + 21, { steps: 4 })
    await page.waitForSelector(LINE)
    expect((await words(page, LINE))![0]).toBe('Water')
    /* and the square of its thing has the ring */
    expect(await page.$eval('[data-grip="--water"]', (el) => getComputedStyle(el).boxShadow)).not.toBe('none')
    await page.keyboard.press('Escape')
    await page.mouse.up()
    await page.waitForSelector(LINE, { hidden: true })

    /* the next visit, in the same browser */
    await page.goto(page.url())
    await page.waitForSelector('[data-grip="--time"]')
    await nextFrames(page)
    expect(await page.$(LINE)).toBeNull()
  })

  it('are counted by the line, which knows when none has a square', async () => {
    const one = fourThings().replace(/<style data-doop-slider="(?:Water|Corner|Space)".*?<\/style>/g, '')
    await patch({ html: one })
    const page = await openFresh()
    await page.waitForSelector(LINE)
    expect(await words(page, LINE)).toEqual(['1 slider', 'Pull it, or pull the thing itself on the page.'])
    await patch({ html: fourThings().replaceAll('data-doop-grip', 'data-none') })
    await rig.closePages()
    const none = await openFresh({ grips: false })
    await none.waitForSelector(LINE)
    expect(await words(none, LINE)).toEqual(['4 sliders', 'Pull one at the right.'])

    /* it counts every row, and a colour or a word has no square, whatever names it */
    const paint =
      '<style data-doop-slider="Paint" data-kind="colour" data-options="#1f5c43,#c94f3d">:root{--paint:#1f5c43}</style>'
    const sign = '<style data-doop-slider="Sign" data-kind="word">:root{--sign:"Brightside"}</style>'
    const grips = '<p data-doop-grip="--paint">Paint</p><p data-doop-grip="--sign">Sign</p>'
    await patch({ html: `<!doctype html><html><head>${paint}${sign}</head><body>${grips}</body></html>` })
    await rig.closePages()
    const others = await openFresh({ grips: false })
    await others.waitForSelector(LINE)
    expect(await words(others, LINE)).toEqual(['2 sliders', 'Pull one at the right.'])
    expect(await squares(others)).toEqual([])
  })

  it('lose their sentence with the first one that somebody changes, of any kind', async () => {
    const other = (name: string, kind: string, value: string, options = '') =>
      `<style data-doop-slider="${name}" data-kind="${kind}" ${options && `data-options="${options}"`} data-by="Claude Code">:root{--${name.toLowerCase()}:${value}}</style>`
    const others = [
      other('Paint', 'colour', '#1f5c43', '#1F5C43,#C94F3D'),
      other('Light', 'choice', 'day', 'Day,Night'),
      other('Birds', 'switch', 'off'),
      other('Sign', 'word', '"Brightside"'),
    ]
    await patch({ html: fourThings(others.join('')) })
    const page = await openFresh()
    const row = (variable: string) => `[data-tune-row="${variable}"]`
    const option = (variable: string, at: number) => `${row(variable)} [role="radio"][aria-posinset="${at}"]`
    const slider = `${row('--water')} [role="slider"]`
    const pause = () => new Promise((done) => setTimeout(done, 700))
    async function typeIn(selector: string, text: string) {
      await page.click(selector, { count: 3 })
      await page.keyboard.type(text)
      await page.keyboard.press('Enter')
    }
    const number = async (text: string) => {
      await page.click(`${row('--water')} [data-tune-number]`)
      await typeIn(`${row('--water')} input`, text)
    }
    /** What changes nothing, then what does. */
    const DOORS: Record<string, [() => Promise<unknown>, () => Promise<unknown>]> = {
      'a pull': [
        async () => {
          await pullTo(page, '--water', PLACE['--water'](60))
          await page.keyboard.press('Escape')
          await page.mouse.up()
        },
        async () => {
          await pullTo(page, '--water', PLACE['--water'](60))
          await page.mouse.up()
        },
      ],
      'the way back to the agent': [
        () => page.hover(`${row('--water')} [data-tune-tick]`),
        () => page.click(`${row('--water')} [data-tune-tick]`),
      ],
      'a typed number': [() => number('40'), () => number('55')],
      'an arrow': [
        async () => {
          await page.focus(slider)
          await page.keyboard.press('ArrowRight')
          await page.keyboard.press('ArrowLeft')
          await pause()
        },
        () => page.keyboard.press('ArrowRight'),
      ],
      'a colour': [() => page.click(option('--paint', 1)), () => page.click(option('--paint', 2))],
      'an option': [() => page.click(option('--light', 1)), () => page.click(option('--light', 2))],
      'on or off': [() => page.hover(row('--birds')), () => page.click(`${row('--birds')} [role="switch"]`)],
      'a word': [
        () => typeIn(`${row('--sign')} input`, 'Brightside'),
        () => typeIn(`${row('--sign')} input`, 'Lakeside'),
      ],
    }
    const count = async () => (await words(page, LINE))?.[0]
    const again = async () => {
      await page.reload()
      await openSettings(page)
      await page.waitForSelector('[data-grip="--time"]')
      await things.look(1)
    }
    await things.look(1)
    /* what an agent changes is not somebody's */
    const { html } = frame
    expect(html).toContain('--time:13')
    await agent('edit_frame_html', { old_str: '--time:13', new_str: '--time:12' })
    await expect.poll(() => things.value('--time'), SOON).toBe('12')
    for (const [door, [nothing, change]] of Object.entries(DOORS)) {
      await expect.poll(count, { ...SOON, message: door }).toBe('8 sliders')
      const before = await savedHtml()
      await nothing()
      await nextFrames(page)
      expect([door, await count(), (await savedHtml()) === before]).toEqual([door, '8 sliders', true])
      await change()
      await expect.poll(count, { ...SOON, message: door }).toBeUndefined()
      await expect.poll(async () => (await savedHtml()) === before, { ...SOON, message: door }).toBe(false)
      /* not in the next visit either */
      await again()
      await nextFrames(page)
      expect([door, await count()]).toEqual([door, undefined])
      await page.evaluate(() => localStorage.removeItem('doop:slider-pulled'))
      await again()
    }
  })
})
