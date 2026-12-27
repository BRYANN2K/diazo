set +e
mkdir -p trial-out
bun install --frozen-lockfile
export CHROME_PATH="${CHROME_PATH:-$(./node_modules/.bin/browsers install "chrome@$(cat .chrome-version)" --path "$HOME/.cache/doop-chrome" | sed 's/^[^ ]* //' | tail -1)}"
"$CHROME_PATH" --version

export DEMO_API_PORT=4552
export DEMO_WEB_PORT=4452

demarrer() {
  set -a
export DEMO_API_PORT=4552 DEMO_WEB_PORT=4452
node_modules/.bin/tsx scripts/seed-demo.ts > /tmp/demo.log 2>&1 &
until grep -q 'demo ready' /tmp/dia152-demo.log; do kill -0 $DEMO_PID || break; sleep 1; done
for i in $(seq 1 90); do grep -q 'demo ready' /tmp/demo.log && break; sleep 2; done; tail -1 /tmp/demo.log

  set +a
}
arreter() { pkill -f seed-demo; sleep 1; pkill -9 -f 'seed-demo|vite|server/index' ; sleep 1; }
cat > trial/1-write-the-script-and-run-it.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-152
cat > .playwright-mcp/DIA-152/check.mts <<'CHECK'
/* Throwaway. DIA-152 on the demo: real pages, real pointer and keys, the real server, and an
   agent over MCP. Demo data only. Prints ok or NO for each thing it reads. */
import { existsSync } from 'node:fs'
import puppeteer, { type Page } from 'puppeteer-core'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'

const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const API = `http://localhost:${process.env.DEMO_API_PORT ?? 4410}`
const CHROME = process.env.CHROME_PATH
if (!CHROME || !existsSync(CHROME)) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control'
type Any = Record<string, any>
let bad = 0

/** Read until it is what it should be, for eight seconds at most. */
async function check(what: string, read: () => Promise<unknown>, wanted: unknown) {
  const until = Date.now() + 8000
  let got: unknown
  let right = false
  while (!right) {
    got = await read().catch((error) => String(error).split('\n')[0])
    right = JSON.stringify(got) === JSON.stringify(wanted)
    if (Date.now() > until) break
    if (!right) await new Promise((done) => setTimeout(done, 100))
  }
  if (!right) bad++
  console.log(`${right ? 'ok ' : 'NO '} ${what}: ${JSON.stringify(got)}${right ? '' : `, not ${JSON.stringify(wanted)}`}`)
}

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
const page = await browser.newPage()
page.setDefaultTimeout(10_000)
await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
await page.setViewport({ width: 1440, height: 900 })
await page.goto(WEB)
await page.evaluate(() => {
  localStorage.setItem('doop-locale', 'en')
  localStorage.setItem('doop:onboarding', '{"dismissed":true}')
})
const call = (method: string, url: string, data?: object): Promise<Any> =>
  page.evaluate(
    async (m, u, d) => {
      const res = await fetch(u, {
        method: m,
        headers: { 'content-type': 'application/json' },
        ...(d ? { body: JSON.stringify(d) } : {}),
      })
      if (!res.ok) throw new Error(`${m} ${u}: ${res.status}`)
      return res.json()
    },
    method,
    url,
    data,
  )
await call('POST', '/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' })

/* ---- the canvas, and an agent of Maya ---- */
const at = (top: number) => `style="position:absolute;margin:0;left:40px;top:${top}px;width:240px;height:40px"`
const TITLE = `<h1 ${at(30)}>Interviews</h1>`
const BUTTON = `<button ${at(120)}>Start free</button>`
const NOTE = `<p ${at(210)}>Notes in one place</p>`
const html = (...things: string[]) =>
  `<!doctype html><html><head></head><body style="margin:0;background:#fff;font:18px/40px Arial">${things.join('')}</body></html>`
const canvas = await call('POST', '/api/canvases', { name: 'A thing that left' })
const frame = await call('POST', `/api/canvases/${canvas.id}/frames`, {
  ...{ name: 'Home', x: 0, y: 0, width: 600, height: 400, html: html(TITLE, BUTTON, NOTE) },
})
const { secret } = await call('POST', '/api/agent-keys', { name: 'Check' })
const agent = new Client({ name: 'check', version: '1.0.0' })
await agent.connect(
  new StreamableHTTPClientTransport(new URL('/mcp', API), {
    requestInit: { headers: { Authorization: `Bearer ${secret}` } },
  }),
)
async function tool(name: string, args: object): Promise<string> {
  const result = (await agent.callTool({ name, arguments: { agent_name: 'Checker', ...args } })) as Any
  const words = result.content.map((one: Any) => one.text ?? '').join('\n')
  if (result.isError) throw new Error(words)
  return words
}
const comments = async (): Promise<Any[]> => {
  const said = await tool('get_comments', { canvas_id: canvas.id })
  const read = JSON.parse(said.slice(said.search(/[[{]/)))
  return ((read.comments ?? read) as Any[]).filter((c) => !c.parentId)
}
const one = async (text: string) => (await comments()).find((c) => c.text === text) ?? {}
/** What wears the id of a comment in the page the server has. */
const wears = async (text: string) => {
  const { elementId } = await one(text)
  const now = JSON.parse((await tool('get_frame', { frame_id: frame.id })).replace(/^[^{]*/, '')) as Any
  const page = String(now.html ?? now.frame?.html)
  return new RegExp(`data-doop-id="${elementId}"[^>]*>([^<]*)`).exec(page)?.[1] ?? null
}

/* ---- what one does ---- */
const spot = (x: number, y: number) =>
  page.evaluate(
    (x, y) => {
      const box = document.querySelector('[data-frame-surface]')!.getBoundingClientRect()
      return { x: box.x + (x * box.width) / 600, y: box.y + (y * box.height) / 400 }
    },
    x,
    y,
  )
const click = async (x: number, y: number) => {
  const to = await spot(x, y)
  await page.mouse.click(to.x, to.y)
}
const standsStill = async (selector: string) => {
  let last = ''
  for (let i = 0; i < 100; i++) {
    const now = JSON.stringify(await (await page.waitForSelector(selector))!.boundingBox())
    if (now === last) return
    last = now
    await new Promise((done) => setTimeout(done, 60))
  }
}
const LIST = '[data-ask-view="comments"]'
/** The line of each comment in the list, by its words. */
const lines = () =>
  page.$$eval(`${LIST} [data-gone-thing]`, (all) =>
    all.map((el) => {
      const row = el.parentElement!.querySelector('[role="button"]') as HTMLElement
      const said = [...el.querySelector('span')!.children].map((part) => part.textContent).join('')
      return `${/Title|Button|Note/.exec(row.innerText)?.[0]}: ${said}`
    }),
  )
const pinFrom = async (words: string, x: number, y: number) => {
  const pin = (await (await page.waitForSelector(`[data-comment-pin][aria-label*="${words}"]`))!.boundingBox())!
  const to = await spot(x, y)
  return Math.hypot(pin.x + pin.width / 2 - to.x, pin.y + pin.height / 2 - to.y) < 3
}
const how = () => page.$eval('[data-tool-line]', (el) => (el as HTMLElement).innerText.replace(/\s+/g, ' ')).catch(() => null)
const tools = () => page.$eval('[data-editor-bar] [data-tool][aria-pressed="true"]', (el) => el.getAttribute('data-tool'))

await page.goto(`${WEB}/c/${canvas.id}`)
await page.waitForSelector('[data-frame-surface] iframe')
await standsStill('[data-frame-surface]')
for (const [words, y] of [['Title', 50], ['Button', 140], ['Note', 230]] as const) {
  await page.keyboard.press('m')
  await click(200, y)
  await page.waitForSelector('[data-mark-window] textarea')
  await page.keyboard.type(words)
  await check(`0. "${words}" is saved`, async () => (await one(words)).text, words)
  await page.keyboard.press('Escape')
  await page.waitForSelector('[data-mark-window]', { hidden: true })
}
await page.keyboard.press('v')
await page.locator('[data-head-comments]').click()
await page.waitForSelector(LIST)
const ids = async () => Object.fromEntries((await comments()).map((c) => [c.text, c.elementId]))
const before = await ids()
console.log('    ids before', JSON.stringify(before))

/* ---- 1. an agent writes the page whole, with none of its ids ---- */
await tool('set_frame_html', { frame_id: frame.id, html: html(NOTE, TITLE, BUTTON, '<i>New</i>') })
await check('1. the ids of the comments are the same', ids, before)
console.log('    ids after ', JSON.stringify(await ids()))
await check('1. "Title" is on the title', () => wears('Title'), 'Interviews')
await check('1. "Button" is on the button', () => wears('Button'), 'Start free')
await check('1. "Note" is on the note', () => wears('Note'), 'Notes in one place')
await check('1. no comment says that its thing left', lines, [])

/* ---- 2. somebody deletes the button, and takes it back ---- */
const frames = await page.$('[data-frame-surface] iframe')
await page.waitForFunction(() => !!document.querySelector('[data-layers-panel] [role="treeitem"]'))
await check('2. the frame shows the new page', async () => (await (await frames!.contentFrame())!.$('i')) !== null, true)
await page.keyboard.press('Escape')
await click(500, 350)
await page.keyboard.press('Enter')
const row = '::-p-xpath(//*[@role="treeitem"][contains(., "Start free")])'
if (!(await page.$(row))) await page.locator('[data-layers-panel] [role="treeitem"] button').click()
await page.locator(row).click()
await page.keyboard.press('Backspace')
await check('2. the button is not in the page', () => wears('Button'), null)
await page.locator('[data-head-comments]').click()
await page.waitForSelector(LIST)
await check('2. the list says it', lines, ['Button: Start free, not here any more'])
await check('2. the pin stays where one had clicked', () => pinFrom('Button', 200, 140), true)
await check('2. get_comments says it', async () => (await one('Button')).thing ?? null, 'not on the page any more')
await check('2. with the HTML it had', async () => /Start free/.test((await one('Button')).snippet), true)
await page.keyboard.down(MOD)
await page.keyboard.press('z')
await page.keyboard.up(MOD)
await check('2. after ⌘Z the button is back, with its id', () => wears('Button'), 'Start free')
await check('2. and the line went by itself', lines, [])

/* ---- 3. point at it again ---- */
await tool('set_frame_html', { frame_id: frame.id, html: html(NOTE, TITLE) })
await check('3. an agent took the button away', lines, ['Button: Start free, not here any more'])
const again = `${LIST} [data-gone-thing] button`
const told = 'Click the thing this comment is about. Esc leaves it as it is.'
await page.locator(again).click()
await check('3. the line above the bar says how', async () => (await how())?.includes(told), true)
await check('3. the pencil is taken', tools, 'mark')
await page.keyboard.press('Escape')
await check('3. Esc gives back the tool', tools, 'select')
await check('3. Esc leaves the comment', lines, ['Button: Start free, not here any more'])
await page.locator(again).click()
await check('3. again', async () => (await how())?.includes(told), true)
await standsStill('[data-frame-surface]')
await click(500, 350)
await check('3. a click on nothing leaves it', async () => (await one('Button')).elementId, before.Button)
await click(200, 50)
await check('3. a click on the title puts it there', () => wears('Button'), 'Interviews')
await check('3. the line is gone', lines, [])
await check('3. the tool is back', tools, 'select')
await check('3. there are three comments still', async () => (await comments()).length, 3)
await check('3. of the same author', async () => (await one('Button')).from, 'Maya Lindqvist')

console.log(bad ? `${bad} NO` : 'all ok')
await agent.close()
await browser.close()
process.exit(bad ? 1 : 0)
CHECK
node_modules/.bin/tsx .playwright-mcp/DIA-152/check.mts
FIN_DU_MORCEAU
echo "######## 4. Write the script and run it"
demarrer
( time timeout 1200 bash trial/1-write-the-script-and-run-it.sh ) 2>&1 | tee trial-out/1-write-the-script-and-run-it.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-write-the-script-and-run-it.log
arreter
cat > trial/2-the-picture.sh <<'FIN_DU_MORCEAU'
cat > .playwright-mcp/DIA-152/shots.mts <<'SHOTS'
/* Throwaway. The picture of the pull request, on the demo: the list with a comment whose
   thing left, and its pin on the page. Demo data only. */
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'
const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const OUT = fileURLToPath(new URL('./', import.meta.url))
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH, headless: true, args: ['--no-sandbox'] })
const page = await browser.newPage()
page.setDefaultTimeout(15_000)
await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
await page.setViewport({ width: 1440, height: 900 })
await page.goto(WEB)
const { id, frameId } = await page.evaluate(async () => {
  localStorage.setItem('doop-locale', 'en')
  localStorage.setItem('doop-theme', 'light')
  localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  const send = async (method: string, url: string, body?: object) =>
    (await fetch(url, { method, headers: { 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })).json()
  await send('POST', '/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' })
  const [app] = (await send('GET', '/api/canvases')).filter((c: { name: string }) => c.name.startsWith('Fieldnote — Web'))
  const canvas = await send('GET', `/api/canvases/${app.id}`)
  const { html, width, height } = canvas.frames.find((f: { name: string }) => f.name.startsWith('Landing'))
  const own = await send('POST', '/api/canvases', { name: 'Fieldnote — Landing' })
  const frame = await send('POST', `/api/canvases/${own.id}/frames`, { name: 'Landing — Hero', x: 0, y: 0, width, height, html })
  return { id: own.id, frameId: frame.id }
})
await page.goto(`${WEB}/c/${id}`)
await page.waitForSelector('[data-frame-surface] iframe')
const stands = async (selector: string) => {
  let last = ''
  for (let i = 0; i < 100; i++) {
    const now = JSON.stringify(await (await page.waitForSelector(selector))!.boundingBox())
    if (now === last) return
    last = now
    await new Promise((done) => setTimeout(done, 80))
  }
}
await stands('[data-frame-surface]')
const doc = (await (await page.$('[data-frame-surface] iframe'))!.contentFrame())!
/* the last thing of the hero that is pressed and has words */
const thing = await doc.evaluate(() => {
  const all = [...document.querySelectorAll<HTMLElement>('main a, main button, section a, section button, a, button')]
  const el = all.filter((one) => one.innerText.trim() && one.getBoundingClientRect().top > 150)[1] ?? all[0]!
  const { x, y, width, height } = el.getBoundingClientRect()
  return { x: x + width * 0.75, y: y + height / 2, words: el.innerText.trim(), wide: innerWidth }
})
const surface = (await (await page.$('[data-frame-surface]'))!.boundingBox())!
const scale = surface.width / thing.wide
await page.keyboard.press('m')
await page.mouse.click(surface.x + thing.x * scale, surface.y + thing.y * scale)
await page.waitForSelector('[data-mark-window] textarea')
await page.keyboard.type('quieter, just a link')
await page.waitForFunction(() => document.querySelector<HTMLElement>('[data-mark-window] [role="status"]')?.innerText.trim() === 'Saved')
await page.keyboard.press('Escape')
await page.keyboard.press('v')
/* somebody takes it out of the page */
await page.evaluate(
  async (canvasId, frameId) => {
    const canvas = await (await fetch(`/api/canvases/${canvasId}`)).json()
    const { html } = canvas.frames.find((f: { id: string }) => f.id === frameId)
    const read = new DOMParser().parseFromString(html, 'text/html')
    const marked = [...read.querySelectorAll('a[data-doop-id], button[data-doop-id]')]
    marked.forEach((el) => el.remove())
    const body = JSON.stringify({ html: `<!doctype html>${read.documentElement.outerHTML}` })
    await fetch(`/api/frames/${frameId}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body })
  },
  id,
  frameId,
)
await page.locator('[data-head-comments]').click()
await page.waitForSelector('[data-ask-view="comments"] [data-gone-thing] button')
await page.mouse.move(330, 600)
await stands('[data-comment-pin]')
await new Promise((done) => setTimeout(done, 800))
await page.screenshot({ path: `${OUT}list-1440-light.png` as `${string}.png` })
console.log('list-1440-light.png,', thing.words)
await browser.close()
SHOTS
node_modules/.bin/tsx .playwright-mcp/DIA-152/shots.mts
FIN_DU_MORCEAU
echo "######## 4b. The picture"
demarrer
( time timeout 1200 bash trial/2-the-picture.sh ) 2>&1 | tee trial-out/2-the-picture.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/2-the-picture.log
arreter
cat > trial/3-900px-and-under-pixel-by-pixel.sh <<'FIN_DU_MORCEAU'
export BASE=${BASE:-9b49ec69}
rm -rf /tmp/dia152-before && mkdir -p /tmp/dia152-before && git archive "$BASE" | tar -x -C /tmp/dia152-before
ln -s "$PWD/node_modules" /tmp/dia152-before/node_modules
(cd /tmp/dia152-before && bun run build) > /tmp/dia152-before.log 2>&1; bun run build > /tmp/dia152-after.log 2>&1
cat > .playwright-mcp/DIA-152/phone.mts <<'PHONE'
/* Throwaway. Before and after at 900px and under, pixel by pixel, on the demo.
   BEFORE and AFTER are two builds (dist folders); WIDTH is one width. */
import { mkdirSync, writeFileSync } from 'node:fs'
import puppeteer, { type Page } from 'puppeteer-core'
import { preview } from 'vite'
const { BEFORE, AFTER, DEMO_API_PORT, DEMO_WEB_PORT, CHROME_PATH } = process.env
if (!BEFORE || !AFTER || !DEMO_API_PORT || !DEMO_WEB_PORT || !CHROME_PATH) throw new Error('set BEFORE, AFTER, DEMO_API_PORT, DEMO_WEB_PORT and CHROME_PATH')
const width = Number(process.env.WIDTH ?? 390)
const serve = async (outDir: string) => {
  const api = `http://localhost:${DEMO_API_PORT}`
  const headers = { origin: `http://localhost:${DEMO_WEB_PORT}` }
  const server = await preview({ configFile: false, logLevel: 'error', appType: 'spa', build: { outDir }, preview: { port: 0, proxy: { '/api': { target: api, headers }, '/i': { target: api }, '/ws': { target: `ws://localhost:${DEMO_API_PORT}`, ws: true } } } })
  return { url: server.resolvedUrls!.local[0]!.replace(/\/$/, ''), close: () => server.close() }
}
const before = await serve(BEFORE)
const after = await serve(AFTER)
const browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: true, args: ['--no-sandbox'] })
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
const list = async (p: Page) => {
  await p.click('[data-editor-more]')
  await (await p.waitForSelector('::-p-xpath(//*[starts-with(@role,"menuitem")][.//*[starts-with(.,"Comments")]])'))!.click()
  await p.waitForSelector('[data-ask-view="comments"] [role="button"]')
}
const STATES: Record<string, (p: Page) => Promise<unknown>> = {
  rest: async () => {},
  'the list of comments': list,
  'a thread': async (p) => {
    await list(p)
    await wait(700)
    await p.click('[data-ask-view="comments"] [role="button"]')
    await p.waitForSelector('[data-comment-popover]')
  },
  'Mark on': (p) => p.click('[data-editor-bar] [data-tool="mark"]'),
}
/* one clock for all the pictures: "5m ago" must not become "6m ago" between two */
const NOW = Date.now()
let id = ''
async function shoot(url: string, theme: string, act: (p: Page) => Promise<unknown>) {
  const context = await browser.createBrowserContext()
  const p = await context.newPage()
  await p.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await p.evaluateOnNewDocument((now) => { Date.now = () => now }, NOW)
  await p.evaluateOnNewDocument((theme) => { localStorage.setItem('doop-locale', 'en'); localStorage.setItem('doop-theme', theme); localStorage.setItem('doop:onboarding', '{"dismissed":true}') }, theme)
  await p.setViewport({ width, height: 844, isMobile: width < 500, hasTouch: width < 500 })
  await p.goto(url)
  const got = await p.evaluate(async () => {
    const res = await fetch('/api/auth/sign-in/email', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' }) })
    return { status: res.status, list: await (await fetch('/api/canvases')).json() }
  })
  if (got.status !== 200) throw new Error(`sign in: ${got.status}`)
  id ||= got.list.find((c: { name: string }) => c.name.startsWith('Fieldnote — Web')).id
  await p.goto(`${url}/c/${id}`)
  await p.waitForSelector('[data-frame-title]')
  await wait(900)
  await act(p)
  await wait(800)
  const png = await p.screenshot({ encoding: 'base64' })
  await context.close()
  return png as string
}
const lab = await browser.newPage()
await lab.evaluate('globalThis.__name = (f) => f')
const compare = (a: string, b: string) =>
  lab.evaluate(async (a, b) => {
    const read = async (src: string) => { const i = new Image(); i.src = 'data:image/png;base64,' + src; await i.decode(); const c = new OffscreenCanvas(i.width, i.height).getContext('2d')!; c.drawImage(i, 0, 0); return { w: i.width, d: c.getImageData(0, 0, i.width, i.height).data } }
    const [x, y] = [await read(a), await read(b)]
    let count = 0, box = [1e9, 1e9, 0, 0]
    for (let i = 0; i < x.d.length; i += 4) if ([0, 1, 2].some((k) => Math.abs(x.d[i + k]! - y.d[i + k]!) > 3)) { count++; const at = i / 4, cx = at % x.w, cy = Math.floor(at / x.w); box = [Math.min(box[0]!, cx), Math.min(box[1]!, cy), Math.max(box[2]!, cx), Math.max(box[3]!, cy)] }
    return { count, box: count ? box : null }
  }, a, b)
let bad = 0
const only = process.env.ONLY
for (const [name, act] of Object.entries(STATES)) {
  if (only && name !== only) continue
  const theme = 'light'
  /* one at a time: two sessions on one canvas would show each other's face. What the change
     itself does differs each time; a face that is late to leave, or a picture late to come, does not */
  const tries: number[] = []
  let last: { count: number; box: number[] | null } = { count: 1, box: null }
  while (last.count && tries.length < 3) {
    const a = await shoot(before.url, theme, act)
    await wait(1500)
    const b = await shoot(after.url, theme, act)
    await wait(1500)
    last = await compare(a, b)
    tries.push(last.count)
    if (last.count) {
      const out = new URL('./phone/', import.meta.url).pathname
      mkdirSync(out, { recursive: true })
      writeFileSync(`${out}${width}-${name}-${tries.length}-before.png`, a, 'base64')
      writeFileSync(`${out}${width}-${name}-${tries.length}-after.png`, b, 'base64')
    }
  }
  if (last.count) bad++
  console.log(`${last.count ? 'NO ' : 'ok '} ${width}px, ${name}, ${theme}: ${tries.join(', then ')} pixels differ${last.box ? ` in ${last.box}` : ''}`)
}
await browser.close(); await before.close(); await after.close()
process.exit(bad ? 1 : 0)
PHONE
for w in 900 390; do BEFORE=/tmp/dia152-before/dist AFTER=$PWD/dist WIDTH=$w node_modules/.bin/tsx .playwright-mcp/DIA-152/phone.mts; done
FIN_DU_MORCEAU
echo "######## 5. 900px and under, pixel by pixel"
demarrer
( time timeout 1200 bash trial/3-900px-and-under-pixel-by-pixel.sh ) 2>&1 | tee trial-out/3-900px-and-under-pixel-by-pixel.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/3-900px-and-under-pixel-by-pixel.log
arreter
cat > trial/4-the-time-to-open-100-comments.sh <<'FIN_DU_MORCEAU'
cat > .playwright-mcp/DIA-152/open.mts <<'OPEN'
/* Throwaway. How long a canvas with 100 comments on one frame of 5,000 elements takes to show
   its 100 pins, before and after, on the demo. BEFORE and AFTER are two builds (dist folders). */
import puppeteer from 'puppeteer-core'
import { preview } from 'vite'
const { BEFORE, AFTER, DEMO_API_PORT, DEMO_WEB_PORT, CHROME_PATH } = process.env
if (!BEFORE || !AFTER || !DEMO_API_PORT || !DEMO_WEB_PORT || !CHROME_PATH) throw new Error('set BEFORE, AFTER, DEMO_API_PORT, DEMO_WEB_PORT and CHROME_PATH')
const serve = async (outDir: string) => {
  const api = `http://localhost:${DEMO_API_PORT}`
  const headers = { origin: `http://localhost:${DEMO_WEB_PORT}` }
  const server = await preview({ configFile: false, logLevel: 'error', appType: 'spa', build: { outDir }, preview: { port: 0, proxy: { '/api': { target: api, headers }, '/i': { target: api }, '/ws': { target: `ws://localhost:${DEMO_API_PORT}`, ws: true } } } })
  return { url: server.resolvedUrls!.local[0]!.replace(/\/$/, ''), close: () => server.close() }
}
const before = await serve(BEFORE)
const after = await serve(AFTER)
const browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: true, args: ['--no-sandbox'] })
let id = ''
async function open(url: string): Promise<number> {
  const context = await browser.createBrowserContext()
  const p = await context.newPage()
  p.setDefaultTimeout(60_000)
  await p.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await p.setViewport({ width: 1440, height: 900 })
  await p.goto(url)
  id = await p.evaluate(async (known) => {
    const send = async (method: string, path: string, body?: object) => {
      const res = await fetch(path, { method, headers: { 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })
      if (!res.ok) throw new Error(`${method} ${path}: ${res.status}`)
      return res.json()
    }
    await send('POST', '/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' })
    if (known) return known
    const rows = Array.from({ length: 5000 }, (_, i) => `<i data-doop-id="${i.toString(36).padStart(6, '0')}">Row ${i}</i>`)
    const canvas = await send('POST', '/api/canvases', { name: 'A hundred comments' })
    const html = `<!doctype html><html><head></head><body style="margin:0;font:9px Arial">${rows.join(' ')}</body></html>`
    const frame = await send('POST', `/api/canvases/${canvas.id}/frames`, { name: 'Long', x: 0, y: 0, width: 1200, height: 800, html })
    for (let i = 0; i < 100; i++) {
      const elementId = (i * 40).toString(36).padStart(6, '0')
      const on = { elementId, selector: `[data-doop-id="${elementId}"]`, snippet: `<i>Row ${i * 40}</i>`, x: 5 + i, y: 5 + i }
      await send('POST', `/api/frames/${frame.id}/comments`, { ...on, text: `Note ${i}` })
    }
    return canvas.id as string
  }, id)
  const from = Date.now()
  await p.goto(`${url}/c/${id}`)
  await p.waitForFunction(() => document.querySelectorAll('[data-comment-pin]').length === 100, { polling: 20 })
  const took = Date.now() - from
  await context.close()
  return took
}
const times = { before: [] as number[], after: [] as number[] }
/* the first of each fills the caches of the server, and is not counted */
await open(before.url)
await open(after.url)
for (let i = 0; i < 7; i++) {
  times.before.push(await open(before.url))
  times.after.push(await open(after.url))
}
const middle = (all: number[]) => [...all].sort((a, b) => a - b)[3]!
console.log(`before ${middle(times.before)} ms (${times.before}), after ${middle(times.after)} ms (${times.after})`)
await browser.close(); await before.close(); await after.close()
process.exit(0)
OPEN
BEFORE=/tmp/dia152-before/dist AFTER=$PWD/dist node_modules/.bin/tsx .playwright-mcp/DIA-152/open.mts
FIN_DU_MORCEAU
echo "######## 5b. The time to open 100 comments"
demarrer
( time timeout 1200 bash trial/4-the-time-to-open-100-comments.sh ) 2>&1 | tee trial-out/4-the-time-to-open-100-comments.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/4-the-time-to-open-100-comments.log
arreter
cat > trial/5-a-page-opened-before-the-update.sh <<'FIN_DU_MORCEAU'
cat > .playwright-mcp/DIA-152/old.mts <<'OLD'
/* Throwaway. A page opened before the update stays open on the new server, on the demo. BEFORE
   and AFTER are two builds (dist folders). The old one must go on: no error, its pin, an answer. */
import puppeteer, { type Page } from 'puppeteer-core'
import { preview } from 'vite'
const { BEFORE, AFTER, DEMO_API_PORT, DEMO_WEB_PORT, CHROME_PATH } = process.env
if (!BEFORE || !AFTER || !DEMO_API_PORT || !DEMO_WEB_PORT || !CHROME_PATH) throw new Error('set BEFORE, AFTER, DEMO_API_PORT, DEMO_WEB_PORT and CHROME_PATH')
const serve = async (outDir: string) => {
  const api = `http://localhost:${DEMO_API_PORT}`
  const headers = { origin: `http://localhost:${DEMO_WEB_PORT}` }
  const server = await preview({ configFile: false, logLevel: 'error', appType: 'spa', build: { outDir }, preview: { port: 0, proxy: { '/api': { target: api, headers }, '/i': { target: api }, '/ws': { target: `ws://localhost:${DEMO_API_PORT}`, ws: true } } } })
  return { url: server.resolvedUrls!.local[0]!.replace(/\/$/, ''), close: () => server.close() }
}
const [before, after] = [await serve(BEFORE), await serve(AFTER)]
const browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: true, args: ['--no-sandbox'] })
let bad = 0
const check = async (name: string, read: () => Promise<unknown>, wanted: unknown) => {
  let got: unknown
  for (let i = 0; i < 40; i++) {
    got = await read().catch((err: Error) => err.message)
    if (JSON.stringify(got) === JSON.stringify(wanted)) break
    await new Promise((done) => setTimeout(done, 200))
  }
  const ok = JSON.stringify(got) === JSON.stringify(wanted)
  if (!ok) bad++
  console.log(`${ok ? 'ok ' : 'NO '} ${name}: ${JSON.stringify(got)}${ok ? '' : `, not ${JSON.stringify(wanted)}`}`)
}
const errors: string[] = []
async function enter(url: string, which: string): Promise<Page> {
  const p = await (await browser.createBrowserContext()).newPage()
  p.setDefaultTimeout(20_000)
  p.on('pageerror', (err) => errors.push(`${which}: ${String(err)}`))
  await p.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await p.evaluateOnNewDocument(() => { if (window !== window.top) return; localStorage.setItem('doop-locale', 'en'); localStorage.setItem('doop:onboarding', '{"dismissed":true}') })
  await p.setViewport({ width: 1440, height: 900 })
  await p.goto(url)
  await call(p, 'POST', '/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' })
  return p
}
// eslint-disable-next-line typescript/no-explicit-any
const call = (p: Page, method: string, path: string, body?: object): Promise<any> =>
  p.evaluate(async (method, path, body) => {
    const res = await fetch(path, { method, headers: { 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })
    return { status: res.status, body: await res.json().catch(() => null) }
  }, method, path, body)
const old = await enter(before.url, 'old')
const now = await enter(after.url, 'new')
const TITLE = '<h1 data-doop-id="title1" style="position:absolute;margin:0;left:40px;top:40px;width:300px;height:60px">Hero</h1>'
const DOOR = '<button data-doop-id="door01" style="position:absolute;left:40px;top:240px;width:120px;height:40px">Start</button>'
const canvas = (await call(now, 'POST', '/api/canvases', { name: 'An old page' })).body
const frame = (await call(now, 'POST', `/api/canvases/${canvas.id}/frames`, { name: 'Home', x: 0, y: 0, width: 600, height: 400, html: `<body>${TITLE}${DOOR}</body>` })).body
const bbox = { x: 40, y: 240, width: 120, height: 40 }
const drawn = (await call(now, 'POST', `/api/canvases/${canvas.id}/marks`, {
  pageId: canvas.pages[0].id, frameId: frame.id,
  strokes: [{ kind: 'pen', points: [40, 80, 120, 160].map((x) => ({ x, y: 260 })) }],
  targets: [{ frameId: frame.id, kind: 'element', relation: 'crosses', elementId: 'door01', bbox }],
})).body
await call(now, 'PATCH', `/api/comments/${drawn.id}/mark`, { note: 'Quieter' })
const pins = (p: Page) => p.$$eval('[data-comment-pin]', (all) => all.length)
for (const [p, url] of [[old, before.url], [now, after.url]] as const) {
  await p.goto(`${url}/c/${canvas.id}`)
  await p.waitForSelector('[data-frame-surface] iframe')
}
await check('the old page has the pin', () => pins(old), 1)
const anchor = { frameId: frame.id, elementId: 'title1', selector: 'h1', snippet: TITLE, x: 100, y: 70 }
await check('a drawing stays while its thing is there', async () => (await call(old, 'PATCH', `/api/comments/${drawn.id}/anchor`, anchor)).status, 400)
await call(now, 'PATCH', `/api/frames/${frame.id}`, { html: `<body>${TITLE}</body>` })
await check('the thing leaves, and the old page keeps the pin', () => pins(old), 1)
await now.locator('[data-head-comments]').click()
await now.locator('[data-gone-thing] button').click()
await now.waitForSelector('[data-tool-line]')
await new Promise((done) => setTimeout(done, 1200))
const at = await now.$eval('[data-frame-surface]', (el) => { const b = el.getBoundingClientRect(); return { x: b.x + b.width / 6, y: b.y + (b.height * 70) / 400 } })
await now.mouse.click(at.x, at.y)
await check('the new page points at the title: the line goes', () => now.$$eval('[data-gone-thing]', (all) => all.length), 0)
await check('the old page still has one pin', () => pins(old), 1)
await old.locator('[data-comment-pin]').click()
await old.waitForSelector('[data-comment-popover]')
await check('its thread opens in the old page', async () => (await old.$eval('[data-comment-popover]', (el) => (el as HTMLElement).innerText)).includes('Quieter'), true)
await old.locator('[data-comment-popover] textarea').click()
await old.keyboard.type('From the old page')
await old.keyboard.press('Enter')
await now.locator('[data-comment-pin]').click()
await check('an answer from it reaches the new page', async () => (await now.$eval('[data-comment-popover]', (el) => (el as HTMLElement).innerText)).includes('From the old page'), true)
await check('no page had an error', async () => errors, [])
console.log(bad ? `${bad} NO` : 'all ok')
await browser.close(); await before.close(); await after.close()
process.exit(bad ? 1 : 0)
OLD
BEFORE=/tmp/dia152-before/dist AFTER=$PWD/dist node_modules/.bin/tsx .playwright-mcp/DIA-152/old.mts
FIN_DU_MORCEAU
echo "######## 5c. A page opened before the update"
demarrer
( time timeout 1200 bash trial/5-a-page-opened-before-the-update.sh ) 2>&1 | tee trial-out/5-a-page-opened-before-the-update.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/5-a-page-opened-before-the-update.log
arreter
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
