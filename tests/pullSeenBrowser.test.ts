import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { Frame as DocumentFrame, Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot.ts'
import { readSliders } from '../shared/sliders.ts'
import type { Frame } from '../shared/types.ts'
import { openSettings } from './doors.ts'
import { EditorRig, type EditorPerson } from './editorRig.ts'
import { fourThings, HEIGHT, PickedFrame, PLACE, WIDTH } from './gripRig.ts'

/**
 * Somebody pulls a slider, and the others see it while they pull: Maya and Rui
 * edit, Noé can only look, and each has a browser. They pull with a real pointer,
 * on the row of the right column, on the thing itself, or on the row of a whole page.
 */

const SOON = { timeout: 15_000 }
/* fifty frames are saved four at a time: about 10 s here, and up to 30 s on the machines of CI */
const FIFTY_SAVED = { timeout: 120_000 }
const DESK = { width: 1400, height: 900 }
const PHONE = { width: 390, height: 844, isMobile: true, hasTouch: true }

const LONG_NAME = 'Wilhelmina Featherstonehaugh of the northern region'
const PINK = 'rgb(243, 196, 212)'
const YELLOW = 'rgb(255, 255, 45)'
const WHITE = 'rgb(255, 255, 255)'
const ROW = '[data-tune-row="--time"]'
const SQUARE = `${ROW} [role="slider"]`
const HAND = `${ROW} [data-tune-hand]`

const HTML = `<!doctype html><html><head><title>Lake</title>
<style data-doop-slider="Time" data-min="5" data-max="21" data-step="0.25" data-unit="time">:root{--time:16}</style>
<style data-doop-slider="Water" data-min="0" data-max="100" data-step="1" data-unit="%">:root{--water:40}</style>
<style>body{margin:0;height:100vh}.sun{width:calc(var(--time)*10px);height:40px;background:#e0a030}</style></head>
<body><p>Boats leave at ten.</p><div class="sun"></div><script>
window.heard = []
document.addEventListener('doop:tune', function (event) { window.heard.push(event.detail.value) })
</script></body></html>`

const corners = (value: number) => `<!doctype html><html><head><title>Card</title>
<style data-doop-slider="Corners" data-min="0" data-max="40" data-step="1" data-unit="px">:root{--corners:${value}}</style>
<style>body{margin:0}.card{width:200px;height:120px;background:#1f5c43;border-radius:calc(var(--corners)*1px)}</style>
</head><body><div class="card"></div></body></html>`
const SHARED = '[data-tune="shared"] [data-tune-row="--corners"]'

describe.skipIf(!findBrowserPath())('a slider that somebody else pulls', { timeout: 60_000 }, () => {
  let rig: EditorRig
  let maya: EditorPerson
  let rui: EditorPerson
  let noe: EditorPerson
  let ids: Record<'maya' | 'rui', string>
  let canvasId: string
  let lake: Frame

  beforeAll(async () => {
    rig = await EditorRig.start()
    maya = await rig.signUp('maya-pull@test.dev', LONG_NAME)
    rui = await rig.signUp('rui-pull@test.dev', 'Rui Costa')
    noe = await rig.signUp('noe-pull@test.dev', 'Noé Ferreira')
    const idOf = async ({ client }: EditorPerson) =>
      ((await (await client.get('/api/auth/get-session')).json()) as { user: { id: string } }).user.id
    ids = { maya: await idOf(maya), rui: await idOf(rui) }
  }, 120_000)
  beforeEach(async () => {
    canvasId = ((await (await maya.client.post('/api/canvases', { name: 'Pulls' })).json()) as { id: string }).id
    lake = await draw({ name: 'Lake', width: 800, height: 600, html: HTML })
    await maya.client.post(`/api/canvases/${canvasId}/members`, { email: 'rui-pull@test.dev' })
    await link('view')
  })
  afterEach(() => {
    down.clear()
    return rig?.closePages()
  })
  afterAll(() => rig?.stop())

  const draw = async (frame: Partial<Frame>, canvas = canvasId) =>
    (await (await maya.client.post(`/api/canvases/${canvas}/frames`, frame)).json()) as Frame
  const link = async (linkAccess: string) =>
    expect((await maya.client.patch(`/api/canvases/${canvasId}`, { linkAccess })).ok).toBe(true)

  const inside = async (page: Page): Promise<DocumentFrame> =>
    (await (await page.waitForSelector('iframe[title="Lake"]'))!.contentFrame())!
  async function open(person: EditorPerson, viewport: typeof DESK = DESK): Promise<Page> {
    const page = await person.visit(
      `/tests/fixtures/sliderApp.html?canvas=${canvasId}&frame=${lake.id}`,
      viewport,
      'en',
    )
    await (await inside(page)).waitForSelector('.sun')
    if (viewport === DESK) await toRows(page, person)
    return page
  }
  /** The rows are in the settings, which only those who can edit have. */
  async function toRows(page: Page, person: EditorPerson) {
    if (person === maya || person === rui) await openSettings(page)
  }

  /** The hand of a page: it presses the row once, then goes to an hour. The whole row is the range, and a pull
   *  begins from what the row shows, also when that is somebody else's. */
  const down = new Map<Page, { x: number; y: number; width: number; from: number }>()
  async function pull(page: Page, hour: number) {
    if (!down.has(page)) {
      await page.bringToFront()
      const row = await page.$eval(ROW, (el) => el.getBoundingClientRect().toJSON() as DOMRect)
      const from = Number((await rowOf(page)).hour)
      down.set(page, { x: row.x + row.width / 2, y: row.y + 10, width: row.width, from })
      await page.mouse.move(row.x + row.width / 2, row.y + 10)
      await page.mouse.down()
    }
    const { x, y, width, from } = down.get(page)!
    await page.mouse.move(x + ((hour - from) / 16) * width, y, { steps: 6 })
  }
  async function letGo(page: Page) {
    down.delete(page)
    await page.mouse.up()
  }
  /** The row: its square, the name beside it, and where its own words are. */
  const rowOf = (page: Page) =>
    page.evaluate(
      (row, square, hand) => {
        const box = (selector: string) => document.querySelector(selector)?.getBoundingClientRect().toJSON() as DOMRect
        const tag = document.querySelector(`${hand} [data-slot="tag"]`)
        return {
          hour: document.querySelector(square)!.getAttribute('aria-valuenow'),
          square: getComputedStyle(document.querySelector(square)!).backgroundColor,
          tag: tag && [tag.textContent, getComputedStyle(tag).backgroundColor],
          isCut: !!tag && tag.firstElementChild!.scrollWidth > tag.firstElementChild!.clientWidth,
          tagBox: tag?.getBoundingClientRect().toJSON() as DOMRect | undefined,
          squareBox: box(square),
          rowBox: box(row),
          still: [box(row), box(`${row} [data-tune-number]`).y, box(`${row} [data-tune-line]`)],
        }
      },
      ROW,
      SQUARE,
      HAND,
    )
  /** What one sees in the frame: the hour, read from what the slider draws. */
  const hour = async (page: Page) =>
    (await inside(page)).$eval('.sun', (el) => Number.parseFloat(getComputedStyle(el).width) / 10)
  const heard = async (page: Page) =>
    (await inside(page)).evaluate(() => (window as unknown as { heard: string[] }).heard)
  /** The frame as it is saved, without its checks: the page saves them by itself, when it has the time. */
  const frameNow = async () => {
    const { checks: _checks, ...frame } = (await (await maya.client.get(`/api/frames/${lake.id}`)).json()) as Frame
    return frame
  }
  const saved = async (id = lake.id) => {
    const frame = (await (await maya.client.get(`/api/frames/${id}`)).json()) as Frame
    const { text, setBy } = readSliders(frame.html).sliders[0]!
    return { text, setBy }
  }
  /** ⌘Z, or ⇧⌘Z. */
  async function press(page: Page, isRedo: boolean) {
    await page.bringToFront()
    await page.keyboard.down('Meta')
    if (isRedo) await page.keyboard.down('Shift')
    await page.keyboard.press('KeyZ')
    if (isRedo) await page.keyboard.up('Shift')
    await page.keyboard.up('Meta')
  }

  it('is seen by everybody while it is pulled, and saved once it is let go', async () => {
    const stranger = await rig.guest()
    const [mine, second, theirs, phone, looks, guest] = await Promise.all([
      open(maya),
      open(maya),
      open(rui),
      open(rui, PHONE),
      open(noe),
      open(stranger),
    ])
    const watchers = { second, theirs, phone, looks, guest }
    const everybody = async () =>
      Object.fromEntries(
        await Promise.all(Object.entries(watchers).map(async ([who, page]) => [who, await hour(page)])),
      )
    const all = (value: number) => Object.fromEntries(Object.keys(watchers).map((who) => [who, value]))
    const before = await frameNow()
    const versions = async () => (await maya.client.get(`/api/frames/${lake.id}/versions`)).text()
    const [versionsBefore, activity] = [
      await versions(),
      () => mine.evaluate(() => window.sliderApp.useStore.getState().activity.length),
    ]
    const activityBefore = await activity()

    const rowBefore = await rowOf(theirs)
    await pull(mine, 18.5)
    await expect.poll(everybody, SOON).toEqual(all(18.5))
    /* at that same moment nothing is written anywhere */
    expect(await frameNow()).toEqual(before)
    expect(await versions()).toBe(versionsBefore)
    expect(await activity()).toBe(activityBefore)

    /* the square is pink with the name beside it, and yellow in one's own second tab */
    const row = await rowOf(theirs)
    expect([row.hour, row.square, row.tag]).toEqual(['18.5', PINK, [LONG_NAME, PINK]])
    const again = await rowOf(second)
    expect([again.hour, again.square, again.tag]).toEqual(['18.5', YELLOW, [LONG_NAME, YELLOW]])
    /* a long name ends in "…", inside the row and clear of the square, and nothing has moved */
    expect(row.isCut).toBe(true)
    expect(row.tagBox!.left).toBeGreaterThanOrEqual(row.rowBox.left)
    expect(row.tagBox!.right).toBeLessThan(row.squareBox.left)
    expect(row.tagBox!.bottom).toBeLessThanOrEqual(row.rowBox.bottom)
    expect(row.still).toEqual(rowBefore.still)
    /* those who cannot edit have no column */
    const hasRow = async (page: Page) => (await page.$(ROW)) !== null
    expect({ phone: await hasRow(phone), looks: await hasRow(looks), guest: await hasRow(guest) }).toEqual({
      phone: false,
      looks: false,
      guest: false,
    })

    /* the one who looks may comment, then: it goes on the same */
    await link('comment')
    await pull(mine, 20)
    await expect.poll(everybody, SOON).toEqual(all(20))

    await letGo(mine)
    await expect.poll(() => saved(), SOON).toEqual({ text: '20', setBy: ids.maya })
    await expect.poll(() => theirs.evaluate(() => window.sliderApp.useOtherHands.getState().hands), SOON).toEqual({})
    expect(await everybody()).toEqual(all(20))
    expect(await rowOf(theirs)).toMatchObject({ hour: '20', square: PINK, tag: null })
    /* and the old value never came back on the way */
    for (const page of Object.values(watchers)) expect(await heard(page)).not.toContain('16')
  })

  it('shows what is saved again when the browser closes in the middle, or when the save fails', async () => {
    const [mine, theirs, looks] = await Promise.all([open(maya), open(rui), open(noe)])
    const both = () => Promise.all([hour(theirs), hour(looks)])
    await pull(mine, 18)
    await expect.poll(both, SOON).toEqual([18, 18])
    await mine.setRequestInterception(true)
    mine.on('request', (request) =>
      request.method() === 'PATCH' ? request.respond({ status: 500, body: '{}' }) : request.continue(),
    )
    await letGo(mine)
    await expect.poll(both, SOON).toEqual([16, 16])
    /* the square is back at 16 there too */
    await expect.poll(async () => (await rowOf(mine)).hour, SOON).toBe('16')
    await pull(mine, 20)
    await expect.poll(both, SOON).toEqual([20, 20])
    await mine.close()
    await expect.poll(both, SOON).toEqual([16, 16])
    expect((await frameNow()).html).toBe(HTML)
  })

  it.each(['maya', 'rui'] as const)('has two hands at once, and %s lets go last and wins', async (last) => {
    const [mayas, ruis, looks] = await Promise.all([open(maya), open(rui), open(noe)])
    const at = { maya: { page: mayas, text: '12' }, rui: { page: ruis, text: '20' } }
    const first = last === 'maya' ? 'rui' : 'maya'
    const hours = () => Promise.all([hour(mayas), hour(ruis), hour(looks)])
    await pull(mayas, 12)
    await expect.poll(hours, SOON).toEqual([12, 12, 12])
    await pull(ruis, 20)
    /* each their own, and the one who looks has the last that came */
    await expect.poll(hours, SOON).toEqual([12, 20, 20])
    expect(await rowOf(mayas)).toMatchObject({ hour: '12', square: YELLOW, tag: null })
    expect(await rowOf(ruis)).toMatchObject({ hour: '20', square: YELLOW, tag: null })

    await letGo(at[first].page)
    await expect.poll(() => saved(), SOON).toEqual({ text: at[first].text, setBy: ids[first] })
    /* the other hand has not let go: it still shows, also where the first one was */
    await expect.poll(hours, SOON).toEqual(Array(3).fill(Number(at[last].text)))
    await letGo(at[last].page)
    await expect.poll(() => saved(), SOON).toEqual({ text: at[last].text, setBy: ids[last] })
    const end = Number(at[last].text)
    await expect.poll(hours, SOON).toEqual([end, end, end])

    /* each gets the value from before their own pull: both began at 16 */
    const back = async (page: Page, isRedo = false) => {
      await press(page, isRedo)
      const value = isRedo ? end : 16
      await expect.poll(async () => (await saved()).text, SOON).toBe(String(value))
      await expect.poll(hours, SOON).toEqual([value, value, value])
    }
    await back(at[last].page)
    await back(at[last].page, true)
    await back(at[first].page)
  })

  it('follows the thing itself, whose square goes with it for who has the frame picked, also with a hand on the row', async () => {
    await maya.client.delete(`/api/frames/${lake.id}`)
    const things = await draw({ name: 'Things', x: 0, y: 0, width: WIDTH, height: HEIGHT, html: fourThings() })
    const visit = async (person: EditorPerson) => {
      const page = await person.visit(
        `/tests/fixtures/sliderApp.html?canvas=${canvasId}&frame=${things.id}`,
        { ...DESK, width: 1440 },
        'en',
      )
      await page.waitForSelector('iframe[title="Things"]')
      await toRows(page, person)
      return new PickedFrame(page, things)
    }
    const [mine, theirs, looks] = await Promise.all([visit(maya), visit(rui), visit(noe)])
    const values = () => Promise.all([mine, theirs, looks].map((one) => one.value('--time')))
    const grip = (one: PickedFrame) =>
      one.page.$eval(one.grip('--time'), (el) => {
        const { backgroundColor, boxShadow } = getComputedStyle(el)
        return [backgroundColor, boxShadow === 'none' ? 'at rest' : 'has its ring']
      })
    await expect
      .poll(async () => [await grip(mine), await grip(theirs)], SOON)
      .toEqual(Array(2).fill([WHITE, 'at rest']))
    const take = async (value: number) => {
      await mine.page.bringToFront()
      const from = (await mine.middle('--time'))!
      await mine.page.mouse.move(from.x, from.y)
      await mine.page.mouse.down()
      const to = await mine.onScreen(PLACE['--time'](value))
      await mine.page.mouse.move(to.x, to.y, { steps: 8 })
    }
    /** How far the square of this page is from where the thing is drawn for a value. */
    const isOff = async (one: PickedFrame, value: number) => {
      const [at, wanted] = [(await one.middle('--time'))!, await one.onScreen(PLACE['--time'](value))]
      return Math.hypot(at.x - wanted.x, at.y - wanted.y)
    }

    await take(17)
    await expect.poll(values, SOON).toEqual(['17', '17', '17'])
    expect((await saved(things.id)).text).toBe('13')
    /* the square of the other one is on the sun, and has the colour and the ring of the row */
    await expect.poll(() => isOff(theirs, 17), SOON).toBeLessThan(1.5)
    expect(await grip(theirs)).toEqual([PINK, 'has its ring'])
    expect(await rowOf(theirs.page)).toMatchObject({ hour: '17', square: PINK, tag: [LONG_NAME, PINK] })
    expect(await looks.page.$(looks.grip('--time'))).toBeNull()

    /* a second hand, on the row, begins from there: each has their own, and the one who looks the last */
    await pull(theirs.page, 9)
    await expect.poll(values, SOON).toEqual(['17', '9', '9'])
    expect([await grip(mine), await grip(theirs)]).toEqual(Array(2).fill([YELLOW, 'has its ring']))
    await letGo(theirs.page)
    await expect.poll(() => saved(things.id), SOON).toEqual({ text: '9', setBy: ids.rui })
    await expect.poll(values, SOON).toEqual(['17', '17', '17'])
    await mine.page.bringToFront()
    await mine.page.mouse.up()
    await expect.poll(() => saved(things.id), SOON).toEqual({ text: '17', setBy: ids.maya })
    await expect.poll(() => grip(theirs), SOON).toEqual([PINK, 'at rest'])
    expect(await values()).toEqual(['17', '17', '17'])
  })

  it(
    'follows a whole page of fifty: every frame that is live there, and the row of the page',
    { timeout: 240_000 },
    async () => {
      await maya.client.delete(`/api/frames/${lake.id}`)
      const frames: Frame[] = []
      for (let at = 0; at < 50; at++)
        frames.push(
          await draw({
            ...{ name: `Card ${at}`, x: (at % 10) * 340, y: Math.floor(at / 10) * 300, width: 300, height: 240 },
            html: corners(at ? 12 : 20),
          }),
        )
      const visit = async (person: EditorPerson, more = '') => {
        const page = await person.visit(`/tests/fixtures/sliderApp.html?canvas=${canvasId}${more}`, DESK, 'en')
        await page.waitForSelector('[data-frame-name]')
        await toRows(page, person)
        return page
      }
      /* Rui has nothing picked, and in another tab the first frame: from near, a few are live there */
      const [mine, theirs, near, looks] = await Promise.all([
        visit(maya),
        visit(rui),
        visit(rui, `&frame=${frames[0]!.id}`),
        visit(noe, `&frame=${frames[0]!.id}`),
      ])
      await Promise.all([mine, theirs].map((page) => page.waitForSelector(SHARED)))
      const drawn = async (page: Page) =>
        Promise.all(
          (await page.$$('iframe[data-doop-frame]')).map(async (one) =>
            (await one.contentFrame())!.$eval('.card', (el) => getComputedStyle(el).borderTopLeftRadius),
          ),
        )
      await expect.poll(async () => (await drawn(near)).length, SOON).toBeGreaterThan(1)
      const lives = (await drawn(near)).length
      const heardBy: { at: number; text: string }[] = []
      const cdp = await theirs.createCDPSession()
      await cdp.send('Network.enable')
      cdp.on('Network.webSocketFrameReceived', ({ response }) => {
        if (response.payloadData.includes('"slider:pull"')) heardBy.push({ at: Date.now(), text: response.payloadData })
      })
      const row = (page: Page) =>
        page.$eval(SHARED, (el) => {
          const square = el.querySelector('[role="slider"]')!
          return [
            square.getAttribute('aria-valuetext'),
            getComputedStyle(square).backgroundColor,
            el.querySelector('[data-tune-hand]')?.textContent,
          ]
        })
      expect(await row(theirs)).toEqual(['12 to 20px', WHITE, null])

      await mine.bringToFront()
      const box = await mine.$eval(SHARED, (el) => el.getBoundingClientRect().toJSON() as DOMRect)
      await mine.mouse.move(box.x + 60, box.y + 10)
      await mine.mouse.down()
      for (let step = 1; step <= 40; step++) await mine.mouse.move(box.x + 60 + (step / 80) * box.width, box.y + 10)
      const pulled = (await row(mine))[0]!
      expect(pulled).toMatch(/^\d+px$/)
      expect(pulled).not.toBe('20px')
      for (const page of [near, looks])
        await expect.poll(async () => new Set(await drawn(page)), SOON).toEqual(new Set([pulled]))
      /* a page of fifty opens no document more for it */
      expect((await drawn(near)).length).toBe(lives)
      await expect.poll(() => row(theirs), SOON).toEqual([pulled, PINK, LONG_NAME])
      const values = async () => new Set(await Promise.all(frames.map(async ({ id }) => (await saved(id)).text)))
      expect(await values()).toEqual(new Set(['20', '12']))
      /* one message has the list of its frames, and is short */
      const seconds = (heardBy.at(-1)!.at - heardBy[0]!.at) / 1000
      expect(heardBy.length).toBeLessThanOrEqual(10 * seconds + 3)
      const last = JSON.parse(heardBy.at(-1)!.text) as { pulls: { frameIds: string[] }[] }
      expect(last.pulls.map((one) => one.frameIds.length)).toEqual([50])
      expect(heardBy.at(-1)!.text.length).toBeLessThan(1_500)

      await mine.mouse.up()
      await expect.poll(values, FIFTY_SAVED).toEqual(new Set([pulled.replace('px', '')]))
      await expect.poll(() => row(theirs), SOON).toEqual([pulled, PINK, null])
      await expect.poll(() => theirs.evaluate(() => window.sliderApp.useOtherHands.getState().hands), SOON).toEqual({})
      expect(new Set(await drawn(near))).toEqual(new Set([pulled]))
    },
  )
})
