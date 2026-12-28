import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot.ts'
import { readSliders } from '../shared/sliders.ts'
import type { Frame } from '../shared/types.ts'
import { nextFrames } from './browser.ts'
import { openSettings } from './doors.ts'
import { EditorRig, type EditorPerson } from './editorRig.ts'
import { RunBoard } from './runRig.ts'
import { screenPixels } from './screenPixels.ts'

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

/** The five kinds in one frame, with options that fit beside the name and options that do not. */
const OF_CLAUDE = 'data-by="Claude Code"'
const other = (name: string, kind: string, value: string, options = '') =>
  `<style data-doop-slider="${name}" data-kind="${kind}" ${options && `data-options="${options}"`} ${OF_CLAUDE}>:root{--${name.toLowerCase()}:${value}}</style>`
const COLOURS = '#1F5C43,#ffffff,#000000,#1F5C44,#E8C46A,#8A3324'
const kinds = (birds = 'off', more = '') =>
  `<!doctype html><html><head><title>Lake</title>${[
    other('Paint', 'colour', '#1f5c43', COLOURS),
    number('Water', 40),
    other('Light', 'choice', 'day', 'Day,Night'),
    other('Season', 'choice', 'late-summer', 'Late summer,Winter,Early spring,Dawn'),
    other('Weather', 'choice', 'clear-sky', 'Clear sky,Snow on the mountain top,Fog'),
    other('Birds', 'switch', birds),
    other('Sign', 'word', '"Brightside"'),
  ].join('')}<style>
body{margin:0;height:100vh;background:#f3ead8}.sun{width:40px;height:40px;background:var(--paint)}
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
    if (picked === frame.id && width > 900) await page.waitForSelector('[data-tune-row]')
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

  /** An agent begins to draw, and is not done before one says so: the server plays back a frame that comes whole
   *  in five seconds at most, which a slow machine can miss. The first piece has no slider in it yet. */
  async function beginDrawing(html: string) {
    const at = html.indexOf('<style')
    await agent('append_frame_html', { html_chunk: html.slice(0, at), start: true })
    return () => agent('append_frame_html', { html_chunk: html.slice(at), done: true })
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

  it('follow the hand on the whole row, for everybody, and are saved once when it is let go', async () => {
    const [mine, theirs] = await Promise.all([open(maya), open(rui)])
    const saves = savesOf(mine)
    expect([await colour(mine), await colour(theirs)]).toEqual(['left', 'left'])
    const { width } = await boxOf(mine, row())
    /* the line is the whole range: a quarter of it is four of the sixteen hours */
    await press(mine, -width / 4)
    expect(await value(mine)).toBe('12')
    await expect.poll(() => sun(mine), SOON).toBe(120)
    await expect.poll(async () => [await sun(theirs), await value(theirs)], SOON).toEqual([120, '12'])
    expect([await saved(), saves.length]).toEqual([{ text: '16', left: '16', setBy: null }, 0])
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
    const saves = savesOf(page)
    const { width } = await boxOf(page, row())
    await press(page, width / 4)
    await page.mouse.up()
    /* the server may have the value before the browser has told of the save that brought it */
    await expect.poll(() => saves.length, SOON).toBe(1)
    await expect.poll(() => saved(), SOON).toMatchObject({ text: '20', left: '16' })
    saves.length = 0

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
    /* the hand is on the row already, and has just pressed it */
    await press(page, 0)
    await page.mouse.up()
    const saves = savesOf(page)
    /* the rows stay there all along, and a hand does not stop the agent */
    await page.evaluate((selector) => {
      const gone = ((window as unknown as { gone: number[] }).gone = [] as number[])
      new MutationObserver(() => gone.push(document.querySelectorAll(selector).length)).observe(document.body, {
        childList: true,
        subtree: true,
      })
    }, '[data-tune-row]')
    const finish = await beginDrawing(lake(19, 31, '<p>The new lake, drawn by an agent</p>'))
    await page.waitForSelector(`${squareOf()}[aria-disabled="true"]`)
    const box = await boxOf(page, row())
    await page.mouse.move(box.middle + 8, box.y + 21)
    await expect.poll(() => said(page), SOON).toEqual(['Claude Code is drawing this frame'])
    await press(page, -60)
    await page.mouse.up()
    expect(await value(page)).toBe('16')
    await finish()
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

  /* ---- where the layout breaks ---- */

  const TITLE = '--title'
  const breakOf = (variable: string) => `${row(variable)} [data-tune-break]`
  const sentenceOf = (variable: string) => `${row(variable)} [role="status"]`
  /** A frame whose numbers were tried, put in the place of the lake. */
  async function tried(head: string, body: string) {
    const html = `<!doctype html><html><head>${head}</head><body style="margin:0;font:16px Arial">${body}</body></html>`
    await maya.client.patch(`/api/frames/${frame.id}`, { html })
    await maya.client.post(`/api/frames/${frame.id}/checks`, { sliders: true })
    const limits = async () =>
      ((await (await maya.client.get(`/api/frames/${frame.id}`)).json()) as Frame).checks?.sliders?.limits
    await expect.poll(limits, SOON).toBeTruthy()
    return (await limits())!
  }
  const cutTitle = (value = 48) => [
    `${number('Title', value, 'data-min="24" data-max="96" data-step="1"')}${number('Mist', 31)}
     <style>h1{margin:0;font-size:calc(var(--title)*1px)}</style>`,
    '<div style="overflow:hidden;margin:16px"><h1>Brightside</h1></div>',
  ]
  const inkOf = (page: Page, selector: string, property: 'color' | 'backgroundColor') =>
    page.$eval(selector, (el, property) => getComputedStyle(el)[property], property)

  it('are red past the last value that holds, say why once, and hold nothing back', async () => {
    const limits = await tried(cutTitle()[0]!, cutTitle()[1]!)
    const { holds } = limits[TITLE]!.past!
    const sentence = `Past ${holds}, the title is cut on a phone.`
    const page = await maya.visit(`/c/${board.canvasId}?frame=${frame.id}`, { width: 1440, height: 900 }, 'en', {
      'doop:right-column': 'open',
    })
    page.setDefaultTimeout(15_000)
    await openSettings(page)
    await page.waitForSelector(breakOf(TITLE))
    const number = `${row(TITLE)} [data-tune-number]`
    const danger = await inkOf(page, `${breakOf(TITLE)} span`, 'backgroundColor')
    const isRed = async () => (await inkOf(page, number, 'color')) === danger
    const words = () => page.$eval(sentenceOf(TITLE), (el) => (el as HTMLElement).innerText)

    /* the red goes from the middle of the square at that value to the end of the line */
    const [line, red] = [await boxOf(page, `${row(TITLE)} [data-tune-line]`), await boxOf(page, breakOf(TITLE))]
    expect(red.x + red.width).toBeCloseTo(line.x + line.width, 1)
    expect(red.x).toBeCloseTo(line.x + 5.5 + ((holds - 24) / 72) * (line.width - 11), 1)
    expect(await page.$(breakOf('--mist'))).toBeNull()
    expect([await isRed(), await words()]).toEqual([false, ''])

    /* the words are under the pointer before one goes there */
    await page.mouse.move(red.x + red.width - 20, red.y + 7)
    await expect.poll(() => said(page), SOON).toEqual([sentence])

    await page.evaluate((selector) => {
      const heard = ((window as unknown as { heard: string[] }).heard = [] as string[])
      const status = document.querySelector(selector)!
      new MutationObserver(() => heard.push(status.textContent)).observe(status, {
        childList: true,
        subtree: true,
        characterData: true,
      })
    }, sentenceOf(TITLE))
    await page.focus(squareOf(TITLE))
    for (let at = 48; at < holds; at++) await page.keyboard.press('ArrowRight')
    expect([await value(page, TITLE), await isRed(), await words()]).toEqual([String(holds), false, ''])
    const places = async () =>
      Promise.all(
        [number, squareOf(TITLE), `${row(TITLE)} [data-tune-tick]`].map(async (el) => (await boxOf(page, el)).y),
      )
    const [before, below] = [await places(), (await boxOf(page, row('--mist'))).y]
    await page.keyboard.press('ArrowRight')
    expect([await isRed(), await words()]).toEqual([true, sentence])
    expect(await places()).toEqual(before)
    const room = (await boxOf(page, row('--mist'))).y - below
    expect(room).toBeGreaterThan(16)
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('End')
    expect(await page.evaluate(() => (window as unknown as { heard: string[] }).heard)).toEqual([sentence])
    /* and with the value, for who comes to the row */
    const described = await page.$eval(squareOf(TITLE), (el) =>
      el
        .getAttribute('aria-describedby')!
        .split(' ')
        .map((id) => document.getElementById(id)!.textContent),
    )
    expect(described).toEqual(['Set by you. From 24 to 96', sentence])
    await expect.poll(async () => (await saved(TITLE)).text, SOON).toBe('96')

    /* the square lies over the red, and the red over the line */
    const over = (x: number, y: number) =>
      page.evaluate(
        (x, y) =>
          document.elementFromPoint(x, y)!.closest('[data-tune-square],[data-tune-tick],[data-tune-break]')
            ?.outerHTML ?? '',
        x,
        y,
      )
    const thumb = await boxOf(page, squareOf(TITLE))
    expect(await over(thumb.middle, thumb.y + 5)).toContain('data-tune-square')
    expect(await over(red.x + 10, red.y + 7)).toContain('data-tune-break')

    /* out of the red under the hand, the rows below hold still until it lets go */
    await page.mouse.move(red.x + 10, red.y + 7)
    await page.mouse.down()
    await page.mouse.move(red.x - 110, red.y + 7, { steps: 6 })
    await nextFrames(page)
    expect([await isRed(), await words()]).toEqual([false, ''])
    expect((await boxOf(page, row('--mist'))).y - below).toBeCloseTo(room, 1)
    await page.mouse.up()
    await expect.poll(async () => (await boxOf(page, row('--mist'))).y, SOON).toBeCloseTo(below, 1)
  })

  it('say under their row what a pull on the canvas does, and the rows below move back once it is let go', async () => {
    const [head, body] = cutTitle()
    const grip = '<i data-doop-grip="--title" style="position:absolute;left:calc(var(--title)*2px);top:200px"></i>'
    const { holds } = (await tried(head!, body + grip))[TITLE]!.past!
    const page = await maya.visit(`/c/${board.canvasId}?frame=${frame.id}`, { width: 1440, height: 900 }, 'en', {
      'doop:right-column': 'open',
    })
    page.setDefaultTimeout(15_000)
    await openSettings(page)
    await page.waitForSelector(breakOf(TITLE))
    const onCanvas = `[data-grip="${TITLE}"]`
    await page.waitForSelector(onCanvas)
    const words = () => page.$eval(sentenceOf(TITLE), (el) => (el as HTMLElement).innerText)
    const below = async () => (await boxOf(page, row('--mist'))).y
    const [at, before] = [await boxOf(page, onCanvas), await below()]
    const zoom = await page.$eval('.world', (el) => Number((el as HTMLElement).style.getPropertyValue('--zoom')))
    const goTo = async (wanted: number) => {
      await page.mouse.move(at.middle + (wanted - 48) * 2 * zoom, at.y + 5, { steps: 6 })
      /* to one px of the screen */
      const isThere = async () => Math.abs(Number(await value(page, TITLE)) - wanted) <= 1 + 1 / zoom
      await expect.poll(isThere, SOON).toBe(true)
    }
    await page.mouse.move(at.middle, at.y + 5)
    await page.mouse.down()
    await goTo(holds + 8)
    expect(await words()).toBe(`Past ${holds}, the title is cut on a phone.`)
    const moved = await below()
    expect(moved).toBeGreaterThan(before + 16)
    await goTo(holds - 8)
    expect([await words(), await below()]).toEqual(['', moved])
    await page.mouse.up()
    await expect.poll(below, SOON).toBeCloseTo(before, 1)
    expect(Number((await saved(TITLE)).text)).toBeLessThanOrEqual(holds)
  })

  it('are tried when a frame that was checked before is picked', async () => {
    const [head, body] = cutTitle()
    const html = `<!doctype html><html><head>${head}</head><body style="margin:0">${body}</body></html>`
    await maya.client.patch(`/api/frames/${frame.id}`, { html })
    await maya.client.post(`/api/frames/${frame.id}/checks`, {})
    const page = await maya.visit(`/c/${board.canvasId}`, { width: 1440, height: 900 }, 'en', {
      'doop:right-column': 'open',
    })
    const asked: string[] = []
    page.on('request', (request) => {
      if (request.url().endsWith(`/${frame.id}/checks`)) asked.push(request.postData() ?? '')
    })
    await openSettings(page)
    await page.waitForSelector('[data-frame-title]')
    await (await page.$$('[data-frame-title]'))[0]!.click()
    await page.waitForSelector(breakOf(TITLE), SOON)
    expect(asked.map((body) => JSON.parse(body) as unknown)).toEqual([{ force: false, sliders: true }])
  })

  /* five numbers in the red at once, each by its own rule, in the longest words */
  const LONG = 'Boats leave the old harbour at ten'
  const part = (name: string, left: number, value: number) =>
    number(name, value, `data-min="0" data-max="100" data-step="1" data-left="${left}"`)
  const ALL = [
    `${part('Wide', 0, 90)}${part('Clip', 0, 90)}${part('Phone', 0, 90)}${part('Edge', 0, 90)}${part('Over', 0, 90)}<style>
      .wide{width:calc(300px + var(--wide)*2px)} .box{overflow:hidden;width:760px}
      .clip{white-space:nowrap;width:300px;padding-left:calc(var(--clip)*7px)}
      .phone{overflow:hidden;width:min(700px,100vw);white-space:nowrap} .phone p{padding-left:calc(var(--phone)*3px)}
      .edge,.over,.under{position:absolute;margin:0;white-space:nowrap}
      .edge{top:400px;left:calc(var(--edge)*8px)} .under{top:500px;left:10px} .over{top:calc(400px + var(--over)*1px);left:10px}
      @media (max-width:400px){.edge,.over,.under,.box{display:none}}</style>`,
    `<p class="wide">${LONG} 1</p><div class="box"><p class="clip">${LONG} 2</p></div><div class="phone"><p>${LONG} 3</p></div>
     <p class="edge">${LONG} 4</p><p class="under">${LONG} 5</p><p class="over">${LONG} 6</p>`,
  ]

  it('say each of the five sentences whole, in both widths of the column and in both languages', async () => {
    const limits = await tried(ALL[0]!, ALL[1]!)
    const ends = {
      en: ['wider than a phone.', 'is cut.', 'cut on a phone.', 'the edge of the frame.', 'is partly covered.'],
      'pt-BR': ['que um celular.', 'aparece cortado.', 'cortado no celular.', 'borda do frame.', 'coberto.'],
    }
    expect(Object.keys(limits)).toHaveLength(5)
    for (const [locale, wanted] of Object.entries(ends) as ['en' | 'pt-BR', string[]][])
      for (const [width, column] of [
        [1440, 320],
        [901, 268],
      ] as const) {
        const page = await maya.visit(`/c/${board.canvasId}?frame=${frame.id}`, { width, height: 900 }, locale, {
          'doop:right-column': 'open',
          /* the narrowest column there is */
          ...(column === 268 && { 'doop:panel-layout': 'floating', 'doop:rulers': '1' }),
        })
        await openSettings(page)
        await page.waitForSelector('[data-tune-break]')
        const read = await page.$$eval('[data-tune-row] [role="status"] p', (all) =>
          all.map((el) => {
            const row = el.closest('[data-tune-row]')!.getBoundingClientRect()
            const words = document.createRange()
            words.selectNodeContents(el)
            const box = words.getBoundingClientRect()
            const isWhole = box.right <= row.right + 0.5 && box.bottom <= row.bottom && el.scrollWidth <= el.clientWidth
            return { words: el.textContent, isWhole, below: box.top - row.top }
          }),
        )
        expect((await boxOf(page, '[data-right-column]')).width).toBe(column)
        expect(read).toHaveLength(5)
        read.forEach(({ words, isWhole, below }, at) => {
          expect(words.endsWith(wanted[at]!), words).toBe(true)
          expect(words).toContain('…”')
          expect([isWhole, below >= 41], `${words} at ${column}`).toEqual([true, true])
        })
      }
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

  /* ---- a colour, a choice, a switch and a word ---- */

  const option = (variable: string, at: number) => `${row(variable)} [role="radio"][aria-posinset="${at}"]`
  const SWITCH = `${row('--birds')} [role="switch"]`
  const FIELD = `${row('--sign')} input`
  const setter = (variable: string) => `${row(variable)} [data-tune-setter]`
  const chosen = (page: Page, variable: string) =>
    page.$eval(`${row(variable)} [aria-checked="true"]`, (el) => el.textContent || el.getAttribute('aria-label'))
  const isOn = (page: Page) => page.$eval(SWITCH, (el) => el.getAttribute('aria-checked') === 'true')
  /** The colour one sees in the middle of the square beside a name, or null when there is none. */
  const seen = async (page: Page, variable: string) =>
    (await page.$(setter(variable))) &&
    page.$eval(`${setter(variable)} [data-slot="row-mark"]`, (el) => getComputedStyle(el).backgroundColor)
  const [YOU, OTHERS, AGENT] = ['rgb(255, 255, 45)', 'rgb(243, 196, 212)', 'rgb(16, 203, 255)']
  const putKinds = () => maya.client.patch(`/api/frames/${frame.id}`, { html: kinds() })

  it('of the four other kinds are chosen with the pointer, for everybody, and go back from their square', async () => {
    await putKinds()
    const [page, theirs] = await Promise.all([open(maya), open(rui)])
    const saves = savesOf(page)
    const nameAt = () => boxOf(page, `${row('--birds')} [title="Birds"]`)
    const before = await nameAt()
    const CHOICES: [string, string, string, string][] = [
      ['--paint', option('--paint', 3), '#000000', 'Back to #1F5C43, as Claude Code left it'],
      ['--light', option('--light', 2), 'night', 'Back to Day, as Claude Code left it'],
      ['--season', option('--season', 4), 'dawn', 'Back to Late summer, as Claude Code left it'],
      ['--birds', SWITCH, 'on', 'Back to off, as Claude Code left it'],
    ]
    for (const [at, [variable, selector, text]] of CHOICES.entries()) {
      expect(await seen(page, variable)).toBeNull()
      await page.click(selector)
      await expect.poll(async () => (await saved(variable)).text, SOON).toBe(text)
      await nextFrames(page)
      expect([await saved(variable), saves.length]).toMatchObject([{ setBy: mayaId }, at + 1])
      /* the one of now, once more */
      if (variable !== '--birds') await page.click(selector)
    }
    await page.click(FIELD, { count: 3 })
    await page.keyboard.type('Lakeside')
    await page.click(`${row('--sign')} [title="Sign"]`)
    await expect.poll(async () => (await saved('--sign')).text, SOON).toBe('"Lakeside"')
    await nextFrames(page)
    expect(saves).toHaveLength(5)
    expect(await nameAt()).toEqual(before)

    const all = ['--paint', '--light', '--season', '--birds', '--sign']
    await expect.poll(() => Promise.all(all.map((one) => seen(theirs, one))), SOON).toEqual(all.map(() => OTHERS))
    expect(await Promise.all(all.map((one) => seen(page, one)))).toEqual(all.map(() => YOU))
    expect([await chosen(theirs, '--paint'), await chosen(theirs, '--season'), await isOn(theirs)]).toEqual([
      '#000000',
      'Dawn',
      true,
    ])

    /* the way back, from 3px outside the square, with the words of a tick */
    for (const [variable, , , words] of [
      ...CHOICES,
      ['--sign', FIELD, '', 'Back to Brightside, as Claude Code left it'] as const,
    ]) {
      const { x, y, width } = await boxOf(page, `${setter(variable)} [data-slot="row-mark"]`)
      expect(width).toBe(10)
      const { left } = await saved(variable)
      await page.mouse.move(x - 3, y + 5)
      await expect.poll(() => said(page), SOON).toEqual([words])
      await page.mouse.click(x - 3, y + 5)
      await expect.poll(() => saved(variable), SOON).toEqual({ text: left, left, setBy: null })
      expect(await seen(page, variable)).toBeNull()
    }
    await nextFrames(page)
    expect(saves).toHaveLength(10)
  })

  it('of the four other kinds are chosen with the keyboard, and no key reaches the canvas', async () => {
    await putKinds()
    const page = await open(maya)
    const saves = savesOf(page)
    const place = () => boxOf(page, 'iframe[title="Lake"]')
    const before = await place()
    const focused = () =>
      page.evaluate(() => {
        const el = document.activeElement!
        const row = el.closest<HTMLElement>('[data-tune-row]')
        return `${row?.dataset.tuneRow} ${el.getAttribute('role') ?? el.localName}`
      })

    /* one stop of Tab for each, from the one before */
    await page.focus(option('--paint', 1))
    const stops = [await focused()]
    for (let at = 0; at < 6; at++) {
      await page.keyboard.press('Tab')
      stops.push(await focused())
    }
    expect(stops).toEqual([
      '--paint radio',
      '--water slider',
      '--light radio',
      '--season radio',
      '--weather radio',
      '--birds switch',
      '--sign input',
    ])

    /* six colours with the arrows: the frame shows each one, and the last is saved, once */
    await page.focus(option('--paint', 1))
    for (let at = 0; at < 5; at++) await page.keyboard.press('ArrowRight')
    expect(await chosen(page, '--paint')).toBe('#8A3324')
    expect(await hasFocus(page, option('--paint', 6))).toBe(true)
    await expect.poll(async () => (await saved('--paint')).text, SOON).toBe('#8A3324')
    await nextFrames(page)
    expect(saves).toHaveLength(1)
    await chord(page, 'z')
    await expect.poll(() => chosen(page, '--paint'), SOON).toBe('#1F5C43')

    await page.focus(option('--season', 1))
    await page.keyboard.press('End')
    expect(await chosen(page, '--season')).toBe('Dawn')
    await page.keyboard.press('Home')
    await page.keyboard.press('ArrowLeft')
    await page.keyboard.press('ArrowUp')
    await expect.poll(async () => (await saved('--season')).text, SOON).toBe('early-spring')

    /* the space bar turns a switch, also one that was just clicked, and is never the hand */
    const cursor = () => page.evaluate(() => getComputedStyle(document.elementFromPoint(500, 860) as Element).cursor)
    const still = await cursor()
    await page.focus(SWITCH)
    for (const by of ['keyboard', 'pointer'] as const) {
      if (by === 'pointer') await page.click(SWITCH)
      const was = await isOn(page)
      await page.keyboard.down('Space')
      expect(await cursor()).toBe(still)
      await page.keyboard.up('Space')
      expect(await isOn(page)).toBe(!was)
    }
    await expect.poll(async () => (await saved('--birds')).text, SOON).toBe('on')

    /* Tab reaches the square, and Enter goes back */
    await page.keyboard.down('Shift')
    await page.keyboard.press('Tab')
    await page.keyboard.up('Shift')
    expect(await hasFocus(page, setter('--birds'))).toBe(true)
    await page.keyboard.press('Enter')
    await expect.poll(() => saved('--birds'), SOON).toEqual({ text: 'off', left: 'off', setBy: null })
    expect(await hasFocus(page, SWITCH)).toBe(true)

    /* a word: the 81st letter is not there, Esc and Enter */
    await page.focus(FIELD)
    await page.keyboard.type('x'.repeat(85))
    expect(await page.$eval(FIELD, (el) => (el as HTMLInputElement).value.length)).toBe(80)
    await page.keyboard.press('Escape')
    expect(await page.$eval(FIELD, (el) => (el as HTMLInputElement).value)).toBe('Brightside')
    expect(await hasFocus(page, row('--sign'))).toBe(true)
    await page.keyboard.press('Enter')
    await page.keyboard.type('Lake "</style>" 🚤')
    await page.keyboard.press('Enter')
    await expect.poll(async () => (await saved('--sign')).text, SOON).toBe('"Lake \\"<\\/style>\\" 🚤"')
    await page.keyboard.press('Backspace')
    expect(await page.$(row('--sign'))).not.toBeNull()
    /* two lines, copied and pasted for real: a field has one */
    await page.evaluate(() => {
      const lines = document.body.appendChild(document.createElement('textarea'))
      lines.value = 'Lake\nside'
      lines.select()
    })
    await page.keyboard.press('c', { commands: ['Copy'] })
    await page.evaluate(() => document.querySelector('body > textarea')!.remove())
    await page.focus(FIELD)
    await page.keyboard.press('a', { commands: ['SelectAll'] })
    await page.keyboard.press('v', { commands: ['Paste'] })
    await page.keyboard.press('Enter')
    await expect.poll(async () => (await saved('--sign')).text, SOON).toBe('"Lake side"')
    await chord(page, 'z')
    await chord(page, 'z')
    await expect.poll(() => page.$eval(FIELD, (el) => (el as HTMLInputElement).value), SOON).toBe('Brightside')
    expect(await place()).toEqual(before)
  })

  it('put their options where they fit, on the first image as on the last', async () => {
    await putKinds()
    const page = await open(maya)
    /* every height a row had since the page began */
    await page.evaluateOnNewDocument(() => {
      const heights = ((window as unknown as { heights: Record<string, number[]> }).heights = {})
      const look = () => {
        for (const el of document.querySelectorAll<HTMLElement>('[data-tune-row]')) {
          /* behind Agent the row is in the page, and nobody sees it */
          if (!el.offsetHeight) continue
          const seen = ((heights as Record<string, number[]>)[el.dataset.tuneRow!] ??= [])
          if (!seen.includes(el.offsetHeight)) seen.push(el.offsetHeight)
        }
        requestAnimationFrame(look)
      }
      look()
    })
    await page.reload()
    await openSettings(page)
    await page.waitForSelector(row('--sign'))
    await page.evaluate(() => document.fonts.ready.then(() => undefined))
    await nextFrames(page)

    /** Each option's line, and how much of the row the options take. */
    const layout = (variable: string) =>
      page.$eval(row(variable), (el) => {
        const options = [...el.querySelectorAll<HTMLElement>('[role="radio"]')].map((one) =>
          one.getBoundingClientRect(),
        )
        const name = el.firstElementChild!.getBoundingClientRect()
        const lines = [...new Set(options.map((one) => one.top))]
        const group = el.querySelector('[role="radiogroup"]')!.getBoundingClientRect()
        return {
          under: group.top >= name.bottom,
          lines: lines.map((top) => options.filter((one) => one.top === top).length),
          full: Math.abs(group.width - el.getBoundingClientRect().width) < 1,
        }
      })
    const twoByTwo = { under: true, lines: [2, 2], full: true }
    const beside = { under: false, lines: [2], full: false }
    expect(await layout('--light')).toEqual(beside)
    expect(await layout('--season')).toEqual(twoByTwo)
    expect(await layout('--weather')).toEqual({ under: true, lines: [2, 1], full: true })
    expect(await layout('--paint')).toMatchObject({ under: false, lines: [6] })
    const heights = await page.evaluate(() => (window as unknown as { heights: object }).heights)
    expect(heights).toEqual({
      '--paint': [36],
      '--water': [42],
      '--light': [36],
      '--season': [88],
      '--weather': [88],
      '--birds': [36],
      '--sign': [36],
    })

    /* 409: swatches of 16 every 24, a ring round the chosen one, a switch, a field of 28 */
    const swatch = (at: number) => `${option('--paint', at)} span`
    const [first, second, last] = [
      await boxOf(page, swatch(1)),
      await boxOf(page, swatch(2)),
      await boxOf(page, swatch(6)),
    ]
    const whole = await boxOf(page, row('--paint'))
    expect([first.width, first.height, second.x - first.x]).toEqual([16, 16, 24])
    expect(last.x + last.width).toBeCloseTo(whole.x + whole.width, 1)
    expect(await boxOf(page, SWITCH)).toMatchObject({ width: 36, height: 22 })
    expect(await boxOf(page, FIELD)).toMatchObject({ width: 132, height: 28 })
    /* a word longer than half the group is cut with "…", and whole under the pointer */
    const long = await page.$eval(option('--weather', 2), (el) => {
      const { textOverflow } = getComputedStyle(el)
      return [el.scrollWidth > el.clientWidth, textOverflow, el.getAttribute('title')]
    })
    expect(long).toEqual([true, 'ellipsis', 'Snow on the mountain top'])

    /* the ring is ink on paper round a white swatch and a black one, in both themes */
    for (const theme of ['light', 'dark'])
      for (const at of [2, 3]) {
        await page.evaluate((isDark) => document.documentElement.classList.toggle('dark', isDark), theme === 'dark')
        await page.click(option('--paint', at))
        await page.mouse.move(500, 500)
        await page.evaluate(() => (document.activeElement as HTMLElement).blur())
        await nextFrames(page)
        const { x, y } = await boxOf(page, swatch(at))
        /* from the middle of the left edge outwards: the swatch, the gap, the ring, paper again */
        const [line] = await screenPixels(page, { x: x - 6, y: y + 8, width: 10, height: 1 })
        const [paper, ink] = theme === 'dark' ? ['#1a1a1c', '#f4f4f5'] : ['#ffffff', '#0b0b0c']
        expect([line![0], line![3], line![5], line![9]], `${theme} ${at}`).toEqual([
          paper,
          ink,
          paper,
          at === 2 ? '#ffffff' : '#000000',
        ])
      }

    /* the sheet of the segments lies under the chosen one, on its own line */
    await page.click(option('--season', 4))
    const sheet = `${row('--season')} [data-slot="glide-indicator"]`
    await expect
      .poll(async () => {
        const [a, b] = [await boxOf(page, sheet), await boxOf(page, option('--season', 4))]
        /* a half pixel of a column of 319 is rounded */
        return [a.x - b.x, a.y - b.y, a.width - b.width, a.height - b.height].every((off) => Math.abs(off) <= 0.5)
      }, SOON)
      .toBe(true)
  })

  it('of the four other kinds are off while an agent draws, then cyan where it has changed one', async () => {
    await putKinds()
    const page = await open(maya)
    const saves = savesOf(page)
    await page.hover(row('--birds'))
    const finish = await beginDrawing(kinds('on', '<p>The new lake, drawn by an agent</p>'))
    await page.waitForSelector(`${SWITCH}[aria-disabled="true"]`)
    const { x, y, middle } = await boxOf(page, SWITCH)
    await page.mouse.move(x - 40, y + 11)
    await expect.poll(() => said(page), SOON).toEqual(['Claude Code is drawing this frame'])
    await page.mouse.click(middle, y + 11)
    await nextFrames(page)
    expect(await isOn(page)).toBe(false)
    await finish()
    await page.waitForSelector(`${SWITCH}:not([aria-disabled])`)
    expect([await isOn(page), await saved('--birds'), saves]).toMatchObject([true, { text: 'on', setBy: null }, []])
    expect([await seen(page, '--birds'), await seen(page, '--paint')]).toEqual([AGENT, null])
    await page.hover(setter('--birds'))
    await expect.poll(() => said(page), SOON).toEqual(['Claude Code has just moved it'])
    await page.click(setter('--birds'))
    await nextFrames(page)
    expect([await isOn(page), saves]).toEqual([true, []])

    await maya.client.patch(`/api/frames/${frame.id}`, { locked: true })
    await page.waitForSelector(`${SWITCH}[aria-disabled="true"]`)
    await page.mouse.move(500, 500)
    await page.mouse.move(x - 40, y + 11)
    await expect.poll(() => said(page), SOON).toEqual(['This frame is locked'])
    await page.mouse.click(middle, y + 11)
    await nextFrames(page)
    expect([await isOn(page), saves]).toEqual([true, []])
  })
})
