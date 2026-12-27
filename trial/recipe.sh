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
cat > trial/1-the-head-of-the-timeline-at-its-threshol.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-180
cat > .playwright-mcp/DIA-180/head.mts <<'HEAD'
/* Throwaway. The head of the timeline, with a key under the playhead, one pixel before each width where it changes, on it, and one pixel after. On the demo. Demo data only. */
import { existsSync } from 'node:fs'
import puppeteer from 'puppeteer-core'
import { en } from '../../src/lib/i18n/en'
import { ptBR } from '../../src/lib/i18n/pt-BR'

const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const CHROME = process.env.CHROME_PATH
if (!CHROME || !existsSync(CHROME)) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
type Any = Record<string, any>
let bad = 0


const page = await browser.newPage()
page.setDefaultTimeout(15000)
page.setDefaultNavigationTimeout(60000)
await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
await page.setViewport({ width: 1440, height: 900 })
await page.goto(WEB)
const film: string = await page.evaluate(async () => {
  localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  const headers = { 'content-type': 'application/json' }
  await fetch('/api/auth/sign-in/email', { method: 'POST', headers, body: JSON.stringify({ email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' }) })
  const all = await (await fetch('/api/canvases')).json()
  return all.find((one: Any) => one.name.startsWith('Fieldnote — Web')).id
})
const HEAD = '[data-slot="motion-timeline"] header'

/** The width of the head, the room left in it, and what is wrong with its seven buttons. */
const read = () =>
  page.$eval(HEAD, (head) => {
    const at = head.getBoundingClientRect()
    const all = [...head.querySelectorAll('button')]
    const strip = head.querySelector('.flex-1')!
    const wrong = all.flatMap((el, i) => {
      const box = el.getBoundingClientRect()
      const next = all[i + 1]?.getBoundingClientRect()
      const y = (box.top + box.bottom) / 2
      const hit = (x: number) => el.contains(document.elementFromPoint(x, y))
      const bad = box.width < 24 || el.scrollWidth > el.clientWidth + 1 || box.left < at.left || box.right > at.right || (next && next.left < box.right) || !hit(box.left + 2) || !hit(box.right - 2)
      return bad ? [el.getAttribute('aria-label') ?? el.textContent!.trim()] : []
    })
    if (all.length !== 7) wrong.push(`${all.length} buttons`)
    const room = strip.getBoundingClientRect().right - strip.lastElementChild!.getBoundingClientRect().right
    return { width: at.width, room: Math.round(room * 10) / 10, wrong }
  })
const setWindow = async (width: number) => {
  await page.setViewport({ width, height: 900 })
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 30)))))
}
/** The window in which the head is exactly this wide; none from 901 to 1920 when it cannot be. */
async function headOf(target: number): Promise<number | null> {
  let window = Math.min(1920, Math.max(901, target + 660))
  for (let i = 0; i < 12; i++) {
    await setWindow(window)
    const off = target - (await read()).width
    if (!off) return window
    const next = Math.min(1920, Math.max(901, window + off))
    if (next === window) return null
    window = next
  }
  return null
}
const say = ({ width, room, wrong }: Awaited<ReturnType<typeof read>>, what: string) => {
  if (wrong.length) bad++
  console.log(`${wrong.length ? 'NO ' : 'ok '} ${what}: the head is ${width}, ${room} left${wrong.length ? `. Wrong: ${wrong.join(', ')}` : ''}`)
}

for (const [locale, words] of [['en', en], ['pt-BR', ptBR]] as const)
  for (const layout of ['floating', 'docked'] as const) {
    await page.evaluate((locale, layout) => {
      localStorage.setItem('doop-locale', locale)
      localStorage.setItem('doop:panel-layout', layout)
      localStorage.setItem('doop:rulers', layout === 'floating' ? '1' : '0')
    }, locale, layout)
    await setWindow(1440)
    await page.goto(`${WEB}/c/${film}`)
    await page.locator('::-p-xpath(//*[@data-page-id]//button[.="Launch film"])').click()
    await wait(500)
    await page.click('[data-canvas-title] [aria-haspopup="menu"]')
    for (const name of [words.actions.menuView, words.motion.open]) await page.locator(`::-p-xpath(//*[starts-with(@role,"menuitem")][starts-with(.,"${name}")])`).click()
    await page.waitForSelector(`${HEAD} button:nth-of-type(2):enabled`)
    await wait(500)
    console.log(`\n-- ${locale}, ${layout}${layout === 'floating' ? ' with the rulers' : ''}`)
    if (layout === 'floating') for (const width of [1059, 1060, 1061]) { await setWindow(width); say(await read(), `window ${width}`) }
    const steps = await page.$eval(HEAD, (head) => [...new Set([...head.outerHTML.matchAll(/@max-\[(\d+)px\]/g)].map((one) => Number(one[1])))].sort((a, b) => a - b))
    if (steps.length < 6) { bad++; console.log(`NO  only ${steps.length} widths where it changes`) }
    for (const step of steps)
      for (const target of [step - 1, step, step + 1]) {
        const window = await headOf(target)
        if (window === null) console.log(`--  head ${target}: no window from 901 to 1920 has it`)
        else say(await read(), `${step}, window ${window}`)
      }
  }
console.log(bad ? `\n${bad} wrong` : '\nall right')
await browser.close()
process.exit(bad ? 1 : 0)
HEAD
node_modules/.bin/tsx .playwright-mcp/DIA-180/head.mts
FIN_DU_MORCEAU
echo "######## 9. The head of the timeline at its thresholds"
demarrer
( time timeout 1200 bash trial/1-the-head-of-the-timeline-at-its-threshol.sh ) 2>&1 | tee trial-out/1-the-head-of-the-timeline-at-its-threshol.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-the-head-of-the-timeline-at-its-threshol.log
arreter
cat > trial/2-two-requests-the-first-of-which-arrives-.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-180
cat > .playwright-mcp/DIA-180/order.mts <<'ORDER'
/* Throwaway. Two requests, one answered after the other was: Agent shows the last one sent. On the demo: real pages, real keys, the real server. Demo data only. */
import { existsSync } from 'node:fs'
import puppeteer, { type HTTPRequest, type KeyInput, type Page } from 'puppeteer-core'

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
const press = async (page: Page, key: KeyInput, ...held: KeyInput[]) => {
  for (const one of held) await page.keyboard.down(one)
  await page.keyboard.press(key)
  for (const one of held) await page.keyboard.up(one)
  await wait(120)
}
const blur = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement).blur())
const row = (name: string) => `::-p-xpath(//*[@data-layers-panel]//*[@role="treeitem"][.//*[normalize-space(.)="${name}"]])`
const pick = async (page: Page, name: string) => { await page.locator(row(name)).click(); await wait(350); await blur(page) }
const go = async (page: Page, id: string, path = '') => {
  await page.goto(`${WEB}/c/${id}${path}`)
  await page.waitForSelector('[data-frame-surface]')
  await wait(1500)
}

const maya = await person('maya')
const SCREEN = '<!doctype html><html><body style="margin:0;font:28px/40px sans-serif;padding:20px"><h1>Good morning</h1></body></html>'
const { id } = await call(maya, 'POST', '/api/canvases', { name: 'Two requests' })
for (const [i, name] of ['Today', 'Later'].entries()) await call(maya, 'POST', `/api/canvases/${id}/frames`, { name, x: i * 780, y: 0, width: 700, height: 400, html: SCREEN })
await go(maya, id)

/** The next request to the conversation waits here until it is told to leave, or to fail. */
let waiting = false
let held: HTTPRequest | null = null
await maya.setRequestInterception(true)
maya.on('request', (request) => {
  if (waiting && request.method() === 'POST' && request.url().endsWith('/chat')) { waiting = false; held = request } else void request.continue()
})
const isHeld = async () => { for (let i = 0; i < 100 && !held; i++) await wait(100); if (!held) throw new Error('nothing was sent') }
const let_ = async (how: 'leave' | 'fail') => { const one = held!; held = null; await (how === 'leave' ? one.continue() : one.abort()) }

const lines = async () => ((await call(maya, 'GET', `/api/canvases/${id}/chat`)) as Any[]).filter((l) => !l.agent)
const has = (words: string) => async () => (await lines()).some((l) => l.text === words)
const inThread = (words: string) => async () => maya.$$eval(THREAD, (all, words) => all.some((el) => (el.textContent ?? '').includes(words)), words)
const inField = () => maya.$eval(AGENT, (el) => (el as HTMLTextAreaElement).value)
const field = async (words: string) => { await maya.click(AGENT); await maya.keyboard.type(words); await press(maya, 'Enter') }
const beside = async (words: string) => { await blur(maya); await press(maya, '/'); await maya.waitForSelector(`${LINE}[data-side]:not(.opacity-0)`); await wait(300); await maya.keyboard.type(words); await press(maya, 'Enter') }
const lineGone = () => maya.waitForSelector(LINE, { hidden: true })
/* nothing moves after this: what was going to move has moved */
const settle = () => wait(700)
const newThread = async () => { await maya.locator('::-p-xpath(//*[@data-right-column]//button[normalize-space(.)="New thread" or @aria-label="New thread"])').click(); await wait(200) }
await pick(maya, 'Today')

console.log('\n-- A: the field, then the line. The first is the last to arrive')
waiting = true
await field('A one, from the field'); await isHeld()
await beside('A two, from the line'); await lineGone()
await check('A. the second is there first: Agent is on it', inThread('A two'), true)
await let_('leave')
await check('A. the server has the first too', has('A one, from the field'), true)
await check('A. its words have left the field', inField, '')
await settle()
await check('A. Agent is still on the second', inThread('A two'), true)
await check('A. and not on the first', inThread('A one'), false)

console.log('\n-- B: the line, then the line')
await pick(maya, 'Today')
waiting = true
await beside('B one, from the line'); await isHeld()
await press(maya, 'Escape'); await lineGone()
await pick(maya, 'Later')
await beside('B two, from the line'); await lineGone()
await check('B. Agent is on the second', inThread('B two'), true)
await let_('leave')
await check('B. the server has the first too', has('B one, from the line'), true)
await settle()
await check('B. Agent is still on the second', inThread('B two'), true)

console.log('\n-- C: the line, then the field')
await pick(maya, 'Today')
await newThread()
waiting = true
await beside('C one, from the line'); await isHeld()
await press(maya, 'Escape'); await lineGone()
await field('C two, from the field')
await check('C. Agent is on the second', inThread('C two'), true)
await let_('leave')
await check('C. the server has the first too', has('C one, from the line'), true)
await settle()
await check('C. Agent is still on the second', inThread('C two'), true)

console.log('\n-- D: the field, then the line, and the first fails')
const talk = (await lines()).find((l) => l.text === 'C two, from the field')!
waiting = true
await field('D one, for C two'); await isHeld()
await pick(maya, 'Later')
await beside('D two, from the line'); await lineGone()
await check('D. Agent is on the second', inThread('D two'), true)
await let_('fail')
await check('D. it failed: Agent is back on the conversation of the first', inThread('C two'), true)
await check('D. with its words in the field', inField, 'D one, for C two')
await maya.click(AGENT)
await press(maya, 'Enter')
await check('D. sent again, the server has it', has('D one, for C two'), true)
await check('D. in the conversation it was written for', async () => (await lines()).filter((l) => l.text.startsWith('D ')).map((l) => [l.text, (l.threadId ?? l.id) === (talk.threadId ?? talk.id)]).sort(), [['D one, for C two', true], ['D two, from the line', false]])

console.log(bad ? `\n${bad} wrong` : '\nall right')
await browser.close()
process.exit(bad ? 1 : 0)
ORDER
node_modules/.bin/tsx .playwright-mcp/DIA-180/order.mts
FIN_DU_MORCEAU
echo "######## 8. Two requests, the first of which arrives last"
demarrer
( time timeout 1200 bash trial/2-two-requests-the-first-of-which-arrives-.sh ) 2>&1 | tee trial-out/2-two-requests-the-first-of-which-arrives-.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/2-two-requests-the-first-of-which-arrives-.log
arreter
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
