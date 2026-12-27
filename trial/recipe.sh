set +e
mkdir -p trial-out
bun install --frozen-lockfile
export CHROME_PATH="${CHROME_PATH:-$(./node_modules/.bin/browsers install "chrome@$(cat .chrome-version)" --path "$HOME/.cache/doop-chrome" | sed 's/^[^ ]* //' | tail -1)}"
"$CHROME_PATH" --version

export DEMO_API_PORT=4561
export DEMO_WEB_PORT=4461

demarrer() {
  set -a
export DEMO_API_PORT=4561 DEMO_WEB_PORT=4461
node_modules/.bin/tsx scripts/seed-demo.ts > /tmp/dia161-demo.log 2>&1 &
DEMO_PID=$!
for i in $(seq 1 60); do grep -q 'demo ready' /tmp/dia161-demo.log && break; sleep 2; done; tail -1 /tmp/dia161-demo.log

  set +a
}
arreter() { pkill -f seed-demo; sleep 1; pkill -9 -f 'seed-demo|vite|server/index' ; sleep 1; }
cat > trial/1-write-the-scripts-and-check.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-161
cat > .playwright-mcp/DIA-161/kit.mts <<'KIT'
/* Throwaway. What check.mts, shots.mts, measure.mts and phone.mts share: the demo, frames of one's own, a real pointer. */
import { existsSync } from 'node:fs'
import puppeteer, { type Page } from 'puppeteer-core'

export const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const CHROME = process.env.CHROME_PATH
if (!CHROME || !existsSync(CHROME)) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
export const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
export const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
export type Any = Record<string, any>

const PX = 'data-min="0" data-max="40" data-step="1" data-unit="px"'
const number = (name: string, value: number, more = '') =>
  `<style data-doop-slider="${name}" data-by="Claude Code" ${PX} ${more}>:root{--${name.toLowerCase()}:${value}}</style>`
export const COLOURS = ['#1f3d73', '#1f5c43', '#8a3324', '#573a77']
/** The three sliders of every frame here. */
export const three = (corners: number, space = 18, colour = COLOURS[0], more = '') =>
  `${number('Corners', corners, more)}${number('Space', space)}<style data-doop-slider="Colour" data-kind="colour" data-by="Claude Code" data-options="${COLOURS}">:root{--colour:${colour}}</style>`

export const call = (page: Page, method: string, url: string, data?: object): Promise<any> =>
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
/** A browser of its own, signed in to the demo. */
export async function person(width = 1440, kept: Record<string, string> = {}): Promise<Page> {
  const page = await (await browser.createBrowserContext()).newPage()
  page.setDefaultTimeout(10_000)
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.setViewport({ width, height: 900 })
  await page.goto(WEB)
  await page.evaluate((kept) => {
    const all = { 'doop-locale': 'en', 'doop:onboarding': '{"dismissed":true}', 'doop:right-column': 'open', ...kept }
    for (const [key, value] of Object.entries(all)) localStorage.setItem(key, value)
  }, kept)
  await call(page, 'POST', '/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' })
  return page
}
/** A canvas opens on Agent. What is read here is in Settings, the tab beside it. */
export async function settings(page: Page) {
  const tab = '[data-right-column] [role="tab"][id$="-trigger-settings"]'
  await page.bringToFront()
  await page.locator(tab).click()
  await page.waitForSelector(`${tab}[aria-selected="true"]`)
}
export type New = { name: string; x: number; y?: number; width?: number; height?: number; html: string }
/** A canvas with these frames on it, open, with nothing picked. */
export async function draw(page: Page, name: string, frames: New[]): Promise<{ id: string; frames: Any[] }> {
  const canvas = await call(page, 'POST', '/api/canvases', { name })
  const made: Any[] = []
  for (const frame of frames)
    made.push(await call(page, 'POST', `/api/canvases/${canvas.id}/frames`, { y: 0, width: 300, height: 240, ...frame }))
  await page.goto(`${WEB}/c/${canvas.id}`)
  await page.waitForSelector('[data-frame-name]')
  await settings(page)
  return { id: canvas.id, frames: made }
}
export const row = (name = 'corners') => `[data-tune="shared"] [data-tune-row="--${name}"]`
export const square = (name?: string) => `${row(name)} [role="slider"]`
/** Pick these frames by their names over them, by their place on the canvas. */
export async function pick(page: Page, count: number) {
  for (let at = 0; at < count; at++) {
    if (at) await page.keyboard.down('Shift')
    await (await page.$$('[data-frame-name]'))[at]!.click()
    if (at) await page.keyboard.up('Shift')
  }
  await page.waitForSelector('[data-right-column="frames"]')
}
/** Press on a row and go this part of its width. The hand is still down. */
export async function pull(page: Page, by: number, steps = 8, name?: string) {
  const { x, y, width } = (await (await page.$(row(name)))!.boundingBox())!
  await page.mouse.move(x + 60, y + 21)
  await page.mouse.down()
  await page.mouse.move(x + 60 + by * width, y + 21, { steps })
  await wait(80)
}
export async function chord(page: Page, key: string, shift = false) {
  const mod = await page.evaluate(() => (/mac/i.test(navigator.platform) ? 'Meta' : 'Control'))
  await page.keyboard.down(mod)
  if (shift) await page.keyboard.down('Shift')
  await page.keyboard.press(key as 'z')
  if (shift) await page.keyboard.up('Shift')
  await page.keyboard.up(mod)
}
/** The value of a slider in the HTML of each frame, as the server has it. */
export async function saved(page: Page, canvasId: string, name = 'corners'): Promise<string[]> {
  const { frames } = await call(page, 'GET', `/api/canvases/${canvasId}`)
  return frames.map((frame: Any) => new RegExp(`:root\\{--${name}:([^}]*)\\}`).exec(frame.html)?.[1] ?? '-')
}
KIT
cat > .playwright-mcp/DIA-161/check.mts <<'CHECK'
/* Throwaway. One slider of several frames, pulled on the demo: real pages, keys and server. One line for each thing. */
import type { Page } from 'puppeteer-core'
import { browser, call, chord, COLOURS, draw, person, pick, pull, row, saved, settings, square, three, wait, type Any } from './kit.mts'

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
const other = (name: string, kind: string, value: string, options = '') =>
  `<style data-doop-slider="${name}" data-kind="${kind}" ${options && `data-options="${options}"`} data-by="Claude Code">:root{--${name.toLowerCase()}:${value}}</style>`
const html = (corners: number, more = '', colour = COLOURS[0]) =>
  `<!doctype html><html><head>${three(corners, 18, colour)}${more}<style>body{margin:0;background:#f3ead8}.c{margin:40px;height:120px;background:var(--colour);border-radius:calc(var(--corners)*1px)}</style></head><body><div class="c"></div></body></html>`
const line = (count: number, make: (at: number) => string) =>
  Array.from({ length: count }, (_, at) => ({ name: `Page ${at + 1}`, x: at * 340, html: make(at) }))
const text = (page: Page, selector: string) => page.$eval(selector, (el) => el.textContent)
const number = (page: Page) => text(page, `${row()} [data-tune-number]`)
const heads = (page: Page) => page.$$eval('[data-right-column] [id$="-content-settings"] h3', (all) => all.map((el) => el.textContent))
const said = (page: Page) => text(page, '[data-tune-says="pull"] [data-tune-how]')
const now = (page: Page) => page.$eval(square(), (el) => el.getAttribute('aria-valuenow'))
const drawn = async (page: Page, name: string) =>
  (await (await page.$(`iframe[title="${name}"]`))!.contentFrame())!.$eval('.c', (el) => getComputedStyle(el).borderTopLeftRadius)
const patches = (page: Page) => {
  const all: string[] = []
  page.on('request', (one) => {
    if (one.method() === 'PATCH') all.push(one.url().split('/').pop()!)
  })
  return all
}

const page = await person()
const sent = patches(page)

/* ---- 1 to 3, 5 to 12: four frames, three of them picked ---- */
let canvas = await draw(page, 'Four', line(4, (at) => html([12, 20, 12, 10][at]!)))
await check('3. nothing picked, the group of the page', () => heads(page), ['Background', 'Tune the whole app'])
await check('3. it speaks of the four', () => number(page), '10 to 20px')
await pick(page, 3)
await check('2. three picked: how many, then "Tune"', () => text(page, '[data-right-column]').then((all) => /3 frames[\s\S]*Tune/.test(all!)), true)
await check('5. the two values', () => number(page), '12 to 20px')
await check('5. the square is on the highest', () => now(page), '20')
await page.hover(square())
await check('7. under the pointer', () => page.$$eval('[data-slot="tooltip"]', (all) => all.map((el) => el.firstChild?.textContent)), ['20px, as Claude Code left it'])
sent.length = 0
await pull(page, 0.25)
const pulled = (await now(page))!
await check('10. the hand starts from the highest', async () => Number(pulled) > 25, true)
await check('9. frame 1 follows', () => drawn(page, 'Page 1'), `${pulled}px`)
await check('9. frame 3 follows', () => drawn(page, 'Page 3'), `${pulled}px`)
await check('9. frame 4, not picked, does not', () => drawn(page, 'Page 4'), '10px')
await check('11. the line above the bar', () => said(page), 'The 3 frames follow while you pull.')
await check('9. nothing is sent while one pulls', async () => sent.length, 0)
await page.mouse.up()
await check('9. all three are saved, and only they', () => saved(page, canvas.id), [pulled, pulled, pulled, '10'])
await check('9. one save for each', async () => [sent.length, new Set(sent).size], [3, 3])
await check('7. the square is yours', () => page.$eval(square(), (el) => (el as HTMLElement).dataset.tuneSquare), 'you')
await chord(page, 'z')
await check('12. ⌘Z: each its own', () => saved(page, canvas.id), ['12', '20', '12', '10'])
await chord(page, 'z', true)
await check('12. ⇧⌘Z: all again', () => saved(page, canvas.id), [pulled, pulled, pulled, '10'])
await chord(page, 'z')
await check('12. ⌘Z again', () => saved(page, canvas.id), ['12', '20', '12', '10'])
await page.focus(square())
await page.keyboard.press('ArrowRight')
await check('10. an arrow goes on from the highest', () => saved(page, canvas.id), ['21', '21', '21', '10'])
await chord(page, 'z')
await check('12. back', () => saved(page, canvas.id), ['12', '20', '12', '10'])
await page.click(`${row()} [data-tune-number]`)
await check('10. a click on the two values opens an empty field', () => page.$eval(`${row()} input`, (el) => (el as HTMLInputElement).value), '')
await page.keyboard.type('30')
sent.length = 0
await page.keyboard.press('Enter')
await check('10. what is typed goes to all', () => saved(page, canvas.id), ['30', '30', '30', '10'])
await page.keyboard.press('Escape')
await page.mouse.click(700, 80)

/* ---- 8: the tick ---- */
canvas = await draw(page, 'Tick', line(3, () => html(12)))
await page.waitForSelector(square())
await check('8. no tick while nothing has changed', () => page.$(`${row()} [data-tune-tick]`).then(Boolean), false)
await pull(page, 0.25)
await page.mouse.up()
await check('8. a tick once one has', () => page.waitForSelector(`${row()} [data-tune-tick]`).then(Boolean), true)
const tick = (await (await page.$(`${row()} [data-tune-tick]`))!.boundingBox())!
await page.mouse.click(tick.x + tick.width / 2, tick.y + tick.height / 2)
await check('8. a click on it brings all back', () => saved(page, canvas.id), ['12', '12', '12'])

/* ---- 5, 8, 10: the four other kinds, when they do not agree ---- */
const kinds = (season: string, birds: string, sign: string) =>
  other('Season', 'choice', season, 'Summer,Winter') + other('Birds', 'switch', birds) + other('Sign', 'word', `"${sign}"`)
canvas = await draw(page, 'Kinds', line(2, (at) => html(12, at ? kinds('winter', 'on', 'Two') : kinds('summer', 'off', 'One'), COLOURS[at])))
await page.waitForSelector(row('birds'))
const chosen = (name: string) => page.$$eval(`${row(name)} [aria-checked="true"]`, (all) => all.length)
await check('5. no colour is chosen', () => chosen('colour'), 0)
await check('5. no option is chosen', () => chosen('season'), 0)
await check('5. the switch says mixed', () => text(page, row('birds')).then((all) => all!.includes('mixed')), true)
await check('5. the word is an empty field that says mixed', () => page.$eval(`${row('sign')} input`, (el) => [(el as HTMLInputElement).value, (el as HTMLInputElement).placeholder]), ['', 'mixed'])
await page.click(`${row('birds')} [role="switch"]`)
await check('10. the first press turns all on', () => saved(page, canvas.id, 'birds'), ['on', 'on'])
await page.click(`${row('colour')} [role="radio"]:nth-of-type(3)`)
await check('9. a colour goes to both', () => saved(page, canvas.id, 'colour').then((all) => new Set(all).size), 1)
await check('8. its 8px square, now that they agree', () => page.$(`${row('colour')} [data-tune-setter]`).then(Boolean), true)
await page.click(`${row('sign')} input`)
await page.keyboard.type('Three')
await page.keyboard.press('Enter')
await check('9. a word goes to both', () => saved(page, canvas.id, 'sign'), ['"Three"', '"Three"'])

/* ---- 1, 6: what is shared, and what is not ---- */
const ends = (low: number, high: number, step: number, unit: string, value: number) =>
  `<!doctype html><html><head><style data-doop-slider="Size" data-min="${low}" data-max="${high}" data-step="${step}" data-unit="${unit}">:root{--size:${value}}</style></head><body></body></html>`
await draw(page, 'Ends', [
  { name: 'A', x: 0, html: ends(0, 40, 1, 'px', 20) },
  { name: 'B', x: 340, html: ends(10, 60, 5, 'px', 30) },
])
await page.waitForSelector(row('size'))
await check('6. the ends that suit both', () => page.$eval(square('size'), (el) => [el.getAttribute('aria-valuemin'), el.getAttribute('aria-valuemax')]), ['10', '40'])
await draw(page, 'Units', [
  { name: 'A', x: 0, html: ends(0, 40, 1, 'px', 20) },
  { name: 'B', x: 340, html: ends(0, 40, 1, '%', 30) },
])
await wait(1500)
await check('3. nothing shared, no group', () => heads(page), ['Background'])
await pick(page, 2)
await check('2. nothing shared, only how many', () => page.$('[data-tune]').then(Boolean), false)

/* ---- 4, 11, 13: five on a page, one hidden, one locked, one approved, one that the server refuses ---- */
canvas = await draw(page, 'Five', line(5, () => html(12)))
const [first, second, third, , fifth] = canvas.frames as Any[]
await call(page, 'PATCH', `/api/frames/${fifth!.id}`, { hidden: true })
await call(page, 'PATCH', `/api/frames/${first!.id}`, { locked: true })
await call(page, 'PUT', `/api/frames/${second!.id}/approval`, { status: 'ready_for_dev', expectedUpdatedAt: second!.updatedAt })
await page.reload()
await settings(page)
await page.waitForSelector(square())
let refuse = true
await page.setRequestInterception(true)
page.on('request', (one) =>
  refuse && one.method() === 'PATCH' && one.url().endsWith(third!.id)
    ? void one.respond({ status: 403, contentType: 'application/json', body: '{"error":"no"}' })
    : void one.continue(),
)
await pull(page, 0.25)
const five = (await now(page))!
await check('4, 11. the hidden one counts, the locked one does not', () => said(page), 'The 4 frames follow while you pull. 1 of them is approved, and goes back to review.')
await page.mouse.up()
await check('13. the others keep the new value', () => saved(page, canvas.id), ['12', five, '12', five, five])
await check('13. one notice names it', () => page.$eval('body', (el) => el.innerText.includes('“Corners” could not be changed in Page 3.')), true)
await check('11. the approved one goes back to review', () => call(page, 'GET', `/api/frames/${second!.id}`).then((one) => one.approval?.status), 'needs_review')
refuse = false

/* ---- a frame taken from under the hand ---- */
await pull(page, 0.1)
const kept = (await now(page))!
await call(page, 'PATCH', `/api/frames/${second!.id}`, { locked: true })
await check('4. locked under the hand, it leaves the row', () => said(page), 'The 3 frames follow while you pull.')
await page.mouse.up()
await check('4. and is not written', () => saved(page, canvas.id), ['12', five, kept, kept, kept])

/* ---- one that has the value is not written ---- */
canvas = await draw(page, 'Same', line(3, (at) => html(at === 1 ? 30 : 12)))
const same = canvas.frames[1]!
await call(page, 'PUT', `/api/frames/${same.id}/approval`, { status: 'ready_for_dev', expectedUpdatedAt: same.updatedAt })
await page.waitForSelector(square())
sent.length = 0
await page.click(`${row()} [data-tune-number]`)
await page.keyboard.type('30')
await page.keyboard.press('Enter')
await check('9. all have 30', () => saved(page, canvas.id), ['30', '30', '30'])
await check('9. two saves: one had it already', async () => sent.length, 2)
await check('9. and that one stays approved', () => call(page, 'GET', `/api/frames/${same.id}`).then((one) => one.approval?.status), 'ready_for_dev')

/* ---- 15: a phone ---- */
for (const width of [900, 390]) {
  const small = await person(width)
  await small.goto(page.url())
  await small.waitForSelector('[data-frame-name]')
  await wait(1200)
  await check(`15. no row for several at ${width}px`, () => small.$('[data-tune]').then(Boolean), false)
}
console.log(bad ? `${bad} NO` : 'all right')
await browser.close()
process.exitCode = bad ? 1 : 0
CHECK
node_modules/.bin/tsx .playwright-mcp/DIA-161/check.mts
FIN_DU_MORCEAU
echo "######## 4. Write the scripts and check"
demarrer
( time timeout 1200 bash trial/1-write-the-scripts-and-check.sh ) 2>&1 | tee trial-out/1-write-the-scripts-and-check.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-write-the-scripts-and-check.log
arreter
cat > trial/2-the-pictures.sh <<'FIN_DU_MORCEAU'
cat > .playwright-mcp/DIA-161/shots.mts <<'SHOTS'
/* Throwaway. The three pictures of the pull request, on a fresh demo. Demo data only. */
import { mkdirSync } from 'node:fs'
import { browser, call, COLOURS, draw, person, pick, pull, square, three, wait } from './kit.mts'

const OUT = process.env.OUT ?? '.playwright-mcp/DIA-161'
mkdirSync(OUT, { recursive: true })

const LOOK = `<style>
*{box-sizing:border-box}body{margin:0;height:100vh;overflow:hidden;background:#f7f4ec;color:#1b201d;font-family:system-ui,sans-serif;font-size:15px;line-height:22px}
nav{display:flex;align-items:center;gap:28px;height:64px;padding:0 48px;font-size:14px}nav b{margin-right:auto;font-size:16px}
main{padding:48px;display:grid;gap:calc(var(--space)*1px);align-content:start}
h1{margin:0;font-size:46px;line-height:50px;font-weight:650;letter-spacing:-1.2px;max-width:560px}p{margin:0;max-width:460px;color:#57605a}
.go{display:inline-block;padding:11px 20px;background:var(--colour);color:#fff;font-weight:600;border-radius:calc(var(--corners)*.6px);justify-self:start}
.card{background:#fff;border:1px solid #e5dfd0;padding:24px;border-radius:calc(var(--corners)*1px)}.card.on{background:var(--colour);color:#fff;border-color:transparent}.on p{color:#ffffffcc}
.row{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:calc(var(--space)*1px)}h2{margin:0 0 6px;font-size:18px}
.picture{height:270px;border-radius:calc(var(--corners)*1px);background:var(--colour);overflow:hidden}.picture svg{display:block;width:100%;height:100%}
.field{height:44px;border:1px solid #cfc8b6;background:#fff;border-radius:calc(var(--corners)*.6px);padding:10px 14px;color:#8a8f8a;max-width:420px}
</style>`
const site = (corners: number, body: string, more = '') =>
  `<!doctype html><html><head>${three(corners, 18, COLOURS[1], more)}${LOOK}</head><body><nav><b>Fieldnote</b><span>Templates</span><span>Pricing</span><span>Customers</span></nav><main>${body}</main></body></html>`
const card = (title: string, text: string, on = false) => `<div class="card ${on ? 'on' : ''}"><h2>${title}</h2><p>${text}</p></div>`
const HILLS = '<svg viewBox="0 0 800 270" preserveAspectRatio="none"><circle cx="600" cy="80" r="40" fill="#e8c46a"/><path d="M0 230 190 90 330 190 480 70 800 240V270H0Z" fill="#ffffff40"/><path d="M0 270 260 170 460 250 640 160 800 230V270Z" fill="#00000030"/></svg>'
const PAGES = (values: number[], mine = -1) =>
  [
    ['Home', `<h1>Every interview, easy to find again.</h1><p>Fieldnote writes down your calls and tags what people said.</p><span class="go">Start free</span><div class="row">${card('Discovery, Lena', '“It has to work offline.”')}${card('Usability, Sam', '“I copied every row by hand.”')}${card('Churn, Marco', '“An export I can use.”')}</div>`],
    ['Pricing', `<h1>Pricing that grows with you</h1><p>Free for your first ten interviews.</p><div class="row">${card('Starter, €0', 'Ten interviews, one board.')}${card('Team, €24', 'Unlimited interviews and tags.', true)}${card('Company', 'Single sign-on and a contract.')}</div><span class="go">Choose a plan</span>`],
    ['Customers', `<div class="picture">${HILLS}</div><h1>How Brightside runs 40 visits a month</h1><p>Three researchers, one board, no spreadsheet.</p>`],
    ['Sign up', '<h1>Name your workspace</h1><p>Your team will find every interview here.</p><div class="field">Northwind research</div><div class="field">you@northwind.example</div><span class="go">Continue</span>'],
    ['Templates', `<h1>Start from a template</h1><div class="row">${card('Discovery call', 'Twelve questions.')}${card('Usability test', 'Five tasks and notes.', true)}</div><div class="row">${card('Diary study', 'One week, one page a day.')}${card('Exit interview', 'Eight questions.')}</div>`],
  ].map(([name, body], at) => ({
    name: name!,
    x: (at % 3) * 1040,
    y: Math.floor(at / 3) * 800,
    width: 960,
    height: 680,
    html: site(values[at]!, body!, at === mine ? 'data-left="12" data-set-by="ME"' : ''),
  }))

const page = await person()
/* the numbers of the head (who is here) are those of the demo */
const shot = async (name: string) => {
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  await wait(700)
  await page.screenshot({ path: `${OUT}/${name}.png` })
  console.log(`${name}.png`)
}
const me = (await call(page, 'GET', '/api/auth/get-session')).user.id as string

await draw(
  page,
  'Fieldnote site',
  PAGES([12, 20, 12, 12, 12], 1).map((one) => ({ ...one, html: one.html.replace('"ME"', `"${me}"`) })),
)
await wait(1500)
await pick(page, 3)
await page.mouse.move(700, 760)
await page.waitForSelector(square())
await shot('1-three-picked-light')

const { frames } = await draw(page, 'Fieldnote site', PAGES([12, 12, 12, 12, 12]))
await call(page, 'PUT', `/api/frames/${frames[1]!.id}/approval`, { status: 'ready_for_dev', expectedUpdatedAt: frames[1]!.updatedAt })
await page.waitForSelector(square())
await wait(1500)
for (const theme of ['light', 'dark']) {
  await page.evaluate((theme) => document.documentElement.classList.toggle('dark', theme === 'dark'), theme)
  await pull(page, 0.45)
  await shot(`${theme === 'light' ? 2 : 3}-page-pulled-${theme}`)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await wait(300)
}
await browser.close()
SHOTS
node_modules/.bin/tsx .playwright-mcp/DIA-161/shots.mts
FIN_DU_MORCEAU
echo "######## 5. The pictures"
demarrer
( time timeout 1200 bash trial/2-the-pictures.sh ) 2>&1 | tee trial-out/2-the-pictures.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/2-the-pictures.log
arreter
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
