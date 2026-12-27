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
mkdir -p .playwright-mcp/DIA-177
cat > .playwright-mcp/DIA-177/check.mts <<'CHECK'
/* Throwaway. The real server, a process that is killed, on a real database that can refuse,
   be slow and be read; two people; a webhook receiver and a mailbox. Demo data only. */
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { connect, createServer, type AddressInfo, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import WebSocket from 'ws'
import { commentPlace } from '../../shared/commentPlace.ts'
import { startPgServer } from '../../tests/pgliteServer.ts'
import { openPost } from '../../tests/post.ts'

type Any = Record<string, any>
const TSX = pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href
const PORT = Number(process.env.CHECK_PORT ?? 4577)
const base = `http://127.0.0.1:${PORT}`
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))
const root = mkdtempSync(path.join(tmpdir(), 'dia177-'))
let bad = 0
const is = (what: string, got: unknown, wanted: unknown) => {
  const [g, w] = [JSON.stringify(got), JSON.stringify(wanted)]
  if (g !== w) bad++
  console.log(g === w ? `ok  ${what}` : `NO  ${what}\n      got    ${g}\n      wanted ${w}`)
}
const title = (words: string) => console.log(`\n${words}`)

/* ---- the database, behind a line that can be held ---- */
const pg = await startPgServer(path.join(root, 'pg'))
let held: Array<() => void> | undefined
const lines = new Set<Socket>()
const line = createServer((client) => {
  const there = connect(Number(new URL(pg.url).port), '127.0.0.1')
  for (const s of [client, there]) (lines.add(s), s.on('error', () => {}))
  client.on('data', (bytes) => (held ? held.push(() => there.write(bytes)) : there.write(bytes)))
  there.on('data', (bytes) => client.write(bytes))
  client.on('close', () => there.destroy())
  there.on('close', () => client.destroy())
})
await new Promise<void>((done) => line.listen(0, '127.0.0.1', done))
const hold = () => (held = [])
const letGo = () => {
  const waiting = held ?? []
  held = undefined
  for (const send of waiting) send()
}
const sql = <T,>(text: string, more?: unknown[]) => pg.query<T>(text, more)
await sql(`select 1`)
async function refuse() {
  await sql(`create or replace function no() returns trigger language plpgsql as $$ begin raise exception 'the database is away'; end $$`)
  await sql('create trigger no before insert or update on comments for each row execute function no()')
}
const accept = () => sql('drop trigger no on comments')
const row = async (id: string) => (await sql<Any>('select * from comments where id = $1', [id]))[0]

/* ---- the server, and two people ---- */
const post = await openPost()
let proc: ChildProcess
async function start() {
  proc = spawn(process.execPath, ['--import', TSX, path.resolve(process.env.SERVER ?? '.', 'server/index.ts')], {
    cwd: root,
    stdio: 'ignore',
    env: {
      PATH: process.env.PATH, HOME: root, PORT: String(PORT), BETTER_AUTH_URL: base, REQUIRE_EMAIL_VERIFICATION: 'false',
      DATABASE_URL: pg.url.replace(/:\d+\/doop/, `:${(line.address() as AddressInfo).port}/doop`),
      RESIDENT_TASK_LIMIT: '25', ...post.env,
    },
  })
  for (let i = 0; !(await fetch(`${base}/healthz`).then((r) => r.ok, () => false)); i++) {
    if (i > 300) throw new Error('the server did not start')
    await sleep(100)
  }
}
async function kill() {
  const gone = new Promise((done) => proc.once('exit', done))
  proc.kill('SIGKILL')
  await gone
}
const restart = async () => (await kill(), await start())
process.on('exit', () => proc?.kill('SIGKILL'))
await start()

async function person(name: string) {
  let cookie = ''
  const call = async (method: string, url: string, body?: unknown) => {
    const res = await fetch(base + url, {
      method,
      headers: { 'content-type': 'application/json', origin: base, ...(cookie ? { cookie } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    const set = res.headers.getSetCookie().map((c) => c.split(';')[0])
    if (set.length) cookie = set.join('; ')
    return { status: res.status, body: (await res.json().catch(() => ({}))) as Any }
  }
  await call('POST', '/api/auth/sign-up/email', { email: `${name.toLowerCase()}@dia177.test`, password: 'password12345', name })
  const open = (canvasId: string) =>
    new Promise<Any>((done, fail) => {
      const ws = new WebSocket(`${base.replace('http', 'ws')}/ws`, { headers: { cookie, origin: base } })
      ws.onopen = () => ws.send(JSON.stringify({ type: 'join', canvasId }))
      ws.onmessage = (e) => {
        const m = JSON.parse(e.data.toString()) as Any
        if (m.type === 'init') (ws.close(), done(m))
      }
      ws.onerror = () => fail(new Error('the room did not open'))
    })
  return { call, open }
}
const [ada, bob] = [await person('Ada'), await person('Bob')]
const canvas = (await ada.call('POST', '/api/canvases', { name: 'Late' })).body
const C = canvas.id as string
const P = canvas.pages[0].id as string
const P2 = 'dia177-page2'
await ada.call('PUT', `/api/canvases/${C}/pages`, { expectedPages: canvas.pages, pages: [...canvas.pages, { id: P2, name: 'Page 2' }] })
await ada.call('POST', `/api/canvases/${C}/members`, { email: 'bob@dia177.test' })
await ada.call('POST', '/api/webhooks', { url: post.hook, events: post.kinds })
const HTML = '<main><h1 id="t">Too small</h1><p>One</p></main>'
const newFrame = async (more: Any = {}) =>
  (await ada.call('POST', `/api/canvases/${C}/frames`, { name: 'Hero', html: HTML, x: 100, y: 100, width: 400, height: 300, ...more })).body
const frame = await newFrame()

const opened = () => ada.open(C)
const comment = async (id: string) => (await opened()).comments.find((c: Any) => c.id === id) as Any
const STROKE = [{ kind: 'pen', points: [{ x: 120, y: 130 }, { x: 180, y: 135 }, { x: 240, y: 190 }] }]
const OWN = [{ kind: 'pen', points: STROKE[0]!.points.map((p) => ({ x: p.x - 100, y: p.y - 100 })) }]
const say = {
  frame: (id: string, more: Any = {}, by = ada) => by.call('POST', `/api/frames/${more.on ?? frame.id}/comments`, { id, selector: 'body > main > h1', snippet: '<h1 id="t">Too small</h1>', x: 5, y: 5, text: 'Here', ...more }),
  page: (id: string, more: Any = {}, by = ada) => by.call('POST', `/api/canvases/${C}/comments`, { id, pageId: P, x: 1, y: 2, text: 'Here', ...more }),
  draw: (id: string, more: Any = {}, by = ada) => by.call('POST', `/api/canvases/${C}/marks`, { id, pageId: P, frameId: frame.id, strokes: STROKE, done: false, ...more }),
}
const word = (id: string, more: Any, by = ada) => by.call('PATCH', `/api/comments/${id}/mark`, more)
const bin = (id: string, by = ada) => by.call('DELETE', `/api/comments/${id}/mark`)
const undo = (id: string) => ada.call('POST', `/api/comments/${id}/restore`, {})
const used = async () => (await ada.call('GET', '/api/agent-allowance')).body.used as number
async function left(what: string) {
  await sleep(500)
  return [
    post.events.filter((e) => e.comment?.text.includes(what)).length,
    post.mails.filter((m) => m.text.includes(what)).length,
    (await opened()).activity.filter((a: Any) => JSON.stringify(a).includes(what)).length,
  ]
}

try {
  title('1. Written, then answered')
  await refuse()
  for (const [name, send] of Object.entries(say)) {
    const answer = await send(`first-${name}`, { text: `@Bob ask @ux of ${name}s`, note: `of ${name}s` })
    is(`${name}: the database refuses, the answer is an error`, [answer.status, answer.body.error], [503, 'This could not be saved. Try again.'])
    is(`${name}: nobody heard of it (hooks, mails, lines)`, await left(`of ${name}s`), [0, 0, 0])
  }
  is('no task is spent', await used(), 0)
  await accept()
  for (const [name, send] of Object.entries(say)) {
    is(`${name}: sent again, it is taken`, (await send(`first-${name}`, { text: `of ${name}s`, note: `of ${name}s` })).status, 200)
    is(`${name}: the row is there when the answer is`, (await row(`first-${name}`))?.text, `of ${name}s`)
  }
  await restart()
  for (const name of Object.keys(say)) is(`${name}: there after the process was killed`, (await comment(`first-${name}`))?.text, `of ${name}s`)

  await say.draw('words-001', { note: 'First' })
  await refuse()
  is('words: refused', (await word('words-001', { note: 'Second', done: true })).status, 503)
  is('bin: refused', (await bin('words-001')).status, 503)
  is('the comment is as it was', (await comment('words-001'))?.text, 'First')
  await accept()
  is('words: sent again, taken', (await word('words-001', { note: 'Second', done: true })).status, 200)
  is('words: in the row', (await row('words-001'))?.text, 'Second')
  is('bin: sent again, taken', (await bin('words-001')).status, 200)
  await refuse()
  is('undo: refused', (await undo('words-001')).status, 503)
  await accept()
  is('undo: sent again, taken', (await undo('words-001')).status, 200)
  await restart()
  is('undo: there after the process was killed', (await comment('words-001'))?.text, 'Second')

  title('2. The last one said wins')
  await Promise.all(['a', 'ab', 'abc'].map((note) => word('words-001', { note, done: false })))
  is('words three times at once', [(await comment('words-001'))?.text, (await row('words-001'))?.text], ['abc', 'abc'])
  await Promise.all([word('words-001', { note: 'late', done: false }), bin('words-001')])
  is('words, then the bin', await comment('words-001'), undefined)
  const [, early] = await Promise.all([say.draw('order-001'), bin('order-001')])
  is('the bin before the drawing is written', [early.status, await comment('order-001')], [200, undefined])

  title('3. Twice is once')
  for (const [name, send] of Object.entries(say)) {
    const body = { text: `@Bob see the ${name} larks`, note: `@Bob see the ${name} larks`, ...(name === 'draw' ? {} : { done: undefined }) }
    const both = await Promise.all([send(`twice-${name}`, body), send(`twice-${name}`, body)])
    is(`${name}: twice at the same moment`, both.map((a) => [a.status, a.body.id]), [[200, `twice-${name}`], [200, `twice-${name}`]])
    if (name === 'draw') await word('twice-draw', { note: body.note, done: true })
    is(`${name}: told once (hooks, mails, lines)`, await left(`the ${name} larks`), [1, 1, 1])
  }
  const spentBefore = await used()
  await Promise.all([say.page('role-0001', { text: '@ux tighter' }), say.page('role-0001', { text: '@ux tighter' })])
  is('a role is asked for one task', (await used()) - spentBefore, 1)
  await word('twice-draw', { note: 'Other words', done: true })
  await restart()
  is('after a start, the answer is the comment as it is now', (await say.draw('twice-draw', { note: 'x' })).body.text, 'Other words')
  is('and there is one', (await opened()).comments.filter((c: Any) => c.id === 'twice-draw').length, 1)
  is('and no more is told', await left('the page larks'), [1, 1, 1])
  is('somebody else with this id is refused, and reads nothing', [(await say.page('twice-page', {}, bob)).status, Object.keys((await say.page('twice-page', {}, bob)).body)], [409, ['error']])

  title('4. Deleted stays deleted')
  is('the bin for what never came', (await bin('never-001')).status, 200)
  is('and it does not come after', (await say.page('never-001')).status, 410)
  await say.page('gone-0001', { done: false })
  is('the bin, twice', [(await bin('gone-0001')).status, (await bin('gone-0001')).status], [200, 200])
  await restart()
  is('sent late after a start', [(await say.page('gone-0001')).status, await comment('gone-0001')], [410, undefined])
  for (const [name, send] of Object.entries(say)) {
    const id = `cut-${name}-1`
    pg.loseAnswer('insert into "comments"')
    const sent = await send(id, { text: 'Of moles', note: 'Of moles', done: false })
    is(`${name}: written, and its connection cut before it says so`, [sent.status, (await row(id))?.text, await comment(id)], [503, 'Of moles', undefined])
    await refuse()
    is(`${name}: the bin, when the database refuses`, (await bin(id)).status, 503)
    await accept()
    is(`${name}: the bin of somebody else takes nothing away`, [(await bin(id, bob)).status, (await row(id))?.text], [200, 'Of moles'])
    is(`${name}: the bin of its author empties the row`, [(await bin(id)).status, (await row(id))?.text], [200, ''])
  }
  await restart()
  is('none of them is there after a start', (await opened()).comments.filter((c: Any) => c.id.startsWith('cut-')).length, 0)
  is('and nobody heard of them', await left('Of moles'), [0, 0, 0])
  pg.loseAnswer('insert into "comments"')
  await say.page('cut-undo-1', { text: '@Bob see the voles', done: false })
  is('its bin, then Undo', [(await bin('cut-undo-1')).status, (await undo('cut-undo-1')).status], [200, 200])
  is('it is back, and told once (mails, lines)', [(await comment('cut-undo-1'))?.text, ...(await left('the voles')).slice(1)], ['@Bob see the voles', 1, 1])

  title('5. In its place')
  const near = (a: Any[], b: Any[]) => a.every((p, i) => Math.abs(p.x - b[i].x) < 0.1 && Math.abs(p.y - b[i].y) < 0.1)
  for (const [name, change] of [
    ['moved', { x: 900, y: -300 }],
    ['turned', { rotation: 37 }],
    ['of another size and turned', { width: 700, height: 150, rotation: 90 }],
    ['on another page', { pageId: P2, x: 40 }],
  ] as Array<[string, Any]>) {
    const on = await newFrame()
    const id = `${name.replaceAll(' ', '-').slice(0, 12)}-1`
    await say.draw(`${id}-a`, { frameId: on.id })
    const { pageId, ...patch } = change
    if (Object.keys(patch).length) await ada.call('PATCH', `/api/frames/${on.id}`, patch)
    if (pageId) await ada.call('PATCH', `/api/frames/${on.id}`, { pageId })
    const late = await say.draw(`${id}-b`, { frameId: on.id, strokes: OWN, strokesIn: 'frame', frame: { updatedAt: on.updatedAt }, pageId: 'a-page-that-is-gone' })
    is(`${name}: taken, whatever page it names`, late.status, 200)
    const now = await opened()
    const [a, b] = ['a', 'b'].map((one) => commentPlace(now.canvas, now.comments.find((c: Any) => c.id === `${id}-${one}`))!)
    is(`${name}: the ink is where the one that came in time is`, [near(a!.strokes![0]!.points as Any[], b!.strokes![0]!.points as Any[]), b!.pageId], [true, pageId ?? P])
    const at = now.canvas.frames.find((f: Any) => f.id === on.id).updatedAt
    const versions = [`${id}-a`, `${id}-b`].map((one) => now.comments.find((c: Any) => c.id === one).ink.frameVersion === at)
    const isDesign = 'width' in change
    is(`${name}: ${isDesign ? 'both say that the frame changed' : 'neither says that the frame changed'}`, versions, [!isDesign, !isDesign])
  }

  title('6. Its thing left')
  const seen = frame.updatedAt
  await ada.call('PATCH', `/api/frames/${frame.id}`, { html: '<main><b>New</b></main>' })
  const click = await say.frame('lost-0001')
  is('a click is saved on its frame, at its point', [click.status, click.body.frameId, click.body.x, click.body.y], [200, frame.id, 5, 5])
  is('with the HTML and the name of the thing', [click.body.snippet, click.body.targets?.[0]?.tag, click.body.targets?.[0]?.text, click.body.elementId], ['<h1 id="t">Too small</h1>', 'h1', 'Too small', undefined])
  const thing = { snippet: '<h1 id="t">Too small</h1>', targets: [{ frameId: frame.id, kind: 'element', relation: 'encloses', selector: 'body > main > b', tag: 'h1', text: 'Too small', bbox: { x: 0, y: 0, width: 9, height: 9 } }] }
  const ink = (await say.draw('lost-0002', { ...thing, strokes: OWN, strokesIn: 'frame', frame: { updatedAt: seen } })).body
  is('a drawing too, with no way to what took its place', [ink.snippet, ink.targets[0].text, ink.targets[0].selector, ink.targets[0].elementId], [thing.snippet, 'Too small', undefined, undefined])
  const htmlNow = (await opened()).canvas.frames.find((f: Any) => f.id === frame.id).updatedAt
  is('its version is the one the browser saw, before the one of now', [ink.ink.frameVersion === seen, seen < htmlNow], [true, true])

  title('7. Its time')
  const from = Date.now()
  await Promise.all(Array.from({ length: 6 }, (_, i) => say.page(`moment-0${i}`)))
  const order = async () => (await opened()).comments.filter((c: Any) => c.id.startsWith('moment')).map((c: Any) => [c.id, c.at])
  const before = (await order()) as Array<[string, number]>
  is('six at once have six moments, those of their arrival', [new Set(before.map(([, at]) => at)).size, before.every(([, at]) => at >= from)], [6, true])
  await restart()
  is('and the same order after a start', await order(), before)

  title('8. The word of a refusal')
  const short = await newFrame({ name: 'Short' })
  await say.frame('place-001', { on: short.id, done: false })
  await ada.call('DELETE', `/api/frames/${short.id}`)
  const why = (a: { status: number; body: Any }) => [a.status, a.body.why]
  is('frame, for a click', why(await say.frame('place-002', { on: short.id })), [404, 'frame'])
  is('frame, for strokes in its pixels', why(await say.draw('place-003', { frameId: short.id, strokes: OWN, strokesIn: 'frame', frame: { updatedAt: 1 } })), [404, 'frame'])
  is('frame, for words', why(await word('place-001', { note: 'Late', done: true })), [409, 'frame'])
  is('one that had been saved is given back', (await say.frame('place-001', { on: short.id })).body.id, 'place-001')
  is('page, for a click', why(await say.page('place-004', { pageId: 'none' })), [400, 'page'])
  is('page, for a drawing off every frame', why(await say.draw('place-005', { pageId: 'none', frameId: undefined })), [409, 'page'])
  const eve = await person('Eve')
  is('access', why(await say.page('place-006', {}, eve)), [403, 'access'])
  for (const id of ['lock-0001', 'lock-0002', 'lock-0003']) await say.page(id, { done: false })
  await bob.call('POST', '/api/comments/lock-0001/replies', { text: 'Yes' })
  await ada.call('POST', '/api/comments/lock-0002/resolve', {})
  is('answered', why(await word('lock-0001', { note: 'Late' })), [409, 'answered'])
  is('solved, for the bin', why(await bin('lock-0002')), [409, 'solved'])
  await sql(`insert into reviews (id, canvas_id, page_id, status, author_name, created_at) values ('sent-1', $1, $2, 'sent', 'Ada', 1)`, [C, P])
  await sql(`update comments set review_id = 'sent-1' where id = 'lock-0003'`)
  await restart()
  is('agent', why(await word('lock-0003', { note: 'Late' })), [409, 'agent'])
  is('no word: too long', why(await say.page('other-001', { text: 'a'.repeat(10_001), done: false })), [400, undefined])
  is('no word: signed out', (await fetch(`${base}/api/canvases/${C}/comments`, { method: 'POST' })).status, 401)

  title('9. A database that does not answer')
  hold()
  const began = Date.now()
  const slow = await say.page('slow-0001', { text: 'Slow' })
  const took = Date.now() - began
  is('an error, between nine and twelve seconds', [slow.status, took > 9_000 && took < 12_000], [503, true])
  letGo()
  const again = await say.page('slow-0001', { text: 'Slow' })
  is('sent again, it is there, once', [again.status, (await opened()).comments.filter((c: Any) => c.id === 'slow-0001').length], [200, 1])
} finally {
  await kill()
  for (const s of lines) s.destroy()
  line.close()
  await Promise.all([pg.stop(), post.close()])
  rmSync(root, { recursive: true, force: true })
}
console.log(bad ? `\n${bad} NO` : '\nall right')
process.exit(bad ? 1 : 0)
CHECK
node_modules/.bin/tsx .playwright-mcp/DIA-177/check.mts
FIN_DU_MORCEAU
echo "######## 3. Write the script and run it"
( time timeout 1200 bash trial/1-write-the-script-and-run-it.sh ) 2>&1 | tee trial-out/1-write-the-script-and-run-it.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-write-the-script-and-run-it.log
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
