set +e
mkdir -p trial-out
bun install --frozen-lockfile
export CHROME_PATH="${CHROME_PATH:-$(./node_modules/.bin/browsers install "chrome@$(cat .chrome-version)" --path "$HOME/.cache/doop-chrome" | sed 's/^[^ ]* //' | tail -1)}"
"$CHROME_PATH" --version

export DEMO_API_PORT=4494
export DEMO_WEB_PORT=4394

demarrer() {
  set -a
export DEMO_API_PORT=4494 DEMO_WEB_PORT=4394
node_modules/.bin/tsx scripts/seed-demo.ts > /tmp/dia144-demo.log 2>&1 &
DEMO_PID=$!
for i in $(seq 1 60); do grep -q 'demo ready' /tmp/dia144-demo.log && break; sleep 2; done; tail -1 /tmp/dia144-demo.log

  set +a
}
arreter() { pkill -f seed-demo; sleep 1; pkill -9 -f 'seed-demo|vite|server/index' ; sleep 1; }
cat > trial/1-write-the-script-and-run-it.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-144
cat > .playwright-mcp/DIA-144/check.mts <<'CHECK'
/* Throwaway. The list behind @ and what a name does, on the demo: real pages, real keys, the
   real server, and outside agents over MCP on keys that this script makes there. Demo data only. */
import { existsSync } from 'node:fs'
import puppeteer, { type KeyInput, type Page } from 'puppeteer-core'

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
const press = async (page: Page, key: KeyInput, ...held: KeyInput[]) => {
  for (const one of held) await page.keyboard.down(one)
  await page.keyboard.press(key)
  /* the menu moves the keyboard on the next turn */
  await wait(60)
  for (const one of held) await page.keyboard.up(one)
}
const text = (page: Page) => page.evaluate(() => document.body.innerText)
const says = (page: Page, words: string) => async () => (await text(page)).includes(words)


/* ---- what one sees ---- */
const LIST = '[role="listbox"]'
const FIELD = '[data-mark-window] textarea'
const THREAD = '[data-comment-popover] textarea'
/** Each group of the list with its lines, as one reads them. */
const groups = (page: Page) => async () =>
  page.$$eval(`${LIST} [role="group"]`, (all) =>
    all.map((group) => [group.getAttribute('aria-label'), ...[...group.querySelectorAll('[role="option"]')].flatMap((row) => { const name = row.querySelector('[title]') as HTMLElement; return [name.innerText, (name.nextElementSibling as HTMLElement).innerText] })].join(' | ')))
const titles = (page: Page) => async () => (await groups(page)()).map((group) => group.split(' | ')[0])
const line = (page: Page) => async () => page.$eval(`${LIST} [aria-selected="true"]`, (row) => (row.querySelector('[title]') as HTMLElement).innerText)
const isOpen = (page: Page) => async () => !!(await page.$(LIST))
const value = (page: Page, field: string) => async () => page.$eval(field, (el) => (el as HTMLInputElement).value)
const above = (page: Page) => async () => page.$eval('[data-tool-line]', (el) => [...el.querySelectorAll('span')].map((part) => part.textContent).join(' | '))
/** 320px wide, whole on the screen, and not over the field. */
const stands = (page: Page, field: string) => async () => {
  const [list, own] = await Promise.all([LIST, field].map((at) => page.$eval(at, (el) => el.getBoundingClientRect().toJSON())))
  const size = await page.evaluate(() => [innerWidth, innerHeight])
  return [Math.round(list.width), list.left >= 0 && list.top >= 0 && list.right <= size[0]! && list.bottom <= size[1]!, list.top >= own.bottom || list.bottom <= own.top]
}
async function open(page: Page, canvas: string) {
  await page.goto(`${WEB}/c/${canvas}`)
  await page.waitForSelector('[data-frame-surface] iframe')
  await wait(1200)
}
/** Draw a line, or click, on the frame, and wait for the window with the keyboard in it. */
async function begin(page: Page, tool: 'm' | 'c', x: number, y: number) {
  const box = (await (await page.$('[data-frame-surface]'))!.boundingBox())!
  const at = { x: box.x + box.width * x, y: box.y + box.height * y }
  await press(page, tool)
  await page.waitForSelector('[data-tool="mark"][aria-pressed="true"]')
  await page.mouse.move(at.x, at.y)
  await page.mouse.down()
  if (tool === 'm') await page.mouse.move(at.x + 60, at.y + 5, { steps: 5 })
  await page.mouse.up()
  await page.waitForFunction((el) => document.activeElement === document.querySelector(el), {}, FIELD)
}
const saved = (page: Page) => page.waitForFunction(() => document.querySelector('[data-mark-window]')?.textContent?.includes('Saved'))
async function close(page: Page) {
  await press(page, 'Enter')
  await page.waitForSelector('[data-mark-window]', { hidden: true })
}

/* ---- two people and their agents ---- */
const maya = await person('maya@fieldnote.example')
const ines = await person()
await call(ines, 'POST', '/api/auth/sign-up/email', { email: 'ines@fieldnote.example', password: PASSWORD, name: 'Inès Rivera' })
const keyOf = async (page: Page) => (await call(page, 'POST', '/api/agent-keys', { name: 'Agents of the check' })).secret as string
const key = await keyOf(maya)
/** One call of an outside agent. */
async function agent(name: string, tool: string, args: object): Promise<string> {
  const res = await fetch(`http://localhost:${process.env.DEMO_API_PORT ?? 4410}/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${key}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: { agent_name: name, ...args } } }),
  })
  const text = await res.text()
  if (text.includes('"isError":true')) throw new Error(`${tool}: ${text.slice(0, 300)}`)
  return text
}

const tells = async (name: string, canvas: string) => {
  const said = await agent(name, 'get_canvas', { canvas_id: canvas })
  return [said.includes('ASKED OF YOU'), said.includes('NOT YOURS ANY MORE')]
}
/** The comments as somebody who comes now gets them. */
const comments = (canvas: string): Promise<Any[]> =>
  maya.evaluate((canvas) => new Promise<Any[]>((done, fail) => {
    const ws = new WebSocket(`${location.origin.replace('http', 'ws')}/ws`)
    setTimeout(() => fail(new Error('no room')), 4000)
    ws.onopen = () => ws.send(JSON.stringify({ type: 'join', canvasId: canvas, clientId: `check-${Math.random()}`, name: 'check', kind: 'user' }))
    ws.onmessage = ({ data }) => { const said = JSON.parse(data); if (said.type === 'init') { ws.close(); done(said.comments) } }
  }), canvas)

const one = async (id: string) => (await comments(id_)).find((c) => c.id === id)!
const byText = (text: string) => async () => {
  const c = (await comments(id_)).find((c) => c.text === text)
  return c ? [c.forAgent ?? false, c.targetAgent ?? null, c.reviewId?.startsWith('ask_name.') ?? false] : null
}
const reply = (page: Page, id: string, text: string) => call(page, 'POST', `/api/comments/${id}/replies`, { text })

const id_ = (await call(maya, 'POST', '/api/canvases', { name: 'Names' })).id as string
await call(maya, 'PATCH', `/api/canvases/${id_}`, { linkAccess: 'comment' })
await call(maya, 'POST', `/api/canvases/${id_}/members`, { email: 'ines@fieldnote.example' })
await agent('Claude Code', 'set_status', { canvas_id: id_, status: 'Drawing the landing page' })
await agent('Claude Code', 'create_frame', { canvas_id: id_, name: 'Landing Hero', width: 900, height: 700, html: '<!doctype html><html><body style="margin:0"><h1 style="height:600px;margin:0">Every interview, searchable</h1></body></html>' })
await agent('Codex', 'set_status', { canvas_id: id_, status: 'Reading' })
const status = async () => (await call(maya, 'GET', `/api/canvases/${id_}`)).frames[0].approval?.statusId ?? 'none'
const before = await status()

/* 1: the three groups, in the window */
await open(maya, id_)
await press(maya, 'm')
await check('1. the line above the bar', above(maya), 'Mark | M | Click a thing, or draw on it.')
await begin(maya, 'm', 0.3, 0.15)
await maya.keyboard.type('Bigger @')
await check('1. the three groups', titles(maya), ['People', 'Your agents', 'Diazo and its roles'])
await check('1. a person, away', async () => (await groups(maya)())[0], 'People | Inès Rivera | away')
await check('1. the agent that drew comes first', async () => (await groups(maya)())[1], 'Your agents | Claude Code | drew this page | Codex | connected')
await check('1. what Diazo and its roles do', async () => (await groups(maya)())[2]?.includes('Diazo | Generalist designer') && (await groups(maya)())[2]?.includes('Copywriter | Headlines, labels'), true)
await open(ines, id_)
await check('1. the same person, once here', async () => (await groups(maya)())[0], 'People | Inès Rivera | here now')

/* 2: the keys */
await check('2. the line above the bar', above(maya), 'Mark | @ | Type a name. Enter picks the grey line, Esc closes the list.')
await press(maya, 'ArrowDown')
await check('2. Down', line(maya), 'Claude Code')
await press(maya, 'ArrowUp')
await check('2. Up', line(maya), 'Inès Rivera')
await press(maya, 'Escape')
await check('2. Esc closes the list', isOpen(maya), false)
await check('2. and nothing else', async () => !!(await maya.$(FIELD)), true)
await press(maya, 'Backspace')
await maya.keyboard.type('@co')
await check('2. the letters narrow the groups', titles(maya), ['Your agents', 'Diazo and its roles'])
await press(maya, 'ArrowDown')
await press(maya, 'Tab')
await check('2. Tab picks', value(maya, FIELD), 'Bigger @Codex ')
for (let i = 0; i < 6; i++) await press(maya, 'Backspace')
await maya.keyboard.type('cl')
await press(maya, 'Enter')
await check('2. Enter picks', value(maya, FIELD), 'Bigger @Claude Code ')

/* 3: where it stands */
await maya.keyboard.type('@')
await check('3. 320px, whole on the screen, beside the window', stands(maya, '[data-mark-window]'), [320, true, true])
await press(maya, 'Escape')
await press(maya, 'Backspace')

/* 4: the name asks once the window closes */
await saved(maya)
await check('4. the line above the bar, once it is saved', above(maya), 'Mark | M | It is saved. Draw the next one, or stop here.')
await check('4. the foot says who has it', async () => (await maya.$eval('[data-mark-window]', (el) => el.textContent))!.includes('Claude Code will pick this up'), true)
await check('4. nobody is asked while the window is open', byText('Bigger @Claude Code'), [false, null, false])
await close(maya)
await check('4. Claude Code is asked', byText('Bigger @Claude Code'), [true, 'Claude Code', true])
await check('4. the frame keeps its status', status, before)
await check('4. it hears it', () => tells('Claude Code', id_), [true, false])
await check('4. once', () => tells('Claude Code', id_), [false, false])
await check('4. Codex hears nothing', () => tells('Codex', id_), [false, false])

/* 5: two names, a name not whole, a name erased */
await begin(maya, 'c', 0.6, 0.2)
await maya.keyboard.type('@Codex or @Claude Code ')
await check('5. the first of two names', async () => (await maya.$eval('[data-mark-window]', (el) => el.textContent))!.includes('Codex will pick this up'), true)
await close(maya)
await check('5. has it', byText('@Codex or @Claude Code'), [true, 'Codex', true])
await begin(maya, 'c', 0.6, 0.4)
await maya.keyboard.type('@Claude look')
await close(maya)
await check('5. a name that is not whole asks nobody', byText('@Claude look'), [false, null, false])

/* 6: an answer, in the thread and in the list, by the keys */
/* of Inès: one's own words open their window until somebody answers */
const root = (await call(ines, 'POST', `/api/frames/${(await call(maya, 'GET', `/api/canvases/${id_}`)).frames[0].id}/comments`, { selector: 'h1', x: 200, y: 500, text: 'Too dark' })).id as string
await press(maya, 'Escape')
await press(maya, 'Escape')
await (await maya.waitForSelector('[data-comment-pin][aria-label*="Too dark"]'))!.click()
await (await maya.waitForSelector(THREAD))!.click()
await maya.keyboard.type('@cl')
await check('6. the list of a thread is whole on the screen', stands(maya, THREAD), [320, true, true])
await press(maya, 'Enter')
await maya.keyboard.type('softer')
await press(maya, 'Enter')
await check('6. the comment itself is asked for', async () => { const c = await one(root); return [c.forAgent, c.targetAgent] }, [true, 'Claude Code'])
const askId = (await one(root)).reviewId as string
await agent('Claude Code', 'get_review', { canvas_id: id_, review_id: askId, claim: true })
await check('6. it has it', async () => (await one(root)).claimedBy, 'Claude Code')

/* 7: another name moves it */
await press(maya, 'Escape')
await reply(ines, root, '@Codex rather')
await check('7. somebody who can edit moves it', async () => (await one(root)).targetAgent, 'Codex')
await check('7. the first one is told', () => tells('Claude Code', id_), [false, true])
await check('7. once', () => tells('Claude Code', id_), [false, false])
await check('7. and cannot solve it', () => agent('Claude Code', 'resolve_comment', { canvas_id: id_, comment_id: root }).then(() => 'solved', () => 'refused'), 'refused')
await agent('Codex', 'get_review', { canvas_id: id_, review_id: (await one(root)).reviewId, claim: true })
await agent('Codex', 'resolve_comment', { canvas_id: id_, comment_id: root })
await check('7. the second one solves it, with its answers', async () => (await comments(id_)).filter((c) => c.id === root || c.parentId === root).every((c) => c.resolvedBy === 'Codex'), true)

/* 8: an agent that names another one */
const plain = (await comments(id_)).find((c) => c.text === '@Claude look')!.id as string
await agent('Codex', 'reply_to_comment', { canvas_id: id_, comment_id: plain, text: '@Claude Code has it' })
await check('8. an agent asks no outside agent', async () => (await one(plain)).forAgent ?? false, false)

/* 9: somebody who can only comment */
const guest = await person()
await call(guest, 'POST', '/api/auth/sign-up/email', { email: 'lou@fieldnote.example', password: PASSWORD, name: 'Lou Bernard' })
await open(guest, id_)
await begin(guest, 'c', 0.3, 0.6)
await guest.keyboard.type('@')
await check('9. the people alone', titles(guest), ['People'])
await guest.keyboard.type('Claude Code hello')
await close(guest)
await check('9. their words ask nobody', byText('@Claude Code hello'), [false, null, false])

/* 10: many names, in the list of a narrow column */
await Promise.all(Array.from({ length: 20 }, (_, i) => agent(`Helper ${i + 1}`, 'set_status', { canvas_id: id_, status: 'Looking' })))
await maya.setViewport({ width: 901, height: 700 })
/* the narrowest column there is: floating, with the rulers */
await maya.evaluate(() => { localStorage.setItem('doop:panel-layout', 'floating'); localStorage.setItem('doop:rulers', '1') })
await open(maya, id_)
await maya.click('[data-head-comments]')
const INPUT = '[data-right-column] [data-ask-view="comments"] input'
await maya.waitForSelector(INPUT)
await maya.focus(INPUT)
await maya.keyboard.type('@')
await maya.waitForFunction((list) => document.querySelectorAll(`${list} [role="option"]`).length > 25, {}, LIST)
await check('10. the column is 268px, the list whole on the screen', async () => [await maya.$eval('[data-right-column]', (el) => Math.round(el.getBoundingClientRect().width)), ...(await stands(maya, INPUT)())], [268, 320, true, true])
const seen = new Set<string>()
for (let i = 0; i < 40; i++) {
  const [name, whole] = await maya.$eval(`${LIST} [aria-selected="true"]`, (row) => { const r = row.getBoundingClientRect(); return [(row.querySelector('[title]') as HTMLElement).innerText, [r.top + 2, r.bottom - 2].every((y) => row.contains(document.elementFromPoint(r.left + 40, y)))] as const })
  if (whole) seen.add(name)
  await maya.keyboard.press('ArrowDown')
  await wait(20)
}
await check('10. the keys reach every name, in sight: 1 person, 22 agents, Diazo and 5 roles', async () => seen.size, 29)
await maya.keyboard.type('zzz')
await check('10. no name has these letters: no list', isOpen(maya), false)

/* 11: in Portuguese, our words whole, on a computer and in the sheet of a phone */
const cut = (page: Page) => async () => page.$$eval(`${LIST} [role="group"]:last-child [role="option"] *`, (all) => all.filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent))
for (const width of [1440, 390]) {
  const bia = await person('maya@fieldnote.example', width, 'pt-BR')
  await open(bia, id_)
  if (width > 900) await bia.click('[data-head-comments]')
  else {
    await bia.click('[data-editor-more]')
    await wait(400)
    await (await bia.$$('[role="menu"] > [role="menuitem"]')).at(-1)!.click()
  }
  const ROW = 'input[placeholder*="@"]'
  await bia.waitForSelector(ROW)
  await wait(500)
  await bia.click(ROW)
  await bia.keyboard.type('@')
  await check(`11. ${width}px in Portuguese: the groups`, titles(bia), ['Pessoas', 'Seus agentes', 'Diazo e seus papéis'])
  await check(`11. ${width}px: no word of Diazo and its roles is cut`, cut(bia), [])
  await check(`11. ${width}px: whole on the screen`, stands(bia, ROW), [320, true, true])
  const at = (await (await bia.$(LIST))!.boundingBox())!
  await bia.mouse.move(at.x + 60, at.y + 60)
  await bia.mouse.wheel({ deltaY: 300 })
  await check(`11. ${width}px: it scrolls`, () => bia.$eval(LIST, (el) => el.scrollTop > 100), true)
  await bia.mouse.wheel({ deltaY: -600 })
  await check(`11. ${width}px: and back`, () => bia.$eval(LIST, (el) => el.scrollTop), 0)
  await (await bia.$$(`${LIST} [role="option"]`))[1]!.click()
  await check(`11. ${width}px: a press picks, and the keyboard stays in the field`, async () => [await isOpen(bia)(), await bia.evaluate(() => (document.activeElement as HTMLInputElement).value)], [false, '@Claude Code '])
}

console.log(bad ? `${bad} wrong` : 'all right')
await browser.close()
process.exit(bad ? 1 : 0)
CHECK
node_modules/.bin/tsx .playwright-mcp/DIA-144/check.mts
FIN_DU_MORCEAU
echo "######## 4. Write the script and run it"
demarrer
( time timeout 1200 bash trial/1-write-the-script-and-run-it.sh ) 2>&1 | tee trial-out/1-write-the-script-and-run-it.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-write-the-script-and-run-it.log
arreter
cat > trial/2-make-the-two-pictures-again.sh <<'FIN_DU_MORCEAU'
cat > .playwright-mcp/DIA-144/shots.mts <<'SHOTS'
/* Throwaway. The two pictures of the pull request, 091 in light and in dark, on the demo: the
   window for two words with the list of names open. Demo data only. */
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
await call(ines, 'POST', '/api/auth/sign-up/email', { email: 'ines@fieldnote.example', password, name: 'Inès Rivera' })
const [mine, hers] = [(await call(maya, 'POST', '/api/agent-keys', { name: 'x' })).secret, (await call(ines, 'POST', '/api/agent-keys', { name: 'x' })).secret]
const agent = async (key: string, name: string, tool: string, args: object) => {
  const res = await fetch(`http://localhost:${process.env.DEMO_API_PORT}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${key}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: { agent_name: name, ...args } } }) })
  const text = await res.text()
  if (text.includes('"isError":true')) throw new Error(text.slice(0, 300))
}
const seeded = (await call(maya, 'GET', '/api/canvases') as unknown as Any[]).find((c) => c.name.startsWith('Fieldnote — Web'))!.id
const landing = (await call(maya, 'GET', `/api/canvases/${seeded}`)).frames.find((f: Any) => /customer|story|landing/i.test(f.name))
const id = (await call(maya, 'POST', '/api/canvases', { name: 'Marketing site' })).id
await call(maya, 'PATCH', `/api/canvases/${id}`, { linkAccess: 'edit' })
await agent(hers, 'Codex', 'set_status', { canvas_id: id, status: 'Reading' })
await agent(mine, 'Claude Code', 'set_status', { canvas_id: id, status: 'Drawing the landing page' })
await agent(mine, 'Claude Code', 'create_frame', { canvas_id: id, name: 'Landing Hero', width: landing.width, height: landing.height, html: landing.html })
const lou = await person()
await call(lou, 'POST', '/api/auth/sign-up/email', { email: 'lou@fieldnote.example', password, name: 'Lou Bernard' })
for (const email of ['ines@fieldnote.example', 'lou@fieldnote.example']) await call(maya, 'POST', `/api/canvases/${id}/members`, { email })
await ines.goto(`${WEB}/c/${id}`)
await ines.waitForSelector('[data-frame-surface] iframe')
const frame = (await call(maya, 'GET', `/api/canvases/${id}`)).frames[0].id
for (const [x, y, text] of [[520, 330, 'softer, no promise'], [200, 620, 'quieter, just a link']] as const)
  await call(ines, 'POST', `/api/frames/${frame}/comments`, { selector: 'h1', x, y, text })
for (const theme of ['light', 'dark']) {
  await agent(hers, 'Codex', 'set_status', { canvas_id: id, status: '' })
  await agent(mine, 'Claude Code', 'set_status', { canvas_id: id, status: '' })
  await maya.evaluate((theme) => { localStorage.setItem('doop-theme', theme); localStorage.setItem('doop-locale', 'en'); localStorage.setItem('doop:onboarding', '{"dismissed":true}') }, theme)
  await maya.goto(`${WEB}/c/${id}`)
  await maya.waitForSelector('[data-frame-surface] iframe')
  await wait(1500)
  await maya.click('[data-head-comments]')
  await wait(500)
  const box = (await (await maya.$('[data-frame-surface]'))!.boundingBox())!
  await maya.keyboard.press('m')
  await maya.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.22)
  await maya.mouse.down()
  await maya.mouse.move(box.x + box.width * 0.34, box.y + box.height * 0.22, { steps: 8 })
  await maya.mouse.up()
  await maya.waitForSelector('[data-mark-window] textarea:focus')
  await maya.keyboard.type('Can we say it softer? @')
  await maya.waitForFunction(() => document.querySelectorAll('[role="listbox"] [role="group"]').length === 3)
  await maya.waitForFunction(() => document.querySelector('[data-mark-window]')?.textContent?.includes('Saved'))
  await wait(700)
  await maya.screenshot({ path: `${OUT}091-1440-${theme}.png` as `${string}.png` })
  /* the second picture starts like the first */
  await maya.keyboard.press('Escape')
  await maya.click('[data-mark-window] [data-window-stop="1"]')
  await wait(500)
}
await b.close()
SHOTS
node_modules/.bin/tsx .playwright-mcp/DIA-144/shots.mts
FIN_DU_MORCEAU
echo "######## 6. Make the two pictures again"
demarrer
( time timeout 1200 bash trial/2-make-the-two-pictures-again.sh ) 2>&1 | tee trial-out/2-make-the-two-pictures-again.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/2-make-the-two-pictures-again.log
arreter
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
