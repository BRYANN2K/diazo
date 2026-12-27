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
node_modules/.bin/tsx scripts/seed-demo.ts > /tmp/dia100-check.log 2>&1 &
DEMO_PID=$!
for i in $(seq 1 60); do grep -q 'demo ready' /tmp/dia100-check.log && break; sleep 2; done; tail -1 /tmp/dia100-check.log

  set +a
}
arreter() { pkill -f seed-demo; sleep 1; pkill -9 -f 'seed-demo|vite|server/index' ; sleep 1; }
cat > trial/1-write-the-script-and-run-it.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-100
cat > .playwright-mcp/DIA-100/check.mts <<'CHECK'
/* Throwaway. The bar at the bottom of the editor and what left it, on the demo: real
   pages, a real pointer, the real server. Demo data only. */
import { existsSync } from 'node:fs'
import puppeteer, { type KeyInput, type Page } from 'puppeteer-core'

const WEB = `http://localhost:${process.env.DEMO_WEB_PORT}`
const CHROME = process.env.CHROME_PATH
if (!CHROME || !existsSync(CHROME)) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
let bad = 0
/** Read until it is what it should be, for four seconds at most. */
async function check(what: string, read: () => Promise<unknown>, wanted: unknown) {
  const until = Date.now() + 4000
  let got: unknown
  do {
    got = await read().catch((error) => String(error).split('\n')[0])
    if (JSON.stringify(got) === JSON.stringify(wanted)) break
    await wait(80)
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
async function person(sign?: (page: Page) => Promise<unknown>) {
  const page = await (await browser.createBrowserContext()).newPage()
  page.setDefaultTimeout(6000)
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  /* no microphone and no clipboard here: what stands for the browser's own */
  await page.evaluateOnNewDocument(() => {
    class Ear {
      onresult: any = null
      onend: any = null
      onerror: any = null
      start() { Object.assign(window, { ear: this }) }
      stop() { Object.assign(window, { ear: null }); this.onend?.() }
      abort() { Object.assign(window, { ear: null }) }
    }
    Object.assign(window, { SpeechRecognition: Ear, webkitSpeechRecognition: Ear })
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text: string) => void Object.assign(window, { copied: text }) } })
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

const BAR = '[data-editor-bar]'
const ASK = `${BAR} [data-ask]`
const COLUMN = '[data-right-column]'
const MORE = '[data-column-menu]'
const MAIN = '[data-canvas-title] [aria-haspopup="menu"]'
const ZOOM = '[data-people-head] [data-zoom-controls] button'
const MENU = '[role="menu"]'
const LINE = '[data-ask-beside]'
const named = (name: string) => `${BAR} [aria-label="${name}"]`
const row = (words: string) => `::-p-xpath(//*[starts-with(@role,"menuitem")][starts-with(normalize-space(.),"${words}")])`
const gone = (page: Page, what = MENU) => page.waitForSelector(what, { hidden: true })
const press = async (page: Page, key: KeyInput, held?: KeyInput) => {
  if (held) await page.keyboard.down(held)
  await page.keyboard.press(key)
  if (held) await page.keyboard.up(held)
  await wait(80)
}
const away = async (page: Page) => {
  await page.mouse.move(720, 640, { steps: 3 })
  await gone(page, '[data-slot=tooltip]')
}
const closeMenus = async (page: Page) => {
  for (let left = 3; left && (await page.$(MENU)); left--) await press(page, 'Escape')
  await gone(page)
  await away(page)
}
/** The main menu, then one of its parts. */
const main = async (page: Page, part: string) => {
  await page.locator(MAIN).click()
  await page.locator(row(part)).click()
  await page.waitForFunction(() => document.querySelectorAll('[role="menu"]').length === 2)
}
const choose = async (page: Page, part: string | null, name: string) => {
  if (part) await main(page, part)
  else await page.locator(MORE).click()
  await page.locator(row(name)).click()
  await gone(page)
  await away(page)
}
/** Whether a menu has the row and it can be pressed. */
const offers = (page: Page, part: string | null, name: string) => async () => {
  if (part) await main(page, part)
  else await page.locator(MORE).click()
  await page.waitForSelector(MENU)
  const found = await page.$(row(name))
  const can = !!found && (await found.evaluate((el) => !el.ariaDisabled))
  await closeMenus(page)
  return can
}
const there = (page: Page, what: string) => async () => !!(await page.$(what))
const bar = (page: Page) =>
  page.$eval(BAR, (el) => {
    const { left, right, bottom, height } = el.getBoundingClientRect()
    const buttons = [...el.querySelectorAll('button')].map((one) => {
      const box = one.getBoundingClientRect()
      return { name: one.ariaLabel ?? one.textContent!, lit: one.ariaPressed === 'true', left: box.left, right: box.right, width: box.width, height: box.height }
    })
    return { left, right, bottom, height, buttons }
  })
const names = (page: Page) => async () => (await bar(page)).buttons.map(({ name }) => name).join(', ')
const lit = (page: Page) => async () => (await bar(page)).buttons.filter((one) => one.lit).map(({ name }) => name).join(', ')
const shows = (page: Page) => () => page.evaluate((c) => document.querySelector(c)?.getAttribute('data-right-column') ?? 'folded', COLUMN)
/* a list stands over a tab that keeps a line of its own, out of sight */
const title = (page: Page) => () => page.$$eval(`${COLUMN} [data-ask-line]`, (all) => all.filter((el) => el.checkVisibility({ visibilityProperty: true })).map((el) => el.textContent).join())
const dialog = async (page: Page, what: string) => {
  await check(what, there(page, '[role="dialog"]'), true)
  await press(page, 'Escape')
  await gone(page, '[role="dialog"]')
}
const copied = (page: Page) => () => page.evaluate(() => (window as any).copied)
const wide = async (page: Page, width: number) => { await page.setViewport({ width, height: 900 }); await wait(350) }

const maya = await person((page) => call(page, 'POST', '/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' }))
const id = (await call(maya, 'GET', '/api/canvases')).find((c: { name: string }) => c.name.startsWith('Fieldnote — Web')).id
await call(maya, 'PATCH', `/api/canvases/${id}`, { linkAccess: 'comment' })
const open = async (page: Page) => {
  /* the column of a reader opens as it was left */
  await page.evaluate(() => localStorage.removeItem('doop:reader-column'))
  await page.goto(`${WEB}/c/${id}`)
  await page.waitForSelector('[data-frame-title]')
  await wait(900)
}

/* ---- 1. the bar of an editor ---- */
console.log('1. The bar of an editor')
await open(maya)
await check('1. it holds', names(maya), 'Select, Hand, Mark, Frame, Rectangle, Circle, Vector path, Text, Comment, Prototype mode, Ask/')
await check('1. it is 44px tall, 16px off the bottom', async () => { const { height, bottom } = await bar(maya); return [height, 900 - bottom] }, [44, 16])
await check('1. each tool is 36px', async () => [...new Set((await bar(maya)).buttons.slice(0, -1).map((one) => `${one.width}x${one.height}`))], ['36x36'])
await check('1. air between them: 2, and 17 round what draws', async () => { const { buttons } = await bar(maya); return buttons.slice(1).map((one, i) => Math.round(one.left - buttons[i]!.right)) }, [2, 2, 17, 2, 2, 2, 2, 17, 2, 8])
for (const [name, key] of [['Select', 'V'], ['Vector path', 'P'], ['Comment', 'C'], ['Prototype mode', '']] as const) {
  await away(maya)
  await maya.hover(named(name))
  await check(`1. under the pointer, ${name}`, () => maya.$eval('[data-slot=tooltip]', (el) => el.firstChild!.textContent), `${name}${key}`)
}
await maya.click(named('Prototype mode'))
await check('1. Prototype mode is lit beside the tool in use', lit(maya), 'Select, Prototype mode')
await maya.click(named('Vector path'))
await check('1. and stays with another tool', lit(maya), 'Vector path, Prototype mode')
await maya.click(named('Prototype mode'))
await press(maya, 'v')
await check('1. off again', lit(maya), 'Select')

/* ---- 2. Ask ---- */
console.log('2. Ask')
const look = () => maya.$eval(ASK, (el) => (getComputedStyle(el).backgroundColor === 'rgb(11, 11, 12)' ? 'black' : 'outlined'))
await away(maya)
await check('2. it is black', look, 'black')
await check('2. its key is on yellow', () => maya.$eval(`${ASK} [data-slot="tag"]`, (el) => [el.textContent, getComputedStyle(el).backgroundColor]), ['/', 'rgb(255, 255, 45)'])
await maya.click(ASK)
await check('2. it opens the line beside what is picked', there(maya, LINE), true)
await maya.click(ASK)
await check('2. and closes it', there(maya, LINE), false)
const places = async () => (await bar(maya)).buttons.map(({ left, right }) => [left, right])
const before = await places()
const AGENT = `${COLUMN} [role="tab"][id$="-trigger-agent"]`
const SETTINGS = `${COLUMN} [role="tab"][id$="-trigger-settings"]`
await maya.locator(AGENT).click()
const recent = await maya.waitForSelector(`${COLUMN} :is([data-ask-thread], [data-ask-recent])`)
if (await recent!.evaluate((el) => el.hasAttribute('data-ask-recent'))) await recent!.click()
await check('2. a plan waits in Agent', there(maya, `${COLUMN} [data-ask-plan="proposed"]`), true)
await away(maya)
await check('2. so Ask is outlined', look, 'outlined')
await check('2. and nothing moved', places, before)
await maya.locator(SETTINGS).click()
await away(maya)
await check('2. black again on Settings', look, 'black')
await maya.locator(AGENT).click()
await maya.click('[data-people-head] [data-head-comments]')
await away(maya)
await check('2. black behind the comments', look, 'black')
await maya.click('[data-people-head] [data-head-comments]')
await away(maya)
await check('2. outlined when they close', look, 'outlined')
await maya.click('[data-right-toggle]')
await away(maya)
await check('2. black with the column folded', look, 'black')
await maya.click('[data-right-toggle]')
await maya.locator(SETTINGS).click()

/* ---- 3. a small room ---- */
console.log('3. A window of 901px, the two columns open')
await wide(maya, 901)
const strip = () =>
  maya.$eval(`${BAR} [data-bar-tools]`, (el) => {
    const { left, right } = el.getBoundingClientRect()
    const cut = (edge: number) => [...el.querySelectorAll('button')].find((one) => { const b = one.getBoundingClientRect(); return Math.abs((b.left + b.right) / 2 - edge) < 1 })?.ariaLabel ?? null
    return { at: Math.round(el.scrollLeft), start: cut(left), end: cut(right), left, right }
  })
const whole = (name: string) => async () => {
  const { left, right } = await strip()
  const box = await maya.$eval(named(name), (el) => { const { left, right } = el.getBoundingClientRect(); return { left, right } })
  return box.left >= left - 1 && box.right <= right + 1
}
const inside = async () => {
  const { left, right } = await bar(maya)
  const [from, to] = await maya.evaluate((c) => [document.querySelector('[data-layers-panel]')!.getBoundingClientRect().right, document.querySelector(c)!.getBoundingClientRect().left], COLUMN)
  return left >= from! && right <= to!
}
await check('3. the bar is between the columns', inside, true)
await check('3. a tool is cut in half at the right', async () => !!(await strip()).end, true)
await check('3. Ask is whole at the end', async () => { const { right, buttons } = await bar(maya); return Math.round(right - buttons.at(-1)!.right) }, 4)
const camera = () => maya.$eval('[data-frame-surface]', (el) => { const { x, y, width } = el.getBoundingClientRect(); return [x, y, width] })
const still = await camera()
await maya.hover(ASK)
for (let turn = 0; turn < 8; turn++) await maya.mouse.wheel({ deltaY: 100 })
await check('3. a wheel brings its end, a tool cut at the left', async () => !!(await strip()).start, true)
await check('3. and Prototype mode whole', whole('Prototype mode'), true)
await check('3. the canvas did not move', camera, still)
await press(maya, 'c')
await check('3. Comment, by its key, is whole', whole('Comment'), true)
await press(maya, 'v')
await check('3. Select, by its key, is whole', whole('Select'), true)
await maya.focus(named('Select'))
for (const name of ['Hand', 'Mark', 'Frame', 'Rectangle', 'Circle', 'Vector path', 'Text', 'Comment', 'Prototype mode']) {
  await press(maya, 'Tab')
  await check(`3. Tab reaches ${name}, whole`, async () => [await maya.evaluate(() => document.activeElement!.ariaLabel), await whole(name)()], [name, true])
}
await press(maya, 'Tab')
await check('3. then Ask', () => maya.evaluate(() => !!document.activeElement?.matches('[data-ask]')), true)
await press(maya, 't')
const text = await strip()
await press(maya, 'm')
await check('3. Mark has a bar of its own', there(maya, BAR), false)
await press(maya, 't')
await check('3. and the tools come back where they were', strip, text)
await wide(maya, 900)
await check('3. at 900px it is the bar of a phone', async () => [await there(maya, '[data-editor-more]')(), await there(maya, '[data-talk]')(), await there(maya, named('Vector path'))()], [true, true, false])
await wide(maya, 1440)
await press(maya, 'v')

/* ---- 4. where the rest is ---- */
type Role = 'an editor' | 'who can comment' | 'who can look' | 'a guest'
async function table(page: Page, role: Role) {
  console.log(`4. What left the bar, for ${role}`)
  const edits = role === 'an editor'
  const guest = role === 'a guest'
  const has = (what: string, read: () => Promise<unknown>, wanted: unknown) => check(`4. ${role}, ${what}`, read, wanted)
  await has('no Talk, no "…" and no Comments in the bar', async () => (await page.$$(`[data-talk], [data-editor-more], ${BAR} ::-p-text(Comments)`)).length, 0)
  if (!edits) await has('the bar holds', names(page), role === 'who can comment' ? 'Select, Hand, Mark, Comment' : 'Select, Hand')

  if (edits) {
    await page.locator(AGENT).click()
    await page.locator('[data-ask-mic]').click()
    await has('Talk: the microphone listens', () => page.evaluate(() => !!(window as any).ear), true)
    await page.locator('[data-ask-mic]').click()
    await page.locator(`${COLUMN} [data-ask-runs]`).click()
    await has('Runs, under the tabs', there(page, `${COLUMN} [data-ask-view="runs"]`), true)
    await page.locator(`${COLUMN} [data-ask-back]`).click()
  } else await has('no microphone', there(page, '[data-ask-mic]'), false)

  if (!guest) {
    await page.click('[data-people-head] [data-head-comments]')
    await has('Comments, in the head', shows(page), 'comments')
    await page.click('[data-people-head] [data-head-comments]')
  } else await has('no Comments in the head', there(page, '[data-head-comments]'), false)

  await has('Undo in Edit', offers(page, 'Edit', 'Undo'), edits)
  await has('Redo in Edit', offers(page, 'Edit', 'Redo'), edits)
  await choose(page, 'Edit', 'Find')
  await has('Find opens its bar', there(page, '[role="search"]'), true)
  await press(page, 'Escape')
  await gone(page, '[role="search"]')

  await page.click(ZOOM)
  await page.locator(row('Zoom tool')).click()
  await gone(page)
  await has('the Zoom tool lights nothing in the bar', lit(page), '')
  await has('and the pointer is a magnifier', () => page.$eval('.stage', (el) => getComputedStyle(el).cursor), 'zoom-in')
  await press(page, 'v')

  await choose(page, 'View', 'Prototype mode')
  await main(page, 'View')
  await has('Prototype mode, in View, is ticked', () => page.$eval(row('Prototype mode'), (el) => el.ariaChecked), 'true')
  await has(edits ? 'Motion is in View' : 'no Motion in View', there(page, row('Motion')), edits)
  await closeMenus(page)
  await choose(page, 'View', 'Prototype mode')
  if (edits) {
    await choose(page, 'View', 'Motion')
    await has('Motion opens its timeline', there(page, '[data-slot="motion-timeline"]'), true)
    await choose(page, 'View', 'Motion')
  }

  await press(page, 'l')
  await has('L folds the column of Layers', there(page, '[data-layers-panel]'), false)
  await press(page, 'l')
  await has('and brings it back', there(page, '[data-layers-panel]'), true)

  await has('Import in File', offers(page, 'File', 'Import'), edits)
  if (edits) { await choose(page, 'File', 'Import'); await dialog(page, '4. an editor, Import opens') }
  if (!guest) { await choose(page, 'File', 'Export'); await dialog(page, `4. ${role}, Export opens`) }
  await page.click('[data-frame-name]')
  await wait(200)
  await choose(page, 'File', 'Show version history')
  await dialog(page, `4. ${role}, Version history opens`)
  if (edits) {
    await page.click('[data-frame-name]')
    await page.locator(SETTINGS).click()
    await has('Settings has the frame that is picked', shows(page), 'frame')
    await away(page)
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    await press(page, 'Escape')
    await has('and the page once nothing is', shows(page), 'page')
  }

  await choose(page, null, 'Copy the canvas ID')
  await has('the ID is copied', copied(page), id)
  await choose(page, null, 'Copy the canvas link')
  await has('the link is copied', copied(page), `${WEB}/c/${id}`)
  for (const [name, words] of [['Memory', 'Memory'], ['Usage', 'Usage'], ['Everything that happened', 'Everything that happened']] as const) {
    if (edits) {
      await choose(page, null, name)
      await has(`"${name}" opens under that name`, async () => String(await title(page)()).includes(words), true)
    } else await has(`no "${name}" in "…"`, offers(page, null, name), false)
  }
  if (edits) { await choose(page, null, 'Connect an agent'); await dialog(page, '4. an editor, Connect an agent opens') }
  else await has('no "Connect an agent" in "…"', offers(page, null, 'Connect an agent'), false)
  if (!edits && !guest) {
    await choose(page, null, 'Conversation')
    await page.locator(`${COLUMN} [data-ask-runs]`).click()
    await has('Runs, in Conversation', there(page, `${COLUMN} [data-ask-view="runs"]`), true)
  }
  if (guest) await has('no "Conversation" in "…"', offers(page, null, 'Conversation'), false)
}
await table(maya, 'an editor')

/* somebody else, with an account of the demo's own server */
const ana = await person((page) => call(page, 'POST', '/api/auth/sign-up/email', { name: 'Ana Prado', email: `ana-${id.toLowerCase().replace(/[^a-z0-9]/g, '')}@fieldnote.example`, password: 'fieldnote-demo-only' }))
await open(ana)
await table(ana, 'who can comment')
await call(maya, 'PATCH', `/api/canvases/${id}`, { linkAccess: 'view' })
await open(ana)
await table(ana, 'who can look')
const guest = await person()
await open(guest)
await table(guest, 'a guest')

console.log(bad ? `${bad} wrong` : 'all right')
await browser.close()
process.exit(bad ? 1 : 0)
CHECK
node_modules/.bin/tsx .playwright-mcp/DIA-100/check.mts
FIN_DU_MORCEAU
echo "######## 4. Write the script and run it"
demarrer
( time timeout 1200 bash trial/1-write-the-script-and-run-it.sh ) 2>&1 | tee trial-out/1-write-the-script-and-run-it.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-write-the-script-and-run-it.log
arreter
cat > trial/2-the-pictures.sh <<'FIN_DU_MORCEAU'
cat > .playwright-mcp/DIA-100/shots.mts <<'SHOTS'
/* Throwaway. The eleven pictures of the pull request, on the demo. */
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import puppeteer, { type Page } from 'puppeteer-core'
const WEB = `http://localhost:${process.env.DEMO_WEB_PORT}`
const OUT = fileURLToPath(new URL('./pictures/', import.meta.url))
mkdirSync(OUT, { recursive: true })
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH, headless: true, args: ['--no-sandbox'] })
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const call = (page: Page, method: string, url: string, body?: object) =>
  page.evaluate(async (method, url, body) => {
    const res = await fetch(url, { method, headers: { 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })
    if (!res.ok) throw new Error(`${method} ${url}: ${res.status}`)
    return res.json()
  }, method, url, body)
async function person() {
  const page = await (await browser.createBrowserContext()).newPage()
  page.setDefaultTimeout(8000)
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.goto(WEB)
  return page
}
const password = 'fieldnote-demo-only'
const maya = await person()
await call(maya, 'POST', '/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password })
const id = (await call(maya, 'GET', '/api/canvases')).find((c: { name: string }) => c.name.startsWith('Fieldnote — Web')).id
await call(maya, 'PATCH', `/api/canvases/${id}`, { linkAccess: 'comment' })
const ana = await person()
await call(ana, 'POST', '/api/auth/sign-up/email', { name: 'Ana Prado', email: `ana-${Date.now()}@fieldnote.example`, password })
const guest = await person()
const open = async (page: Page, theme: string, { width = 1440, tab = 'settings' } = {}) => {
  await page.setViewport({ width, height: 900 })
  await page.evaluate((kept) => { for (const [k, v] of Object.entries(kept)) localStorage.setItem(k, v) }, {
    ...{ 'doop-theme': theme, 'doop-locale': 'en', 'doop:onboarding': '{"dismissed":true}' },
    ...{ 'doop:right-tab': tab, 'doop:right-column': 'open' },
  })
  await page.goto(`${WEB}/c/${id}`)
  await page.waitForSelector('[data-frame-title]')
  await wait(1500)
}
const shot = async (page: Page, name: string) => {
  await wait(500)
  await page.screenshot({ path: `${OUT}${name}.png` as `${string}.png` })
  /* one canvas, one person at a time: nobody's face is in the picture of another */
  await page.goto(WEB)
}
/* a first visit, so that each frame has its picture before the first shot */
await open(maya, 'light')
await wait(7000)
await maya.goto(WEB)
for (const theme of ['light', 'dark']) {
  await call(maya, 'PATCH', `/api/canvases/${id}`, { linkAccess: 'comment' })
  await open(maya, theme)
  await shot(maya, `bar-editor-1440-${theme}`)
  await open(ana, theme)
  await shot(ana, `bar-commenter-1440-${theme}`)
  await call(maya, 'PATCH', `/api/canvases/${id}`, { linkAccess: 'view' })
  await open(ana, theme)
  await shot(ana, `bar-viewer-1440-${theme}`)
  await open(guest, theme)
  await shot(guest, `bar-guest-1440-${theme}`)
  await open(maya, theme, { tab: 'agent' })
  const at = await maya.waitForSelector('[data-right-column] :is([data-ask-thread], [data-ask-recent])')
  if (await at!.evaluate((el) => el.hasAttribute('data-ask-recent'))) await at!.click()
  await maya.waitForSelector('[data-ask-plan="proposed"]')
  await shot(maya, `ask-outlined-1440-${theme}`)
  if (theme === 'light') {
    await open(maya, theme, { width: 901 })
    await shot(maya, 'bar-901-light')
  }
}
await browser.close()
SHOTS
node_modules/.bin/tsx .playwright-mcp/DIA-100/shots.mts
ls .playwright-mcp/DIA-100/pictures
FIN_DU_MORCEAU
echo "######## 5. The pictures"
demarrer
( time timeout 1200 bash trial/2-the-pictures.sh ) 2>&1 | tee trial-out/2-the-pictures.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/2-the-pictures.log
arreter
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
