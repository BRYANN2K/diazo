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
node_modules/.bin/tsx scripts/seed-demo.ts > /tmp/dia74-demo.log 2>&1 &
DEMO_PID=$!
for i in $(seq 1 60); do grep -q 'demo ready' /tmp/dia74-demo.log && break; sleep 2; done; tail -1 /tmp/dia74-demo.log

  set +a
}
arreter() { pkill -f seed-demo; sleep 1; pkill -9 -f 'seed-demo|vite|server/index' ; sleep 1; }
cat > trial/1-write-the-script-and-run-it.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-74
cat > .playwright-mcp/DIA-74/check.mts <<'CHECK'
/* Throwaway. "Ask an agent" on the demo: real pages, real keys, the real server, and outside
   agents over MCP on keys that this script makes there. Demo data only. */
import { existsSync } from 'node:fs'
import puppeteer, { type ElementHandle, type KeyInput, type Page } from 'puppeteer-core'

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

/* ---- what one sees: found by its words and its role, as one does ---- */
const named = (role: string, words: string) => `::-p-xpath(//*[(@role="${role}" or self::${role}) and contains(., "${words}")])`
const BUTTON = named('button', 'Ask an agent')
const MENU = '[role="menu"]'
/** Each row of the open menu: its lines, then the colour of its square. */
const rows = (page: Page) => async () =>
  page.$$eval('[role="menu"] [role="menuitem"]', (all) =>
    all.map((row) => {
      const lines = (row as HTMLElement).innerText.split('\n').map((line) => line.trim()).filter(Boolean)
      const square = [...row.querySelectorAll('*')].map((el) => { const { width, height } = el.getBoundingClientRect(); return width === height && width <= 12 && width >= 8 ? getComputedStyle(el).backgroundColor : '' }).find((colour) => colour && colour !== 'rgba(0, 0, 0, 0)')
      const colour = square === 'rgb(16, 203, 255)' ? 'cyan' : square === 'rgb(255, 255, 255)' ? 'white' : (square ?? '')
      return [...lines, ...(colour ? [colour] : [])].join(' | ')
    }),
  )
const title = (page: Page) => async () => page.$eval(MENU, (el) => (el as HTMLElement).innerText.split('\n')[0])
const isOpen = (page: Page) => async () => !!(await page.$(MENU))
async function openList(page: Page, canvas: string) {
  await page.goto(`${WEB}/c/${canvas}`)
  await page.waitForSelector('[data-head-comments]')
  await wait(1200)
  /* a reader's column opens again as they left it, and the button would fold it */
  if (!(await page.$('[data-ask-view="comments"]'))) await page.click('[data-head-comments]')
  await wait(500)
}
const openMenu = async (page: Page) => {
  await (await page.waitForSelector(BUTTON))!.click()
  await page.waitForSelector(MENU)
}
const choose = async (page: Page, words: string) => ((await page.waitForSelector(`${MENU} ${named('menuitem', words)}`)) as ElementHandle<Element>).click()

/* ---- two people and their agents ---- */
const maya = await person('maya@fieldnote.example')
const ines = await person()
await call(ines, 'POST', '/api/auth/sign-up/email', { email: 'ines@fieldnote.example', password: PASSWORD, name: 'Inès Moreau' })
const keyOf = async (page: Page) => (await call(page, 'POST', '/api/agent-keys', { name: 'Agents of the check' })).secret as string
const [mayaKey, inesKey] = [await keyOf(maya), await keyOf(ines)]
/** One call of an outside agent. */
async function agent(key: string, name: string, tool: string, args: object): Promise<string> {
  const res = await fetch(`http://localhost:${process.env.DEMO_API_PORT ?? 4410}/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${key}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: { agent_name: name, ...args } } }),
  })
  const text = await res.text()
  if (text.includes('"isError":true')) throw new Error(`${tool}: ${text.slice(0, 300)}`)
  return text
}
const newCanvas = async (name: string) => {
  const id = (await call(maya, 'POST', '/api/canvases', { name })).id as string
  await call(maya, 'PATCH', `/api/canvases/${id}`, { linkAccess: 'edit' })
  return id
}
const canvasOf = (id: string) => call(maya, 'GET', `/api/canvases/${id}`)
const onFrame = async (page: Page, frame: string, words: string) =>
  (await call(page, 'POST', `/api/frames/${frame}/comments`, { selector: 'h1', x: 30, y: 30, text: words })).id as string
/** Who was asked for each comment, on the server. */
const askedFor = (canvas: string, ids: string[]) => async () => {
  const all = await comments(canvas)
  return ids.map((id) => all.find((c) => c.id === id)?.targetAgent ?? null)
}
/** The comments as somebody who comes now gets them. */
const comments = (canvas: string): Promise<Any[]> =>
  maya.evaluate((canvas) => new Promise<Any[]>((done, fail) => {
    const ws = new WebSocket(`${location.origin.replace('http', 'ws')}/ws`)
    setTimeout(() => fail(new Error('no room')), 4000)
    ws.onopen = () => ws.send(JSON.stringify({ type: 'join', canvasId: canvas, clientId: `check-${Math.random()}`, name: 'check', kind: 'user' }))
    ws.onmessage = ({ data }) => { const said = JSON.parse(data); if (said.type === 'init') { ws.close(); done(said.comments) } }
  }), canvas)

const id = await newCanvas('Who does these')
await agent(inesKey, 'Codex', 'set_status', { canvas_id: id, status: 'Reading' })
await agent(inesKey, 'Codex', 'set_status', { canvas_id: id, status: '' })
await agent(mayaKey, 'Claude Code', 'set_status', { canvas_id: id, status: 'Drawing the landing page' })
await agent(mayaKey, 'Claude Code', 'create_frame', { canvas_id: id, name: 'Landing Hero', html: '<!doctype html><html><body><h1>Every interview, searchable</h1></body></html>' })
const frame = (await canvasOf(id)).frames[0].id as string
const three = [await onFrame(maya, frame, 'softer, no promise'), await onFrame(ines, frame, 'a smaller line'), await onFrame(maya, frame, 'quieter, just a link')]
const solved = await onFrame(maya, frame, 'solved already')
await call(maya, 'POST', `/api/comments/${solved}/resolve`)
const page1 = (await canvasOf(id)).pages[0].id as string
const writing = (await call(ines, 'POST', `/api/canvases/${id}/comments`, { pageId: page1, x: 900, y: 40, text: 'I am still wri', done: false })).id as string

/* 1: the button */
await openList(maya, id)
await check('1. the head, from left to right', async () =>
  maya.$$eval('[data-right-column] h2, [data-right-column] button', (all) => {
    const head = all.find((el) => el.tagName === 'H2' && el.textContent === 'Comments')!.getBoundingClientRect()
    return all.filter((el) => { const box = el.getBoundingClientRect(); return box.width > 0 && Math.abs(box.top + box.height / 2 - head.top - head.height / 2) < 4 }).sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left).map((el) => el.textContent || el.getAttribute('aria-label'))
  }), ['Comments', 'Ask an agent', 'Close'])
await openMenu(maya)
await check('1. the number: not the solved one, not the one Inès is writing', title(maya), 'Who does these 3')
await call(ines, 'PATCH', `/api/comments/${writing}/mark`, { note: 'I am done writing', done: true })
await check('1. it follows: Inès has finished her words', title(maya), 'Who does these 4')
await call(maya, 'POST', `/api/comments/${writing}/resolve`)
await check('1. and that one is solved', title(maya), 'Who does these 3')

/* 2: the agents */
await check('2. who drew the page, Diazo, the others, and the two last rows', async () => (await rows(maya)()).map((row) => row.replace(/\d+(s|m) ago/, 'a moment ago')), [
  'Claude Code | Drew this page | here now | cyan', 'Diazo | Starts right away | cyan', 'Codex | Connected by Inès Moreau | here now | cyan', 'Copy for another agent', 'Connect an agent | MCP',
])
await agent(inesKey, 'claude code', 'set_status', { canvas_id: id, status: 'Looking' })
await agent(mayaKey, 'CODEX', 'set_status', { canvas_id: id, status: 'Looking' })
await wait(500)
await check('2. a Claude Code and a Codex of two people are one line each', async () => (await rows(maya)()).map((row) => row.split(' | ')[0]!.toLowerCase()).slice(0, 3), ['claude code', 'diazo', 'codex'])
await check('2. with both people under it, the last first', async () => (await rows(maya)())[2]!.split(' | ')[1], 'Connected by you, Inès Moreau')

/* 3: the keys */
await press(maya, 'End')
await check('3. End goes to the last row', () => maya.evaluate(() => (document.activeElement as HTMLElement).innerText.split('\n')[0]), 'Connect an agent')
await press(maya, 'Home')
await press(maya, 'ArrowDown')
await check('3. Home, then the arrow', () => maya.evaluate(() => (document.activeElement as HTMLElement).innerText.split('\n')[0]), 'Diazo')
await press(maya, 'Escape')
await check('3. Esc closes the menu', isOpen(maya), false)
await check('3. and leaves the list', says(maya, 'softer, no promise'), true)
await check('3. the button has the keyboard', () => maya.evaluate(() => document.activeElement?.textContent), 'Ask an agent')

/* 4: the copy, and the window that connects */
await openMenu(maya)
await choose(maya, 'Copy for another agent')
await check('4. the notice of the copy', says(maya, 'Copied. Paste it to your agent.'), true)
const copied = await maya.evaluate(() => navigator.clipboard.readText())
await check('4. the link, then the ids in the order of the list', async () => { const [link, ids] = copied.split('\n'); return [link, ids!.split(', ').sort()] }, [`${WEB}/c/${id}`, [...three].sort()])
await check('4. what to call, with no key and no words of anybody', async () => [copied.includes(`get_review({ canvas_id: "${id}"`), copied.includes('resolve_comment'), copied.split('\n').length, copied.includes(mayaKey), /softer|quieter|Maya|Inès/.test(copied)], [true, true, 3, false, false])
await check('4. it asked nobody', askedFor(id, three), [null, null, null])
await openMenu(maya)
await choose(maya, 'Connect an agent')
await check('4. Connect an agent opens the window of today', async () => maya.$eval('[role="dialog"]', (el) => /Connect/.test(el.textContent!)), true)
await press(maya, 'Escape')
await wait(400)

/* 5: no network, and the button is off (DIA-151); then a request that fails; then the choice, while one of the three is solved */
const offNow = () =>
  maya.$eval(BUTTON, (el) => [el.getAttribute('aria-disabled'), document.getElementById(el.getAttribute('aria-describedby') ?? '')?.textContent ?? ''])
await maya.setOfflineMode(true)
await check('5. without a network the button is off, and says why', offNow, ['true', 'No connection'])
await maya.setOfflineMode(false)
await check('5. and it is on again once the network is back', offNow, [null, ''])
let sent = 0
let fails = true
await maya.setRequestInterception(true)
maya.on('request', async (request) => {
  if (request.method() !== 'POST' || !request.url().endsWith('/asks')) return void request.continue()
  if (fails) return void request.abort('failed')
  sent++
  await call(ines, 'POST', `/api/comments/${three[2]}/resolve`)
  await wait(600)
  await request.continue()
})
await openMenu(maya)
await choose(maya, 'Claude Code')
await check('5. a request that fails: one notice', says(maya, 'The agent could not be asked. Try again.'), true)
await check('5. the comments are as they were', askedFor(id, three), [null, null, null])
fails = false
await openMenu(maya)
await maya.evaluate(() => { const row = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((el) => /^claude code/i.test(el.innerText))!; row.click(); row.click() })
await check('5. two quick presses, one solved on the way: the notice', says(maya, '2 comments asked. 1 was no longer free.'), true)
await check('5. one request left', async () => sent, 1)
await check('5. the server: two for that agent, the solved one for nobody', async () => (await askedFor(id, three)()).map((name) => name?.toLowerCase() ?? null), ['claude code', 'claude code', null])
await check('5. that agent is told with its next tool', async () => (await agent(mayaKey, 'Claude Code', 'get_canvas', { canvas_id: id })).includes('ASKED OF YOU'), true)
await check('5. Diazo did not start', async () => (await call(maya, 'GET', `/api/canvases/${id}/runs`) as Any[]).filter((run) => run.kind !== 'external').length, 0)

/* 6: nothing is left */
const reason = () => maya.$eval(BUTTON, (el) => document.getElementById(el.getAttribute('aria-describedby') ?? '')?.textContent ?? '')
await check('6. the button is off, and says why to a screen reader', async () => [await maya.$eval(BUTTON, (el) => el.getAttribute('aria-disabled')), await reason()], ['true', 'Every open comment already has an agent'])
await maya.mouse.move(700, 500)
await maya.focus('[data-right-column] button[aria-label="Close"]')
await press(maya, 'Tab', 'Shift')
const tip = () => maya.$eval('[role="tooltip"]', (el) => el.textContent)
await check('6. to the keys', tip, 'Every open comment already has an agent')
await maya.evaluate(() => (document.activeElement as HTMLElement).blur())
await wait(300)
await (await maya.$(BUTTON))!.hover()
await check('6. to the pointer', tip, 'Every open comment already has an agent')
await (await maya.$(BUTTON))!.click()
await wait(300)
await check('6. a press opens nothing', isOpen(maya), false)

/* 7: Diazo, with a task and without */
const wall = await newCanvas('Nobody was here')
const page2 = (await canvasOf(wall)).pages[0].id as string
const one = (await call(maya, 'POST', `/api/canvases/${wall}/comments`, { pageId: page2, x: 10, y: 10, text: 'calmer' })).id as string
await openList(ines, wall)
await openMenu(ines)
await check('7. where no agent ever was: Diazo and the two rows', rows(ines), ['Diazo | Starts right away | cyan', 'Copy for another agent', 'Connect an agent | Claude Code, Codex, Cursor | MCP'])
await check('7. for one comment', title(ines), 'Who does this one')
await choose(ines, 'Diazo')
await check('7. Inès has no task left: the wall opens', async () => !!(await ines.$('[role="dialog"], [role="alertdialog"]')), true)
console.log(`    the wall: ${JSON.stringify((await ines.$eval('[role="dialog"], [role="alertdialog"]', (el) => (el as HTMLElement).innerText).catch(() => '')).split('\n').slice(0, 2))}`)
await check('7. and no notice beside it', says(ines, 'could not be asked'), false)
await check('7. the comment is as it was', askedFor(wall, [one]), [null])
await openList(maya, wall)
await openMenu(maya)
await choose(maya, 'Diazo')
await check('7. Maya has some: asked', says(maya, '1 comment asked.'), true)
await check('7. of Diazo', askedFor(wall, [one]), ['Diazo'])

/* 8: who has the button */
const roles = await newCanvas('Roles')
const page3 = (await canvasOf(roles)).pages[0].id as string
await call(maya, 'POST', `/api/canvases/${roles}/comments`, { pageId: page3, x: 10, y: 10, text: 'closer' })
await openList(ines, roles)
await openMenu(ines)
await call(maya, 'PATCH', `/api/canvases/${roles}`, { linkAccess: 'comment' })
await check('8. the right goes while the menu is open: no menu, no button', async () => [await isOpen(ines)(), !!(await ines.$(BUTTON))], [false, false])
for (const linkAccess of ['comment', 'view']) {
  await call(maya, 'PATCH', `/api/canvases/${roles}`, { linkAccess })
  await openList(ines, roles)
  await check(`8. ${linkAccess}: the list, and no button`, async () => [await says(ines, 'closer')(), !!(await ines.$(BUTTON))], [true, false])
  await check(`8. ${linkAccess}: the server keeps the agents to itself`, async () => (await answer(ines, 'GET', `/api/canvases/${roles}/outside-agents`)).status, 403)
  await check(`8. ${linkAccess}: and refuses an ask`, async () => (await answer(ines, 'POST', `/api/canvases/${roles}/asks`, { agent: 'Codex', commentIds: ['x'] })).status, 403)
}
const guest = await person()
await guest.goto(`${WEB}/c/${roles}`)
await wait(1500)
await check('8. a guest: no button, and no agents from the server', async () => [!!(await guest.$(BUTTON)), (await answer(guest, 'GET', `/api/canvases/${roles}/outside-agents`)).status], [false, 401])

/* 9: twenty agents, a long name, a low window */
const many = await newCanvas('Many agents')
const page4 = (await canvasOf(many)).pages[0].id as string
await call(maya, 'POST', `/api/canvases/${many}/comments`, { pageId: page4, x: 10, y: 10, text: 'closer' })
const LONG = `Agent ${'with a very long name '.repeat(4)}`.slice(0, 80).trim()
for (const name of [LONG, ...Array.from({ length: 19 }, (_, at) => `Helper ${at + 1}`)]) await agent(mayaKey, name, 'set_status', { canvas_id: many, status: 'Looking' })
await maya.setViewport({ width: 1440, height: 650 })
await openList(maya, many)
await openMenu(maya)
await check('9. twenty agents and Diazo', async () => (await rows(maya)()).length, 23)
const box = (await (await maya.$(MENU))!.boundingBox())!
await maya.mouse.move(box.x + 100, box.y + box.height / 2)
await maya.mouse.wheel({ deltaY: 3000 })
await wait(400)
await check('9. in a window 650px high the wheel reaches the last two rows', () => maya.$$eval('[role="menu"] [role="menuitem"]', (all) => all.slice(-2).map((row) => { const { left, top, width, height } = row.getBoundingClientRect(); return row.contains(document.elementFromPoint(left + width / 2, top + height / 2)) && top + height <= innerHeight })), [true, true])
await check('9. the long name ends in "…" and is whole under the pointer', () => maya.$$eval('[role="menu"] [title]', (all, long) => all.filter((el) => el.getAttribute('title') === long).map((el) => el.scrollWidth > el.clientWidth), LONG), [true])

/* 10: a small window has the list as it was */
await maya.setViewport({ width: 900, height: 900 })
await maya.goto(`${WEB}/c/${many}`)
await wait(1500)
await maya.click('[data-editor-more]')
await wait(400)
await (await maya.$$('[role="menu"] > [role="menuitem"]')).at(-1)!.click()
await check('10. at 900px: the list, and no button', async () => [await says(maya, 'closer')(), !!(await maya.$(BUTTON))], [true, false])

await browser.close()
console.log(bad ? `${bad} wrong` : 'all right')
process.exit(bad ? 1 : 0)
CHECK
node_modules/.bin/tsx .playwright-mcp/DIA-74/check.mts
FIN_DU_MORCEAU
echo "######## 4. Write the script and run it"
demarrer
( time timeout 1200 bash trial/1-write-the-script-and-run-it.sh ) 2>&1 | tee trial-out/1-write-the-script-and-run-it.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-write-the-script-and-run-it.log
arreter
cat > trial/2-make-the-two-pictures-again.sh <<'FIN_DU_MORCEAU'
cat > .playwright-mcp/DIA-74/shots.mts <<'SHOTS'
/* Throwaway. The two pictures of the pull request, 306 in light and in dark, on the demo. It
   takes a minute and a half: Codex has to be gone for one, to have a time beside it. */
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
await call(ines, 'POST', '/api/auth/sign-up/email', { email: 'ines@fieldnote.example', password, name: 'Inès' })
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
const left = Date.now()
await agent(mine, 'Claude Code', 'set_status', { canvas_id: id, status: 'Drawing the landing page' })
await agent(mine, 'Claude Code', 'create_frame', { canvas_id: id, name: 'Landing Hero', width: landing.width, height: landing.height, html: landing.html })
const frame = (await call(maya, 'GET', `/api/canvases/${id}`)).frames[0].id
for (const [selector, x, y, text] of [['h1', 520, 330, 'softer, no promise'], ['h1', 200, 220, 'a smaller line here'], ['h1', 420, 560, 'quieter, just a link']] as const)
  await call(maya, 'POST', `/api/frames/${frame}/comments`, { selector, x, y, text })
await wait(Math.max(0, 62_000 - (Date.now() - left)))
for (const theme of ['light', 'dark']) {
  /* it is here and its work is over: no card above the bar */
  await agent(mine, 'Claude Code', 'set_status', { canvas_id: id, status: '' })
  await maya.evaluate((theme) => { localStorage.setItem('doop-theme', theme); localStorage.setItem('doop-locale', 'en'); localStorage.setItem('doop:onboarding', '{"dismissed":true}') }, theme)
  await maya.goto(`${WEB}/c/${id}`)
  await maya.waitForSelector('[data-frame-title]')
  await wait(1500)
  await maya.click('[data-head-comments]')
  await (await maya.waitForSelector('[data-ask-an-agent="3"]'))!.click()
  await maya.waitForFunction(() => document.querySelectorAll('[data-ask-agent]').length === 3)
  await maya.hover('[data-ask-agent="Claude Code"]')
  await wait(700)
  await maya.screenshot({ path: `${OUT}306-1440-${theme}.png` as `${string}.png` })
}
await b.close()
SHOTS
node_modules/.bin/tsx .playwright-mcp/DIA-74/shots.mts
FIN_DU_MORCEAU
echo "######## 6. Make the two pictures again"
demarrer
( time timeout 1200 bash trial/2-make-the-two-pictures-again.sh ) 2>&1 | tee trial-out/2-make-the-two-pictures-again.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/2-make-the-two-pictures-again.log
arreter
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
