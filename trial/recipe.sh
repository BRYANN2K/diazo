set +e
mkdir -p trial-out
bun install --frozen-lockfile
export CHROME_PATH="${CHROME_PATH:-$(./node_modules/.bin/browsers install "chrome@$(cat .chrome-version)" --path "$HOME/.cache/doop-chrome" | sed 's/^[^ ]* //' | tail -1)}"
"$CHROME_PATH" --version

export DEMO_API_PORT=4535
export DEMO_WEB_PORT=4435

demarrer() {
  set -a
export DEMO_API_PORT=4535 DEMO_WEB_PORT=4435 WEBHOOK_ALLOW_PRIVATE_URLS=true
node_modules/.bin/tsx scripts/seed-demo.ts > /tmp/dia135-demo.log 2>&1 &
DEMO_PID=$!
for i in $(seq 1 60); do grep -q 'demo ready' /tmp/dia135-demo.log && break; sleep 2; done; tail -1 /tmp/dia135-demo.log

  set +a
}
arreter() { pkill -f seed-demo; sleep 1; pkill -9 -f 'seed-demo|vite|server/index' ; sleep 1; }
cat > trial/1-write-the-script-and-run-it.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-135
cat > .playwright-mcp/DIA-135/check.mts <<'CHECK'
/* Throwaway. A frame deleted and brought back on the demo: real pages, real keys, the
   real server, two people, an agent and a webhook that counts. Demo data only. */
import { existsSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import puppeteer, { type KeyInput, type KeyPressOptions, type Page } from 'puppeteer-core'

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
    await wait(60)
  } while (Date.now() < until)
  const right = JSON.stringify(got) === JSON.stringify(wanted)
  if (!right) bad++
  console.log(`${right ? 'ok ' : 'NO '} ${what}: ${JSON.stringify(got)}${right ? '' : `, not ${JSON.stringify(wanted)}`}`)
}
const call = (page: Page, method: string, url: string, data?: object): Promise<any> =>
  page.evaluate(
    async (m, u, d) => {
      const body = d ? { body: JSON.stringify(d) } : {}
      const res = await fetch(u, { method: m, headers: { 'content-type': 'application/json' }, ...body })
      if (!res.ok) throw new Error(`${m} ${u}: ${res.status}`)
      return res.json()
    },
    method,
    url,
    data,
  )
/** A browser of its own, signed in; `name` makes an account. */
async function person(name?: string): Promise<Page> {
  const page = await (await browser.createBrowserContext()).newPage()
  page.setDefaultTimeout(8000)
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.setViewport({ width: 1440, height: 900 })
  await page.goto(WEB)
  await page.evaluate(() => {
    localStorage.setItem('doop-locale', 'en')
    localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  })
  const mail = name ? `${name.toLowerCase()}-${Date.now()}@fieldnote.example` : 'maya@fieldnote.example'
  const login = { email: mail, password: 'fieldnote-demo-only', ...(name ? { name } : {}) }
  await call(page, 'POST', `/api/auth/${name ? 'sign-up' : 'sign-in'}/email`, login)
  return page
}

/* what a webhook hears */
const heard: string[] = []
const hook = createServer((req, res) => {
  heard.push(String(req.headers['x-doop-event'] ?? ''))
  req.resume()
  req.on('end', () => res.end('ok'))
})
await new Promise<void>((done) => hook.listen(0, '127.0.0.1', done))

const maya = await person()
const ben = await person('Ben')
const canvas = await call(maya, 'POST', '/api/canvases', { name: 'Comes back' })
const id = canvas.id as string
const pageId = canvas.pages[0].id as string
await call(maya, 'PATCH', `/api/canvases/${id}`, { linkAccess: 'edit' })
/* About is under Price, so that the settings of a picked frame cover no title */
const make = (page: Page, name: string, x: number, y = 0): Promise<Any> =>
  call(page, 'POST', `/api/canvases/${id}/frames`, { name, x, y, width: 300, height: 300, html: `<h1 style="margin:40px">${name}</h1>` })
const [hero, price, about] = [await make(maya, 'Hero', 0), await make(maya, 'Price', 400), await make(maya, 'About', 400, 420)] as [Any, Any, Any]
const say = (page: Page, frame: string, text: string): Promise<Any> =>
  call(page, 'POST', `/api/frames/${frame}/comments`, { selector: 'h1', x: 60, y: 60, text })
const open1 = await say(maya, hero.id, 'Too small')
const answer = await call(ben, 'POST', `/api/comments/${open1.id}/replies`, { text: 'Agreed' })
const solved = await say(maya, hero.id, 'Done already')
await call(maya, 'POST', `/api/comments/${solved.id}/resolve`)
const drawn = await call(maya, 'POST', `/api/canvases/${id}/marks`, {
  pageId,
  frameId: hero.id,
  strokes: [{ kind: 'pen', points: [{ x: 40, y: 200 }, { x: 160, y: 240 }] }],
})
const onHero = [open1, answer, solved, drawn].map((c) => c.id).sort()

/* what an agent reads, over MCP with a key */
const { secret } = await call(maya, 'POST', '/api/agent-keys', { name: 'Reader' })
async function agent(tool: string, args: object): Promise<string> {
  const res = await fetch(`http://localhost:${process.env.DEMO_API_PORT ?? 4410}/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${secret}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: { canvas_id: id, ...args } } }),
  })
  return ((await res.json()) as Any).result.content[0].text
}
const agentHas = async (among: string[] = onHero) =>
  (JSON.parse(await agent('get_comments', {})) as Any[]).map((c) => c.id as string).filter((c) => among.includes(c)).sort()
const frames = async () => ((await call(maya, 'GET', `/api/canvases/${id}`)) as Any).frames.map((f: Any) => f.id).sort()
const spent = async () => ((await call(maya, 'GET', '/api/agent-allowance')) as Any).used as number

const MAC = process.platform === 'darwin'
const press = async (page: Page, key: KeyInput, held: KeyInput[] = [], options?: KeyPressOptions) => {
  for (const one of held) await page.keyboard.down(one)
  await page.keyboard.press(key, options)
  for (const one of held) await page.keyboard.up(one)
}
const MOD: KeyInput = MAC && !process.env.LINUX_KEYS ? 'Meta' : 'Control'
/* a step pressed while the one before is still on its way is ignored, as it always
   was: so the page gets its answers first */
const answered = (page: Page) => page.waitForNetworkIdle({ idleTime: 250, timeout: 5000 }).catch(() => {})
const quickUndo = (page: Page) => press(page, 'z', [MOD])
const undo = async (page: Page) => {
  await answered(page)
  await quickUndo(page)
}
const redo = async (page: Page) => {
  await answered(page)
  await press(page, 'z', [MOD, 'Shift'])
}
const go = async (page: Page, query = '', on = id) => {
  await page.goto(`${WEB}/c/${on}${query}`)
  await page.waitForSelector('[data-frame-title]').catch(() => {})
}
const title = (name: string) => `::-p-xpath(//*[@data-frame-title][contains(.,"${name}")])`
const pick = async (page: Page, name: string, held: KeyInput[] = []) => {
  for (const one of held) await page.keyboard.down(one)
  await (await page.waitForSelector(title(name)))!.click()
  for (const one of held) await page.keyboard.up(one)
}
const PINS = '[data-comment-ui] [data-who]'
/** What one sees: the pins, the drawings, the figure of the head. */
const seen = (page: Page) => () =>
  page.evaluate(
    (pins) => [
      document.querySelectorAll(pins).length,
      document.querySelectorAll('[data-ink-badge]').length,
      document.querySelector('[data-head-comments]')?.textContent,
    ],
    PINS,
  )
const HERE = [1, 1, '2']
const GONE = [0, 0, '']
const pen = (page: Page) => press(page, 'm')
const noPen = (page: Page) => press(page, 'v')

await go(maya)
await go(ben)
await pen(ben)
await check('before: a pin, a drawing, two open threads', seen(ben), HERE)
const hookUrl = `http://127.0.0.1:${(hook.address() as AddressInfo).port}/`
await call(maya, 'POST', '/api/webhooks', { url: hookUrl, events: ['frame.created', 'comment.created', 'comment.replied', 'comment.resolved'] })
const tasks = await spent()

/* 1 and 2: with the keyboard, and what each one gets meanwhile */
await pick(maya, 'Hero')
await press(maya, 'Backspace')
await check('2. ⌫: nothing on the page that was open', seen(ben), GONE)
await check('2. nothing for the agent', () => agentHas(), [])
await check('2. get_review has none', async () => (await agent('get_review', { include_images: false })).includes('"review": null') || JSON.parse(await agent('get_review', { include_images: false })).review === null, true)
const late = await person('Lou')
await go(late)
await pen(late)
await check('2. nothing on a page opened meanwhile', seen(late), GONE)
await go(late, `?page=${pageId}&comment=${drawn.id}`)
await wait(600)
await check('2. the link to the drawing opens nothing', () => late.$$eval('[data-mark-note-open]', (all) => all.length), 0)
await pen(late)
await undo(maya)
await check('1. ⌘Z: the ids of before', frames, [hero.id, price.id, about.id].sort())
await check('1. the agent has the four again', () => agentHas(), onHero)
await check('3. back on the page that was open', seen(ben), HERE)
await check('3. back on the page opened meanwhile', seen(late), HERE)
await check('3. the webhook heard the frame, and nothing of the comments', async () => heard, ['frame.created'])
await check('3. no task spent, no run', async () => [(await spent()) - tasks, ((await call(maya, 'GET', `/api/canvases/${id}/runs`)) as Any).runs?.length ?? 0], [0, 0])

/* 1: the links */
await go(late, `?frame=${hero.id}&comment=${open1.id}`)
await check('1. the link to a comment opens its thread', () => late.$eval('[data-comment-popover]', (el) => ['Too small', 'Agreed'].every((w) => (el as HTMLElement).innerText.includes(w))), true)
await go(late, `?page=${pageId}&comment=${drawn.id}`)
await check('1. the link to a drawing opens its note', () => late.$eval('[data-mark-note-open]', (el) => el.getAttribute('data-mark-note-open')), drawn.id)
await go(late, `?frame=${hero.id}`)
await check('1. the link to the frame picks it', () => late.$eval('[data-editor-bar]', () => !!document.querySelector('[data-pick-square], .pick-square')), true)

/* 1: the steps in a row */
await redo(maya)
await check('1. ⇧⌘Z: gone again', () => agentHas(), [])
await undo(maya)
await check('1. ⌘Z again: the same ids', frames, [hero.id, price.id, about.id].sort())
await check('1. and the comments', () => agentHas(), onHero)

/* the other ways to delete, each with its own ⌘Z */
const door = async (name: string, act: () => Promise<unknown>) => {
  await maya.bringToFront()
  await act()
  await check(`doors. ${name}: gone`, () => agentHas(), [])
  await undo(maya)
  await check(`doors. ${name}: back with its comments`, async () => [(await frames()).includes(hero.id), (await agentHas()).length], [true, 4])
  await check(`doors. ${name}: and on the page`, seen(ben), HERE)
}
await door('Delete', async () => {
  await pick(maya, 'Hero')
  await press(maya, 'Delete')
})
await door('right click, Delete', async () => {
  await (await maya.waitForSelector(title('Hero')))!.click({ button: 'right' })
  const item = await maya.waitForSelector('::-p-xpath(//*[@role="menuitem"][starts-with(normalize-space(.),"Delete")])')
  await item!.click()
})
await door('Delete in the settings', async () => {
  await pick(maya, 'Hero')
  await maya.locator('[role="tab"][id$="-trigger-settings"]').click() // a canvas opens on Agent
  await (await maya.waitForSelector('[aria-label="More actions"]', { visible: true }))!.click()
  await (await maya.waitForSelector('::-p-xpath(//*[@role="menuitem"][starts-with(normalize-space(.),"Delete")])'))!.click()
})
await door('⌫ in Layers', async () => {
  const row = await maya.waitForSelector('::-p-xpath(//*[@data-layers-panel]//*[@role="treeitem"][contains(.,"Hero")])')
  await row!.click()
  await press(maya, 'Backspace')
})
await door('⌘X', async () => {
  await pick(maya, 'Hero')
  await press(maya, 'x', [MOD], MOD === 'Meta' ? { commands: ['Cut'] } : undefined)
})
await door('paste to replace', async () => {
  await pick(maya, 'Price')
  await press(maya, 'c', [MOD], MOD === 'Meta' ? { commands: ['Copy'] } : undefined)
  await pick(maya, 'Hero')
  await press(maya, 'r', [MOD, 'Shift'])
})
await check('doors. paste to replace: its copy is gone', async () => (await frames()).length, 3)

/* several at once */
const onPrice = await say(ben, price.id, 'On the price')
/* the list of Layers still has the keyboard, and ⌫ there is for its one row */
await go(maya)
await pick(maya, 'Hero')
await pick(maya, 'Price', ['Shift'])
await pick(maya, 'About', ['Shift'])
await press(maya, 'Backspace')
await check('1. three at once: gone', frames, [])
await undo(maya)
await check('1. three at once: the ids of before', frames, [hero.id, price.id, about.id].sort())
await check('1. three at once: their comments', () => agentHas([...onHero, onPrice.id]), [...onHero, onPrice.id].sort())
await pick(maya, 'Hero')
await press(maya, 'Backspace')
await Promise.all([quickUndo(maya), quickUndo(maya), quickUndo(maya)])
await wait(500)
await check('1. ⌘Z three times quickly: nothing twice', frames, [hero.id, price.id, about.id].sort())

/* 4: the id */
const other = await call(ben, 'POST', '/api/canvases', { name: 'Elsewhere' })
await pick(maya, 'Hero')
await press(maya, 'Backspace')
await check('4. gone, its comments wait', () => agentHas(), [])
const kept = await call(ben, 'POST', `/api/canvases/${other.id}/frames`, { id: hero.id, name: 'Not mine' })
await check('4. another canvas does not get the id of a frame with comments', async () => [kept.name, kept.id === hero.id], ['Not mine', false])
await undo(maya)
await check('4. its own canvas does, with the comments', async () => [(await frames()).includes(hero.id), (await agentHas()).length], [true, 4])
await pick(maya, 'About')
await press(maya, 'Backspace')
await check('4. gone', async () => (await frames()).includes(about.id), false)
const taken = await call(ben, 'POST', `/api/canvases/${other.id}/frames`, { id: about.id, name: 'Not mine' })
await check('4. nor the id of a frame that nobody commented', async () => [taken.name, taken.id === about.id], ['Not mine', false])
await undo(maya)
await check('4. its own canvas does', async () => [(await frames()).length, (await frames()).includes(about.id)], [3, true])
const odd = await call(ben, 'POST', `/api/canvases/${other.id}/frames`, { id: '../../../x', name: 'Odd' })
await check('4. an id that is not one of ours is not taken', async () => /^[A-Za-z0-9_-]{10}$/.test(odd.id), true)

/* a frame just made, and a page copied: undone after Ben wrote on it, then redone */
const madeSince = async (act: () => Promise<unknown>): Promise<Any> => {
  const before = await frames()
  await act()
  await maya.waitForNetworkIdle({ idleTime: 400, timeout: 6000 }).catch(() => {})
  return { id: (await frames()).find((f: string) => !before.includes(f)) }
}
const twice = async (name: string, act: () => Promise<unknown>) => {
  const made = await madeSince(act)
  const word = await say(ben, made.id, 'On the new one')
  await undo(maya)
  await check(`doors. ${name}, ⌘Z: gone with what Ben wrote`, async () => [(await frames()).includes(made.id), await agentHas([word.id])], [false, []])
  await redo(maya)
  await check(`doors. ${name}, ⇧⌘Z: both are back`, async () => [(await frames()).includes(made.id), await agentHas([word.id])], [true, [word.id]])
}
await twice('a frame just made', async () => {
  await pick(maya, 'Price')
  await press(maya, 'd', [MOD])
})
await twice('a page copied', async () => {
  await (await maya.waitForSelector('::-p-xpath((//*[@data-layers-panel]//*[@role="treeitem"][contains(.,"Page 1")] | //*[@aria-current="page"])[1])'))!.click({ button: 'right' })
  await (await maya.waitForSelector('::-p-xpath(//*[@role="menuitem"][starts-with(normalize-space(.),"Duplicate")])'))!.click()
})

await maya.keyboard.press('Escape')
await noPen(maya)
console.log(bad ? `${bad} to look at` : 'all right')
await browser.close()
hook.close()
process.exit(bad ? 1 : 0)
CHECK
node_modules/.bin/tsx .playwright-mcp/DIA-135/check.mts
FIN_DU_MORCEAU
echo "######## 4. Write the script and run it"
demarrer
( time timeout 1200 bash trial/1-write-the-script-and-run-it.sh ) 2>&1 | tee trial-out/1-write-the-script-and-run-it.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-write-the-script-and-run-it.log
arreter
cat > trial/2-a-page-opened-before-the-update.sh <<'FIN_DU_MORCEAU'
export BASE=${BASE:-f1d90f04} OLD=/tmp/dia135-old/dist
rm -rf /tmp/dia135-old && mkdir -p /tmp/dia135-old && git archive "$BASE" | tar -x -C /tmp/dia135-old
ln -s "$PWD/node_modules" /tmp/dia135-old/node_modules
(cd /tmp/dia135-old && bun run build) > /tmp/dia135-old.log 2>&1
cat > .playwright-mcp/DIA-135/old.mts <<'OLDPAGE'
/* Throwaway. A page opened before the update, kept open, over the new server.
   OLD is the build of the branch before; the demo serves the new one. */
import puppeteer, { type Page } from 'puppeteer-core'
import { preview } from 'vite'
const { OLD, DEMO_API_PORT, DEMO_WEB_PORT, CHROME_PATH } = process.env
if (!OLD || !DEMO_API_PORT || !DEMO_WEB_PORT || !CHROME_PATH) throw new Error('set OLD, DEMO_API_PORT, DEMO_WEB_PORT and CHROME_PATH')
const WEB = `http://localhost:${DEMO_WEB_PORT}`
const target = `http://localhost:${DEMO_API_PORT}`
const server = await preview({ configFile: false, logLevel: 'error', appType: 'spa', build: { outDir: OLD }, preview: { port: 0, proxy: { '/api': { target, headers: { origin: WEB } }, '/i': { target }, '/ws': { target: target.replace('http', 'ws'), ws: true } } } })
const OLD_WEB = server.resolvedUrls!.local[0]!.replace(/\/$/, '')
const browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: true, args: ['--no-sandbox'] })
type Any = Record<string, any>
let bad = 0
const check = async (what: string, read: () => Promise<unknown>, wanted: unknown) => {
  const until = Date.now() + 5000
  let got: unknown
  do {
    got = await read().catch((e) => String(e))
    if (JSON.stringify(got) === JSON.stringify(wanted)) break
    await new Promise((done) => setTimeout(done, 60))
  } while (Date.now() < until)
  const right = JSON.stringify(got) === JSON.stringify(wanted)
  if (!right) bad++
  console.log(`${right ? 'ok ' : 'NO '} ${what}: ${JSON.stringify(got)}${right ? '' : `, not ${JSON.stringify(wanted)}`}`)
}
const call = (page: Page, method: string, url: string, data?: object): Promise<any> =>
  page.evaluate(async (m, u, d) => (await fetch(u, { method: m, headers: { 'content-type': 'application/json' }, ...(d ? { body: JSON.stringify(d) } : {}) })).json(), method, url, data)
const open = async (web: string): Promise<Page> => {
  const page = await (await browser.createBrowserContext()).newPage()
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.setViewport({ width: 1440, height: 900 })
  await page.goto(web)
  await page.evaluate(() => { localStorage.setItem('doop-locale', 'en'); localStorage.setItem('doop:onboarding', '{"dismissed":true}') })
  await call(page, 'POST', '/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' })
  return page
}
const [before, now] = [await open(OLD_WEB), await open(WEB)]
const { id } = (await call(now, 'POST', '/api/canvases', { name: 'Old page' })) as Any
const hero = (await call(now, 'POST', `/api/canvases/${id}/frames`, { name: 'Hero', x: 0, y: 0, width: 300, height: 300, html: '<h1>Hero</h1>' })) as Any
await call(now, 'POST', `/api/frames/${hero.id}/comments`, { selector: 'h1', x: 60, y: 60, text: 'Too small' })
for (const [page, web] of [[before, OLD_WEB], [now, WEB]] as const) await page.goto(`${web}/c/${id}`)
const pins = (page: Page) => () => page.$$eval('[data-comment-ui] [data-who]', (all) => all.length)
const names = (page: Page) => () => page.$$eval('[data-frame-title]', (all) => all.length)
const frames = async () => ((await call(now, 'GET', `/api/canvases/${id}`)) as Any).frames.map((f: Any) => f.id)
const MOD = process.platform === 'darwin' && !process.env.LINUX_KEYS ? 'Meta' : 'Control'
const undo = async (page: Page) => { await page.keyboard.down(MOD); await page.keyboard.press('z'); await page.keyboard.up(MOD) }
const remove = async (page: Page) => { await (await page.waitForSelector('[data-frame-title]'))!.click(); await page.keyboard.press('Backspace') }
await check('old page: the pin', pins(before), 1)
await remove(now)
await check('the new page deletes: the old one has no frame and no pin', async () => [await names(before)(), await pins(before)()], [0, 0])
await undo(now)
await check('the new page undoes: the old one has both again', async () => [await names(before)(), await pins(before)()], [1, 1])
await check('under the same id', frames, [hero.id])
await remove(before)
await check('the old page deletes: the new one has nothing', async () => [await names(now)(), await pins(now)()], [0, 0])
await undo(before)
await check('the old page undoes: one frame', async () => (await frames()).length, 1)
await check('under a new id, as before the update', async () => (await frames())[0] === hero.id, false)
await check('without its comments, on both pages', async () => [await pins(now)(), await pins(before)()], [0, 0])
console.log(bad ? `${bad} to look at` : 'all right')
await browser.close()
await server.close()
process.exit(bad ? 1 : 0)
OLDPAGE
node_modules/.bin/tsx .playwright-mcp/DIA-135/old.mts
FIN_DU_MORCEAU
echo "######## 5. A page opened before the update"
demarrer
( time timeout 1200 bash trial/2-a-page-opened-before-the-update.sh ) 2>&1 | tee trial-out/2-a-page-opened-before-the-update.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/2-a-page-opened-before-the-update.log
arreter
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
