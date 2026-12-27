set +e
mkdir -p trial-out
bun install --frozen-lockfile


demarrer() {
  set -a
  :
  set +a
}
arreter() { pkill -f seed-demo; sleep 1; pkill -9 -f 'seed-demo|vite|server/index' ; sleep 1; }
cat > trial/1-the-script.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-168
cat > .playwright-mcp/DIA-168/check.mts <<'CHECK'
/* Throwaway. Asking one agent for comments, through a real server that this script starts on a
   database of its own: people, an outside agent over MCP, a webhook receiver, a model that says
   what the script wants, a database that refuses in the middle, and a server that is killed and
   started again. For each ask it prints who was told, what left and what was spent. No key, no
   account, no demo. Run it from the root of the clone. */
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
const dir = mkdtempSync(path.join(tmpdir(), 'dia168-'))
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

try {
  await start()
  const maya = await new Person('Maya').signUp()
  const noe = await new Person('Noe').signUp()
  const carl = await new Person('Carl').signUp()
  key = (await maya.rest('POST', '/api/agent-keys', { name: 'check' })).body.secret

  const board = (await maya.rest('POST', '/api/canvases', { name: 'Asks' })).body
  const id = board.id as string
  const pageId = board.pages[0].id as string
  await maya.rest('PATCH', `/api/canvases/${id}`, { linkAccess: 'edit' })
  await noe.rest('GET', `/api/canvases/${id}`)
  const hook = await maya.rest('POST', '/api/webhooks', { url: post.hook, events: ['review.sent', 'comment.created'] })
  if (hook.status >= 300) throw new Error(`webhook ${hook.status} ${JSON.stringify(hook.body)}`)
  const frame = async (name: string, x: number) =>
    (await maya.rest('POST', `/api/canvases/${id}/frames`, { name, pageId, x, y: 0, width: 400, height: 300, html: `<h1>${name}</h1>` })).body
  const hero = await frame('Landing Hero', 0)
  const pricing = await frame('Pricing', 500)
  const say = async (who: Person, where: Any | undefined, text: string) =>
    (where
      ? await who.rest('POST', `/api/frames/${where.id}/comments`, { selector: 'h1', x: 5, y: 5, text })
      : await who.rest('POST', `/api/canvases/${id}/comments`, { pageId, x: 10, y: 500, text })
    ).body.id as string
  const row = async (comment: string) =>
    (await pg.query('select review_id, for_agent, target_agent, claimed_by, resolved_by, failed_at from comments where id = $1', [comment]))[0]
  const status = async (f: Any) => {
    const all = JSON.parse((await tool('get_canvas', { canvas_id: id })).texts[0]!) as Any
    return all.frames.find((one: Any) => one.id === f.id).status as string
  }
  const reviewRuns = async () => ((await maya.rest('GET', `/api/canvases/${id}/runs`)).body as Any[]).filter((r) => r.kind === 'review')
  const sent = () => post.events.filter((e: Any) => e.type === 'review.sent') as Any[]
  const ask = (who: Person, agent: string, commentIds: string[]) => who.rest('POST', `/api/canvases/${id}/asks`, { agent, commentIds })
  /** What one ask did, on one line. */
  const told = async (what: string, before: { sent: number; maya: number; noe: number }) => {
    await pause(300)
    const left = sent().slice(before.sent)
    console.log(
      `   ${what}: told ${left.map((e) => e.review.agent).join(', ') || 'nobody'}; left ${left.length} review.sent;`,
      `spent Maya ${(await maya.spent()) - before.maya}, Noe ${(await noe.spent()) - before.noe}`,
    )
  }
  const now = async () => ({ sent: sent().length, maya: await maya.spent(), noe: await noe.spent() })

  title('An ask for Diazo: three comments of two people, one solved in the meantime')
  stub.says(() => ({ text: 'Done.' }))
  const [a, b, c, other] = [
    await say(maya, hero, 'Bigger'), await say(noe, pricing, 'Darker'), await say(noe, hero, 'Old'), await say(maya, hero, 'Not this one'),
  ]
  await maya.rest('PUT', `/api/frames/${hero.id}/approval`, { status: 'ready_for_dev', expectedUpdatedAt: hero.updatedAt })
  await noe.rest('POST', `/api/comments/${c}/resolve`)
  let before = await now()
  const first = await ask(maya, 'Diazo', [a, b, c])
  check('the answer', [first.status, first.body.asked, first.body.notFree.map((n: Any) => n.why)], [200, [a, b], ['solved']])
  await until(async () => (await row(a)).resolved_by && (await row(b)).resolved_by, 'Diazo to do them')
  await told('ask 1', before)
  check('both are done by Diazo', [(await row(a)).resolved_by, (await row(b)).resolved_by], ['Diazo', 'Diazo'])
  check('one task, of who asked', [(await maya.spent()) - before.maya, (await noe.spent()) - before.noe], [1, 0])
  check('one run', (await reviewRuns()).length, 1)
  check('the fourth comment waits for nobody', (await row(other)).for_agent, false)
  const body = sent().at(-1)!
  check('what left has its fields', [Object.keys(body.review).sort(), body.actor, body.review.marks, body.review.agent, body.marks.length],
    [['agent', 'id', 'marks', 'pageId', 'sentAt'], { name: 'Maya', kind: 'user' }, 2, 'Diazo', 2])

  title('An ask for an outside agent')
  const [d, e, f] = [await say(noe, hero, 'Rounder'), await say(maya, undefined, 'On the page'), await say(noe, pricing, 'Wider')]
  before = await now()
  check('a guest is refused', (await ask(new Person('Guest'), 'Claude Code', [d])).status, 401)
  await maya.rest('PATCH', `/api/canvases/${id}`, { linkAccess: 'comment' })
  check('a commenter is refused', (await ask(carl, 'Claude Code', [d])).status, 403)
  await maya.rest('PATCH', `/api/canvases/${id}`, { linkAccess: 'edit' })
  /* a database that is slow: the row is there when the answer comes */
  await pg.query(`create function slow() returns trigger language plpgsql as $$ begin perform pg_sleep(1); return new; end $$`)
  await pg.query(`create trigger slow before insert on reviews for each row execute function slow()`)
  const at = Date.now()
  const second = await ask(noe, 'Claude Code', [d, e])
  const took = Date.now() - at
  const there = [(await row(d)).review_id, (await row(e)).review_id]
  await pg.query('drop trigger slow on reviews')
  check('the answer waits for the database, and has it all', [took >= 1000, there], [true, [second.body.ask.id, second.body.ask.id]])
  await told('ask 2', before)
  check('it costs nothing', (await now()).noe - before.noe, 0)
  check('its frame is in Changes requested', await status(hero), 'Changes requested')
  await ask(maya, 'claude CODE', [f])

  title('Two people at once, for the same two comments')
  const [g, h] = [await say(noe, pricing, 'Softer'), await say(noe, pricing, 'Louder')]
  before = await now()
  const [one, two] = await Promise.all([ask(maya, 'Diazo', [g, h]), ask(noe, 'Codex', [g, h])])
  const got = [one.body.asked.length, two.body.asked.length].sort()
  check('one has both, the other none', got, [0, 2])
  const loser = one.body.asked.length ? two : one
  check('and hears who has them', loser.body.notFree.map((n: Any) => !!n.agent), [true, true])
  await told('asks 3 and 4', before)
  if (!two.body.asked.length) await until(async () => (await row(g)).resolved_by && (await row(h)).resolved_by, 'Diazo to do them')

  title('The outside agent is told once')
  check('no name, no word', note(await tool('get_canvas', { canvas_id: id })), undefined)
  check('another name, no word', note(await tool('get_frame', { frame_id: hero.id, agent_name: 'Cursor' })), undefined)
  const heard = note(await tool('get_frame', { frame_id: hero.id, agent_name: 'Claude Code' }))
  console.log(`   ${heard?.replaceAll('\n', '\n   ')}`)
  check('one sentence says both asks', heard?.split('\n')[0],
    'ASKED OF YOU: “Noe” asks you to do 2 comments on “Landing Hero” and the canvas itself and “Maya” asks you to do 1 comment on “Pricing”.')
  check('and only once', note(await tool('get_canvas', { canvas_id: id, agent_name: 'Claude Code' })), undefined)
  for (const [name, more] of [['resolve_comment', {}], ['reply_to_comment', { text: 'Mine' }]] as const)
    check(`${name} by another`, (await tool(name, { canvas_id: id, comment_id: d, agent_name: 'Cursor', ...more })).texts[0], 'Error: “Claude Code” was asked for this comment. Leave it.')
  const read = JSON.parse((await tool('get_review', { canvas_id: id, claim_all: true, include_images: false, agent_name: 'Cursor' })).texts[0]!) as Any
  check('claim_all by another leaves them', [d, e, f].filter((x) => read.marks.some((m: Any) => m.commentId === x)), [])
  check('and lists them apart', read.withAnotherAgent.filter((m: Any) => [d, e, f].includes(m.commentId)).map((m: Any) => m.asked).length, 3)

  title('diazo wait')
  const linked = mkdtempSync(path.join(dir, 'linked-'))
  const waiting = async (args: string[], start: (s: Any) => Promise<number>) => {
    writeFileSync(path.join(linked, '.diazo.json'), JSON.stringify({ canvas: id, seenAt: 1 }))
    const out: string[] = []
    const bodies: string[] = []
    const spy = (url: string, init: Any) => (bodies.push(`${url} ${JSON.stringify(init.headers)} ${String(init.body)}`), fetch(url, init))
    const io = { out: (l: string) => out.push(l), err: (l: string) => out.push(l) }
    const environment = { cwd: linked, home: dir, env: { DOOP_URL: API, DOOP_AGENT_KEY: key }, platform: process.platform }
    const code = await start(new Session(parseInvocation(args), { environment, io, fetch: spy }))
    return { code, out: out.join('\n'), bodies: bodies.join('\n') }
  }
  const { wait } = await load<any>('cli/src/wait.ts')
  const old = await waiting(['wait', '--timeout', '3'], firstWait)
  console.log(`   the oldest version: ${old.out}`)
  check('the oldest version wakes', [old.code, old.out.startsWith('review ask_')], [0, true])
  const mine = await waiting(['wait', '--agent', 'claude code', '--timeout', '3'], wait)
  console.log(`   with --agent: ${mine.out}`)
  check('--agent wakes for its name, the oldest first', [mine.code, mine.out.includes(second.body.ask.id)], [0, true])
  check('and the name is in no request', mine.bodies.toLowerCase().includes('claude code'), false)
  const nobody = await waiting(['wait', '--agent', 'Windsurf', '--timeout', '2', '--interval', '1'], wait)
  check('another name does not wake', nobody.code, 3)

  title('A database that refuses in the middle, then a restart')
  const [i, j] = [await say(maya, hero, 'Thinner'), await say(maya, hero, 'Calmer')]
  await pause(300)
  await pg.query(`create function refuse() returns trigger language plpgsql as $$ begin if new.review_id is not null and new.id = '${j}' then raise exception 'disk full'; end if; return new; end $$`)
  await pg.query(`create trigger refuse before insert or update on comments for each row execute function refuse()`)
  before = await now()
  const failed = await ask(maya, 'Diazo', [i, j])
  await pg.query('drop trigger refuse on comments')
  check('the answer is an error', failed.status >= 500, true)
  await told('ask 5', before)
  check('the task is back', (await maya.spent()) - before.maya, 0)

  /* Diazo is held on one ask, so the next one waits when the server is killed */
  stub.says(() => new Promise(() => {}))
  const [k, l] = [await say(maya, pricing, 'Held'), await say(noe, pricing, 'Waits')]
  await ask(noe, 'Diazo', [k])
  await until(async () => (await row(k)).claimed_by, 'Diazo to begin')
  const sixth = await ask(noe, 'Diazo', [l])
  check('the ask that waits', sixth.body.asked, [l])
  await until(async () => sent().some((e) => e.review.id === sixth.body.ask.id), 'its webhook')
  before = await now()
  const runs = (await reviewRuns()).length
  await kill()
  stub.says(() => ({ text: 'Done.' }))
  await start()
  check('after the restart: nothing of the refused ask', [(await row(i)).review_id, (await row(j)).review_id], [null, null])
  await until(async () => (await row(l)).resolved_by, 'the ask that waited')
  await pause(1500)
  await told('after the restart', before)
  check('the ask that waited ran once', [(await row(l)).resolved_by, (await reviewRuns()).length - runs], ['Diazo', 1])
  check('and nobody else’s comments were taken', [(await row(i)).claimed_by, (await row(d)).claimed_by], [null, null])
  const again = note(await tool('set_status', { canvas_id: id, status: 'Back', agent_name: 'Claude Code' }))
  check('the outside agent hears the same once more', again, heard)
  check('and then no more', note(await tool('set_status', { canvas_id: id, status: '', agent_name: 'Claude Code' })), undefined)

  title('The agent takes them')
  const call = JSON.parse(/get_review\((\{.*?\})\)/.exec(again!)![1]!) as Any
  const taken = JSON.parse((await tool('get_review', { ...call, include_images: false })).texts[0]!) as Any
  check('with the call it was given', taken.marks.map((m: Any) => m.status), ['claimed', 'claimed'])
  await tool('resolve_comment', { canvas_id: id, comment_id: d, agent_name: 'Claude Code' })
  await until(async () => (await row(d)).resolved_by, 'the row')
  check('and closes one', (await row(d)).resolved_by, 'Claude Code')

  title('No task left')
  while ((await noe.spent()) < 4) await ask(noe, 'Diazo', [await say(noe, hero, 'One more')])
  const last = await say(noe, hero, 'Too many')
  before = await now()
  const wall = await ask(noe, 'Diazo', [last])
  check('nothing is asked', [wall.status, wall.body.error, (await row(last)).for_agent], [403, 'resident_limit', false])
  await told('ask with no task left', before)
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
node --import tsx .playwright-mcp/DIA-168/check.mts
FIN_DU_MORCEAU
echo "######## 3. The script"
( time timeout 1200 bash trial/1-the-script.sh ) 2>&1 | tee trial-out/1-the-script.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-the-script.log
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
