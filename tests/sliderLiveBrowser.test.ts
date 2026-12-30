import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { Frame as DocumentFrame, HTTPRequest, Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot.ts'
import { readSliders, writeSlider } from '../shared/sliders.ts'
import type { Frame } from '../shared/types.ts'
import { frameBarrier } from './browser.ts'
import { EditorRig, type EditorPerson } from './editorRig.ts'
import { RunBoard } from './runRig.ts'

declare global {
  interface Window {
    /** the app's own modules (fixtures/sliderApp.html) */
    sliderApp: typeof import('../src/lib/sliderEdits.ts') &
      Pick<typeof import('../src/lib/store.ts'), 'useStore'> &
      Pick<typeof import('../src/lib/otherHands.ts'), 'useOtherHands'> &
      Pick<typeof import('../src/lib/frameBridge.ts'), 'snapshotFrame'>
    /** what the room has said and the page has not heard */
    late: (() => void)[]
    /** what the page has sent to a frame */
    posts: string[]
    /** what the script of the drawn frame did */
    sky: { runs: number; heard: string[]; posted: string[]; made: Element[] }
  }
}

const MAYA = 'maya-sliders@test.dev'
const RUI = 'rui-sliders@test.dev'
const SOON = { timeout: 15_000 }
const IS_OF_SLIDER = /data-doop-slider|slider:pull|--time|--water/

const TIME = `<style data-doop-slider="Time" data-min="5" data-max="21" data-step="0.25" data-unit="time">:root{--time:16}</style>`
const WATER = `<style data-doop-slider="Water" data-min="0" data-max="100" data-step="1">:root{--water:40}</style>`

/** Drawn in CSS alone. */
const LAKE = `<!doctype html><html><head><title>Lake</title>${TIME}${WATER}<style>
body{margin:0;height:100vh;background:#f3ead8;font:40px sans-serif}
.water{position:absolute;inset:auto 0 0;height:calc(var(--water)*1%);background:#1f5c43}
.sun{position:absolute;right:0;top:0;width:calc(var(--time)*10px);height:40px;background:#e0a030}
</style></head><body><p id="words">Boats leave at ten.</p><div class="sun"></div><div class="water"></div></body></html>`

/** Drawn by a script: an SVG, a canvas and elements of its own. The stamp on the canvas is another
 *  one each time the script runs, and no value of the slider draws it. */
const SKY = `<!doctype html><html><head><title>Sky</title>${TIME}${WATER}
<style>body{margin:0;background:#10131f;color:#fff;font:20px sans-serif}</style></head><body>
<svg width="200" height="100"></svg><canvas width="200" height="100"></canvas><div id="stars"></div><p id="foot">Tonight</p>
<script>
(function () {
  var sky = window.sky = window.sky || { runs: 0, heard: [], posted: [], made: [] }
  sky.runs++
  var pen = document.querySelector('canvas').getContext('2d')
  var stamp = document.createElementNS('http://www.w3.org/2000/svg', 'circle')
  stamp.setAttribute('r', '9')
  document.querySelector('svg').append(stamp)
  var star = document.createElement('i')
  star.textContent = '*'
  document.querySelector('#stars').append(star)
  sky.made = [stamp, star]
  pen.fillStyle = 'rgb(' + [sky.runs * 40, Math.floor(Math.random() * 256), Math.floor(Math.random() * 256)] + ')'
  pen.fillRect(0, 0, 20, 20)
  function draw(time) {
    pen.fillStyle = '#ffcc00'
    pen.clearRect(20, 0, 180, 100)
    pen.fillRect(20, 0, Number(time) * 5, 100)
    stamp.setAttribute('cx', time)
  }
  draw(getComputedStyle(document.documentElement).getPropertyValue('--time'))
  if (sky.runs > 1) return
  document.addEventListener('doop:tune', function (event) {
    sky.heard.push(event.detail.name + '=' + event.detail.value)
    if (event.detail.name === '--time') draw(event.detail.value)
  })
  addEventListener('message', function (event) { sky.posted.push(event.data.type) })
})()
</script></body></html>`

describe.skipIf(!findBrowserPath())('a slider that is pulled', { timeout: 60_000 }, () => {
  let rig: EditorRig
  let maya: EditorPerson
  let rui: EditorPerson
  let mayaId: string
  let ruiId: string
  let agentKey: string
  let board: RunBoard
  let lake: Frame
  let sky: Frame

  beforeAll(async () => {
    rig = await EditorRig.start()
    maya = await rig.signUp(MAYA, 'Maya Olsen')
    rui = await rig.signUp(RUI, 'Rui Costa')
    const idOf = async ({ client }: EditorPerson) =>
      ((await (await client.get('/api/auth/get-session')).json()) as { user: { id: string } }).user.id
    ;[mayaId, ruiId] = await Promise.all([idOf(maya), idOf(rui)])
    agentKey = ((await (await rui.client.post('/api/agent-keys', { name: 'drawer' })).json()) as { secret: string })
      .secret
  }, 120_000)

  beforeEach(async () => {
    board = await RunBoard.open(maya.client, 'Sliders')
    const add = async (name: string, html: string) =>
      (await (
        await maya.client.post(`/api/canvases/${board.canvasId}/frames`, { name, width: 800, height: 600, html })
      ).json()) as Frame
    lake = await add('Lake', LAKE)
    sky = await add('Sky', SKY)
    const added = await maya.client.post(`/api/canvases/${board.canvasId}/members`, { email: RUI })
    expect(added.ok).toBe(true)
  })

  afterEach(() => rig?.closePages())
  afterAll(() => rig?.stop())

  /** The canvas, once both frames have been drawn. */
  async function open(person: EditorPerson): Promise<Page> {
    const page = await person.visit(
      `/tests/fixtures/sliderApp.html?canvas=${board.canvasId}`,
      { width: 1400, height: 900 },
      'en',
    )
    const [inLake, inSky] = await Promise.all([inside(page, 'Lake'), inside(page, 'Sky')])
    await inLake.waitForSelector('.water')
    await inSky.waitForFunction(() => window.sky?.runs === 1)
    await frameBarrier(page, 'iframe[title="Sky"]')
    await inSky.evaluate(() => {
      window.sky.heard.length = 0
      window.sky.posted.length = 0
    })
    return page
  }

  const inside = async (page: Page, title: string): Promise<DocumentFrame> =>
    (await (await page.waitForSelector(`iframe[title="${title}"]`))!.contentFrame())!

  /** What a pull shows, one value for each picture the browser draws. */
  const show = (page: Page, variable: string, texts: string[], ...frames: Frame[]) =>
    page.evaluate(
      async (ids, variable, texts) => {
        for (const text of texts) {
          window.sliderApp.showSliders(ids.map((frameId) => ({ frameId, variable, text })))
          await new Promise(requestAnimationFrame)
        }
      },
      frames.map((frame) => frame.id),
      variable,
      texts,
    )
  const keep = (page: Page, variable: string, text: string, by: string, ...frames: Frame[]) =>
    page.evaluate(
      (ids, variable, text, by) =>
        window.sliderApp.keepSliders(
          ids.map((frameId) => ({ frameId, variable, text })),
          by,
        ),
      frames.map((frame) => frame.id),
      variable,
      text,
      by,
    )
  const giveBack = (page: Page, variable: string, frame: Frame) =>
    page.evaluate((frameId, variable) => window.sliderApp.giveSlidersBack([{ frameId, variable }]), frame.id, variable)

  /** What the app sends from here on about a slider: the saves of a frame, and whatever else has a slider
   *  or its value in it, a request or a word in the room. */
  async function sentBy(page: Page) {
    const sent = { saves: [] as string[], said: [] as string[], at: [] as number[] }
    page.on('request', (request) => {
      const { pathname } = new URL(request.url())
      if (request.method() !== 'GET' && /^\/api\/frames\/[^/]+$/.test(pathname))
        sent.saves.push(`${request.method()} ${pathname}`)
      else if (IS_OF_SLIDER.test(request.url() + (request.postData() ?? ''))) sent.said.push(request.url())
    })
    const session = await page.createCDPSession()
    await session.send('Network.enable')
    session.on('Network.webSocketFrameSent', ({ response }) => {
      if (!IS_OF_SLIDER.test(response.payloadData)) return
      sent.said.push(response.payloadData)
      sent.at.push(Date.now())
    })
    return sent
  }

  const saved = async ({ id }: Frame) => ((await (await maya.client.get(`/api/frames/${id}`)).json()) as Frame).html
  const write = async (person: EditorPerson, { id }: Frame, html: string) =>
    expect((await person.client.patch(`/api/frames/${id}`, { html })).ok).toBe(true)
  async function agent(name: string, args: Record<string, unknown>) {
    const res = await rui.client.req('/mcp', {
      method: 'POST',
      headers: { Accept: 'application/json, text/event-stream', Authorization: `Bearer ${agentKey}` },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name, arguments: { agent_name: 'Drawer', ...args } },
      }),
    })
    const { result } = (await res.json()) as { result: { isError?: boolean } }
    expect(result.isError ?? false).toBe(false)
  }

  /** What one sees in the drawn frame, and whether its script's own things are still there. */
  const seen = async (page: Page) =>
    (await inside(page, 'Sky')).evaluate(() => {
      const pen = document.querySelector('canvas')!.getContext('2d')!
      const time = getComputedStyle(document.documentElement).getPropertyValue('--time').trim()
      const drawnTo = [...pen.getImageData(20, 50, 180, 1).data].filter((_, at) => at % 4 === 3 && _ > 0).length
      return {
        time,
        drawnTo,
        circle: document.querySelector('circle')?.getAttribute('cx'),
        runs: window.sky.runs,
        stamp: [...pen.getImageData(5, 5, 1, 1).data].join(),
        made: window.sky.made.map((el) => el.isConnected),
      }
    })
  const heard = async (page: Page) => (await inside(page, 'Sky')).evaluate(() => [...window.sky.heard])
  const posted = async (page: Page) => (await inside(page, 'Sky')).evaluate(() => [...window.sky.posted])
  const width = async (page: Page) =>
    (await inside(page, 'Lake')).$eval('.sun', (el) => el.getBoundingClientRect().width)
  const notice = (page: Page) => page.evaluate(() => window.sliderApp.useStore.getState().notice?.text)

  it('shows sixty values and saves nothing, then shows the saved one again', async () => {
    const page = await open(maya)
    const before = await seen(page)
    const sent = await sentBy(page)
    const values = Array.from({ length: 60 }, (_, at) => String(5 + at / 4))
    await show(page, '--time', values, lake, sky)
    await frameBarrier(page, 'iframe[title="Sky"]')
    expect(await width(page)).toBe(197.5)
    expect(await seen(page)).toEqual({ ...before, time: '19.75', drawnTo: 99, circle: '19.75' })
    expect(await heard(page)).toEqual(values.map((value) => `--time=${value}`))

    await giveBack(page, '--time', sky)
    await giveBack(page, '--time', lake)
    await frameBarrier(page, 'iframe[title="Sky"]')
    expect(await seen(page)).toEqual(before)
    expect((await heard(page)).at(-1)).toBe('--time=16')
    expect(await width(page)).toBe(160)
    expect(sent.saves).toEqual([])
    /* the room is told: ten times a second at most for both frames, then once for each that is given back */
    const seconds = (sent.at.at(-1)! - sent.at[0]!) / 1000
    expect(sent.said.length).toBeLessThanOrEqual(10 * seconds + 3)
    expect(JSON.parse(sent.said.at(-1)!)).toEqual({ type: 'slider:pull', pulls: [] })
    expect(await posted(page)).not.toContain('doop:html')
    expect(await saved(sky)).toBe(SKY)
  })

  it('is not in a picture of the frame, nor in what its checks read: they wait until it is let go', async () => {
    const page = await open(maya)
    const checks: string[] = []
    page.on('request', (request) => request.url().endsWith(`${sky.id}/lint`) && checks.push(request.method()))
    await show(page, '--time', ['20'], sky)
    /* the lake shows no value, so its own checks end */
    await page.waitForFunction(
      (id) => window.sliderApp.useStore.getState().canvas!.frames.find((frame) => frame.id === id)!.lint,
      {},
      lake.id,
    )
    await page.waitForNetworkIdle()
    expect(checks).toEqual([])
    const picture = await page.evaluate(async (id) => (await window.sliderApp.snapshotFrame(id))!.html, sky.id)
    expect(picture).toContain('--time: 16')
    expect(picture).not.toContain('--time: 20')
    expect(picture).toContain('cx="16"')
    expect((await seen(page)).circle).toBe('20')
    await giveBack(page, '--time', sky)
    await expect.poll(() => checks, SOON).toEqual(['PUT'])
  })

  it('shows on a frame that is so small that the canvas has a picture of it', async () => {
    const page = await open(maya)
    const documents = () => page.$$eval('iframe[data-doop-frame]', (all) => all.map((el) => el.title))
    await page.evaluate(() => {
      const { viewport, setViewport } = window.sliderApp.useStore.getState()
      setViewport({ ...viewport, zoom: 0.1 })
    })
    await expect.poll(documents, SOON).toEqual([])
    await show(page, '--time', ['20'], lake)
    await expect.poll(documents, SOON).toEqual(['Lake'])
    await (await inside(page, 'Lake')).waitForSelector('.sun')
    await expect.poll(() => width(page), SOON).toBe(200)
    await giveBack(page, '--time', lake)
    await expect.poll(documents, SOON).toEqual([])
  })

  it('is kept with one save, and what the script drew stays for everybody', async () => {
    const [mine, theirs] = await Promise.all([open(maya), open(rui)])
    const before = await Promise.all([seen(mine), seen(theirs)])
    const [sent, sentByOther] = await Promise.all([sentBy(mine), sentBy(theirs)])
    await show(mine, '--time', ['17', '18'], sky, lake)
    /* the other one sees it before it is let go */
    const now = { time: '18', drawnTo: 90, circle: '18' }
    await expect.poll(() => seen(theirs), SOON).toEqual({ ...before[1], ...now })
    expect(await saved(sky)).toBe(SKY)
    await keep(mine, '--time', '18', mayaId, sky, lake)
    await expect.poll(() => seen(theirs), SOON).toEqual({ ...before[1], ...now })
    await expect.poll(() => width(theirs), SOON).toBe(180)
    await frameBarrier(mine, 'iframe[title="Sky"]')
    expect(await seen(mine)).toEqual({ ...before[0], ...now })
    expect(sent.saves.sort()).toEqual([`PATCH /api/frames/${lake.id}`, `PATCH /api/frames/${sky.id}`].sort())
    expect(sentByOther).toEqual({ saves: [], said: [], at: [] })
    /* not one character changed but in the slider, and the value never went back on the way */
    expect(await saved(sky)).toBe(writeSlider(SKY, '--time', '18', { setBy: mayaId }))
    expect(await heard(mine)).toEqual(['--time=17', '--time=18', '--time=18'])
    const theyHeard = await heard(theirs)
    expect(theyHeard.at(-1)).toBe('--time=18')
    expect(theyHeard).not.toContain('--time=16')
    for (const page of [mine, theirs]) expect(await posted(page)).not.toContain('doop:html')

    /* one press of ⌘Z for both frames */
    await mine.bringToFront()
    await mine.keyboard.down('Meta')
    await mine.keyboard.press('KeyZ')
    await mine.keyboard.up('Meta')
    await expect.poll(() => seen(theirs), SOON).toEqual(before[1])
    await expect.poll(() => width(theirs), SOON).toBe(160)
    expect(await seen(mine)).toEqual(before[0])
    await expect.poll(() => saved(sky), SOON).toBe(SKY.replace('data-unit="time"', 'data-unit="time" data-left="16"'))
    expect(await heard(mine)).toEqual(['--time=17', '--time=18', '--time=18', '--time=16'])
    expect(sent.saves).toHaveLength(4)
    expect(await posted(mine)).not.toContain('doop:html')
  })

  it('stays under the hand when somebody changes the frame, and is kept in the newer HTML', async () => {
    const page = await open(maya)
    await show(page, '--time', ['17'], sky)
    const inSky = await inside(page, 'Sky')
    await inSky.evaluate(() => void (window.sky.heard.length = 0))
    await write(rui, sky, SKY.replace('Tonight', 'Tomorrow'))
    await expect.poll(() => inSky.$eval('#foot', (el) => el.textContent), SOON).toBe('Tomorrow')
    await frameBarrier(page, 'iframe[title="Sky"]')
    /* the new HTML came in under the value, and its script was told the value that shows */
    expect(await seen(page)).toMatchObject({ time: '17', drawnTo: 85 })
    expect(await heard(page)).toEqual(['--time=17'])

    /* and once more on the way to the server, just before the save gets there */
    const sent = await sentBy(page)
    await holdFirstSave(page, () => write(rui, sky, SKY.replace('Tonight', 'On Sunday')))
    await keep(page, '--time', '18', mayaId, sky)
    expect(sent.saves).toHaveLength(2)
    expect(await saved(sky)).toBe(writeSlider(SKY.replace('Tonight', 'On Sunday'), '--time', '18', { setBy: mayaId }))
    await expect.poll(() => inSky.$eval('#foot', (el) => el.textContent), SOON).toBe('On Sunday')
    expect(await seen(page)).toMatchObject({ time: '18', drawnTo: 90 })
  })

  /** What the room says about a frame waits in `late`, as it would on the network: the page has not heard it. */
  async function silenceRoom(page: Page) {
    await page.evaluate(() => void (window.late = []))
    const sockets = await page.queryObjects(await page.evaluateHandle(() => WebSocket.prototype))
    await sockets.evaluate((open) => {
      for (const socket of open) {
        const hear = socket.onmessage
        socket.onmessage = (event) => {
          if (JSON.parse(event.data as string).type !== 'frame:updated') hear?.call(socket, event)
          else window.late.push(() => hear?.call(socket, event))
        }
      }
    })
  }

  /** Something happens on the server while the first save of the page is on its way there. */
  async function holdFirstSave(page: Page, meanwhile: () => Promise<unknown>) {
    let isFirst = true
    await page.setRequestInterception(true)
    page.on('request', async (request: HTTPRequest) => {
      if (isFirst && request.method() === 'PATCH') {
        isFirst = false
        await meanwhile()
      }
      await request.continue()
    })
  }

  it.each([
    ['gone', (html: string) => html.replace(TIME, ''), '“Time” is not in this frame any more. Nothing was changed.'],
    [
      'of another kind',
      (html: string) => toSwitch(html),
      '“Time” does not take this value any more. The frame shows what is saved.',
    ],
  ])('gives way to a newer frame that the room has not told yet: slider %s', async (_, change, words) => {
    const page = await open(maya)
    const newer = change(LAKE).replace('at ten', 'at noon')
    await silenceRoom(page)
    const sent = await sentBy(page)
    await holdFirstSave(page, () => write(rui, lake, newer))
    await show(page, '--time', ['18'], lake)
    await keep(page, '--time', '18', mayaId, lake)
    const inLake = await inside(page, 'Lake')
    const now = () =>
      inLake.evaluate(() => [
        document.querySelector('#words')!.textContent,
        getComputedStyle(document.documentElement).getPropertyValue('--time').trim(),
      ])
    const wanted = ['Boats leave at noon.', newer.includes('--time:on') ? 'on' : '']
    await expect.poll(now, SOON).toEqual(wanted)
    expect(await notice(page)).toBe(words)

    await inLake.evaluate(() => {
      window.posts = []
      addEventListener('message', (event) => window.posts.push(event.data.type))
    })
    expect(await page.evaluate(() => window.late.map((hear) => hear()).length)).toBeGreaterThan(0)
    await frameBarrier(page, 'iframe[title="Lake"]')
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(await now()).toEqual(wanted)
    expect(await inLake.evaluate(() => window.posts)).not.toContain('doop:html')
    expect(sent.saves).toHaveLength(1)
    expect(await saved(lake)).toBe(newer)
  })

  it('is not in a text that was open when it was refused', async () => {
    const page = await open(maya)
    await silenceRoom(page)
    await typeWords(page, 'Boats wait')
    await textSaved('Boats wait')
    await holdFirstSave(page, () => write(rui, lake, LAKE.replace(TIME, '')))
    await keep(page, '--time', '18', mayaId, lake)
    expect(await notice(page)).toBe('“Time” is not in this frame any more. Nothing was changed.')
    await endText(page)
    await expect.poll(() => saved(lake), SOON).toContain('Boats wait')
    expect(await saved(lake)).not.toContain('--time:18')
  })

  const toSwitch = (html: string) => html.replace(/data-min="5".*?--time:16/, 'data-kind="switch">:root{--time:on')

  it.each([
    ['is gone', (html: string) => html.replace(TIME, '')],
    ['has another kind', toSwitch],
  ])('is not in a text that was open when the room said first that its slider %s', async (_, change) => {
    const page = await open(maya)
    await typeWords(page, 'Boats wait')
    await textSaved('Boats wait')
    const newer = change(LAKE)
    await holdFirstSave(page, async () => {
      await write(rui, lake, newer)
      await page.waitForFunction(
        (id, html) => window.sliderApp.useStore.getState().canvas!.frames.find((one) => one.id === id)!.html === html,
        {},
        lake.id,
        newer,
      )
    })
    await show(page, '--time', ['18'], lake)
    await keep(page, '--time', '18', mayaId, lake)
    expect(await notice(page)).toContain('“Time”')
    await frameBarrier(page, 'iframe[title="Lake"]')
    expect(await width(page)).toBe(160)
    await endText(page)
    await expect.poll(() => saved(lake), SOON).toContain('Boats wait')
    expect(readSliders(await saved(lake)).sliders[0]).toMatchObject({ kind: 'number', text: '16', setBy: null })
  })

  it('does not put a refused value back in an open text when another slider is pulled after a slow save', async () => {
    const page = await open(maya)
    await typeWords(page, 'Boats wait')
    await textSaved('Boats wait')
    const inLake = await inside(page, 'Lake')
    const time = () => getComputedStyle(document.documentElement).getPropertyValue('--time').trim()
    const newer = LAKE.replace(TIME, '')
    await holdFirstSave(page, async () => {
      /* longer than the frame view waits before it posts a new HTML: it has posted the value by then */
      await new Promise((resolve) => setTimeout(resolve, 400))
      await write(rui, lake, newer)
      await page.waitForFunction(
        (id, html) => window.sliderApp.useStore.getState().canvas!.frames.find((one) => one.id === id)!.html === html,
        {},
        lake.id,
        newer,
      )
    })
    await keep(page, '--time', '18', mayaId, lake)
    expect(await notice(page)).toContain('“Time”')
    expect(await inLake.evaluate(time)).toBe('16')

    await keep(page, '--water', '70', mayaId, lake)
    /* the frame view posts the HTML with this value after its wait */
    await new Promise((resolve) => setTimeout(resolve, 400))
    await frameBarrier(page, 'iframe[title="Lake"]')
    expect(await inLake.evaluate(time)).toBe('16')
    await endText(page)
    await expect.poll(() => saved(lake), SOON).toContain('Boats wait')
    expect(await saved(lake)).not.toContain('--time:18')
  })

  it('leaves an open text alone, with the other slider that was let go of just after it', async () => {
    const page = await open(maya)
    await typeWords(page, 'Boats wait')
    await textSaved('Boats wait')
    let water: Promise<void> | undefined
    await holdFirstSave(page, async () => {
      await write(rui, lake, LAKE.replace(TIME, ''))
      water = keep(page, '--water', '70', mayaId, lake)
      await page.waitForFunction(() => Object.values(window.sliderApp.useShownSliders.getState().shown)[0]?.['--water'])
    })
    await keep(page, '--time', '18', mayaId, lake)
    await water
    await endText(page)
    await expect.poll(() => saved(lake), SOON).toContain('Boats wait')
    const sliders = readSliders(await saved(lake)).sliders.map(({ text, setBy }) => [text, setBy])
    expect(sliders).toEqual([
      ['16', null],
      ['70', mayaId],
    ])
  })

  it('waits for an agent that draws the frame, and goes in its finished HTML', async () => {
    const page = await open(maya)
    await show(page, '--time', ['17'], lake)
    const lines = Array.from({ length: 900 }, (_, at) => `<p>Line ${at} of the new lake, drawn by an agent</p>`)
    const whole = LAKE.replace('<div class="sun">', `${lines.join('')}<p id="last">The last line</p><div class="sun">`)
    const sent = await sentBy(page)
    await agent('set_frame_html', { frame_id: lake.id, html: whole })
    await page.waitForFunction((id) => id in window.sliderApp.useStore.getState().streams, {}, lake.id)
    const inLake = await inside(page, 'Lake')
    const kept = keep(page, '--time', '18', mayaId, lake)
    await inLake.waitForFunction(() => document.querySelectorAll('p').length > 20)
    const during = await inLake.evaluate(() => ({
      time: getComputedStyle(document.documentElement).getPropertyValue('--time').trim(),
      isWhole: !!document.querySelector('#last'),
    }))
    expect(during).toEqual({ time: '18', isWhole: false })
    expect(sent.saves).toEqual([])
    await kept
    expect(sent.saves).toEqual([`PATCH /api/frames/${lake.id}`])
    const html = await saved(lake)
    expect(html).toContain('The last line')
    expect(readSliders(html).sliders[0]).toMatchObject({ text: '18', left: '16', setBy: mayaId })
    await inLake.waitForSelector('#last')
    expect(await width(page)).toBe(180)
  })

  /** Double-click the words of the lake, and type over them. */
  async function typeWords(page: Page, words: string) {
    const inLake = await inside(page, 'Lake')
    const at = await page.$eval('iframe[title="Lake"]', (el) => {
      const box = el.getBoundingClientRect()
      const scale = box.width / 800
      return { x: box.x + 60 * scale, y: box.y + 62 * scale }
    })
    await page.mouse.click(at.x, at.y)
    await page.mouse.click(at.x, at.y, { count: 2 })
    await inLake.waitForFunction(() => (document.activeElement as HTMLElement)?.isContentEditable)
    await page.keyboard.type(words)
  }
  /** The text saves itself while it is open: here that save is over, and none is on its way. */
  const textSaved = (words: string) => expect.poll(() => saved(lake), SOON).toContain(words)
  /** The text is let go, and saved. */
  const endText = (page: Page) => page.keyboard.press('Escape')

  it('goes in the document where somebody edits a text, and that text keeps it', async () => {
    const [mine, theirs] = await Promise.all([open(maya), open(rui)])
    await typeWords(theirs, 'Boats leave')
    await textSaved('Boats leave')
    await keep(mine, '--time', '18', mayaId, lake)
    await expect.poll(() => width(theirs), SOON).toBe(180)
    await theirs.keyboard.type(' at noon')
    await endText(theirs)
    await expect.poll(() => saved(lake), SOON).toContain('Boats leave at noon')
    expect(readSliders(await saved(lake)).sliders[0]).toMatchObject({ text: '18', setBy: mayaId })
    await expect
      .poll(async () => (await inside(mine, 'Lake')).$eval('#words', (el) => el.textContent), SOON)
      .toBe('Boats leave at noon')
    expect(await width(mine)).toBe(180)
  })

  it('is in a text that left the frame just before the value came', async () => {
    const page = await open(rui)
    await typeWords(page, 'Boats leave')
    const kept = writeSlider(LAKE, '--time', '18', { setBy: mayaId })!
    /* in one go: the frame gives its text, then the room says that somebody has kept a value */
    await page.evaluate(
      (id, html) => {
        document
          .querySelector<HTMLIFrameElement>('iframe[title="Lake"]')!
          .contentWindow!.postMessage({ type: 'doop:edit', on: false }, '*')
        const { canvas, upsertFrame } = window.sliderApp.useStore.getState()
        upsertFrame({ ...canvas!.frames.find((frame) => frame.id === id)!, html })
      },
      lake.id,
      kept,
    )
    await expect.poll(() => saved(lake), SOON).toContain('Boats leave<')
    expect(readSliders(await saved(lake)).sliders[0]).toMatchObject({ text: '18', setBy: mayaId })
  })

  it('is not written with a text of the same frame while it only shows', async () => {
    const page = await open(maya)
    await typeWords(page, 'Boats wait')
    await show(page, '--time', ['20'], lake)
    await endText(page)
    await expect.poll(() => saved(lake), SOON).toContain('Boats wait')
    expect(await width(page)).toBe(200)
    /* the document as every text is saved, and the slider in it as it was */
    const text = LAKE.replace('<!doctype html>', '<!doctype html>\n')
      .replace('<p id="words">', '<p id="words" data-doop-text="">')
      .replace('Boats leave at ten.', 'Boats wait')
    expect(await saved(lake)).toBe(text)
  })

  it.each(['the text first', 'the value first'])('keeps a text and a value let go together: %s', async (order) => {
    const page = await open(maya)
    await typeWords(page, 'Boats wait')
    await show(page, '--time', ['20'], lake)
    if (order === 'the text first') {
      await endText(page)
      await keep(page, '--time', '20', mayaId, lake)
    } else {
      const kept = keep(page, '--time', '20', mayaId, lake)
      await endText(page)
      await kept
    }
    await expect.poll(() => saved(lake), SOON).toContain('Boats wait')
    await page.waitForNetworkIdle({ idleTime: 500 })
    const html = await saved(lake)
    expect(html).toContain('Boats wait')
    expect(readSliders(html).sliders[0]).toMatchObject({ text: '20', left: '16', setBy: mayaId })
  })

  it('stays beside the value that somebody else lets go of at the same moment', async () => {
    const [mine, theirs] = await Promise.all([open(maya), open(rui)])
    await Promise.all([show(mine, '--time', ['20'], sky), show(theirs, '--water', ['70'], sky)])
    await Promise.all([keep(mine, '--time', '20', mayaId, sky), keep(theirs, '--water', '70', ruiId, sky)])
    const both = [
      { text: '20', setBy: mayaId },
      { text: '70', setBy: ruiId },
    ]
    expect(readSliders(await saved(sky)).sliders.map(({ text, setBy }) => ({ text, setBy }))).toEqual(both)
    for (const page of [mine, theirs]) {
      await expect.poll(() => heard(page), SOON).toEqual(expect.arrayContaining(['--time=20', '--water=70']))
      expect(await seen(page)).toMatchObject({ time: '20', runs: 1, made: [true, true] })
    }
  })

  it('shows what is saved when the save fails, and says so', async () => {
    const page = await open(maya)
    const before = await seen(page)
    await page.setRequestInterception(true)
    page.on('request', (request) =>
      request.method() === 'PATCH' ? request.respond({ status: 500, body: '{}' }) : request.continue(),
    )
    await show(page, '--time', ['20'], sky)
    await keep(page, '--time', '20', mayaId, sky)
    await frameBarrier(page, 'iframe[title="Sky"]')
    expect(await seen(page)).toEqual(before)
    expect((await heard(page)).at(-1)).toBe('--time=16')
    expect(await notice(page)).toBe('“Time” could not be saved. The frame shows what is saved.')
    expect(await saved(sky)).toBe(SKY)
  })
})
