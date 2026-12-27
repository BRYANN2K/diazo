set +e
mkdir -p trial-out
bun install --frozen-lockfile


demarrer() {
  set -a
  :
  set +a
}
arreter() { pkill -f seed-demo; sleep 1; pkill -9 -f 'seed-demo|vite|server/index' ; sleep 1; }
cat > trial/1-write-the-script-and-run-it.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-133
cat > .playwright-mcp/DIA-133/check.mts <<'SCRIPT'
/* Throwaway. Counts what leaves a real server because of a comment: emails, webhooks,
   tasks, lines of the activity, `diazo wait`. No browser. It starts its own servers on
   databases of its own, in the temp folder, and stops them. */
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'
import WebSocket from 'ws'
import { openPost, type Post } from '../../tests/post.ts'

type Any = Record<string, any>
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const TSX = pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href
const REST = 2500 // the test setting: the clock of servers 1, in place of two minutes
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))
const started = Date.now()
const trash: string[] = []
let bad = 0

function is(what: string, got: unknown, wanted: unknown) {
  const ok = JSON.stringify(got) === JSON.stringify(wanted)
  if (!ok) bad++
  console.log(ok ? `ok  ${what}` : `NO  ${what}\n    got    ${JSON.stringify(got)}\n    wanted ${JSON.stringify(wanted)}`)
}
const folder = () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'dia133-'))
  trash.push(dir)
  return dir
}
const freePort = () =>
  new Promise<number>((done) => {
    const probe = createServer().listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as AddressInfo
      probe.close(() => done(port))
    })
  })

async function boot(env: Record<string, string>, dir = folder(), port?: number) {
  port ??= await freePort()
  const base = `http://localhost:${port}`
  const proc = spawn(process.execPath, ['--import', TSX, path.join(ROOT, 'server/index.ts')], {
    cwd: dir,
    stdio: 'ignore',
    env: { PATH: process.env.PATH, HOME: dir, PORT: String(port), BETTER_AUTH_URL: base, RESIDENT_TASK_LIMIT: '25', REQUIRE_EMAIL_VERIFICATION: 'false', ...env },
  })
  process.on('exit', () => proc.kill('SIGKILL')) // whatever happens here, no server stays
  const gone = new Promise<void>((done) => proc.once('exit', () => done()))
  for (let i = 0; !(await fetch(`${base}/healthz`).then((r) => r.ok, () => false)); i++) {
    if (i > 300) throw new Error('the server did not start')
    await sleep(200)
  }
  return { base, port, dir, stop: () => (proc.kill('SIGTERM'), gone) }
}
type Running = Awaited<ReturnType<typeof boot>>

async function person(server: Running, name: string) {
  const jar = new Map<string, string>()
  const email = `${name.toLowerCase()}@dia133.test`
  const cookie = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ')
  async function api(method: string, url: string, body?: unknown): Promise<{ status: number; body: Any }> {
    const res = await fetch(server.base + url, { method, headers: { 'content-type': 'application/json', origin: server.base, cookie: cookie() }, body: body === undefined ? undefined : JSON.stringify(body) })
    for (const c of res.headers.getSetCookie()) {
      const [pair = ''] = c.split(';')
      jar.set(pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1))
    }
    return { status: res.status, body: await res.json().catch(() => ({})) }
  }
  /** What somebody gets who opens the canvas now. */
  const state = (canvas: string) =>
    new Promise<Any>((done, fail) => {
      const ws = new WebSocket(`${server.base.replace('http', 'ws')}/ws`, { headers: { cookie: cookie() } })
      ws.on('error', fail)
      ws.on('open', () => ws.send(JSON.stringify({ type: 'join', canvasId: canvas, clientId: `c${Math.random()}`, name, kind: 'user' })))
      ws.on('message', (data) => {
        const said = JSON.parse(String(data))
        if (said.type === 'init') (ws.close(), done(said))
      })
    })
  const joined = await api('POST', '/api/auth/sign-up/email', { email, password: 'password12345', name })
  if (joined.status !== 200) throw new Error(`sign-up: ${joined.status} ${JSON.stringify(joined.body)}`)
  return { name, email, api, state, used: async () => (await api('GET', '/api/agent-allowance')).body.used as number }
}
type Person = Awaited<ReturnType<typeof person>>

/** A canvas of Ada's with Bob on it, and a webhook. */
async function room(server: Running, post: Post) {
  const [ada, bob] = await Promise.all([person(server, 'Ada'), person(server, 'Bob')])
  const canvas = (await ada.api('POST', '/api/canvases', { name: 'Board' })).body
  await ada.api('POST', `/api/canvases/${canvas.id}/members`, { email: bob.email })
  await ada.api('POST', '/api/webhooks', { url: post.hook, events: post.kinds })
  const at = { pageId: canvas.pages[0].id, x: 1, y: 2 }
  const click = async (by: Person, more: Any) => await by.api('POST', `/api/canvases/${canvas.id}/comments`, { ...at, ...more })
  const words = (by: Person, id: string, more: Any) => by.api('PATCH', `/api/comments/${id}/mark`, more)
  /** What left with this word in it. */
  const left = async (word: string) => ({
    mentions: post.mails.filter((m) => m.text.includes('mentioned you') && m.text.includes(word)).map((m) => m.to.split('@')[0]).sort(), // two mails that leave together arrive in any order
    webhooks: post.events.filter((e) => e.comment?.text.includes(word)).map((e) => e.type.replace('comment.', '')),
    lines: (await ada.state(canvas.id)).activity.filter((a: Any) => a.message.includes(word)).length,
  })
  return { ada, bob, canvas: canvas.id as string, at, click, words, left }
}
const NOTHING = { mentions: [], webhooks: [], lines: 0 }
const ONCE = { mentions: ['bob'], webhooks: ['created'], lines: 1 }

/* the agent, over MCP with a key, as any agent does */
async function tool(server: Running, key: string, name: string, args: Any): Promise<any> {
  const res = await fetch(`${server.base}/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${key}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  })
  const raw = await res.text()
  const said = JSON.parse(raw.startsWith('{') ? raw : raw.split('\n').find((l) => l.startsWith('data: '))!.slice(6))
  const text = said.result?.content?.[0]?.text ?? JSON.stringify(said)
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

/** The command an agent runs, in a folder linked to the canvas. */
function diazoWait(server: Running, key: string, dir: string) {
  const proc = spawn('bun', [path.join(ROOT, 'cli/bin/doop.ts'), 'wait', '--timeout', '60', '--interval', '1'], {
    cwd: dir,
    env: { PATH: process.env.PATH, HOME: dir, DOOP_URL: server.base, DOOP_AGENT_KEY: key },
  })
  process.on('exit', () => proc.kill())
  const run = { out: '', code: undefined as number | null | undefined, done: Promise.resolve() }
  proc.stdout.on('data', (d) => (run.out += d))
  proc.stderr.on('data', (d) => (run.out += d))
  run.done = new Promise((done) => proc.once('exit', (code) => ((run.code = code), done())))
  return run
}

/* ---- one real wait of two minutes, on a server with no test setting ---- */
async function realClock(lines: (() => void)[]) {
  const post = await openPost()
  const server = await boot(post.env)
  try {
    const { ada, click, words, left } = await room(server, post)
    const { body } = await click(ada, { text: '@Bo', done: false })
    await sleep(3000)
    await words(ada, body.id, { note: '@Bob see the slow heron', done: false })
    const since = Date.now()
    await sleep(116_000)
    const early = await left('heron')
    while (!post.events.length && Date.now() - since < 130_000) await sleep(100)
    const took = Math.round((Date.now() - since) / 1000)
    await sleep(1000)
    const late = await left('heron')
    lines.push(() => {
      is('116 s after the last change, nothing left', early, NOTHING)
      is(`it left by itself ${took} s after the last change`, took >= 119 && took <= 122, true)
      is('to Bob once, one webhook, one line', late, ONCE)
    })
  } finally {
    await server.stop()
    await post.close()
  }
}

async function main() {
  const post = await openPost()
  const env = { ...post.env, DOOP_COMMENT_REST_MS: String(REST) }
  let server = await boot(env)
  try {
    const { ada, bob, canvas, at, click, words, left } = await room(server, post)
    const cleo = await person(server, 'Cleo')
    const gil = await person(server, 'Gil')
    await ada.api('POST', `/api/canvases/${canvas}/members`, { email: cleo.email })
    await ada.api('PATCH', `/api/canvases/${canvas}`, { linkAccess: 'comment' })
    const key = (await ada.api('POST', '/api/agent-keys', { name: 'check' })).body.secret as string
    const read = async (id: string) => (await tool(server, key, 'get_comments', { canvas_id: canvas })).find((c: Any) => c.id === id)
    const saved = async () => (await ada.state(canvas)).comments as Any[]
    const quiet = () => sleep(REST + 600)

    console.log(`1. words that are not finished (the clock is ${REST} ms here)`)
    const link = folder()
    writeFileSync(path.join(link, '.diazo.json'), JSON.stringify({ canvas }))
    const waiting = diazoWait(server, key, link)
    await sleep(1500)
    const had = await ada.used()
    const one = (await click(ada, { id: 'browser-0001', text: '@Bo', done: false })).body
    await words(ada, one.id, { note: '@Bob ask @ux about the whale', done: false })
    is('Bob reads them at once', (await bob.state(canvas)).comments[0].text, '@Bob ask @ux about the whale')
    is('nothing left', [await left('whale'), (await ada.used()) - had], [NOTHING, 0])
    is('an agent reads that they may change', [(await read(one.id)).unfinished, (await read(one.id)).forAgent ?? null], [true, null])
    await sleep(1200)
    is('and `diazo wait` still waits', waiting.code ?? null, null)
    await Promise.all([words(ada, one.id, { done: true }), words(ada, one.id, { done: true })])
    await quiet()
    is('finished, said twice, then the clock: Bob once, one webhook, one line', await left('whale'), ONCE)
    is('one task', (await ada.used()) - had, 1)
    await waiting.done
    is('`diazo wait` woke', [waiting.code, waiting.out.trim()], [0, 'comment browser-0001 from Ada: @Bob ask @ux about the whale'])

    console.log('\n2. words that change')
    const erased = (await click(ada, { text: '@Bob @ux otter', done: false })).body
    await words(ada, erased.id, { note: 'only an otter', done: false })
    await quiet()
    is('a name typed then erased tells nobody', [await left('otter'), (await ada.used()) - had], [{ mentions: [], webhooks: ['created'], lines: 1 }, 1])
    await words(ada, erased.id, { note: '@Bob an otter', done: true })
    await words(ada, erased.id, { note: '@Bob and @Cleo an otter', done: true })
    await sleep(500)
    is('later, each new name once, and no second event', await left('otter'), { mentions: ['bob', 'cleo'], webhooks: ['created'], lines: 1 })

    console.log('\n3. a role named after a stroke')
    const strokes = [{ kind: 'pen', points: [{ x: 1, y: 1 }, { x: 50, y: 50 }] }]
    const ink = (await ada.api('POST', `/api/canvases/${canvas}/marks`, { pageId: at.pageId, strokes, done: false })).body
    const next = (await click(ada, { text: '@ux a newer lynx' })).body
    const again = diazoWait(server, key, link)
    await again.done
    is('`diazo wait` saw a newer comment first', again.out.includes(next.id), true)
    const before = await ada.used()
    await words(ada, ink.id, { note: '@ux', done: true })
    is('the name alone asks, for one task', [(await read(ink.id)).targetAgent, (await ada.used()) - before], ['UX Lead', 1])
    is('`at` is the moment of the ask', (await read(ink.id)).at > next.at, true)
    const third = diazoWait(server, key, link)
    await third.done
    is('so `diazo wait` wakes for this older comment', [third.code, third.out.trim()], [0, `comment ${ink.id} from Ada: @ux`])

    console.log('\n4. what ends the wait')
    const answered = (await click(ada, { text: '@Bob a crane', done: false })).body
    await bob.api('POST', `/api/comments/${answered.id}/replies`, { text: 'crane, yes' })
    const solved = (await click(ada, { text: '@Bob a stork', done: false })).body
    await bob.api('POST', `/api/comments/${solved.id}/resolve`)
    const byAgent = (await click(ada, { text: '@Bob a swan', done: false })).body
    await tool(server, key, 'reply_to_comment', { canvas_id: canvas, comment_id: byAgent.id, text: 'swan, done', agent_name: 'Checker' })
    const gone = (await click(ada, { text: '@Bob @ux a dodo', done: false })).body
    is('it can be deleted', (await ada.api('DELETE', `/api/comments/${gone.id}/mark`)).status, 200)
    await quiet()
    is('an answer: created, then replied', (await left('crane')).webhooks, ['created', 'replied'])
    is('Solve: created, then resolved', (await left('stork')).webhooks, ['created', 'resolved'])
    is('an agent that answers: the same', (await left('swan')).webhooks, ['created', 'replied'])
    is('Bob was told of each once', [(await left('crane')).mentions, (await left('stork')).mentions, (await left('swan')).mentions], [['bob'], ['bob'], ['bob']])
    is('deleted: nothing', await left('dodo'), NOTHING)

    console.log('\n5. a comment that comes whole, as from a tab of today')
    const whole = (await click(ada, { text: '@Bob ask @ux about the bison' })).body
    await sleep(400)
    is('told at once, once', [await left('bison'), whole.targetAgent], [ONCE, 'UX Lead'])

    console.log('\n6. the id')
    const two = await Promise.all([1, 2].map(() => click(ada, { id: 'browser-0002', text: '@Bob a gecko' })))
    is('sent twice at once: one comment', [two.map((r) => r.status), (await saved()).filter((c) => c.id === 'browser-0002').length], [[200, 200], 1])
    is('sent again with other words: as it stands', (await click(ada, { id: 'browser-0002', text: 'other' })).body.text, '@Bob a gecko')
    const other = (await bob.api('POST', '/api/canvases', { name: 'Private' })).body
    await bob.api('POST', `/api/canvases/${other.id}/comments`, { pageId: other.pages[0].id, x: 1, y: 1, id: 'browser-0003', text: 'secret' })
    is('taken on another canvas: refused, without saying where', await click(ada, { id: 'browser-0003', text: 'mine' }), { status: 409, body: { error: 'This id is taken. Send the comment again under another one.' } })
    is('one that was deleted does not come back', (await click(ada, { id: gone.id, text: 'again' })).status, 410)
    is('a wrong one is refused', (await click(ada, { id: 'a b', text: 'x' })).status, 400)
    await sleep(400)
    is('and it was told once', await left('gecko'), ONCE)

    console.log('\n7. who can ask')
    const word = await click(gil, { text: '@ux move the ibex' })
    is('somebody who can only comment: saved, a word', [word.status, word.body.text, word.body.targetAgent ?? null, await gil.used()], [200, '@ux move the ibex', null, 0])

    console.log('\n8. the server stops while words wait')
    const slept = (await click(ada, { text: '@Bob @ux a sleepy newt', done: false })).body
    const spent = await ada.used()
    await server.stop()
    is('a stop tells nobody', post.events.some((e) => e.comment?.text.includes('newt')), false)
    server = await boot(env, server.dir, server.port)
    is('the comment and its words are there, still waiting', [(await read(slept.id)).text, (await read(slept.id)).unfinished], ['@Bob @ux a sleepy newt', true])
    await words(ada, slept.id, { done: true })
    await words(ada, one.id, { note: '@Bob ask @ux about the whale, please', done: true })
    await quiet()
    is('said finished: Bob, the role and the event, once', [await left('newt'), (await ada.used()) - spent], [ONCE, 1])
    is('one told before the stop is not told again', await left('whale'), { ...ONCE })

    console.log('\n9. the mail that is held for the others (two minutes, always)')
    const held = (await click(ada, { text: 'a first draft of the yak' })).body
    const drawn = (await click(ada, { text: 'a yak to forget', done: false })).body
    const kept = (await click(ada, { text: 'yak words', done: false })).body
    await Promise.all([drawn, kept].map((c) => words(ada, c.id, { done: true })))
    await ada.api('DELETE', `/api/comments/${drawn.id}/mark`)
    await words(ada, kept.id, { note: 'yak words, as they are at the end', done: true })
    await sleep(121_500)
    const yaks = post.mails.filter((m) => m.to === cleo.email && m.text.includes('yak'))
    is('Cleo has one mail, with the words of the moment it leaves', [yaks.length, yaks[0]?.text.includes('as they are at the end'), yaks[0]?.text.includes(held.text)], [1, true, true])
    is('and not the one that was deleted', yaks[0]?.text.includes('forget'), false)
  } finally {
    await server.stop()
    await post.close()
  }
}

/* a server that gives no task */
async function noTask(lines: (() => void)[]) {
  const post = await openPost()
  const server = await boot({ ...post.env, RESIDENT_TASK_LIMIT: '0' })
  try {
    const { ada, canvas, click, words } = await room(server, post)
    const whole = await click(ada, { text: '@ux a puma' })
    const later = (await click(ada, { text: 'a puma', done: false })).body
    const finished = await words(ada, later.id, { note: '@ux a puma', done: true })
    const all = (await ada.state(canvas)).comments as Any[]
    lines.push(() => {
      for (const [how, r] of [['whole', whole], ['finished later', finished]] as const)
        is(`${how}: the answer opens the wall, and has the comment`, [r.status, r.body.error, r.body.used, r.body.limit, r.body.comment.text], [403, 'resident_limit', 0, 0, '@ux a puma'])
      is('both are saved, and ask nobody', all.map((c) => [c.text, c.forAgent ?? null]), [['@ux a puma', null], ['@ux a puma', null]])
    })
  } finally {
    await server.stop()
    await post.close()
  }
}

const slow: (() => void)[] = []
const none: (() => void)[] = []
try {
  await Promise.all([main(), realClock(slow), noTask(none)])
  console.log('\n10. no task left')
  for (const say of none) say()
  console.log('\n11. the real clock: a server with no test setting')
  for (const say of slow) say()
} finally {
  for (const dir of trash) rmSync(dir, { recursive: true, force: true })
}
console.log(`${bad ? `\n${bad} NOT right` : '\nall right'} (${Math.round((Date.now() - started) / 1000)} s)`)
process.exit(bad ? 1 : 0)
SCRIPT
node_modules/.bin/tsx .playwright-mcp/DIA-133/check.mts; echo "exit $?"
FIN_DU_MORCEAU
echo "######## 3. Write the script and run it"
( time timeout 1200 bash trial/1-write-the-script-and-run-it.sh ) 2>&1 | tee trial-out/1-write-the-script-and-run-it.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-write-the-script-and-run-it.log
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
