set +e
mkdir -p trial-out
bun install --frozen-lockfile
export CHROME_PATH="${CHROME_PATH:-$(./node_modules/.bin/browsers install "chrome@$(cat .chrome-version)" --path "$HOME/.cache/doop-chrome" | sed 's/^[^ ]* //' | tail -1)}"
"$CHROME_PATH" --version

export DEMO_API_PORT=4557
export DEMO_WEB_PORT=4457

demarrer() {
  set -a
export DEMO_API_PORT=4557 DEMO_WEB_PORT=4457
node_modules/.bin/tsx scripts/seed-demo.ts > /tmp/dia157-demo.log 2>&1 &
DEMO_PID=$!
for i in $(seq 1 60); do grep -q 'demo ready' /tmp/dia157-demo.log && break; sleep 2; done; tail -1 /tmp/dia157-demo.log

  set +a
}
arreter() { pkill -f seed-demo; sleep 1; pkill -9 -f 'seed-demo|vite|server/index' ; sleep 1; }
cat > trial/1-the-script.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-157
cat > .playwright-mcp/DIA-157/check.mts <<'CHECK'
/* Throwaway. Reads the four other kinds of "Tune" on the demo through real pages, a real pointer, real keys and the real server:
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

const BY = 'data-by="Claude Code"'
const other = (name: string, kind: string, value: string, options = '') =>
  `<style data-doop-slider="${name}" data-kind="${kind}" ${options && `data-options="${options}"`} ${BY}>:root{--${name.toLowerCase()}:${value}}</style>`
const html = (birds = 'off', more = '') =>
  `<!doctype html><html><head><title>Lake</title>${[
    other('Paint', 'colour', '#1f5c43', '#1F5C43,#ffffff,#000000,#1F5C44,#E8C46A,#8A3324'),
    `<style data-doop-slider="Water" ${BY} data-min="0" data-max="100" data-step="1" data-unit="%">:root{--water:40}</style>`,
    other('Light', 'choice', 'day', 'Day,Night'),
    other('Season', 'choice', 'late-summer', 'Late summer,Winter,Early spring,Dawn'),
    other('Weather', 'choice', 'clear-sky', 'Clear sky,Snow on the mountain top,Fog'),
    other('Birds', 'switch', birds),
    other('Sign', 'word', '"Brightside"'),
  ].join('')}<style>body{margin:0;height:100vh;background:#f3ead8}.sun{width:120px;height:120px;background:var(--paint)}</style></head><body><div class="sun"></div>${more}</body></html>`

const one = await person('/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' })
const two = await person('/api/auth/sign-up/email', { email: 'noe@fieldnote.example', password: 'fieldnote-demo-only', name: 'Noé' })
const canvas = await call(one, 'POST', '/api/canvases', { name: 'Sliders, to throw away' })
const frame = await call(one, 'POST', `/api/canvases/${canvas.id}/frames`, { name: 'Lake', width: 700, height: 500, html: html() })
await call(one, 'POST', `/api/canvases/${canvas.id}/frames`, { name: 'Bare', width: 700, height: 500, html: '<p>None</p>' })
await call(one, 'POST', `/api/canvases/${canvas.id}/members`, { email: 'noe@fieldnote.example' })
const { secret } = await call(one, 'POST', '/api/agent-keys', { name: 'check' })
async function agent(args: object) {
  const res = await fetch(`${WEB}/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${secret}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'set_frame_html', arguments: { agent_name: 'Claude Code', frame_id: frame.id, ...args } } }),
  })
  if (!res.ok) throw new Error(`mcp: ${res.status}`)
}
const saved = async (variable: string) => {
  const slider = readSliders((await call(one, 'GET', `/api/frames/${frame.id}`)).html).sliders.find((s) => s.variable === variable)!
  return [slider.text, slider.setBy !== null]
}
const row = (variable: string) => `[data-tune-row="${variable}"]`
const option = (variable: string, at: number) => `${row(variable)} [role="radio"][aria-posinset="${at}"]`
const SWITCH = `${row('--birds')} [role="switch"]`
const FIELD = `${row('--sign')} input`
const mark = (variable: string) => `${row(variable)} [data-slot="row-mark"]`
for (const page of [one, two]) {
  await page.goto(`${WEB}/c/${canvas.id}?frame=${frame.id}`)
  await settings(page)
  await page.waitForSelector(row('--sign'))
}
const box = (selector: string, page = one) =>
  page.$eval(selector, (el) => {
    const { x, y, width, height } = el.getBoundingClientRect()
    return { x, y, width, height }
  })
const chosen = (variable: string, page = one) =>
  page.$eval(`${row(variable)} [aria-checked="true"]`, (el) => el.textContent || el.getAttribute('aria-label'))
const word = (page = one) => page.$eval(FIELD, (el) => (el as HTMLInputElement).value)
const isOn = (page = one) => page.$eval(SWITCH, (el) => el.getAttribute('aria-checked'))
const colour = async (variable: string, page = one) =>
  (await page.$(mark(variable))) && page.$eval(mark(variable), (el) => getComputedStyle(el).backgroundColor)
const tip = (page = one) => page.$$eval('[data-slot="tooltip"]', (all) => all.map((el) => el.firstChild?.textContent))
const paint = async (page = one) =>
  (await (await page.$('iframe[title="Lake"]'))!.contentFrame()).$eval('.sun', (el) => getComputedStyle(el).backgroundColor)
const focused = (selector: string) =>
  one.evaluate((s) => document.activeElement === document.querySelector(s), selector)
const saves: string[] = []
one.on('request', (request) => void (request.method() === 'PATCH' && saves.push(request.url())))
const MOD = (await one.evaluate(() => (/mac/i.test(navigator.platform) ? 'Meta' : 'Control'))) as 'Meta'
async function undo() {
  await one.keyboard.down(MOD)
  await one.keyboard.press('z')
  await one.keyboard.up(MOD)
}
const YOU = 'rgb(255, 255, 45)'
const OTHER = 'rgb(243, 196, 212)'
const AGENT = 'rgb(16, 203, 255)'
await one.bringToFront()

console.log('1. the five kinds, and their measures')
await check('in the order of the frame', () => one.$$eval('[data-tune-row]', (all) => all.map((el) => (el as HTMLElement).dataset.tuneRow)), ['--paint', '--water', '--light', '--season', '--weather', '--birds', '--sign'])
await check('a swatch of 16px, the next one 24px further', async () => { const [a, b] = [await box(`${option('--paint', 1)} span`), await box(`${option('--paint', 2)} span`)]; return [a.width, a.height, b.x - a.x] }, [16, 16, 24])
await check('a ring round the chosen one alone', () => one.$$eval(`${row('--paint')} [role="radio"] span`, (all) => all.map((el) => getComputedStyle(el).outlineStyle)), ['solid', 'none', 'none', 'none', 'none', 'none'])
await check('segments, a switch, a field', async () => [(await box(`${row('--light')} [role="radiogroup"]`)).height, (await box(SWITCH)).width, (await box(FIELD)).height], [28, 36, 28])

console.log('2. where the options stand')
const lines = (variable: string) =>
  one.$eval(row(variable), (el) => {
    const boxes = [...el.querySelectorAll('[role="radio"]')].map((o) => o.getBoundingClientRect())
    const tops = [...new Set(boxes.map((o) => o.top))]
    const isUnder = boxes[0]!.top > el.firstElementChild!.getBoundingClientRect().bottom - 1
    return [isUnder ? 'under' : 'beside', ...tops.map((top) => boxes.filter((o) => o.top === top).length)]
  })
for (const [size, width, kept] of [['320px', 1440, {}], ['268px', 901, { 'doop:panel-layout': 'floating', 'doop:rulers': '1' }]] as const) {
  await one.evaluate((kept) => Object.entries(kept).forEach(([k, v]) => localStorage.setItem(k, v)), kept)
  await one.setViewport({ width, height: 900 })
  for (const locale of ['en', 'pt-BR']) {
    await one.evaluate((locale) => localStorage.setItem('doop-locale', locale), locale)
    await one.reload()
    await settings(one)
    await one.waitForSelector(row('--sign'))
    const at = `${size}, ${locale}`
    await check(`${at}: six colours and two options beside the name`, async () => [await lines('--paint'), await lines('--light')], [['beside', 6], ['beside', 2]])
    await check(`${at}: four two by two, three two and one`, async () => [await lines('--season'), await lines('--weather')], [['under', 2, 2], ['under', 2, 1]])
    await check(`${at}: the only word cut is longer than half the group, and whole under the pointer`, () => one.$$eval('[data-tune] [role="radio"], [data-tune] [title]:not([role])', (all) => all.flatMap((el) => (el.scrollWidth > el.clientWidth ? [(el as HTMLElement).title] : []))), ['Snow on the mountain top'])
  }
}
await one.evaluate(() => { localStorage.setItem('doop-locale', 'en'); localStorage.removeItem('doop:panel-layout'); localStorage.removeItem('doop:rulers') })
await one.setViewport({ width: 1440, height: 900 })
await one.reload()
await settings(one)
await one.waitForSelector(row('--sign'))

console.log('3. chosen with the pointer, kept at once')
saves.length = 0
await one.click(option('--paint', 1))
await wait(700)
await check('the colour of now writes nothing, though the frame has it in small letters', () => saves.length, 0)
await one.click(option('--paint', 3))
await check('a colour, for everybody', async () => [await saved('--paint'), await paint(two), saves.length], [['#000000', true], 'rgb(0, 0, 0)', 1])
await one.click(option('--season', 4))
await check('an option', async () => [await saved('--season'), await chosen('--season', two), saves.length], [['dawn', true], 'Dawn', 2])
await one.click(SWITCH)
await check('a switch', async () => [await saved('--birds'), await isOn(two), saves.length], [['on', true], 'true', 3])
await one.click(FIELD, { count: 3 })
await one.keyboard.type('Lakeside')
await one.keyboard.press('Enter')
await check('a word with Enter', async () => [await saved('--sign'), await word(two), saves.length], [['"Lakeside"', true], 'Lakeside', 4])
await one.click(FIELD, { count: 3 })
await one.keyboard.type('Seaside')
await one.click(`${row('--sign')} [title="Sign"]`)
await check('a word when one leaves its field', async () => [await saved('--sign'), saves.length], [['"Seaside"', true], 5])
await one.click(FIELD, { count: 3 })
await one.keyboard.type('Hillside')
await one.keyboard.press('Escape')
await wait(700)
await check('Esc gives the word from before', async () => [await word(), await saved('--sign'), saves.length], ['Seaside', ['"Seaside"', true], 5])

console.log('4. who set it, and the way back')
const FOUR = ['--paint', '--season', '--birds', '--sign']
await check('yellow for who did it', () => Promise.all(FOUR.map((v) => colour(v))), FOUR.map(() => YOU))
await check('pink for the other', () => Promise.all(FOUR.map((v) => colour(v, two))), FOUR.map(() => OTHER))
await check('no square while it is the agent’s', () => colour('--light'), null)
const BACK: [string, string, string][] = [
  ['--paint', '#1f5c43', 'Back to #1F5C43, as Claude Code left it'],
  ['--season', 'late-summer', 'Back to Late summer, as Claude Code left it'],
  ['--birds', 'off', 'Back to off, as Claude Code left it'],
  ['--sign', '"Brightside"', 'Back to Brightside, as Claude Code left it'],
]
for (const [variable, text, words] of BACK) {
  const { x, y } = await box(mark(variable))
  await one.mouse.move(x + 5, y + 5)
  await check(`${variable}, its words under the pointer`, () => tip(), [words])
  if (variable === '--birds') {
    await one.focus(SWITCH)
    await one.keyboard.down('Shift')
    await one.keyboard.press('Tab')
    await one.keyboard.up('Shift')
    await check('Tab reaches the square', () => focused(`${row('--birds')} [data-tune-back]`), true)
    await one.keyboard.press('Enter')
  } else await one.mouse.click(x + 5, y + 5)
  await check(`${variable}, ${variable === '--birds' ? 'Enter' : 'a click'} goes back`, async () => [await saved(variable), await colour(variable)], [[text, false], null])
}

console.log('5. the keyboard')
const place = await box('iframe[title="Lake"]')
saves.length = 0
await one.focus(option('--paint', 1))
for (let i = 0; i < 5; i++) await one.keyboard.press('ArrowRight')
await check('five arrows go through the six colours, saved once', async () => [await chosen('--paint'), await saved('--paint'), saves.length], ['#8A3324', ['#8A3324', true], 1])
await undo()
await check('one undo takes them back', () => saved('--paint'), ['#1f5c43', false])
await one.focus(option('--season', 1))
await one.keyboard.press('ArrowRight')
await check('an arrow on the options', () => saved('--season'), ['winter', true])
for (const how of ['reached with Tab', 'just clicked']) {
  if (how === 'just clicked') await one.click(SWITCH)
  else {
    await one.focus(option('--weather', 1))
    await one.keyboard.press('Tab')
  }
  const was = await isOn()
  await one.keyboard.down('Space')
  await one.mouse.move(500, 860)
  const cursor = await one.evaluate(() => getComputedStyle(document.elementFromPoint(500, 860)!).cursor)
  await one.keyboard.up('Space')
  await check(`the space bar turns a switch ${how}, and is not the hand`, async () => [(await isOn()) !== was, cursor.includes('grab')], [true, false])
}
await one.focus(SWITCH)
await one.keyboard.press('Backspace')
for (const key of ['ArrowLeft', 'ArrowUp', 'Home', 'End'] as const) await one.keyboard.press(key)
await check('the frame is there, where it was', () => box('iframe[title="Lake"]'), place)
await check('a screen reader: the name, the choice, how many, who', () => one.$eval(row('--paint'), (el) => {
  const group = el.querySelector('[role="radiogroup"]')!
  const [name, says] = ['aria-labelledby', 'aria-describedby'].map((a) => document.getElementById(group.getAttribute(a)!)!.textContent)
  const on = el.querySelector('[aria-checked="true"]')!
  return [name, on.getAttribute('aria-label'), on.getAttribute('aria-posinset'), on.getAttribute('aria-setsize'), says]
}), ['Paint', '#1F5C43', '1', '6', 'As Claude Code left it'])
await one.focus(FIELD)
await one.keyboard.type('x'.repeat(90))
await check('a word stops at 80', async () => (await word()).length, 80)
await one.keyboard.press('Escape')

console.log('6. the agent')
/* with Layers open, 1200 new lines hold the page at a few images a second, before this change too: the tip would come after
   the drawing. And the pointer moves by itself, since hover() waits for a quiet page */
await one.click('button[aria-label="Layers, assets"]')
await one.mouse.move(500, 500)
await one.mouse.move(500, 480)
await wait(900)
saves.length = 0
const was = await isOn()
const at = await box(SWITCH)
await agent({ html: html(was === 'true' ? 'off' : 'on', Array.from({ length: 1200 }, (_, i) => `<p>Line ${i}</p>`).join('')) })
await check('off while it draws', () => one.$eval(SWITCH, (el) => el.getAttribute('aria-disabled')), 'true')
await one.mouse.move(at.x - 40, at.y + 11)
await check('which says so', () => tip(), ['Claude Code is drawing this frame'])
await one.mouse.click(at.x + 18, at.y + 11)
await check('then cyan', () => colour('--birds'), AGENT)
await check('and no hand has stopped it', async () => [(await isOn()) !== was, saves.length], [true, 0])
await one.hover(mark('--birds'))
await check('in words', () => tip(), ['Claude Code has just moved it'])
await one.click(mark('--birds'))
await wait(700)
await check('a click on it does nothing', async () => [(await isOn()) !== was, saves.length], [true, 0])

console.log('7. locked, and small')
await call(one, 'PATCH', `/api/frames/${frame.id}`, { locked: true })
await check('off in a locked frame', () => one.$$eval('[data-tune] [role="radio"], [data-tune] [role="switch"], [data-tune] input', (all) => all.every((el) => el.getAttribute('aria-disabled') === 'true')), true)
await one.mouse.move(500, 500)
await one.hover(row('--paint'))
await check('which says so', () => tip(), ['This frame is locked'])
const colourNow = await chosen('--paint')
const swatch = await box(option('--paint', 5))
await one.mouse.click(swatch.x + 12, swatch.y + 14)
await wait(700)
await check('and a click changes nothing', async () => [(await chosen('--paint')) === colourNow, saves.length], [true, 1])
await one.setViewport({ width: 900, height: 900 })
await one.reload()
await one.waitForSelector('input[aria-label="X position"]')
await check('no such group at 900px', () => one.$('[data-tune]'), null)
console.log(bad ? `${bad} NO` : 'all ok')
await browser.close()
process.exit(bad ? 1 : 0)
CHECK
node_modules/.bin/tsx .playwright-mcp/DIA-157/check.mts
FIN_DU_MORCEAU
echo "######## 4. The script"
demarrer
( time timeout 1200 bash trial/1-the-script.sh ) 2>&1 | tee trial-out/1-the-script.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-the-script.log
arreter
cat > trial/2-the-pictures.sh <<'FIN_DU_MORCEAU'
cat > .playwright-mcp/DIA-157/shots.mts <<'SHOTS'
/* Throwaway. The pictures of the pull request, on a fresh demo: a canvas of its own, demo data only. */
import { existsSync, mkdirSync } from 'node:fs'
import puppeteer, { type Page } from 'puppeteer-core'

const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const OUT = process.env.OUT ?? '.playwright-mcp/DIA-157'
const CHROME = process.env.CHROME_PATH
if (!CHROME || !existsSync(CHROME)) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
mkdirSync(OUT, { recursive: true })
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))

const slider = (name: string, value: number, ends: string) =>
  `<style data-doop-slider="${name}" data-by="Claude Code" ${ends}>:root{--${name.toLowerCase()}:${value}}</style>`
const other = (name: string, kind: string, value: string, options = '') =>
  `<style data-doop-slider="${name}" data-kind="${kind}" ${options && `data-options="${options}"`} data-by="Claude Code">:root{--${name.toLowerCase()}:${value}}</style>`
const PART = 'data-min="0" data-max="100" data-step="1" data-unit="%"'
const LANDSCAPE = `<!doctype html><html><head><title>Lake</title>
${slider('Time', 16, 'data-min="5" data-max="21" data-step="0.25" data-unit="time"')}
${slider('Water', 38, PART)}
${other('Colour', 'colour', '#2F7F86', '#2F7F86,#1D4E89,#E8C46A,#8A3324')}${other('Season', 'choice', 'summer', 'Summer,Winter')}
${other('Birds', 'switch', 'on')}${other('Sign', 'word', '"Brightside"')}
<style>
:root{--late:clamp(0,calc((var(--time) - 13)/8),1)}
body{margin:0;height:100vh;overflow:hidden;position:relative;background:linear-gradient(color-mix(in srgb,#7a6aa8 calc(var(--late)*100%),#9fc9e8),color-mix(in srgb,#f2a65a calc(var(--late)*100%),#eaf4f6) 62%)}
.sun{position:absolute;width:110px;height:110px;border-radius:50%;background:#fff1b8;left:calc((var(--time) - 5)/16*82% + 4%);top:calc(70px + (var(--time) - 13)*(var(--time) - 13)*5px)}
svg{position:absolute;inset:0;width:100%;height:100%}
.water{position:absolute;inset:auto 0 0;height:calc(var(--water)*1%);background:linear-gradient(var(--colour),color-mix(in srgb,var(--colour) 45%,#0b1c28));overflow:hidden}
.water i{position:absolute;left:-10%;width:120%;height:3px;border-radius:2px;background:#ffffff55;transform:rotate(calc(1.5deg))}
.mist{position:absolute;left:0;right:0;top:34%;height:40%;background:linear-gradient(transparent,#fff,transparent);opacity:.3}
.birds{position:absolute;left:90px;top:90px;font:600 30px system-ui;color:#22323c;letter-spacing:14px;display:none}
.sign{position:absolute;left:390px;bottom:70px;padding:12px 22px;background:#f6efe0;border-radius:4px;font:600 26px system-ui;color:#22323c;box-shadow:0 60px 0 -28px #4a3a28}.sign::after{content:var(--sign)}
@container style(--birds: on){.birds{display:block}}
@container style(--season: winter){svg path{fill:#dfe9ef}svg path+path{fill:#b9cbd6}}
.reed{position:absolute;bottom:0;width:6px;height:210px;background:#1c3a2c;border-radius:3px;transform-origin:bottom;transform:rotate(calc(13deg))}
</style></head><body><div class="sun"></div>
<svg viewBox="0 0 960 640" preserveAspectRatio="none"><path d="M0 420 L170 210 L300 340 L470 150 L690 360 L820 250 L960 380 V640 H0Z" fill="#5d7390"/><path d="M0 470 L220 340 L420 440 L640 330 L960 450 V640 H0Z" fill="#35525c"/></svg>
<div class="water"><i style="top:18%"></i><i style="top:36%"></i><i style="top:60%"></i></div><div class="mist"></div><div class="birds">v v v</div><div class="sign"></div>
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
  const frame = await post(`/api/canvases/${canvas.id}/frames`, { name: 'Lake', width: 760, height: 560, html: '' })
  const { secret } = await post('/api/agent-keys', { name: 'pictures' })
  /* an empty frame, drawn by the agent: its squares are white */
  const agent = async (frame_id: string, html: string) => {
    const res = await fetch('/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${secret}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'set_frame_html', arguments: { agent_name: 'Claude Code', frame_id, html } } }),
    })
    if (!res.ok || (await res.text()).includes('"isError":true')) throw new Error('the agent did not draw')
  }
  await agent(frame.id, html)
  /* then it goes on elsewhere, so the four squares of the lake are the yellow ones */
  const next = await post(`/api/canvases/${canvas.id}/frames`, { name: 'Harbour', width: 760, height: 560, x: 4000, y: 120, html: '' })
  await agent(next.id, '<h1>Harbour</h1>')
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
await page.waitForSelector('[data-tune-row="--sign"] input:not([aria-disabled])')
const shot = async (name: string) => {
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  await wait(600)
  await page.screenshot({ path: `${OUT}/${name}.png` })
  console.log(`${name}.png`)
}

const theme = (name: string) =>
  page.evaluate((isDark) => document.documentElement.classList.toggle('dark', isDark), name === 'dark')
await wait(2500)
await shot('1-five-kinds-light')
await theme('dark')
await shot('2-five-kinds-dark')
await theme('light')
const row = (name: string) => `[data-tune-row="--${name}"]`
await page.click(`${row('colour')} [aria-posinset="2"]`)
await page.click(`${row('season')} [aria-posinset="2"]`)
await page.click(`${row('birds')} [role="switch"]`)
await page.click(`${row('sign')} input`, { count: 3 })
await page.keyboard.type('Lakeside')
await page.keyboard.press('Enter')
/* the focus leaves the group: no ring but the one of the chosen colour */
await page.evaluate(() => (document.activeElement as HTMLElement).blur())
await wait(1500)
for (const name of ['light', 'dark']) {
  await theme(name)
  await page.mouse.move(700, 780)
  await wait(400)
  await page.hover(`${row('sign')} [data-tune-back]`)
  await page.waitForSelector('::-p-text(Back to Brightside)')
  await shot(`${name === 'light' ? 3 : 4}-set-by-you-${name}`)
}
await browser.close()
SHOTS
node_modules/.bin/tsx .playwright-mcp/DIA-157/shots.mts
FIN_DU_MORCEAU
echo "######## 5. The pictures"
demarrer
( time timeout 1200 bash trial/2-the-pictures.sh ) 2>&1 | tee trial-out/2-the-pictures.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/2-the-pictures.log
arreter
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
