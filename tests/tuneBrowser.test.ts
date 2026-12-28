import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot.ts'
import { readSliders } from '../shared/sliders.ts'
import type { Frame } from '../shared/types.ts'
import { nextFrames } from './browser.ts'
import { openSettings } from './doors.ts'
import { EditorRig, type EditorPerson } from './editorRig.ts'
import { RunBoard } from './runRig.ts'

/* "Tune", the sliders of a frame at the top of its settings: pulled with a real pointer and real
   keys, on the real server, by two people and an agent. The keys, the typed values and the words
   are in tuneGroup.test.tsx. */

const SOON = { timeout: 15_000 }
const TIME = '--time'
const number = (name: string, value: number, more = 'data-min="0" data-max="100" data-step="1" data-unit="%"') =>
  `<style data-doop-slider="${name}" data-by="Claude Code" ${more}>:root{--${name.toLowerCase()}:${value}}</style>`
const TIME_ENDS = 'data-min="5" data-max="21" data-step="0.25" data-unit="time"'
const lake = (time = 16, mist = 31, more = '') =>
  `<!doctype html><html><head><title>Lake</title>${number('Time', time, TIME_ENDS)}${number('Mist', mist)}<style>
body{margin:0;height:100vh;background:#f3ead8}
.sun{position:absolute;left:0;top:0;width:calc(var(--time)*10px);height:40px;background:#e0a030}
</style></head><body><div class="sun"></div>${more}</body></html>`

describe.skipIf(!findBrowserPath())('the sliders of a frame, in its settings', { timeout: 60_000 }, () => {
  let rig: EditorRig
  let maya: EditorPerson
  let rui: EditorPerson
  let mayaId: string
  let agentKey: string
  let board: RunBoard
  let frame: Frame

  beforeAll(async () => {
    rig = await EditorRig.start()
    maya = await rig.signUp('maya-tune@test.dev', 'Maya Olsen')
    rui = await rig.signUp('rui-tune@test.dev', 'Rui Costa')
    const session = (await (await maya.client.get('/api/auth/get-session')).json()) as { user: { id: string } }
    mayaId = session.user.id
    const key = await rui.client.post('/api/agent-keys', { name: 'drawer' })
    agentKey = ((await key.json()) as { secret: string }).secret
  }, 120_000)

  beforeEach(async () => {
    board = await RunBoard.open(maya.client, 'Tune')
    const add = async (name: string, html: string) =>
      (await (
        await maya.client.post(`/api/canvases/${board.canvasId}/frames`, { name, width: 800, height: 600, html })
      ).json()) as Frame
    frame = await add('Lake', lake())
    await add('Other', '<p>Nothing to pull</p>')
    expect((await maya.client.post(`/api/canvases/${board.canvasId}/members`, { email: 'rui-tune@test.dev' })).ok).toBe(
      true,
    )
  })
  afterEach(() => rig?.closePages())
  afterAll(() => rig?.stop())

  /* ---- the page ---- */

  async function open(person: EditorPerson, picked: string | null = frame.id, width = 1440): Promise<Page> {
    const query = picked ? `?frame=${picked}` : ''
    const page = await person.visit(`/c/${board.canvasId}${query}`, { width, height: 900 }, 'en', {
      /* one of the tests folds it, and a browser remembers */
      'doop:right-column': 'open',
    })
    page.setDefaultTimeout(15_000)
    await page.waitForSelector('iframe[title="Lake"]')
    if (width > 900) await openSettings(page)
    if (picked === frame.id && width > 900) await page.waitForSelector(row())
    return page
  }
  const row = (variable = TIME) => `[data-tune-row="${variable}"]`
  const squareOf = (variable = TIME) => `${row(variable)} [role="slider"]`
  const TICK = `${row()} [data-tune-tick]`
  const boxOf = (page: Page, selector: string) =>
    page.$eval(selector, (el) => {
      const { x, y, width, height } = el.getBoundingClientRect()
      return { x, y, width, height, middle: x + width / 2 }
    })
  const value = (page: Page, variable = TIME) =>
    page.$eval(squareOf(variable), (el) => el.getAttribute('aria-valuenow'))
  const colour = (page: Page, variable = TIME) =>
    page.$eval(squareOf(variable), (el) => (el as HTMLElement).dataset.tuneSquare)
  const said = (page: Page) =>
    page.$$eval('[data-slot="tooltip"]', (all) => all.map((el) => el.firstChild?.textContent ?? ''))
  const sun = async (page: Page) =>
    (await (await page.$('iframe[title="Lake"]'))!.contentFrame()).$eval(
      '.sun',
      (el) => el.getBoundingClientRect().width,
    )
  const hasFocus = (page: Page, selector = squareOf()) =>
    page.evaluate((selector) => document.activeElement === document.querySelector(selector), selector)

  const saved = async (variable = TIME) => {
    const { html } = (await (await maya.client.get(`/api/frames/${frame.id}`)).json()) as Frame
    const { text, left, setBy } = readSliders(html).sliders.find((slider) => slider.variable === variable)!
    return { text, left, setBy }
  }
  /** Every save that the page asks for. The server can have one before the browser tells of it here:
   *  `nextFrames` first, then count. */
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
    const res = await rui.client.req('/mcp', {
      method: 'POST',
      headers: { Accept: 'application/json, text/event-stream', Authorization: `Bearer ${agentKey}` },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name, arguments: { agent_name: 'Claude Code', frame_id: frame.id, ...args } },
      }),
    })
    const { result } = (await res.json()) as { result: { isError?: boolean } }
    expect(result.isError ?? false).toBe(false)
  }

  /** Press at `from` of the row (0 to 1), go `by` pixels sideways. The hand is still down. */
  async function press(page: Page, by: number, from = 0.5, y = 21) {
    const box = await boxOf(page, row())
    const at = { x: box.x + box.width * from, y: box.y + y }
    await page.mouse.move(at.x, at.y)
    await page.mouse.down()
    if (by) await page.mouse.move(at.x + by, at.y, { steps: 4 })
    await nextFrames(page)
    return { ...at, width: box.width, x: at.x + by }
  }

  /* ---- the tests ---- */

  it('follow the hand on the whole row, for everybody once it is let go, and are saved once', async () => {
    const [mine, theirs] = await Promise.all([open(maya), open(rui)])
    const saves = savesOf(mine)
    expect([await colour(mine), await colour(theirs)]).toEqual(['left', 'left'])
    const { width } = await boxOf(mine, row())
    /* the line is the whole range: a quarter of it is four of the sixteen hours */
    await press(mine, -width / 4)
    expect(await value(mine)).toBe('12')
    await expect.poll(() => sun(mine), SOON).toBe(120)
    expect([await sun(theirs), await value(theirs), saves.length]).toEqual([160, '16', 0])
    await mine.mouse.up()
    await expect.poll(() => sun(theirs), SOON).toBe(120)
    expect(await saved()).toEqual({ text: '12', left: '16', setBy: mayaId })
    await expect.poll(() => colour(theirs), SOON).toBe('others')
    expect([await colour(mine), await value(mine), saves.length]).toEqual(['you', '12', 1])
    expect(await hasFocus(mine)).toBe(true)
    expect(await mine.evaluate(() => getSelection()!.toString())).toBe('')
    /* the ring is for the keyboard; a browser gives a width to one that has no style, too */
    const ring = () =>
      mine.$eval(squareOf(), (el) => {
        const { outlineStyle, outlineWidth } = getComputedStyle(el)
        return outlineStyle === 'none' ? '0px' : outlineWidth
      })
    expect(await ring()).toBe('0px')
    await mine.keyboard.press('Shift')
    expect(await ring()).toBe('2px')

    /* under the pointer, whose it is */
    await theirs.bringToFront()
    await theirs.hover(squareOf())
    await expect.poll(() => said(theirs), SOON).toEqual(['Set by Maya Olsen'])

    await mine.bringToFront()
    await chord(mine, 'z')
    await expect.poll(() => sun(theirs), SOON).toBe(160)
    expect(await colour(mine)).toBe('left')
  })

  it('go ten steps at a time with Shift, ten times slower with Alt, and back with Esc', async () => {
    const page = await open(maya)
    const saves = savesOf(page)
    const { width } = await boxOf(page, row())
    await page.keyboard.down('Shift')
    await press(page, -width / 4)
    await page.keyboard.up('Shift')
    expect(await value(page)).toBe('11') // 16 less two times ten steps of a quarter of an hour
    await page.keyboard.press('Escape')
    expect(await value(page)).toBe('16')
    await page.mouse.move(400, 500)
    await page.mouse.up()
    expect(await value(page)).toBe('16')
    expect(await page.$(row())).not.toBeNull()

    await page.keyboard.down('Alt')
    await press(page, -width / 4)
    expect(await value(page)).toBe('15.5')
    await page.keyboard.press('Escape')
    await page.keyboard.up('Alt')
    await page.mouse.up()

    /* a press that goes nowhere takes the focus and nothing else */
    await press(page, 0)
    await page.mouse.up()
    expect([await value(page), await hasFocus(page)]).toEqual(['16', true])
    /* the number: a click types it, a pull that starts there is a pull */
    const at = await press(page, 0, 0.97, 12)
    await page.mouse.up()
    await page.waitForSelector(`${row()} input`)
    await page.keyboard.press('Escape')
    expect(await hasFocus(page)).toBe(true)
    await press(page, -at.width / 4, 0.97, 12)
    expect([await value(page), await page.$(`${row()} input`)]).toEqual(['12', null])
    await page.keyboard.press('Escape')
    await page.mouse.up()
    expect(saves).toEqual([])
  })

  it('keep nothing when Esc gives a press back over the mark or the number', async () => {
    const page = await open(maya)
    const { width } = await boxOf(page, row())
    await press(page, width / 4)
    await page.mouse.up()
    await expect.poll(() => saved(), SOON).toMatchObject({ text: '20', left: '16' })
    const saves = savesOf(page)

    for (const [target, by] of [
      [TICK, 0],
      [TICK, 4],
      [`${row()} [data-tune-number]`, 0],
      [`${row()} [data-tune-number]`, 4],
    ] as const) {
      const box = await boxOf(page, target)
      const y = box.y + box.height / 2
      await page.mouse.move(box.middle, y)
      await page.mouse.down()
      if (by) await page.mouse.move(box.middle - by, y, { steps: 2 })
      await nextFrames(page)
      await page.keyboard.press('Escape')
      await page.mouse.up()
      await nextFrames(page)
      expect([target, by, await value(page), await page.$(`${row()} input`), saves]).toEqual([
        target,
        by,
        '20',
        null,
        [],
      ])
    }

    /* the next click is a click again */
    await page.click(TICK)
    await expect.poll(() => saved(), SOON).toMatchObject({ text: '16' })
  })

  it('are as they are drawn, the square whole at both ends, in both themes', async () => {
    const page = await open(maya)
    for (const variable of [TIME, '--mist']) {
      const [line, square, all] = [`${row(variable)} [data-tune-line]`, squareOf(variable), row(variable)]
      expect(await boxOf(page, all)).toMatchObject({ height: 42 })
      expect(await boxOf(page, line)).toMatchObject({ height: 2 })
      expect(await boxOf(page, square)).toMatchObject({ width: 11, height: 11 })
      await page.focus(square)
      for (const key of ['Home', 'End'] as const) {
        await page.keyboard.press(key)
        await nextFrames(page)
        const [thumb, rail] = [await boxOf(page, square), await boxOf(page, line)]
        const gap = key === 'Home' ? thumb.x - rail.x : rail.x + rail.width - thumb.x - thumb.width
        expect(gap).toBeCloseTo(0, 1)
      }
    }
    /* above its place and its size */
    const settings = '[data-right-column] [role="tabpanel"][id$="-content-settings"]'
    const first = await page.$eval(`${settings} section h3`, (el) => el.textContent)
    expect(first).toBe('Tune')
    const ring = () =>
      page.$eval(squareOf('--mist'), (el) => {
        const { outlineWidth, outlineOffset, backgroundColor, borderTopColor } = getComputedStyle(el)
        return [outlineWidth, outlineOffset, backgroundColor, borderTopColor]
      })
    const wanted = ['2px', '2px', 'rgb(255, 255, 45)', 'rgb(11, 11, 12)']
    expect(await ring()).toEqual(wanted)
    await page.evaluate(() => document.documentElement.classList.add('dark'))
    expect(await ring()).toEqual(wanted)
  })

  it('save a held arrow once, leave the frame where it is, and give it back with ⌘Z', async () => {
    const page = await open(maya)
    const saves = savesOf(page)
    const place = () => boxOf(page, 'iframe[title="Lake"]')
    const before = await place()
    await page.focus(squareOf())
    for (let at = 0; at < 8; at++) await page.keyboard.down('ArrowRight')
    await page.keyboard.up('ArrowRight')
    await expect.poll(() => sun(page), SOON).toBe(180)
    await expect.poll(async () => (await saved()).text, SOON).toBe('18')
    await nextFrames(page)
    expect(saves).toHaveLength(1)
    /* one that is not kept yet is what ⌘Z takes back */
    await page.keyboard.press('ArrowLeft')
    await chord(page, 'z')
    await expect.poll(() => value(page), SOON).not.toBe('17.75')
    expect(await place()).toEqual(before)
  })

  it('go back to where the agent had left them, from the tick', async () => {
    const page = await open(maya)
    const { width } = await boxOf(page, row())
    await press(page, -width / 4)
    await page.mouse.up()
    await page.waitForSelector(TICK)
    const { middle, y, height } = await boxOf(page, `${TICK} span`)
    const line = await boxOf(page, `${row()} [data-tune-line]`)
    /* the tick stands by the measure of the square: 16:00, of 5:00 to 21:00 */
    expect(middle).toBeCloseTo(line.x + 5.5 + (11 / 16) * (line.width - 11), 0)
    await page.mouse.move(middle, y + height / 2)
    await expect.poll(() => said(page), SOON).toEqual(['Back to 16:00, as Claude Code left it'])
    await expect.poll(async () => (await saved()).text, SOON).toBe('12')
    /* 8px away it is the row, 6px away it is the tick */
    await page.mouse.click(middle + 8, y + height / 2)
    expect(await value(page)).toBe('12')
    await page.mouse.click(middle + 6, y + height / 2)
    await expect.poll(() => saved(), SOON).toEqual({ text: '16', left: '16', setBy: null })
    expect([await colour(page), await page.$(TICK), await hasFocus(page)]).toEqual(['left', null, true])

    /* one step away the square lies over the tick: a press on the square is the square's, one beside it goes back */
    await page.keyboard.press('ArrowRight')
    await page.waitForSelector(TICK)
    await page.mouse.click((await boxOf(page, squareOf())).middle, y + height / 2)
    expect(await value(page)).toBe('16.25')
    await page.mouse.click((await boxOf(page, squareOf())).x - 1, y + height / 2)
    await expect.poll(() => value(page), SOON).toBe('16')

    /* the same with the keyboard */
    await page.keyboard.press('Home')
    await page.waitForSelector(TICK)
    await page.keyboard.press('Tab')
    expect(await hasFocus(page, TICK)).toBe(true)
    await page.keyboard.press('Enter')
    await expect.poll(() => value(page), SOON).toBe('16')
    expect(await hasFocus(page)).toBe(true)
    await expect.poll(async () => (await saved()).setBy, SOON).toBeNull()
  })

  it('turn cyan when an agent moves them, and are off while it draws', async () => {
    const page = await open(maya)
    /* long enough to come in pieces, and one element: a row of Layers for each line would hold the page up */
    const words = 'The new lake, drawn by an agent. '.repeat(1_500)
    /* the hand is on the row already, and has just pressed it */
    await press(page, 0)
    await page.mouse.up()
    const saves = savesOf(page)
    await agent('set_frame_html', { html: lake(19, 31, `<p>${words}</p>`) })
    await page.waitForSelector(`${squareOf()}[aria-disabled="true"]`)
    /* the rows stay there all along, and a hand does not stop the agent */
    await page.evaluate((selector) => {
      const gone = ((window as unknown as { gone: number[] }).gone = [] as number[])
      new MutationObserver(() => gone.push(document.querySelectorAll(selector).length)).observe(document.body, {
        childList: true,
        subtree: true,
      })
    }, '[data-tune-row]')
    const box = await boxOf(page, row())
    await page.mouse.move(box.middle + 8, box.y + 21)
    await expect.poll(() => said(page), SOON).toEqual(['Claude Code is drawing this frame'])
    await press(page, -60)
    await page.mouse.up()
    await page.waitForSelector(`${squareOf()}:not([aria-disabled])`)
    expect(new Set(await page.evaluate(() => (window as unknown as { gone: number[] }).gone))).toEqual(new Set([2]))
    expect(saves).toEqual([])
    expect(await saved()).toMatchObject({ text: '19', setBy: null })
    expect([await colour(page), await colour(page, '--mist'), await value(page)]).toEqual(['agent', 'left', '19'])
    await page.hover(squareOf())
    await expect.poll(() => said(page), SOON).toEqual(['Claude Code has just moved it'])
    /* let go, by picking the other frame, then picked again. Esc is the row's while it has the focus */
    const titles = () => page.$$('[data-frame-title]')
    await (await titles())[1]!.click()
    await page.waitForSelector(row(), { hidden: true })
    await (await titles())[0]!.click()
    await page.waitForSelector(row())
    expect(await colour(page)).toBe('left')
  })

  /* a value of a held arrow that waits for its half second, and one leaves */
  const showTab = (page: Page, name: 'Settings' | 'Agent') =>
    page.locator(`[data-right-column] [role="tab"]::-p-text(${name})`).click()
  const EXITS: Record<string, (page: Page) => Promise<unknown>> = {
    'another frame is picked': async (page) => (await page.$$('[data-frame-title]'))[1]!.click(),
    'the column is folded': (page) => page.click('[data-right-toggle]'),
    'Agent opens': (page) => showTab(page, 'Agent'),
    'another page opens': (page) => page.click('[aria-label="Add page"]'),
    'another canvas opens': (page) =>
      page.evaluate(() => (history.pushState(null, '', '/'), dispatchEvent(new PopStateEvent('popstate')))),
    'the tab leaves the app': (page) => page.goto('about:blank'),
    'the tab closes': (page) => page.close({ runBeforeUnload: true }),
  }
  it('are kept once however one leaves', async () => {
    const all: [string, string[]][] = []
    for (const [exit, leave] of Object.entries(EXITS)) {
      const page = await open(maya)
      const saves = savesOf(page)
      const before = Number((await saved()).text)
      await page.focus(squareOf())
      await page.keyboard.press('ArrowRight')
      await leave(page)
      await expect.poll(async () => Number((await saved()).text), SOON).toBe(before + 0.25)
      all.push([exit, saves])
    }
    /* longer than a held arrow waits: nothing is saved a second time */
    await new Promise((resolve) => setTimeout(resolve, 700))
    for (const [exit, saves] of all) expect(saves.length, exit).toBeLessThanOrEqual(1)
  })

  it('let go when Agent opens under the hand, and have the values of now on the way back', async () => {
    const page = await open(maya)
    const saves = savesOf(page)
    const { width } = await boxOf(page, row())
    await press(page, -width / 4)
    const mod = await page.evaluate(() => (/mac/i.test(navigator.platform) ? 'Meta' : 'Control'))
    await page.keyboard.down(mod)
    await page.keyboard.press('/')
    await page.keyboard.up(mod)
    await page.waitForSelector(row(), { hidden: true })
    await expect.poll(async () => (await saved()).text, SOON).toBe('12')
    /* the hand is still down, and pulls nothing any more */
    await page.mouse.move(400, 700, { steps: 4 })
    await page.mouse.up()
    await nextFrames(page)
    expect([(await saved()).text, saves.length]).toEqual(['12', 1])

    await maya.client.patch(`/api/frames/${frame.id}`, { html: lake(9) })
    await expect.poll(() => sun(page), SOON).toBe(90)
    await showTab(page, 'Settings')
    await page.waitForSelector(row(), { visible: true })
    expect(await value(page)).toBe('9')
  })

  it('are not in the sheet of a small window, and a locked frame says why it does not change', async () => {
    const small = await open(maya, frame.id, 900)
    await small.waitForSelector('input[aria-label="X position"]')
    expect(await small.$('[data-tune]')).toBeNull()
    await maya.client.patch(`/api/frames/${frame.id}`, { locked: true })
    const page = await open(maya, frame.id)
    await page.hover(row())
    await expect.poll(() => said(page), SOON).toEqual(['This frame is locked'])
    await press(page, -60)
    await page.mouse.up()
    expect(await value(page)).toBe('16')
  })
})
