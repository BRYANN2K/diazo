set +e
mkdir -p trial-out
bun install --frozen-lockfile
export CHROME_PATH="${CHROME_PATH:-$(./node_modules/.bin/browsers install "chrome@$(cat .chrome-version)" --path "$HOME/.cache/doop-chrome" | sed 's/^[^ ]* //' | tail -1)}"
"$CHROME_PATH" --version

export DEMO_API_PORT=4570
export DEMO_WEB_PORT=4470

demarrer() {
  set -a
export DEMO_API_PORT=4570 DEMO_WEB_PORT=4470
node_modules/.bin/tsx scripts/seed-demo.ts > /tmp/dia170-demo.log 2>&1 &
DEMO_PID=$!
for i in $(seq 1 60); do grep -q 'demo ready' /tmp/dia170-demo.log && break; sleep 2; done; tail -1 /tmp/dia170-demo.log

  set +a
}
arreter() { pkill -f seed-demo; sleep 1; pkill -9 -f 'seed-demo|vite|server/index' ; sleep 1; }
cat > trial/1-the-script-of-the-server.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-170
cat > .playwright-mcp/DIA-170/check.mts <<'CHECK'
/* Throwaway. The comments an outside agent does as one run, through a real server that this script
   starts on a database of its own: two people, an agent over MCP, a webhook receiver, and a server
   that is killed and started again. At each step it prints the run and its comments, then ok or NO.
   No key, no account, no demo. Run it from the root of the clone. */
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
const load = <T,>(file: string) => import(path.join(process.cwd(), file)) as Promise<T>
const { startPgServer } = await load<any>('tests/pgliteServer.ts')
const { openPost } = await load<any>('tests/post.ts')
const { StubModel } = await load<any>('tests/stubModel.ts')
const { wait: firstWait } = await load<any>('cli/test/firstWait.ts')
const { Session } = await load<any>('cli/src/session.ts')
const { parseInvocation } = await load<any>('cli/src/args.ts')

type Any = Record<string, any>
let bad = 0
const check = (what: string, got: unknown, wanted: unknown) => {
  const right = JSON.stringify(got) === JSON.stringify(wanted)
  if (!right) bad++
  console.log(`${right ? 'ok ' : 'NO '} ${what}: ${JSON.stringify(got)}${right ? '' : `, not ${JSON.stringify(wanted)}`}`)
}
const title = (words: string) => console.log(`\n== ${words}`)
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms))
async function until<T>(read: () => Promise<T | undefined | false>, what: string): Promise<T> {
  for (let i = 0; i < 150; i++) {
    const got = await read()
    if (got) return got
    await pause(100)
  }
  throw new Error(`waited 15 s for ${what}`)
}

/* ---- the server and what is around it ---- */
const dir = mkdtempSync(path.join(tmpdir(), 'dia170-'))
const [pg, post, stub] = await Promise.all([startPgServer(path.join(dir, 'pg')), openPost(), StubModel.start()])
const port = await new Promise<number>((resolve) => {
  const probe = createServer().listen(0, '127.0.0.1', () => {
    const { port } = probe.address() as { port: number }
    probe.close(() => resolve(port))
  })
})
const API = `http://localhost:${port}`
let server: ChildProcess
async function start() {
  server = spawn(process.execPath, ['--import', 'tsx', path.join(process.cwd(), 'server/index.ts')], {
    cwd: process.cwd(),
    env: {
      PATH: process.env.PATH, HOME: dir, TMPDIR: process.env.TMPDIR,
      ...{ PORT: String(port), BETTER_AUTH_URL: API, BETTER_AUTH_SECRET: 'only-for-this-check-only-for-this-check' },
      ...{ DATABASE_URL: pg.url, RESIDENT_TASK_LIMIT: '4', DOOP_RUNNER_LEASE_MS: '1200', POSTHOG_KEY: '', OPENAI_API_KEY: '' },
      ...post.env, SMTP_HOST: '', ...stub.tierEnv(),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let said = ''
  server.stdout!.on('data', (c) => (said += c))
  server.stderr!.on('data', (c) => (said += c))
  server.once('exit', (code) => code && console.log(said.slice(-1500)))
  await until(async () => fetch(`${API}/healthz`).then((r) => r.ok, () => false), 'the server')
}
async function kill() {
  const gone = new Promise((done) => server.once('exit', done))
  server.kill('SIGKILL')
  await gone
}

class Person {
  cookie = ''
  constructor(readonly name: string) {}
  async rest(method: string, url: string, body?: object): Promise<{ status: number; body: Any }> {
    const res = await fetch(API + url, {
      method,
      headers: { 'content-type': 'application/json', origin: API, cookie: this.cookie },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
    const set = res.headers.getSetCookie().map((c) => c.split(';')[0])
    if (set.length) this.cookie = set.join('; ')
    return { status: res.status, body: (await res.json().catch(() => ({}))) as Any }
  }
  async signUp() {
    const email = `${this.name.toLowerCase()}@check.example`
    const { status } = await this.rest('POST', '/api/auth/sign-up/email', { email, password: 'password12345', name: this.name })
    if (status !== 200) throw new Error(`sign up ${status}`)
    return this
  }
  spent = async () => (await this.rest('GET', '/api/agent-allowance')).body.used as number
}

type Block = { type: string; text?: string }
let key = ''
/** One call of an outside agent. Each is a session of its own: the server keeps none. */
async function tool(name: string, args: Any): Promise<{ texts: string[]; isError: boolean }> {
  const res = await fetch(`${API}/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${key}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  })
  const raw = await res.text()
  const answer = JSON.parse(raw.startsWith('{') ? raw : raw.split('\n').find((l) => l.startsWith('data: '))!.slice(6)) as Any
  if (!answer.result) throw new Error(`${name}: ${raw}`)
  return { texts: (answer.result.content as Block[]).flatMap((b) => b.text ?? []), isError: !!answer.result.isError }
}
const note = (r: { texts: string[] }) => r.texts.find((text) => text.startsWith('ASKED OF YOU'))


const AGENT = 'Claude Code'
try {
  await start()
  const maya = await new Person('Maya').signUp()
  const noe = await new Person('Noe').signUp()
  key = (await maya.rest('POST', '/api/agent-keys', { name: 'check' })).body.secret
  const hook = await maya.rest('POST', '/api/webhooks', { url: post.hook, events: ['review.sent'] })
  if (hook.status >= 300) throw new Error(`webhook ${hook.status}`)
  const sent = () => post.events.filter((e: Any) => e.type === 'review.sent').length

  const board = (await maya.rest('POST', '/api/canvases', { name: 'One run' })).body
  const id = board.id as string
  await maya.rest('PATCH', `/api/canvases/${id}`, { linkAccess: 'edit' })
  await noe.rest('GET', `/api/canvases/${id}`)
  const say = async (text: string) =>
    (await maya.rest('POST', `/api/canvases/${id}/comments`, { pageId: board.pages[0].id, x: 10, y: 10, text })).body.id as string
  const call = async (name: string, args: Any = {}) => {
    const { texts, isError } = await tool(name, { canvas_id: id, agent_name: AGENT, ...args })
    return { isError, said: texts.join('\n') }
  }
  const ask = async (who: Person, commentIds: string[]) =>
    (await who.rest('POST', `/api/canvases/${id}/asks`, { agent: AGENT, commentIds })).body.ask as Any
  const runs = async () => ((await maya.rest('GET', `/api/canvases/${id}/runs`)).body as Any[]).filter((r) => r.asked)
  const row = async (comment: string) =>
    (await pg.query('select review_id, for_agent, target_agent, claimed_by, resolved_by, failed_at from comments where id = $1', [comment]))[0]
  /** The run on one line, as the server says it, and what to compare. */
  const show = async (runId: string) => {
    const run = (await runs()).find((one) => one.id === runId)!
    const each = run.asked.comments.map((c: Any) => `${c.label}: ${c.is}`)
    console.log(`   run of ${run.owner.name}, ${run.state}, attempt ${run.attempt ?? 1}, “${run.title}” | ${each.join(' | ')}${run.asked.stopped ? ` | stopped by ${run.asked.stopped.by}, changed: ${run.asked.stopped.changed}` : ''}`)
    return { state: run.state as string, each: each as string[], stopped: run.asked.stopped as Any }
  }
  const free = async (comment: string) => {
    const now = await row(comment)
    return [now.review_id, now.for_agent, now.target_agent, now.claimed_by, now.resolved_by, now.failed_at]
  }
  const FREE = [null, false, null, null, null, null]
  /** One look of `diazo wait`, from a folder that has read all that was sent up to then. */
  const { wait } = await load<any>('cli/src/wait.ts')
  const linked = mkdtempSync(path.join(dir, 'linked-'))
  const file = path.join(linked, '.diazo.json')
  const look = async (command: (s: Any) => Promise<number>) => {
    const out: string[] = []
    const io = { out: (l: string) => out.push(l), err: () => {} }
    const environment = { cwd: linked, home: dir, env: { DOOP_URL: API, DOOP_AGENT_KEY: key }, platform: process.platform }
    await command(new Session(parseInvocation(['wait', '--timeout', '1', '--interval', '2']), { environment, io }))
    return out.join('\n')
  }
  const wakes = async (seenAt: number) => {
    const said: boolean[] = []
    for (const command of [wait, firstWait]) {
      writeFileSync(file, JSON.stringify({ canvas: id, seenAt }))
      said.push((await look(command)) !== '', (await look(command)) !== '')
    }
    return said
  }

  title('Maya asks for three comments')
  const [a, b, c] = [await say('A softer title'), await say('More air here'), await say('Round the corners')]
  const first = await ask(maya, [a, b, c])
  const [{ id: one }] = (await runs()) as [Any]
  check('one run, that waits', (await show(one)).state, 'queued')
  check('the agent is told', (await call('get_canvas')).said.includes('ASKED OF YOU'), true)
  await call('get_review', { review_id: first.id, claim: true, include_images: false })
  check('it takes the three', (await show(one)).each, ['A softer title: on', 'More air here: next', 'Round the corners: next'])
  await call('set_status', { status: 'Softening the title' })
  await call('resolve_comment', { comment_id: a })
  check('it solves one', (await show(one)).each, ['A softer title: done', 'More air here: on', 'Round the corners: next'])
  const all = (await maya.rest('GET', `/api/canvases/${id}/runs`)).body as Any[]
  check('what it said opened no other run', all.length, 1)

  title('One thing in hand')
  const d = await say('Another colour')
  const busy = await call('get_review', { comment_ids: [d], claim: true, include_images: false })
  check('it takes nothing more, and hears what to end', [busy.said.includes(`run ${one}`), await free(d)], [true, FREE])

  title('Noe stops it')
  check('the button works', (await noe.rest('POST', `/api/runs/${one}/stop`)).status, 200)
  const late = await call('resolve_comment', { comment_id: b })
  console.log(`   ${late.said.split('\n')[0]}`)
  check('a late resolve_comment is refused, with the name', [late.isError, late.said.includes('Noe')], [true, true])
  check('it hears it once', (await call('get_canvas')).said.includes('RUN STOPPED'), false)
  const stopped = await show(one)
  check('who, and nothing changed', [stopped.state, stopped.stopped], ['stopped', { by: 'Noe', changed: false }])
  await pause(400)
  check('solved stays, the two others are free', [(await row(a)).resolved_by, await free(b), await free(c)], [AGENT, FREE, FREE])

  title('Told in its own window')
  const before = sent()
  await call('get_review', { comment_ids: [d], claim: true, include_images: false })
  const own = (await runs()).find((run) => run.id !== one)!
  check('a run of the account that runs it', [(await show(own.id)).state, own.owner.name], ['running', 'Maya'])
  check('its own diazo wait sleeps, today and in the first version', await wakes(first.sentAt), [false, false, false, false])
  await call('resolve_comment', { comment_id: d })
  check('done', (await show(own.id)).state, 'done')

  title('Two people ask at the same moment')
  const [e, f, g] = [await say('Bigger'), await say('Darker'), await say('Closer')]
  const [hers, his] = await Promise.all([ask(maya, [e, f]), ask(noe, [g])])
  const of = async (askId: string) => (await runs()).find((run) => run.asked.id === askId)!.id as string
  const [two, three] = [await of(hers.id), await of(his.id)]
  check('two runs', [(await show(two)).state, (await show(three)).state], ['queued', 'queued'])
  await call('get_review', { review_id: hers.id, claim: true, include_images: false })
  await call('resolve_comment', { comment_id: e })
  await until(async () => (await row(e)).resolved_by, 'the row')

  title('A restart')
  await kill()
  await start()
  check('the comment is still with the agent', [(await show(two)).each, (await row(f)).claimed_by, (await row(f)).failed_at], [['Bigger: done', 'Darker: on'], AGENT, null])

  title('Ten minutes of silence: its last call is ten minutes old when the server starts')
  await kill()
  await pg.query('update runs set lease_until = $1 where id = $2', [Date.now() - 1000, two])
  await start()
  await until(async () => (await runs()).find((run) => run.id === two)!.state === 'queued', 'the run to wait again')
  check('it waits for the agent again', (await show(two)).each, ['Bigger: done', 'Darker: next'])
  await until(async () => !(await row(f)).claimed_by, 'the row')
  check('its comment too', [(await row(f)).claimed_by, (await row(f)).target_agent], [null, AGENT])
  check('diazo wait wakes, once', await wakes(Math.max(hers.sentAt, his.sentAt)), [true, false, true, false])
  await pause(400)
  check('one webhook for each ask, and none for the silence or the window', sent() - before, 2)
  await call('get_review', { review_id: hers.id, claim: true, include_images: false })
  const last = await call('resolve_comment', { comment_id: f })
  check('it comes back and ends it', (await show(two)).state, 'done')
  check('and hears what else waits', last.said.includes(his.id), true)
  check('nothing was spent', [await maya.spent(), await noe.spent()], [0, 0])
} finally {
  await kill().catch(() => {})
  await stub.stop()
  await post.close()
  await pg.stop()
  rmSync(dir, { recursive: true, force: true })
}
console.log(bad ? `\n${bad} NO` : '\nall right')
process.exit(bad ? 1 : 0)
CHECK
node_modules/.bin/tsx .playwright-mcp/DIA-170/check.mts
FIN_DU_MORCEAU
echo "######## 3. The script of the server"
( time timeout 1200 bash trial/1-the-script-of-the-server.sh ) 2>&1 | tee trial-out/1-the-script-of-the-server.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-the-script-of-the-server.log
cat > trial/2-the-pictures.sh <<'FIN_DU_MORCEAU'
cat > .playwright-mcp/DIA-170/shots.mts <<'SHOTS'
/* Throwaway. The two pictures of the pull request, at 1440: the card above the bar while an agent does
   three comments, in the light theme and in the dark one. Then the thread once it was stopped, and the
   run. On the demo, demo data only. */
import { fileURLToPath } from 'node:url'
import puppeteer, { type Page } from 'puppeteer-core'
const WEB = `http://localhost:${process.env.DEMO_WEB_PORT}`
const OUT = fileURLToPath(new URL('./', import.meta.url))
const b = await puppeteer.launch({ executablePath: process.env.CHROME_PATH, headless: true, args: ['--no-sandbox'] })
type Any = Record<string, any>
const call = (p: Page, method: string, url: string, data?: object): Promise<Any> =>
  p.evaluate(async (method, url, data) => { const res = await fetch(url, { method, headers: { 'content-type': 'application/json' }, ...(data ? { body: JSON.stringify(data) } : {}) }); if (!res.ok) throw new Error(`${url} ${res.status} ${await res.text()}`); return res.json() }, method, url, data)
const person = async () => { const p = await (await b.createBrowserContext()).newPage(); await p.evaluateOnNewDocument('globalThis.__name = (f) => f'); await p.setViewport({ width: 1440, height: 900 }); await p.goto(WEB); return p }
const [maya, noe] = [await person(), await person()]
const password = 'fieldnote-demo-only'
await call(maya, 'POST', '/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password })
await call(noe, 'POST', '/api/auth/sign-up/email', { email: 'noe@fieldnote.example', password, name: 'Noé' }).catch(() => call(noe, 'POST', '/api/auth/sign-in/email', { email: 'noe@fieldnote.example', password }))
const key = (await call(maya, 'POST', '/api/agent-keys', { name: 'x' })).secret
const agent = async (tool: string, args: object) => {
  const res = await fetch(`http://localhost:${process.env.DEMO_API_PORT}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${key}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: { agent_name: 'Claude Code', ...args } } }) })
  const text = await res.text()
  if (text.includes('"isError":true')) throw new Error(text.slice(0, 300))
}
const seeded = (await call(maya, 'GET', '/api/canvases') as unknown as Any[]).find((c) => c.name.startsWith('Fieldnote — Web'))!.id
const landing = (await call(maya, 'GET', `/api/canvases/${seeded}`)).frames.find((f: Any) => /landing/i.test(f.name))
const id = (await call(maya, 'POST', '/api/canvases', { name: 'Marketing site' })).id
await call(maya, 'PATCH', `/api/canvases/${id}`, { linkAccess: 'edit' })
const { pages } = await call(maya, 'GET', `/api/canvases/${id}`)
const frame = (await call(maya, 'POST', `/api/canvases/${id}/frames`, { name: 'Landing Hero', pageId: pages[0].id, x: 0, y: 0, width: landing.width, height: landing.height, html: landing.html })).id
const comments: string[] = []
for (const [x, y, text] of [[560, 230, 'A smaller line'], [560, 340, 'A softer title'], [330, 560, 'A quieter button']] as const)
  comments.push((await call(maya, 'POST', `/api/frames/${frame}/comments`, { selector: 'body', x, y, text })).id)
const { ask } = await call(maya, 'POST', `/api/canvases/${id}/asks`, { agent: 'Claude Code', commentIds: comments })
await agent('get_review', { canvas_id: id, review_id: ask.id, claim: true, include_images: false })
await agent('resolve_comment', { canvas_id: id, comment_id: comments[0] })

const open = async (p: Page, theme: string, query = '') => {
  await p.evaluate((theme) => { localStorage.setItem('doop-theme', theme); localStorage.setItem('doop-locale', 'en'); localStorage.setItem('doop:onboarding', '{"dismissed":true}') }, theme)
  await p.goto(`${WEB}/c/${id}${query}`)
  await p.waitForSelector('[data-frame-title]')
  await p.waitForSelector('iframe')
}
/* a picture is taken once nothing on the screen has changed between two of them */
const shoot = async (p: Page, name: string) => {
  await p.mouse.move(330, 600)
  let last = ''
  for (let i = 0; i < 40; i++) {
    const now = await p.evaluate(() => [...document.querySelectorAll('[data-run-card], [data-right-column], [data-comment-popover]')].map((el) => { const r = el.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round).join() }).join('|') + document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity && a.playState === 'running').length)
    if (now === last && now.endsWith('0')) break
    last = now
    await new Promise((r) => setTimeout(r, 250))
  }
  await p.screenshot({ path: `${OUT}${name}.png` as `${string}.png` })
  console.log(`   ${name}.png`)
}
for (const theme of ['light', 'dark']) {
  await open(maya, theme)
  await maya.click('[data-head-comments]')
  await maya.waitForSelector('[data-run-card="running"]')
  await shoot(maya, `096-1440-${theme}`)
}
await open(maya, 'light')
await maya.keyboard.down('Meta'); await maya.keyboard.press('/'); await maya.keyboard.up('Meta')
await maya.locator('[data-right-column] [data-ask-runs]').click()
await maya.locator('[data-run-row]').click()
await maya.waitForSelector('[data-run-comments]')
await shoot(maya, 'run-1440-light')
const [run] = (await call(maya, 'GET', `/api/canvases/${id}/runs`)) as unknown as Any[]
await call(noe, 'POST', `/api/runs/${run!.id}/stop`)
await maya.waitForSelector('[data-run-detail="stopped"]')
await shoot(maya, 'run-stopped-1440-light')
for (const theme of ['light', 'dark']) {
  await open(maya, theme, `?comment=${comments[1]}`)
  await maya.waitForSelector('[data-comment-popover] [data-ask-stopped]')
  await shoot(maya, `386-1440-${theme}`)
}
await maya.setViewport({ width: 390, height: 844 })
await open(maya, 'light')
await maya.locator('[data-comment-pin][aria-label*="A softer title"]').click()
await maya.waitForSelector('[data-comment-popover] [data-ask-stopped]')
await shoot(maya, '386-390-light')
await b.close()
SHOTS
node_modules/.bin/tsx .playwright-mcp/DIA-170/shots.mts
FIN_DU_MORCEAU
echo "######## 5. The pictures"
demarrer
( time timeout 1200 bash trial/2-the-pictures.sh ) 2>&1 | tee trial-out/2-the-pictures.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/2-the-pictures.log
arreter
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
