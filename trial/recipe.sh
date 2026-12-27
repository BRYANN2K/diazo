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
node_modules/.bin/tsx scripts/seed-demo.ts > /tmp/dia164-check.log 2>&1 &
DEMO_PID=$!
for i in $(seq 1 60); do grep -q 'demo ready' /tmp/dia164-check.log && break; sleep 2; done; tail -1 /tmp/dia164-check.log

  set +a
}
arreter() { pkill -f seed-demo; sleep 1; pkill -9 -f 'seed-demo|vite|server/index' ; sleep 1; }
cat > trial/1-write-the-script-and-run-it.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-164
cat > .playwright-mcp/DIA-164/check.mts <<'CHECK'
/* Throwaway. Reads the red of a slider on the demo through real pages, a real pointer, real keys and the
   real server: an editor, somebody who can only look, and an agent by MCP. Demo data only. */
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

/** Read until it is what it should be, for twelve seconds at most. */
async function check(what: string, read: () => unknown, wanted: unknown) {
  const until = Date.now() + 12_000
  let got: unknown
  do {
    try { got = await read() } catch (error) { got = String(error).split('\n')[0] }
    if (JSON.stringify(got) === JSON.stringify(wanted)) break
    await wait(100)
  } while (Date.now() < until)
  const right = JSON.stringify(got) === JSON.stringify(wanted)
  if (!right) bad++
  console.log(`${right ? 'ok ' : 'NO '} ${what}: ${JSON.stringify(got)}${right ? '' : `, not ${JSON.stringify(wanted)}`}`)
}
const call = (page: Page, method: string, url: string, data?: object): Promise<Any> =>
  page.evaluate(async (m, u, d) => {
    const res = await fetch(u, { method: m, headers: { 'content-type': 'application/json' }, ...(d ? { body: JSON.stringify(d) } : {}) })
    if (!res.ok) throw new Error(`${m} ${u}: ${res.status} ${await res.text()}`)
    return res.json()
  }, method, url, data)
async function person(url: string, body: object, locale = 'en'): Promise<Page> {
  const page = await (await browser.createBrowserContext()).newPage()
  page.setDefaultTimeout(15_000)
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.setViewport({ width: 1440, height: 900 })
  await page.goto(WEB)
  await page.evaluate((locale) => {
    localStorage.setItem('doop-locale', locale)
    localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  }, locale)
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

const slider = (name: string, value: number, min = 0, max = 100, more = '') =>
  `<style data-doop-slider="${name}" data-by="Claude Code" data-min="${min}" data-max="${max}" data-step="1" ${more}>:root{--${name.toLowerCase()}:${value}}</style>`
/* five letters of 1em each, in a card that has room for 72.5px of them on a phone: 72 holds and 73 is cut */
const html = (title = 48, words = 'Boats leave') => `<!doctype html><html><head><title>Harbour</title>
${slider('Title', title, 24, 96, title === 48 ? '' : 'data-left="48"')}${slider('Card', 40)}${slider('Mist', 31)}<style>
body{margin:0;font:16px Arial} .big{overflow:hidden;width:600px} h1{margin:0;height:100px;font-size:calc(var(--title)*1px)}
h1 i{display:inline-block;width:1em;text-align:right} p{position:absolute;margin:0;top:200px;left:calc(var(--card)*1px - 12px)}
@media (max-width:400px){.big{width:362.5px}}</style></head><body>
<div class="big"><h1 style="white-space:nowrap"><i>B</i><i>O</i><i>A</i><i>T</i><i>S</i></h1></div><p>${words}</p></body></html>`

const signIn = ['/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' }] as const
const one = await person(...signIn)
const looker = await person('/api/auth/sign-up/email', { email: 'noe@fieldnote.example', password: 'fieldnote-demo-only', name: 'Noé' })
const canvas = await call(one, 'POST', '/api/canvases', { name: 'Red, to throw away' })
const add = (name: string, html: string) => call(one, 'POST', `/api/canvases/${canvas.id}/frames`, { name, width: 700, height: 500, html })
const frame = await add('Harbour', html())
const bare = await add('Bare', '<h1>None</h1>')
await call(one, 'PATCH', `/api/canvases/${canvas.id}`, { linkAccess: 'view' })
const { secret } = await call(one, 'POST', '/api/agent-keys', { name: 'check' })
async function agent(name: string, args: object): Promise<string> {
  const res = await fetch(`${WEB}/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${secret}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  })
  const text = await res.text()
  const { result } = JSON.parse(text.startsWith('{') ? text : /^data: (.*)$/m.exec(text)![1]!) as Any
  if (result.isError) throw new Error(`${name}: ${result.content[0].text}`)
  return result.content.map((c: Any) => c.text ?? '').join('\n')
}

const TITLE = '[data-tune-row="--title"]'
const CARD = '[data-tune-row="--card"]'
const MIST = '[data-tune-row="--mist"]'
const RED = '[data-tune-break]'
const PAST = 'Past 72, the title is cut on a phone.'
const asked: Any[] = []
const told: string[] = []
one.on('request', (r) => void (r.url().endsWith('/checks') && asked.push({ frame: r.url().split('/').at(-2) === frame.id ? 'Harbour' : 'Bare', ...JSON.parse(r.postData() ?? '{}') })))
const cdp = await one.createCDPSession()
await cdp.send('Network.enable')
cdp.on('Network.webSocketFrameReceived', ({ response }) => {
  if (!response.payloadData.startsWith('{')) return
  const message = JSON.parse(response.payloadData) as Any
  if (message.type === 'frame:checks' && message.frameId === frame.id) told.push(message.checks.sliders ? 'with the red' : 'without')
})
const box = (selector: string, page = one) => page.$eval(selector, (el) => { const { x, y, width, height } = el.getBoundingClientRect(); return { x, y, width, height } })
const value = () => one.$eval(`${TITLE} [role="slider"]`, (el) => el.getAttribute('aria-valuetext'))
const words = (row = TITLE, page = one) => page.$eval(`${row} [role="status"]`, (el) => (el as HTMLElement).innerText)
const numberColour = (row = TITLE) => one.$eval(`${row} [data-tune-number]`, (el) => getComputedStyle(el).color)
const tip = () => one.$$eval('[data-slot="tooltip"]', (all) => all.map((el) => el.firstChild?.textContent))
const saved = async () => readSliders((await call(one, 'GET', `/api/frames/${frame.id}`)).html).sliders[0]!.text
const reds = (page = one) => page.$$eval(RED, (all) => all.length)
/** The colour that is really on the screen at a point. */
async function pixel(x: number, y: number) {
  const png = await one.screenshot({ clip: { x: Math.round(x), y: Math.round(y), width: 1, height: 1 }, encoding: 'base64' })
  return one.evaluate(async (src) => {
    const image = new Image(); image.src = `data:image/png;base64,${src}`; await image.decode()
    const c = new OffscreenCanvas(1, 1).getContext('2d')!; c.drawImage(image, 0, 0)
    return [...c.getImageData(0, 0, 1, 1).data].slice(0, 3).join()
  }, png as string)
}
const DANGER = '180,35,44'

console.log('1. tried once the rows show')
await one.goto(`${WEB}/c/${canvas.id}`)
await one.waitForSelector('[data-frame-title]')
await check('checked as before when nobody picks it', () => asked.filter((a) => a.frame === 'Harbour'), [{ frame: 'Harbour', force: false, sliders: false }])
await check('and nothing is tried', () => told, ['without'])
await one.goto(`${WEB}/c/${canvas.id}?frame=${frame.id}`)
await settings(one)
await one.waitForSelector(TITLE)
await check('picked, it is tried, though its checks were there', () => told.at(-1), 'with the red')
await check('two numbers break, each at one end', () => one.$$eval(RED, (all) => all.map((el) => `${(el.closest('[data-tune-row]') as HTMLElement).dataset.tuneRow} ${(el as HTMLElement).dataset.tuneBreak}`)), ['--title past', '--card under'])

console.log('2. the line')
const line = await box(`${TITLE} [data-tune-line]`)
const at = (n: number, from = 24, to = 96) => line.x + 5.5 + ((n - from) / (to - from)) * (line.width - 11)
await one.mouse.move(700, 780)
await check('red past 72, at the end too, and grey before', async () => [await pixel(at(74), line.y), await pixel(line.x + line.width - 2, line.y), (await pixel(at(68), line.y)) === DANGER], [DANGER, DANGER, false])
await check('no sentence while the value holds', () => words(), '')
await one.mouse.move(at(85), line.y + 1)
await check('the sentence under the pointer, on the red', tip, [PAST])
await one.mouse.move(700, 780)

console.log('3. with the keys')
await one.focus(`${TITLE} [role="slider"]`)
for (let i = 48; i < 72; i++) await one.keyboard.press('ArrowRight')
const ink = await numberColour(MIST)
await check('72 holds', async () => [await value(), await words(), (await numberColour()) === ink], ['72', '', true])
const still = async () => [(await box(`${TITLE} [data-tune-number]`)).y, (await box(`${TITLE} [role="slider"]`)).y, (await box(`${TITLE} [data-tune-tick]`)).y]
const [places, below] = [await still(), (await box(CARD)).y]
await one.keyboard.press('ArrowRight')
await check('73 does not', async () => [await value(), await words(), await numberColour()], ['73', PAST, 'rgb(180, 35, 44)'])
await check('its number, square and tick have not moved', still, places)
await check('the row below has', async () => (await box(CARD)).y > below + 16, true)
await check('kept like any other value', saved, '73')
await one.keyboard.press('End')
await check('End goes to the end', async () => [await value(), await saved()], ['96', '96'])
await check('and the red stays without the sentence going', () => words(), PAST)
await check('the square lies over the red', async () => (await pixel(at(96), line.y)) !== DANGER, true)
await one.focus(`${CARD} [role="slider"]`)
await one.keyboard.press('Home')
await check('the low end', () => words(CARD), 'Under 11, “Boats leave” goes past the edge of the frame.')
await one.keyboard.press('Escape')

console.log('4. with the hand')
const { x, y, width } = await box(TITLE)
const step = (width - 0) / 72
await one.mouse.move(x + width - 20, y + 21)
await one.mouse.down()
await one.mouse.move(x + width - 20 - 40 * step, y + 21, { steps: 8 })
await check('out of the red, no sentence', async () => [Number(await value()) <= 72, await words()], [true, ''])
await check('the rows below wait for the hand to let go', async () => (await box(CARD)).y > below + 16, true)
await one.mouse.up()
await check('then close up', async () => (await box(CARD)).y, below)
await one.mouse.down()
await one.mouse.move(x + width - 20, y + 21, { steps: 8 })
await one.mouse.up()
await check('pulled back in, nothing holds the hand', async () => [Number(await value()) > 72, await words()], [true, PAST])
await one.click(`${TITLE} [data-tune-number]`)
await one.keyboard.type('80')
await one.keyboard.press('Enter')
await check('typed', async () => [await value(), await saved(), await words()], ['80', '80', PAST])

console.log('5. how long it stays')
await one.evaluate((s) => { const w = window as any; w.gone = 0; new MutationObserver(() => { if (!document.querySelector(s)) w.gone++ }).observe(document.body, { childList: true, subtree: true }) }, `${TITLE} ${RED}`)
const results = told.length
await one.focus(`${TITLE} [role="slider"]`)
await one.keyboard.press('ArrowRight')
await check('a new result comes for the new value', () => told.length > results && told.at(-1), 'with the red')
await check('and the red never went meanwhile', () => one.evaluate(() => (window as any).gone), 0)
await call(one, 'PATCH', `/api/frames/${frame.id}`, { html: html(80, 'Ships leave') })
await check('another change removes it at once', () => reds(), 0)
await check('until it is tried again', () => reds(), 2)

console.log('6. the agent')
const inAnswer = async (id: string) => JSON.parse(await agent('check_frame', { agent_name: 'Claude Code', frame_id: id })).sliders
await check('check_frame says the value and the sentence', () => inAnswer(frame.id), ['slider "Title": the last value that holds is 72. Past 72, the title is cut on a phone.', 'slider "Card": the last value that holds is 11. Under 11, "Ships leave" goes past the edge of the frame.'])
await check('and nothing more for a frame without a number', async () => (await inAnswer(bare.id)) ?? null, null)
await check('the guide says to bring that end in', async () => /Bring that end in/.test(await agent('get_guide', { topic: 'diazo-instructions' })), true)
const lines = Array.from({ length: 1500 }, (_, i) => `<p>Line ${i}</p>`).join('')
await agent('set_frame_html', { agent_name: 'Claude Code', frame_id: frame.id, html: html(80, 'Boats leave').replace('</body>', `${lines}</body>`) })
await one.waitForSelector(`${TITLE} [aria-disabled="true"]`)
await check('no red while an agent draws', () => reds(), 0)

console.log('7. who has none')
await call(one, 'PATCH', `/api/frames/${frame.id}`, { html: html(80) })
await check('back for the editor', () => reds(), 2)
await looker.goto(`${WEB}/c/${canvas.id}?frame=${frame.id}`)
await looker.waitForSelector('[data-frame-title]')
await wait(1000)
await check('nobody who can only look', () => reds(looker), 0)
await (await one.$$('[data-frame-title]'))[0]!.click()
await one.keyboard.down('Shift')
await (await one.$$('[data-frame-title]'))[1]!.click()
await one.keyboard.up('Shift')
await check('not with two frames picked', async () => [await reds(), (await one.$(TITLE)) === null], [0, true])
await one.goto(`${WEB}/c/${canvas.id}?frame=${bare.id}`)
await settings(one)
await wait(5000)
await check('a frame without a number is never tried', () => asked.filter((a) => a.frame === 'Bare' && a.sliders).length, 0)
await one.setViewport({ width: 900, height: 900 })
await one.goto(`${WEB}/c/${canvas.id}?frame=${frame.id}`)
await one.waitForSelector('input[aria-label="X position"]')
await check('not at 900px', () => reds(), 0)
await one.setViewport({ width: 901, height: 900 })
await one.evaluate(() => { localStorage.setItem('doop-locale', 'pt-BR'); localStorage.setItem('doop:panel-layout', 'floating'); localStorage.setItem('doop:rulers', '1') })
await one.reload()
await settings(one)
await check('in Portuguese', () => words(), 'Acima de 72, o título aparece cortado no celular.')
await check('whole in the narrowest column', async () => [(await box('[data-right-column]')).width, await one.$eval(`${TITLE} [role="status"] p`, (el) => el.scrollWidth <= el.clientWidth)], [268, true])
console.log(bad ? `${bad} NO` : 'all ok')
await browser.close()
process.exit(bad ? 1 : 0)
CHECK
node_modules/.bin/tsx .playwright-mcp/DIA-164/check.mts
FIN_DU_MORCEAU
echo "######## 4. Write the script and run it"
demarrer
( time timeout 1200 bash trial/1-write-the-script-and-run-it.sh ) 2>&1 | tee trial-out/1-write-the-script-and-run-it.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-write-the-script-and-run-it.log
arreter
cat > trial/2-the-pictures-again.sh <<'FIN_DU_MORCEAU'
cat > .playwright-mcp/DIA-164/shots.mts <<'SHOTS'
/* Throwaway. The two pictures of the pull request, on a fresh demo: a canvas of its own, demo data only. */
import { existsSync, mkdirSync } from 'node:fs'
import puppeteer, { type Page } from 'puppeteer-core'

const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const OUT = process.env.OUT ?? '.playwright-mcp/DIA-164'
const CHROME = process.env.CHROME_PATH
if (!CHROME || !existsSync(CHROME)) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
mkdirSync(OUT, { recursive: true })
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
const slider = (name: string, value: number, ends: string) =>
  `<style data-doop-slider="${name}" data-by="Claude Code" ${ends}>:root{--${name.toLowerCase()}:${value}}</style>`
const FACE = '500 1px Georgia, serif'
/* `wide` is the room of the title on a phone: between its width at 72 and at 73 */
const poster = (wide: number) => `<!doctype html><html><head><title>Harbour</title>
${slider('Title', 48, 'data-min="24" data-max="96" data-step="1"')}${slider('Mist', 31, 'data-min="0" data-max="100" data-step="1" data-unit="%"')}<style>
body{margin:0;height:100vh;position:relative;overflow:hidden;background:linear-gradient(#bcd7dc,#eef3ee 58%,#2f6f78 58%,#163f4c)}
.card{position:absolute;left:32px;top:40px;width:640px;overflow:hidden;color:#12343f}
h1{margin:0;font:${FACE};font-size:calc(var(--title)*1px);line-height:1.25;white-space:nowrap}
p{margin:10px 0 0;font:18px Georgia,serif}
.mist{position:absolute;left:0;right:0;top:44%;height:26%;background:linear-gradient(transparent,#fff,transparent);opacity:calc(var(--mist)/100)}
.hull{position:absolute;top:52%;width:150px;height:34px;background:#12343f;border-radius:4px 4px 60px 60px}
.mast{position:absolute;top:34%;width:5px;height:19%;background:#12343f}
@media (max-width:400px){.card{left:24px;width:${wide}px}}</style></head><body>
<div class="card"><h1>Harbour</h1><p>Boats leave at ten.</p></div>
<i class="mast" style="left:470px"></i><i class="hull" style="left:400px"></i><i class="mast" style="left:640px"></i><i class="hull" style="left:570px"></i><div class="mist"></div></body></html>`

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
const page = await browser.newPage()
page.setDefaultTimeout(20_000)
await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
await page.setViewport({ width: 1240, height: 720, deviceScaleFactor: 2 })
await page.goto(WEB)
const em = await page.evaluate((face) => {
  const c = document.createElement('canvas').getContext('2d')!
  c.font = face.replace('1px', '100px')
  return c.measureText('Harbour').width / 100
}, FACE)
const path = await page.evaluate(async (html) => {
  localStorage.setItem('doop-locale', 'en')
  localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  const post = async (url: string, data: object) => {
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) })
    if (!res.ok) throw new Error(`${url}: ${res.status}`)
    return res.json()
  }
  await post('/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' })
  const canvas = await post('/api/canvases', { name: 'Harbour poster' })
  const frame = await post(`/api/canvases/${canvas.id}/frames`, { name: 'Harbour', width: 760, height: 560, html })
  return `${canvas.id}?frame=${frame.id}`
}, poster(em * 72.5 - 1))
/** A canvas opens on Agent. What is read here is in Settings, the tab beside it. */
async function settings(page: Page) {
  const tab = '[data-right-column] [role="tab"][id$="-trigger-settings"]'
  await page.bringToFront()
  await page.locator(tab).click()
  await page.waitForSelector(`${tab}[aria-selected="true"]`)
}
await page.goto(`${WEB}/c/${path}`)
await settings(page)
await page.waitForSelector('[data-tune-break="past"]')
await page.focus('[data-tune-row="--title"] [role="slider"]')
for (let at = 48; at < 78; at++) await page.keyboard.press('ArrowRight')
await page.waitForSelector('::-p-text(Past 72, the title is cut on a phone.)')
await page.evaluate(() => (document.activeElement as HTMLElement).blur())
for (const theme of ['light', 'dark']) {
  await page.evaluate((theme) => document.documentElement.classList.toggle('dark', theme === 'dark'), theme)
  await page.mouse.move(330, 600) // on the empty canvas: on a tool of the bar, its tip covers the line above
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  await wait(900)
  await page.screenshot({ path: `${OUT}/in-the-red-${theme}.png` })
  console.log(`in-the-red-${theme}.png`)
}
await browser.close()
SHOTS
OUT=/tmp/dia164-pictures node_modules/.bin/tsx .playwright-mcp/DIA-164/shots.mts
FIN_DU_MORCEAU
echo "######## 5. The pictures again"
demarrer
( time timeout 1200 bash trial/2-the-pictures-again.sh ) 2>&1 | tee trial-out/2-the-pictures-again.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/2-the-pictures-again.log
arreter
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
