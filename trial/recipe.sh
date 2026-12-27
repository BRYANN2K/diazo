set +e
mkdir -p trial-out
bun install --frozen-lockfile
export CHROME_PATH="${CHROME_PATH:-$(./node_modules/.bin/browsers install "chrome@$(cat .chrome-version)" --path "$HOME/.cache/doop-chrome" | sed 's/^[^ ]* //' | tail -1)}"
"$CHROME_PATH" --version

export DEMO_API_PORT=4569
export DEMO_WEB_PORT=4469

demarrer() {
  set -a
export DEMO_API_PORT=4569 DEMO_WEB_PORT=4469
node_modules/.bin/tsx scripts/seed-demo.ts > /tmp/dia169-demo.log 2>&1 &
DEMO_PID=$!
for i in $(seq 1 60); do grep -q 'demo ready' /tmp/dia169-demo.log && break; sleep 2; done; tail -1 /tmp/dia169-demo.log

  set +a
}
arreter() { pkill -f seed-demo; sleep 1; pkill -9 -f 'seed-demo|vite|server/index' ; sleep 1; }
cat > trial/1-write-the-script-and-run-it.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-169
cat > .playwright-mcp/DIA-169/check.mts <<'CHECK'
/* Throwaway. A name in a comment as a tag, on the demo: real pages, real keys, the real server.
   Colours and letters are read in pictures of the page, never from the name of a class. Demo data only. */
import { existsSync } from 'node:fs'
import puppeteer, { type Page } from 'puppeteer-core'
import { screenPixels } from '../../tests/screenPixels.ts'

const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const API = `http://localhost:${process.env.DEMO_API_PORT ?? 4410}`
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
const call = (page: Page, method: string, url: string, data?: object): Promise<Any> =>
  page.evaluate(async (method, url, data) => {
    const res = await fetch(url, { method, headers: { 'content-type': 'application/json' }, ...(data ? { body: JSON.stringify(data) } : {}) })
    if (!res.ok) throw new Error(`${method} ${url}: ${res.status} ${await res.text()}`)
    return res.json()
  }, method, url, data)
const PASSWORD = 'fieldnote-demo-only'
async function person(email: string, name?: string): Promise<Page> {
  const page = await (await browser.createBrowserContext()).newPage()
  page.setDefaultTimeout(8000)
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.evaluateOnNewDocument(() => {
    localStorage.setItem('doop-locale', 'en')
    localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  })
  await page.setViewport({ width: 1440, height: 900 })
  await page.goto(WEB, { timeout: 30_000 }) // the first page of a fresh demo is built as it is asked for
  await call(page, 'POST', `/api/auth/${name ? 'sign-up' : 'sign-in'}/email`, { email, password: PASSWORD, ...(name ? { name } : {}) })
  return page
}

/* ---- what is on the screen ---- */
const LAYER = '[data-names-behind]', WINDOW = '[data-mark-window]', THREAD = '[data-comment-popover]', LIST = '[data-right-column] [data-ask-view="comments"]'
const GROUNDS = { yellow: '#ffff2d', pink: '#f3c4d4', cyan: '#10cbff' }
const rgb = (pixel: string) => [1, 3, 5].map((at) => parseInt(pixel.slice(at, at + 2), 16))
const light = (pixel: string) => rgb(pixel).reduce((sum, one) => sum + one, 0) / 3
const near = (a: string, b: string) => rgb(a).every((one, i) => Math.abs(one - rgb(b)[i]!) <= 3)
/** Each place where these words are, its colour and that of its letters. The place is found by the
 *  words themselves, so a name that is no tag is read too. */
async function look(page: Page, inside: string, name: string): Promise<string[]> {
  const places = await page.$$eval(inside, (boxes, name) => boxes.flatMap((box) => {
    const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT)
    const found: { x: number; y: number; width: number; height: number }[] = []
    while (walk.nextNode()) {
      const node = walk.currentNode as Text
      const range = document.createRange()
      for (let at = node.data.indexOf(name); at >= 0; at = node.data.indexOf(name, at + 1)) {
        range.setStart(node, at)
        range.setEnd(node, at + name.length)
        for (const { x, y, width, height } of range.getClientRects()) if (width > 4) found.push({ x, y, width, height })
      }
    }
    return found
  }), name)
  const seen: string[] = []
  for (const place of places) {
    const pixels = (await screenPixels(page, place)).flat()
    const ground = Object.entries(GROUNDS).find(([, colour]) => pixels.filter((one) => near(one, colour)).length > pixels.length / 3)
    const isBlack = Math.min(...pixels.map(light)) < 40 && !pixels.some((one) => near(one, '#f4f4f5'))
    seen.push(ground ? `${ground[0]}, ${isBlack ? 'black' : 'not black'}` : 'plain')
  }
  return seen
}
/** Points of the letters that the field would draw at another place than its layer does. */
async function moved(page: Page, field: string): Promise<number> {
  await page.$eval(field, (el) => Object.assign(el, { spellcheck: false }))
  const { x, y, width, height } = await page.$eval(field, (el) => {
    const { x, y } = el.getBoundingClientRect()
    const [left, beside] = el instanceof HTMLTextAreaElement ? [4, 78] : [8, 16]
    return { x: x + left, y: y + 4, width: el.clientWidth - beside, height: el.clientHeight - 8 }
  })
  const quiet = await page.addStyleTag({ content: `${field} { caret-color: transparent !important }` })
  await wait(80)
  const tagged = await screenPixels(page, { x, y, width, height })
  const own = await page.addStyleTag({ content: `${LAYER} { visibility: hidden } ${field} { -webkit-text-fill-color: currentcolor !important }` })
  await wait(80)
  const plain = await screenPixels(page, { x, y, width, height })
  for (const style of [own, quiet]) await style.evaluate((el) => (el as unknown as HTMLElement).remove())
  if (plain.flat().filter((one) => light(one) < 60).length < 40) throw new Error('the field has no letters')
  const off = (a: string, b: string) => light(a) < 60 && light(b) > 160
  return tagged.flatMap((row, y) => row.filter((one, x) => off(one, plain[y]![x]!) || off(plain[y]![x]!, one))).length
}

/* ---- the people, the agent, the canvas ---- */
const LONG = 'Maria da Conceição Albuquerque de Vasconcelos'
const [maya, ines, lou, eve] = [await person('maya@fieldnote.example'), await person('ines@fieldnote.example', 'Inès Rivera'), await person('lou@fieldnote.example', 'Lou Bernard'), await person('eve@fieldnote.example', 'Eve')]
await person('maria@fieldnote.example', LONG)
const id: string = (await call(maya, 'POST', '/api/canvases', { name: 'Names' })).id
await call(maya, 'PATCH', `/api/canvases/${id}`, { linkAccess: 'comment' })
for (const who of ['ines', 'lou', 'maria']) await call(maya, 'POST', `/api/canvases/${id}/members`, { email: `${who}@fieldnote.example` })
const key = (await call(maya, 'POST', '/api/agent-keys', { name: 'check' })).secret
async function agent(name: string, tool: string, args: object) {
  const res = await fetch(`${API}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${key}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: { agent_name: name, canvas_id: id, ...args } } }) })
  const text = await res.text()
  if (text.includes('"isError":true')) throw new Error(text.slice(0, 300))
}
await agent('Claude Code', 'create_frame', { name: 'Hero', width: 600, height: 560, html: '<body style="margin:0"><h1 style="margin:0;height:300px">Hero</h1><p>Below</p></body>' })
await agent('Codex', 'set_status', { status: 'Reading' })
const frame: string = (await call(maya, 'GET', `/api/canvases/${id}`)).frames[0].id
const open = async (page: Page) => {
  await page.goto(`${WEB}/c/${id}`)
  await page.waitForSelector('[data-frame-surface] iframe')
}
const pin = (words: string) => `[data-comment-pin][aria-label*="${words}"]`

/* 1. the window, with real keys, then the comment as the server has it */
await open(maya)
await wait(800)
const box = (await (await maya.$('[data-frame-surface]'))!.boundingBox())!
await maya.keyboard.press('m')
await maya.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3)
await maya.mouse.down()
await maya.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.3, { steps: 6 })
await maya.mouse.up()
await maya.waitForSelector(`${WINDOW} textarea:focus`)
await maya.keyboard.type('@Inès Rivera or @Codex, @Claude Code, @Maya Lindqvist @Nobody x@lou.dev')
const inWindow = `${WINDOW} ${LAYER}`
await check('1. the window: somebody else', () => look(maya, inWindow, '@Inès'), ['pink, black'])
await check('1. the window: oneself', () => look(maya, inWindow, '@Maya'), ['yellow, black'])
await check('1. the window: the first agent', () => look(maya, inWindow, '@Codex'), ['cyan, black'])
await check('1. the window: the second agent', () => look(maya, inWindow, '@Claude'), ['cyan, black'])
await check('1. the window: a name of nobody', () => look(maya, inWindow, '@Nobody'), ['plain'])
await check('1. the window: an e-mail address', () => look(maya, inWindow, 'x@lou.dev'), ['plain'])
await check('1. the window: no letter moved', () => moved(maya, `${WINDOW} textarea`), 0)
await maya.keyboard.press('Enter')
await maya.waitForSelector(WINDOW, { hidden: true })

/* 2. one thread, two readers, in the thread and in the list */
const root = await call(ines, 'POST', `/api/frames/${frame}/comments`, { selector: 'p', x: 90, y: 420, text: '@Maya Lindqvist, is it softer? @Lou Bernard' })
await call(maya, 'POST', `/api/comments/${root.id}/replies`, { text: '@Claude Code two words, then @Inès Rivera reads it' })
const wanted = { maya: ['yellow', 'pink', 'cyan', 'pink'], ines: ['pink', 'pink', 'cyan', 'yellow'] }
for (const [who, page] of [['maya', maya], ['ines', ines]] as const) {
  await open(page)
  await page.click('[data-head-comments]')
  await page.waitForSelector(pin('is it softer'))
  const [a, b, c, d] = wanted[who].map((colour) => [`${colour}, black`])
  const row = `${LIST} [role="button"]`
  await check(`2. ${who} reads, the list: @Maya`, async () => (await look(page, row, '@Maya Lindqvist')).slice(0, 1), a)
  await check(`2. ${who} reads, the list: @Lou`, () => look(page, row, '@Lou'), b)
  await page.click(pin('is it softer'))
  await page.waitForSelector(THREAD)
  const words = `${THREAD} ol`
  await check(`2. ${who} reads, the thread: @Maya`, () => look(page, words, '@Maya'), a)
  await check(`2. ${who} reads, the thread: @Lou`, () => look(page, words, '@Lou'), b)
  await check(`2. ${who} reads, the thread: @Claude Code`, () => look(page, words, '@Claude Code'), c)
  await check(`2. ${who} reads, the thread: @Inès`, () => look(page, words, '@Inès'), d)
}

/** Escape closes the list of names first, when it is open, then the thread. */
async function closeThread(page: Page) {
  for (let i = 0; i < 4 && (await page.$(THREAD)); i++) {
    await page.keyboard.press('Escape')
    await wait(300)
  }
  await page.waitForSelector(THREAD, { hidden: true })
}

/* 3. somebody who can only comment calls no agent */
await call(eve, 'POST', `/api/frames/${frame}/comments`, { selector: 'h1', x: 20, y: 20, text: 'From Eve: @Claude Code and @Inès Rivera' })
await closeThread(maya)
await maya.waitForSelector(pin('From Eve'))
await maya.click(pin('From Eve'))
await maya.waitForFunction((el) => document.querySelector(el)?.textContent?.includes('From Eve'), {}, `${THREAD} ol`)
await check('3. a commenter: the name of an agent', () => look(maya, `${THREAD} ol`, '@Claude Code'), ['plain'])
await check('3. a commenter: the name of a person', () => look(maya, `${THREAD} ol`, '@Inès'), ['pink, black'])

/* 4. the field of a thread: the letters, a long name, the scroll, the dark */
const field = `${THREAD} textarea`, inField = `${THREAD} ${LAYER}`
await maya.click(field)
const write = async (page: Page, sel: string, text: string) => {
  await page.click(sel)
  await page.$eval(sel, (el) => (el as HTMLTextAreaElement).select())
  await page.keyboard.press('Backspace')
  for (const [i, line] of text.split('\n').entries()) {
    if (i) { await page.keyboard.down('Shift'); await page.keyboard.press('Enter'); await page.keyboard.up('Shift') }
    await page.keyboard.type(line)
  }
}
await write(maya, field, `Two  spaces, (@Inès Rivera) and @Codex\n`)
await check('4. two spaces, a bracket, an empty last line: no letter moved', () => moved(maya, field), 0)
await write(maya, field, `Could this be softer for @${LONG}, please`)
await check('4. a long name on two lines: each has its ground', async () => {
  const seen = await look(maya, inField, `@${LONG}`)
  return [seen.length > 1, ...new Set(seen)]
}, [true, 'pink, black'])
await check('4. a long name: no letter moved', () => moved(maya, field), 0)
await maya.evaluate((sel) => {
  const el = document.querySelector<HTMLTextAreaElement>(sel)!
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(el, Array.from({ length: 12 }, (_, i) => `${i} for @Codex`).join('\n'))
  el.dispatchEvent(new Event('input', { bubbles: true }))
}, field)
await maya.$eval(field, (el) => el.scrollTo({ top: 41 }))
await check('4. the field scrolls', () => maya.$eval(field, (el) => el.scrollTop), 41)
await check('4. and the letters with it, to the pixel', () => moved(maya, field), 0)
await maya.evaluate(() => document.documentElement.classList.add('dark'))
await write(maya, field, '@Maya Lindqvist @Inès Rivera @Codex')
for (const [name, colour] of [['@Maya', 'yellow'], ['@Inès', 'pink'], ['@Codex', 'cyan']] as const)
  await check(`4. in the dark, the field: ${name}`, () => look(maya, inField, name), [`${colour}, black`])
await check('4. in the dark, the thread: @Inès', () => look(maya, `${THREAD} ol`, '@Inès'), ['pink, black'])

/* 5. the field of the list */
await maya.evaluate(() => document.documentElement.classList.remove('dark'))
await closeThread(maya)
if (!(await maya.$(LIST))) await maya.click('[data-head-comments]')
await maya.waitForSelector(`${LIST} input`)
await maya.click(`${LIST} input`)
await maya.keyboard.type('Hey @Inès Rivera')
await check('5. the field of the list: a name', () => look(maya, `${LIST} ${LAYER}`, '@Inès'), ['pink, black'])
await check('5. the field of the list: no letter moved', () => moved(maya, `${LIST} input`), 0)

console.log(bad ? `${bad} NO` : 'all right')
await browser.close()
process.exit(bad ? 1 : 0)
CHECK
node_modules/.bin/tsx .playwright-mcp/DIA-169/check.mts
FIN_DU_MORCEAU
echo "######## 4. Write the script and run it"
demarrer
( time timeout 1200 bash trial/1-write-the-script-and-run-it.sh ) 2>&1 | tee trial-out/1-write-the-script-and-run-it.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-write-the-script-and-run-it.log
arreter
cat > trial/2-make-the-two-pictures-again.sh <<'FIN_DU_MORCEAU'
cat > .playwright-mcp/DIA-169/shots.mts <<'SHOTS'
/* Throwaway. The two pictures of the pull request, on the demo: a thread with the three colours,
   in light and in dark, at 1440. Demo data only. */
import { fileURLToPath } from 'node:url'
import puppeteer, { type Page } from 'puppeteer-core'
const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`, API = `http://localhost:${process.env.DEMO_API_PORT ?? 4410}`
const OUT = fileURLToPath(new URL('./', import.meta.url))
const b = await puppeteer.launch({ executablePath: process.env.CHROME_PATH, headless: true, args: ['--no-sandbox'] })
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
type Any = Record<string, any>
const call = (p: Page, method: string, url: string, data?: object): Promise<Any> =>
  p.evaluate(async (method, url, data) => { const res = await fetch(url, { method, headers: { 'content-type': 'application/json' }, ...(data ? { body: JSON.stringify(data) } : {}) }); if (!res.ok) throw new Error(`${url} ${res.status} ${await res.text()}`); return res.json() }, method, url, data)
const password = 'fieldnote-demo-only'
const person = async (email: string, name?: string) => {
  const p = await (await b.createBrowserContext()).newPage()
  await p.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await p.setViewport({ width: 1440, height: 900 }); await p.goto(WEB)
  await call(p, 'POST', `/api/auth/${name ? 'sign-up' : 'sign-in'}/email`, { email, password, ...(name ? { name } : {}) })
  return p
}
const maya = await person('maya@fieldnote.example'), ines = await person('ines@fieldnote.example', 'Inès Rivera')
await person('lou@fieldnote.example', 'Lou Bernard')
const secret = (await call(maya, 'POST', '/api/agent-keys', { name: 'x' })).secret
const agent = async (tool: string, args: object) => {
  const res = await fetch(`${API}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${secret}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: { agent_name: 'Claude Code', ...args } } }) })
  const text = await res.text(); if (text.includes('"isError":true')) throw new Error(text.slice(0, 300))
}
const seeded = (await call(maya, 'GET', '/api/canvases') as unknown as Any[]).find((c) => c.name.startsWith('Fieldnote — Web'))!.id
const landing = (await call(maya, 'GET', `/api/canvases/${seeded}`)).frames.find((f: Any) => /customer|story|landing/i.test(f.name))
const id = (await call(maya, 'POST', '/api/canvases', { name: 'Marketing site' })).id
for (const email of ['ines@fieldnote.example', 'lou@fieldnote.example']) await call(maya, 'POST', `/api/canvases/${id}/members`, { email })
await agent('create_frame', { canvas_id: id, name: 'Landing Hero', width: landing.width, height: landing.height, html: landing.html })
await agent('set_status', { canvas_id: id, status: '' })
const frame = (await call(maya, 'GET', `/api/canvases/${id}`)).frames[0].id
const root = await call(ines, 'POST', `/api/frames/${frame}/comments`, { selector: 'h1', x: 330, y: 330, text: '@Maya Lindqvist can we say it softer? “By Monday” is a promise.' })
await call(maya, 'POST', `/api/comments/${root.id}/replies`, { text: 'Yes. @Claude Code try two versions, and @Lou Bernard picks one.' })
for (const theme of ['light', 'dark']) {
  await maya.evaluate((theme) => { localStorage.setItem('doop-theme', theme); localStorage.setItem('doop-locale', 'en'); localStorage.setItem('doop:onboarding', '{"dismissed":true}') }, theme)
  await maya.goto(`${WEB}/c/${id}`)
  await maya.waitForSelector('[data-frame-surface] iframe')
  await wait(1500)
  await maya.click('[data-head-comments]')
  await wait(400)
  await maya.click('[data-comment-pin]')
  await maya.waitForFunction(() => document.querySelectorAll('[data-comment-popover] [data-mention]').length === 3)
  await maya.click('[data-comment-popover] textarea')
  if (theme === 'light') await maya.keyboard.type('@Inès Rivera both are here')
  await maya.mouse.move(330, 600)
  await wait(700)
  await maya.screenshot({ path: `${OUT}386-1440-${theme}.png` as `${string}.png` })
}
await b.close()
SHOTS
node_modules/.bin/tsx .playwright-mcp/DIA-169/shots.mts
FIN_DU_MORCEAU
echo "######## 6. Make the two pictures again"
demarrer
( time timeout 1200 bash trial/2-make-the-two-pictures-again.sh ) 2>&1 | tee trial-out/2-make-the-two-pictures-again.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/2-make-the-two-pictures-again.log
arreter
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
