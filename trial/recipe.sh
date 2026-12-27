set +e
mkdir -p trial-out
bun install --frozen-lockfile
export CHROME_PATH="${CHROME_PATH:-$(./node_modules/.bin/browsers install "chrome@$(cat .chrome-version)" --path "$HOME/.cache/doop-chrome" | sed 's/^[^ ]* //' | tail -1)}"
"$CHROME_PATH" --version

export DEMO_API_PORT=4587
export DEMO_WEB_PORT=4487

demarrer() {
  set -a
export DOOP_CUSTOM_PROVIDER_PRIVATE_HOSTS=true
export DEMO_API_PORT=4587 DEMO_WEB_PORT=4487
node_modules/.bin/tsx scripts/seed-demo.ts > /tmp/dia171-demo.log 2>&1 &
DEMO_PID=$!
for i in $(seq 1 60); do grep -q 'demo ready' /tmp/dia171-demo.log && break; sleep 2; done; tail -1 /tmp/dia171-demo.log

  set +a
}
arreter() { pkill -f seed-demo; sleep 1; pkill -9 -f 'seed-demo|vite|server/index' ; sleep 1; }
cat > trial/1-write-the-script-and-run-it.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-171
cat > .playwright-mcp/DIA-171/check.mts <<'CHECK'
/* Throwaway. A comment that waits is given to Diazo, on the demo: three people in real pages, an
   outside agent over MCP on keys that this script makes there, and Diazo on a small model that waits
   for the script. It reads the screen and the server, never the name of a class. Demo data only. */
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


const AGENT = 'Claude Code'
/** What the agent reads. A refusal is an answer too. */
async function agent(key: string, tool: string, args: object): Promise<string> {
  const res = await fetch(`http://localhost:${process.env.DEMO_API_PORT ?? 4410}/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${key}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: { agent_name: AGENT, ...args } } }),
  })
  return res.text()
}
const LIST = '[data-ask-view="comments"]', THREAD = '[data-comment-popover]', GIVE = '[data-give-to-diazo]'
/** The lines that say who is on a comment, with what is under them. */
const lines = (page: Page, where: string) => () =>
  page.$$eval(`${where} [data-agent-line]`, (all) => all.map((el) => {
    const heard = [...el.querySelectorAll('.sr-only')].map((one) => one.textContent)
    return (el as HTMLElement).innerText.split('\n').filter((line) => line.trim() && !heard.includes(line)).join(' / ')
  }))
async function open(page: Page, canvas: string, hash = '') {
  await page.goto(`${WEB}/c/${canvas}${hash}`, { waitUntil: 'domcontentloaded', timeout: 30_000 })
  await page.waitForSelector('[data-comment-pin]')
  await wait(1000)
}
/** A real press in the middle of what one sees. */
async function press(page: Page, selector: string) {
  const el = (await page.waitForSelector(selector, { visible: true }))!
  await el.scrollIntoView()
  await wait(400)
  const { x, y, width, height } = (await el.boundingBox())!
  await page.mouse.click(x + width / 2, y + height / 2)
}

const maya = await person('maya@fieldnote.example')
const ines = await person()
await call(ines, 'POST', '/api/auth/sign-up/email', { email: 'ines@fieldnote.example', password: PASSWORD, name: 'Inès Rivera' })
/* somebody who has a small model and no other */
const stub = await StubModel.start()
const noe = await person()
await call(noe, 'POST', '/api/auth/sign-up/email', { email: 'noe@fieldnote.example', password: PASSWORD, name: 'Noé Marin' })
await call(noe, 'POST', '/api/custom-providers', { name: 'Small model', apiType: 'openai-chat', baseUrl: `${stub.origin}/v1`, apiKey: 'stub', models: [{ id: 'stub-1', vision: false }] })
/* Diazo holds what it has until the script lets it go */
stub.says(async (turn) => {
  if (turn.since.length) return { text: 'Done.' }
  await wait(120_000)
  return { text: 'Done.' }
})

const NOTES = ['Softer', 'Smaller', 'Quieter']
/** A canvas with three comments, asked of Claude Code by Maya. */
async function board(name: string) {
  const canvas = await call(maya, 'POST', '/api/canvases', { name })
  await call(maya, 'PATCH', `/api/canvases/${canvas.id}`, { linkAccess: 'edit' })
  const ids: string[] = []
  for (const [i, text] of NOTES.entries()) ids.push((await call(maya, 'POST', `/api/canvases/${canvas.id}/comments`, { pageId: canvas.pages[0].id, x: 60 + 90 * i, y: 100, text })).id)
  await call(maya, 'POST', `/api/canvases/${canvas.id}/asks`, { agent: AGENT, commentIds: ids })
  return { id: canvas.id as string, ids }
}
const asks = async (canvas: string) =>
  ((await call(maya, 'GET', `/api/canvases/${canvas}/runs`)) as Any[])
    .filter((run) => run.asked)
    .map((run) => `${run.agent}, for ${run.owner.name.split(' ')[0]}: ${run.asked.comments.length}, ${run.state}`)
    .sort()
/** Who a comment was asked of, as the thread of a page that opens now says it. */
const who = async (canvas: string, id: string) => { await open(ines, canvas, `?comment=${id}`); return (await lines(ines, THREAD)())[0] }
const later = (page: Page, minutes: number) => page.evaluate((ms) => { const now = Date.now.bind(Date); Date.now = () => now() + ms }, minutes * 60_000)
const newKey = () => call(maya, 'POST', '/api/agent-keys', { name: 'Agent of the check' })

/* 1: the button, the words, and the roles */
const one = await board('Marketing site')
await open(noe, one.id)
await noe.click('[data-head-comments]')
const waits = `Waiting for ${AGENT}`
await check('1. in the list, under each comment that waits', lines(noe, LIST), NOTES.map(() => `${waits} / Give it to Diazo`))
await later(noe, 24)
await check('2. 24 minutes later, on the same page, untouched', lines(noe, LIST), NOTES.map(() => `${waits} / Asked 24 min ago, not picked up yet. / Give it to Diazo`))
await open(noe, one.id, `?comment=${one.ids[0]}`)
await check('1. in the thread', lines(noe, THREAD), [`${waits} / Asked just now, not picked up yet. / Give it to Diazo`])
await call(maya, 'PATCH', `/api/canvases/${one.id}`, { linkAccess: 'comment' })
await open(ines, one.id, `?comment=${one.ids[0]}`)
await check('4. who can only comment reads it, with no button', lines(ines, THREAD), [`${waits} / Asked just now, not picked up yet.`])
await call(maya, 'PATCH', `/api/canvases/${one.id}`, { linkAccess: 'view' })
await open(ines, one.id, `?comment=${one.ids[0]}`)
await check('4. who can only look too', lines(ines, THREAD), [`${waits} / Asked just now, not picked up yet.`])
await call(maya, 'PATCH', `/api/canvases/${one.id}`, { linkAccess: 'edit' })

/* 3: one of three to Diazo, and the agent comes back */
await open(noe, one.id, `?comment=${one.ids[1]}`)
await press(noe, `${THREAD} ${GIVE}`)
await check('1. pressed in the thread: Diazo has it', () => who(one.id, one.ids[1]!), 'Diazo is on it')
await check('1. Diazo starts at once, and the thread that is open says it', lines(noe, THREAD), ['Diazo is on it'])
await check('1. one run of Noé for Diazo; the other one goes on with two', () => asks(one.id), [`${AGENT}, for Maya: 2, queued`, 'Diazo, for Noé: 1, running'])
const key = await newKey()
const first = await agent(key.secret, 'get_canvas', { canvas_id: one.id })
await check('5. the agent comes back and reads that two are asked of it, and who has the third', async () => [first.includes('ASKED OF YOU'), first.includes('2 comments'), first.includes('NOT YOURS ANY MORE')], [true, true, true])
const refused = await agent(key.secret, 'resolve_comment', { canvas_id: one.id, comment_id: one.ids[1] })
await check('1. it cannot solve the one Diazo has, and reads its name', async () => [refused.includes('"isError":true'), refused.includes('Diazo')], [true, true])
await agent(key.secret, 'get_review', { canvas_id: one.id, claim: true, comment_ids: [one.ids[0], one.ids[2]], include_images: false })
await check('5. it takes the two that are left', () => asks(one.id), [`${AGENT}, for Maya: 2, running`, 'Diazo, for Noé: 1, running'])

/* 3: its key is taken away in the settings */
await open(maya, one.id, `?comment=${one.ids[0]}`)
await check('3. it is on it, with nothing to give', lines(maya, THREAD), [`${AGENT} is on it`])
await call(maya, 'DELETE', `/api/agent-keys/${key.id ?? key.key?.id}`)
await check('3. disconnected: it waits again, at once, on the open page', lines(maya, THREAD), [`${waits} / It was disconnected. / Give it to Diazo`])
await check('3. the run says so', async () => ((await call(maya, 'GET', `/api/canvases/${one.id}/runs`)) as Any[]).filter((run) => run.agent === AGENT && run.asked).map((run) => [run.state, run.asked.disconnected]), [['queued', true]])
const again = await newKey()
await agent(again.secret, 'get_canvas', { canvas_id: one.id })
await check('3. connected again: the words go', lines(maya, THREAD), [`${waits} / It went quiet. This has waited less than a minute since. / Give it to Diazo`])

/* 2 and 3: the run, on a page that stays open */
const two = await board('Nobody came')
const run = '[data-run-detail]', card = '[data-run-card="queued"]'
/** The two sentences and the buttons of a run whose agent did not come. */
const block = (page: Page, where: string) => () => page.$$eval(`${where} [data-nobody-came], ${where}[data-nobody-came]`, (all) => all.map((el) => (el as HTMLElement).innerText.split('\n').filter((line) => line.trim()).join(' / ')))
const toRun = async (page: Page) => { await press(page, '[data-ask-runs]'); await press(page, '[data-run-row]'); await page.waitForSelector(run); await wait(600) }
await open(maya, two.id)
await toRun(maya)
await check('2. under ten minutes the run says nothing more', block(maya, run), [])
await later(maya, 24)
await check('2. then for how long, and the way out', block(maya, run), [`${AGENT} has not looked yet / Your 3 comments have waited 24 minutes. / Give them to Diazo`])
await maya.click('[data-right-column] [role="tab"][id$="-trigger-settings"]')
await check('2. the card above the bar, once Agent is out of view', block(maya, card), [`${AGENT} has not looked yet / Your 3 comments have waited 24 minutes. / Give them to Diazo / Stop`])
const taker = await newKey()
await agent(taker.secret, 'get_review', { canvas_id: two.id, claim: true, comment_ids: two.ids, include_images: false })
await call(maya, 'DELETE', `/api/agent-keys/${taker.id}`)
await open(maya, two.id)
await toRun(maya)
const gone = `${AGENT} was disconnected / Your 3 comments are still on the page.`
await check('3. disconnected: the run says so at once', block(maya, run), [`${gone} / Connect it again / Give them to Diazo`])
await call(maya, 'PATCH', `/api/canvases/${two.id}`, { linkAccess: 'edit' })
await open(noe, two.id)
await toRun(noe)
await check('3. somebody else reads whose they are, and cannot connect it', async () => (await block(noe, run)()).map((words) => words.replace(/^.*disconnected \/ \S.*’s 3/, 'theirs: 3')), ['theirs: 3 comments are still on the page. / Give them to Diazo'])
await press(maya, `${run} [data-connect-again]`)
await check('3. "Connect it again" opens Connect AI', () => maya.$$eval('[role="dialog"]', (all) => all.length), 1)
await maya.keyboard.press('Escape')
await press(noe, `${run} ${GIVE}`)
await check('1. all three given: the first run ends, and one run of Noé has them', () => asks(two.id), [`${AGENT}, for Maya: 0, stopped`, 'Diazo, for Noé: 3, running'])
await check('1. and it says who has them', () => maya.$eval('[data-run-standing]', (el) => el.textContent!.includes('gave the comments to Diazo')), true)

/* 6: Portuguese, on a phone */
const rui = await person('maya@fieldnote.example', 390, 'pt-BR')
await open(rui, one.id, `?comment=${one.ids[2]}`)
await check('6. in Portuguese, on a phone', async () => (await lines(rui, THREAD)()).map((line) => line.split(' / ').at(-1)), ['Dê ao Diazo'])
await check('6. the button is whole in the window', () => rui.$eval(`${THREAD} ${GIVE}`, (el) => { const { left, right } = el.getBoundingClientRect(); return left >= 0 && right <= innerWidth && el.scrollWidth <= el.clientWidth }), true)

console.log(bad ? `${bad} wrong` : 'all right')
await browser.close()
process.exit(bad ? 1 : 0)
CHECK
node_modules/.bin/tsx .playwright-mcp/DIA-171/check.mts
FIN_DU_MORCEAU
echo "######## 4. Write the script and run it"
demarrer
( time timeout 1200 bash trial/1-write-the-script-and-run-it.sh ) 2>&1 | tee trial-out/1-write-the-script-and-run-it.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-write-the-script-and-run-it.log
arreter
cat > trial/2-make-the-pictures-again.sh <<'FIN_DU_MORCEAU'
cat > .playwright-mcp/DIA-171/shots.mts <<'SHOTS'
/* Throwaway. The picture of the pull request, on the demo: three comments that wait for an agent that
   has not come for 24 minutes (291), a thread that waits (386), and the same thread on a phone. */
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
/* its own work is over, and it leaves the canvas after 20 seconds */
await agent(mine, 'Claude Code', 'set_status', { canvas_id: id, status: '' })
await wait(25_000)
await call(maya, 'POST', `/api/canvases/${id}/asks`, { agent: 'Claude Code', commentIds: drawn })
/* the clock of the page is 24 minutes later, or nine for the thread of 386 */
let shifted = ''
const open = async (path: string, minutes: number) => {
  if (shifted) await maya.removeScriptToEvaluateOnNewDocument(shifted)
  shifted = (await maya.evaluateOnNewDocument(`{ const now = Date.now; Date.now = () => now() + ${minutes * 60_000} }`)).identifier
  await maya.goto(`${WEB}${path}`)
  await maya.waitForSelector('[data-frame-title]')
  await wait(1500)
}
const shot = async (name: string) => { await maya.mouse.move(330, 600); await wait(1200); await maya.screenshot({ path: `${OUT}${name}.png` as `${string}.png` }) }
await maya.evaluate(() => { localStorage.setItem('doop-theme', 'light'); localStorage.setItem('doop-locale', 'en'); localStorage.setItem('doop:onboarding', '{"dismissed":true}') })
await open(`/c/${id}`, 24)
await maya.click('[data-head-comments]')
await maya.waitForFunction(() => document.querySelectorAll('[data-ask-view="comments"] [data-give-to-diazo]').length === 3)
await shot('291-list-1440-light')
await open(`/c/${id}?comment=${drawn[0]}`, 9)
await maya.waitForSelector('[data-comment-popover] [data-give-to-diazo]')
await shot('386-1440-light')
await open(`/c/${id}`, 24)
await maya.click('[data-ask-runs]')
await (await maya.waitForSelector('[data-run-row][data-run-state="queued"]'))!.click()
await maya.waitForSelector('[data-run-detail] [data-nobody-came]')
await shot('291-run-1440-light')
await maya.click('[data-right-column] [role="tab"][id$="-trigger-settings"]')
await maya.waitForSelector('[data-run-card][data-nobody-came]')
await shot('291-card-1440-light')
/* the third square: it takes them, and its key goes */
await agent(mine, 'Claude Code', 'get_review', { canvas_id: id, comment_ids: drawn, claim: true, include_images: false })
for (const { id: key } of (await call(maya, 'GET', '/api/agent-keys')) as unknown as Any[]) await call(maya, 'DELETE', `/api/agent-keys/${key}`)
await open(`/c/${id}`, 0)
await maya.click('[data-ask-runs]')
await (await maya.waitForSelector('[data-run-row][data-run-state="queued"]'))!.click()
await maya.waitForSelector('[data-connect-again]')
await shot('291-disconnected-1440-light')
await maya.setViewport({ width: 390, height: 844 })
await open(`/c/${id}?comment=${drawn[0]}`, 9)
await maya.waitForSelector('[data-comment-popover] [data-give-to-diazo]')
await shot('386-390-light')
await b.close()
SHOTS
node_modules/.bin/tsx .playwright-mcp/DIA-171/shots.mts
FIN_DU_MORCEAU
echo "######## 6. Make the pictures again"
demarrer
( time timeout 1200 bash trial/2-make-the-pictures-again.sh ) 2>&1 | tee trial-out/2-make-the-pictures-again.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/2-make-the-pictures-again.log
arreter
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
