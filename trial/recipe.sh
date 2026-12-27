set +e
mkdir -p trial-out
bun install --frozen-lockfile
export CHROME_PATH="${CHROME_PATH:-$(./node_modules/.bin/browsers install "chrome@$(cat .chrome-version)" --path "$HOME/.cache/doop-chrome" | sed 's/^[^ ]* //' | tail -1)}"
"$CHROME_PATH" --version

export DEMO_API_PORT=4563
export DEMO_WEB_PORT=4463

demarrer() {
  set -a
export DEMO_API_PORT=4563 DEMO_WEB_PORT=4463
node_modules/.bin/tsx scripts/seed-demo.ts > /tmp/dia163-demo.log 2>&1 &
DEMO_PID=$!
for i in $(seq 1 60); do grep -q 'demo ready' /tmp/dia163-demo.log && break; sleep 2; done; tail -1 /tmp/dia163-demo.log

  set +a
}
arreter() { pkill -f seed-demo; sleep 1; pkill -9 -f 'seed-demo|vite|server/index' ; sleep 1; }
cat > trial/1-write-the-scripts-and-check.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-163
cat > .playwright-mcp/DIA-163/kit.mts <<'KIT'
/* Throwaway. What check.mts and shots.mts share: the demo, a frame of one's own on it, a real pointer. */
import { existsSync } from 'node:fs'
import puppeteer, { type Page } from 'puppeteer-core'

export const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const CHROME = process.env.CHROME_PATH
if (!CHROME || !existsSync(CHROME)) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
export const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
export const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
export type Point = { x: number; y: number }
export type Any = Record<string, any>

export const slider = (name: string, value: number, ends: string, more = '') =>
  `<style data-doop-slider="${name}" data-by="Claude Code" ${ends} ${more}>:root{--${name.toLowerCase().replaceAll(' ', '-')}:${value}}</style>`
export const call = (page: Page, method: string, url: string, data?: object): Promise<Any> =>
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
/** A browser of its own, signed in to the demo. */
export async function person(width = 1440, kept: Record<string, string> = {}): Promise<Page> {
  const page = await (await browser.createBrowserContext()).newPage()
  page.setDefaultTimeout(8000)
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
/** A canvas with this frame on it, open and picked. */
export async function draw(page: Page, name: string, html: string, size = { width: 800, height: 600 }): Promise<Any> {
  const canvas = await call(page, 'POST', '/api/canvases', { name })
  const frame = await call(page, 'POST', `/api/canvases/${canvas.id}/frames`, { name, ...size, html })
  await page.goto(`${WEB}/c/${canvas.id}?frame=${frame.id}`)
  await page.waitForSelector(`iframe[title="${name}"]`)
  await settings(page)
  return { ...frame, canvasId: canvas.id }
}
export const middle = (page: Page, variable: string): Promise<Point> =>
  page.$eval(`[data-grip="${variable}"]`, (el) => {
    const { left, top, width, height } = el.getBoundingClientRect()
    return { x: left + width / 2, y: top + height / 2 }
  })
export const zoom = (page: Page) =>
  page.$eval('.world', (el) => Number((el as HTMLElement).style.getPropertyValue('--zoom')))
/** ⌃ and the wheel, over the middle of the canvas. */
export async function zoomTo(page: Page, wanted: number) {
  await page.mouse.move(706, 450)
  for (let tries = 0; tries < 60; tries++) {
    const by = -Math.log(wanted / (await zoom(page))) * 100
    if (Math.abs(by) < 0.01) break
    await page.keyboard.down('Control')
    await page.mouse.wheel({ deltaY: Math.max(-40, Math.min(40, by)) })
    await page.keyboard.up('Control')
    await wait(40)
  }
}
/** Press on a thing and go this far on the screen. The hand is still down. */
export async function pull(page: Page, variable: string, by: Point, steps = 8) {
  const from = await middle(page, variable)
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x + by.x, from.y + by.y, { steps })
  await wait(80)
  return from
}
export const value = async (page: Page, frame: string, variable: string) =>
  (await (await page.$(`iframe[title="${frame}"]`))!.contentFrame())!.evaluate(
    (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim(),
    variable,
  )
KIT
cat > .playwright-mcp/DIA-163/ask.mts <<'ASK'
/* Throwaway. A hand and an agent on the demo: maya sets a slider over HTTP, an agent of hers writes over MCP. */
import type { Page } from 'puppeteer-core'
import { writeSlider } from '../../shared/sliders.ts'
import { call, WEB, type Any } from './kit.mts'

const mine = new WeakMap<Page, { id: string; key: string }>()
export async function me(page: Page) {
  if (!mine.has(page)) {
    const { user } = await call(page, 'GET', '/api/auth/get-session')
    const { secret } = await call(page, 'POST', '/api/agent-keys', { name: 'check' })
    mine.set(page, { id: user.id, key: secret })
  }
  return mine.get(page)!
}
export const read = (page: Page, frame: Any): Promise<Any> => call(page, 'GET', `/api/frames/${frame.id}`)

/** Maya's hand, as the row saves it. */
export async function setByHand(page: Page, frame: Any, variable: string, text: string) {
  const { html, updatedAt } = await read(page, frame)
  const { id } = await me(page)
  const next = writeSlider(html, variable, text, { setBy: id })
  await call(page, 'PATCH', `/api/frames/${frame.id}`, { html: next, expectedUpdatedAt: updatedAt })
}
/** One tool of the MCP server, from Node, with the key of an agent. Gives the words of the answer. */
export async function tool(page: Page, name: string, args: Any, agent = 'Claude Code'): Promise<string> {
  const { key } = await me(page)
  const res = await fetch(`${WEB}/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${key}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: { agent_name: agent, ...args } } }),
  })
  const text = await res.text()
  const { result } = JSON.parse(text.startsWith('{') ? text : text.split('data: ')[1]!)
  return result.content.map((one: Any) => one.text ?? '').join('\n')
}
/** The agent writes the whole frame with another value, and its reason when it has one. */
export async function wish(page: Page, frame: Any, variable: string, value: string, why?: string, agent?: string) {
  const { html } = await read(page, frame)
  const name = `:root{${variable}:`
  const at = html.indexOf(name)
  const start = html.lastIndexOf('<style ', at) + 7
  const end = html.indexOf('}', at)
  const next = `${html.slice(0, start)}${why ? `data-why="${why}" ` : ''}${html.slice(start, at)}${name}${value}${html.slice(end)}`
  return tool(page, 'set_frame_html', { frame_id: frame.id, html: next }, agent)
}
/** For phone.mts: Time was set to 18:45 by hand, and a question waits. */
export async function ask(page: Page, frame: Any) {
  await setByHand(page, frame, '--time', '18.75')
  await wish(page, frame, '--time', '16', 'Winter light looks better at 16:00.')
}
ASK
cat > .playwright-mcp/DIA-163/check.mts <<'CHECK'
/* Throwaway. A slider set by hand, and an agent that would like another value, on the demo: real pages, keys, MCP. */
import type { Page } from 'puppeteer-core'
import { readSliders } from '../../shared/sliders.ts'
import { me, read, setByHand, tool, wish } from './ask.mts'
import { browser, call, draw, middle, person, settings, slider, wait, WEB, type Any } from './kit.mts'

let bad = 0
/** Read until it is what it should be, for four seconds at most. */
async function check(what: string, get: () => unknown, wanted: unknown) {
  const until = Date.now() + 4000
  let got: unknown
  do {
    got = await Promise.resolve().then(get).catch((error) => String(error).split('\n')[0])
    if (JSON.stringify(got) === JSON.stringify(wanted)) break
    await wait(60)
  } while (Date.now() < until)
  const right = JSON.stringify(got) === JSON.stringify(wanted)
  if (!right) bad++
  console.log(`${right ? 'ok ' : 'NO '} ${what}: ${JSON.stringify(got)}${right ? '' : `, not ${JSON.stringify(wanted)}`}`)
}
const has = (words: string, ...parts: string[]) => parts.filter((part) => !words.includes(part))

const HEAD = slider('Time', 13, 'data-min="5" data-max="21" data-step="0.25" data-unit="time"')
const SEASON = '<style data-doop-slider="Season" data-kind="choice" data-options="Summer,Winter" data-by="Claude Code">:root{--season:summer}</style>'
const page_ = (head: string, more = '') => `<!doctype html><html><head>${head}<style>
body{margin:0;height:100vh;position:relative;background:#f3ead8;--of:var(--season)}
.sun{--turn:calc((var(--time) - 5) / 16 * 180deg);position:absolute;left:calc(400px - cos(var(--turn)) * 300px);top:calc(340px - sin(var(--turn)) * 280px);width:60px;height:60px;margin:-30px;border-radius:50%;background:#e0a030}
</style></head><body><div class="sun" data-doop-grip="--time"></div>${more}</body></html>`
const WHY = 'Winter light looks better at 16:00.'
const Q = '[data-tune-question="--time"]'

const page = await person()
const errors: string[] = []
page.on('pageerror', (error) => errors.push(String(error)))
const frame = await draw(page, 'Sun', page_(HEAD + SEASON))
await page.waitForSelector('[data-grip="--time"]')
const mod = await page.evaluate(() => (/mac/i.test(navigator.platform) ? 'Meta' : 'Control'))
const undo = async (on = page) => {
  await on.bringToFront()
  await on.keyboard.down(mod)
  await on.keyboard.press('z')
  await on.keyboard.up(mod)
}
const time = async (of: Any = frame, variable = '--time') => {
  const one = readSliders((await read(page, of)).html).sliders.find((it) => it.variable === variable)
  if (!one) return null
  const whose = one.setBy === null ? 'agent' : one.setBy === (await me(page)).id ? 'me' : 'other'
  return [one.text, whose, one.left, one.by, one.ask?.text ?? null]
}
const HAND = ['18.75', 'me', '13', 'Claude Code']
const text = (selector: string, on = page) => () => on.$eval(selector, (el) => el.textContent)
const count = (selector: string, on = page) => async () => (await on.$$(selector)).length
const click = async (words: string, on: Page = page) => {
  await on.bringToFront()
  await (await on.waitForSelector(`${Q} ::-p-xpath(.//button[.="${words}"])`))!.click()
}

console.log('\n1. what an agent writes')
/* the hand: a real one, on the row */
const row = (await (await page.$('[data-tune-row="--time"] [data-tune-line]'))!.boundingBox())!
const own = (await (await page.$('[data-tune-row="--time"] [role="slider"]'))!.boundingBox())!
await page.mouse.move(own.x + 5, own.y + 5)
await page.mouse.down()
await page.mouse.move(own.x + 5 + (row.width * 5.75) / 16, own.y + 5, { steps: 6 })
await page.mouse.up()
await check('my hand sets 18:45', () => time(), [...HAND, null])
const none = await wish(page, frame, '--time', '16')
await check('without a reason: the value stays, no question', () => time(), [...HAND, null])
await check('the answer says how to ask', () => has(none, 'Time stays at 18:45, set by', 'data-why'), [])
const { html: hand } = await read(page, frame)
const whole = (html: string) => tool(page, 'set_frame_html', { frame_id: frame.id, html })
await whole(page_(SEASON, '<p>Boats</p>'))
await check('left out and still read: it is back', () => time(), [...HAND, null])
await check('after the last <style>, with the rest of the change', async () => {
  const { html } = await read(page, frame)
  return [html.lastIndexOf('<style') === html.indexOf('<style data-doop-slider="Time"'), html.includes('<p>Boats</p>')]
}, [true, true])
await whole(page_(HEAD.replaceAll('--time', '--hour') + SEASON).replaceAll('var(--time)', 'var(--hour)'))
await check('the same name with another variable takes the value', () => time(frame, '--hour'), [...HAND, null])
await whole(page_(HEAD + SEASON))
await tool(page, 'edit_frame_html', { frame_id: frame.id, find: '--time:18.75', replace: '--time:9' })
await check('edit_frame_html', () => time(), [...HAND, null])
const drawn = page_(HEAD + SEASON, '<p>In pieces</p>')
await tool(page, 'append_frame_html', { frame_id: frame.id, html_chunk: drawn.slice(0, 700), start: true })
await tool(page, 'append_frame_html', { frame_id: frame.id, html_chunk: drawn.slice(700), done: true })
await check('append_frame_html, in two pieces', () => time(), [...HAND, null])
await whole(page_(SEASON).replaceAll('var(--time)', '18.75'))
await check('left out and written where it was read: it is gone', () => time(), null)
await call(page, 'PATCH', `/api/frames/${frame.id}`, { html: hand })
await tool(page, 'set_frame_html', { frame_id: frame.id, html: page_(HEAD.replace(':13}', ':9}') + SEASON) }, 'Diazo CLI')
await check('the command line is the hand of the person', () => time(), ['9', 'me', '13', 'Claude Code', null])
await setByHand(page, frame, '--time', '18.75')

console.log('\n2. the question, as the person asked reads it')
const answered = await wish(page, frame, '--time', '16', WHY)
await check('the answer of the tool', () => has(answered, 'Time stays at 18:45, set by', 'Your 16:00 waits for an answer.'), [])
await check('the words', text(`${Q} [data-tune-why]`), `You set Time to 18:45. ${WHY}`)
await check('"asks you", black on yellow', () => page.$eval(`${Q} [data-tune-asks="you"]`, (el) => [el.textContent, getComputedStyle(el).backgroundColor, getComputedStyle(el).color]), ['asks you', 'rgb(255, 255, 45)', 'rgb(11, 11, 12)'])
await check('two answers', () => page.$$eval(`${Q} button`, (all) => all.map((el) => el.textContent)), ['Move it', 'Keep mine'])
await check('a cyan square on the line, at 16:00', () => page.$eval('[data-tune-row="--time"] [data-tune-wish]', (el) => {
  const line = el.closest('[data-tune-row]')!.querySelector('[data-tune-line]')!.getBoundingClientRect()
  const at = el.getBoundingClientRect()
  const off = at.x + at.width / 2 - (line.x + 5.5 + (line.width - 11) * (11 / 16))
  return [getComputedStyle(el).backgroundColor, Math.abs(off) < 1]
}), ['rgb(16, 203, 255)', true])
await check('and on the canvas, with its name', async () => [await count('[data-grip-wish="--time"]')(), await page.$$eval('[data-grip-label]', (all) => all.map((el) => el.textContent))], [1, ['Time16:00 ?']])
await check('mine is still where it was', () => page.$eval('[data-tune-row="--time"] [role="slider"]', (el) => el.getAttribute('aria-valuenow')), '18.75')
for (const [where, mark] of [['on the canvas', '[data-title-asks]'], ['in Layers', '[data-row-asks]']] as const)
  await check(`a yellow square beside the name ${where}`, () => page.$eval(mark, (el) => [el.getAttribute('aria-label'), Math.round(el.getBoundingClientRect().width)]), ['Claude Code asks you about Time', 10])
await check('said once to a screen reader', text('[data-question-said]'), `Claude Code asks you about Time. ${WHY}`)
const later = await tool(page, 'get_frame', { frame_id: frame.id }, 'Codex')
await check('get_frame, for another agent', () => has(later, 'ask before you move it', 'Claude Code asks for 16:00'), [])
await check('and it has nobody\'s account', async () => later.includes((await me(page)).id), false)

console.log('\n3. the answers')
await click('Move it')
await check('"Move it": the value is the agent\'s', () => time(), ['16', 'agent', '16', 'Claude Code', null])
await check('white, with no tick', async () => [await page.$eval('[data-tune-row="--time"] [role="slider"]', (el) => (el as HTMLElement).dataset.tuneSquare), await count('[data-tune-tick]')()], ['left', 0])
await undo()
await check('undo brings all of it back', () => time(), [...HAND, '16'])
const now = await read(page, frame)
await call(page, 'PUT', `/api/frames/${frame.id}/approval`, { status: 'ready_for_dev', expectedUpdatedAt: now.updatedAt })
await click('Keep mine')
await check('"Keep mine" keeps the value and the approval', async () => [await time(), (await read(page, frame)).approval?.status], [[...HAND, null], 'ready_for_dev'])
const again = await wish(page, frame, '--time', '16', WHY)
await check('the same value is not asked for again', async () => [(await time())![4], again.includes('waits for an answer')], [null, false])
await wish(page, frame, '--time', '17', 'Five is warmer.', 'Codex')
await wish(page, frame, '--time', '17.5', 'Half past five, then.', 'Codex')
await check('the newest question is the one that waits', () => time(), [...HAND, '17.5'])
await page.waitForSelector('[data-grip-wish]')
const grip = await middle(page, '--time')
await page.mouse.move(grip.x, grip.y)
await page.mouse.down()
await page.mouse.move(grip.x - 40, grip.y - 40, { steps: 6 })
await page.mouse.up()
await check('pulling the thing answers too', async () => (await time())!.slice(4), [null])
await undo()
await check('and undo brings the question back', () => time(), [...HAND, '17.5'])

console.log('\n4. two people, and what is shut')
const other = await (await browser.createBrowserContext()).newPage()
other.setDefaultTimeout(8000)
await other.evaluateOnNewDocument('globalThis.__name = (f) => f')
await other.setViewport({ width: 1440, height: 900 })
await other.goto(WEB)
const email = `noe-${Date.now()}@fieldnote.example`
await call(other, 'POST', '/api/auth/sign-up/email', { email, password: 'fieldnote-demo-only', name: 'Noé Blanc' })
await call(page, 'POST', `/api/canvases/${frame.canvasId}/members`, { email })
await other.evaluate(() => Object.entries({ 'doop-locale': 'en', 'doop:onboarding': '{"dismissed":true}', 'doop:right-column': 'open' }).forEach(([key, value]) => localStorage.setItem(key, value)))
await other.goto(`${WEB}/c/${frame.canvasId}?frame=${frame.id}`)
await settings(other)
await other.waitForSelector(Q)
const maya = (await call(page, 'GET', '/api/auth/get-session')).user.name
await check('the other reads whom it asks, without yellow', async () => [await text(`${Q} [data-tune-asks="others"]`, other)(), await count('[data-title-asks], [data-row-asks]', other)()], [`asks ${maya}`, 0])
const held: { continue: () => Promise<void> }[] = []
await other.setRequestInterception(true)
other.on('request', (request) => (request.url().endsWith('/sliders/answer') ? void held.push(request) : void request.continue()))
await click('Move it', other)
await check('the answer of the other is on its way', () => held.length, 1)
await click('Keep mine')
await check('mine arrives first', async () => (await time())![4], null)
await held[0]!.continue()
await check('and the other reads it', async () => !!(await other.waitForSelector(`::-p-text(${maya} has already kept “Time” at 18:45.)`)), true)
await check('nothing more was changed', () => time(), [...HAND, null])
await wish(page, frame, '--time', '15', 'Three is brighter.')
await call(page, 'PATCH', `/api/frames/${frame.id}`, { locked: true })
const off = () => page.$$eval(`${Q} button`, (all) => all.map((el) => el.disabled))
await check('a locked frame: the two are off', off, [true, true])
await call(page, 'PATCH', `/api/frames/${frame.id}`, { locked: false })
await check('and on again', off, [false, false])

console.log('\n5. with several frames, the red and another hand')
await page.setViewport({ width: 1440, height: 900 })
const TITLE = slider('Title', 48, 'data-min="24" data-max="96" data-step="1" data-unit="px"')
const card = (value: number) => `<!doctype html><html><head>${TITLE.replace(':48}', `:${value}}`)}${slider('Mist', 40, 'data-min="0" data-max="100" data-step="1" data-unit="%"')}<style>
body{margin:0;background:#f3ead8;font-family:sans-serif}h1{margin:24px;font-size:calc(var(--title)*1px);white-space:nowrap;overflow:hidden;opacity:calc(1 - var(--mist)/200)}</style></head><body><h1>Boats at ten</h1></body></html>`
const first = await draw(page, 'Card', card(48), { width: 760, height: 300 })
const more = [await call(page, 'POST', `/api/canvases/${first.canvasId}/frames`, { name: 'Card 2', x: 900, y: 0, width: 760, height: 300, html: card(30) })]
more.push(await call(page, 'POST', `/api/canvases/${first.canvasId}/frames`, { name: 'Card 3', x: 0, y: 400, width: 760, height: 300, html: card(40) }))
await setByHand(page, first, '--title', '88')
await wish(page, first, '--title', '56', 'The title is easier to read beside the boats when it is a little smaller.')
const T = '[data-tune-row="--title"]'
const RED = `${T} [data-tune-break="past"]`
const QT = '[data-tune-question="--title"]'
const LOOK = process.env.LOOK
const look = async (on: Page, name: string) => { if (LOOK) await (await on.$('[data-right-column]'))!.screenshot({ path: `${LOOK}/${name}.png` as `${string}.png` }) }
/** The sentence, the question, the two buttons: one under the other, inside the column and not cut. */
const stacked = () => page.evaluate((row, question) => {
  const box = (el: Element) => el.getBoundingClientRect()
  const said = document.querySelector(`${row} [role="status"] p`)!
  const asked = document.querySelector(question)!
  const column = box(document.querySelector('[data-right-column]')!)
  const parts = [said, asked, ...asked.querySelectorAll('button')]
  return {
    column: Math.round(column.width),
    under: box(asked).top >= box(said).bottom && box(document.querySelector('[data-tune-row="--mist"]')!).top >= box(asked).bottom,
    inside: parts.every((el) => box(el).left >= column.left && box(el).right <= column.right && el.scrollWidth <= el.clientWidth + 1),
  }
}, T, QT)
for (const locale of ['en', 'pt-BR']) {
  await page.setViewport({ width: 901, height: 900 })
  /* the narrowest column there is: floating, with the rulers */
  await page.evaluate((locale) => Object.entries({ 'doop-locale': locale, 'doop:panel-layout': 'floating', 'doop:rulers': '1' }).forEach(([key, value]) => localStorage.setItem(key, value)), locale)
  await page.goto(`${WEB}/c/${first.canvasId}?frame=${first.id}`)
  await settings(page)
  await page.waitForSelector(RED, { timeout: 30_000 })
  await page.waitForSelector(QT)
  await check(`${locale}: the sentence in danger, then the question, both whole`, stacked, { column: 268, under: true, inside: true })
  await look(page, `red-${locale}`)
}
await page.evaluate(() => { localStorage.setItem('doop-locale', 'en'); localStorage.removeItem('doop:panel-layout'); localStorage.removeItem('doop:rulers') })
await page.setViewport({ width: 1440, height: 900 })
await page.goto(`${WEB}/c/${first.canvasId}?frame=${first.id}`)
await settings(page)
await page.waitForSelector(RED, { timeout: 30_000 })
const trial = async () => (await read(page, first)).checks?.sliders?.triedAt
const triedAt = await trial()
const press = async (words: string) => (await page.waitForSelector(`${QT} ::-p-xpath(.//button[.="${words}"])`))!.click()
await press('Keep mine')
await check('the question goes, the red stays', async () => [await count(QT)(), await count(RED)()], [0, 1])
await undo()
await check('it comes back, the red stays', async () => [await count(QT)(), await count(RED)()], [1, 1])
await wait(9000)
await check('nine seconds later, it was not tried again', async () => (await trial()) === triedAt, true)

await call(page, 'POST', `/api/canvases/${first.canvasId}/members`, { email })
other.removeAllListeners('request')
await other.setRequestInterception(false)
await other.goto(`${WEB}/c/${first.canvasId}?frame=${first.id}`)
await settings(other)
await other.waitForSelector(QT)
const at = (await (await other.$(`${T} [role="slider"]`))!.boundingBox())!
await other.bringToFront()
await other.mouse.move(at.x + 5, at.y + 5)
await other.mouse.down()
await other.mouse.move(at.x - 150, at.y + 5, { steps: 5 })
const areOff = () => page.$$eval(`${QT} button`, (all) => all.map((el) => el.disabled))
await check('another hand on it: its name, the cyan square, and the two answers are off', async () => [await text(`${T} [data-tune-hand]`)(), await count(`${T} [data-tune-wish]`)(), await areOff()], ['Noé Blanc', 1, [true, true]])
await look(page, 'hand')
await other.mouse.move(at.x + 20, at.y + 5, { steps: 5 })
await wait(400)
await look(page, 'hand-right')
await other.keyboard.press('Escape')
await other.mouse.up()
await check('given back: the two answers are there again', areOff, [false, false])

const titles = async () => Promise.all([first, ...more].map((one) => time(one, '--title')))
const before = await titles()
await page.goto(`${WEB}/c/${first.canvasId}`)
await settings(page)
await page.waitForSelector(`[data-tune="shared"] ${T}`)
await page.waitForSelector('[data-title-asks]')
await check('the row of three frames has no question and no cyan square, the name has its yellow one', async () => [await count('[data-tune-question], [data-tune-wish]')(), await count('[data-title-asks]')()], [0, 1])
await look(page, 'shared')
const all = (await (await page.$(`${T} [role="slider"]`))!.boundingBox())!
await page.mouse.move(all.x + 5, all.y + 5)
await page.mouse.down()
await page.mouse.move(all.x - 100, all.y + 5, { steps: 5 })
await page.mouse.up()
await check('one pull: one value in the three, and no question', async () => { const now = await titles(); return [new Set(now.map((one) => one![0])).size, now.map((one) => one![4])] }, [1, [null, null, null]])
await undo()
await check('one undo: each has all it had', titles, before)

console.log('\n6. the other places')
await page.goto(`${WEB}/c/${frame.canvasId}?frame=${frame.id}`)
const copy = await call(page, 'POST', `/api/canvases/${frame.canvasId}/frames`, { name: 'Copy', width: 800, height: 600, html: (await read(page, frame)).html })
await check('a copy has the value and no question', () => time(copy), [...HAND, null])
const code = await tool(page, 'export_frame_code', { frame_id: frame.id })
await check('nothing of it in what leaves Diazo', () => ['data-ask', 'data-refused', 'data-set-by'].filter((one) => code.includes(one)), [])
for (const width of [900, 390]) {
  await page.setViewport({ width, height: 900 })
  await page.reload()
  await page.waitForSelector('iframe[title="Sun"]')
  await wait(500)
  await check(`${width}px: none of it`, count('[data-tune-question], [data-title-asks], [data-row-asks], [data-grip-wish]'), 0)
}
await check('no error in the page', () => errors, [])
await browser.close()
console.log(bad ? `\n${bad} wrong` : '\nall right')
process.exitCode = bad ? 1 : 0
CHECK
node_modules/.bin/tsx .playwright-mcp/DIA-163/check.mts
FIN_DU_MORCEAU
echo "######## 4. Write the scripts and check"
demarrer
( time timeout 1200 bash trial/1-write-the-scripts-and-check.sh ) 2>&1 | tee trial-out/1-write-the-scripts-and-check.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-write-the-scripts-and-check.log
arreter
cat > trial/2-the-pictures.sh <<'FIN_DU_MORCEAU'
cat > .playwright-mcp/DIA-163/shots.mts <<'SHOTS'
/* Throwaway. The two pictures of the pull request, on a fresh demo. Demo data only. */
import { mkdirSync } from 'node:fs'
import { setByHand, wish } from './ask.mts'
import { browser, draw, person, slider, wait } from './kit.mts'

const OUT = process.env.OUT ?? '.playwright-mcp/DIA-163'
mkdirSync(OUT, { recursive: true })
const PART = 'data-min="0" data-max="100" data-step="1" data-unit="%"'
const LAKE = `<!doctype html><html><head><title>Lake</title>
${slider('Time', 13, 'data-min="5" data-max="21" data-step="0.25" data-unit="time"')}
${slider('Water', 32, PART)}${slider('Mist', 28, PART)}${slider('Wind', 12, 'data-min="0" data-max="40" data-step="1" data-unit=" km/h"')}
<style>
:root{--late:clamp(0,calc((var(--time) - 13)/7),1);--turn:calc((var(--time) - 5)/16*180deg)}
body{margin:0;height:100vh;overflow:hidden;position:relative;background:linear-gradient(color-mix(in srgb,#7a6aa8 calc(var(--late)*100%),#9fc9e8),color-mix(in srgb,#f2a65a calc(var(--late)*100%),#eaf4f6) 62%)}
.sun{position:absolute;width:84px;height:84px;margin:-42px;border-radius:50%;background:color-mix(in srgb,#ff9a4d calc(var(--late)*100%),#fff1b8);left:calc(380px - cos(var(--turn))*310px);top:calc(330px - sin(var(--turn))*250px)}
svg{position:absolute;inset:0;width:100%;height:100%}
.water{position:absolute;inset:auto 0 0;height:calc(var(--water)*1%);background:linear-gradient(#2f7f86,#123f52)}
.water u{position:absolute;left:0;width:100%;height:2px;background:#ffffff40}
.water i{position:absolute;top:0;left:24%}
.mist{position:absolute;left:0;right:0;top:44%;height:32%;background:linear-gradient(transparent,#fff,transparent);opacity:calc(var(--mist)/100)}
.reed{position:absolute;bottom:0;width:5px;background:#1c3a2c;border-radius:3px;transform-origin:bottom;transform:rotate(calc(var(--wind)*1deg))}
</style></head><body><div class="sun" data-doop-grip="--time"></div>
<svg viewBox="0 0 760 560" preserveAspectRatio="none"><path d="M0 390 L130 270 L240 350 L370 230 L540 370 L650 290 L760 370 V560 H0Z" fill="#5d7390"/><path d="M0 420 L180 340 L330 400 L510 330 L760 410 V560 H0Z" fill="#35525c"/></svg>
<div class="water"><u style="top:22%"></u><u style="top:48%"></u><u style="top:74%"></u><i data-doop-grip="--water"></i></div><div class="mist"></div>
<div class="reed" style="left:56px;height:170px"></div><div class="reed" style="left:78px;height:130px"></div><div class="reed" style="left:104px;height:190px"></div></body></html>`

const page = await person()
const frame = await draw(page, 'Lake', LAKE, { width: 760, height: 560 })
await setByHand(page, frame, '--time', '18.75')
await wish(page, frame, '--time', '16', 'Winter light looks better at 16:00, with the sun over the ridge.')
await page.waitForSelector('[data-tune-question]')
await page.waitForSelector('[data-grip-wish]')
await page.mouse.move(340, 760)
for (const theme of ['light', 'dark']) {
  await page.evaluate((theme) => document.documentElement.classList.toggle('dark', theme === 'dark'), theme)
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  await wait(1200)
  const name = `${theme === 'light' ? 1 : 2}-question-${theme}`
  await page.screenshot({ path: `${OUT}/${name}.png` })
  console.log(`${name}.png`)
}
await browser.close()
SHOTS
node_modules/.bin/tsx .playwright-mcp/DIA-163/shots.mts
FIN_DU_MORCEAU
echo "######## 5. The pictures"
demarrer
( time timeout 1200 bash trial/2-the-pictures.sh ) 2>&1 | tee trial-out/2-the-pictures.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/2-the-pictures.log
arreter
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
