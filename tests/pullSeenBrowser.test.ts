import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { Frame as DocumentFrame, Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot.ts'
import { readSliders } from '../shared/sliders.ts'
import type { Frame } from '../shared/types.ts'
import { EditorRig, type EditorPerson } from './editorRig.ts'

/**
 * Somebody pulls a slider, and the others see it while they pull: Maya and Rui
 * edit, Noé can only look, and each has a browser. They pull with a real pointer,
 * on the row of the right column.
 */

const SOON = { timeout: 15_000 }
const DESK = { width: 1400, height: 900 }
const PHONE = { width: 390, height: 844, isMobile: true, hasTouch: true }

const LONG_NAME = 'Wilhelmina Featherstonehaugh of the northern region'
const PINK = 'rgb(243, 196, 212)'
const YELLOW = 'rgb(255, 255, 45)'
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
    lake = (await (
      await maya.client.post(`/api/canvases/${canvasId}/frames`, { name: 'Lake', width: 800, height: 600, html: HTML })
    ).json()) as Frame
    await maya.client.post(`/api/canvases/${canvasId}/members`, { email: 'rui-pull@test.dev' })
    await link('view')
  })
  afterEach(() => {
    down.clear()
    return rig?.closePages()
  })
  afterAll(() => rig?.stop())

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
    return page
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
  const frameNow = async () => (await (await maya.client.get(`/api/frames/${lake.id}`)).json()) as Frame
  const saved = async () => {
    const { text, setBy } = readSliders((await frameNow()).html).sliders[0]!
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
    await expect.poll(saved, SOON).toEqual({ text: '20', setBy: ids.maya })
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
    await expect.poll(saved, SOON).toEqual({ text: at[first].text, setBy: ids[first] })
    /* the other hand has not let go: it still shows, also where the first one was */
    await expect.poll(hours, SOON).toEqual(Array(3).fill(Number(at[last].text)))
    await letGo(at[last].page)
    await expect.poll(saved, SOON).toEqual({ text: at[last].text, setBy: ids[last] })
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
})
