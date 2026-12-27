set +e
mkdir -p trial-out
bun install --frozen-lockfile
export CHROME_PATH="${CHROME_PATH:-$(./node_modules/.bin/browsers install "chrome@$(cat .chrome-version)" --path "$HOME/.cache/doop-chrome" | sed 's/^[^ ]* //' | tail -1)}"
"$CHROME_PATH" --version

export DEMO_API_PORT=4496
export DEMO_WEB_PORT=4396

demarrer() {
  set -a
export DEMO_API_PORT=4496 DEMO_WEB_PORT=4396
node_modules/.bin/tsx scripts/seed-demo.ts > /tmp/dia156-demo.log 2>&1 &
DEMO_PID=$!
for i in $(seq 1 60); do grep -q 'demo ready' /tmp/dia156-demo.log && break; sleep 2; done; tail -1 /tmp/dia156-demo.log

  set +a
}
arreter() { pkill -f seed-demo; sleep 1; pkill -9 -f 'seed-demo|vite|server/index' ; sleep 1; }
cat > trial/1-write-the-script-and-run-it.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-156
cat > .playwright-mcp/DIA-156/check.mts <<'CHECK'
/* Throwaway. Reads "Tune" on the demo through real pages, a real pointer, real keys and the real server:
   two accounts and an agent that writes by MCP. Demo data only, on a canvas of its own. */
import { existsSync } from 'node:fs'
import puppeteer, { type Page } from 'puppeteer-core'
import { readSliders } from '../../shared/sliders.ts'

const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const CHROME = process.env.CHROME_PATH
if (!CHROME || !existsSync(CHROME)) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
type Any = Record<string, any>
let bad = 0

/** Read until it is what it should be, for eight seconds at most. */
async function check(what: string, read: () => unknown, wanted: unknown) {
  const until = Date.now() + 8_000
  let got: unknown
  do {
    try {
      got = await read()
    } catch (error) {
      got = String(error).split('\n')[0]
    }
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
      if (!res.ok) throw new Error(`${m} ${u}: ${res.status} ${await res.text()}`)
      return res.json()
    },
    method,
    url,
    data,
  )
async function person(url: string, body: object): Promise<Page> {
  const page = await (await browser.createBrowserContext()).newPage()
  page.setDefaultTimeout(15_000)
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.setViewport({ width: 1440, height: 900 })
  await page.goto(WEB)
  await page.evaluate(() => {
    localStorage.setItem('doop-locale', 'en')
    localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  })
  await call(page, 'POST', url, body)
  return page
}

/** A canvas opens on Agent. What is read here is in Settings, the tab beside it. */
async function settings(page: Page) {
  const tab = '[data-right-column] [role="tab"][id$="-trigger-settings"]'
  await page.bringToFront()
  await page.locator(tab).click()
  await page.waitForSelector(`${tab}[aria-selected="true"]`)
}

const slider = (name: string, value: number, ends: string) =>
  `<style data-doop-slider="${name}" data-by="Claude Code" ${ends}>:root{--${name.toLowerCase()}:${value}}</style>`
const PART = 'data-min="0" data-max="100" data-step="1" data-unit="%"'
const html = (time = 16, more = '') =>
  `<!doctype html><html><head><title>Lake</title>${slider('Time', time, 'data-min="5" data-max="21" data-step="0.25" data-unit="time"')}${slider('Mist', 31, PART)}<style>body{margin:0;height:100vh;background:#f3ead8}.sun{width:calc(var(--time)*10px);height:40px;background:#e0a030}</style></head><body><div class="sun"></div>${more}</body></html>`

const one = await person('/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' })
const two = await person('/api/auth/sign-up/email', { email: 'noe@fieldnote.example', password: 'fieldnote-demo-only', name: 'Noé' })
const canvas = await call(one, 'POST', '/api/canvases', { name: 'Sliders, to throw away' })
const frame = await call(one, 'POST', `/api/canvases/${canvas.id}/frames`, { name: 'Lake', width: 700, height: 500, html: html() })
await call(one, 'POST', `/api/canvases/${canvas.id}/frames`, { name: 'Bare', width: 700, height: 500, html: '<p>None</p>' })
await call(one, 'POST', `/api/canvases/${canvas.id}/members`, { email: 'noe@fieldnote.example' })
const { secret } = await call(one, 'POST', '/api/agent-keys', { name: 'check' })
async function agent(tool: string, args: object) {
  const res = await fetch(`${WEB}/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${secret}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: { agent_name: 'Claude Code', frame_id: frame.id, ...args } } }),
  })
  const said = await res.text()
  if (!res.ok || said.includes('"isError":true')) throw new Error(`mcp: ${res.status} ${said.slice(0, 300)}`)
}
const saved = async (page = one) => {
  const [time] = readSliders((await call(page, 'GET', `/api/frames/${frame.id}`)).html).sliders
  return [time!.text, time!.left, time!.setBy !== null]
}

const ROW = '[data-tune-row="--time"]'
const SQUARE = `${ROW} [role="slider"]`
const TICK = `${ROW} [data-tune-tick]`
for (const page of [one, two]) {
  await page.goto(`${WEB}/c/${canvas.id}?frame=${frame.id}`)
  await settings(page)
  await page.waitForSelector(ROW)
}
const value = (page = one) => page.$eval(SQUARE, (el) => el.getAttribute('aria-valuetext'))
const colour = (page = one) => page.$eval(SQUARE, (el) => getComputedStyle(el).backgroundColor)
const box = (selector: string, page = one) =>
  page.$eval(selector, (el) => {
    const { x, y, width, height } = el.getBoundingClientRect()
    return { x, y, width, height }
  })
const tip = (page = one) => page.$$eval('[data-slot="tooltip"]', (all) => all.map((el) => el.firstChild?.textContent))
const sun = async (page = one) =>
  (await (await page.$('iframe[title="Lake"]'))!.contentFrame()).$eval('.sun', (el) => el.getBoundingClientRect().width)
const saves: string[] = []
one.on('request', (request) => void (request.method() === 'PATCH' && saves.push(request.url())))
async function pull(by: number, page = one) {
  const { x, y, width } = await box(ROW, page)
  await page.mouse.move(x + width / 2, y + 21)
  await page.mouse.down()
  await page.mouse.move(x + width / 2 + by, y + 21, { steps: 4 })
}

console.log('1. the group')
await one.bringToFront()
await check('the first group of the settings', () => one.$eval('[data-right-column] [id$="-content-settings"] section h3', (el) => el.textContent), 'Tune')
await check('its rows, in the order of the frame', () => one.$$eval('[data-tune-row]', (all) => all.map((el) => (el as HTMLElement).dataset.tuneRow)), ['--time', '--mist'])
await check('a row, its line and its square', async () => [(await box(ROW)).height, (await box(`${ROW} [data-tune-line]`)).height, (await box(SQUARE)).width], [42, 2, 11])
await check('white, as the agent left it', () => colour(), 'rgb(255, 255, 255)')

console.log('2. pulling')
const { width } = await box(ROW)
await pull(-width / 4)
await check('a quarter of the line is four hours, and the frame follows', async () => [await value(), await sun(), await sun(two), saves.length], ['12:00', 120, 160, 0])
await one.keyboard.press('Escape')
await one.mouse.up()
await check('Esc puts it back', async () => [await value(), await sun(), saves.length], ['16:00', 160, 0])
await pull(-width / 4)
await one.mouse.up()
await check('kept once, for everybody', async () => [await saved(), await sun(two), saves.length], [['12', '16', true], 120, 1])
await check('yellow for who did it, pink for the other', async () => [await colour(), await colour(two)], ['rgb(255, 255, 45)', 'rgb(243, 196, 212)'])
await two.bringToFront()
await two.hover(SQUARE)
await check('and in words', () => tip(two).then((all) => all[0]!.startsWith('Set by ') && all[0] !== 'Set by you'), true)

console.log('3. the way back')
await one.bringToFront()
const at = await box(`${TICK} span`)
await one.mouse.move(at.x + 0.5, at.y + 5)
await check('what the tick says', () => tip(), ['Back to 16:00, as Claude Code left it'])
await one.mouse.click(at.x + 6, at.y + 5)
await check('a click 6px from it goes back', async () => [await saved(), await colour(), await one.$(TICK)], [['16', '16', false], 'rgb(255, 255, 255)', null])

console.log('4. the number and the keys')
const number = await box(`${ROW} [data-tune-number]`)
await one.mouse.click(number.x + 5, number.y + 8)
await one.keyboard.type('18:45')
await one.keyboard.press('Enter')
await check('18:45 is typed', async () => [await value(), await saved()], ['18:45', ['18.75', '16', true]])
await check('and the row has the focus', () => one.evaluate((s) => document.activeElement === document.querySelector(s), SQUARE), true)
const before = saves.length
const place = await box('iframe[title="Lake"]')
for (let i = 0; i < 6; i++) await one.keyboard.down('ArrowLeft')
await one.keyboard.up('ArrowLeft')
await check('a held arrow, saved once', async () => [await saved(), saves.length - before], [['17.25', '16', true], 1])
await check('and the frame has not moved', () => box('iframe[title="Lake"]'), place)
await one.keyboard.press('Home')
await check('Home', () => value(), '5:00')
await one.keyboard.press('End')
await check('End', () => value(), '21:00')
const mod = await one.evaluate(() => (/mac/i.test(navigator.platform) ? 'Meta' : 'Control'))
await one.keyboard.down(mod as 'Meta')
await one.keyboard.press('z')
await one.keyboard.up(mod as 'Meta')
await check('⌘Z still reaches the canvas', async () => (await value()) !== '21:00', true)

console.log('5. the agent')
await wait(700)
const by = saves.length
/* it draws in pieces, and is at it until its last one: a slow machine has the time to look */
const drawn = html(19, `<p>${'The new lake, drawn by an agent. '.repeat(60)}</p>`)
const cut = drawn.indexOf('The new lake') + 400
await agent('append_frame_html', { html_chunk: drawn.slice(0, cut), start: true })
await check('off while it draws', () => one.$eval(SQUARE, (el) => el.getAttribute('aria-disabled')), 'true')
await one.hover(ROW)
await check('which says so', () => tip(), ['Claude Code is drawing this frame'])
await pull(-60)
await one.mouse.up()
await agent('append_frame_html', { html_chunk: drawn.slice(cut), done: true })
await check('then cyan', () => colour(), 'rgb(16, 203, 255)')
await check('and no hand has stopped it', async () => [await saved(), saves.length - by], [['19', '19', false], 0])
await one.hover(SQUARE)
await check('in words', () => tip(), ['Claude Code has just moved it'])
await (await one.$$('[data-frame-title]'))[1]!.click()
await check('a frame with no slider has no group', () => one.$('[data-tune]'), null)
await (await one.$$('[data-frame-title]'))[0]!.click()
await check('white once it was let go', () => colour(), 'rgb(255, 255, 255)')

console.log('6. locked, and small')
await call(one, 'PATCH', `/api/frames/${frame.id}`, { locked: true })
await check('off in a locked frame', () => one.$eval(SQUARE, (el) => el.getAttribute('aria-disabled')), 'true')
await one.setViewport({ width: 900, height: 900 })
await one.reload()
await one.waitForSelector('input[aria-label="X position"]')
await check('no such group at 900px', () => one.$('[data-tune]'), null)
console.log(bad ? `${bad} NO` : 'all ok')
await browser.close()
process.exit(bad ? 1 : 0)
CHECK
node_modules/.bin/tsx .playwright-mcp/DIA-156/check.mts
FIN_DU_MORCEAU
echo "######## 4. Write the script and run it"
demarrer
( time timeout 1200 bash trial/1-write-the-script-and-run-it.sh ) 2>&1 | tee trial-out/1-write-the-script-and-run-it.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-write-the-script-and-run-it.log
arreter
cat > trial/2-the-pictures.sh <<'FIN_DU_MORCEAU'
cat > .playwright-mcp/DIA-156/shots.mts <<'SHOTS'
/* Throwaway. The pictures of the pull request, on a fresh demo: a canvas of its own, demo data only. */
import { existsSync, mkdirSync } from 'node:fs'
import puppeteer, { type Page } from 'puppeteer-core'

const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const OUT = process.env.OUT ?? '.playwright-mcp/DIA-156'
const CHROME = process.env.CHROME_PATH
if (!CHROME || !existsSync(CHROME)) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
mkdirSync(OUT, { recursive: true })
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))

const slider = (name: string, value: number, ends: string) =>
  `<style data-doop-slider="${name}" data-by="Claude Code" ${ends}>:root{--${name.toLowerCase()}:${value}}</style>`
const PART = 'data-min="0" data-max="100" data-step="1" data-unit="%"'
const LANDSCAPE = `<!doctype html><html><head><title>Lake</title>
${slider('Time', 16, 'data-min="5" data-max="21" data-step="0.25" data-unit="time"')}
${slider('Water', 38, PART)}${slider('Mist', 31, PART)}${slider('Wind', 12, 'data-min="0" data-max="40" data-step="1" data-unit=" km/h"')}
<style>
:root{--late:clamp(0,calc((var(--time) - 13)/8),1)}
body{margin:0;height:100vh;overflow:hidden;position:relative;background:linear-gradient(color-mix(in srgb,#7a6aa8 calc(var(--late)*100%),#9fc9e8),color-mix(in srgb,#f2a65a calc(var(--late)*100%),#eaf4f6) 62%)}
.sun{position:absolute;width:110px;height:110px;border-radius:50%;background:#fff1b8;left:calc((var(--time) - 5)/16*82% + 4%);top:calc(70px + (var(--time) - 13)*(var(--time) - 13)*5px)}
svg{position:absolute;inset:0;width:100%;height:100%}
.water{position:absolute;inset:auto 0 0;height:calc(var(--water)*1%);background:linear-gradient(#2f7f86,#123f52);overflow:hidden}
.water i{position:absolute;left:-10%;width:120%;height:3px;border-radius:2px;background:#ffffff55;transform:rotate(calc(var(--wind)*.12deg))}
.mist{position:absolute;left:0;right:0;top:34%;height:40%;background:linear-gradient(transparent,#fff,transparent);opacity:calc(var(--mist)/100)}
.reed{position:absolute;bottom:0;width:6px;height:210px;background:#1c3a2c;border-radius:3px;transform-origin:bottom;transform:rotate(calc(var(--wind)*1.1deg))}
</style></head><body><div class="sun"></div>
<svg viewBox="0 0 960 640" preserveAspectRatio="none"><path d="M0 420 L170 210 L300 340 L470 150 L690 360 L820 250 L960 380 V640 H0Z" fill="#5d7390"/><path d="M0 470 L220 340 L420 440 L640 330 L960 450 V640 H0Z" fill="#35525c"/></svg>
<div class="water"><i style="top:18%"></i><i style="top:36%"></i><i style="top:60%"></i></div><div class="mist"></div>
<div class="reed" style="left:70px"></div><div class="reed" style="left:96px;height:160px"></div><div class="reed" style="left:128px;height:240px"></div></body></html>`

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
const page: Page = await browser.newPage()
page.setDefaultTimeout(20_000)
await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
await page.setViewport({ width: 1440, height: 900 })
await page.goto(WEB)
const canvasId = await page.evaluate(async (html) => {
  localStorage.setItem('doop-locale', 'en')
  localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  const post = async (url: string, data: object) => {
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) })
    if (!res.ok) throw new Error(`${url}: ${res.status}`)
    return res.json()
  }
  await post('/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' })
  const canvas = await post('/api/canvases', { name: 'Lake at dusk' })
  const frame = await post(`/api/canvases/${canvas.id}/frames`, { name: 'Lake', width: 760, height: 560, html })
  return `${canvas.id}?frame=${frame.id}`
}, LANDSCAPE)
/** A canvas opens on Agent. What is read here is in Settings, the tab beside it. */
async function settings(page: Page) {
  const tab = '[data-right-column] [role="tab"][id$="-trigger-settings"]'
  await page.bringToFront()
  await page.locator(tab).click()
  await page.waitForSelector(`${tab}[aria-selected="true"]`)
}
await page.goto(`${WEB}/c/${canvasId}`)
await settings(page)
await page.waitForSelector('[data-tune-row="--time"]')
const shot = async (name: string) => {
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  await wait(600)
  await page.screenshot({ path: `${OUT}/${name}.png` })
  console.log(`${name}.png`)
}
await wait(1500)
await shot('1-four-numbers-light')

const row = (await (await page.$('[data-tune-row="--time"]'))!.boundingBox())!
await page.mouse.move(row.x + 100, row.y + 21)
await page.mouse.down()
await page.mouse.move(row.x + 100 + (row.width * 2.75) / 16, row.y + 21, { steps: 8 })
await page.mouse.up()
await page.waitForSelector('[data-tune-tick]')
for (const theme of ['light', 'dark']) {
  await page.evaluate((theme) => document.documentElement.classList.toggle('dark', theme === 'dark'), theme)
  await page.mouse.move(700, 780)
  await wait(400)
  await page.hover('[data-tune-tick] span')
  await page.waitForSelector('::-p-text(Back to 16:00)')
  await shot(`${theme === 'light' ? 2 : 3}-set-by-you-${theme}`)
}
await browser.close()
SHOTS
OUT=/tmp/dia156-pictures node_modules/.bin/tsx .playwright-mcp/DIA-156/shots.mts
FIN_DU_MORCEAU
echo "######## 5. The pictures"
demarrer
( time timeout 1200 bash trial/2-the-pictures.sh ) 2>&1 | tee trial-out/2-the-pictures.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/2-the-pictures.log
arreter
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
