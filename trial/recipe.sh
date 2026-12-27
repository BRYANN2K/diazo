set +e
mkdir -p trial-out
bun install --frozen-lockfile
export CHROME_PATH="${CHROME_PATH:-$(./node_modules/.bin/browsers install "chrome@$(cat .chrome-version)" --path "$HOME/.cache/doop-chrome" | sed 's/^[^ ]* //' | tail -1)}"
"$CHROME_PATH" --version


demarrer() {
  set -a
  :
  set +a
}
arreter() { pkill -f seed-demo; sleep 1; pkill -9 -f 'seed-demo|vite|server/index' ; sleep 1; }
cat > trial/1-the-script.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-130
cat > .playwright-mcp/DIA-130/check.mts <<'CHECK'
/* Throwaway. An open comment, 120 comments later, on a demo that this script starts,
   stops and starts again on its own data. Real pages, real keys, the real server.
   Demo data only. */
import cp, { type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import path from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { Client as Mcp } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import puppeteer, { type Page } from 'puppeteer-core'

const CHROME = process.env.CHROME_PATH
if (!CHROME || !existsSync(CHROME)) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
/* OLD_ROOT: a copy of the repository before this change. The page is then the old one, over the new server. */
const OLD = process.env.OLD_ROOT
type Any = Record<string, any>
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
let bad = 0
async function check(what: string, read: () => unknown, wanted: unknown) {
  const until = Date.now() + 8000
  let got: unknown
  do {
    got = await Promise.resolve().then(read).catch((error) => String(error).split('\n')[0])
    if (JSON.stringify(got) === JSON.stringify(wanted)) break
    await wait(100)
  } while (Date.now() < until)
  const right = JSON.stringify(got) === JSON.stringify(wanted)
  if (!right) bad++
  console.log(`${right ? 'ok ' : 'NO '} ${what}: ${JSON.stringify(got)}${right ? '' : `, not ${JSON.stringify(wanted)}`}`)
}

/* the demo, and how it starts its server, to start it again the same way */
const spawned: { args: Any; child: ChildProcess }[] = []
const spawn = cp.spawn
;(cp as Any).spawn = (...args: Parameters<typeof spawn>) => {
  const child = spawn(...args)
  spawned.push({ args, child })
  return child
}
syncBuiltinESMExports()
const { startDemo, WEB, API, DEMO_EMAIL, DEMO_PASSWORD } = await import(path.resolve(OLD ?? '.', 'scripts/seed-demo.ts'))
console.log('starting the demo: two or three minutes')
const demo = await startDemo()
const api = spawned.find(({ args }) => String(args[1]?.[0]).endsWith('server/index.ts'))!
let server = api.child
const dataDir: string = api.args[2].cwd
async function restart<T>(meanwhile: (pg: PGlite) => Promise<T>): Promise<T> {
  const gone = new Promise((done) => server.once('exit', done))
  server.kill()
  await gone
  const pg = new PGlite(path.join(dataDir, 'data', 'pg'))
  const answer = await meanwhile(pg)
  await pg.close()
  server = spawn(path.resolve('node_modules/.bin/tsx'), [path.resolve('server/index.ts')], { ...api.args[2], stdio: 'ignore' })
  while (!(await fetch(`${API}/healthz`).then((r) => r.ok, () => false))) await wait(200)
  return answer
}

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
const call = (page: Page, method: string, url: string, data?: object): Promise<Any> =>
  page.evaluate(
    async (m, u, d) => {
      const body = d ? { body: JSON.stringify(d) } : {}
      const res = await fetch(u, { method: m, headers: { 'content-type': 'application/json' }, ...body })
      if (!res.ok) throw new Error(`${m} ${u}: ${res.status} ${await res.text()}`)
      return res.json()
    }, method, url, data)
try {
  const maya = await browser.newPage()
  await maya.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await maya.setViewport({ width: 1440, height: 900 })
  await maya.goto(WEB)
  await maya.evaluate(() => {
    localStorage.setItem('doop-locale', 'en')
    localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  })
  await call(maya, 'POST', '/api/auth/sign-in/email', { email: DEMO_EMAIL, password: DEMO_PASSWORD })
  const canvas = await call(maya, 'POST', '/api/canvases', { name: 'Comments to try' })
  const url = `/api/canvases/${canvas.id}`
  const first = canvas.pages[0]
  await call(maya, 'PUT', `${url}/pages`, { pages: [first, { id: 'after', name: 'After' }], expectedPages: canvas.pages })
  const { secret } = await call(maya, 'POST', '/api/agent-keys', { name: 'Reader' })
  const { client } = demo

  const COUNT = '[data-head-comments]'
  const POPOVER = '[data-comment-popover]'
  const pinOf = (words: string) => `[data-who][title*="${words}"]`
  const words = (page: Page) => page.$eval(POPOVER, (el) => (el as HTMLElement).innerText)
  const has = async (page: Page, ...wanted: string[]) => { const all = await words(page); return wanted.map((w) => all.includes(w)) }
  const count = () => maya.$eval(COUNT, (el) => el.textContent)
  const pins = () => maya.$$eval('[data-who][title]', (l) => l.map((e) => e.firstChild!.textContent).sort())
  const openPin = async (text: string) => {
    await maya.keyboard.press('Escape')
    await maya.waitForSelector(POPOVER, { hidden: true })
    await (await maya.waitForSelector(pinOf(text)))!.click()
    await maya.waitForSelector(POPOVER)
    await wait(400)
  }
  /** What the list says under Open or Resolved, then closed as somebody closes it: its own cross in
   *  the page from before, where it is a sheet; the button that opened it in the column of now. */
  const FILTER = '[aria-label="Comment filter"]'
  const list = async (tab: 'Open' | 'Resolved') => {
    if (!(await maya.$(FILTER))) await maya.click(COUNT)
    const button = await maya.waitForSelector(`[aria-label="Comment filter"] ::-p-text(${tab})`)
    await button!.click()
    await wait(200)
    const seen = await maya.$$eval('[role="button"] .break-words', (l) => l.map((e) => e.textContent).sort())
    await maya.click((await maya.$('[aria-label="Close Ask"]')) ? '[aria-label="Close Ask"]' : COUNT)
    await maya.waitForSelector(FILTER, { hidden: true })
    await wait(300)
    return seen
  }
  /** Leave a comment on the canvas with C, a click and the keyboard, then two answers in its window. */
  const leave = async (x: number, y: number, [text, ...answers]: string[]) => {
    await maya.keyboard.press('Escape')
    await maya.keyboard.press('c')
    await maya.mouse.click(x, y)
    const field = await maya.waitForSelector('[data-comment-ui] textarea')
    await field!.click()
    await maya.keyboard.type(text!)
    await (await maya.waitForSelector('[data-comment-ui] ::-p-text(Post)'))!.click()
    await maya.waitForSelector(pinOf(text!))
    await maya.keyboard.press('v')
    await openPin(text!)
    for (const answer of answers) {
      await maya.click(`${POPOVER} textarea`)
      await maya.keyboard.type(answer)
      await (await maya.waitForSelector(`${POPOVER} button::-p-text(Reply)`))!.click()
      await maya.waitForFunction((el, a) => document.querySelector(`${el} .overflow-y-auto`)?.textContent?.includes(a), {}, POPOVER, answer)
    }
  }
  const comments = async (): Promise<Any[]> => {
    const agent = new Mcp({ name: 'reader', version: '1.0.0' })
    await agent.connect(new StreamableHTTPClientTransport(new URL('/mcp', API), { requestInit: { headers: { Authorization: `Bearer ${secret}` } } }))
    const answer: Any = await agent.callTool({ name: 'get_comments', arguments: { canvas_id: canvas.id } })
    await agent.close()
    return JSON.parse(answer.content[0].text)
  }
  /** The words of a thread as an agent reads them, oldest first. */
  const forAgent = async (text: string) => {
    const all = await comments()
    const root = all.find((c) => c.text === text)
    return root ? all.filter((c) => (c.parentId ?? c.id) === root.id).map((c) => c.text).reverse() : []
  }
  const runs = async () => (await call(maya, 'GET', `${url}/runs`)).length
  const tasks = async () => (await call(maya, 'GET', '/api/agent-allowance')).used

  await maya.goto(`${WEB}/c/${canvas.id}`)
  await maya.waitForSelector('[data-editor-bar]')
  await wait(1500)
  const OPEN = ['The margin is too small', 'I think so too', 'Let us try 24']
  const SOLVED = ['The logo is too big', 'It is', 'Smaller then']
  await leave(500, 250, OPEN)
  await leave(800, 250, SOLVED)
  await check('0. two open threads in the count', count, '2')
  await (await maya.waitForSelector(`${POPOVER} button::-p-text(Resolve)`))!.click()
  await check('0. one after Resolve', count, '1')
  await check('0. the solved one is under Resolved', () => list('Resolved'), [SOLVED[0]])

  for (let i = 0; i < 120; i++)
    await client.json('POST', `${url}/comments`, { pageId: 'after', x: i * 30, y: 0, text: `After ${i}` })

  /** Everything that must find the open thread, and not the solved one. */
  async function everywhere(when: string, alone: boolean) {
    await check(`${when}: the count`, count, alone ? '1' : '2')
    await check(`${when}: the pins of the page`, pins, alone ? ['ML'] : ['!', 'ML'])
    await check(`${when}: Open, in the list`, () => list('Open'), alone ? [OPEN[0]] : [ASKED, OPEN[0]].sort())
    await check(`${when}: Resolved, in the list`, () => list('Resolved'), [])
    await openPin(OPEN[0]!)
    await check(`${when}: the window of its pin has the comment and both answers`, () => has(maya, ...OPEN), [true, true, true])
    await check(`${when}: get_comments gives it whole`, () => forAgent(OPEN[0]!), OPEN)
    await check(`${when}: get_comments has nothing of the solved one`, async () => (await comments()).filter((c) => SOLVED.includes(c.text)).length, 0)
    const root = (await comments()).find((c) => c.text === OPEN[0])!
    const other = await browser.newPage()
    await other.setViewport({ width: 1440, height: 900 })
    await other.goto(`${WEB}/c/${canvas.id}?page=${encodeURIComponent(first.id)}&comment=${root.id}`)
    await check(`${when}: its link opens its window`, () => has(other, ...OPEN), [true, true, true])
    await other.close()
    await maya.bringToFront()
  }
  const ASKED = '@Diazo make the heading bigger'
  if (!OLD) await everywhere('1. 120 comments later', true)

  /* the server stops; a request to Diazo is put in the database, ten weeks old */
  const rows = async (pg: PGlite) => (await pg.query('SELECT to_jsonb(c)::text AS line FROM comments c ORDER BY id')).rows
  const before = await restart(async (pg) => {
    await pg.query(
      `INSERT INTO comments (id, canvas_id, page_id, x, y, snippet, from_name, from_user_id, text, at, for_agent, target_agent)
       SELECT 'asked', canvas_id, page_id, x, y + 200, '', from_name, from_user_id, $2, $3, true, 'Diazo' FROM comments WHERE text = $1 AND canvas_id = $4`,
      [OPEN[0], ASKED, Date.now() - 70 * 24 * 3600_000, canvas.id])
    return rows(pg)
  })
  await wait(4000)
  const spent = await tasks()
  await everywhere('2. after a start, in the tab left open', false)
  await check('3. the old request: no run', runs, 0)
  await openPin(ASKED)
  await check('3. its window says stopped, with Retry', async () => (await has(maya, 'Diazo stopped', 'Retry')), [true, true])
  await check('3. and why', async () => (await has(maya, 'No agent took this request.')), [true])
  const after = await restart(rows)
  await check('4. what the start changed in the comments of the database', () => after.filter((r, i) => JSON.stringify(r) !== JSON.stringify(before[i])).length + Math.abs(after.length - before.length), 0)
  await wait(4000)
  await check('5. after another start, the count', count, '2')
  await check('5. still no run', runs, 0)
  await check('5. no task spent', tasks, spent)
  await openPin(ASKED)
  await (await maya.waitForSelector(`${POPOVER} button::-p-text(Retry)`))!.click()
  await check('6. Retry: one run', runs, 1)
  await check('6. Diazo took it', async () => !!(await comments()).find((c) => c.id === 'asked')?.claimedBy, true)

  await wait(1500)
  await leave(500, 600, ['One more', 'And an answer'])
  await check('7. one can still leave a comment and answer it', () => forAgent('One more'), ['One more', 'And an answer'])
  if (OLD) {
    /* the old page still cuts its own list at a hundred; the server does not */
    await maya.reload()
    await maya.waitForSelector(pinOf(OPEN[0]!))
    await wait(1000)
  }
  await openPin(OPEN[0]!)
  await (await maya.waitForSelector(`${POPOVER} button::-p-text(Resolve)`))!.click()
  await check('7. and solve the old one, whole', async () => (await comments()).filter((c) => OPEN.includes(c.text)).map((c) => !!c.resolvedAt), [true, true, true])
  await client.json('POST', `${url}/comments`, { pageId: 'after', x: 0, y: 90, text: 'The last one' })
  await check('7. it goes whole at the next comment', () => forAgent(OPEN[0]!), [])
} catch (error) {
  bad++
  console.log('NO  stopped:', error)
  await (await browser.pages()).at(-1)?.screenshot({ path: '/tmp/dia130-stopped.png' })
} finally {
  await browser.close()
  server.kill()
  demo.stop()
}
console.log(bad ? `${bad} wrong` : 'all right')
process.exit(bad ? 1 : 0)
CHECK
DEMO_API_PORT=4530 DEMO_WEB_PORT=4430 node_modules/.bin/tsx .playwright-mcp/DIA-130/check.mts
FIN_DU_MORCEAU
echo "######## 3. The script"
( time timeout 1200 bash trial/1-the-script.sh ) 2>&1 | tee trial-out/1-the-script.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-the-script.log
cat > trial/2-a-page-opened-before-the-update.sh <<'FIN_DU_MORCEAU'
rm -rf /tmp/dia130-before && mkdir /tmp/dia130-before
git archive 5aaa7af7 | tar -x -C /tmp/dia130-before && ln -s "$PWD/node_modules" /tmp/dia130-before/node_modules
OLD_ROOT=/tmp/dia130-before DEMO_API_PORT=4530 DEMO_WEB_PORT=4430 node_modules/.bin/tsx .playwright-mcp/DIA-130/check.mts
FIN_DU_MORCEAU
echo "######## 4. A page opened before the update"
( time timeout 1200 bash trial/2-a-page-opened-before-the-update.sh ) 2>&1 | tee trial-out/2-a-page-opened-before-the-update.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/2-a-page-opened-before-the-update.log
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
