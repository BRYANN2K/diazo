set +e
mkdir -p trial-out
bun install --frozen-lockfile
export CHROME_PATH="${CHROME_PATH:-$(./node_modules/.bin/browsers install "chrome@$(cat .chrome-version)" --path "$HOME/.cache/doop-chrome" | sed 's/^[^ ]* //' | tail -1)}"
"$CHROME_PATH" --version

export DEMO_API_PORT=4542
export DEMO_WEB_PORT=4442

demarrer() {
  set -a
export DEMO_API_PORT=4542 DEMO_WEB_PORT=4442
node_modules/.bin/tsx scripts/seed-demo.ts > /tmp/dia142-demo.log 2>&1 &
DEMO_PID=$!
for i in $(seq 1 60); do grep -q 'demo ready' /tmp/dia142-demo.log && break; sleep 2; done; tail -1 /tmp/dia142-demo.log

  set +a
}
arreter() { pkill -f seed-demo; sleep 1; pkill -9 -f 'seed-demo|vite|server/index' ; sleep 1; }
cat > trial/1-write-the-script-and-run-it.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-142
cat > .playwright-mcp/DIA-142/check.mts <<'CHECK'
/* Throwaway. One tool to click and to draw: real pages, a real pointer and keys, the real server. Demo data only.
   Prints ok or NO for each gesture and each door. */
import puppeteer, { type KeyInput, type Page } from 'puppeteer-core'

const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const API = `http://localhost:${process.env.DEMO_API_PORT ?? 4410}`
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH, headless: true, args: ['--no-sandbox'] })
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
type Any = Record<string, any>
type Point = { x: number; y: number }
let bad = 0
/** Read until it is what it should be, for five seconds at most. */
async function check(what: string, read: () => Promise<unknown>, wanted: unknown) {
  const until = Date.now() + 5000
  let got: unknown
  do {
    got = await read().catch((error) => String(error).split('\n')[0])
    if (JSON.stringify(got) === JSON.stringify(wanted)) break
    await wait(60)
  } while (Date.now() < until)
  const right = JSON.stringify(got) === JSON.stringify(wanted)
  if (!right) bad++
  console.log(`${right ? 'ok ' : 'NO '} ${what}${right ? '' : `: ${JSON.stringify(got)}, not ${JSON.stringify(wanted)}`}`)
}
const call = (page: Page, method: string, url: string, data?: object): Promise<any> =>
  page.evaluate(
    async (m, u, d) => {
      const res = await fetch(u, { method: m, headers: { 'content-type': 'application/json' }, ...(d ? { body: JSON.stringify(d) } : {}) })
      if (!res.ok) throw new Error(`${m} ${u}: ${res.status}`)
      return res.json().catch(() => null)
    },
    ...([method, url, data] as [string, string, object]),
  )
const errors: string[] = []
async function person({ email = '', name = '', width = 1440, height = 900, locale = 'en', density = 1 } = {}) {
  const page = await (await browser.createBrowserContext()).newPage()
  page.setDefaultTimeout(8000)
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.setViewport({ width, height, deviceScaleFactor: density })
  /* the first page of a new demo is slow to come */
  await page.goto(WEB, { timeout: 90_000 })
  await page.evaluate((l) => {
    localStorage.setItem('doop-locale', l)
    localStorage.setItem('doop-theme', 'light')
    localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  }, locale)
  if (name) await call(page, 'POST', '/api/auth/sign-up/email', { name, email, password: 'fieldnote-demo-only' })
  else if (email) await call(page, 'POST', '/api/auth/sign-in/email', { email, password: 'fieldnote-demo-only' })
  return page
}
const MAYA = { email: 'maya@fieldnote.example' }
const maya = await person(MAYA)

/* ---- the canvas ---- */
const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
const put = (x: number, y: number, w: number, h: number) => `position:absolute;box-sizing:border-box;margin:0;left:${x}px;top:${y}px;width:${w}px;height:${h}px`
const LANDING = `<body style="margin:0;background:#f7f4ec;font:16px/20px Arial">
<h1 data-doop-id="title1" style="${put(40, 40, 300, 60)}">Every interview, by Monday.</h1>
<button data-doop-id="door01" data-doop-on="click" data-doop-action="navigate" style="${put(40, 140, 120, 40)}">Start free</button>
<img data-doop-id="photo1" src="${PIXEL}" style="${put(200, 140, 120, 60)}">
<video data-doop-id="film01" controls style="${put(40, 220, 200, 100)};background:#ddd"></video>
<div data-doop-id="out001" style="${put(500, 300, 300, 80)};background:#ddd">Half out</div></body>`
const PLAIN = '<body style="margin:0;background:#fff"></body>'
const FRAMES: Record<string, Any> = {
  landing: { name: 'Landing Hero', x: 0, y: 0, width: 600, height: 400, html: LANDING },
  held: { name: 'Pricing', x: 700, y: 0, width: 300, height: 200, html: PLAIN, locked: true },
  under: { name: 'Under', x: 700, y: 300, width: 200, height: 150, html: PLAIN },
  over: { name: 'Over', x: 800, y: 350, width: 200, height: 150, html: PLAIN },
  turned: { name: 'Turned', x: 60, y: 480, width: 200, height: 120, html: PLAIN, rotation: 20 },
  thin: { name: 'A name far longer than its frame', x: 400, y: 480, width: 60, height: 120, html: PLAIN },
  empty: { name: 'Empty', x: 520, y: 480, width: 120, height: 120, html: '' },
}
async function canvas() {
  const { id } = await call(maya, 'POST', '/api/canvases', { name: 'DIA-142' })
  const ids: Record<string, string> = {}
  for (const [name, frame] of Object.entries(FRAMES)) ids[name] = (await call(maya, 'POST', `/api/canvases/${id}/frames`, frame)).id
  await call(maya, 'PATCH', `/api/canvases/${id}`, { linkAccess: 'comment' })
  const comments = (): Promise<Any[]> =>
    maya.evaluate(
      (id) =>
        new Promise<Any[]>((done) => {
          const ws = new WebSocket(`${location.origin.replace('http', 'ws')}/ws`)
          ws.onopen = () => ws.send(JSON.stringify({ type: 'join', canvasId: id, clientId: `c${Math.random()}`, name: 'x', kind: 'user' }))
          ws.onmessage = (e) => {
            const said = JSON.parse(e.data)
            if (said.type === 'init') (ws.close(), done(said.comments))
          }
        }),
      id,
    )
  return { id, ids, comments }
}
const { id, ids, comments } = await canvas()

/* ---- what is on the screen ---- */
const WINDOW = '[data-mark-window]'
const HOW = '[data-tool-how]'
const BAR = '[data-editor-bar]'
const tool = (name: string) => `${BAR} [data-tool="${name}"]`
const open = async (page: Page, canvasId = id) => {
  await page.goto(`${WEB}/c/${canvasId}`)
  /* the page may draw the frame a second time while it opens: ask the one that is there */
  for (let left = 4; ; left--) {
    const doc = (await (await page.waitForSelector('[data-frame-surface] iframe[title="Landing Hero"]', { timeout: 30_000 }))!.contentFrame())!
    const isThere = await doc.waitForSelector('#out001, [data-doop-id="out001"]', { timeout: 8_000 }).catch((err: Error) => {
      if (!left) throw err
      console.log(`    the frame was drawn again while the page opened (${err.message.slice(0, 60)})`)
    })
    if (isThere) break
    await wait(300)
  }
  await wait(1000)
}
const at = (page: Page, x: number, y: number, name = ''): Promise<Point> =>
  page.evaluate(
    (x, y) => {
      const world = document.querySelector<HTMLElement>('.world')!
      const stage = document.querySelector('.stage')!.getBoundingClientRect()
      const css = parseFloat(getComputedStyle(world).zoom) || 1
      const m = new DOMMatrix(getComputedStyle(world).transform)
      const zoom = Number(world.style.getPropertyValue('--zoom'))
      return { x: stage.left + m.e * css + x * zoom, y: stage.top + m.f * css + y * zoom }
    },
    x + (FRAMES[name]?.x ?? 0),
    y + (FRAMES[name]?.y ?? 0),
  )
/** The middle of a frame's name, as it is written. */
const nameOf = (page: Page, name: string): Promise<Point> =>
  page.$eval(`[data-frame-title="${ids[name]}"]`, (el) => {
    const { x, y, width, height } = el.getBoundingClientRect()
    return { x: x + Math.min(width / 2, 20), y: y + height / 2 }
  })
const toolOn = (page: Page) => () => page.$eval(`${BAR} [data-tool][aria-pressed="true"]`, (el) => (el as HTMLElement).dataset.tool)
const isOpen = (page: Page) => async () => !!(await page.$(WINDOW))
const typing = (page: Page) => page.waitForFunction((w) => !!document.activeElement?.closest(w), {}, WINDOW)
const closed = (page: Page) => page.waitForSelector(WINDOW, { hidden: true })
const how = (page: Page) => () => page.$eval(HOW, (el) => el.textContent)
const key = async (page: Page, name: KeyInput) => (await page.keyboard.press(name), await wait(40))
const drag = async (page: Page, from: Point, ...to: Point[]) => {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  for (const { x, y } of to) await page.mouse.move(x, y, { steps: 5 })
  await page.mouse.up()
}
/** What is picked: the frames, the rows of Layers, the settings and the list at the right. */
const picked = (page: Page) =>
  page.evaluate(() => {
    const right = document.querySelector('[data-right-column]')
    return JSON.stringify([
      document.querySelectorAll('[data-frame-selection], [data-element-outline]').length,
      [...document.querySelectorAll('[data-layers-panel] [aria-selected="true"]')].map((el) => el.textContent),
      right?.getAttribute('data-right-column') ?? null,
      right?.querySelector('[id$="-content-settings"]')?.textContent ?? null,
    ])
  })
const FIRST = 'Click a thing, or draw on it.'
const SAVED = 'It is saved. Draw the next one, or stop here.'

const quiet = await canvas()
const doors = await canvas()
const small900 = await canvas()
const loud = await canvas()
const small = (words: string) => `::-p-xpath(//*[@data-comment-ui]//button[contains(., "${words}")])`
const pickTitle = async (page: Page) => {
  const p = await at(page, 100, 70, 'landing')
  await page.mouse.click(p.x, p.y)
  /* the first click may only pick the frame */
  if (!(await page.waitForSelector(small('Ask AI'), { timeout: 1500 }).catch(() => null))) await page.mouse.click(p.x, p.y)
  return page.waitForSelector(small('Ask AI'))
}
let spot: Point = { x: 0, y: 0 }
/** A part goes on alone: what stops one is a NO, and the next one still runs. */
async function part(title: string, play: () => Promise<void>) {
  const from = Date.now()
  console.log(`\n${title}`)
  await play().catch((error) => (bad++, console.log(`NO  this part stopped: ${String(error.stack).split('\n').filter((l) => /Error|check\.mts/.test(l)).slice(0, 3).join(' | ')}`)))
  console.log(`    ${Math.round((Date.now() - from) / 1000)} s`)
}

await part('1. The tool', async () => {
  await open(maya)
  await check('the bar: Select, Hand, Mark, then what draws', () => maya.$$eval(`${BAR} [data-tool]`, (all) => all.map((el) => (el as HTMLElement).dataset.tool)), ['select', 'hand', 'mark', 'frame', 'rectangle', 'circle', 'path', 'text'])
  for (const name of ['m', 'c'] as const) {
    await key(maya, 'v')
    await key(maya, name)
    await check(`${name.toUpperCase()} takes Mark`, toolOn(maya), 'mark')
  }
  await key(maya, 'v')
  await maya.click(tool('mark'))
  await check('so does its button', toolOn(maya), 'mark')
  await maya.mouse.move(700, 400)
  await maya.hover(tool('mark'))
  await check('its tip has the two keys', async () => maya.$$eval('[data-slot="tooltip"] kbd', (all) => all.map((el) => el.textContent)).then((all) => [...new Set(all)]), ['M', 'C'])
  await maya.keyboard.press('Escape')
  await key(maya, 'v')
  await maya.keyboard.down('Control')
  await maya.keyboard.down('Shift')
  await key(maya, 'Slash')
  await maya.keyboard.up('Shift')
  await maya.keyboard.up('Control')
  await maya.waitForSelector('[role="dialog"]')
  await check('so has the list of shortcuts, on one row', () => maya.$$eval('[role="dialog"] li', (all) => all.map((el) => el.textContent).filter((s) => /^Mark/.test(s!) || /Comment$/.test(s!))), ['MarkMC'])
  await key(maya, 'Escape')
  await maya.waitForSelector('[role="dialog"]', { hidden: true })
  await key(maya, 'm')
  await check('the line over the bar', () => maya.$eval('[data-tool-line]', (el) => [...el.children].map((one) => one.textContent)), ['Mark', 'M', FIRST])
  const cursor = async (p: Point) => {
    await maya.mouse.move(p.x, p.y)
    return maya.evaluate(({ x, y }) => {
      const css = getComputedStyle(document.elementFromPoint(x, y)!).cursor
      return /image\/svg.*%23FFFF2D.*2 39, crosshair$/.test(css) ? 'pencil' : css
    }, p)
  }
  for (const [what, p] of [['a thing', await at(maya, 100, 70, 'landing')], ['a locked frame', await at(maya, 60, 60, 'held')], ['a name', await nameOf(maya, 'landing')], ['the canvas', await at(maya, 640, 250)]] as const)
    await check(`the pencil over ${what}`, () => cursor(p), 'pencil')
  await check('its own pointer over the bar', async () => (await cursor(await maya.$eval(tool('hand'), (el) => ({ x: el.getBoundingClientRect().x + 9, y: el.getBoundingClientRect().y + 9 })))) !== 'pencil', true)
})

await part('2. A click, on each thing, and nothing is picked', async () => {
  /* the settings in view: they must not move either */
  await maya.click('::-p-xpath(//*[@data-right-column]//*[@role="tab"][contains(., "Settings")])')
  await wait(300)
  await maya.mouse.click(...(Object.values(await at(maya, 640, 250)) as [number, number]))
  await typing(maya)
  await key(maya, 'Escape')
  await closed(maya)
  const before = await picked(maya)
  const clicks: [string, Point, Any][] = [
    ['a title', await at(maya, 100, 70, 'landing'), { frameId: ids.landing, elementId: 'title1' }],
    ['a link of the prototype', await at(maya, 60, 160, 'landing'), { frameId: ids.landing, elementId: 'door01' }],
    ['an image', await at(maya, 260, 170, 'landing'), { frameId: ids.landing, elementId: 'photo1' }],
    ['a video', await at(maya, 140, 260, 'landing'), { frameId: ids.landing, elementId: 'film01' }],
    ['a thing half out of its frame', await at(maya, 560, 340, 'landing'), { frameId: ids.landing, elementId: 'out001' }],
    ['the ground of a frame', await at(maya, 420, 60, 'landing'), { frameId: ids.landing, elementId: null }],
    ['the name of a frame', await nameOf(maya, 'landing'), { frameId: ids.landing, elementId: null }],
    ['a locked frame', await at(maya, 150, 100, 'held'), { frameId: ids.held, elementId: null }],
    ['the one on top of two', await at(maya, 20, 20, 'over'), { frameId: ids.over, elementId: null }],
    ['the name of a turned frame', await nameOf(maya, 'turned'), { frameId: ids.turned, elementId: null }],
    ['a name longer than its frame', await nameOf(maya, 'thin'), { frameId: ids.thin, elementId: null }],
    ['a frame with no document yet', await at(maya, 60, 60, 'empty'), { frameId: ids.empty, elementId: null }],
    ['the empty canvas', await at(maya, 660, 500), {}],
  ]
  const same = async (words: string) => {
    const one = (await comments()).find((c) => c.text === words)
    if (!one) return 'no comment'
    return one.frameId ? { frameId: one.frameId, elementId: one.elementId ?? null } : {}
  }
  for (const [what, p, on] of clicks) {
    await maya.mouse.click(p.x, p.y)
    await typing(maya).catch(() => {})
    await maya.keyboard.type(what)
    /* the answer of a frame to a pick comes 250 ms later */
    await wait(300)
    const during = await picked(maya)
    await key(maya, 'Enter')
    await closed(maya)
    await check(`${what}: a comment there`, () => same(what), on)
    const after = await picked(maya)
    if (during !== before || after !== before) (bad++, console.log(`NO  ${what} picked something: ${during} then ${after}, not ${before}`))
  }
  await check('after the thirteen, the frames, the rows, the settings and the list are as before', () => picked(maya), before)
  await check('and the line says that it is saved', how(maya), SAVED)
  /* far from each other, so that the window of the first is not over the second */
  const [a, b] = [await at(maya, 420, 60, 'landing'), await at(maya, 100, 60, 'turned')]
  const many = (await comments()).length
  await maya.mouse.click(a.x, a.y)
  await maya.mouse.click(b.x, b.y)
  await typing(maya)
  await wait(1300)
  await check('two quick clicks: one window, at the second place', () => maya.$$eval(WINDOW, (all) => all.length), 1)
  await maya.keyboard.type('second')
  await key(maya, 'Enter')
  await check('and one comment, not two', async () => [(await comments()).length - many, (await comments()).find((c) => c.text === 'second')?.frameId], [1, ids.turned])
})

await part('3. What draws', async () => {
  const drawings = async () => (await comments()).filter((c) => c.ink)
  const free = await at(maya, 420, 80, 'landing')
  await drag(maya, free, { x: free.x + 3, y: free.y })
  await typing(maya)
  await check('3px is a click: no ink', () => maya.$$eval('[data-ink] path', (all) => all.length), 0)
  await key(maya, 'Escape')
  await closed(maya)
  await drag(maya, free, { x: free.x + 5, y: free.y })
  await check('5px is a stroke', async () => (await drawings()).length, 1)
  await key(maya, 'Escape')
  await closed(maya)
  const mid = await at(maya, 60, 60, 'held')
  await drag(maya, mid, { x: mid.x, y: mid.y + 30 }, mid)
  await check('one that comes back to its start is a stroke', async () => (await drawings()).length, 2)
  await key(maya, 'Escape')
  await closed(maya)
  let sent: Any = {}
  maya.on('request', (r) => r.method() === 'POST' && r.url().endsWith('/marks') && (sent = JSON.parse(r.postData()!)))
  const stem = await at(maya, 30, 60, 'over')
  await drag(maya, stem, { x: stem.x, y: stem.y + 30 })
  await maya.mouse.click(stem.x, stem.y - 14)
  await check('an "i" and its dot: one drawing of two strokes', async () => [(await drawings()).length, ...(await drawings()).filter((c) => c.ink.strokes.length > 1).map((c) => c.ink.strokes.map((s: Any) => s.points.length > 1))], [3, [true, false]])
  await key(maya, 'Escape')
  await closed(maya)
  await maya.keyboard.down('Shift')
  await drag(maya, await at(maya, 20, 20, 'under'), await at(maya, 80, 80, 'under'))
  await maya.keyboard.up('Shift')
  await check('Shift makes no arrow', async () => [...new Set((await drawings()).flatMap((c) => c.ink.strokes.map((s: Any) => s.kind)))], ['pen'])
  await key(maya, 'Escape')
  await closed(maya)
  await drag(maya, await at(maya, 60, 160, 'landing'), await at(maya, 200, 150, 'held'))
  await check('from one frame to another: the window says that it opens the other', () => maya.$eval(`${WINDOW} [data-thing-line]`, (el) => el.textContent!.replace(/\s+/g, ' ').includes('opens Pricing')), true)
  await key(maya, 'Escape')
  await closed(maya)
  await wait(300)
  const arrow = JSON.parse(JSON.stringify(sent).replaceAll('"pen"', '"arrow"'))
  const old = await call(maya, 'POST', `/api/canvases/${id}/marks`, { ...arrow, id: undefined, key: undefined }).catch((e) => ({ error: String(e) }))
  await check('an arrow from before is kept by the server', async () => ((await comments()).find((c) => c.id === old.id)?.ink.strokes[0].kind ?? old), 'arrow')
  await maya.goto(`${WEB}/c/${id}?comment=${old.id}`)
  await maya.waitForSelector('[data-comment-popover]')
  await check('and shows, with its head: two lines', () => maya.$$eval('[data-ink] path', (all) => all.length), 2)
  const made = await call(maya, 'POST', '/api/agent-keys', { name: 'DIA-142 check' })
  const secret = [...JSON.stringify(made).matchAll(/dpk_[\w-]+/g)].map((m) => m[0]).sort((x, y) => y.length - x.length)[0]!
  await check('and an agent reads it', async () => {
    const res = await fetch(`${API}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${secret}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_comments', arguments: { canvas_id: id } } }),
    })
    return (await res.text()).includes(old.id)
  }, true)
})

await part('4. Presses that are not for Mark', async () => {
  await open(maya, quiet.id)
  await key(maya, 'm')
  spot = await at(maya, 450, 200, 'landing')
  const none = async (what: string) => {
    /* longer than a frame has to say what is there */
    await wait(1100)
    await check(`${what}: no window, no comment`, async () => [await isOpen(maya)(), (await quiet.comments()).length], [false, 0])
  }
  const view = () => at(maya, 0, 0).then(({ x, y }) => `${Math.round(x)},${Math.round(y)}`)
  let from = await view()
  await maya.keyboard.down('Space')
  await maya.mouse.click(spot.x, spot.y)
  await drag(maya, spot, { x: spot.x + 40, y: spot.y })
  await maya.keyboard.up('Space')
  await check('Space moves the canvas', async () => (await view()) !== from, true)
  from = await view()
  await maya.mouse.move(spot.x, spot.y)
  await maya.mouse.down({ button: 'middle' })
  await maya.mouse.move(spot.x - 40, spot.y, { steps: 4 })
  await maya.mouse.up({ button: 'middle' })
  await check('so does the middle button', async () => (await view()) !== from, true)
  await none('Space and the middle button')
  await maya.mouse.click(spot.x, spot.y, { button: 'right' })
  await check('a right click opens its menu', async () => !!(await maya.$('[role="menu"]')), true)
  await key(maya, 'Escape')
  await maya.waitForSelector('[role="menu"]', { hidden: true })
  const one = await maya.touchscreen.touchStart(spot.x, spot.y)
  const two = await maya.touchscreen.touchStart(spot.x + 60, spot.y)
  await two.move(spot.x + 120, spot.y)
  await two.end()
  await one.end()
  await maya.click(tool('mark'))
  await maya.click('[data-layers-panel]')
  await none('a right click, two fingers, the bar and a column')
  await check('Mark is still on', toolOn(maya), 'mark')
  await maya.mouse.click(spot.x, spot.y)
  await typing(maya)
  await maya.keyboard.type('the pin')
  await key(maya, 'Enter')
  await closed(maya)
  await maya.click('[data-comment-pin]')
  await check('a press on a pin opens it, and leaves nothing', async () => [!!(await maya.$('[data-comment-popover], [data-mark-window]')), (await quiet.comments()).length], [true, 1])
  await key(maya, 'Escape')
})

await part('5. Escape, one thing at a time', async () => {
  await maya.waitForFunction(() => !document.querySelector('[data-comment-popover], [data-mark-window]'))
  await drag(maya, await at(maya, 60, 60, 'held'), await at(maya, 60, 100, 'held'))
  await typing(maya)
  await wait(1500)
  const next = await at(maya, 200, 60, 'held')
  await maya.mouse.move(next.x, next.y)
  await maya.mouse.down()
  await maya.mouse.move(next.x, next.y + 50, { steps: 4 })
  await key(maya, 'Escape')
  await maya.mouse.up()
  await check('the stroke under the pen goes, the tool stays', async () => [await toolOn(maya)(), (await quiet.comments()).filter((c) => c.ink).length], ['mark', 1])
  const words = await at(maya, 60, 60, 'under')
  await maya.mouse.click(words.x, words.y)
  await typing(maya)
  await maya.keyboard.type('kept')
  await maya.keyboard.type(' @')
  await maya.waitForSelector('[role="listbox"]')
  await key(maya, 'Escape')
  await check('then the list of names, the window stays', async () => [!!(await maya.$('[role="listbox"]')), await isOpen(maya)()], [false, true])
  await key(maya, 'Escape')
  await check('then the window', async () => [await isOpen(maya)(), await toolOn(maya)()], [false, 'mark'])
  await key(maya, 'Escape')
  await check('then the tool', toolOn(maya), 'select')
  await check('and what one was writing is kept', async () => (await quiet.comments()).some((c) => c.text.startsWith('kept')), true)
})

await part('6. The other doors, and the other keys', async () => {
  /* the two fingers of part 4 left the other canvas zoomed in */
  await open(maya, doors.id)
  await pickTitle(maya)
  await maya.locator(small('Comment')).click()
  await typing(maya)
  await maya.keyboard.type('From the small bar')
  await key(maya, 'Enter')
  await check('Comment in the small bar: the same window, on the thing', async () => (await doors.comments()).find((c) => c.text === 'From the small bar')?.elementId, 'title1')
  const count = (await doors.comments()).length
  await (await pickTitle(maya))!.click()
  await check('Ask AI: the line beside the thing, which it names', () => maya.$eval('[data-ask-beside-tag]', (el) => el.textContent), 'Every interview, by Monday.')
  await check('and no comment', async () => (await doors.comments()).length - count, 0)
  await key(maya, 'Escape')
  await pickTitle(maya)
  await maya.keyboard.down('Control')
  await key(maya, 'c')
  await maya.keyboard.up('Control')
  await maya.keyboard.down('Meta')
  await key(maya, 'c')
  await maya.keyboard.up('Meta')
  await check('Ctrl C and ⌘C do not take Mark', toolOn(maya), 'select')
  const pins = async () => (await maya.$$('[data-comment-pin]')).length
  const shown = await pins()
  await maya.keyboard.down('Shift')
  await key(maya, 'C')
  await maya.keyboard.up('Shift')
  await check('⇧C hides the pins and does not take Mark', async () => [shown > 0, await pins(), await toolOn(maya)()], [true, 0, 'select'])
  await maya.keyboard.down('Shift')
  await key(maya, 'C')
  await maya.keyboard.up('Shift')
  await maya.click('::-p-xpath(//*[@data-right-column]//*[@role="tab"][contains(., "Agent")])')
  await maya.click('[data-ask-field] textarea, [data-ask-field] [contenteditable]')
  await maya.keyboard.type('mc')
  await check('M and C in a field are letters', toolOn(maya), 'select')
})

await part('7. Who has it', async () => {
  const lou = await person({ name: 'Lou', email: 'lou@fieldnote.example' })
  await open(lou, loud.id)
  await check('who can comment: Select, Hand, Mark', () => lou.$$eval(`${BAR} [data-tool]`, (all) => all.map((el) => (el as HTMLElement).dataset.tool)), ['select', 'hand', 'mark'])
  await key(lou, 'c')
  await check('C takes Mark', toolOn(lou), 'mark')
  await check('its line takes the place of "You can comment here"', how(lou), FIRST)
  const title = await at(lou, 100, 70, 'landing')
  await lou.mouse.click(title.x, title.y)
  await typing(lou)
  await lou.keyboard.type('Lou clicks')
  await key(lou, 'Enter')
  await closed(lou)
  const low = await at(lou, 420, 120, 'landing')
  await drag(lou, low, { x: low.x + 60, y: low.y })
  await typing(lou)
  await check('a click and a stroke are saved', async () => (await loud.comments()).map((c) => [c.text, c.elementId ?? null, !!c.ink]).sort(), [['', null, true], ['Lou clicks', 'title1', false]])
  await call(maya, 'PATCH', `/api/canvases/${loud.id}`, { linkAccess: 'view' })
  const noor = await person({ name: 'Noor', email: 'noor@fieldnote.example' })
  for (const [who, page] of [['who can only look', noor], ['a guest', await person()]] as const) {
    await open(page, loud.id)
    const was = await toolOn(page)()
    await key(page, 'm')
    await key(page, 'c')
    const p = await at(page, 100, 70, 'landing')
    await page.mouse.click(p.x, p.y)
    await wait(500)
    await check(`${who}: no Mark, M and C do nothing, a click opens nothing`, async () => [!!(await page.$(tool('mark'))), (await toolOn(page)()) === was, await isOpen(page)()], [false, true, false])
    await page.close()
  }
})

await part('8. A phone, and 900px', async () => {
  for (const locale of ['en', 'pt-BR'])
    for (const width of [390, 320]) {
      const page = await person({ ...MAYA, width, height: 844, locale })
      await open(page, small900.id)
      await check(`${width}px, ${locale}: no Comment in the bar, Mark in its row`, () => page.$$eval(`${BAR} [data-tool]`, (all) => all.map((el) => (el as HTMLElement).dataset.tool)), ['select', 'hand', 'mark', 'frame', 'rectangle', 'circle', 'text'])
      const row = await page.$$eval(`${BAR} button`, (all) => all.filter((el) => el.checkVisibility()).map((el) => ({ says: el.getAttribute('aria-label') ?? el.textContent, right: Math.round(el.getBoundingClientRect().right) })))
      console.log(`    the row: ${row.map((r) => `${r.says} (${r.right})`).join(', ')}`)
      await page.close()
    }
  const phone = await person({ ...MAYA, width: 390, height: 844 })
  await open(phone, small900.id)
  await phone.click(tool('mark'))
  const tap = await at(phone, 420, 160, 'landing')
  const finger = await phone.touchscreen.touchStart(tap.x, tap.y)
  await finger.move(tap.x + 6, tap.y)
  await finger.end()
  await typing(phone)
  await phone.keyboard.type('Tapped')
  await key(phone, 'Enter')
  await closed(phone)
  await check('a tap, 6px long, is a click', async () => (await small900.comments()).map((c) => [c.text, !!c.ink]), [['Tapped', false]])
  const far = await at(phone, 100, 300, 'landing')
  const moves = await phone.touchscreen.touchStart(far.x, far.y)
  for (let i = 1; i < 6; i++) await moves.move(far.x + i * 10, far.y)
  await moves.end()
  await check('a finger that moves draws', async () => (await small900.comments()).filter((c) => c.ink).length, 1)
  await phone.close()
  const tablet = await person({ ...MAYA, width: 900, height: 844 })
  await open(tablet, small900.id)
  await (await pickTitle(tablet))!.click()
  await check('900px, Ask AI: Ask opens with the cursor in its field, and no line', async () => [await tablet.evaluate(() => !!document.activeElement?.closest('[data-ask-field]')), !!(await tablet.$('[data-ask-beside-tag]'))], [true, false])
  await check('the thing is still picked, and no comment', async () => [(await tablet.$$('[data-element-outline]')).length > 0, (await small900.comments()).length], [true, 2])
  await tablet.close()
})

await part('9. The tip of the pencil', async () => {
  for (const density of [1, 2]) {
    const page = await person({ ...MAYA, density })
    const board = await canvas()
    await open(page, board.id)
    await key(page, 'm')
    /* just inside a corner of the button, then just outside the opposite one, which no pin covers */
    const zoom = (await at(page, 1, 0)).x - (await at(page, 0, 0)).x
    const [corner, other] = [await at(page, 40, 140, 'landing'), await at(page, 160, 180, 'landing')]
    const [inside, outside] = [{ x: Math.ceil(corner.x) + 1, y: Math.ceil(corner.y) + 1 }, { x: Math.ceil(other.x) + 2, y: Math.ceil(other.y) + 2 }]
    for (const [words, p] of [['in', inside], ['out', outside]] as const) {
      await page.mouse.click(p.x, p.y)
      await typing(page)
      await page.keyboard.type(words)
      await key(page, 'Enter')
      await closed(page)
    }
    await check(`${density}x: 1px inside a corner is the button, 2px outside is the frame, and the point is the one pressed`, async () => {
      const all = await board.comments()
      const read = (words: string, p: Point) => {
        const c = all.find((c) => c.text === words)!
        return [c.elementId ?? null, Math.abs(40 + (p.x - corner.x) / zoom - c.x) < 1 && Math.abs(140 + (p.y - corner.y) / zoom - c.y) < 1]
      }
      return [read('in', inside), read('out', outside)]
    }, [['door01', true], [null, true]])
    await page.close()
  }
})

await check('no error in any page', async () => errors, [])
await browser.close()
console.log(bad ? `\n${bad} NO` : '\nall right')
process.exit(bad ? 1 : 0)
CHECK
node_modules/.bin/tsx .playwright-mcp/DIA-142/check.mts
FIN_DU_MORCEAU
echo "######## 4. Write the script and run it"
demarrer
( time timeout 1200 bash trial/1-write-the-script-and-run-it.sh ) 2>&1 | tee trial-out/1-write-the-script-and-run-it.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-write-the-script-and-run-it.log
arreter
cat > trial/2-the-pictures-again.sh <<'FIN_DU_MORCEAU'
cat > .playwright-mcp/DIA-142/shots.mts <<'SHOTS'
/* Throwaway. The two pictures of the pull request, on the demo's own Landing. Demo data only.
   A picture of a browser has no pointer: the drawing of `cursor-mark` is laid at the point where the pointer is, by its tip. */
import puppeteer, { type Page } from 'puppeteer-core'

const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const OUT = process.env.OUT ?? '.playwright-mcp/DIA-142/'
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH, headless: true, args: ['--no-sandbox'] })
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
type Any = Record<string, any>
const call = (page: Page, method: string, url: string, data?: object): Promise<any> =>
  page.evaluate(
    async (m, u, d) => {
      const res = await fetch(u, { method: m, headers: { 'content-type': 'application/json' }, ...(d ? { body: JSON.stringify(d) } : {}) })
      if (!res.ok) throw new Error(`${m} ${u}: ${res.status}`)
      return res.json()
    },
    ...([method, url, data] as [string, string, object]),
  )
let link = ''
for (const theme of ['light', 'dark']) {
  const page = await (await browser.createBrowserContext()).newPage()
  page.setDefaultTimeout(10_000)
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.setViewport({ width: 1440, height: 900 })
  await page.goto(WEB, { timeout: 90_000 })
  await page.evaluate((theme) => {
    localStorage.setItem('doop-locale', 'en')
    localStorage.setItem('doop-theme', theme)
    localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  }, theme)
  await call(page, 'POST', '/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' })
  if (!link) {
    const app = ((await call(page, 'GET', '/api/canvases')) as Any[]).find((c) => c.name.includes('Web app'))!
    const hero = ((await call(page, 'GET', `/api/canvases/${app.id}`)).frames as Any[]).find((f) => f.name.startsWith('Landing'))!
    const html = hero.html ?? (await call(page, 'GET', `/api/frames/${hero.id}`)).html
    const { id } = await call(page, 'POST', '/api/canvases', { name: 'Marketing site' })
    await call(page, 'POST', `/api/canvases/${id}/frames`, { name: 'Landing Hero', x: 0, y: 0, width: 1440, height: 900, html })
    link = `${WEB}/c/${id}`
  }
  await page.goto(link)
  const surface = (await page.waitForSelector('[data-frame-surface] iframe'))!
  await wait(2500)
  await page.keyboard.press('m')
  const box = (await surface.boundingBox())!
  const doc = (await surface.contentFrame())!
  const title = await doc.$eval('h1', (el) => {
    const { x, y, width, height } = el.getBoundingClientRect()
    return { x, y, width, height }
  })
  const zoom = box.width / 1440
  const [x, y] = [box.x + (title.x + title.width * 0.75) * zoom, box.y + (title.y + title.height * 0.8) * zoom].map(Math.round) as [number, number]
  await page.mouse.move(x - 40, y - 20)
  await wait(200)
  await page.mouse.move(x, y, { steps: 4 })
  await page.waitForSelector('[data-hover-outline]')
  await wait(600)
  const cursor = await page.evaluate((x, y) => getComputedStyle(document.elementFromPoint(x, y)!).cursor, x, y)
  const [, svg, tipX, tipY] = /url\("(.*)"\) (\d+) (\d+)/.exec(cursor)!
  await page.evaluate(
    (svg, left, top) => {
      const drawn = Object.assign(new Image(), { src: svg })
      drawn.style.cssText = `position:fixed;left:${left}px;top:${top}px;z-index:99999;pointer-events:none`
      document.body.append(drawn)
      return drawn.decode()
    },
    svg!, x - Number(tipX), y - Number(tipY),
  )
  await page.screenshot({ path: `${OUT}pencil-over-a-title-1440-${theme}.png` as `${string}.png` })
  console.log(`${theme}: the pencil at ${x}, ${y}, "${await page.$eval('[data-tool-line]', (el) => el.textContent)}"`)
  await page.close()
}
await browser.close()
SHOTS
node_modules/.bin/tsx .playwright-mcp/DIA-142/shots.mts
FIN_DU_MORCEAU
echo "######## 5. The pictures again"
demarrer
( time timeout 1200 bash trial/2-the-pictures-again.sh ) 2>&1 | tee trial-out/2-the-pictures-again.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/2-the-pictures-again.log
arreter
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
