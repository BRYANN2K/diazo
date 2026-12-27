set +e
mkdir -p trial-out
bun install --frozen-lockfile
export CHROME_PATH="${CHROME_PATH:-$(./node_modules/.bin/browsers install "chrome@$(cat .chrome-version)" --path "$HOME/.cache/doop-chrome" | sed 's/^[^ ]* //' | tail -1)}"
"$CHROME_PATH" --version

export DEMO_API_PORT=4477
export DEMO_WEB_PORT=4377

demarrer() {
  set -a
export DEMO_API_PORT=4477 DEMO_WEB_PORT=4377 WEBHOOK_ALLOW_PRIVATE_URLS=true
node_modules/.bin/tsx scripts/seed-demo.ts > /tmp/dia167-demo.log 2>&1 &
DEMO_PID=$!
for i in $(seq 1 60); do grep -q 'demo ready' /tmp/dia167-demo.log && break; sleep 2; done; tail -1 /tmp/dia167-demo.log

  set +a
}
arreter() { pkill -f seed-demo; sleep 1; pkill -9 -f 'seed-demo|vite|server/index' ; sleep 1; }
cat > trial/1-write-the-script-and-run-it.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-167
cat > .playwright-mcp/DIA-167/check.mts <<'CHECK'
/* Throwaway. A solved comment opened again, and the link to one, on the demo: real pages, real keys,
   the real server, two people, a guest, an outside agent over MCP on a key that this script makes
   there, and a webhook receiver that counts. Demo data only. */
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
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

/* ---- what one sees ---- */
const THREAD = '[data-comment-popover]'
const AGAIN = '[data-open-again]'
const ROWS = '[data-comment-row]'
const pin = (words: string) => `[data-comment-pin][aria-label*="${words}"]`
const has = (page: Page, el: string) => async () => !!(await page.$(el))
const notice = (page: Page) => async () => page.$$eval('[data-slot="toast"]', (all) => all.map((el) => (el as HTMLElement).innerText.replace(/\s+/g, ' ').trim()))
const rows = (page: Page) => async () => page.$$eval(`${ROWS} > .break-words`, (all) => all.map((el) => el.textContent))
const tab = (page: Page) => async () => page.$$eval('[aria-pressed="true"]', (all) => all.map((el) => el.textContent ?? '').find((words) => /^(Open|Resolved)/.test(words)))
const named = (words: string) => `::-p-xpath(//button[starts-with(., "${words}")])`
async function open(page: Page, at: string) {
  await page.goto(`${WEB}/c/${at}`)
  await page.waitForSelector('[data-frame-surface] iframe')
  await wait(1200)
}
async function solvedList(page: Page) {
  if (!(await page.$('[data-ask-view="comments"]'))) await page.click('[data-head-comments]')
  await (await page.waitForSelector(named('Resolved')))!.click()
  await page.waitForSelector(ROWS)
}

/* ---- who is there ---- */
const maya = await person('maya@fieldnote.example')
const ines = await person()
await call(ines, 'POST', '/api/auth/sign-up/email', { email: 'ines@fieldnote.example', password: PASSWORD, name: 'Inès Rivera' })
const key = (await call(maya, 'POST', '/api/agent-keys', { name: 'Agents of the check' })).secret as string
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
const heard: string[] = []
const hook = createServer((req, res) => {
  let body = ''
  req.on('data', (part) => (body += part))
  req.on('end', () => { heard.push(JSON.parse(body).type); res.end('ok') })
})
await new Promise<void>((done) => hook.listen(0, '127.0.0.1', done))

const id = (await call(maya, 'POST', '/api/canvases', { name: 'Again' })).id as string
await call(maya, 'PATCH', `/api/canvases/${id}`, { linkAccess: 'comment' })
const html = '<!doctype html><html><body style="margin:0"><h1 style="height:600px;margin:0">Every interview, searchable</h1></body></html>'
const frame = (await call(maya, 'POST', `/api/canvases/${id}/frames`, { name: 'Landing Hero', x: 0, y: 0, width: 900, height: 700, html })).id as string
await call(maya, 'POST', '/api/webhooks', { url: `http://127.0.0.1:${(hook.address() as AddressInfo).port}/`, events: ['comment.created', 'comment.replied', 'comment.resolved', 'review.sent', 'task.completed', 'task.failed'] })

/** The canvas as somebody who comes now gets it. */
const now = (): Promise<Any> =>
  maya.evaluate((canvas) => new Promise<Any>((done, fail) => {
    const ws = new WebSocket(`${location.origin.replace('http', 'ws')}/ws`)
    setTimeout(() => fail(new Error('no room')), 4000)
    ws.onopen = () => ws.send(JSON.stringify({ type: 'join', canvasId: canvas, clientId: `check-${Math.random()}`, name: 'check', kind: 'user' }))
    ws.onmessage = ({ data }) => { const said = JSON.parse(data); if (said.type === 'init') { ws.close(); done(said) } }
  }), id)
const one = async (which: string) => (await now()).comments.find((c: Any) => c.id === which) ?? {}
const solved = (...ids: string[]) => async () => { const { comments } = await now(); return ids.map((which) => !!comments.find((c: Any) => c.id === which)?.resolvedAt) }
const lines = async () => (await now()).activity.filter((line: Any) => line.message === 'opened a comment again').map((line: Any) => line.actorName)
/** What must not move: webhooks, tasks spent, runs, the status of the frame. */
const quiet = async () => {
  await wait(800)
  const { canvas } = await now()
  return [heard.length, (await call(maya, 'GET', '/api/agent-allowance')).used, (await call(maya, 'GET', `/api/canvases/${id}/runs`)).length, canvas.frames.find((f: Any) => f.id === frame)?.approval?.statusId ?? 'none']
}
const comment = async (text: string, x: number, y: number, on = frame) => (await call(maya, 'POST', `/api/frames/${on}/comments`, { selector: 'h1', snippet: '', x, y, text })).id as string
const reply = async (which: string, text: string) => (await call(ines, 'POST', `/api/comments/${which}/replies`, { text })).id as string
const solve = (which: string) => call(maya, 'POST', `/api/comments/${which}/resolve`)

/* 1: from its line, with the pointer, by somebody who can only comment */
const small = await comment('Too small', 200, 150)
const early = await reply(small, 'Not this one')
await solve(early)
await wait(400)
const late = await reply(small, 'Yes, bigger')
await solve(small)
await check('1. solved, with its two answers', solved(small, early, late), [true, true, true])
await Promise.all([open(maya, id), open(ines, id)])
await check('1. a solved comment has no pin', has(maya, pin('Too small')), false)
await check('1. the webhook heard: one comment, two answers, two solved', async () => heard.length, 5)
let was = await quiet()
await solvedList(ines)
await check('1. its line, in the tab of the solved ones', rows(ines), ['Too small'])
await ines.click(AGAIN)
await check('1. it is open, with the answer that closed with it; the one solved before stays', solved(small, early, late), [false, true, false])
await check('1. the pin is back for who pressed', has(ines, pin('Too small')), true)
await check('1. and for the other person, without a reload', has(maya, pin('Too small')), true)
await check('1. the activity says who did it', lines, ['Inès Rivera'])
await check('1. no webhook, no task, no run, and the frame keeps its status', quiet, was)

/* 2: from its thread, with the keys, where Solve was */
await maya.click(pin('Too small'))
await maya.waitForSelector(THREAD)
await check('2. an open comment has Solve and no "Open again"', async () => [await has(maya, AGAIN)(), !!(await maya.$(`${THREAD} ${named('Solve')}`))], [false, true])
await solve(small)
await check('2. solved while one reads it, it has "Open again"', has(maya, `${THREAD} ${AGAIN}`), true)
await maya.focus(`${THREAD} ${AGAIN}`)
await press(maya, 'Enter')
await check('2. Enter opens it', solved(small), [false])
await check('2. and the keyboard stays in the thread', () => maya.evaluate((el) => !!document.activeElement?.closest(el), THREAD), true)
await press(maya, 'Escape')

/* 3: after an agent did it */
await agent('Reader', 'set_status', { canvas_id: id, status: 'Reading' })
const dark = await comment('@Reader too dark', 600, 150)
await check('3. the agent is asked', async () => (await one(dark)).targetAgent, 'Reader')
await agent('Reader', 'get_review', { canvas_id: id, review_id: (await one(dark)).reviewId, claim: true })
await agent('Reader', 'resolve_comment', { canvas_id: id, comment_id: dark })
await check('3. the agent solved it', async () => (await one(dark)).resolvedBy, 'Reader')
was = await quiet()
await call(ines, 'POST', `/api/comments/${dark}/open-again`)
await check('3. nothing is left of the ask', async () => { const c = await one(dark); return ['resolvedAt', 'resolvedBy', 'reviewId', 'forAgent', 'targetAgent', 'claimedBy', 'claimedAt', 'failedAt', 'failureReason'].filter((field) => field in c) }, [])
await check('3. the agent is asked nothing', async () => (await agent('Reader', 'get_canvas', { canvas_id: id })).includes('ASKED OF YOU'), false)
await check('3. nothing left', quiet, was)

/* 4: two people at once, then on an open one */
await solve(small)
const before = (await lines()).length
was = await quiet()
const both = await Promise.all([maya, ines].map((page) => answer(page, 'POST', `/api/comments/${small}/open-again`)))
await check('4. both are answered', async () => both.map(({ status }) => status), [200, 200])
await check('4. it opened once', async () => (await lines()).length - before, 1)
await call(maya, 'POST', `/api/comments/${small}/open-again`)
await check('4. on an open one nothing changes', async () => (await lines()).length - before, 1)
await check('4. nothing left', quiet, was)

/* 5: the link to a solved one */
await solve(small)
const link = (which: string) => `${id}?frame=${frame}&comment=${which}`
await open(ines, link(small))
await check('5. the notice', notice(ines), ['This comment is solved Show it'])
await check('5. no thread opens', has(ines, THREAD), false)
await ines.click('[data-slot="toast-action"]')
await check('5. "Show it": the line is marked', async () => ines.$eval(`${ROWS}[aria-current="true"]`, (el) => el.textContent!.includes('Too small')), true)
await check('5. in the tab of the solved ones', async () => (await tab(ines)())?.startsWith('Resolved'), true)
await open(ines, link('nobody-has-it'))
await check('5. a link to one that is gone, on its frame', notice(ines), ['This comment is not here any more.'])
await open(ines, link(dark))
await check('5. a link to an open one opens its thread', has(ines, THREAD), true)
await check('5. and says nothing', notice(ines), [])

/* 6: who can only look, and a guest */
await call(maya, 'PATCH', `/api/canvases/${id}`, { linkAccess: 'view' })
await open(ines, id)
await solvedList(ines)
await check('6. who can only look has no button', has(ines, AGAIN), false)
await check('6. and the server refuses', async () => (await answer(ines, 'POST', `/api/comments/${small}/open-again`)).status, 403)
const guest = await person()
await open(guest, link(small))
await check('6. a guest reads that it is solved, without "Show it"', notice(guest), ['This comment is solved'])
await check('6. and is refused', async () => (await answer(guest, 'POST', `/api/comments/${small}/open-again`)).status, 401)
await open(guest, link('nobody-has-it'))
await check('6. or that it is gone', notice(guest), ['This comment is not here any more.'])
await check('6. it is still solved', solved(small), [true])
await call(maya, 'PATCH', `/api/canvases/${id}`, { linkAccess: 'comment' })

/* 7: its frame is deleted */
const other = (await call(maya, 'POST', `/api/canvases/${id}/frames`, { name: 'Pricing', x: 1000, y: 0, width: 400, height: 300, html })).id as string
const lost = await comment('On a frame that goes', 10, 10, other)
await solve(lost)
await call(maya, 'DELETE', `/api/frames/${other}`)
await check('7. the server says why', async () => { const { status, text } = await answer(ines, 'POST', `/api/comments/${lost}/open-again`); return [status, JSON.parse(text).gone] }, [409, 'frame'])
await open(ines, `${id}?frame=${other}&comment=${lost}`)
await check('7. and its link', notice(ines), ['This comment is not here any more.'])

/* 8: in Portuguese, on a computer and in the sheet of a phone */
for (const width of [1440, 390]) {
  const bia = await person('maya@fieldnote.example', width, 'pt-BR')
  await open(bia, link(small))
  await check(`8. ${width}px in Portuguese: the notice`, notice(bia), ['Este comentário está resolvido Mostrar'])
  await bia.click('[data-slot="toast-action"]')
  await bia.waitForSelector(`${ROWS}[aria-current="true"]`)
  await wait(500)
  await check(`8. ${width}px: the button, whole`, () => bia.$eval(AGAIN, (el) => [el.textContent, el.scrollWidth <= el.clientWidth + 1]), ['Reabrir', true])
  await bia.click(AGAIN)
  await check(`8. ${width}px: it opens`, solved(small), [false])
  await solve(small)
}

console.log(bad ? `${bad} wrong` : 'all right')
hook.close()
await browser.close()
process.exit(bad ? 1 : 0)
CHECK
node_modules/.bin/tsx .playwright-mcp/DIA-167/check.mts
FIN_DU_MORCEAU
echo "######## 4. Write the script and run it"
demarrer
( time timeout 1200 bash trial/1-write-the-script-and-run-it.sh ) 2>&1 | tee trial-out/1-write-the-script-and-run-it.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-write-the-script-and-run-it.log
arreter
cat > trial/2-the-page-from-before-kept-open.sh <<'FIN_DU_MORCEAU'
mkdir -p /tmp/dia-167/base && git archive ff45aa73 | tar -x -C /tmp/dia-167/base && ln -s "$PWD/node_modules" /tmp/dia-167/base/node_modules
cat > .playwright-mcp/DIA-167/old-page.mts <<'OLD'
/* Throwaway. The app as it was before this branch, kept open while the server is the one of this
   branch: a comment opened again comes back on it, and what it does itself still works. BASE is a
   folder with the code from before (git archive of the commit the branch starts from) and its
   node_modules. */
import { execFile, spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { createServer, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'
import { promisify } from 'node:util'
import puppeteer, { type Page } from 'puppeteer-core'
import { preview } from 'vite'

type Any = Record<string, any>
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const BASE = process.env.BASE ?? '/tmp/dia-167/base'
const CHROME = process.env.CHROME_PATH!
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
let bad = 0
const is = (what: string, got: unknown, wanted: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(wanted)
  if (!ok) bad++
  console.log(ok ? `ok  ${what}` : `NO  ${what}\n    got    ${JSON.stringify(got)}\n    wanted ${JSON.stringify(wanted)}`)
}
const freePort = () =>
  new Promise<number>((done) => {
    const probe = createServer().listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as AddressInfo
      probe.close(() => done(port))
    })
  })

const work = mkdtempSync(path.join(tmpdir(), 'dia167-'))
const built = async (from: string, name: string) => {
  const out = path.join(process.env.DIST ?? work, name)
  if (!existsSync(path.join(out, 'index.html')))
    await promisify(execFile)(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--outDir', out, '--emptyOutDir'], { cwd: from, env: { ...process.env, NODE_ENV: 'production' }, maxBuffer: 1 << 26 })
  return out
}
const dist = { old: await built(BASE, 'old'), new: await built(ROOT, 'new') }
const [api, web] = [await freePort(), await freePort()]
const origin = `http://localhost:${web}`
const server = spawn(process.execPath, ['--import', pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href, path.join(ROOT, 'server/index.ts')], {
  cwd: work,
  stdio: 'ignore',
  env: { PATH: process.env.PATH, HOME: work, PORT: String(api), BETTER_AUTH_URL: origin, RESIDENT_TASK_LIMIT: '25', REQUIRE_EMAIL_VERIFICATION: 'false' },
})
process.on('exit', () => server.kill('SIGKILL'))
for (let i = 0; !(await fetch(`http://localhost:${api}/healthz`).then((r) => r.ok, () => false)); i++) {
  if (i > 300) throw new Error('the server did not start')
  await wait(200)
}
const target = { target: `http://localhost:${api}` }
const serve = (outDir: string) =>
  preview({ configFile: false, logLevel: 'error', appType: 'spa', build: { outDir }, preview: { port: web, strictPort: true, proxy: { '/api': target, '/i': target, '/ws': { target: `ws://localhost:${api}`, ws: true } } } })

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
async function person(name: string) {
  const page = await (await browser.createBrowserContext()).newPage()
  page.setDefaultTimeout(10_000)
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.setViewport({ width: 1440, height: 900 })
  await page.goto(origin)
  const call = (method: string, url: string, body?: object) =>
    page.evaluate(
      async (method, url, body) => {
        const res = await fetch(url, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) })
        return { status: res.status, body: await res.json().catch(() => null) }
      },
      method,
      url,
      body as Any | undefined,
    ) as Promise<{ status: number; body: Any }>
  await call('POST', '/api/auth/sign-up/email', { email: `${name.toLowerCase()}@dia167.test`, password: 'password12345', name })
  await page.evaluate(() => {
    localStorage.setItem('doop-locale', 'en')
    localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  })
  return { page, call }
}

let front = await serve(dist.old)
try {
  const [ann, ben] = [await person('Ann'), await person('Ben')]
  const canvas = (await ann.call('POST', '/api/canvases', { name: 'Old page' })).body
  const pageId = canvas.pages[0].id as string
  const html = '<body style="margin:0"><h1 style="margin:0;height:300px;font:700 40px Arial">Notes that write themselves</h1></body>'
  const frame = (await ann.call('POST', `/api/canvases/${canvas.id}/frames`, { name: 'Hero', x: 0, y: 0, width: 600, height: 300, html })).body
  await ann.call('PATCH', `/api/canvases/${canvas.id}`, { linkAccess: 'comment' })
  const { page } = ann
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(String(error)))
  const PIN = '[data-comment-pin][aria-label*="Too small"]'
  const read = async (what: string, look: () => Promise<unknown>, wanted: unknown) => {
    let got: unknown
    for (let i = 0; i < 40; i++) {
      got = await look().catch((error) => String(error).split('\n')[0])
      if (JSON.stringify(got) === JSON.stringify(wanted)) break
      await wait(150)
    }
    is(what, got, wanted)
  }
  const pins = () => page.$$eval(PIN, (all) => all.length)
  const comment = (await ann.call('POST', `/api/frames/${frame.id}/comments`, { selector: 'h1', snippet: '', x: 200, y: 100, text: 'Too small' })).body
  await ben.call('POST', `/api/comments/${comment.id}/replies`, { text: 'I agree' })
  await ann.call('POST', `/api/comments/${comment.id}/resolve`)
  await page.goto(`${origin}/c/${canvas.id}`)
  await page.waitForSelector('[data-frame-surface] iframe')
  await page.click('[data-head-comments]')
  await (await page.waitForSelector('::-p-xpath(//button[starts-with(., "Resolved")])'))!.click()
  await page.waitForFunction(() => document.body.innerText.includes('Too small'))
  await read('old page: it is the one from before: no "Open again" on a solved comment', () => page.evaluate(() => [document.body.innerText.includes('Too small'), document.body.innerText.includes('Open again')]), [true, false])
  await read('old page: a solved comment has no pin', pins, 0)
  const again = await ben.call('POST', `/api/comments/${comment.id}/open-again`)
  is('somebody else opens it again', [again.status, again.body.resolvedAt ?? null], [200, null])
  await read('old page: the pin is back, without a reload', pins, 1)
  await page.click(PIN)
  await read('old page: its thread has its answer', () => page.$eval('[data-comment-popover]', (el) => el.textContent!.includes('I agree')), true)
  await (await page.waitForSelector('::-p-xpath(//*[@data-comment-popover]//button[starts-with(., "Solve")])'))!.click()
  await read('old page: it can solve it again', pins, 0)
  is('old page: no error', errors, [])

  /* the page of now, on the same comment */
  await front.close()
  front = await serve(dist.new)
  await page.goto(`${origin}/c/${canvas.id}?frame=${frame.id}&comment=${comment.id}`)
  await read('page of now: the link says that it is solved', () => page.$$eval('[data-slot="toast"]', (all) => all.map((el) => el.textContent)), ['This comment is solvedShow it'])
  console.log(bad ? `${bad} NOT right` : 'all right')
} finally {
  await browser.close()
  await front.close()
  server.kill('SIGTERM')
  await wait(500)
  rmSync(work, { recursive: true, force: true })
  process.exitCode = bad ? 1 : 0
}
OLD
node_modules/.bin/tsx .playwright-mcp/DIA-167/old-page.mts
FIN_DU_MORCEAU
echo "######## 6. The page from before, kept open"
demarrer
( time timeout 1200 bash trial/2-the-page-from-before-kept-open.sh ) 2>&1 | tee trial-out/2-the-page-from-before-kept-open.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/2-the-page-from-before-kept-open.log
arreter
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
