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
mkdir -p .playwright-mcp/DIA-172
cat > .playwright-mcp/DIA-172/check.mts <<'CHECK'
/* Throwaway. The page before each comment that an agent does, read back from the database.
   It starts a server of its own on an empty database, so it needs no demo. An outside agent is
   given three comments over MCP, a person writes in between, then the server is killed and started
   again. Then the size of the history: a page of 200,000 characters, twenty comments. Demo data only. */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { boot, Client, type Server } from '../../tests/harness.ts'
import { startPgServer } from '../../tests/pgliteServer.ts'

const MODE = process.argv[2] ?? 'inline'
type Any = Record<string, any>
let bad = 0
const say = (right: boolean, what: string, got: unknown) => {
  if (!right) bad++
  console.log(`${right ? 'ok ' : 'NO '} ${what}: ${typeof got === 'string' ? got : JSON.stringify(got)}`)
}

const data = mkdtempSync(path.join(tmpdir(), 'dia172-pg-'))
const pg = await startPgServer(data)
const env = { DATABASE_URL: pg.url, DOOP_AGENT_RUNNER: MODE, ANTHROPIC_API_KEY: '', OPENAI_API_KEY: '', SMTP_HOST: '' }
/* as in the tests: a client that is no browser sends no Origin */
process.env.TEST = 'true'
let web: Server = await boot(env, undefined)
/* whatever stops this script stops its server too */
process.on('uncaughtException', async (error) => {
  console.error(error)
  await web.crash()
  process.exit(1)
})
/* the function that the next issue reads it with, on the same database */
process.env.DATABASE_URL = pg.url
const { initDb } = await import('../../server/db/index.ts')
await initDb({ migrate: false })
const { pageBefore, getFrameVersion } = await import('../../server/db/persist.ts')

const maya = await new Client(web).signUp('maya@fieldnote.example', 'Maya Okafor')
const ask = async (method: 'get' | 'post' | 'patch', url: string, body?: Any): Promise<Any> => {
  const res = method === 'get' ? await maya.get(url) : await maya[method](url, body as never)
  if (!res.ok) throw new Error(`${method} ${url}: ${res.status} ${(await res.text()).slice(0, 200)}`)
  return (await res.json()) as Any
}
const { secret } = await ask('post', '/api/agent-keys', { name: 'Agent of the check' })
async function agent(tool: string, args: Any): Promise<number> {
  const from = performance.now()
  const res = await fetch(`${web.base}/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${secret}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: { agent_name: 'Claude Code', ...args } } }),
  })
  const text = await res.text()
  if (text.includes('"isError":true') || !res.ok) throw new Error(`${tool}: ${text.slice(0, 300)}`)
  return performance.now() - from
}
const page = (title: string, more = '') => `<!doctype html><html><head><title>Hero</title></head><body><h1>${title}</h1>${more}</body></html>`

async function board(name: string, html: string) {
  const canvas = await ask('post', '/api/canvases', { name })
  const frame = await ask('post', `/api/canvases/${canvas.id}/frames`, { name: 'Hero', width: 800, height: 600, html })
  return { id: canvas.id as string, page: canvas.pages[0].id as string, frame: frame.id as string }
}
type Board = Awaited<ReturnType<typeof board>>
const comment = async (at: Board, text: string) =>
  (await ask('post', `/api/canvases/${at.id}/comments`, { pageId: at.page, x: 10, y: 10, text })).id as string
const take = (at: Board, ids: string[]) =>
  agent('get_review', { canvas_id: at.id, comment_ids: ids, claim: true, include_images: false })
const solve = (at: Board, id: string) => agent('resolve_comment', { canvas_id: at.id, comment_id: id })
const write = (at: Board, html: string) => agent('set_frame_html', { frame_id: at.frame, html })
/** What a person sees first in a page: the words of its title. */
async function before(id: string): Promise<{ size: number; words: string }[]> {
  const kept = await pageBefore(id)
  return Promise.all(
    kept.map(async (one) => {
      const html = one.versionId ? ((await getFrameVersion(one.frameId, one.versionId))?.html ?? '') : ''
      return { size: html.length, words: /<h1[^>]*>([^<]*)/.exec(html)?.[1] ?? (one.created ? 'made' : 'lost') }
    }),
  )
}

console.log(`mode ${MODE}`)
/* 1. three comments, a person in between */
const hero = await board('Marketing site', page('One'))
const [bigger, darker, rounder, lower, same] = (await Promise.all(
  ['Bigger', 'Darker', 'Rounder', 'Only lower', 'Nothing more'].map((text) => comment(hero, text)),
)) as [string, string, string, string, string]
/* one at a time, so that the agent has them in this order */
for (const id of [bigger, darker, rounder, lower, same]) await take(hero, [id])
await ask('patch', `/api/frames/${hero.frame}`, { html: page('One, by hand') })
await write(hero, page('Two'))
await solve(hero, bigger)
await write(hero, page('Three'))
await solve(hero, darker)
await ask('patch', `/api/frames/${hero.frame}`, { html: page('Three, by hand') })
await write(hero, page('Four'))
await solve(hero, rounder)
await agent('update_frame', { frame_id: hero.frame, x: 900 })
await solve(hero, lower)
await solve(hero, same)
const wanted: [string, string, string | undefined][] = [
  ['Bigger', bigger, 'One, by hand'],
  ['Darker', darker, 'Two'],
  ['Rounder', rounder, 'Three, by hand'],
  ['Only lower, a move', lower, undefined],
  ['Nothing more, after the move', same, undefined],
]
async function read(when: string) {
  for (const [name, id, words] of wanted) {
    const found = await before(id)
    const right = words ? found.length === 1 && found[0]!.words === words : found.length === 0
    say(right, `${when}, "${name}"`, found.length ? `${found[0]!.size} characters, "${found[0]!.words}"` : 'no page kept')
  }
}
await read('before the restart')
await web.crash()
web = await boot(env, web.dataDir)
await read('after the restart')
const history = (await maya.get(`/api/frames/${hero.frame}/versions`).then((r) => r.json())) as Any[]
say(true, 'versions in the history of that frame', history.length)
const rows = await pg.query<{ n: number }>('select count(*)::int as n from runs')
say(rows[0]!.n === 0 || !(await pg.query(`select 1 from runs where state = 'needs_review'`)).length, 'no run waits for a review', rows[0]!.n)

/* 2. twenty comments on a page of 200,000 characters. The words differ, so that nothing is packed too well */
let seed = 7
const word = () => ((seed = (seed * 48271) % 2147483647), seed.toString(36))
let words = ''
while (words.length < 199_900) words += `<p>${word()} ${word()} ${word()}</p>`
const large = (title: string) => page(title, words)
const sizeOf = async (at: Board) =>
  (await pg.query<{ n: number; packed: number; raw: number }>(
    'select count(*)::int as n, coalesce(sum(pg_column_size(html)), 0)::int as packed, coalesce(sum(length(html)), 0)::int as raw from frame_versions where frame_id = $1',
    [at.frame],
  ))[0]!
const middle = (all: number[]) => Math.round([...all].sort((a, b) => a - b)[Math.floor(all.length / 2)]!)
const taken = await board('Large, with comments', large('0'))
const free = await board('Large, without', large('0'))
const twenty: string[] = []
for (let i = 1; i <= 20; i++) twenty.push(await comment(taken, `Change ${i}`))
for (const id of twenty) await take(taken, [id])
const times: { taken: number[]; free: number[] } = { taken: [], free: [] }
for (const [i, id] of twenty.entries()) {
  const edit = (at: Board) => agent('edit_frame_html', { frame_id: at.frame, old_str: `<h1>${i}<`, new_str: `<h1>${i + 1}<` })
  times.taken.push(await edit(taken))
  times.free.push(await edit(free))
  await solve(taken, id)
}
const kept = await Promise.all(twenty.map(before))
say(kept.every(([one], i) => one?.words === String(i)), 'twenty comments, each with its own page', kept.map(([one]) => one?.words).join(' '))
const [withThem, without] = [await sizeOf(taken), await sizeOf(free)]
say(withThem.n === 20, 'versions for the twenty', withThem.n)
console.log(`   in the database: ${withThem.raw} characters, ${withThem.packed} bytes once packed; the same edits with no comment: ${without.n} version(s), ${without.packed} bytes`)
console.log(`   one edit, answer included: ${middle(times.taken)} ms for a comment, ${middle(times.free)} ms without (the middle of twenty)`)

/* 3. past fifty versions the oldest "before" is lost, and says so */
for (let i = 20; i < 52; i++) {
  const id = await comment(taken, `More ${i}`)
  await take(taken, [id])
  await agent('edit_frame_html', { frame_id: taken.frame, old_str: `<h1>${i}<`, new_str: `<h1>${i + 1}<` })
  await solve(taken, id)
}
const [first, last] = [await before(twenty[0]!), await before(twenty[19]!)]
const after = await sizeOf(taken)
say(after.n === 50 && first[0]?.words === 'lost' && last[0]?.words === '19', 'after 52 comments: versions, the first, the twentieth', `${after.n}, ${first[0]?.words}, ${last[0]?.words}`)
console.log(`   in the database then: ${after.packed} bytes`)

await web.crash()
rmSync(web.dataDir, { recursive: true, force: true })
await pg.stop()
rmSync(data, { recursive: true, force: true })
console.log(bad ? `${bad} wrong` : 'all right')
process.exit(bad ? 1 : 0)
CHECK
FIN_DU_MORCEAU
echo "######## 3. Write the script and run it"
( time timeout 1200 bash trial/1-write-the-script-and-run-it.sh ) 2>&1 | tee trial-out/1-write-the-script-and-run-it.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-write-the-script-and-run-it.log
cat > trial/2-write-the-script-and-run-it.sh <<'FIN_DU_MORCEAU'
node_modules/.bin/tsx .playwright-mcp/DIA-172/check.mts inline
FIN_DU_MORCEAU
echo "######## 3. Write the script and run it"
( time timeout 1200 bash trial/2-write-the-script-and-run-it.sh ) 2>&1 | tee trial-out/2-write-the-script-and-run-it.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/2-write-the-script-and-run-it.log
cat > trial/3-write-the-script-and-run-it.sh <<'FIN_DU_MORCEAU'
node_modules/.bin/tsx .playwright-mcp/DIA-172/check.mts separate
FIN_DU_MORCEAU
echo "######## 3. Write the script and run it"
( time timeout 1200 bash trial/3-write-the-script-and-run-it.sh ) 2>&1 | tee trial-out/3-write-the-script-and-run-it.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/3-write-the-script-and-run-it.log
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
