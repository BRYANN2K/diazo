set +e
mkdir -p trial-out
bun install --frozen-lockfile
export CHROME_PATH="${CHROME_PATH:-$(./node_modules/.bin/browsers install "chrome@$(cat .chrome-version)" --path "$HOME/.cache/doop-chrome" | sed 's/^[^ ]* //' | tail -1)}"
"$CHROME_PATH" --version

export DEMO_API_PORT=4562
export DEMO_WEB_PORT=4462

demarrer() {
  set -a
export DEMO_API_PORT=4562 DEMO_WEB_PORT=4462 DOOP_CUSTOM_PROVIDER_PRIVATE_HOSTS=true
node_modules/.bin/tsx scripts/seed-demo.ts > /tmp/dia162-demo.log 2>&1 &
DEMO_PID=$!
for i in $(seq 1 60); do grep -q 'demo ready' /tmp/dia162-demo.log && break; sleep 2; done; tail -1 /tmp/dia162-demo.log

  set +a
}
arreter() { pkill -f seed-demo; sleep 1; pkill -9 -f 'seed-demo|vite|server/index' ; sleep 1; }
cat > trial/1-write-the-scripts-and-check.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-162
cat > .playwright-mcp/DIA-162/kit.mts <<'KIT'
/* Throwaway. What check.mts, shots.mts and phone.mts share: the demo, frames of one's own, a real pointer. */
import { existsSync } from 'node:fs'
import puppeteer, { type Page } from 'puppeteer-core'

export const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const CHROME = process.env.CHROME_PATH
if (!CHROME || !existsSync(CHROME)) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
export const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, protocolTimeout: 20_000, args: ['--no-sandbox'] })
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
  page.setDefaultTimeout(15_000)
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.setViewport({ width, height: 900 })
  await page.goto(WEB)
  await page.evaluate((kept) => {
    const all = { 'doop-locale': 'en', 'doop:onboarding': '{"dismissed":true}', 'doop:right-column': 'open', ...kept }
    for (const [key, value] of Object.entries(all)) localStorage.setItem(key, value)
  }, kept)
  /* with ACCOUNT, somebody new, who has no model but the one of this script */
  const email = `${process.env.ACCOUNT ?? 'maya'}@fieldnote.example`
  const me = { email, password: 'fieldnote-demo-only' }
  await call(page, 'POST', '/api/auth/sign-in/email', me).catch(() => call(page, 'POST', '/api/auth/sign-up/email', { ...me, name: 'Nora Lind' }))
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

/* ---- the agent: Diazo on a small model of this script, so nothing leaves this computer ---- */
import { StubModel, type StubReply, type StubTurn } from '../../tests/stubModel.ts'
export { StubRefusal } from '../../tests/stubModel.ts'
/* it starts with the first page that needs it: a server that listens keeps a script alive */
let stub: StubModel | null = null
let says: Parameters<StubModel['says']>[0] = () => ({ text: 'Nothing to say.' })
export const connect = async (page: Page) => {
  stub ??= await StubModel.start()
  stub.says((turn) => says(turn))
  await stub.connect({
    post: async (url: string, body: object) => {
      await call(page, 'POST', url, body)
      return { status: 200, text: async () => '' }
    },
  } as never)
}
export const oneSlider = (name: string, value: number | string = 40) =>
  `<style data-doop-slider="${name}" data-min="0" data-max="100" data-step="1" data-unit="%">:root{--${name.toLowerCase().replace(/\W+/g, '-')}:${value}}</style>`
/** Puts these sliders in a frame: the call the agent makes. */
export const puts = (frameId: string, ...names: string[]): StubReply => ({
  calls: [{ name: 'edit_frame_html', args: { frame_id: frameId, find: '</head>', replace: `${names.map((one) => oneSlider(one)).join('')}</head>` } }],
})
/** What the agent does for each request, by a word of it: `draws` has its drawing turns, `chats` answers in place of them. */
export type Does = { draws?: (since: string[], turn: StubTurn) => StubReply | Promise<StubReply>; chats?: StubReply }
export const does = (all: Record<string, Does>) => {
  says = (turn) => {
    const isChat = turn.tools.includes('ask_in_chat')
    /* the newest request that has one of these words */
    const [word] = Object.keys(all).sort((a, b) => turn.kickoff.lastIndexOf(b) - turn.kickoff.lastIndexOf(a))
    const one = isChat
      ? all[word!]!
      : (Object.entries(all).find(([name]) => new RegExp(`yours to draw now:\\n[^\\n]*${name}`).test(turn.kickoff))?.[1] ?? all[word!]!)
    if (isChat) return one.chats ?? { calls: [{ name: 'start_design', args: { brief: 'Add what was asked.' } }] }
    return one.draws!(turn.since, turn)
  }
}

/** Every script is one of these: it ends by itself, closes what it opened, and says how it went. 0 is right, 1 is wrong,
 *  2 is that it took more than a hundred seconds. */
export async function script(body: () => Promise<boolean>): Promise<never> {
  setTimeout(() => {
    console.log('NO  stopped after 100 seconds')
    browser.process()?.kill('SIGKILL')
    process.exit(2)
  }, 100_000)
  let isRight = false
  try {
    isRight = await body()
  } catch (error) {
    console.log(`NO  ${error instanceof Error ? error.stack : String(error)}`)
  } finally {
    await Promise.race([Promise.allSettled([browser.close(), stub?.stop()]), wait(5000)])
  }
  process.exit(isRight ? 0 : 1)
}
KIT
cat > .playwright-mcp/DIA-162/check.mts <<'CHECK'
/* Throwaway. A slider that is asked for, on the demo: real pages, keys and server, and an agent of this script. One line
   for each thing. */
import type { Page } from 'puppeteer-core'
process.env.ACCOUNT ??= 'nora'
const { browser, call, connect, does, draw, oneSlider, person, pick, puts, script, settings, StubRefusal, wait, WEB } = await import('./kit.mts')
type Any = Record<string, any>

let bad = 0
/** Read until it is what it should be, for eight seconds at most. */
async function check(what: string, read: () => Promise<unknown>, wanted: unknown, ms = 8000) {
  const until = Date.now() + ms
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
const html = (...names: string[]) =>
  `<!doctype html><html><head>${names.map((one) => oneSlider(one)).join('')}</head><body style="margin:0;background:#f3ead8"><h1>Lake</h1></body></html>`
const one = (name: string, x: number, body: string, more: Any = {}) => ({ name, x, html: body, ...more })
const texts = (page: Page, selector: string) =>
  page.$$eval(selector, (all) => all.map((el) => (el as HTMLElement).innerText.replace(/\s+/g, ' ').trim()))
const has = async (page: Page, selector: string) => !!(await page.$(selector))
const rows = (page: Page) => page.$$eval('[data-tune-row]', (all) => all.map((el) => (el as HTMLElement).dataset.tuneRow))
const asks = (page: Page) => texts(page, '[data-tune-ask]')
const focus = (page: Page, selector: string) => page.evaluate((selector) => !!document.activeElement?.matches(selector), selector)
const off = (page: Page, selector: string) =>
  page.$eval(selector, (el) => [el.getAttribute('aria-disabled'), document.getElementById(el.getAttribute('aria-describedby') ?? '')?.textContent ?? null])
const PLUS = '[data-tune-plus]'
const SOME = '[data-tune-some]'
const FIELD = '[data-tune-field] input'
const LINE = '[data-tune-says="ask"]'
const HOW = 'Diazo makes the slider, and tries it from one end to the other.'
const sent: Any[] = []
const listen = (page: Page) =>
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().endsWith('/chat')) sent.push(JSON.parse(request.postData() ?? '{}'))
  })
const pickOne = async (page: Page, name: string) => {
  await page.keyboard.press('Escape')
  const all = await page.$$('[data-frame-name]')
  for (const el of all) if ((await el.evaluate((el) => el.textContent))?.includes(name)) return void (await el.click())
}
async function ask(page: Page, words: string) {
  await page.click(PLUS)
  await page.waitForSelector(FIELD)
  await page.keyboard.type(words)
  await page.keyboard.press('Enter')
}
const runsOf = async (page: Page, id: string) => (await call(page, 'GET', `/api/canvases/${id}/runs`)) as Any[]

await script(async () => {
const page = await person()
listen(page)
await connect(page)

/* ---- where one can ask ---- */
let canvas = await draw(page, 'Lake', [
  one('Lake', 0, html('Water')),
  one('Empty', 340, html()),
  one('Locked', 680, html('Water')),
])
const [lake, empty, locked] = canvas.frames
await call(page, 'PATCH', `/api/frames/${locked!.id}`, { locked: true })
await pickOne(page, 'Lake')
await check('1. "+" beside "Tune"', () => page.$eval(PLUS, (el) => [el.parentElement!.textContent!.startsWith('Tune'), el.getAttribute('aria-label')]), [true, 'Ask for a slider'])
/* a click on its name does not pick a locked one: its link does */
await page.goto(`${WEB}/c/${canvas.id}?frame=${locked!.id}`)
await settings(page)
await page.waitForSelector('[data-tune-row="--water"]')
await check('1. off in a locked frame', () => off(page, PLUS), ['true', 'This frame is locked'])
/* that link moved the camera */
await page.goto(`${WEB}/c/${canvas.id}`)
await settings(page)
await page.waitForSelector('[data-frame-name]')
await pickOne(page, 'Empty')
await check('3. a frame without a slider', () => texts(page, '[data-tune-none]'), ['No sliders on this page yet. Give me some'])

/* ---- the field ---- */
await pickOne(page, 'Lake')
await page.waitForSelector('[data-tune-row="--water"]')
await page.click(PLUS)
await check('1. the cursor is in the field', () => focus(page, FIELD), true)
await check('1. under it', () => texts(page, '[data-tune-field] p'), ['Say what you want to pull.'])
await check('2. the line above the bar, before a letter', () => texts(page, LINE), [`Enter ${HOW}`])
await page.keyboard.press('Enter')
await check('1. empty, it sends nothing', async () => sent.length, 0)
await page.keyboard.type('x'.repeat(70))
await check('1. sixty letters at most', () => page.$eval(FIELD, (el) => (el as HTMLInputElement).value.length), 60)
await page.keyboard.press('Escape')
await check('1. Esc closes it, and "+" has the focus', async () => [await has(page, FIELD), await focus(page, PLUS)], [false, true])

/* ---- birds, then clouds behind it ---- */
let free = () => {}
const held = new Promise<void>((done) => (free = done))
let answered = false
does({
  birds: { draws: async (since) => (since.length ? { text: 'Done.' } : (await held, puts(lake!.id, 'Flock'))) },
  clouds: {
    draws: (since) => {
      if (since.length) return { text: 'Done.' }
      if (answered) return puts(lake!.id, 'Clouds')
      answered = true
      return { calls: [{ name: 'ask_question', args: { question: 'Which sky?', options: ['Morning', 'Evening'] } }] }
    },
  },
})
const place = () => page.$eval('iframe[title="Lake"]', (el) => JSON.stringify(el.getBoundingClientRect()))
const before = await place()
await page.click(PLUS)
await page.keyboard.type('birds')
await check('2. the line has what one types', () => texts(page, LINE), [`birds Enter ${HOW}`])
await page.keyboard.press('Enter')
await check('6. its row', () => asks(page), ['birds Diazo makes it'])
await check('6. a dashed line without a square', () => page.$eval('[data-tune-ask]', (el) => [!!el.querySelector('[data-tune-dashes]'), !!el.querySelector('[role="slider"]')]), [true, false])
await check('5. what was sent', async () => sent.map(({ text, context, threadId }) => [text, context, threadId ?? null]), [['A slider for birds.', { frames: [lake!.id] }, null]])
await ask(page, 'clouds')
await check('6. two, and whose turn it is', () => asks(page), ['birds Diazo makes it', 'clouds Diazo makes it next'])
await check('6. the cyan square blinks, the white one does not', () => page.$$eval('[data-tune-wait] > :first-child', (all) => all.map((el) => getComputedStyle(el).animationName !== 'none')), [true, false])
await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }])
await check('6. both still, for who asked for less motion', () => page.$$eval('[data-tune-wait] > :first-child', (all) => all.map((el) => getComputedStyle(el).animationName !== 'none')), [false, false])
await page.emulateMediaFeatures([])
await check('5. neither the camera nor the tab moved', async () => [(await place()) === before, await has(page, '[data-ask-thread]')], [true, false])
await pickOne(page, 'Empty')
await check('7. another frame has none of them', () => asks(page), [])
await page.reload()
await settings(page)
await page.waitForSelector('[data-frame-name]')
await pickOne(page, 'Lake')
await check('7. after a reload they are there', () => asks(page), ['birds Diazo makes it', 'clouds Diazo makes it next'])
const also = await person(1440)
await also.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('doop:slider-ask:')).forEach((key) => localStorage.removeItem(key)))
await also.goto(`${WEB}/c/${canvas.id}?frame=${lake!.id}`)
await settings(also)
await also.waitForSelector('[data-tune-row="--water"]')
await check('7. another browser has none', () => asks(also), [])
free()
await check('8. the slider comes', () => rows(page), ['--water', '--flock'])
await check('8. with a cyan square', () => page.$eval('[data-tune-row="--flock"] [role="slider"]', (el) => (el as HTMLElement).dataset.tuneSquare), 'agent')
await check('9. its row went, the other asks', () => asks(page), ['No slider for clouds Which sky? Morning Evening'])
await page.click('[data-tune-ask] [data-run-option="Evening"]')
await check('9. one press answers, and the slider comes', () => rows(page), ['--water', '--flock', '--clouds'])
await check('8. no row is left', () => asks(page), [])
await check('two requests, two runs', async () => [sent.length, (await runsOf(page, canvas.id)).length], [2, 2])

/* ---- a question without a choice, a plan, none, a failure ---- */
does({ wind: { chats: { calls: [{ name: 'ask_in_chat', args: { question: 'From where does it blow?' } }] } } })
await ask(page, 'wind')
await check('9. a question without a choice', () => asks(page), ['No slider for wind From where does it blow? Answer in Agent'])
await page.click('[data-tune-thread]')
await check('9. one press opens it in Agent', () => has(page, '[data-ask-thread]'), true)
await settings(page)
does({ snow: { chats: { calls: [{ name: 'propose_plan', args: { summary: 'Snow', screens: [{ name: 'Snow', width: 800, height: 600, outline: 'Snow' }] } }] } } })
await ask(page, 'snow')
await check('9. a plan waits in Agent', async () => (await asks(page)).at(-1), 'snow A plan waits in Agent. Open it in Agent')
does({ trees: { chats: { text: 'There is no tree on this page, <b>so</b> there is nothing to move.' } } })
await ask(page, 'trees')
await check('10. it ends without one', async () => (await asks(page)).at(-1), 'No slider for trees There is no tree on this page, <b>so</b> there is nothing to move.')
does({ boats: { draws: (since) => (since.length ? { text: 'Done.' } : { calls: [{ name: 'edit_frame_html', args: { frame_id: lake!.id, find: '</head>', replace: `${oneSlider('Boats', 'many')}</head>` } }] }) } })
await ask(page, 'boats')
await check('10. one that nobody can pull is none', async () => (await asks(page)).at(-1), 'No slider for boats Diazo made one that nobody can pull. Ask again in other words.', 20_000)
does({ stars: { draws: () => { throw new StubRefusal(400) } } })
await ask(page, 'stars')
await check('10. a failure says what went wrong', async () => /^No slider for stars .{8}/.test((await asks(page)).at(-1) ?? ''), true, 30_000)
const count = (await asks(page)).length
await page.click('[data-tune-ask]:last-child button')
await check('10. the cross puts it away', async () => [(await asks(page)).length, await focus(page, PLUS)], [count - 1, true])

/* ---- it cannot be sent ---- */
await page.setOfflineMode(true)
await ask(page, 'fog')
await check('5. it stays with its words, and says why', async () => [await page.$eval(FIELD, (el) => (el as HTMLInputElement).value), (await texts(page, '[data-tune-field] p'))[0]!.length > 10], ['fog', true])
await page.setOfflineMode(false)
await page.keyboard.press('Escape')

/* ---- "Give me some" ---- */
let more = () => {}
const later = new Promise<void>((done) => (more = done))
does({ 'Give me some': { draws: async (since) => {
  const made = since.filter((said) => said.startsWith('edit_frame_html(')).length
  if (made === 0) return puts(empty!.id, 'Water')
  if (made === 1) return (await later, puts(empty!.id, 'Mist'))
  return { text: 'Done.' }
} } })
sent.length = 0
await pickOne(page, 'Empty')
await page.click(SOME)
await check('6. the first one shows, and the work goes on', async () => [await rows(page), await asks(page)], [['--water'], ['Diazo makes them']], 20_000)
more()
await check('8. each as it comes, then the line goes', async () => [await rows(page), await asks(page)], [['--water', '--mist'], []], 20_000)
await check('5. what was sent', async () => sent.map(({ text }) => text), ['Give me some sliders.'])

/* ---- a value that a hand has set, in the same group (DIA-163) ---- */
canvas = await draw(page, 'Both', [one('Both', 0, html())])
const both = canvas.frames[0]!.id as string
let goOn = () => {}
const pulled = new Promise<void>((done) => (goOn = done))
let end = () => {}
const looked = new Promise<void>((done) => (end = done))
does({ 'Give me some': { draws: async (since) => {
  const made = since.filter((said) => /^(edit|set)_frame_html\(/.test(said)).length
  if (made === 0) return puts(both, 'Water')
  if (made > 1) return (await looked, { text: 'Done.' })
  await pulled
  const asked = oneSlider('Water', 20).replace(' data-min', ' data-why="Low tide shows more of the pier." data-min')
  return { calls: [{ name: 'set_frame_html', args: { frame_id: both, html: html('Mist').replace('</head>', `${asked}</head>`) } }] }
} } })
await pickOne(page, 'Both')
await page.click(SOME)
await page.waitForSelector('[data-tune-row="--water"]')
await check('14. the frame is free between two writes', () => page.$eval('[data-tune-row="--water"] [role="slider"]', (el) => el.getAttribute('aria-disabled')), null)
await page.focus('[data-tune-row="--water"] [role="slider"]')
await page.keyboard.press('ArrowRight')
await check('14. a hand has set it', async () => ((await call(page, 'GET', `/api/canvases/${canvas.id}`)).frames[0].html as string).includes('data-set-by'), true)
goOn()
const inOrder = () => page.$$eval('[data-tune-row], [data-tune-question], [data-tune-ask]', (all) => all.map((el) => el.getAttribute('data-tune-row') ?? (el.hasAttribute('data-tune-question') ? 'question' : 'request')))
await check('14. the new one, the old one with its question, then the request', inOrder, ['--mist', '--water', 'question', 'request'], 20_000)
await check('14. the value stays, and is yours', () => page.$eval('[data-tune-row="--water"] [role="slider"]', (el) => [el.getAttribute('aria-valuenow'), (el as HTMLElement).dataset.tuneSquare]), ['41', 'you'])
await check('14. each is heard in its own region', async () => [(await page.$eval('[data-question-said]', (el) => el.textContent)), (await page.$eval('[data-tune-ask-said]', (el) => el.textContent))], ['Diazo asks you about Water. Low tide shows more of the pier.', 'Diazo makes them'])
if (process.env.LOOK) for (const width of [1440, 901]) {
  await page.setViewport({ width, height: 900 })
  await wait(700)
  await page.screenshot({ path: `${process.env.LOOK}/both-${width}.png` })
}
await page.setViewport({ width: 1440, height: 900 })
const [run] = await runsOf(page, canvas.id)
const { events } = (await call(page, 'GET', `/api/runs/${run!.id}`)) as Any
await check('14. the run was told of what is new, and not of the one that stayed', async () => events.filter((event: Any) => event.type === 'sliders').map((event: Any) => event.payload.added), [['--water'], ['--mist']])
end()
await check('14. the request goes, the question stands', inOrder, ['--mist', '--water', 'question'], 20_000)
await page.click('[data-tune-question] button')
await check('14. "Move it" gives the value', async () => [await inOrder(), await page.$eval('[data-tune-row="--water"] [role="slider"]', (el) => el.getAttribute('aria-valuenow'))], [['--mist', '--water'], '20'])

/* ---- several frames, and the page ---- */
canvas = await draw(page, 'App', ['One', 'Two', 'Three'].map((name, at) => one(name, at * 340, html())))
await check('4. nothing picked, nothing shared', () => texts(page, '[data-tune-none]'), ['No sliders on this page yet. Give me some'])
await pick(page, 2)
await check('4. several picked that share nothing: no group', () => has(page, PLUS), false)
await page.keyboard.press('Escape')
let made = 0
does({ corners: { draws: (since) => {
  made = since.filter((said) => said.startsWith('edit_frame_html(')).length
  return made < 3 ? puts(canvas.frames[made]!.id, 'Corners') : { text: 'Done.' }
} } })
sent.length = 0
await ask(page, 'corners')
await check('4. it comes once all of them have it', async () => [await rows(page), await asks(page)], [['--corners'], []], 20_000)
await check('5. what was sent', async () => sent.map(({ text, context }) => [text, Object.keys(context)]), [['A slider for corners, the same on each of them.', ['pages']]])
await pick(page, 2)
await check('4. several picked that share one: "+"', () => has(page, PLUS), true)
canvas = await draw(page, 'Many', Array.from({ length: 13 }, (_, at) => one(`P${at}`, at * 340, html())))
await check('4. thirteen frames', () => off(page, SOME), ['true', 'One request takes 12 frames at most'])

/* ---- 900px ---- */
await page.setViewport({ width: 900, height: 900 })
await page.goto(`${WEB}/c/${canvas.id}?frame=${canvas.frames[0]!.id}`)
await page.waitForSelector('[data-frame-name]')
await wait(1500)
await check('12. nothing of it at 900px', async () => [await has(page, PLUS), await has(page, '[data-tune-none]')], [false, false])

console.log(bad ? `${bad} NO` : 'all ok')
return !bad
})
CHECK
node_modules/.bin/tsx .playwright-mcp/DIA-162/check.mts
FIN_DU_MORCEAU
echo "######## 4. Write the scripts and check"
demarrer
( time timeout 1200 bash trial/1-write-the-scripts-and-check.sh ) 2>&1 | tee trial-out/1-write-the-scripts-and-check.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-write-the-scripts-and-check.log
arreter
cat > trial/2-the-pictures.sh <<'FIN_DU_MORCEAU'
cat > .playwright-mcp/DIA-162/shots.mts <<'SHOTS'
/* Throwaway. The three pictures of the pull request, on a fresh demo. Demo data only. */
import { mkdirSync } from 'node:fs'
process.env.ACCOUNT ??= 'lena'
const { call, COLOURS, connect, does, draw, person, script, StubRefusal, three, wait } = await import('./kit.mts')

const OUT = process.env.OUT ?? '.playwright-mcp/DIA-162'
mkdirSync(OUT, { recursive: true })
const LOOK = `<style>
*{box-sizing:border-box}body{margin:0;height:100vh;overflow:hidden;background:#f7f4ec;color:#1b201d;font-family:system-ui,sans-serif;font-size:15px;line-height:22px}
nav{display:flex;align-items:center;gap:28px;height:64px;padding:0 48px;font-size:14px}nav b{margin-right:auto;font-size:16px}
main{padding:48px;display:grid;gap:calc(var(--space)*1px);align-content:start}
h1{margin:0;font-size:46px;line-height:50px;font-weight:650;letter-spacing:-1.2px;max-width:560px}p{margin:0;max-width:460px;color:#57605a}
.picture{height:300px;border-radius:calc(var(--corners)*1px);background:var(--colour);overflow:hidden}.picture svg{display:block;width:100%;height:100%}
</style>`
const HILLS = '<svg viewBox="0 0 800 270" preserveAspectRatio="none"><circle cx="600" cy="80" r="40" fill="#e8c46a"/><path d="M0 230 190 90 330 190 480 70 800 240V270H0Z" fill="#ffffff40"/><path d="M0 270 260 170 460 250 640 160 800 230V270Z" fill="#00000030"/></svg>'
const site = `<!doctype html><html><head>${three(12, 18, COLOURS[1])}${LOOK}</head><body><nav><b>Fieldnote</b><span>Templates</span><span>Pricing</span><span>Customers</span></nav><main><div class="picture">${HILLS}</div><h1>How Brightside runs 40 visits a month</h1><p>Three researchers, one board, no spreadsheet.</p></main></body></html>`

await script(async () => {
const page = await person()
await connect(page)
const shot = async (name: string) => {
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  await wait(700)
  await page.screenshot({ path: `${OUT}/${name}.png` })
  console.log(`${name}.png`)
}
let tries = 0
does({
  clouds: { chats: { text: 'The hills are one drawing, and the clouds have no shape of their own in it yet.' } },
  /* it fails the first time, and works on it once it is tried again */
  birds: { draws: () => { if (++tries === 1) throw new StubRefusal(400); return new Promise(() => {}) } },
})
const { id } = await draw(page, 'Fieldnote site', [{ name: 'Customers', x: 0, width: 960, height: 680, html: site }])
await wait(1200)
await page.click('[data-frame-name]')
await page.waitForSelector('[data-tune-plus]')
const ask = async (words: string) => {
  await page.click('[data-tune-plus]')
  await page.waitForSelector('[data-tune-field] input')
  await page.keyboard.type(words)
}
await ask('birds')
await page.mouse.move(700, 760)
await shot('1-field-light')
await page.keyboard.press('Enter')
await page.waitForSelector('[data-tune-ask-why]')
await ask('the clouds')
await page.keyboard.press('Enter')
await page.waitForFunction(() => document.querySelectorAll('[data-tune-ask-why]').length === 2)
/* one run at a time: the first one waits above the second one once it is tried again, as with Retry in Agent */
const runs = (await call(page, 'GET', `/api/canvases/${id}/runs`)) as { chatMessageId: string; state: string }[]
await call(page, 'POST', `/api/chat/${runs.find(({ state }) => state === 'failed')!.chatMessageId}/retry`)
await page.waitForSelector('[data-tune-wait="making"]')
await page.mouse.move(700, 760)
for (const theme of ['light', 'dark']) {
  await page.evaluate((theme) => document.documentElement.classList.toggle('dark', theme === 'dark'), theme)
  await shot(`${theme === 'light' ? 2 : 3}-rows-${theme}`)
}
return true
})
SHOTS
node_modules/.bin/tsx .playwright-mcp/DIA-162/shots.mts
FIN_DU_MORCEAU
echo "######## 5. The pictures"
demarrer
( time timeout 1200 bash trial/2-the-pictures.sh ) 2>&1 | tee trial-out/2-the-pictures.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/2-the-pictures.log
arreter
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
