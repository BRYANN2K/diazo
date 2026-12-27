set +e
mkdir -p trial-out
bun install --frozen-lockfile
export CHROME_PATH="${CHROME_PATH:-$(./node_modules/.bin/browsers install "chrome@$(cat .chrome-version)" --path "$HOME/.cache/doop-chrome" | sed 's/^[^ ]* //' | tail -1)}"
"$CHROME_PATH" --version

export DEMO_API_PORT=4565
export DEMO_WEB_PORT=4465

demarrer() {
  set -a
export DEMO_API_PORT=4565 DEMO_WEB_PORT=4465
node_modules/.bin/tsx scripts/seed-demo.ts > /tmp/dia165-demo.log 2>&1 &
DEMO_PID=$!
for i in $(seq 1 60); do grep -q 'demo ready' /tmp/dia165-demo.log && break; sleep 2; done; tail -1 /tmp/dia165-demo.log

  set +a
}
arreter() { pkill -f seed-demo; sleep 1; pkill -9 -f 'seed-demo|vite|server/index' ; sleep 1; }
cat > trial/1-write-the-script-and-run-it.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-165
cat > .playwright-mcp/DIA-165/check.mts <<'CHECK'
/* Throwaway. One sees somebody else pull a slider: the demo through real pages, a real pointer, real keys and the
   real server. Maya and Inês edit, Noé can only look, and a phone. Demo data only, on a canvas of its own. */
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

/** Read until it is what it should be, for `ms` at most. */
async function check(what: string, read: () => unknown, wanted: unknown, ms = 8_000) {
  const until = Date.now() + ms
  let got: unknown
  do {
    try {
      got = await read()
    } catch (error) {
      got = String(error).split('\n')[0]
    }
    if (JSON.stringify(got) === JSON.stringify(wanted)) break
    await wait(60)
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
type Context = Awaited<ReturnType<typeof browser.createBrowserContext>>
const DESK = { width: 1440, height: 900 }
async function tab(context: Context, viewport: object = DESK): Promise<Page> {
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.setViewport({ ...DESK, ...viewport })
  return page
}
async function person(url: string, body: object): Promise<{ page: Page; context: Context }> {
  const context = await browser.createBrowserContext()
  const page = await tab(context)
  await page.goto(WEB)
  await page.evaluate(() => {
    localStorage.setItem('doop-locale', 'en')
    localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  })
  await call(page, 'POST', url, body)
  return { page, context }
}
/** A canvas opens on Agent. What is read here is in Settings, the tab beside it. */
async function settings(page: Page) {
  const tab = '[data-right-column] [role="tab"][id$="-trigger-settings"]'
  await page.bringToFront()
  await page.locator(tab).click()
  await page.waitForSelector(`${tab}[aria-selected="true"]`)
}
const signUp = (name: string, email: string) =>
  person('/api/auth/sign-up/email', { email, password: 'fieldnote-demo-only', name })

const HTML = `<!doctype html><html><head><title>Lake</title>
<style data-doop-slider="Time" data-by="Claude Code" data-min="5" data-max="21" data-step="0.25" data-unit="time">:root{--time:16}</style>
<style data-doop-slider="Mist" data-by="Claude Code" data-min="0" data-max="100" data-step="1" data-unit="%">:root{--mist:31}</style>
<style>body{margin:0;height:100vh;background:#f3ead8}.sun{width:calc(var(--time)*10px);height:40px;background:#e0a030}</style></head><body><div class="sun"></div></body></html>`

const [maya, ines, noe] = await Promise.all([
  person('/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' }),
  signUp('Inês', 'ines@fieldnote.example'),
  signUp('Noé', 'noe@fieldnote.example'),
])
const canvas = await call(maya.page, 'POST', '/api/canvases', { name: 'Hands, to throw away' })
const make = (name: string, more = {}) =>
  call(maya.page, 'POST', `/api/canvases/${canvas.id}/frames`, { name, width: 700, height: 500, html: HTML, ...more })
const [lake, pond] = [await make('Lake'), await make('Pond', { x: 120, y: 760 })]
await call(maya.page, 'POST', `/api/canvases/${canvas.id}/members`, { email: 'ines@fieldnote.example' })
await call(maya.page, 'PATCH', `/api/canvases/${canvas.id}`, { linkAccess: 'view' })

const HERE = `${WEB}/c/${canvas.id}?frame=${lake.id}`
const ROW = '[data-tune-row="--time"]'
const SQUARE = `${ROW} [role="slider"]`
const phone = await tab(maya.context, { width: 390, height: 844, isMobile: true, hasTouch: true })
/** Every message that reaches Maya's page, and every one that leaves the page of Inês: read by the browser itself. */
const heard: { at: number; message: Any }[] = []
const sent: { at: number; message: Any }[] = []
async function listen(page: Page, event: 'Network.webSocketFrameReceived' | 'Network.webSocketFrameSent', into: typeof heard) {
  const cdp = await page.createCDPSession()
  await cdp.send('Network.enable')
  cdp.on(event, ({ response }) => {
    if (response.payloadData.includes('"slider:pull"')) into.push({ at: Date.now(), message: JSON.parse(response.payloadData) })
  })
}
await listen(maya.page, 'Network.webSocketFrameReceived', heard)
await listen(ines.page, 'Network.webSocketFrameSent', sent)
await Promise.all([maya.page, ines.page, noe.page, phone].map((page) => page.goto(HERE)))
for (const page of [maya.page, ines.page]) await settings(page)
await Promise.all([maya.page, ines.page].map((page) => page.waitForSelector(ROW)))

const hour = async (page: Page, title = 'Lake') =>
  (await (await page.waitForSelector(`iframe[title="${title}"]`))!.contentFrame())!.$eval(
    '.sun',
    (el) => el.getBoundingClientRect().width / 10,
  )
const hours = () => Promise.all([maya.page, ines.page, noe.page, phone].map((page) => hour(page)))
const saved = async (id = lake.id) => readSliders((await call(maya.page, 'GET', `/api/frames/${id}`)).html).sliders[0]!.text
const updated = async () => (await call(maya.page, 'GET', `/api/frames/${lake.id}`)).updatedAt
const box = (page: Page, selector: string) =>
  page.$eval(selector, (el) => {
    const { x, y, width, height } = el.getBoundingClientRect()
    return { x, y, width, height }
  })
const colour = (page: Page) => page.$eval(SQUARE, (el) => getComputedStyle(el).backgroundColor)
const value = (page: Page) => page.$eval(SQUARE, (el) => el.getAttribute('aria-valuetext'))
/** The name one can see in the row, by where it is painted and by its colour, or null. */
const nameBeside = (page: Page, name: string) =>
  page.$eval(
    ROW,
    (row, name) => {
      const at = [...row.querySelectorAll('span')].find(
        (el) => el.childElementCount === 0 && el.textContent === name && el.getBoundingClientRect().height > 10,
      )
      return at ? getComputedStyle(at.parentElement!).backgroundColor : null
    },
    name,
  )
/** What a screen reader is told in the row. */
const told = (page: Page) => page.$eval(`${ROW} span[role="status"]`, (el) => el.textContent)
const YELLOW = 'rgb(255, 255, 45)'
const PINK = 'rgb(243, 196, 212)'
const WHITE = 'rgb(255, 255, 255)'

/** A hand on the row: it presses in the middle, then goes to an hour. The row is sixteen hours wide, and a pull
 *  begins from what the row shows. */
async function press(page: Page, to: number, steps = 8) {
  await page.bringToFront()
  const { x, y, width } = await box(page, ROW)
  const from = Number(await page.$eval(SQUARE, (el) => el.getAttribute('aria-valuenow')))
  await page.mouse.move(x + width / 2, y + 8)
  await page.mouse.down()
  return async (next = to) => page.mouse.move(x + width / 2 + ((next - from) / 16) * width, y + 8, { steps })
}
async function undo(page: Page) {
  await page.bringToFront()
  const mod = (await page.evaluate(() => /mac/i.test(navigator.platform))) ? 'Meta' : 'Control'
  await page.keyboard.down(mod)
  await page.keyboard.press('z')
  await page.keyboard.up(mod)
}

console.log('1. Inês pulls: everybody sees it')
await check('16:00 for all: Maya, Inês, Noé who can only look, a phone', hours, [16, 16, 16, 16])
const [before, stamp] = [await box(maya.page, `${ROW} [data-tune-number]`), await updated()]
let move = await press(ines.page, 18)
await move()
await check('18:00 for all, and the hand has not let go', hours, [18, 18, 18, 18])
await check('Maya reads it in her row', () => value(maya.page), '18:00')
await check('the square is pink for Maya, yellow for Inês', async () => [await colour(maya.page), await colour(ines.page)], [PINK, YELLOW])
await check('"Inês" beside it, on pink', () => nameBeside(maya.page, 'Inês'), PINK)
await check('no name in the row of the one who pulls', () => nameBeside(ines.page, 'Inês'), null)
await check('a screen reader is told', () => told(maya.page), 'Inês is moving Time')
await check('the row has not moved', async () => JSON.stringify(await box(maya.page, `${ROW} [data-tune-number]`)).replace(/"(x|width)":[^,]+,/g, ''), JSON.stringify(before).replace(/"(x|width)":[^,]+,/g, ''))
await check('no such row for Noé, nor on the phone', async () => [await noe.page.$(ROW), await phone.$(ROW)], [null, null])

console.log('2. saved only when it is let go')
await check('nothing is saved while it is pulled', async () => [await saved(), (await updated()) === stamp], ['16', true])
await ines.page.mouse.up()
await check('let go: 18:00 is saved, for all', async () => [await saved(), ...(await hours())], ['18', 18, 18, 18, 18])
await check('the name is gone, the square stays pink', async () => [await nameBeside(maya.page, 'Inês'), await told(maya.page), await colour(maya.page)], [null, '', PINK])
move = await press(ines.page, 12)
await move()
await check('pulled again, seen again', () => hour(maya.page), 12)
await ines.page.keyboard.press('Escape')
await ines.page.mouse.up()
await check('Esc: 18:00 is back for all, still saved', async () => [await saved(), ...(await hours())], ['18', 18, 18, 18, 18])
await undo(ines.page)
await check('⌘Z of Inês: 16:00, as the agent left it, white', async () => [await saved(), await hour(maya.page), await colour(maya.page)], ['16', 16, WHITE])

console.log('3. the messages')
sent.length = 0
heard.length = 0
move = await press(ines.page, 10, 1)
const begun = Date.now()
for (let step = 0; Date.now() - begun < 3_000; step++) await move(10 + (step % 40) / 4)
await ines.page.mouse.up()
const seconds = (Date.now() - begun) / 1000
await check('saved', async () => (await saved()) !== '16', true)
await wait(400)
console.log(`    ${sent.length} sent and ${heard.length} received in ${seconds.toFixed(1)} s of pulling`)
await check('ten a second at most, and more than three', () => [sent.length <= seconds * 10 + 3, sent.length > seconds * 3], [true, true])
await check('each has a list of frames', () => sent.every(({ message }) => Array.isArray(message.pulls) && message.pulls.every((p: Any) => p.frameIds.join() === lake.id)), true)
await check('the last one is empty: it is over', () => [sent.at(-1)!.message.pulls, heard.at(-1)!.message.pulls], [[], []])
await undo(ines.page)
await check('and ⌘Z', () => saved(), '16')

console.log('4. what the server and the screen refuse')
/** A socket of its own in somebody's page, with the account of that page: it can say what no screen says. */
const speak = (page: Page, pulls: object[], more = {}) =>
  page.evaluate(
    async (canvasId, pulls, more) => {
      const ws = new WebSocket(`${location.origin.replace('http', 'ws')}/ws`)
      await new Promise((done) => (ws.onopen = done))
      const init = new Promise<void>((done) => (ws.onmessage = ({ data }) => JSON.parse(data).type === 'init' && done()))
      ws.send(JSON.stringify({ type: 'join', canvasId, clientId: 'by-hand', name: 'Maya', kind: 'user' }))
      await init
      ws.send(JSON.stringify({ type: 'slider:pull', pulls, ...more }))
      ;(window as any).spoken = ws
    },
    canvas.id,
    pulls,
    more,
  )
const hush = (page: Page) => page.evaluate(() => (window as any).spoken.close())
const time = (text: string, ...frameIds: string[]) => ({ variable: '--time', text, frameIds: frameIds.length ? frameIds : [lake.id] })
await maya.page.bringToFront()
heard.length = 0
await speak(noe.page, [time('20')])
await wait(700)
await check('Noé can only look: the server passes nothing on', async () => [heard.length, await hour(maya.page)], [0, 16])
await hush(noe.page)
await speak(ines.page, [time('20', lake.id, pond.id)], { name: 'Maya', userId: 'maya' })
await check('two frames in one message, both follow', async () => [heard.length, await hour(maya.page), await hour(maya.page, 'Pond')], [1, 20, 20])
await check('the name is the one of the account, not the one it claims', () => [heard[0]?.message.name, heard[0]?.message.userId === 'maya'], ['Inês', false])
await hush(ines.page)
await check('that connection closes: both are back', async () => [await hour(maya.page), await hour(maya.page, 'Pond')], [16, 16])
heard.length = 0
await speak(ines.page, [time('99')])
await check('99 hours arrives', () => heard.length, 1)
await wait(300)
await check('and is not shown', async () => [await hour(maya.page), await value(maya.page)], [16, '16:00'])
await hush(ines.page)

console.log('5. two hands on one slider')
const mayas = await press(maya.page, 12)
await mayas()
await check('Maya pulls to 12:00, all see it', hours, [12, 12, 12, 12])
const hers = await press(ines.page, 20)
await hers()
await check('Inês to 20:00: each has her own, the others the last', hours, [12, 20, 20, 20])
await check('and each has a yellow square', async () => [await colour(maya.page), await colour(ines.page)], [YELLOW, YELLOW])
await ines.page.mouse.up()
await check('Inês lets go first: 20 is saved, Maya still pulls', async () => [await saved(), await hour(maya.page)], ['20', 12])
await maya.page.bringToFront()
await maya.page.mouse.up()
await check('Maya lets go last: 12 wins, for all', async () => [await saved(), ...(await hours())], ['12', 12, 12, 12, 12])
await undo(maya.page)
await check('⌘Z of Maya: 16, from before her own pull', async () => [await saved(), ...(await hours())], ['16', 16, 16, 16, 16])

console.log('6. leaving in the middle')
move = await press(ines.page, 19)
await move()
await check('19:00 for the others', () => hour(maya.page), 19)
/* the page of Inês stands still with its connection open, as on a computer that sleeps */
const asleep = Date.now()
void ines.page.evaluate(() => {
  const end = Date.now() + 9_000
  while (Date.now() < end);
}).catch(() => {})
await check('her page says nothing any more: what is saved is back', () => hour(maya.page), 16)
const took = (Date.now() - asleep) / 1000
console.log(`    after ${took.toFixed(1)} s`)
await check('in three to seven seconds', () => took > 3 && took < 7, true)
await check('and nothing is saved', () => saved(), '16')
await ines.page.close()
const again = await tab(ines.context)
await again.goto(HERE)
await settings(again)
await again.waitForSelector(ROW)
move = await press(again, 19)
await move()
await check('a new tab pulls: 19:00 for the others', async () => [await hour(maya.page), await hour(noe.page)], [19, 19])
await check('with her name', () => nameBeside(maya.page, 'Inês'), PINK)
const closed = Date.now()
await again.close()
await check('the tab closes: 16:00 is back', async () => [await hour(maya.page), await hour(noe.page), await hour(phone)], [16, 16, 16])
console.log(`    after ${Date.now() - closed} ms`)
await check('the name is gone, the square is white, nothing is saved', async () => [await nameBeside(maya.page, 'Inês'), await colour(maya.page), await saved()], [null, WHITE, '16'])

console.log('7. the thing itself')
const SKY = HTML.replace('</head>', '<style>.sun{position:absolute;width:40px;left:calc(var(--time)*30px);top:200px}</style></head>').replace('class="sun"', 'class="sun" data-doop-grip="--time"')
const sky = await make('Sky', { html: SKY, x: 1400 })
const THERE = `${WEB}/c/${canvas.id}?frame=${sky.id}`
const hand = await tab(ines.context)
await Promise.all([maya.page, noe.page, hand].map((page) => page.goto(THERE)))
for (const page of [maya.page, hand]) await settings(page)
const GRIP = '[data-grip="--time"]'
await Promise.all([maya.page, hand].map((page) => page.waitForSelector(GRIP)))
/** Where the middle of the sun is on the screen for an hour, by the sum that its CSS does. */
const sunAt = async (page: Page, at: number) => {
  const { x, y, width } = await box(page, 'iframe[title="Sky"]')
  return { x: x + ((at * 30 + 20) * width) / 700, y: y + (220 * width) / 700 }
}
const text = async (page: Page) =>
  (await (await page.waitForSelector('iframe[title="Sky"]'))!.contentFrame())!.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--time').trim())
const texts = () => Promise.all([maya.page, hand, noe.page].map(text))
const squareIsOnIt = async (page: Page, at: number) => {
  const [square, sun] = [await box(page, GRIP), await sunAt(page, at)]
  return Math.hypot(square.x + square.width / 2 - sun.x, square.y + square.height / 2 - sun.y) < 1.5
}
const gripColour = (page: Page) => page.$eval(GRIP, (el) => getComputedStyle(el).backgroundColor)
await hand.bringToFront()
await wait(400)
const [start, end] = [await sunAt(hand, 16), await sunAt(hand, 19)]
await hand.mouse.move(start.x, start.y)
await hand.mouse.down()
await hand.mouse.move(end.x, end.y, { steps: 8 })
await check('Inês pulls the sun to 19:00: the frame follows for Maya and Noé', texts, ['19', '19', '19'])
await check('the square of Maya is on the sun', () => squareIsOnIt(maya.page, 19), true)
await check('pink, as in the row, where the name is', async () => [await gripColour(maya.page), await colour(maya.page), await value(maya.page), await nameBeside(maya.page, 'Inês')], [PINK, PINK, '19:00', PINK])
await check('Noé has no square', () => noe.page.$(GRIP), null)
await check('nothing is saved', () => saved(sky.id), '16')
const row = await press(maya.page, 10)
await row()
await check('Maya pulls the row to 10:00: each has their own, Noé the last', texts, ['10', '19', '10'])
await maya.page.mouse.up()
await check('Maya lets go first: Inês still pulls', async () => [await saved(sky.id), ...(await texts())], ['10', '19', '19', '19'])
await hand.bringToFront()
await hand.mouse.up()
await check('Inês lets go last: 19 wins', async () => [await saved(sky.id), ...(await texts())], ['19', '19', '19', '19'])

console.log('8. a page of fifty, in one row')
const CARD = (value: number) => `<!doctype html><html><head><title>Card</title><style data-doop-slider="Corners" data-min="0" data-max="40" data-step="1" data-unit="px">:root{--corners:${value}}</style><style>body{margin:0}.card{width:200px;height:120px;background:#1f5c43;border-radius:calc(var(--corners)*1px)}</style></head><body><div class="card"></div></body></html>`
const wide = await call(maya.page, 'POST', '/api/canvases', { name: 'Fifty, to throw away' })
const cards: string[] = []
for (let at = 0; at < 50; at++)
  cards.push((await call(maya.page, 'POST', `/api/canvases/${wide.id}/frames`, { name: `Card ${at}`, x: (at % 10) * 340, y: Math.floor(at / 10) * 300, width: 300, height: 240, html: CARD(at ? 12 : 20) })).id)
await call(maya.page, 'POST', `/api/canvases/${wide.id}/members`, { email: 'ines@fieldnote.example' })
await call(maya.page, 'PATCH', `/api/canvases/${wide.id}`, { linkAccess: 'view' })
await Promise.all([maya.page.goto(`${WEB}/c/${wide.id}`), hand.goto(`${WEB}/c/${wide.id}`), noe.page.goto(`${WEB}/c/${wide.id}?frame=${cards[0]}`)])
for (const page of [maya.page, hand]) await settings(page)
const ALL = '[data-tune-row="--corners"]'
await Promise.all([maya.page, hand].map((page) => page.waitForSelector(ALL)))
const all = (page: Page) =>
  page.$eval(ALL, (el) => {
    const square = el.querySelector('[role="slider"]')!
    return [square.getAttribute('aria-valuetext'), getComputedStyle(square).backgroundColor, !!el.querySelector('[data-tune-hand]')?.textContent?.includes('Inês')]
  })
const drawn = async (page: Page) =>
  Promise.all((await page.$$('iframe[data-doop-frame]')).map(async (one) => (await one.contentFrame())!.$eval('.card', (el) => getComputedStyle(el).borderTopLeftRadius)))
const corners = async () => {
  const { frames } = await call(maya.page, 'GET', `/api/canvases/${wide.id}`)
  const values = frames.map((one: Any) => readSliders(one.html).sliders[0]!.text)
  return Object.fromEntries([...new Set<string>(values)].map((value) => [value, values.filter((one: string) => one === value).length]))
}
/** Fifty saves, a few at a time: on a small machine that is long, so wait up to two minutes and say how long it took. On the
    way a frame has its old value or the new one, and never goes back; anything else is a NO. */
async function fifty(what: string, before: Any, after: Any) {
  const start = Date.now()
  const old = Object.keys(before)
  const [target, count] = Object.entries(after).sort((a: Any, b: Any) => b[1] - a[1])[0]! as [string, number]
  let most = 0
  let wrong: Any = null
  let got: Any = {}
  do {
    got = await corners()
    const done = got[target] ?? 0
    if (Object.keys(got).some((value) => !old.includes(value) && !(value in after)) || done < most) wrong ??= got
    most = Math.max(most, done)
    if (done === count && same(got, after)) break
    await wait(250)
  } while (Date.now() - start < 120_000)
  console.log(`    ${((Date.now() - start) / 1000).toFixed(1)} s`)
  await check(what, () => got, after, 0)
  await check('on the way, only the old value or the new one, and none goes back', () => wrong, null, 0)
}
const same = (a: Any, b: Any) => JSON.stringify(a) === JSON.stringify(b)
await check('"12 to 20px" for Maya', () => all(maya.page), ['12 to 20px', WHITE, false])
await check('from near, Noé has several live frames', async () => (await drawn(noe.page)).length > 1, true)
heard.length = 0
await hand.bringToFront()
const whole = await box(hand, ALL)
await hand.mouse.move(whole.x + 60, whole.y + 8)
await hand.mouse.down()
/* from 20, the highest: ten more is a quarter of the row */
await hand.mouse.move(whole.x + 60 + whole.width / 4, whole.y + 8, { steps: 20 })
await check('Inês pulls all to 30px: Maya reads it, pink, with the name', () => all(maya.page), ['30px', PINK, true])
await check('every live frame of Noé follows', async () => [...new Set(await drawn(noe.page))], ['30px'])
await check('one message has the fifty frames, once', () => heard.at(-1)!.message.pulls.map((one: Any) => one.frameIds.length), [50])
console.log(`    ${JSON.stringify(heard.at(-1)!.message).length} characters a message`)
await check('nothing is saved', corners, { 12: 49, 20: 1 })
await hand.mouse.up()
await fifty('let go: all fifty are saved', { 12: 49, 20: 1 }, { 30: 50 })
await check('the name is gone', () => all(maya.page), ['30px', PINK, false])
await undo(hand)
await fifty('⌘Z of Inês: each frame has its own again', { 30: 50 }, { 12: 49, 20: 1 })
await check('and Maya sees it', () => all(maya.page).then((one) => one[0]), '12 to 20px')

console.log(bad ? `${bad} NO` : 'all ok')
await browser.close()
process.exit(bad ? 1 : 0)
CHECK
node_modules/.bin/tsx .playwright-mcp/DIA-165/check.mts
FIN_DU_MORCEAU
echo "######## 4. Write the script and run it"
demarrer
( time timeout 1200 bash trial/1-write-the-script-and-run-it.sh ) 2>&1 | tee trial-out/1-write-the-script-and-run-it.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-write-the-script-and-run-it.log
arreter
cat > trial/2-the-pictures-on-a-fresh-demo.sh <<'FIN_DU_MORCEAU'
cat > .playwright-mcp/DIA-165/shots.mts <<'SHOTS'
/* Throwaway. The pictures of the pull request, on a fresh demo: what Maya sees while Inês pulls a slider and has not
   let go, in the two themes. Demo data only, on a canvas of its own. */
import { existsSync, mkdirSync } from 'node:fs'
import puppeteer, { type Page } from 'puppeteer-core'

const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const OUT = process.env.OUT ?? '.playwright-mcp/DIA-165'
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
const post = (page: Page, url: string, data: object) =>
  page.evaluate(
    async (url, body) => {
      const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body })
      if (!res.ok) throw new Error(`${url}: ${res.status}`)
      return res.json()
    },
    url,
    JSON.stringify(data),
  )
async function person(url: string, body: object) {
  const page = await (await browser.createBrowserContext()).newPage()
  page.setDefaultTimeout(20_000)
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.setViewport({ width: 1440, height: 900 })
  await page.goto(WEB)
  await page.evaluate(() => {
    localStorage.setItem('doop-locale', 'en')
    localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  })
  await post(page, url, body)
  return page
}
/** A canvas opens on Agent. What is read here is in Settings, the tab beside it. */
async function settings(page: Awaited<ReturnType<typeof person>>) {
  const tab = '[data-right-column] [role="tab"][id$="-trigger-settings"]'
  await page.bringToFront()
  await page.locator(tab).click()
  await page.waitForSelector(`${tab}[aria-selected="true"]`)
}
const password = 'fieldnote-demo-only'
const maya = await person('/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password })
const ines = await person('/api/auth/sign-up/email', { email: 'ines@fieldnote.example', password, name: 'Inês' })
const canvas = await post(maya, '/api/canvases', { name: 'Lake at dusk' })
const lake = { name: 'Lake', width: 760, height: 560, html: LANDSCAPE }
const frame = await post(maya, `/api/canvases/${canvas.id}/frames`, lake)
await post(maya, `/api/canvases/${canvas.id}/members`, { email: 'ines@fieldnote.example' })
const ROW = '[data-tune-row="--time"]'
for (const page of [maya, ines]) {
  await page.goto(`${WEB}/c/${canvas.id}?frame=${frame.id}`)
  await settings(page)
  await page.waitForSelector(ROW)
}
await ines.bringToFront()
const row = (await (await ines.$(ROW))!.boundingBox())!
await ines.mouse.move(row.x + 100, row.y + 8)
await ines.mouse.down()
await ines.mouse.move(row.x + 100 + (row.width * 3.5) / 16, row.y + 8, { steps: 8 })
await maya.bringToFront()
await maya.waitForSelector(`${ROW} [aria-valuetext="19:30"]`)
for (const theme of ['light', 'dark']) {
  await maya.evaluate((theme) => document.documentElement.classList.toggle('dark', theme === 'dark'), theme)
  await maya.mouse.move(700, 780)
  await maya.evaluate(() => document.fonts.ready.then(() => undefined))
  await wait(900)
  await maya.waitForSelector(`${ROW} [aria-valuetext="19:30"]`)
  const { html } = await maya.evaluate((id) => fetch(`/api/frames/${id}`).then((res) => res.json()), frame.id)
  if (!html.includes('--time:16')) throw new Error('it is saved: the hand has let go')
  await maya.screenshot({ path: `${OUT}/${theme}.png` })
  console.log(`${theme}.png`)
}
await browser.close()
SHOTS
node_modules/.bin/tsx .playwright-mcp/DIA-165/shots.mts
FIN_DU_MORCEAU
echo "######## 5. The pictures, on a fresh demo"
demarrer
( time timeout 1200 bash trial/2-the-pictures-on-a-fresh-demo.sh ) 2>&1 | tee trial-out/2-the-pictures-on-a-fresh-demo.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/2-the-pictures-on-a-fresh-demo.log
arreter
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
