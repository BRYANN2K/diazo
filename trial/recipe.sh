set +e
mkdir -p trial-out
bun install --frozen-lockfile
export CHROME_PATH="${CHROME_PATH:-$(./node_modules/.bin/browsers install "chrome@$(cat .chrome-version)" --path "$HOME/.cache/doop-chrome" | sed 's/^[^ ]* //' | tail -1)}"
"$CHROME_PATH" --version

export DEMO_API_PORT=4499
export DEMO_WEB_PORT=4399

demarrer() {
  set -a
export DEMO_API_PORT=4499 DEMO_WEB_PORT=4399
node_modules/.bin/tsx scripts/seed-demo.ts > /tmp/dia128-check.log 2>&1 &
DEMO_PID=$!
for i in $(seq 1 60); do grep -q 'demo ready' /tmp/dia128-check.log && break; sleep 2; done; tail -1 /tmp/dia128-check.log

  set +a
}
arreter() { pkill -f seed-demo; sleep 1; pkill -9 -f 'seed-demo|vite|server/index' ; sleep 1; }
cat > trial/1-write-the-script-and-run-it.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-128
cat > .playwright-mcp/DIA-128/check.mts <<'CHECK'
/* Throwaway. The second place of each row of the bar's "…", on the demo: real pages, real
   keys, the real server. Demo data only. */
import { existsSync } from 'node:fs'
import puppeteer, { type KeyInput, type Page } from 'puppeteer-core'

const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const CHROME = process.env.CHROME_PATH
if (!CHROME || !existsSync(CHROME)) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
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
const call = (page: Page, method: string, url: string, data?: object): Promise<any> =>
  page.evaluate(
    async (m, u, d) => {
      const res = await fetch(u, { method: m, headers: { 'content-type': 'application/json' }, ...(d ? { body: JSON.stringify(d) } : {}) })
      if (!res.ok) throw new Error(`${m} ${u}: ${res.status}`)
      return res.json()
    },
    method,
    url,
    data,
  )
/* no microphone here: what stands for the browser's own */
const ear = (page: Page) =>
  page.evaluateOnNewDocument(() => {
    class Ear {
      onresult: any = null
      onend: any = null
      onerror: any = null
      start() { Object.assign(window, { ear: this, last: this }) }
      stop() { Object.assign(window, { ear: null }); this.onend?.() }
      abort() { Object.assign(window, { ear: null }) }
    }
    Object.assign(window, { SpeechRecognition: Ear, webkitSpeechRecognition: Ear })
  })
async function person(sign?: (page: Page) => Promise<unknown>) {
  const page = await (await browser.createBrowserContext()).newPage()
  page.setDefaultTimeout(8000)
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await ear(page)
  await page.evaluateOnNewDocument(() => {
    const clip = { refused: false, copied: '' }
    Object.assign(window, { clip })
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: (text: string) => (clip.refused ? Promise.reject(new Error('refused')) : Promise.resolve(void (clip.copied = text))) } })
  })
  await page.setViewport({ width: 1440, height: 900 })
  await page.goto(WEB)
  await page.evaluate(() => {
    localStorage.setItem('doop-locale', 'en')
    localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  })
  await sign?.(page)
  return page
}
const open = async (page: Page, query = '') => {
  await page.goto(`${WEB}/c/${id}${query}`)
  await page.waitForSelector('[data-frame-title]')
  await wait(1000)
}
const COLUMN = '[data-right-column]'
const MORE = '[data-column-menu]'
const BAR = '[data-editor-more]'
const MAIN = '[data-canvas-title] [aria-haspopup="menu"]'
const ZOOM = '[aria-label="Zoom level"][aria-haspopup="menu"]'
const MENU = '[role="menu"]'
const FIELD = `${COLUMN} [data-ask-field] textarea`
const MIC = '[data-ask-mic]'
const row = (words: string) => `::-p-xpath(//*[starts-with(@role,"menuitem")][contains(normalize-space(.),"${words}")])`
const press = async (page: Page, ...keys: KeyInput[]) => {
  for (const key of keys) await page.keyboard.press(key)
  await wait(100)
}
const chord = async (page: Page, held: KeyInput, key: KeyInput) => {
  await page.keyboard.down(held)
  await page.keyboard.press(key)
  await page.keyboard.up(held)
  await wait(100)
}
const menu = async (page: Page, trigger: string) => {
  await page.locator(trigger).click()
  await page.waitForSelector(MENU)
}
const gone = (page: Page, what = MENU) => page.waitForSelector(what, { hidden: true })
const choose = async (page: Page, trigger: string, words: string) => {
  await menu(page, trigger)
  await page.locator(row(words)).click()
  await gone(page)
}
const closeMenus = async (page: Page) => {
  for (let left = 3; left && (await page.$(MENU)); left--) await press(page, 'Escape')
  await gone(page)
}
const rows = (page: Page) => () => page.$$eval(`${MENU} [role^="menuitem"]`, (all) => all.map((el) => el.textContent))
const view = (page: Page) => () => page.$$eval(`${COLUMN} [data-ask-view]`, (all) => all.filter((el) => el.checkVisibility()).map((el) => el.getAttribute('data-ask-view')).join())
const inside = (page: Page) => () => page.evaluate(() => !!document.activeElement?.closest('[data-right-column]'))
const picked = (page: Page) => () => page.$$eval('[data-layers-panel] [role="treeitem"][aria-selected="true"]', (all) => all.length)
const notice = (page: Page, words: string) => () => page.evaluate((words) => document.body.innerText.includes(words), words)
const there = (page: Page, what: string) => async () => !!(await page.$(what))
const main = async (page: Page, name: string) => {
  await menu(page, MAIN)
  await page.focus(row(name))
  await press(page, 'ArrowRight')
  await page.waitForFunction(() => document.querySelectorAll('[role="menu"]').length === 2)
}
const tick = async (page: Page, name: string) => {
  const found = await page.$(row(name))
  return found ? found.evaluate((el) => el.getAttribute('aria-checked')) : 'not there'
}
const wide = async (page: Page, width: number) => { await page.setViewport({ width, height: 900 }); await wait(400) }

const maya = await person((page) =>
  call(page, 'POST', '/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' }),
)
const id = (await call(maya, 'GET', '/api/canvases')).find((c: { name: string }) => c.name.startsWith('Fieldnote — Web')).id
await call(maya, 'PATCH', `/api/canvases/${id}`, { linkAccess: 'comment' })
const link = (name: string) => call(maya, 'POST', `/api/canvases/${id}/repo`, { linkId: crypto.randomUUID(), name, deviceId: crypto.randomUUID() })
await link('field-site')
const FIRST = ['Memory', 'Usage', 'Everything that happened', 'Connect an agent']
const COPIES = ['Copy the canvas link', `Copy the canvas ID${id}`]

console.log('1, 2. The "…" of the left column')
await open(maya)
await menu(maya, MORE)
await check('1. an editor has', rows(maya), [...FIRST, 'Linked folder field-site', ...COPIES])
await check('1. in three groups', () => maya.$$eval(`${MENU} [role="separator"]`, (all) => all.length), 2)
await closeMenus(maya)
await check('1. Esc gives the keyboard back to it', () => maya.evaluate(() => !!document.activeElement?.matches('[data-column-menu]')), true)
await maya.click('[data-frame-name]')
for (const [words, opens] of [['Memory', 'memory'], ['Usage', 'usage'], ['Everything', 'activity'], ['field-site', 'memory']] as const) {
  await maya.focus(MORE)
  await press(maya, 'Enter')
  await maya.focus(row(words))
  await press(maya, 'Enter')
  await check(`1. ${words}, with the keys, opens`, view(maya), opens)
  await check(`1. ${words}, and has the keyboard`, inside(maya), true)
  await check(`1. ${words}, the frame stays picked`, picked(maya), 1)
}
for (const [words, opens] of [['Memory', 'memory'], ['Usage', 'usage'], ['Everything', 'activity']] as const) {
  await choose(maya, MORE, words)
  await check(`1. ${words}, with the pointer, opens`, view(maya), opens)
}
await choose(maya, MORE, 'Connect an agent')
await check('1. Connect an agent opens its window', there(maya, '[role="dialog"]'), true)
await press(maya, 'Escape')
await gone(maya, '[role="dialog"]')
const copied = () => maya.evaluate(() => (window as any).clip.copied)
await choose(maya, MORE, 'Copy the canvas link')
await check('1. the link is copied', copied, `${WEB}/c/${id}`)
await choose(maya, MORE, 'Copy the canvas ID')
await check('2. the ID is copied', copied, id)
await check('2. and said', notice(maya, 'Canvas id copied'), true)
await maya.evaluate(() => { (window as any).clip.refused = true })
await choose(maya, MORE, 'Copy the canvas ID')
await check('2. a clipboard that refuses says so', notice(maya, 'Could not copy'), true)
await call(maya, 'DELETE', `/api/canvases/${id}/repo`)
await open(maya)
await menu(maya, MORE)
await check('2. no folder, no row', rows(maya), [...FIRST, ...COPIES])
await closeMenus(maya)
await maya.click('[data-column-toggle]')
await check('1. a folded column has none', there(maya, MORE), false)
await maya.click('[data-column-toggle]')

const lou = await person((page) =>
  call(page, 'POST', '/api/auth/sign-up/email', { name: 'Lou', email: `lou-${Date.now()}@fieldnote.example`, password: 'fieldnote-demo-only' }),
)
const guest = await person()
const reader = async (what: string) => {
  await open(lou)
  await menu(lou, MORE)
  await check(`1. ${what} has`, rows(lou), ['Conversation', ...COPIES])
  await lou.locator(row('Conversation')).click()
  await check(`1. ${what}, it opens the conversation`, () => lou.$eval(COLUMN, (el) => el.getAttribute('data-right-column')), 'agent')
  await check(`3. ${what} has no microphone`, there(lou, MIC), false)
}
await reader('who can comment')
await call(maya, 'PATCH', `/api/canvases/${id}`, { linkAccess: 'view' })
await reader('who can only look')
await open(guest)
await menu(guest, MORE)
await check('1. a guest has', rows(guest), COPIES)
await check('1. and no line at the top', () => guest.$$eval(`${MENU} [role="separator"]`, (all) => all.length), 0)
await closeMenus(guest)

console.log('3. The microphone')
const listens = () => maya.evaluate(() => !!(window as any).ear)
const hear = (words: string) => maya.evaluate((transcript) => { (window as any).last.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript }], { isFinal: true })] }) }, words)
const value = () => maya.$eval(FIELD, (el) => (el as HTMLTextAreaElement).value)
const lit = () => maya.$$eval(`[data-talk], ${MIC}`, (all) => all.map((el) => el.getAttribute('aria-pressed')).join())
const said = () => maya.$eval('[data-dictation-status]', (el) => el.textContent)
const agent = async () => { await chord(maya, 'Meta', '/'); await maya.waitForSelector(MIC, { visible: true }) }
await agent()
await maya.keyboard.type('Please')
await maya.click(MIC)
await check('3. it listens', listens, true)
await check('3. Talk is lit with it', lit, 'true,true')
await check('3. a screen reader hears', said, 'Listening')
await hear('make it')
await maya.keyboard.type(' now')
await hear('make it blue')
await check('3. after what is there, with what one types', value, 'Please make it blue now')
await maya.click('[data-talk]')
await check('3. Talk stops it', listens, false)
await check('3. and it is said', said, 'Dictation is off')
const LEAVE: [string, () => Promise<unknown>, () => Promise<unknown>][] = [
  ['the tab Settings', () => maya.click(`${COLUMN} [role="tab"][id$="-trigger-settings"]`), agent],
  ['Comments', () => maya.click('[data-head-comments]'), agent],
  ['Memory', () => choose(maya, MORE, 'Memory'), agent],
  ['Usage', () => choose(maya, MORE, 'Usage'), agent],
  ['Runs', () => maya.click(`${COLUMN} [data-ask-runs]`), agent],
  ['the activity', () => choose(maya, MORE, 'Everything'), agent],
  ['the column folded', () => maya.click('[data-right-toggle]'), agent],
  ['⌘.', () => maya.evaluate(() => (document.activeElement as HTMLElement).blur()).then(() => chord(maya, 'Meta', '.')), () => chord(maya, 'Meta', '.')],
  ['a window of 900px', () => wide(maya, 900), () => wide(maya, 1440)],
]
for (const [place, leave, back] of LEAVE) {
  await maya.locator(MIC).click()
  await wait(100)
  const on = await listens()
  await leave()
  await check(`3. it stops with ${place}`, async () => [on, await listens()], [true, false])
  await back()
  await maya.waitForSelector(MIC, { visible: true })
}
await check('3. and what was said stays', value, 'Please make it blue now')
await maya.click(MIC)
await hear('and wide')
await maya.focus(FIELD)
await press(maya, 'Enter')
await check('3. Send empties the field', value, '')
await check('3. and stops it', listens, false)
await hear('and wide again')
await wait(300)
await check('3. a late word goes nowhere', value, '')

console.log('4, 6. The main menu and the palette')
await maya.evaluate(() => (document.activeElement as HTMLElement).blur())
await press(maya, 'Escape')
await main(maya, 'File')
await maya.focus(row('Show version history'))
await check('6. it says why it is off, to the keyboard', () => maya.$eval('[role="tooltip"]', (el) => el.textContent), 'Select one frame to see its versions')
await press(maya, 'Enter')
await check('6. and does nothing', there(maya, '[role="dialog"]'), false)
await closeMenus(maya)
for (const name of ['Prototype mode', 'Motion']) {
  await main(maya, 'View')
  await check(`4. ${name} is in View`, () => tick(maya, name), 'false')
  await maya.locator(row(name)).click()
  await gone(maya)
  await main(maya, 'View')
  await check(`4. ${name} is ticked once on`, () => tick(maya, name), 'true')
  await maya.locator(row(name)).click()
  await gone(maya)
}
const palette = (page: Page, words: string) => async () => {
  await chord(page, 'Meta', 'k')
  await page.waitForSelector('[cmdk-input]')
  await page.keyboard.type(words)
  await wait(150)
  const found = await page.$$eval('[cmdk-item]:not([data-value^="ask "])', (all, words) => all.some((el) => el.textContent!.includes(words)), words)
  await press(page, 'Escape')
  await gone(page, '[cmdk-input]')
  return found
}
for (const name of ['Prototype mode', 'Motion']) await check(`4. ${name} is in the palette`, palette(maya, name), true)
await main(guest, 'View')
await check('4. a guest has Prototype mode', () => tick(guest, 'Prototype mode'), 'false')
await check('4. a guest has no Motion', () => tick(guest, 'Motion'), 'not there')
await closeMenus(guest)

console.log('5. The Zoom tool')
const level = () => maya.$eval('[aria-label="Zoom level"]', (el) => parseInt(el.textContent!, 10))
await choose(maya, ZOOM, 'Zoom tool')
const at = await level()
await maya.mouse.click(700, 500)
await check('5. the next click zooms', async () => (await level()) > at, true)
await menu(maya, ZOOM)
await check('5. it is ticked, with its key', async () => [await tick(maya, 'Zoom tool'), await maya.$eval(row('Zoom tool'), (el) => el.textContent)], ['true', 'Zoom toolZ'])
await maya.locator(row('Zoom tool')).click()
await gone(maya)
await check('5. chosen again, Select', () => maya.$eval('[data-tool="select"]', (el) => el.getAttribute('aria-pressed')), 'true')
await main(guest, 'File')
await closeMenus(guest)
await menu(guest, ZOOM)
await check('5. a guest has it', () => tick(guest, 'Zoom tool'), 'false')
await closeMenus(guest)

console.log('The keys of an open menu')
await maya.click('[data-row-key]')
const which = () => maya.$eval('[data-layers-panel] [role="treeitem"][aria-selected="true"]', (el) => el.getAttribute('data-row-key'))
const one = await which()
for (const [name, trigger] of [['"…" of the column', MORE], ['"…" of the bar', BAR], ['main menu', MAIN], ['zoom', ZOOM]] as const) {
  await menu(maya, trigger)
  await press(maya, 'ArrowDown', 'End', 'Home', 'End')
  await check(`${name}: End and Home stay in it`, which, one)
  await closeMenus(maya)
  if (!(await picked(maya)())) await maya.click(`[data-row-key="${one}"]`)
}

console.log('7. At 900px')
await maya.evaluate(() => (document.activeElement as HTMLElement).blur())
await press(maya, 'Escape')
await wide(maya, 900)
await main(maya, 'View')
await check('7. no Prototype mode in View', () => tick(maya, 'Prototype mode'), 'not there')
await check('7. no Motion in View', () => tick(maya, 'Motion'), 'not there')
await closeMenus(maya)
await check('7. nor in the palette', async () => [await palette(maya, 'Prototype mode')(), await palette(maya, 'Motion')()], [false, false])
await menu(maya, ZOOM)
await check('7. no Zoom tool in the zoom', () => tick(maya, 'Zoom tool'), 'not there')
await closeMenus(maya)
await press(maya, 'l')
await maya.waitForSelector('[data-layers-panel]')
await check('7. no "…" in the sheet of Layers', there(maya, MORE), false)
await press(maya, 'Escape')
await gone(maya, '[data-layers-panel]')
await maya.locator('[data-ask]').click()
await maya.waitForSelector('[data-ask-field]')
await check('7. no microphone in the sheet of Ask', there(maya, MIC), false)

console.log(bad ? `${bad} NO` : 'all right')
await browser.close()
process.exit(bad ? 1 : 0)
CHECK
node_modules/.bin/tsx .playwright-mcp/DIA-128/check.mts
FIN_DU_MORCEAU
echo "######## 4. Write the script and run it"
demarrer
( time timeout 1200 bash trial/1-write-the-script-and-run-it.sh ) 2>&1 | tee trial-out/1-write-the-script-and-run-it.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-write-the-script-and-run-it.log
arreter
cat > trial/2-the-pictures.sh <<'FIN_DU_MORCEAU'
cat > .playwright-mcp/DIA-128/shots.mts <<'SHOTS'
/* Throwaway. The pictures of the pull request, on the demo. */
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import puppeteer, { type Page } from 'puppeteer-core'
const WEB = `http://localhost:${process.env.DEMO_WEB_PORT}`
const OUT = fileURLToPath(new URL('./pictures/', import.meta.url))
mkdirSync(OUT, { recursive: true })
const b = await puppeteer.launch({ executablePath: process.env.CHROME_PATH, headless: true, args: ['--no-sandbox'] })
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const post = (page: Page, method: string, url: string, body?: object) =>
  page.evaluate(async (method, url, body) => {
    const res = await fetch(url, { method, headers: { 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })
    if (!res.ok) throw new Error(`${method} ${url}: ${res.status}`)
    return res.json()
  }, method, url, body)
/* no microphone here: what stands for the browser's own */
const ear = (page: Page) =>
  page.evaluateOnNewDocument(() => {
    class Ear {
      onresult: any = null
      onend: any = null
      onerror: any = null
      start() { Object.assign(window, { ear: this, last: this }) }
      stop() { Object.assign(window, { ear: null }); this.onend?.() }
      abort() { Object.assign(window, { ear: null }) }
    }
    Object.assign(window, { SpeechRecognition: Ear, webkitSpeechRecognition: Ear })
  })
async function person() {
  const page = await (await b.createBrowserContext()).newPage()
  page.setDefaultTimeout(8000)
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await ear(page)
  await page.goto(WEB)
  return page
}
const maya = await person()
await post(maya, 'POST', '/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' })
const id = (await post(maya, 'GET', '/api/canvases')).find((c: { name: string }) => c.name.startsWith('Fieldnote — Web')).id
await post(maya, 'PATCH', `/api/canvases/${id}`, { linkAccess: 'view' })
await post(maya, 'POST', `/api/canvases/${id}/repo`, { linkId: crypto.randomUUID(), name: 'fieldnote-web', deviceId: crypto.randomUUID() })
const guest = await person()
/* a first visit, so that each frame has its picture before the first shot */
await maya.setViewport({ width: 1440, height: 900 })
await maya.goto(`${WEB}/c/${id}`)
await maya.waitForSelector('[data-frame-title]')
await wait(9000)
const open = async (p: Page, theme: string) => {
  await p.setViewport({ width: 1440, height: 900 })
  await p.evaluate((theme) => {
    for (const [k, v] of Object.entries({ 'doop-theme': theme, 'doop-locale': 'en', 'doop:onboarding': '{"dismissed":true}' })) localStorage.setItem(k, v)
  }, theme)
  await p.goto(`${WEB}/c/${id}`)
  await p.waitForSelector('[data-frame-title]')
  await wait(1500)
}
const shot = async (p: Page, name: string) => {
  /* off what was pressed, so that no tip covers it */
  await p.mouse.move(900, 780)
  await wait(700)
  await p.screenshot({ path: `${OUT}${name}.png` as `${string}.png` })
}
const menu = async (p: Page, trigger: string) => { await p.locator(trigger).click(); await p.waitForSelector('[role="menu"]') }
for (const theme of ['light', 'dark']) {
  await open(maya, theme)
  await menu(maya, '[data-column-menu]')
  await shot(maya, `column-menu-editor-1440-${theme}`)
}
await open(maya, 'light')
await menu(maya, '[aria-label="Zoom level"][aria-haspopup="menu"]')
await shot(maya, 'zoom-menu-1440-light')
/* again from the start: after Esc the tip of the zoom lies over the tabs */
await open(maya, 'light')
await maya.click('[data-frame-name]')
await maya.waitForSelector('[data-right-column="frame"]')
await wait(500)
const AGENT = '[data-right-column] [role="tab"][id$="-trigger-agent"]'
await maya.locator(AGENT).click()
await maya.waitForSelector(`${AGENT}[aria-selected="true"]`)
await maya.locator('[data-ask-mic]').click().catch(async (error) => { await maya.screenshot({ path: '/tmp/dia-128/fail.png' }); throw error })
await maya.waitForFunction(() => !!(window as any).last)
await maya.evaluate(() => { (window as any).last.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: 'Make the first card wider and' }], { isFinal: false })] }) })
await shot(maya, 'microphone-1440-light')
await maya.goto(WEB)
await open(guest, 'light')
await menu(guest, '[data-column-menu]')
await shot(guest, 'column-menu-guest-1440-light')
await b.close()
SHOTS
node_modules/.bin/tsx .playwright-mcp/DIA-128/shots.mts
ls .playwright-mcp/DIA-128/pictures
FIN_DU_MORCEAU
echo "######## 5. The pictures"
demarrer
( time timeout 1200 bash trial/2-the-pictures.sh ) 2>&1 | tee trial-out/2-the-pictures.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/2-the-pictures.log
arreter
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
