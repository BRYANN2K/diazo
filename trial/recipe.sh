set +e
mkdir -p trial-out
bun install --frozen-lockfile
export CHROME_PATH="${CHROME_PATH:-$(./node_modules/.bin/browsers install "chrome@$(cat .chrome-version)" --path "$HOME/.cache/doop-chrome" | sed 's/^[^ ]* //' | tail -1)}"
"$CHROME_PATH" --version

export DEMO_API_PORT=4495
export DEMO_WEB_PORT=4395

demarrer() {
  set -a
export DOOP_CUSTOM_PROVIDER_PRIVATE_HOSTS=true
export DEMO_API_PORT=4495 DEMO_WEB_PORT=4395
node_modules/.bin/tsx scripts/seed-demo.ts > /tmp/dia145-demo.log 2>&1 &
DEMO_PID=$!
for i in $(seq 1 60); do grep -q 'demo ready' /tmp/dia145-demo.log && break; sleep 2; done; tail -1 /tmp/dia145-demo.log

  set +a
}
arreter() { pkill -f seed-demo; sleep 1; pkill -9 -f 'seed-demo|vite|server/index' ; sleep 1; }
cat > trial/1-write-the-script-and-run-it.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-145
cat > .playwright-mcp/DIA-145/check.mts <<'CHECK'
/* Throwaway. Who is on a comment, on the demo: two people in real pages, an outside agent over MCP on
   a key that this script makes there, and Diazo on a small model that says what the script wants.
   It reads the screen and the server, never the name of a class. Demo data only. */
import { existsSync } from 'node:fs'
import puppeteer, { type Page } from 'puppeteer-core'
import { StubModel, type StubReply } from '../../tests/stubModel.ts'

const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const CHROME = process.env.CHROME_PATH
if (!CHROME || !existsSync(CHROME)) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
type Any = Record<string, any>
let bad = 0

/** Read until it is what it should be, for five seconds at most. */
async function check(what: string, read: () => Promise<unknown>, wanted: unknown) {
  const until = Date.now() + 5000
  let got: unknown
  do {
    got = await read().catch((error) => String(error).split('\n')[0])
    if (JSON.stringify(got) === JSON.stringify(wanted)) break
    await wait(100)
  } while (Date.now() < until)
  const right = JSON.stringify(got) === JSON.stringify(wanted)
  if (!right) bad++
  console.log(`${right ? 'ok ' : 'NO '} ${what}: ${JSON.stringify(got)}${right ? '' : `, not ${JSON.stringify(wanted)}`}`)
}
const answer = (page: Page, method: string, url: string, data?: object, headers: object = {}): Promise<{ status: number; text: string }> =>
  page.evaluate(
    async (method, url, data, headers) => {
      const res = await fetch(url, { method, headers: { 'content-type': 'application/json', ...headers }, ...(data ? { body: JSON.stringify(data) } : {}) })
      return { status: res.status, text: await res.text() }
    },
    method, url, data, headers,
  )
async function call(page: Page, method: string, url: string, data?: object): Promise<Any> {
  const { status, text } = await answer(page, method, url, data)
  if (status >= 400) throw new Error(`${method} ${url}: ${status} ${text.slice(0, 200)}`)
  return JSON.parse(text)
}
const PASSWORD = 'fieldnote-demo-only'
/** Somebody in a browser of their own; nobody signed in without `email`. */
async function person(email?: string, width = 1440, locale = 'en'): Promise<Page> {
  const context = await browser.createBrowserContext()
  await context.overridePermissions(WEB, ['clipboard-read', 'clipboard-write', 'clipboard-sanitized-write'])
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.evaluateOnNewDocument((locale) => {
    localStorage.setItem('doop-locale', locale)
    localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  }, locale)
  await page.setViewport({ width, height: 900 })
  await page.goto(WEB)
  if (email) await call(page, 'POST', '/api/auth/sign-in/email', { email, password: PASSWORD })
  return page
}

const keyOf = async (page: Page) => (await call(page, 'POST', '/api/agent-keys', { name: 'Agents of the check' })).secret as string
const maya = await person('maya@fieldnote.example')
const ines = await person()
await call(ines, 'POST', '/api/auth/sign-up/email', { email: 'ines@fieldnote.example', password: PASSWORD, name: 'Inès Rivera' })
const key = await keyOf(maya)
async function agent(tool: string, args: object): Promise<void> {
  const res = await fetch(`http://localhost:${process.env.DEMO_API_PORT ?? 4410}/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${key}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: { agent_name: 'Claude Code', ...args } } }),
  })
  const text = await res.text()
  if (text.includes('"isError":true')) throw new Error(`${tool}: ${text.slice(0, 300)}`)
}

/* ---- what one sees ---- */
const WHITE = 'rgb(255, 255, 255)', CYAN = 'rgb(16, 203, 255)', DANGER = 'rgb(180, 35, 44)'
const COLOUR: Record<string, string> = { [WHITE]: 'white', [CYAN]: 'cyan', [DANGER]: 'red' }
/** Each pin: its letter, the colour of the small square on its top right corner, its name. */
const pins = (page: Page) => async () => {
  const read = await page.evaluate(() => {
    const squares = [...document.querySelectorAll('[data-pin-square] > *')].map((el) => ({ box: el.getBoundingClientRect(), colour: getComputedStyle(el).backgroundColor }))
    return [...document.querySelectorAll('[data-comment-pin]')].map((el) => {
      const pin = el.getBoundingClientRect()
      const own = squares.filter(({ box }) => Math.abs(box.right - pin.right - 3) < 1.5 && Math.abs(pin.top - box.top - 3) < 1.5 && Math.round(box.width) === 10)
      return { letter: el.textContent, colours: own.map((one) => one.colour), name: el.getAttribute('aria-label') }
    })
  })
  return read.map(({ letter, colours, name }) => `${letter} | ${colours.map((c) => COLOUR[c] ?? c).join('+') || 'none'} | ${name}`).sort()
}
/** The height of each drawing that shows, in px of its frame. */
const ink = (page: Page) => () =>
  page.evaluate(() => {
    const frame = document.querySelector('[data-frame-surface]')!.getBoundingClientRect()
    const zoom = Number(document.querySelector<HTMLElement>('.world')!.style.getPropertyValue('--zoom'))
    return [...document.querySelectorAll('[data-ink] path:first-child')].map((el) => Math.round((el.getBoundingClientRect().top - frame.top) / zoom / 10) * 10)
  })
/** The lines that say who is on a comment, in the list or in the thread, as one reads them. */
const lines = (page: Page, where: string) => () =>
  page.$$eval(`${where} [data-agent-line]`, (all) => all.map((el) => {
    /* what a reader hears in place of a short word is not on the screen */
    const heard = [...el.querySelectorAll('.sr-only')].map((one) => one.textContent)
    return (el as HTMLElement).innerText.split('\n').filter((line) => line.trim() && !heard.includes(line)).join(' / ')
  }))
const LIST = '[data-ask-view="comments"]', THREAD = '[data-comment-popover]'
const said = (page: Page) => () => page.$$eval(`${THREAD} li`, (all) => all.map((el) => (el as HTMLElement).innerText.split('\n').at(-1)))
async function open(page: Page, canvas: string, hash = '') {
  await page.goto(`${WEB}/c/${canvas}${hash}`, { waitUntil: 'domcontentloaded', timeout: 30_000 })
  await page.waitForSelector('[data-frame-surface]')
  await wait(1200)
  await page.mouse.move(330, 600)
}
const HTML = '<body style="margin:0;background:#fff;font:600 40px sans-serif"><h1 style="margin:40px">Landing</h1></body>'
/** A canvas with one frame, and these words each on a line that Maya drew, 80px apart. */
async function board(name: string, notes: string[]) {
  const canvas = await call(maya, 'POST', '/api/canvases', { name })
  await call(maya, 'PATCH', `/api/canvases/${canvas.id}`, { linkAccess: 'edit' })
  const box = { name: 'Landing Hero', x: 0, y: 0, width: 600, height: 400 }
  const frame = await call(maya, 'POST', `/api/canvases/${canvas.id}/frames`, { ...box, html: HTML })
  const ids: string[] = []
  for (const [i, note] of notes.entries()) {
    const y = 80 + i * 80
    const mark = await call(maya, 'POST', `/api/canvases/${canvas.id}/marks`, { pageId: canvas.pages[0].id, strokes: [{ kind: 'pen', points: [{ x: 60, y }, { x: 300, y }] }], frameId: frame.id, frame: { ...box, updatedAt: frame.updatedAt } })
    await call(maya, 'PATCH', `/api/comments/${mark.id}/mark`, { note })
    ids.push(mark.id)
  }
  return { id: canvas.id as string, ids }
}
const N = ['Softer', 'Smaller', 'Quieter']

/* 1, 2, 3: an outside agent */
const one = await board('Marketing site', [...N, 'Not asked'])
await agent('set_status', { canvas_id: one.id, status: 'Looking' })
await agent('set_status', { canvas_id: one.id, status: '' })
await call(maya, 'POST', `/api/canvases/${one.id}/asks`, { agent: 'Claude Code', commentIds: one.ids.slice(0, 3) })
await open(maya, one.id)
/* the clock of Inès is nine minutes later */
await ines.evaluateOnNewDocument('{ const now = Date.now; Date.now = () => now() + 9 * 60000 }')
await open(ines, one.id)
const NOBODY = 'M | none | Maya Okafor: Not asked'
const owner = (await pins(maya)())[0]!.split(' | ')[2]!.split(':')[0]
const pin = (colour: string, note: string, state: string) => `M | ${colour} | ${owner}: ${note}. ${state}`
const free = NOBODY.replace('Maya Okafor', owner!)
for (const [who, page] of [['Maya', maya], ['Inès', ines]] as const) {
  await check(`1. asked, a white square, and the name says it (${who})`, pins(page), [free, ...N.map((n) => pin('white', n, 'Waiting for Claude Code'))].sort())
  await check(`2. no drawing shows (${who})`, ink(page), [])
}
await open(ines, one.id, `?comment=${one.ids[2]}`)
await check('3. the thread says since when, on a clock nine minutes later', lines(ines, THREAD), ['Waiting for Claude Code / Asked 9 min ago, not picked up yet.'])
await open(ines, one.id)
await agent('get_review', { canvas_id: one.id, comment_ids: one.ids.slice(0, 3), claim: true })
for (const [who, page] of [['Maya', maya], ['Inès', ines]] as const) {
  await check(`1. taken: cyan on the first, white on the others (${who})`, pins(page), [free, pin('cyan', N[0]!, 'Claude Code is on it'), pin('white', N[1]!, 'Next for Claude Code'), pin('white', N[2]!, 'Next for Claude Code')].sort())
  await check(`2. the drawing of the first shows, and no other (${who})`, ink(page), [80])
}
await maya.click('[data-head-comments]')
await check('2. the list says it in one line each', async () => (await lines(maya, LIST)()).sort(), ['Claude Code is on it', 'Next', 'Next'])
await agent('resolve_comment', { canvas_id: one.id, comment_id: one.ids[0] })
for (const [who, page] of [['Maya', maya], ['Inès', ines]] as const) {
  await check(`2. solved: it is on the second (${who})`, pins(page), [free, pin('cyan', N[1]!, 'Claude Code is on it'), pin('white', N[2]!, 'Next for Claude Code')].sort())
  await check(`2. the drawing of the second shows instead (${who})`, ink(page), [160])
}

/* 4: Diazo, on a model that forgets the third */
const stub = await StubModel.start()
/* somebody who has this model and no other */
const noe = await person()
await call(noe, 'POST', '/api/auth/sign-up/email', { email: 'noe@fieldnote.example', password: PASSWORD, name: 'Noé Marin' })
await call(noe, 'POST', '/api/custom-providers', { name: 'Small model', apiType: 'openai-chat', baseUrl: `${stub.origin}/v1`, apiKey: 'stub', models: [{ id: 'stub-1', vision: false }] })
const two = await board('Three for Diazo', N)
await open(maya, two.id)
const closes = (id: string, text: string): StubReply => ({ calls: [{ name: 'reply_to_comment', args: { comment_id: id, text } }, { name: 'resolve_comment', args: { comment_id: id } }] })
let goOn = () => {}
const held = new Promise<void>((done) => (goOn = done))
let told: string[] = []
stub.says(async (turn) => {
  if (!turn.since.length) {
    told = [...turn.kickoff.matchAll(/^- comment (\S+) from /gm)].map(([, id = '']) => id)
    return closes(told[0]!, 'The title is softer.')
  }
  if (!turn.since.join().includes('The title is smaller.')) { await held; return closes(told[1]!, 'The title is smaller.') }
  return { text: 'All three are done.' }
})
await call(noe, 'POST', `/api/canvases/${two.id}/asks`, { agent: 'Diazo', commentIds: [...two.ids].reverse() })
await check('4. Diazo solved the first, and is on the second', pins(maya), [pin('cyan', N[1]!, 'Diazo is on it'), pin('white', N[2]!, 'Next for Diazo')].sort())
await check('4. it was told the oldest first', async () => told.map((id) => two.ids.indexOf(id)), [0, 1, 2])
goOn()
await check('4. the one it forgot is not solved: a red square', pins(maya), [`M | red | ${owner}: Quieter. 1 reply. Diazo did not finish`])
await open(noe, two.id, `?comment=${two.ids[2]}`)
await check('4. its thread says why, once, with Retry', async () => [...(await lines(noe, THREAD)()), (await said(noe)()).length], ['Diazo did not finish / Diazo ended its run without closing this comment. Look at the page first, then retry. / Retry', 1])
await call(maya, 'PATCH', `/api/canvases/${two.id}`, { linkAccess: 'comment' })
await open(ines, two.id, `?comment=${two.ids[2]}`)
await check('4. who can only comment has no Retry', lines(ines, THREAD), ['Diazo did not finish / Diazo ended its run without closing this comment. Look at the page first, then retry.'])
await call(maya, 'PATCH', `/api/canvases/${two.id}`, { linkAccess: 'edit' })
await open(noe, two.id, `?comment=${two.ids[2]}`)
stub.says((turn) => (turn.since.length ? { text: 'Done.' } : closes(two.ids[2]!, 'The title is quieter.')))
await noe.evaluate((where) => [...document.querySelectorAll<HTMLElement>(`${where} button`)].find((el) => el.textContent === 'Retry')!.click(), THREAD)
await check('4. Retry: Diazo solves it', pins(maya), [])
await check('4. each solved thread has its own words', async () => {
  await open(maya, two.id)
  await maya.click('[data-head-comments]')
  await maya.evaluate(() => [...document.querySelectorAll('button')].find((el) => el.textContent?.startsWith('Resolved'))!.click())
  await wait(300)
  await maya.$$eval('[data-ask-view="comments"] [data-slot="collapsible-trigger"]', (all) => all.forEach((el) => (el as HTMLElement).click()))
  await wait(400)
  const text = await maya.$eval('[data-ask-view="comments"]', (el) => (el as HTMLElement).innerText)
  return ['softer', 'smaller', 'quieter'].map((how) => text.includes(`The title is ${how}.`))
}, [true, true, true])

/* 5: the other language, and a phone */
const rui = await person('maya@fieldnote.example', 390, 'pt-BR')
await open(rui, one.id)
await check('5. in Portuguese, on a phone', pins(rui), [free, `M | cyan | ${owner}: Smaller. Claude Code está cuidando disso`, `M | white | ${owner}: Quieter. A seguir para Claude Code`].sort())

console.log(bad ? `${bad} wrong` : 'all right')
await browser.close()
await stub.stop()
process.exit(bad ? 1 : 0)
CHECK
node_modules/.bin/tsx .playwright-mcp/DIA-145/check.mts
FIN_DU_MORCEAU
echo "######## 4. Write the script and run it"
demarrer
( time timeout 1200 bash trial/1-write-the-script-and-run-it.sh ) 2>&1 | tee trial-out/1-write-the-script-and-run-it.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-write-the-script-and-run-it.log
arreter
cat > trial/2-make-the-pictures-again.sh <<'FIN_DU_MORCEAU'
cat > .playwright-mcp/DIA-145/shots.mts <<'SHOTS'
/* Throwaway. The two pictures of the pull request, 096 in light and in dark, on the demo,
   with a thread that waits (386). */
import { fileURLToPath } from 'node:url'
import puppeteer, { type Page } from 'puppeteer-core'
const WEB = `http://localhost:${process.env.DEMO_WEB_PORT}`
const OUT = fileURLToPath(new URL('./', import.meta.url))
const b = await puppeteer.launch({ executablePath: process.env.CHROME_PATH, headless: true, args: ['--no-sandbox'] })
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
type Any = Record<string, any>
const call = (p: Page, method: string, url: string, data?: object): Promise<Any> =>
  p.evaluate(async (method, url, data) => { const res = await fetch(url, { method, headers: { 'content-type': 'application/json' }, ...(data ? { body: JSON.stringify(data) } : {}) }); if (!res.ok) throw new Error(`${url} ${res.status} ${await res.text()}`); return res.json() }, method, url, data)
const person = async () => { const p = await (await b.createBrowserContext()).newPage(); await p.evaluateOnNewDocument('globalThis.__name = (f) => f'); await p.setViewport({ width: 1440, height: 900 }); await p.goto(WEB); return p }
const [maya, ines] = [await person(), await person()]
const password = 'fieldnote-demo-only'
await call(maya, 'POST', '/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password })
/* check.mts may have made this account already */
await call(ines, 'POST', '/api/auth/sign-up/email', { email: 'ines@fieldnote.example', password, name: 'Inès' }).catch(() => call(ines, 'POST', '/api/auth/sign-in/email', { email: 'ines@fieldnote.example', password }))
const [mine, hers] = [(await call(maya, 'POST', '/api/agent-keys', { name: 'x' })).secret, (await call(ines, 'POST', '/api/agent-keys', { name: 'x' })).secret]
const agent = async (key: string, name: string, tool: string, args: object) => {
  const res = await fetch(`http://localhost:${process.env.DEMO_API_PORT}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${key}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: { agent_name: name, ...args } } }) })
  const text = await res.text()
  if (text.includes('"isError":true')) throw new Error(text.slice(0, 300))
}
const seeded = (await call(maya, 'GET', '/api/canvases') as unknown as Any[]).find((c) => c.name.startsWith('Fieldnote — Web'))!.id
const landing = (await call(maya, 'GET', `/api/canvases/${seeded}`)).frames.find((f: Any) => /landing/i.test(f.name))
const id = (await call(maya, 'POST', '/api/canvases', { name: 'Marketing site' })).id
await call(maya, 'PATCH', `/api/canvases/${id}`, { linkAccess: 'edit' })
await agent(hers, 'Codex', 'set_status', { canvas_id: id, status: 'Reading' })
await agent(hers, 'Codex', 'set_status', { canvas_id: id, status: '' })
await agent(mine, 'Claude Code', 'set_status', { canvas_id: id, status: 'Drawing the landing page' })
await agent(mine, 'Claude Code', 'create_frame', { canvas_id: id, name: 'Landing Hero', width: landing.width, height: landing.height, html: landing.html })
const frame = (await call(maya, 'GET', `/api/canvases/${id}`)).frames[0].id
const drawn: string[] = []
const page = (await call(maya, 'GET', `/api/canvases/${id}`)).pages[0].id
const now = (await call(maya, 'GET', `/api/canvases/${id}`)).frames[0]
for (const [x, y, w, note] of [[96, 330, 420, 'softer, no promise'], [96, 220, 200, 'a smaller line here'], [96, 560, 180, 'quieter, just a link']] as const) {
  const mark = await call(maya, 'POST', `/api/canvases/${id}/marks`, { pageId: page, strokes: [{ kind: 'pen', points: [0, 0.25, 0.5, 0.75, 1].map((k, i) => ({ x: x + w * k, y: y + (i % 2) * 6 })) }], frameId: frame, frame: { name: now.name, x: now.x, y: now.y, width: now.width, height: now.height, updatedAt: now.updatedAt } })
  await call(maya, 'PATCH', `/api/comments/${mark.id}/mark`, { note })
  drawn.push(mark.id)
}
await call(maya, 'POST', `/api/canvases/${id}/asks`, { agent: 'Claude Code', commentIds: drawn.slice(0, 2) })
await call(maya, 'POST', `/api/canvases/${id}/asks`, { agent: 'Codex', commentIds: drawn.slice(2) })
await agent(mine, 'Claude Code', 'get_review', { canvas_id: id, comment_ids: drawn.slice(0, 2), claim: true })
await agent(mine, 'Claude Code', 'set_status', { canvas_id: id, status: '' })
for (const theme of ['light', 'dark']) {
  await maya.evaluate((theme) => { localStorage.setItem('doop-theme', theme); localStorage.setItem('doop-locale', 'en'); localStorage.setItem('doop:onboarding', '{"dismissed":true}') }, theme)
  await maya.goto(`${WEB}/c/${id}`)
  await maya.waitForSelector('[data-frame-title]')
  await wait(1500)
  await maya.click('[data-head-comments]')
  await maya.waitForFunction(() => document.querySelectorAll('[data-ask-view="comments"] [data-agent-line]').length === 3)
  await maya.mouse.move(330, 600)
  await wait(900)
  await maya.screenshot({ path: `${OUT}096-1440-${theme}.png` as `${string}.png` })
  /* and one thread, as in 386 */
  await maya.goto(`${WEB}/c/${id}?comment=${drawn[2]}`)
  await maya.waitForSelector('[data-comment-popover] [data-agent-line]')
  await maya.mouse.move(330, 600)
  await wait(1200)
  await maya.screenshot({ path: `${OUT}386-1440-${theme}.png` as `${string}.png` })
}
await b.close()
SHOTS
node_modules/.bin/tsx .playwright-mcp/DIA-145/shots.mts
FIN_DU_MORCEAU
echo "######## 6. Make the pictures again"
demarrer
( time timeout 1200 bash trial/2-make-the-pictures-again.sh ) 2>&1 | tee trial-out/2-make-the-pictures-again.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/2-make-the-pictures-again.log
arreter
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
