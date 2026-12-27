set +e
mkdir -p trial-out
bun install --frozen-lockfile
export CHROME_PATH="${CHROME_PATH:-$(./node_modules/.bin/browsers install "chrome@$(cat .chrome-version)" --path "$HOME/.cache/doop-chrome" | sed 's/^[^ ]* //' | tail -1)}"
"$CHROME_PATH" --version

export DEMO_API_PORT=4566
export DEMO_WEB_PORT=4466

demarrer() {
  set -a
export DEMO_API_PORT=4566 DEMO_WEB_PORT=4466
node_modules/.bin/tsx scripts/seed-demo.ts > /tmp/dia166-demo.log 2>&1 &
DEMO_PID=$!
for i in $(seq 1 60); do grep -q 'demo ready' /tmp/dia166-demo.log && break; sleep 2; done; tail -1 /tmp/dia166-demo.log

  set +a
}
arreter() { pkill -f seed-demo; sleep 1; pkill -9 -f 'seed-demo|vite|server/index' ; sleep 1; }
cat > trial/1-write-the-script-and-run-it.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-166
cat > .playwright-mcp/DIA-166/check.mts <<'CHECK'
/* Throwaway. Several things in one comment: real pages, a real pointer and keys, the real server. Demo data only.
   Prints ok or NO for each gesture. */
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
  const until = Date.now() + 8000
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
const put = (x: number, y: number, w: number, h: number) => `position:absolute;box-sizing:border-box;margin:0;left:${x}px;top:${y}px;width:${w}px;height:${h}px`
const LANDING = `<body style="margin:0;background:#f7f4ec;font:16px/20px Arial">
<h1 style="${put(40, 40, 300, 60)}">Every interview, by Monday.</h1>
<button style="${put(40, 140, 120, 40)}">Start free</button>
<button style="${put(200, 140, 120, 40)}">See a demo</button>
<div style="${put(40, 220, 300, 140)};background:#fff"><h2 style="${put(20, 20, 200, 30)};font-size:20px">Priya</h2></div></body>`
const rows = Array.from({ length: 14 }, (_, i) => `<button style="${put(20, 10 + 27 * i, 100, 20)}">B${i}</button>`)
const FRAMES: Record<string, Any> = {
  landing: { name: 'Landing Hero', x: 0, y: 0, width: 600, height: 400, html: LANDING },
  many: { name: 'Many', x: 660, y: 0, width: 300, height: 400, html: `<body style="margin:0;background:#fff">${rows.join('')}</body>` },
}
async function canvas() {
  const { id } = await call(maya, 'POST', '/api/canvases', { name: 'DIA-166' })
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
  const html = async (name: string): Promise<string> => (await call(maya, 'GET', `/api/canvases/${id}`)).frames.find((f: Any) => f.id === ids[name]).html
  /** The things of the comment that has these words, by what is written on each. */
  const named = async (words: string) => (await comments()).find((c) => c.text === words)?.targets?.map((t: Any) => t.text ?? t.tag)
  return { id, ids, comments, html, named }
}
type Board = Awaited<ReturnType<typeof canvas>>

/* ---- what is on the screen ---- */
const WINDOW = '[data-mark-window]'
const LINES = '[data-about-line]'
const PIN = '[data-comment-pin], [data-click-pin], [data-drawn-pin]'
const open = async (page: Page, { id }: Board) => {
  await page.goto(`${WEB}/c/${id}`)
  for (let left = 4; ; left--) {
    const doc = (await (await page.waitForSelector('[data-frame-surface] iframe[title="Landing Hero"]', { timeout: 30_000 }))!.contentFrame())!
    const isThere = await doc.waitForSelector('h2', { timeout: 8_000 }).catch((err: Error) => {
      if (!left) throw err
    })
    if (isThere) break
    await wait(300)
  }
  await wait(1000)
}
const at = (page: Page, x: number, y: number, name = 'landing'): Promise<Point> =>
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
/** The boxes of these elements on the canvas, whole numbers, from the top. */
const boxes = async (page: Page, selector: string) => {
  const [zero, far] = [await at(page, 0, 0), await at(page, 100, 0)]
  const zoom = (far.x - zero.x) / 100
  const all = await page.$$eval(selector, (found) => found.map((el) => el.getBoundingClientRect().toJSON() as DOMRect))
  return all
    .map((b) => [(b.x - zero.x) / zoom, (b.y - zero.y) / zoom, b.width / zoom, b.height / zoom].map(Math.round))
    .sort((a, b) => a[1]! - b[1]! || a[0]! - b[0]!)
}
const lines = (page: Page) => () => boxes(page, LINES)
/** The point of the canvas under the middle of the only pin. */
const pin = (page: Page) => async () => {
  const [zero, far] = [await at(page, 0, 0), await at(page, 100, 0)]
  const zoom = (far.x - zero.x) / 100
  return page.$$eval(PIN, (all) => all.map((el) => el.getBoundingClientRect().toJSON() as DOMRect)).then((all) => all.map((b) => [Math.round((b.x + b.width / 2 - zero.x) / zoom), Math.round((b.y + b.height / 2 - zero.y) / zoom)]))
}
/** The same, on the point when it is 3px away at most: a click and a pin are on whole pixels of the screen. */
const near = (page: Page, x: number, y: number) => async () => (await pin(page)()).map((p) => (Math.abs(p[0]! - x) <= 3 && Math.abs(p[1]! - y) <= 3 ? [x, y] : p))
const head = (page: Page) => () => page.$eval(`${WINDOW} [data-thing-line]`, (el) => [...el.children].map((one) => one.textContent).join(' / '))
const foot = (page: Page) => () => page.$eval('#mark-window-foot', (el) => (el as HTMLElement).innerText.trim())
const typing = (page: Page) => page.waitForFunction((w) => !!document.activeElement?.closest(w), {}, WINDOW)
const closed = (page: Page) => page.waitForSelector(WINDOW, { hidden: true })
const key = async (page: Page, name: KeyInput) => (await page.keyboard.press(name), await wait(40))
const click = async (page: Page, p: Point) => (await page.mouse.click(p.x, p.y), await typing(page))
const shift = async (page: Page, p: Point) => {
  await page.keyboard.down('Shift')
  await page.mouse.click(p.x, p.y)
  await page.keyboard.up('Shift')
  await wait(60)
}
const drag = async (page: Page, from: Point, to: Point) => {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps: 6 })
  await page.mouse.up()
}
const TITLE = [40, 40, 300, 60]
const START = [40, 140, 120, 40]
const DEMO = [200, 140, 120, 40]
const CARD = [40, 220, 300, 140]
const NAME = [60, 240, 200, 30]

const [noah, bia] = [await person({ name: 'Noah', email: `noah${Date.now()}@fieldnote.example` }), await person({ ...MAYA, locale: 'pt-BR' })]
const boards = { click: await canvas(), stroke: await canvas(), twelve: await canvas(), words: await canvas(), phone: await canvas() }

/** One part of the list. One that stops is a NO, and the next one still runs. */
async function part(title: string, run: () => Promise<void>) {
  console.log(title)
  await run().catch((error) => {
    bad++
    console.log(`NO  it stopped: ${String(error).split('\n')[0]}`)
  })
}

await part('1. after a click', async () => {
  const board = boards.click
  await Promise.all([open(maya, board), open(noah, board)])
  await key(maya, 'm')
  await shift(maya, await at(maya, 60, 150))
  await typing(maya)
  await check('Shift and a click with no window is a plain click', lines(maya), [START])
  await shift(maya, await at(maya, 310, 170))
  await check('a second button: a line round each', lines(maya), [START, DEMO])
  await check('the window counts them', head(maya), '2 buttons / one comment for both')
  await check('its pin is at the last one', near(maya, 310, 170), [[310, 170]])
  await check('the window is back in sight', () => maya.$eval(WINDOW, (el) => getComputedStyle(el).opacity), '1')
  await check('nothing is on the server before a word', async () => (await board.comments()).length, 0)
  await check('the keyboard is still in the window', () => maya.evaluate((w) => !!document.activeElement?.closest(w), WINDOW), true)
  await maya.keyboard.type('Same size')
  await check('the first word takes both', () => board.named('Same size'), ['Start free', 'See a demo'])
  await check('the window says that they are saved', foot(maya), 'Saved')
  await shift(maya, await at(maya, 300, 90))
  await check('one more, once saved: three lines', lines(maya), [TITLE, START, DEMO])
  await check('three of two kinds', head(maya), '3 things / one comment for all')
  await check('on the server too', () => board.named('Same size'), ['Start free', 'See a demo', 'Every interview, by Monday.'])
  await check('somebody else sees the pin move, with no reload', near(noah, 300, 90), [[300, 90]])
  await shift(maya, await at(maya, 300, 90))
  await check('Shift and a click on the same point again takes it out', () => board.named('Same size'), ['Start free', 'See a demo'])
  await check('the pin goes back, for somebody else too', near(noah, 310, 170), [[310, 170]])
  await shift(maya, await at(maya, 310, 170))
  await shift(maya, await at(maya, 60, 150))
  await check('the last one stays', () => board.named('Same size'), ['Start free'])
  await check('with its own name', head(maya), 'Start free / button')
  await check('each of the three has its id in the frame, also what was taken out', async () => (await board.html('landing')).match(/data-doop-id/g)?.length, 3)
  await check('it is one comment', async () => (await board.comments()).length, 1)
})

await part('2. a plain click', async () => {
  const board = boards.click
  await shift(maya, await at(maya, 70, 20, 'many'))
  await check('on another frame: another comment', lines(maya), [[680, 10, 100, 20]])
  await maya.keyboard.type('Other frame')
  await check('on that frame alone', () => board.named('Other frame'), ['B0'])
  await shift(maya, await at(maya, 300, 460))
  await maya.waitForFunction((w) => document.querySelector<HTMLTextAreaElement>(`${w} textarea`)?.value === '', {}, WINDOW)
  await maya.keyboard.type('Canvas')
  await check('on the canvas: a comment on no frame', async () => (await board.comments()).filter((c) => c.text === 'Canvas').map((c) => c.frameId ?? null), [null])
  await key(maya, 'Enter')
  await closed(maya)
  await check('the first one was left alone', () => board.named('Same size'), ['Start free'])
  await click(maya, await at(maya, 310, 170))
  await shift(maya, await at(maya, 300, 90))
  await key(maya, 'Escape')
  await closed(maya)
  await wait(1500)
  await check('two things and no word leave nothing', async () => (await board.comments()).length, 3)
  await check('no pin either', async () => (await maya.$$(PIN)).length, 3)
})

await part('3. after a stroke', async () => {
  const board = boards.stroke
  await Promise.all([open(maya, board), open(noah, board)])
  await key(maya, 'm')
  await drag(maya, await at(maya, 35, 160), await at(maya, 165, 160))
  await typing(maya)
  await check('a drawing on a button', async () => (await board.comments()).map((c) => [c.ink.strokes.length, c.targets.length]), [[1, 1]])
  const before = await pin(noah)()
  const saved = Date.now()
  await shift(maya, await at(maya, 310, 170))
  await check('one more is saved at once, with no word', () => board.named(''), ['Start free', 'See a demo'])
  console.log(`    ${Date.now() - saved} ms after the click`)
  await check('each has its id', async () => (await board.comments())[0]!.targets.map((t: Any) => !!t.elementId), [true, true])
  await check('a line round each', lines(maya), [START, DEMO])
  await check('the pin stays at the ink', async () => JSON.stringify(await pin(noah)()) === JSON.stringify(before) && before.length === 1, true)
  await check('the ink stays', async () => (await board.comments())[0]!.ink.strokes.length, 1)
  await shift(maya, await at(maya, 60, 150))
  await check('what was drawn on can go too, not the last', () => board.named(''), ['See a demo'])
  const [{ id }] = (await board.comments()) as [Any]
  const send = (page: Page) => page.evaluate(async (id) => { const r = await fetch(`/api/comments/${id}/mark`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ targets: [], done: false }) }); return [r.status, (await r.json()).lock ?? null] }, id)
  await check('somebody else is refused', () => send(noah), [403, 'author'])
  await call(noah, 'POST', `/api/comments/${id}/replies`, { text: 'Agreed' })
  await check('once somebody answered, its author is too', () => send(maya), [409, 'answered'])
  await wait(500)
  await shift(maya, await at(maya, 60, 150))
  await wait(1000)
  await check('and Shift and a click changes nothing', () => board.named(''), ['See a demo'])
})

await part('4. twelve', async () => {
  const board = boards.twelve
  await open(maya, board)
  await key(maya, 'm')
  const row = (i: number) => at(maya, 70, 20 + 27 * i, 'many')
  await click(maya, await row(0))
  await maya.keyboard.type('All of them')
  for (let i = 1; i < 12; i++) await shift(maya, await row(i))
  await check('twelve lines', async () => (await maya.$$(LINES)).length, 12)
  await check('the window counts twelve', head(maya), '12 buttons / one comment for all')
  await shift(maya, await row(12))
  await check('a thirteenth: the foot says why', foot(maya), 'Twelve things at most.')
  await check('and it is not added', async () => (await board.named('All of them'))?.length, 12)
  await maya.setOfflineMode(true)
  await shift(maya, await row(11))
  await check('without a network one is still taken out', async () => (await maya.$$(LINES)).length, 11)
  await check('and it waits here', foot(maya), 'Saved on this computer')
  await maya.setOfflineMode(false)
  await maya.reload()
  await check('a reload loses nothing: eleven on the server', async () => (await board.named('All of them'))?.length, 11)
  await check('in one comment', async () => (await board.comments()).length, 1)
})

await part('5. what counts as one thing, and the words in Portuguese', async () => {
  const board = boards.words
  await open(bia, board)
  await key(bia, 'm')
  await click(bia, await at(bia, 60, 150))
  await shift(bia, await at(bia, 310, 170))
  await check('two buttons', head(bia), '2 botões / um comentário para os dois')
  await key(bia, 'Escape')
  await closed(bia)
  await click(bia, await at(bia, 320, 340))
  await check('a card', lines(bia), [CARD])
  await shift(bia, await at(bia, 100, 255))
  await check('the card and the title in it are two', lines(bia), [CARD, NAME])
  await check('of two kinds', head(bia), '2 itens / um comentário para os dois')
  await shift(bia, await at(bia, 500, 300))
  await check('the ground of the frame is one more', head(bia), '3 itens / um comentário para todos')
  await check('with the line of a whole frame', async () => (await lines(bia)())[0], [0, 0, 600, 400])
  await key(bia, 'Escape')
})

await part('6. at 900px', async () => {
  const board = boards.phone
  const page = await person({ ...MAYA, width: 900 })
  await open(page, board)
  await key(page, 'm')
  await click(page, await at(page, 60, 150))
  await shift(page, await at(page, 310, 170))
  await check('the same gesture', lines(page), [START, DEMO])
  await page.keyboard.type('Small')
  await check('one comment on two', () => board.named('Small'), ['Start free', 'See a demo'])
})

await part('7. what an agent reads', async () => {
  const board = boards.phone
  const made = await call(maya, 'POST', '/api/agent-keys', { name: 'DIA-166 check' })
  const secret = [...JSON.stringify(made).matchAll(/dpk_[\w-]+/g)].map((m) => m[0]).sort((x, y) => y.length - x.length)[0]!
  const ask = async (name: string, more: object = {}) => {
    const res = await fetch(`${API}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${secret}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: { canvas_id: board.id, ...more } } }),
    })
    const said = await res.text()
    const line = said.startsWith('{') ? said : said.split('\n').find((l) => l.startsWith('data:'))!.slice(5)
    return (JSON.parse(line).result.content as Any[]).flatMap((c) => (c.type === 'text' ? [c.text as string] : []))
  }
  await check('get_comments: each thing, by its id and its words', async () => {
    const [answer] = await ask('get_comments')
    return JSON.parse(answer!)[0].things.map((t: Any) => [!!t.elementId, t.text])
  }, [[true, 'Start free'], [true, 'See a demo']])
  await check('get_review: the same words, then each with its code', async () => {
    const words = (await ask('get_review', { include_images: false }))[1]!
    return ['2 buttons, Landing Hero', 'one comment for both', 'a. Start free', 'b. See a demo', '>Start free</button>', '>See a demo</button>'].filter((one) => !words.includes(one))
  }, [])
})

await check('no page had an error', async () => errors, [])
await browser.close()
console.log(bad ? `${bad} NO` : 'all right')
process.exit(bad ? 1 : 0)
CHECK
node_modules/.bin/tsx .playwright-mcp/DIA-166/check.mts
FIN_DU_MORCEAU
echo "######## 4. Write the script and run it"
demarrer
( time timeout 1200 bash trial/1-write-the-script-and-run-it.sh ) 2>&1 | tee trial-out/1-write-the-script-and-run-it.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-write-the-script-and-run-it.log
arreter
cat > trial/2-the-picture-again.sh <<'FIN_DU_MORCEAU'
cat > .playwright-mcp/DIA-166/shots.mts <<'SHOTS'
/* Throwaway. The picture of the pull request, two buttons in one comment, on the demo's own Landing. Demo data only. */
import puppeteer, { type Page } from 'puppeteer-core'

const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const OUT = process.env.OUT ?? '.playwright-mcp/DIA-166/'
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
for (const theme of ['light']) {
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
  const zoom = box.width / 1440
  /* the two buttons that stand side by side, under the title */
  const pair = await doc.evaluate(() => {
    const top = document.querySelector('h1')!.getBoundingClientRect().bottom
    const all = [...document.querySelectorAll<HTMLElement>('a, button')].map((el) => ({ el, box: el.getBoundingClientRect() }))
    const under = all.filter(({ box }) => box.top > top && box.height > 24)
    const first = under[0]!
    const second = under.find((one) => one !== first && Math.abs(one.box.top - first.box.top) < 12)!
    return [first, second].map(({ el, box }) => ({ words: el.innerText, x: box.x + box.width / 2, y: box.y + box.height * 0.8, right: box.right }))
  })
  const [first, second] = pair as [(typeof pair)[0], (typeof pair)[0]]
  await page.mouse.click(box.x + first.x * zoom, box.y + first.y * zoom)
  await page.waitForFunction(() => !!document.activeElement?.closest('[data-mark-window]'))
  await page.keyboard.down('Shift')
  await page.mouse.click(box.x + (second.right - 8) * zoom, box.y + second.y * zoom)
  await page.keyboard.up('Shift')
  await page.waitForFunction(() => document.querySelectorAll('[data-about-line="thing"]').length === 2)
  await page.keyboard.type('Same height')
  await page.waitForFunction(() => document.querySelector('[data-mark-window]')?.textContent?.includes('Saved'))
  await page.mouse.move(330, 600)
  await wait(900)
  await page.screenshot({ path: `${OUT}two-buttons-1440-${theme}.png` as `${string}.png` })
  console.log(`${theme}: ${pair.map(({ words }) => words).join(' and ')}, "${await page.$eval('[data-thing-line]', (el) => (el as HTMLElement).innerText.replace(/\s+/g, ' '))}"`)
  await page.close()
}
await browser.close()
SHOTS
node_modules/.bin/tsx .playwright-mcp/DIA-166/shots.mts
FIN_DU_MORCEAU
echo "######## 5. The picture again"
demarrer
( time timeout 1200 bash trial/2-the-picture-again.sh ) 2>&1 | tee trial-out/2-the-picture-again.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/2-the-picture-again.log
arreter
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
