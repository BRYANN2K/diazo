set +e
mkdir -p trial-out
bun install --frozen-lockfile
export CHROME_PATH="${CHROME_PATH:-$(./node_modules/.bin/browsers install "chrome@$(cat .chrome-version)" --path "$HOME/.cache/doop-chrome" | sed 's/^[^ ]* //' | tail -1)}"
"$CHROME_PATH" --version

export DEMO_API_PORT=4494
export DEMO_WEB_PORT=4394

demarrer() {
  set -a
export DEMO_API_PORT=4494 DEMO_WEB_PORT=4394
node_modules/.bin/tsx scripts/seed-demo.ts > /tmp/dia180-check.log 2>&1 &
DEMO_PID=$!
for i in $(seq 1 60); do grep -q 'demo ready' /tmp/dia180-check.log && break; sleep 2; done; tail -1 /tmp/dia180-check.log

  set +a
}
arreter() { pkill -f seed-demo; sleep 1; pkill -9 -f 'seed-demo|vite|server/index' ; sleep 1; }
cat > trial/1-write-the-script-and-run-it.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-180
cat > .playwright-mcp/DIA-180/check.mts <<'CHECK'
/* Throwaway. A canvas opens on Agent, and what the walk found, on the demo: real pages, real keys, the real server. Demo data only. */
import { existsSync } from 'node:fs'
import puppeteer, { type KeyInput, type Page } from 'puppeteer-core'

const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const CHROME = process.env.CHROME_PATH
if (!CHROME || !existsSync(CHROME)) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
type Any = Record<string, any>
let bad = 0

/** Read until it is what it should be, for fifteen seconds at most: a busy server answers late. */
async function check(what: string, read: () => Promise<unknown>, wanted: unknown) {
  const until = Date.now() + 15000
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
/** A browser of its own. */
async function person(who: 'maya' | 'kim', width = 1440, started = false): Promise<Page> {
  const page = await (await browser.createBrowserContext()).newPage()
  page.setDefaultTimeout(10000)
  page.setDefaultNavigationTimeout(60000)
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.setViewport({ width, height: 900 })
  await page.goto(WEB)
  await page.evaluate((started) => {
    localStorage.setItem('doop-locale', 'en')
    if (!started) localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  }, started)
  if (who === 'maya') await call(page, 'POST', '/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' })
  else await call(page, 'POST', '/api/auth/sign-up/email', { email: `kim${Date.now()}@fieldnote.example`, password: 'fieldnote-demo-only', name: 'Kim Reyes' })
  return page
}
const COLUMN = '[data-right-column]'
const LINE = '[data-ask-beside]'
const THREAD = `${COLUMN} [data-ask-thread]`
const AGENT = `${COLUMN} [data-ask-field] textarea`
const STARTED = '[data-getting-started]'
const MOD: KeyInput = process.platform === 'darwin' ? 'Meta' : 'Control'
const press = async (page: Page, key: KeyInput, ...held: KeyInput[]) => {
  for (const one of held) await page.keyboard.down(one)
  await page.keyboard.press(key)
  for (const one of held) await page.keyboard.up(one)
  await wait(120)
}
const blur = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement).blur())
const there = (page: Page, selector: string) => async () => !!(await page.$(selector))
const seen = (page: Page, selector: string) => async () => page.$$eval(selector, (all) => all.some((el) => el.checkVisibility()))
const tab = (name: string) => `::-p-xpath(//*[@data-right-column]//*[@role="tab"][starts-with(normalize-space(.), "${name}")])`
const tabs = (page: Page) => async () =>
  /* the two of the column, not those inside Settings */
  page.$$eval(`${COLUMN} [role="tablist"]`, (lists) => [...lists[0]!.querySelectorAll('[role="tab"]')].map((el) => (el.textContent ?? '').replace(/^(Agent).*/, '$1') + (el.getAttribute('aria-selected') === 'true' ? ' (open)' : '')))
const ON_AGENT = ['Agent (open)', 'Settings']
const ON_SETTINGS = ['Agent', 'Settings (open)']
const focus = (page: Page) => async () => page.evaluate(() => (document.activeElement === document.body ? 'canvas' : (document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.tagName)))
const lit = (page: Page) => async () => page.$$eval('[data-editor-bar] button[aria-pressed="true"]', (all) => all.map((el) => el.getAttribute('aria-label')))
/** Where the first frame stands on the screen: it moves when the camera does. */
const camera = (page: Page) => page.$eval('[data-frame-surface]', (el) => { const { left, top, width } = el.getBoundingClientRect(); return [left, top, width].map((n) => Math.round(n * 10) / 10) })
const zoomText = (page: Page) => async () => page.$eval('[data-people-head] [data-zoom-controls]', (el) => (el.textContent ?? '').match(/\d+%/)?.[0])
const row = (name: string) => `::-p-xpath(//*[@data-layers-panel]//*[@role="treeitem"][.//*[normalize-space(.)="${name}"]])`
const pick = async (page: Page, name: string) => { await page.locator(row(name)).click(); await wait(350); await blur(page) }
const go = async (page: Page, id: string, path = '') => {
  await page.goto(`${WEB}/c/${id}${path}`)
  await page.waitForSelector('[data-frame-surface]')
  await wait(1500)
}
const menu = async (page: Page, ...names: string[]) => {
  await page.click('[data-canvas-title] [aria-haspopup="menu"]')
  for (const name of names) await page.locator(`::-p-xpath(//*[starts-with(@role,"menuitem")][starts-with(.,"${name}")])`).click()
  await wait(300)
}

const maya = await person('maya')
const SCREEN = '<!doctype html><html><head><style>body{margin:0;font:28px/40px sans-serif;padding:20px}</style></head><body><h1 data-doop-name="Title">Good morning</h1><p data-doop-name="Words">Three calls <b>today</b><br>and one tomorrow</p></body></html>'
const canvas = async (name: string, many = 1, width = 700) => {
  const { id } = await call(maya, 'POST', '/api/canvases', { name })
  for (let i = 0; i < many; i++) await call(maya, 'POST', `/api/canvases/${id}/frames`, { name: many === 1 ? 'Today' : `Screen ${i + 1}`, x: i * (width + 80), y: 0, width, height: many === 1 ? 400 : 900, html: SCREEN })
  return id as string
}
const one = await canvas('One screen')
const two = await canvas('Another one')
const wide = await canvas('Twelve screens', 12, 1440)
const frameOf = async (id: string) => (await call(maya, 'GET', `/api/canvases/${id}`)).frames[0] as Any
const unfold = async (page: Page) => { await page.locator(row('Today')).click(); for (let i = 0; i < 3; i++) await press(page, 'ArrowRight'); await page.waitForSelector(row('Title')) }

console.log('\n-- 1 to 3: the tabs')
await go(maya, one)
await check('1. a first visit is on Agent, the first tab', tabs(maya), ON_AGENT)
await maya.focus(tab('Agent'))
await press(maya, 'ArrowRight')
await check('1. the right arrow goes to Settings', tabs(maya), ON_SETTINGS)
await pick(maya, 'Today')
await check('3. a pick leaves the tab', tabs(maya), ON_SETTINGS)
await maya.evaluate(() => localStorage.setItem('doop:right-tab', 'settings'))
await maya.reload(); await maya.waitForSelector('[data-frame-surface]'); await wait(1200)
await check('2. after a reload from Settings, with the old choice of a browser', tabs(maya), ON_AGENT)
await maya.locator(tab('Settings')).click()
await go(maya, two)
await check('2. another canvas, from Settings', tabs(maya), ON_AGENT)
await maya.locator(tab('Settings')).click()
await maya.goto(WEB)
await maya.locator('::-p-xpath(//a[contains(@href,"/c/")][contains(.,"One screen")] | //button[contains(.,"One screen")])').click()
await maya.waitForSelector(COLUMN)
await check('2. from Home, with a click', tabs(maya), ON_AGENT)
await maya.click('[data-right-toggle]')
await go(maya, two)
await check('2. a folded column stays folded', there(maya, COLUMN), false)
await maya.click('[data-right-toggle]')
await check('2. and opens on Agent', tabs(maya), ON_AGENT)
await maya.evaluate(() => localStorage.setItem('doop:right-column', 'open'))
await go(maya, one)
await menu(maya, 'View', 'Ask')
await check('3. Ask in the View menu goes to Settings, Agent being open', tabs(maya), ON_SETTINGS)
await menu(maya, 'View', 'Ask')
await check('3. and back', tabs(maya), ON_AGENT)
await unfold(maya)
await maya.locator(row('Title')).click()
await blur(maya)
await maya.click('[data-editor-bar] button[aria-label="Prototype mode"]')
await check('3. Prototype mode with a text picked opens Settings', tabs(maya), ON_SETTINGS)
await maya.click('[data-editor-bar] button[aria-label="Prototype mode"]')

console.log('\n-- 5: the keyboard')
await go(maya, one)
await check('5. the canvas has the keyboard', focus(maya), 'canvas')
for (const [key, name] of [['f', 'Frame'], ['t', 'Text'], ['v', 'Select']] as [KeyInput, string][]) {
  await press(maya, key)
  await check(`5. ${key.toUpperCase()} takes ${name}`, lit(maya), [name])
}
await press(maya, '/')
await check('5. / opens the line', seen(maya, LINE), true)
await check('5. nothing is written in Agent', () => maya.$eval(AGENT, (el) => (el as HTMLTextAreaElement).value), '')
await press(maya, 'Escape')

console.log('\n-- 4: the line shows in Agent')
const said = (id: string) => async () => ((await call(maya, 'GET', `/api/canvases/${id}/chat`)) as Any[]).filter((l) => !l.agent).map((l) => l.text).sort()
const thread = (words: string) => async () => maya.$$eval(THREAD, (all, words) => all.some((el) => (el.textContent ?? '').includes(words)), words)
await pick(maya, 'Today')
const still = await camera(maya)
const send = async (words: string) => { await blur(maya); await press(maya, '/'); await maya.waitForSelector(`${LINE}[data-side]:not(.opacity-0)`); await wait(300); await maya.keyboard.type(words); await press(maya, 'Enter'); await maya.waitForSelector(LINE, { hidden: true }) }
await send('make it warmer')
await check('4. Agent has the words', thread('make it warmer'), true)
await check('4. the server has them once', said(one), ['make it warmer'])
await check('4. the canvas keeps the keyboard', focus(maya), 'canvas')
await check('4. the camera did not move', () => camera(maya), still)
await maya.locator(tab('Settings')).click()
await send('make it calmer')
await check('4. Settings stays in view', tabs(maya), ON_SETTINGS)
await maya.locator(tab('Agent')).click()
await check('4. the conversation is behind it', thread('make it calmer'), true)
await maya.click(AGENT)
await maya.keyboard.type('half a sentence')
await send('make it bolder')
await check('4. words not sent in the field keep their conversation', thread('make it calmer'), true)
await check('4. and stay', () => maya.$eval(AGENT, (el) => (el as HTMLTextAreaElement).value), 'half a sentence')
await check('4. three requests', said(one), ['make it bolder', 'make it calmer', 'make it warmer'])

console.log('\n-- 6: Getting started')
const fresh = await person('maya', 1440, true)
await go(fresh, two)
const tops = async () => {
  const top = (s: string) => fresh.$eval(s, (el) => el.getBoundingClientRect().top)
  const [runs, card, field] = [await top(`${COLUMN} [data-ask-runs]`), await top(STARTED), await top(AGENT)]
  return runs < card && card < field
}
await check('6. it is in Agent, under Runs and over the field', tops, true)
await check('6. the field is in view, nothing to scroll', () => fresh.$eval(COLUMN, (el) => { const field = el.querySelector('textarea')!.getBoundingClientRect(); return field.bottom < innerHeight && [...el.querySelectorAll('*')].every((one) => !one.checkVisibility() || one.tagName === 'TEXTAREA' || getComputedStyle(one).overflowY === 'visible' || one.scrollHeight - one.clientHeight < 2) }), true)
await fresh.locator(tab('Settings')).click()
await check('6. not in the settings of the page', seen(fresh, STARTED), false)
await fresh.locator(tab('Agent')).click()
await fresh.click(AGENT)
await fresh.keyboard.type('one more card')
await press(fresh, 'Enter')
await check('6. an open conversation has none', seen(fresh, STARTED), false)
await fresh.locator('::-p-xpath(//*[@data-right-column]//button[normalize-space(.)="New thread" or @aria-label="New thread"])').click()
await check('6. back with a new one', seen(fresh, STARTED), true)
await fresh.click(`${STARTED} button[aria-label="Dismiss"]`)
await check('6. the cross puts it away', there(fresh, STARTED), false)
await fresh.reload(); await fresh.waitForSelector(COLUMN); await wait(1000)
await check('6. for good', there(fresh, STARTED), false)

console.log('\n-- 8: twelve screens of 1440')
const whole = async () => maya.evaluate(() => {
  const box = (s: string) => document.querySelector(s)!.getBoundingClientRect()
  const frames = [...document.querySelectorAll('[data-frame-surface]')].map((el) => el.getBoundingClientRect())
  return frames.length === 12 && Math.min(...frames.map((f) => f.left)) > box('[data-layers-panel]').right && Math.max(...frames.map((f) => f.right)) < box('[data-right-column]').left
})
for (const width of [1280, 1440, 1920]) {
  await maya.setViewport({ width, height: 900 })
  await go(maya, wide)
  await check(`8. whole as it opens at ${width}`, whole, true)
  await press(maya, '0', 'Shift')
  await maya.keyboard.down('Shift'); await maya.keyboard.press('Digit1'); await maya.keyboard.up('Shift')
  await check(`8. whole with Zoom to fit at ${width}`, whole, true)
}
await maya.setViewport({ width: 1440, height: 900 })
await maya.mouse.move(700, 450)
await maya.keyboard.down('Control')
for (let i = 0; i < 25; i++) await maya.mouse.wheel({ deltaY: 40 })
await maya.keyboard.up('Control')
await check('8. the wheel stops at 2%', zoomText(maya), '2%')
await press(maya, '=', MOD)
for (let i = 0; i < 6; i++) await press(maya, '-', MOD)
await check(`8. ${MOD} and - too`, zoomText(maya), '2%')

console.log('\n-- 9: the head of the timeline, with a key of the camera')
const film = ((await call(maya, 'GET', '/api/canvases')) as Any[]).find((c) => c.name.startsWith('Fieldnote — Web'))!.id as string
await maya.setViewport({ width: 1440, height: 900 })
await go(maya, film)
await maya.locator('::-p-xpath(//*[@data-page-id]//button[.="Launch film"])').click()
await wait(600)
await menu(maya, 'View', 'Motion')
const HEAD = '[data-slot="motion-timeline"] header'
await maya.waitForSelector(HEAD)
await wait(600)
const wrong = async () => maya.$eval(HEAD, (head) => {
  const room = head.getBoundingClientRect()
  return [...head.querySelectorAll('button')].filter((el) => {
    const box = el.getBoundingClientRect(); const y = (box.top + box.bottom) / 2
    const hit = (x: number) => el.contains(document.elementFromPoint(x, y))
    return box.width < 24 || el.scrollWidth > el.clientWidth + 1 || box.left < room.left || box.right > room.right || !hit(box.left + 2) || !hit(box.right - 2)
  }).map((el) => el.getAttribute('aria-label') ?? el.textContent)
})
for (const width of [901, 1024, 1280, 1440, 1920]) {
  await maya.setViewport({ width, height: 900 })
  await wait(400)
  await check(`9. at ${width}, buttons`, async () => (await maya.$$(`${HEAD} button`)).length, 7)
  await check(`9. at ${width}, cut or covered`, wrong, [])
}

console.log('\n-- 10: Edit text')
await maya.setViewport({ width: 1440, height: 900 })
await go(maya, one)
await unfold(maya)
await maya.locator(row('Title')).click()
await blur(maya)
const EDIT = '::-p-xpath(//*[@data-comment-ui]//button[normalize-space(.)="Edit text"])'
await maya.locator(EDIT).click()
await wait(400)
await maya.keyboard.type('Hello')
await press(maya, 'Escape')
await check('10. the whole title is what one typed', async () => /<h1[^>]*>Hello<\/h1>/.test((await frameOf(one)).html), true)

console.log('\n-- 11: Esc in a field')
await maya.locator(tab('Settings')).click()
const WIDTH = `${COLUMN} input[aria-label="Width"]`
await pick(maya, 'Today')
await maya.waitForSelector(WIDTH)
const before = await maya.$eval(WIDTH, (el) => (el as HTMLInputElement).value)
await maya.click(WIDTH, { count: 3 })
await maya.keyboard.type('123')
await press(maya, 'Escape')
await check('11. the old value', () => maya.$eval(WIDTH, (el) => (el as HTMLInputElement).value), before)
await check('11. the canvas has the keyboard', focus(maya), 'canvas')
await check('11. it is still picked', async () => (await maya.$$('[data-layers-panel] [role="treeitem"][aria-selected="true"]')).length, 1)
await press(maya, 'Escape')
await check('11. the next Esc lets go', async () => (await maya.$$('[data-layers-panel] [role="treeitem"][aria-selected="true"]')).length, 0)
await check('11. the server has the old width', async () => (await frameOf(one)).width, Number(before))

console.log('\n-- 7: who cannot edit, and a phone')
await call(maya, 'PATCH', `/api/canvases/${wide}`, { linkAccess: 'comment' })
const reader = await person('kim')
await go(reader, wide)
await check('7. who can comment has no tabs, and no column at first', async () => [await there(reader, COLUMN)(), (await reader.$$(`${COLUMN} [role="tab"]`)).length], [false, 0])
const phone = await person('maya', 390, true)
await go(phone, wide)
await check('7. a phone has no column', there(phone, COLUMN), false)
await check('7. and its own button of Getting started', there(phone, '::-p-xpath(//button[contains(.,"Getting started")])'), true)
await phone.mouse.move(200, 450)
await phone.keyboard.down('Control')
for (let i = 0; i < 25; i++) await phone.mouse.wheel({ deltaY: 40 })
await phone.keyboard.up('Control')
await wait(300)
await check('7. it stops at 8%', async () => Math.round(((await camera(phone))[2]! / 1440) * 1000) / 1000, 0.08)

console.log(bad ? `\n${bad} wrong` : '\nall right')
await browser.close()
process.exit(bad ? 1 : 0)
CHECK
node_modules/.bin/tsx .playwright-mcp/DIA-180/check.mts
FIN_DU_MORCEAU
echo "######## 4. Write the script and run it"
demarrer
( time timeout 1200 bash trial/1-write-the-script-and-run-it.sh ) 2>&1 | tee trial-out/1-write-the-script-and-run-it.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-write-the-script-and-run-it.log
arreter
cat > trial/2-the-pictures.sh <<'FIN_DU_MORCEAU'
cat > .playwright-mcp/DIA-180/shots.mts <<'SHOTS'
/* Throwaway. The pictures of the pull request, on a fresh demo. */
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'
const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const OUT = fileURLToPath(new URL('./pictures/', import.meta.url))
mkdirSync(OUT, { recursive: true })
const b = await puppeteer.launch({ executablePath: process.env.CHROME_PATH, headless: true, args: ['--no-sandbox'] })
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const p = await b.newPage()
p.setDefaultTimeout(15000)
await p.evaluateOnNewDocument('globalThis.__name = (f) => f')
await p.setViewport({ width: 1440, height: 900 })
await p.goto(WEB)
const card = (name: string, more: string) => `<div class="card" data-doop-name="${name}"><b>${name}</b><span>${more}</span></div>`
const STYLE = 'body{margin:0;font:15px/1.4 Geist,system-ui,sans-serif;background:#f7f4ea;color:#17211c}main{padding:28px 24px}h1{font-size:30px;line-height:1.1;margin:4px 0 20px}.card{display:flex;flex-direction:column;background:#fff;border-radius:12px;padding:14px 16px;margin:0 0 12px}.card span{color:#66705f;font-size:13px}'
const SCREEN = (title: string) => `<!doctype html><html><head><style>${STYLE}</style></head><body><main><small>Tuesday</small><h1 data-doop-name="Title">${title}</h1>${card('Onboarding call', 'Today at 14:00, 45 min')}${card('Discovery', 'Tomorrow at 10:30')}${card('Pricing survey', 'Friday at 16:15')}${card('Weekly notes', 'Friday at 17:00')}</main></body></html>`
const WIDE = (title: string, i: number) => `<!doctype html><html><head><style>${STYLE}main{padding:80px 120px}h1{font-size:88px}.card{padding:40px;font-size:32px}.card span{font-size:24px}body{background:${['#f7f4ea', '#e8f1ea', '#eaeef8', '#f8eaea'][i % 4]}}</style></head><body><main><h1>${title}</h1>${card('Onboarding call', 'Today at 14:00, 45 min')}${card('Discovery', 'Tomorrow at 10:30')}${card('Pricing survey', 'Friday at 16:15')}</main></body></html>`
const ids = await p.evaluate(async (small, wide) => {
  const json = async (method: string, url: string, body?: object) => (await fetch(url, { method, headers: { 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })).json()
  await json('POST', '/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' })
  const film = (await json('GET', '/api/canvases')).find((c: { name: string }) => c.name.startsWith('Fieldnote — Web')).id
  const app = (await json('POST', '/api/canvases', { name: 'Mobile app' })).id
  for (const [i, [name, html]] of small.entries()) await json('POST', `/api/canvases/${app}/frames`, { name, html, x: i * 380, y: 0, width: 330, height: 480 })
  const twelve = (await json('POST', '/api/canvases', { name: 'Web app, all screens' })).id
  for (const [i, [name, html]] of wide.entries()) await json('POST', `/api/canvases/${twelve}/frames`, { name, html, x: i * 1520, y: 0, width: 1440, height: 900 })
  return { film, app, twelve }
}, [['Today', SCREEN('Good morning')], ['Calls', SCREEN('Three calls')], ['Notes', SCREEN('All your notes')]] as [string, string][],
['Home', 'Calls', 'Notes', 'People', 'Search', 'Pricing', 'Sign in', 'Settings', 'Team', 'Billing', 'Reports', 'Help'].map((name, i) => [name, WIDE(name, i)] as [string, string]))
const row = (name: string) => `::-p-xpath(//*[@data-layers-panel]//*[@role="treeitem"][.//*[normalize-space(.)="${name}"]])`
const tab = (name: string) => `::-p-xpath(//*[@data-right-column]//*[@role="tab"][starts-with(normalize-space(.), "${name}")])`
const shot = async (name: string) => { await p.mouse.move(700, 895); await wait(600); await p.screenshot({ path: `${OUT}${name}.png` as `${string}.png` }); console.log(name) }
const open = async (id: string, theme: string, started: boolean, width = 1440) => {
  await p.setViewport({ width, height: 900 })
  await p.evaluate((theme, started) => { localStorage.setItem('doop-theme', theme); localStorage.setItem('doop-locale', 'en'); if (started) localStorage.removeItem('doop:onboarding'); else localStorage.setItem('doop:onboarding', '{"dismissed":true}') }, theme, started)
  await p.goto(`${WEB}/c/${id}`)
  await p.waitForSelector('[data-frame-surface]')
  await wait(1800)
}
for (const [theme, width] of [['light', 1440], ['dark', 1440], ['light', 1024]] as const) {
  const at = `${width}-${theme}`
  await open(ids.app, theme, true, width)
  await shot(`opened-with-getting-started-${at}`)
  await open(ids.app, theme, false, width)
  await shot(`opened-${at}`)
  await p.locator(row('Today')).click()
  for (let i = 0; i < 3; i++) { await p.keyboard.press('ArrowRight'); await wait(250) }
  await p.locator(row('Title')).click()
  await wait(500)
  await p.evaluate(() => (document.activeElement as HTMLElement).blur())
  await shot(`text-picked-agent-${at}`)
  await p.locator(tab('Settings')).click()
  await p.evaluate(() => (document.activeElement as HTMLElement).blur())
  await shot(`text-picked-settings-${at}`)
}
await open(ids.twelve, 'light', false)
/* the pictures of the frames are drawn after the first look */
await wait(8000)
await open(ids.twelve, 'light', false)
await shot('twelve-wide-frames-1440-light')
/* far out, for the one who decides: what is picked, a comment, the rulers, somebody else's pointer is not there */
await p.evaluate(async (id) => {
  const canvas = await (await fetch(`/api/canvases/${id}`)).json()
  await fetch(`/api/frames/${canvas.frames[4].id}/comments`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'A larger title?', x: 400, y: 300, snippet: '' }) })
  localStorage.setItem('doop:rulers', '1')
}, ids.twelve)
await open(ids.twelve, 'light', false)
await p.mouse.move(700, 450)
await p.keyboard.down('Control')
for (let i = 0; i < 25; i++) await p.mouse.wheel({ deltaY: 40 })
await p.keyboard.up('Control')
await p.locator(row('Calls')).click()
await wait(800)
await shot('at-2-percent-rulers-picked-comment')
await p.evaluate(() => localStorage.removeItem('doop:rulers'))
await open(ids.film, 'light', false)
await p.locator('::-p-xpath(//*[@data-page-id]//button[.="Launch film"])').click()
await wait(700)
await p.click('[data-canvas-title] [aria-haspopup="menu"]')
for (const name of ['View', 'Motion']) await p.locator(`::-p-xpath(//*[starts-with(@role,"menuitem")][starts-with(.,"${name}")])`).click()
await p.waitForSelector('[data-slot="motion-timeline"]')
await wait(1200)
await shot('timeline-head-1440-light')
await b.close()
SHOTS
node_modules/.bin/tsx .playwright-mcp/DIA-180/shots.mts
FIN_DU_MORCEAU
echo "######## 5. The pictures"
demarrer
( time timeout 1200 bash trial/2-the-pictures.sh ) 2>&1 | tee trial-out/2-the-pictures.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/2-the-pictures.log
arreter
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
