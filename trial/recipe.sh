set +e
mkdir -p trial-out
bun install --frozen-lockfile
export CHROME_PATH="${CHROME_PATH:-$(./node_modules/.bin/browsers install "chrome@$(cat .chrome-version)" --path "$HOME/.cache/doop-chrome" | sed 's/^[^ ]* //' | tail -1)}"
"$CHROME_PATH" --version

export DEMO_API_PORT=4583
export DEMO_WEB_PORT=4483

demarrer() {
  set -a
export DEMO_API_PORT=4583 DEMO_WEB_PORT=4483
node_modules/.bin/tsx scripts/seed-demo.ts > /tmp/dia95menus-demo.log 2>&1 &
DEMO_PID=$!
for i in $(seq 1 60); do grep -q 'demo ready' /tmp/dia95menus-demo.log && break; sleep 2; done; tail -1 /tmp/dia95menus-demo.log

  set +a
}
arreter() { pkill -f seed-demo; sleep 1; pkill -9 -f 'seed-demo|vite|server/index' ; sleep 1; }
cat > trial/1-write-the-script-and-run-it.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-95-menus
cat > .playwright-mcp/DIA-95-menus/check.mts <<'CHECK'
/* Throwaway. The menus of DIA-95 under the strip of the desktop app, on the demo: real pages,
   real keys, a real pointer. Demo data only. */
import { existsSync } from 'node:fs'
import puppeteer, { type Page } from 'puppeteer-core'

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
const call = (page: Page, method: string, url: string, data?: object): Promise<Any> =>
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

const page = await (await browser.createBrowserContext()).newPage()
page.setDefaultTimeout(8000)
await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
await page.goto(WEB)
await call(page, 'POST', '/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' })


/* the app in its shell, in a plain browser: the strip of tabs shows as in the desktop app. The
   demo has no connection to a provider, so the page is told of two; the rest is the real server */
const provider = (id: string, name: string, models: string[]) => ({
  ...{ provider: id, name, model: models[0]!.toLowerCase().replaceAll(' ', '-') },
  models: models.map((model) => ({ id: model.toLowerCase().replaceAll(' ', '-'), name: model, blurb: '' })),
})
const claude = ['Claude Opus 5.6', 'Claude Sonnet 5.6', 'Claude Haiku 5.5', 'Claude Fable 5.2']
const RUNNERS = {
  default: 'anthropic-key',
  favorites: claude.map((name) => ({ provider: 'anthropic-key', model: name.toLowerCase().replaceAll(' ', '-'), name, connection: 'Claude API', available: true })),
  runners: [provider('anthropic-key', 'Claude API', claude), provider('openai-key', 'OpenAI API', ['GPT-6.3 Astra', 'GPT-6.3 Terra', 'GPT-6.3 Luna', 'GPT-6.2 Astra', 'GPT-6.2 Terra', 'GPT-6.2 Luna'])],
}
await page.evaluateOnNewDocument((runners) => {
  if (!sessionStorage.getItem('plain')) Object.assign(window, { __DOOP_DESKTOP__: '0.2.0', __DOOP_DESKTOP_PLATFORM__: 'macos' })
  const send = window.fetch
  window.fetch = async (input, init) => {
    const { pathname } = new URL(input instanceof Request ? input.url : String(input), location.href)
    if (pathname === '/api/agent-runners') return Response.json(runners)
    const answer = await send(input, init)
    if (pathname !== '/api/me' || !sessionStorage.getItem('borrowed')) return answer
    return Response.json({ ...(await answer.json()), impersonating: { byName: 'Ann' } })
  }
}, RUNNERS)

const [LINE, MENU, MODELS] = ['[data-ask-beside]', '[data-model-menu]', '[data-model-list]']
interface Box { left: number; top: number; right: number; bottom: number }
const boxOf = (selector: string): Promise<Box> =>
  page.$eval(selector, (el) => { const b = el.getBoundingClientRect(); return { left: b.left, top: b.top, right: b.right, bottom: b.bottom } })
async function open(canvas: string, width: number, height: number) {
  await page.setViewport({ width, height })
  await page.evaluate(() => {
    localStorage.setItem('doop-locale', 'en')
    localStorage.setItem('doop-theme', 'light')
    localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  })
  await page.goto(`${WEB}/c/${canvas}`)
  await page.waitForSelector('[data-frame-surface]', { timeout: 30_000 })
  await wait(1200)
}
/** Two fingers on the canvas, beside where the menus open. */
async function pan(deltaX: number, deltaY: number) {
  await page.mouse.wheel({ deltaX, deltaY })
  await wait(60)
}
async function bring(left: number, top: number) {
  await page.mouse.move(340, Math.min(500, page.viewport()!.height - 100))
  const now = await boxOf('[data-frame-surface]')
  await pan(Math.round(now.left - left), Math.round(now.top - top))
}
async function openLine() {
  await page.click('[data-frame-title]')
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press('/')
  await page.waitForSelector(`${LINE}[data-side]:not(.opacity-0)`)
  await wait(400)
}
async function openMenu() {
  await page.click(`${LINE} [data-model-chip]`)
  await page.waitForSelector(`${MENU} [data-provider="openai-key"]`)
  await wait(400)
}
async function openModels() {
  await page.click(`${MENU} [data-provider="openai-key"] [data-cell="main"]`)
  await page.waitForSelector(MODELS)
  await wait(400)
}

const frame = { name: 'Chip', x: 0, y: 0, width: 300, height: 60, html: '<body style="margin:0;font:20px/60px sans-serif">Chip</body>' }
const canvas = (await call(page, 'POST', '/api/canvases', { name: 'Under the strip' })).id as string
await call(page, 'POST', `/api/canvases/${canvas}/frames`, frame)
const whole = async (selector: string, top: number, height: number) => {
  const box = await boxOf(selector)
  return box.top >= top - 0.5 && box.bottom <= height - 12 + 0.5 && box.left >= 0
}
const gap = async () => {
  const [line, menu] = [await boxOf(LINE), await boxOf(MENU)]
  return Math.round(menu.top > line.top ? menu.top - line.bottom : line.top - menu.bottom)
}

/* 1 and 2: whole under the strip */
for (const [width, height] of [[1440, 900], [1100, 700], [901, 640]] as const) {
  await open(canvas, width, height)
  if (width === 1440) await check('1. the strip of tabs is there, 40px', async () => (await boxOf('[data-tauri-drag-region]')).bottom, 40)
  await bring(420, 300)
  await openLine()
  for (const [place, top] of [['top', 110], ['middle', height / 2 - 100], ['foot', height - 250]] as const) {
    await bring(310, Math.round(top))
    await openMenu()
    await check(`2. ${width} x ${height}, the line at the ${place}: the menu is whole under the strip`, () => whole(MENU, 52, height), true)
    await check(`2. ${width} x ${height}, the line at the ${place}: 8px from the line, give or take one`, async () => Math.abs((await gap()) - 8) <= 1, true)
    await openModels()
    await check(`2. ${width} x ${height}, the line at the ${place}: its list of models is whole`, () => whole(MODELS, 52, height), true)
    await page.keyboard.press('Escape')
    await page.waitForSelector(MODELS, { hidden: true })
    await page.keyboard.press('Escape')
    await page.waitForSelector(MENU, { hidden: true })
  }
}
/* 1: the menu of a right click, low in a short window; the same under the banner, then with no strip */
for (const [name, key, strip] of [['the tabs', '', 40], ['the banner of a borrowed session', 'borrowed', 40], ['nothing', 'plain', 0]] as const) {
  if (key) await page.evaluate((key) => { sessionStorage.clear(); sessionStorage.setItem(key, '1') }, key)
  await open(canvas, 1100, 300)
  await bring(420, 140)
  await page.click('[data-frame-title]', { button: 'right' })
  await page.waitForSelector('[data-slot="context-menu-content"]')
  await wait(400)
  if (!strip) await check('1. with neither, the menu of a right click has no height of its own, as before', () => page.$eval('[data-slot="context-menu-content"]', (el) => [getComputedStyle(el).maxHeight, getComputedStyle(el).overflowY]), ['none', 'visible'])
  else await check(`1. under ${name}, a right click: the menu is whole, 8px from it`, async () => {
    const box = await boxOf('[data-slot="context-menu-content"]')
    return [Math.round(box.top) - strip, box.bottom <= 292]
  }, [8, true])
  await page.keyboard.press('Escape')
}
await page.evaluate(() => sessionStorage.clear())

/* 3: after each paint, while something moves */
async function whileMoving(move: () => Promise<void>) {
  await page.evaluate((LINE, MENU, MODELS) => {
    const box = (selector: string) => document.querySelector(selector)?.getBoundingClientRect()
    const recorder = { seen: [] as number[][], on: true }
    Object.assign(window, { recorder })
    const painted = new MessageChannel()
    painted.port1.onmessage = () => {
      const [line, menu, models, row, chip] = [box(LINE), box(MENU), box(MODELS), box(`${MENU} [data-provider="openai-key"]`), box(`${LINE} [data-model-chip]`)]
      if (line && menu && models && row) recorder.seen.push([menu.top > line.top ? menu.top - line.bottom : line.top - menu.bottom, models.top - row.top, chip!.right - menu.right, Math.hypot(line.top, line.left)])
      if (recorder.on) requestAnimationFrame(() => painted.port2.postMessage(null))
    }
    painted.port2.postMessage(null)
  }, LINE, MENU, MODELS)
  await move()
  await wait(100)
  const seen = await page.evaluate(() => { const r = (window as any).recorder; r.on = false; return r.seen as number[][] })
  const far = (at: number, from: number) => Math.max(...seen.map((one) => Math.abs(one[at]! - from)))
  const lines = seen.map((one) => one[3]!)
  console.log(`    ${seen.length} paints, the line moved ${Math.round(Math.max(...lines) - Math.min(...lines))}px, the menu at most ${far(0, 8).toFixed(1)}px from its 8, ${far(2, 0).toFixed(1)}px from its button's right end, the list ${far(1, seen[0]![1]!).toFixed(1)}px from its row`)
  return [Math.max(...lines) - Math.min(...lines) > 10, far(0, 8) <= 1 && far(2, 0) <= 1, far(1, seen[0]![1]!) <= 1]
}
await open(canvas, 1440, 900)
await bring(420, 300)
await openLine()
await openMenu()
await openModels()
await page.mouse.move(340, 500)
const once = async (what: string, move: () => Promise<void>) => { const got = await whileMoving(move); await check(what, async () => got, [true, true, true]) }
await once('3. a pan of twenty steps: 8px from the line at each paint, the list beside its row', async () => { for (let i = 0; i < 20; i++) await pan(5, 9) })
await page.keyboard.down('Control')
await once('3. a zoom', async () => { for (let i = 0; i < 10; i++) await pan(0, -4) })
await page.keyboard.up('Control')
/* above the bar, where the size of the window and the columns move the line */
await pan(0, 3000)
await once('3. the size of the window', async () => { for (let i = 1; i <= 8; i++) { await page.setViewport({ width: 1440, height: 900 - i * 15 }); await wait(60) } })
await page.setViewport({ width: 1440, height: 900 })
const edge = await boxOf('[data-layers-panel] [role="separator"]')
await page.mouse.move((edge.left + edge.right) / 2, 300)
await page.mouse.down()
/* a busy machine paints little here: that the line moved is read at the end of the way out, not from the paints */
const before = (await boxOf(LINE)).left
let after = before
const dragged = await whileMoving(async () => {
  for (const by of [15, 30, 45, 60, 75, 90, 75, 60, 45, 30, 15, 0]) {
    await page.mouse.move((edge.left + edge.right) / 2 + by, 300)
    await wait(40)
    if (by === 90) after = (await boxOf(LINE)).left
  }
})
await check('3. the edge of the left column, while it is dragged: the line moved, 8px from it, the list beside its row', async () => [after - before > 10, ...dragged.slice(1)], [true, true, true])
await page.mouse.up()
await check('3. once it is let go, the line and its menus are closed and nothing is left', async () => (await page.$$(`${LINE}, ${MENU}, ${MODELS}`)).length, 0)

await open(canvas, 1440, 900)
await bring(420, 300)
await openLine()
await openMenu()
await page.mouse.move(340, 500)
await pan(0, 3000)
await check('3. the thing out of view: the line is above the bar and the menu 8px from it', async () => [await page.$eval(LINE, (el) => el.getAttribute('data-side')), Math.abs((await gap()) - 8) <= 1], ['bar', true])

/* 3: the window changes size with the menu and the list open: in one step, there and back, then lower and lower.
   A page that hangs is said to in five seconds, and the script ends there */
async function resize(width: number, height: number) {
  const alive = await Promise.race([
    page.setViewport({ width, height }).then(() => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true)))))),
    wait(5000).then(() => false),
  ]).catch(() => false)
  if (alive) return
  console.log(`NO  3. the page answers at ${width} x ${height}: it hangs`)
  browser.process()?.kill('SIGKILL')
  process.exit(1)
}
async function openAll() {
  await open(canvas, 1440, 900)
  await bring(420, 300)
  await openLine()
  await openMenu()
  await openModels()
  await page.mouse.move(340, 500)
}
const both = async (width: number, height: number) =>
  [await whole(MENU, 52, height), await whole(MODELS, 52, height), (await boxOf(MODELS)).right <= width - 12]
for (const width of [1000, 1100, 1140]) {
  await openAll()
  await page.$eval(MODELS, (list) => {
    const flips = { count: 0 }
    Object.assign(window, { flips })
    new MutationObserver((all) => (flips.count += all.length)).observe(list, { attributeFilter: ['data-side'] })
  })
  for (const [wide, high] of [[width, 700], [1440, 900]] as const) {
    await resize(wide, high)
    await check(`3. in one step to ${wide} x ${high}${wide === 1440 ? `, back from ${width}` : ''}: the menu and its list are whole`, () => both(wide, high), [true, true, true])
  }
  await check(`3. ${width} x 700 and back: the list changed side twice at most`, () => page.evaluate(() => (window as any).flips.count <= 2), true)
}
await openAll()
for (const height of [700, 600, 520, 500, 480, 500, 520, 600, 700, 900]) {
  await resize(1440, height)
  await check(`3. 1440 x ${height}, in steps: the menu and its list are whole`, () => both(1440, height), [true, true, true])
  await check(`3. 1440 x ${height}: the foot of the list can be reached`, () => page.$eval(MODELS, (list) => {
    for (const el of [list, ...list.querySelectorAll('[data-menu-scroll]')]) el.scrollTop = el.scrollHeight
    const rows = [...list.querySelectorAll('[data-row]')]
    return rows.at(-1)!.getBoundingClientRect().bottom <= list.getBoundingClientRect().bottom
  }), true)
}
await page.keyboard.press('Escape')
await page.waitForSelector(MODELS, { hidden: true })

/* 4: what did not change */
await page.keyboard.press('Escape')
await check('4. Esc closes the menu alone', async () => [!!(await page.$(MENU)), !!(await page.$(LINE))], [false, true])
await openMenu()
await page.keyboard.press('ArrowDown')
await check('4. the arrows walk its rows', () => page.evaluate((menu) => !!document.activeElement?.closest(`${menu} [data-row]`), MENU), true)
await page.keyboard.press('Escape')
await page.waitForSelector(MENU, { hidden: true })
await page.keyboard.press('Escape')
await check('4. the next Esc closes the line', async () => !!(await page.$(LINE)), false)

console.log(bad ? `${bad} wrong` : 'all right')
await browser.close()
process.exit(bad ? 1 : 0)
CHECK
node_modules/.bin/tsx .playwright-mcp/DIA-95-menus/check.mts
kill $DEMO_PID; wait $DEMO_PID 2>/dev/null; true
FIN_DU_MORCEAU
echo "######## 4. Write the script and run it"
demarrer
( time timeout 1200 bash trial/1-write-the-script-and-run-it.sh ) 2>&1 | tee trial-out/1-write-the-script-and-run-it.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-write-the-script-and-run-it.log
arreter
cat > trial/2-the-pictures.sh <<'FIN_DU_MORCEAU'
cat > .playwright-mcp/DIA-95-menus/pictures.mts <<'PICTURES'
/* Throwaway. The two pictures of the pull request, on a fresh demo. Demo data only. */
import { existsSync } from 'node:fs'
import puppeteer, { type Page } from 'puppeteer-core'

const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const CHROME = process.env.CHROME_PATH
if (!CHROME || !existsSync(CHROME)) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
type Any = Record<string, any>

const call = (page: Page, method: string, url: string, data?: object): Promise<Any> =>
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

const page = await (await browser.createBrowserContext()).newPage()
page.setDefaultTimeout(8000)
await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
await page.goto(WEB)
await call(page, 'POST', '/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' })


/* the app in its shell, in a plain browser: the strip of tabs shows as in the desktop app. The
   demo has no connection to a provider, so the page is told of two; the rest is the real server */
const provider = (id: string, name: string, models: string[]) => ({
  ...{ provider: id, name, model: models[0]!.toLowerCase().replaceAll(' ', '-') },
  models: models.map((model) => ({ id: model.toLowerCase().replaceAll(' ', '-'), name: model, blurb: '' })),
})
const claude = ['Claude Opus 5.6', 'Claude Sonnet 5.6', 'Claude Haiku 5.5', 'Claude Fable 5.2']
const RUNNERS = {
  default: 'anthropic-key',
  favorites: claude.map((name) => ({ provider: 'anthropic-key', model: name.toLowerCase().replaceAll(' ', '-'), name, connection: 'Claude API', available: true })),
  runners: [provider('anthropic-key', 'Claude API', claude), provider('openai-key', 'OpenAI API', ['GPT-6.3 Astra', 'GPT-6.3 Terra', 'GPT-6.3 Luna', 'GPT-6.2 Astra', 'GPT-6.2 Terra', 'GPT-6.2 Luna'])],
}
await page.evaluateOnNewDocument((runners) => {
  if (!sessionStorage.getItem('plain')) Object.assign(window, { __DOOP_DESKTOP__: '0.2.0', __DOOP_DESKTOP_PLATFORM__: 'macos' })
  const send = window.fetch
  window.fetch = async (input, init) => {
    const { pathname } = new URL(input instanceof Request ? input.url : String(input), location.href)
    if (pathname === '/api/agent-runners') return Response.json(runners)
    const answer = await send(input, init)
    if (pathname !== '/api/me' || !sessionStorage.getItem('borrowed')) return answer
    return Response.json({ ...(await answer.json()), impersonating: { byName: 'Ann' } })
  }
}, RUNNERS)

const [LINE, MENU, MODELS] = ['[data-ask-beside]', '[data-model-menu]', '[data-model-list]']
interface Box { left: number; top: number; right: number; bottom: number }
const boxOf = (selector: string): Promise<Box> =>
  page.$eval(selector, (el) => { const b = el.getBoundingClientRect(); return { left: b.left, top: b.top, right: b.right, bottom: b.bottom } })
async function open(canvas: string, width: number, height: number) {
  await page.setViewport({ width, height })
  await page.evaluate(() => {
    localStorage.setItem('doop-locale', 'en')
    localStorage.setItem('doop-theme', 'light')
    localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  })
  await page.goto(`${WEB}/c/${canvas}`)
  await page.waitForSelector('[data-frame-surface]', { timeout: 30_000 })
  await wait(1200)
}
/** Two fingers on the canvas, beside where the menus open. */
async function pan(deltaX: number, deltaY: number) {
  await page.mouse.wheel({ deltaX, deltaY })
  await wait(60)
}
async function bring(left: number, top: number) {
  await page.mouse.move(340, 500)
  const now = await boxOf('[data-frame-surface]')
  await pan(Math.round(now.left - left), Math.round(now.top - top))
}
async function openLine() {
  await page.click('[data-frame-title]')
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press('/')
  await page.waitForSelector(`${LINE}[data-side]:not(.opacity-0)`)
  await wait(400)
}
async function openMenu() {
  await page.click(`${LINE} [data-model-chip]`)
  await page.waitForSelector(`${MENU} [data-provider="openai-key"]`)
  await wait(400)
}
async function openModels() {
  await page.click(`${MENU} [data-provider="openai-key"] [data-cell="main"]`)
  await page.waitForSelector(MODELS)
  await wait(400)
}

const OUT = '.playwright-mcp/DIA-95-menus'
const all = (await page.evaluate(() => fetch('/api/canvases').then((r) => r.json()))) as Any[]
const demo = (await call(page, 'GET', `/api/canvases/${all.find((c) => c.name.startsWith('Fieldnote — Web'))!.id}`)) as Any
const pricing = (demo.frames as Any[]).find((f) => f.name === 'Pricing')!
const { id } = await call(page, 'POST', '/api/canvases', { name: 'Fieldnote pricing' })
await call(page, 'POST', `/api/canvases/${id}/frames`, { name: 'Pricing', x: 0, y: 0, width: 1440, height: 900, html: pricing.html })
await open(id, 1440, 900)
/* low on the page: the line is above the frame, and its menu above the line, under the strip */
await page.mouse.move(340, 500)
await bring(420, 540)
await openLine()
await openMenu()
await openModels()
await page.mouse.move(340, 500)
await wait(300)
await page.screenshot({ path: `${OUT}/1440-strip-menu-light.png` })
for (let i = 0; i < 10; i++) await pan(-6, -8)
await wait(300)
await page.screenshot({ path: `${OUT}/1440-strip-menu-after-pan-light.png` })
for (const selector of [LINE, MENU, MODELS]) console.log(selector, JSON.stringify(await boxOf(selector)))
await browser.close()
PICTURES
node_modules/.bin/tsx .playwright-mcp/DIA-95-menus/pictures.mts
kill $DEMO_PID; wait $DEMO_PID 2>/dev/null; true
FIN_DU_MORCEAU
echo "######## 5. The pictures"
demarrer
( time timeout 1200 bash trial/2-the-pictures.sh ) 2>&1 | tee trial-out/2-the-pictures.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/2-the-pictures.log
arreter
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
