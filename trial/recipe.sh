set +e
mkdir -p trial-out
bun install --frozen-lockfile
export CHROME_PATH="${CHROME_PATH:-$(./node_modules/.bin/browsers install "chrome@$(cat .chrome-version)" --path "$HOME/.cache/doop-chrome" | sed 's/^[^ ]* //' | tail -1)}"
"$CHROME_PATH" --version

export DEMO_API_PORT=4591
export DEMO_WEB_PORT=4491

demarrer() {
  set -a
export DEMO_API_PORT=4591 DEMO_WEB_PORT=4491
node_modules/.bin/tsx scripts/seed-demo.ts > /tmp/demo.log 2>&1 &
until grep -q 'demo ready' /tmp/dia178-demo.log; do kill -0 $DEMO_PID || break; sleep 1; done
for i in $(seq 1 90); do grep -q 'demo ready' /tmp/demo.log && break; sleep 2; done; tail -1 /tmp/demo.log

  set +a
}
arreter() { pkill -f seed-demo; sleep 1; pkill -9 -f 'seed-demo|vite|server/index' ; sleep 1; }
cat > trial/1-write-the-script-and-run-it.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-178
cat > .playwright-mcp/DIA-178/check.mts <<'CHECK'
/* Throwaway. DIA-178 on the demo: real pages, real pointer and keys, the real server, and an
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

/* ---- the canvas, somebody else on it, and an agent of Maya ---- */
const at = (top: number) => `style="position:absolute;margin:0;left:40px;top:${top}px;width:240px;height:40px"`
const TITLE = `<h1 ${at(30)}>Interviews</h1>`
const NOTE = `<p ${at(210)}>Notes in one place</p>`
const cta = (words: string) => `<button ${at(120)}>${words}</button>`
const html = (...things: string[]) =>
  `<!doctype html><html><head></head><body style="margin:0;background:#fff;font:18px/40px Arial">${things.join('')}</body></html>`
const canvas = await call('POST', '/api/canvases', { name: 'Who changed it' })
const made = await call('POST', `/api/canvases/${canvas.id}/components`, { name: 'Cta', html: cta('Start free') })
const frame = await call('POST', `/api/canvases/${canvas.id}/frames`, {
  ...{ name: 'Home', x: 0, y: 0, width: 600, height: 400, html: html(TITLE, '<doop-use component="Cta"></doop-use>', NOTE) },
})
const email = `ines-${Date.now()}@fieldnote.example`
const door = await fetch(`${API}/api/auth/sign-up/email`, {
  ...{ method: 'POST', headers: { 'content-type': 'application/json', origin: WEB } },
  body: JSON.stringify({ email, password: 'fieldnote-demo-only', name: 'Inès Moreau' }),
})
const cookie = door.headers.getSetCookie().map((one) => one.split(';')[0]).join('; ')
if (!door.ok || !cookie) throw new Error(`sign up: ${door.status} ${await door.text()}`)
await call('POST', `/api/canvases/${canvas.id}/members`, { email })
/** Inès writes, from her own browser. */
const ines = async (url: string, data: object) => {
  const res = await fetch(API + url, { method: 'PATCH', headers: { 'content-type': 'application/json', cookie, origin: WEB }, body: JSON.stringify(data) })
  if (!res.ok) throw new Error(`Inès, ${url}: ${res.status}`)
}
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
const pageNow = async () => String((await call('GET', `/api/frames/${frame.id}`)).html)
/** Who changed the thing of a comment since, as get_comments says it. */
const since = async (text: string) => (await one(text)).changedSince?.by ?? null

/* ---- what one does ---- */
/** The server says nothing before two seconds: long enough to see that it says nothing. */
const rests = () => new Promise((done) => setTimeout(done, 3000))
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
/** The line of each comment in the list, by its words, without its hour. */
const lines = () =>
  page.$$eval(`${LIST} [data-changed-thing]`, (all) =>
    all.map((el) => {
      const row = el.parentElement!.querySelector('[role="button"]') as HTMLElement
      const said = el.querySelector('span')!.textContent!.replace(/(just now|\d+ min ago)$/, '(when)')
      return `${/Title|Button/.exec(row.innerText)?.[0]}: ${said}`
    }),
  )

await page.goto(`${WEB}/c/${canvas.id}`)
await page.waitForSelector('[data-frame-surface] iframe')
await standsStill('[data-frame-surface]')
for (const [words, y] of [['Title', 50], ['Button', 140]] as const) {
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
await check('0. nothing changed yet', lines, [])
const before = await pageNow()

/* ---- 1. a person writes the title ---- */
await ines(`/api/frames/${frame.id}`, { html: before.replace('Interviews', 'Every interview') })
await check('1. Inès wrote the title: the list says it', lines, ['Title: Inès Moreau changed it (when)'])
await check('1. get_comments says it', () => since('Title'), 'Inès Moreau')
await check('1. and nothing of the other comment', () => since('Button'), null)
await ines(`/api/frames/${frame.id}`, { html: before })
await check('1. she writes it back: the line goes', lines, [])
await check('1. and get_comments says nothing', () => since('Title'), null)
await ines(`/api/frames/${frame.id}`, { html: before.replace('Notes in one place', 'All your notes') })
await rests()
await check('1. she changes something else: no line', lines, [])

/* ---- 2. Maya writes it on the page, then ⌘Z ---- */
const doc = async () => (await (await page.$('[data-frame-surface] iframe'))!.contentFrame())!
await standsStill('[data-frame-surface]')
const title = await spot(100, 50)
await page.mouse.click(title.x, title.y, { count: 2, delay: 30 })
await new Promise((done) => setTimeout(done, 700))
await page.keyboard.down(MOD)
await page.keyboard.press('a')
await page.keyboard.up(MOD)
await page.keyboard.type('Talks')
/* out of the text: a page is not written again under somebody who writes in it */
await page.keyboard.press('Escape')
await page.keyboard.press('Escape')
await click(500, 350)
await check('2. Maya wrote the title', async () => (await pageNow()).includes('>Talks</h1>'), true)
const comes = async () => {
  if (await page.$(LIST)) return
  await page.locator('[data-head-comments]').click()
  await page.waitForSelector(LIST)
}
await comes()
await check('2. the list says "You"', lines, ['Title: You changed it (when)'])
await check('2. an agent reads her name', () => since('Title'), 'Maya Lindqvist')
await page.keyboard.down(MOD)
await page.keyboard.press('z')
await page.keyboard.up(MOD)
await check('2. ⌘Z gives the title back', async () => (await doc()).$eval('h1', (el) => el.textContent), 'Interviews')
await check('2. and the line goes by itself', lines, [])
await check('2. for an agent too', () => since('Title'), null)

/* ---- 3. an agent writes the whole page ---- */
const now = await pageNow()
await tool('set_frame_html', { frame_id: frame.id, html: now.replace('<h1 ', '\n<h1   ').replace('</body>', '<i>New</i></body>') })
await rests()
await check('3. the same title in a new page: no line', lines, [])
await tool('set_frame_html', { frame_id: frame.id, html: now.replace('Interviews', 'Customer talks') })
await check('3. another title: the list says who', lines, ['Title: Checker changed it (when)'])
await check('3. get_comments says it', () => since('Title'), 'Checker')
await tool('set_frame_html', { frame_id: frame.id, html: now })
await check('3. the page as it was: the line goes', lines, [])

/* ---- 4. a component changed elsewhere ---- */
await ines(`/api/canvases/${canvas.id}/components/${made.component.id}`, { html: cta('Try it free') })
await check('4. the button of the page follows', async () => (await doc()).$eval('button', (el) => el.textContent), 'Try it free')
await check('4. the list says who changed the component', lines, ['Button: Inès Moreau changed it (when)'])
await check('4. get_comments says it', () => since('Button'), 'Inès Moreau')

/* ---- 5. one looks, then closes it ---- */
await page.locator('[data-comment-pin][aria-label*="Button"]').click()
await page.waitForSelector('[data-comment-popover] [data-changed-thing]')
await check('5. the thread says it too', () => page.$eval('[data-comment-popover] [data-changed-thing]', (el) => el.textContent!.replace(/it .*Solve/, 'it, Solve')), 'Inès Moreau changed it, Solve')
await page.locator('[data-comment-popover] [data-changed-thing] button').click()
await check('5. Solve closes the thread', async () => (await page.$('[data-comment-popover]')) === null, true)
await check('5. and the comment', async () => !!(await one('Button')).resolvedAt, true)
await comes()
await check('5. no line is left', lines, [])

console.log(bad ? `${bad} NO` : 'all ok')
await agent.close()
await browser.close()
process.exit(bad ? 1 : 0)
CHECK
node_modules/.bin/tsx .playwright-mcp/DIA-178/check.mts
FIN_DU_MORCEAU
echo "######## 4. Write the script and run it"
demarrer
( time timeout 1200 bash trial/1-write-the-script-and-run-it.sh ) 2>&1 | tee trial-out/1-write-the-script-and-run-it.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-write-the-script-and-run-it.log
arreter
cat > trial/2-the-picture.sh <<'FIN_DU_MORCEAU'
cat > .playwright-mcp/DIA-178/shots.mts <<'SHOTS'
/* Throwaway. The picture of the pull request, on the demo: the list with a comment whose
   thing somebody changed since, and its pin on the page. Demo data only. */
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
/* Inès changes its words, from her own browser */
const API = `http://localhost:${process.env.DEMO_API_PORT ?? 4410}`
const email = `ines-${Date.now()}@fieldnote.example`
const headers = { 'content-type': 'application/json', origin: WEB }
const door = await fetch(`${API}/api/auth/sign-up/email`, { method: 'POST', headers, body: JSON.stringify({ email, password: 'fieldnote-demo-only', name: 'Inès' }) })
const cookie = door.headers.getSetCookie().map((one) => one.split(';')[0]).join('; ')
await page.evaluate((id, email) => fetch(`/api/canvases/${id}/members`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email }) }).then((res) => res.text()), id, email)
const { html } = await (await fetch(`${API}/api/frames/${frameId}`, { headers: { cookie } })).json()
const next = await page.evaluate((html) => {
  const read = new DOMParser().parseFromString(html, 'text/html')
  for (const el of read.querySelectorAll('a[data-doop-id], button[data-doop-id]')) el.textContent = 'See how it works'
  return `<!doctype html>${read.documentElement.outerHTML}`
}, html as string)
if (!next.includes('See how it works')) throw new Error('the thing was not found')
const res = await fetch(`${API}/api/frames/${frameId}`, { method: 'PATCH', headers: { ...headers, cookie }, body: JSON.stringify({ html: next }) })
if (!res.ok) throw new Error(`Inès: ${res.status}`)
await page.locator('[data-head-comments]').click()
await page.waitForSelector('[data-ask-view="comments"] [data-changed-thing] button')
/* five minutes later */
await page.evaluate(() => { const real = Date.now; Date.now = () => real() + 5 * 60_000 })
await page.waitForFunction(() => document.querySelector('[data-changed-thing]')?.textContent?.includes('5 min ago'))
await page.mouse.move(330, 600)
await stands('[data-comment-pin]')
await new Promise((done) => setTimeout(done, 800))
await page.screenshot({ path: `${OUT}list-1440-light.png` as `${string}.png` })
console.log('list-1440-light.png,', thing.words)
await browser.close()
SHOTS
node_modules/.bin/tsx .playwright-mcp/DIA-178/shots.mts
FIN_DU_MORCEAU
echo "######## 4b. The picture"
demarrer
( time timeout 1200 bash trial/2-the-picture.sh ) 2>&1 | tee trial-out/2-the-picture.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/2-the-picture.log
arreter
cat > trial/3-900px-and-under-pixel-by-pixel.sh <<'FIN_DU_MORCEAU'
export BASE=${BASE:-6cca13fb}
rm -rf /tmp/dia178-before && mkdir -p /tmp/dia178-before && git archive "$BASE" | tar -x -C /tmp/dia178-before
ln -s "$PWD/node_modules" /tmp/dia178-before/node_modules
(cd /tmp/dia178-before && bun run build) > /tmp/dia178-before.log 2>&1; bun run build > /tmp/dia178-after.log 2>&1
cat > .playwright-mcp/DIA-178/phone.mts <<'PHONE'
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
  /* the picture of a page has two states, by what came first: one of each side must be the same */
  const [olds, news]: string[][] = [[], []]
  while (last.count && tries.length < 6) {
    const a = await shoot(before.url, theme, act)
    await wait(1500)
    const b = await shoot(after.url, theme, act)
    await wait(1500)
    olds!.push(a)
    news!.push(b)
    for (const one of olds!) for (const two of news!) if (last.count) last = await compare(one, two)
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
for w in 900 390; do BEFORE=/tmp/dia178-before/dist AFTER=$PWD/dist WIDTH=$w node_modules/.bin/tsx .playwright-mcp/DIA-178/phone.mts; done
FIN_DU_MORCEAU
echo "######## 5. 900px and under, pixel by pixel"
demarrer
( time timeout 1200 bash trial/3-900px-and-under-pixel-by-pixel.sh ) 2>&1 | tee trial-out/3-900px-and-under-pixel-by-pixel.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/3-900px-and-under-pixel-by-pixel.log
arreter
cat > trial/4-the-time-of-a-write.sh <<'FIN_DU_MORCEAU'
cat > .playwright-mcp/DIA-178/speed.mts <<'SPEED'
/* How long one write takes on a page of 5,000 elements with 200 open comments, and what is read once it rests. */
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { performance } from 'node:perf_hooks'
const root = process.argv[2]!
process.env.DATABASE_URL = ''
const temp = mkdtempSync(join(tmpdir(), 'speed-'))
process.chdir(temp)
const { initDb } = await import(`${root}/server/db/index.ts`)
await initDb()
const actions = await import(`${root}/server/actions.ts`)
const { store } = await import(`${root}/server/store.ts`)
const canvas = store.createCanvas('Speed').id
const ann = { name: 'Ann', kind: 'user', color: '#000' }
const rows = Array.from({ length: 1666 }, (_, i) => `<li data-doop-id="i${String(i).padStart(5, '0')}"><b>Row ${i}</b><i>text</i></li>`)
const page = (n: number) => `<!doctype html><html><head></head><body><h1>Title ${n}</h1><ul>${rows.join('')}</ul></body></html>`
const frame = actions.createFrame(canvas, { name: 'Big', html: page(0) }, ann).id
const time = (n: number) => {
  const all: number[] = []
  for (let i = 0; i < n; i++) {
    const from = performance.now()
    actions.updateFrame(frame, { html: page(i + 1 + Math.random()) }, ann)
    all.push(performance.now() - from)
  }
  return all.sort((a, b) => a - b)[Math.floor(n / 2)]!.toFixed(1)
}
time(5)
console.log('no comment', time(15), 'ms')
for (let i = 0; i < 200; i++)
  await actions.addElementComment(frame, { elementId: `i${String(i).padStart(5, '0')}`, snippet: '<li>', x: 1, y: 1, text: 'x' }, 'Ann', undefined, 'agent')
console.log('comments', actions.getComments(canvas).length)
console.log('200 comments', time(15), 'ms')
if (actions.settleThings) {
  const from = performance.now()
  actions.settleThings()
  console.log('read once at rest', (performance.now() - from).toFixed(1), 'ms')
}
process.exit(0)
SPEED
for root in /tmp/dia178-before "$PWD"; do echo "$root"; node_modules/.bin/tsx .playwright-mcp/DIA-178/speed.mts "$root"; done
FIN_DU_MORCEAU
echo "######## 5b. The time of a write"
demarrer
( time timeout 1200 bash trial/4-the-time-of-a-write.sh ) 2>&1 | tee trial-out/4-the-time-of-a-write.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/4-the-time-of-a-write.log
arreter
cat > trial/5-a-page-opened-before-the-update.sh <<'FIN_DU_MORCEAU'
cat > .playwright-mcp/DIA-178/old.mts <<'OLD'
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
await call(old, 'PATCH', `/api/frames/${frame.id}`, { html: `<body>${TITLE}${DOOR.replace('Start', 'Begin')}</body>` })
await now.locator('[data-head-comments]').click()
await check('the old page changes the button: the new one says it', () => now.$$eval('[data-changed-thing] > span:not([id])', (all) => all.map((el) => el.textContent!.slice(0, 14))), ['You changed it'])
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
BEFORE=/tmp/dia178-before/dist AFTER=$PWD/dist node_modules/.bin/tsx .playwright-mcp/DIA-178/old.mts
FIN_DU_MORCEAU
echo "######## 5c. A page opened before the update"
demarrer
( time timeout 1200 bash trial/5-a-page-opened-before-the-update.sh ) 2>&1 | tee trial-out/5-a-page-opened-before-the-update.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/5-a-page-opened-before-the-update.log
arreter
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
