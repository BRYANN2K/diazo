set +e
mkdir -p trial-out
bun install --frozen-lockfile
export CHROME_PATH="${CHROME_PATH:-$(./node_modules/.bin/browsers install "chrome@$(cat .chrome-version)" --path "$HOME/.cache/doop-chrome" | sed 's/^[^ ]* //' | tail -1)}"
"$CHROME_PATH" --version

export DEMO_API_PORT=4588
export DEMO_WEB_PORT=4488

demarrer() {
  set -a
export DOOP_CUSTOM_PROVIDER_PRIVATE_HOSTS=true
export DEMO_API_PORT=4588 DEMO_WEB_PORT=4488
node_modules/.bin/tsx scripts/seed-demo.ts > /tmp/dia146-demo.log 2>&1 &
DEMO_PID=$!
for i in $(seq 1 60); do grep -q 'demo ready' /tmp/dia146-demo.log && break; sleep 2; done; tail -1 /tmp/dia146-demo.log

  set +a
}
arreter() { pkill -f seed-demo; sleep 1; pkill -9 -f 'seed-demo|vite|server/index' ; sleep 1; }
cat > trial/1-write-the-script-and-run-it.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-146
cat > .playwright-mcp/DIA-146/check.mts <<'CHECK'
/* Throwaway. A comment that an agent did not do, on the demo: people in real pages, outside agents over MCP on
   keys that this script makes there, and Diazo on a small model that says what the script wants.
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

/** Read until it is what it should be, for eight seconds at most. */
async function check(what: string, read: () => Promise<unknown>, wanted: unknown) {
  const until = Date.now() + 8000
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
async function call(page: Page, method: string, url: string, data?: object): Promise<Any> {
  const { status, text } = await page.evaluate(
    async (method, url, data) => {
      const res = await fetch(url, { method, headers: { 'content-type': 'application/json' }, ...(data ? { body: JSON.stringify(data) } : {}) })
      return { status: res.status, text: await res.text() }
    },
    method, url, data,
  )
  if (status >= 400) throw new Error(`${method} ${url}: ${status} ${text.slice(0, 200)}`)
  return JSON.parse(text)
}
const PASSWORD = 'fieldnote-demo-only'
/** Somebody in a browser of their own. */
async function person(who: { email: string; name?: string }, { width = 1440, locale = 'en' } = {}): Promise<Page> {
  const page = await (await browser.createBrowserContext()).newPage()
  page.setDefaultTimeout(10_000)
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.evaluateOnNewDocument((locale) => {
    localStorage.setItem('doop-locale', locale)
    localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  }, locale)
  await page.setViewport({ width, height: 900 })
  await page.goto(WEB)
  const { email, name } = who
  await call(page, 'POST', name ? '/api/auth/sign-up/email' : '/api/auth/sign-in/email', { email, password: PASSWORD, ...(name ? { name } : {}) })
  return page
}
const MAYA = { email: 'maya@fieldnote.example' }
const maya = await person(MAYA)
const ines = await person({ email: 'ines@fieldnote.example', name: 'Inès Rivera' })
const keyOf = async (page: Page) => (await call(page, 'POST', '/api/agent-keys', { name: 'Agents of the check' })).secret as string
const [hers, inesKey] = [await keyOf(maya), await keyOf(ines)]

/** What an agent reads from one tool. */
async function agent(tool: string, args: object, { key = hers, name = 'Claude Code' } = {}): Promise<{ isError: boolean; text: string }> {
  const res = await fetch(`http://localhost:${process.env.DEMO_API_PORT ?? 4410}/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${key}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: { agent_name: name, ...args } } }),
  })
  const raw = await res.text()
  const { result } = JSON.parse(raw.split('\n').find((line) => line.startsWith('data:'))?.slice(5) ?? raw)
  return { isError: !!result.isError, text: result.content.map((block: Any) => block.text ?? '').join('\n') }
}
const refusal = async (tool: string, args: object, by = {}) => {
  const { isError, text } = await agent(tool, args, by)
  return isError ? text : `not refused: ${text}`
}

/* ---- what one sees ---- */
const COLOUR: Record<string, string> = { 'rgb(255, 255, 255)': 'white', 'rgb(16, 203, 255)': 'cyan', 'rgb(180, 35, 44)': 'red' }
const pins = (page: Page) => async () => {
  const read = await page.evaluate(() => {
    const squares = [...document.querySelectorAll('[data-pin-square] > *')].map((el) => ({ box: el.getBoundingClientRect(), colour: getComputedStyle(el).backgroundColor }))
    return [...document.querySelectorAll('[data-comment-pin]')].map((el) => {
      const pin = el.getBoundingClientRect()
      const own = squares.filter(({ box }) => Math.abs(box.right - pin.right - 3) < 1.5 && Math.abs(pin.top - box.top - 3) < 1.5)
      return { colours: own.map((one) => one.colour), name: el.getAttribute('aria-label') }
    })
  })
  return read.map(({ colours, name }) => `${colours.map((c) => COLOUR[c] ?? c).join('+') || 'none'} | ${name}`).sort()
}
/** The lines that say who is on a comment, as one reads them, each with the colour of its first words. */
const lines = (page: Page, where: string) => () =>
  page.$$eval(`${where} [data-agent-line]`, (all) =>
    all.map((el) => {
      const heard = [...el.querySelectorAll('.sr-only')].map((one) => one.textContent)
      return (el as HTMLElement).innerText.split('\n').filter((line) => line.trim() && !heard.includes(line)).join(' / ')
    }),
  )
const LIST = '[data-ask-view="comments"]', THREAD = '[data-comment-popover]'
const said = (page: Page) => () => page.$$eval(`${THREAD} li`, (all) => all.map((el) => (el as HTMLElement).innerText.split('\n').at(-1)))
const field = (page: Page) => () =>
  page.$eval(`${THREAD} textarea`, (el) => {
    const { value, selectionStart } = el as HTMLTextAreaElement
    return { value, caret: selectionStart, hasKeyboard: document.activeElement === el, list: !!document.querySelector('[data-mention-list]') }
  })
async function open(page: Page, canvas: string, { list = false, hash = '' } = {}) {
  await page.goto(`${WEB}/c/${canvas}${hash}`, { waitUntil: 'domcontentloaded', timeout: 30_000 })
  await page.waitForSelector('[data-frame-surface]')
  await page.waitForSelector('[data-comment-pin]')
  if (!list) return
  await page.click('[data-head-comments]')
  await page.waitForSelector(LIST)
}
const HTML = '<body style="margin:0;background:#fff;font:600 40px sans-serif"><h1 style="margin:40px">Landing</h1></body>'
async function board(name: string, notes: string[]) {
  const canvas = await call(maya, 'POST', '/api/canvases', { name })
  await call(maya, 'PATCH', `/api/canvases/${canvas.id}`, { linkAccess: 'edit' })
  const frame = await call(maya, 'POST', `/api/canvases/${canvas.id}/frames`, { name: 'Landing Hero', x: 0, y: 0, width: 600, height: 400, html: HTML })
  const ids: string[] = []
  for (const [i, text] of notes.entries()) ids.push((await call(maya, 'POST', `/api/frames/${frame.id}/comments`, { x: 80 + i * 160, y: 200, text })).id)
  return { id: canvas.id as string, ids }
}
const runs = async (canvas: string) => (await call(maya, 'GET', `/api/canvases/${canvas}/runs`)) as unknown as Any[]
const asks = (canvas: string) => async () => (await runs(canvas)).filter((run) => run.asked).map((run) => `${run.agent}: ${run.state}, ${run.title}`)
const NOTES = ['A softer title', 'Use the photo of the shop', 'Round corners']
const REASON = 'The photo of the shop is not on this canvas, and I cannot find it.'

/* 1: three comments, one of them not done, over MCP */
const one = await board('Marketing site', NOTES)
const [title, photo, corners] = one.ids as [string, string, string]
const at = { canvas_id: one.id }
await agent('set_status', { ...at, status: 'Looking' })
await agent('set_status', { ...at, status: '' })
const { ask } = await call(maya, 'POST', `/api/canvases/${one.id}/asks`, { agent: 'Claude Code', commentIds: one.ids })
await open(maya, one.id, { list: true })
await agent('get_review', { ...at, review_id: ask.id, claim: true, include_images: false })
await check('1. three in one run', asks(one.id), ['Claude Code: running, 3 comments'])
await agent('resolve_comment', { ...at, comment_id: title })
await check('1. without a reason it is refused', () => refusal('resolve_comment', { ...at, comment_id: photo, not_done: ' ' }), 'Error: not_done is the reason, in words: say why the change is not possible here. To solve the comment, leave not_done out.')
await check('1. another agent reads who has it', () => refusal('resolve_comment', { ...at, comment_id: photo, not_done: REASON }, { name: 'Codex' }), 'Error: “Claude Code” was asked for this comment. Leave it.')
await check('1. so does one of the same name, on another account', () => refusal('resolve_comment', { ...at, comment_id: photo, not_done: REASON }, { key: inesKey }), 'Error: “Claude Code”, of another account, has this comment. Leave it.')
const ended = await agent('resolve_comment', { ...at, comment_id: photo, not_done: REASON })
console.log(`   the agent reads: ${ended.text.replace(/\s+/g, ' ')}`)
await check('1. with a reason it is accepted', async () => ended.isError, false)
await check('1. the run goes on, with two', asks(one.id), ['Claude Code: running, 2 comments'])
await agent('resolve_comment', { ...at, comment_id: corners })
await check('1. the last one ends the run', asks(one.id), ['Claude Code: done, 2 comments'])
const comments = JSON.parse((await agent('get_comments', at)).text) as Any[]
console.log(`   the comments: ${comments.map((c) => `${c.from}: ${c.text}${c.resolvedAt ? ' (solved)' : ''}${c.failedAt ? ' (left)' : ''}`).join(' | ')}`)

/* 2: the pin, the list, the thread */
const RED = `Claude Code did not do it / ${REASON}`
const owner = (await pins(maya)())[0]!.split(' | ')[1]!.split(':')[0]
await check('2. a red square, and the name of the pin says it', pins(maya), [`red | ${owner}: ${NOTES[1]}. 1 reply. Claude Code did not do it`])
await check('2. the list says it in red, with the reason and "Say it again"', lines(maya, LIST), [`${RED} / Say it again`])
await check('2. in red', () => maya.$$eval(`${LIST} [data-agent-line] *`, (all) => all.filter((el) => !el.children.length && el.textContent === 'Claude Code did not do it').map((el) => getComputedStyle(el).color)), ['rgb(180, 35, 44)'])
await call(ines, 'POST', `/api/comments/${photo}/replies`, { text: 'Ask the shop for it' })
await check('2. somebody answers after: the reason stays', lines(maya, LIST), [`${RED} / Say it again`])
await check('2. "Ask an agent" counts it', () => maya.$$eval('[data-ask-an-agent]', (all) => all.map((el) => el.getAttribute('data-ask-an-agent'))), ['1'])
await call(maya, 'PATCH', `/api/canvases/${one.id}`, { linkAccess: 'comment' })
await open(ines, one.id, { list: true })
await check('2. who can only comment reads it, and has no button', lines(ines, LIST), [RED])
await call(maya, 'PATCH', `/api/canvases/${one.id}`, { linkAccess: 'edit' })
const rui = await person(MAYA, { width: 390, locale: 'pt-BR' })
await open(rui, one.id, { hash: `?comment=${photo}` })
await check('2. the thread, in Portuguese, on a phone', lines(rui, THREAD), ['Claude Code não fez isso / Pedir de novo'])
await check('2. there the reason is one of the answers, once', said(rui), [NOTES[1], REASON, 'Ask the shop for it'])

/* 3: "Say it again" */
await maya.click(`${LIST} [data-say-again]`)
await check('3. the thread opens with the name in its field, and no list of names', field(maya), { value: '@Claude Code ', caret: 13, hasKeyboard: true, list: false })
await check('3. nobody is asked yet', asks(one.id), ['Claude Code: done, 2 comments'])
await maya.keyboard.type('take the one of the street')
await maya.click(`${THREAD} [data-say-again]`)
await check('3. pressed again in the thread: the name once, the words stay', async () => (await field(maya)()).value, '@Claude Code take the one of the street')
await maya.keyboard.press('Enter')
await check('3. sent: it is asked for that comment again', lines(maya, THREAD), ['Waiting for Claude Code / Asked just now, not picked up yet.'])
await check('3. one new run waits', async () => (await asks(one.id)()).sort(), ['Claude Code: done, 2 comments', 'Claude Code: queued, 1 comment'])
await agent('get_review', { ...at, comment_ids: [photo], claim: true, include_images: false })
await agent('resolve_comment', { ...at, comment_id: photo, not_done: 'It is not here either.' })
await check('3. left once more: the run of that one comment is done', async () => (await asks(one.id)()).sort(), ['Claude Code: done, 1 comment', 'Claude Code: done, 2 comments'])
await maya.click(`${THREAD} [data-say-again]`)
await check('3. the name again', async () => (await field(maya)()).value, '@Claude Code ')
await maya.keyboard.press('Enter')
await check('3. the name alone asks again', lines(maya, THREAD), ['Waiting for Claude Code / Asked just now, not picked up yet.'])

/* 4: Diazo, on a model that cannot do the first */
const stub = await StubModel.start()
const noe = await person({ email: 'noe@fieldnote.example', name: 'Noé Marin' })
await call(noe, 'POST', '/api/custom-providers', { name: 'Small model', apiType: 'openai-chat', baseUrl: `${stub.origin}/v1`, apiKey: 'stub', models: [{ id: 'stub-1', vision: false }] })
const two = await board('Two for Diazo', NOTES.slice(1))
const [first, second] = two.ids as [string, string]
const closes = (id: string): StubReply => ({ calls: [{ name: 'reply_to_comment', args: { comment_id: id, text: 'It is done.' } }, { name: 'resolve_comment', args: { comment_id: id } }] })
stub.says((turn) => {
  if (!turn.since.length) return { calls: [{ name: 'resolve_comment', args: { comment_id: first, not_done: REASON } }] }
  return turn.since.includes('resolved') ? { text: 'One of the two is done.' } : closes(second)
})
await open(noe, two.id, { list: true })
await call(noe, 'POST', `/api/canvases/${two.id}/asks`, { agent: 'Diazo', commentIds: two.ids })
await check('4. Diazo did not do one, and its run is done', asks(two.id), ['Diazo: done, 1 comment'])
await check('4. the list says so', lines(noe, LIST), [`Diazo did not do it / ${REASON} / Say it again`])
await noe.click(`${LIST} [data-say-again]`)
await check('4. its name is in the field, and nobody is asked', async () => [(await field(noe)()).value, (await asks(two.id)()).length], ['@diazo ', 1])
stub.says((turn) => (turn.since.length ? { text: 'Done.' } : closes(first)))
await noe.keyboard.press('Enter')
const isSolved = async (id: string) => !!(JSON.parse((await agent('get_comments', { canvas_id: two.id })).text) as Any[]).find((c) => c.id === id)?.resolvedAt
await check('4. sent, Diazo solves it', () => isSolved(first), true)
await check('4. in one more run', async () => (await asks(two.id)()).sort(), ['Diazo: done, 1 comment', 'Diazo: done, 1 comment'])

/* 5: what an agent reads before it starts */
const guide = (await agent('get_guide', { topic: 'diazo-instructions' })).text
await check('5. the guide says when, and that a question is not one', async () => [guide.includes('When the change is not possible here, end it with not_done'), guide.includes('That is a question, never a not_done.')], [true, true])

console.log(bad ? `${bad} wrong` : 'all right')
await browser.close()
await stub.stop()
process.exit(bad ? 1 : 0)
CHECK
node_modules/.bin/tsx .playwright-mcp/DIA-146/check.mts
FIN_DU_MORCEAU
echo "######## 4. Write the script and run it"
demarrer
( time timeout 1200 bash trial/1-write-the-script-and-run-it.sh ) 2>&1 | tee trial-out/1-write-the-script-and-run-it.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-write-the-script-and-run-it.log
arreter
cat > trial/2-make-the-picture-again.sh <<'FIN_DU_MORCEAU'
cat > .playwright-mcp/DIA-146/shots.mts <<'SHOTS'
/* Throwaway. The picture of the pull request, 290 in light, on a fresh demo: a comment that was not done, in the list.
   The second one is its thread. Demo data only. */
import { fileURLToPath } from 'node:url'
import puppeteer, { type Page } from 'puppeteer-core'
const WEB = `http://localhost:${process.env.DEMO_WEB_PORT}`
const OUT = fileURLToPath(new URL('./', import.meta.url))
const b = await puppeteer.launch({ executablePath: process.env.CHROME_PATH, headless: true, args: ['--no-sandbox'] })
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
type Any = Record<string, any>
const call = (p: Page, method: string, url: string, data?: object): Promise<Any> =>
  p.evaluate(async (method, url, data) => { const res = await fetch(url, { method, headers: { 'content-type': 'application/json' }, ...(data ? { body: JSON.stringify(data) } : {}) }); if (!res.ok) throw new Error(`${url} ${res.status} ${await res.text()}`); return res.json() }, method, url, data)
const maya = await b.newPage()
await maya.evaluateOnNewDocument('globalThis.__name = (f) => f')
await maya.setViewport({ width: 1440, height: 900 })
await maya.goto(WEB)
await call(maya, 'POST', '/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' })
const key = (await call(maya, 'POST', '/api/agent-keys', { name: 'x' })).secret
const agent = async (tool: string, args: object) => {
  const res = await fetch(`http://localhost:${process.env.DEMO_API_PORT}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${key}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: { agent_name: 'Claude Code', ...args } } }) })
  const text = await res.text()
  if (text.includes('"isError":true')) throw new Error(text.slice(0, 300))
}
const seeded = (await call(maya, 'GET', '/api/canvases') as unknown as Any[]).find((c) => c.name.startsWith('Fieldnote — Web'))!.id
const landing = (await call(maya, 'GET', `/api/canvases/${seeded}`)).frames.find((f: Any) => /landing/i.test(f.name))
const id = (await call(maya, 'POST', '/api/canvases', { name: 'Marketing site' })).id
await agent('set_status', { canvas_id: id, status: 'Drawing the landing page' })
await agent('create_frame', { canvas_id: id, name: 'Landing Hero', width: landing.width, height: landing.height, html: landing.html })
await agent('set_status', { canvas_id: id, status: '' })
const now = (await call(maya, 'GET', `/api/canvases/${id}`)).frames[0]
const notes: string[] = []
for (const [x, y, text] of [[300, 220, 'a smaller line here'], [760, 420, 'use the photo of the team at the lake'], [180, 560, 'quieter, just a link']] as const)
  notes.push((await call(maya, 'POST', `/api/frames/${now.id}/comments`, { x, y, text })).id)
await call(maya, 'POST', `/api/canvases/${id}/asks`, { agent: 'Claude Code', commentIds: notes })
await agent('get_review', { canvas_id: id, comment_ids: notes, claim: true })
await agent('resolve_comment', { canvas_id: id, comment_id: notes[0] })
await agent('resolve_comment', { canvas_id: id, comment_id: notes[1], not_done: 'There is no photo of the team on this canvas. Add one, or tell me which one to use.' })
await maya.evaluate(() => { localStorage.setItem('doop-theme', 'light'); localStorage.setItem('doop-locale', 'en'); localStorage.setItem('doop:onboarding', '{"dismissed":true}') })
await maya.goto(`${WEB}/c/${id}`)
await maya.waitForSelector('[data-frame-title]')
await maya.waitForFunction(() => document.querySelectorAll('[data-comment-pin]').length === 2)
await maya.click('[data-head-comments]')
await maya.waitForSelector('[data-say-again]')
await maya.mouse.move(330, 600)
await wait(1500)
await maya.screenshot({ path: `${OUT}290-1440-light.png` as `${string}.png` })
await maya.click('[data-say-again]')
await maya.waitForSelector('[data-comment-popover] textarea')
await maya.mouse.move(330, 600)
await wait(1500)
await maya.screenshot({ path: `${OUT}thread-1440-light.png` as `${string}.png` })
await b.close()
SHOTS
node_modules/.bin/tsx .playwright-mcp/DIA-146/shots.mts
FIN_DU_MORCEAU
echo "######## 6. Make the picture again"
demarrer
( time timeout 1200 bash trial/2-make-the-picture-again.sh ) 2>&1 | tee trial-out/2-make-the-picture-again.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/2-make-the-picture-again.log
arreter
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
