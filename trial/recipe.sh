set +e
mkdir -p trial-out
bun install --frozen-lockfile
export CHROME_PATH="${CHROME_PATH:-$(./node_modules/.bin/browsers install "chrome@$(cat .chrome-version)" --path "$HOME/.cache/doop-chrome" | sed 's/^[^ ]* //' | tail -1)}"
"$CHROME_PATH" --version

export DEMO_API_PORT=4585
export DEMO_WEB_PORT=4485

demarrer() {
  set -a
export DEMO_API_PORT=4585 DEMO_WEB_PORT=4485
node_modules/.bin/tsx scripts/seed-demo.ts > /tmp/dia129past-demo.log 2>&1 &
DEMO_PID=$!
for i in $(seq 1 60); do grep -q 'demo ready' /tmp/dia129past-demo.log && break; sleep 2; done; tail -1 /tmp/dia129past-demo.log

  set +a
}
arreter() { pkill -f seed-demo; sleep 1; pkill -9 -f 'seed-demo|vite|server/index' ; sleep 1; }
cat > trial/1-write-the-script-and-run-it.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-129-past
cat > .playwright-mcp/DIA-129-past/check.mts <<'CHECK'
/* Throwaway. The past conversations of DIA-129 in the demo: real pages, a real pointer, real keys,
   the real server. Demo data only. */
import { existsSync } from 'node:fs'
import puppeteer, { type Page } from 'puppeteer-core'

const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const CHROME = process.env.CHROME_PATH
if (!CHROME || !existsSync(CHROME)) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
type Any = Record<string, any>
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
async function visitor() {
  const page = await (await browser.createBrowserContext()).newPage()
  page.setDefaultTimeout(8000)
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.goto(WEB, { waitUntil: 'domcontentloaded', timeout: 30_000 })
  return page
}
const COLUMN = '[data-right-column]'
const PAST = `${COLUMN} [data-ask-view="past"]`
const still = (page: Page) =>
  page.evaluate(async () => {
    await Promise.all(document.getAnimations().filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime ?? Infinity)).map((a) => a.finished.catch(() => {})))
    for (let i = 0; i < 2; i++) await new Promise((done) => requestAnimationFrame(done))
  })
async function open(page: Page, canvas: string, { width = 1440, locale = 'en', theme = 'light', ready = '[data-right-column] [data-ask-past]' } = {}) {
  await page.setViewport({ width, height: 900 })
  await page.evaluate((locale, theme) => {
    localStorage.setItem('doop-locale', locale)
    localStorage.setItem('doop-theme', theme)
    localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  }, locale, theme)
  await page.goto(`${WEB}/c/${canvas}`, { waitUntil: 'domcontentloaded', timeout: 30_000 })
  await page.waitForSelector('[data-frame-surface]', { timeout: 30_000 })
  if (ready) await page.waitForSelector(ready)
  await still(page)
}
/** Ask for something in a conversation of its own. The demo answers any request with a plan. */
async function ask(page: Page, canvas: string, text: string) {
  const { id } = await call(page, 'POST', `/api/canvases/${canvas}/chat`, { text })
  for (let i = 0; i < 100; i++) {
    const chat = (await call(page, 'GET', `/api/canvases/${canvas}/chat`)) as Any as Any[]
    const plan = chat.find((line) => line.threadId === id && line.plan)
    if (plan) return { id: id as string, plan: plan.id as string }
    await new Promise((done) => setTimeout(done, 200))
  }
  throw new Error(`no plan for "${text}"`)
}
const maya = await visitor()
await call(maya, 'POST', '/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' })
const all = (await call(maya, 'GET', '/api/canvases')) as Any as Any[]
const app = all.find((one) => one.name.startsWith('Fieldnote — Web'))!.id as string
/* six conversations: the one of the demo, then five. Three plans are set aside, so their rows have
   an age; "Go design" on the fifth gives the agent three cards to draw: that one is at work. */
const TEXTS = ['Make the pricing page warmer.', 'Try a shorter headline on the landing page.', 'Give the dashboard a quiet empty state.', 'Draw the first three screens of the mobile app.', 'Check the contrast of every button.']
async function six() {
  const asked = []
  for (const text of TEXTS) asked.push(await ask(maya, app, text))
  for (const i of [0, 1, 2]) await call(maya, 'POST', `/api/chat/${asked[i]!.plan}/cancel`)
  return asked
}
const FIELD = `${COLUMN} [data-ask-field]`
const LINE = '[data-ask-beside]'
const CLOCK = `${COLUMN} [data-ask-past]`
const BACK = `${COLUMN} [data-ask-back]`
const MENU = '[data-ask-plus-menu]'
const NAME = 'Past conversations'
let bad = 0
/** Read until it is what it should be, for five seconds at most. */
async function check(what: string, read: () => Promise<unknown>, wanted: unknown) {
  const until = Date.now() + 5000
  let got: unknown
  do {
    got = await read().catch((error) => String(error).split('\n')[0])
    if (JSON.stringify(got) === JSON.stringify(wanted)) break
    await new Promise((done) => setTimeout(done, 50))
  } while (Date.now() < until)
  const right = JSON.stringify(got) === JSON.stringify(wanted)
  if (!right) bad++
  console.log(`${right ? 'ok ' : 'NO '} ${what}: ${JSON.stringify(got)}${right ? '' : `, not ${JSON.stringify(wanted)}`}`)
}
const text = (page: Page, selector: string) => page.$$eval(selector, (all) => all.map((el) => (el as HTMLElement).innerText.trim().replaceAll('\n', ' | ')))
const rows = (page: Page, where = PAST) => page.$$eval(`${where} [data-ask-recent]`, (all) => all.map((el) => (el as HTMLElement).dataset.askRecent))
/** Each row: its first words, then where the work stands, or "an age". */
const told = (page: Page) =>
  page.$$eval(`${PAST} [data-ask-recent]`, (all) =>
    all.map((el) => [el.children[0]!.textContent, el.querySelector('[data-ask-state]')?.getAttribute('data-ask-state') ?? (/^(now|\d+\s?(s|m|min|h|d))\b/.test(el.children[1]!.textContent!) ? 'an age' : el.children[1]!.textContent)]),
  )
const keyboard = (page: Page) =>
  page.evaluate(() => {
    const at = document.activeElement as HTMLElement
    if (at === document.body) return 'the canvas'
    if (at.matches('[data-right-column] textarea')) return 'the field'
    return at.matches('[data-ask-back]') ? 'the way back' : (at.dataset.askRecent ?? at.outerHTML.slice(0, 80))
  })
const thread = (page: Page) => page.$$eval(`${COLUMN} [data-ask-thread]`, (all) => all.map((el) => (el as HTMLElement).dataset.askThread))
const isOpen = (page: Page) => page.$(PAST).then(Boolean)
async function choose(page: Page, box: string) {
  await page.click(`${box} [data-ask-plus]`)
  await page.waitForSelector(MENU)
  await still(page)
  await page.click(`::-p-xpath(//*[@data-ask-plus-menu]//*[@role="menuitem"][starts-with(., "${NAME}")])`)
}
async function slash(page: Page, box: string) {
  await page.focus(`${box} textarea`)
  await page.keyboard.type(' /past')
  await page.waitForSelector(`${box} [data-ask-menu] [role="option"]`)
  await page.keyboard.press('Enter')
}
/** The line, on the frame of this name. */
async function openLine(page: Page, name: string) {
  await page.locator(`::-p-xpath(//*[@data-layers-panel]//*[@role="treeitem"][.//*[normalize-space(.)="${name}"]])`).click()
  await page.evaluate(() => (document.activeElement as HTMLElement).blur())
  await page.keyboard.press('/')
  await page.waitForSelector(`${LINE}[data-side]:not(.opacity-0)`)
  await still(page)
}
/** What sticks out of the column, or is cut, in the line of the head and in the list. Rows end in "…" on purpose. */
const cut = (page: Page) =>
  page.evaluate(() => {
    const column = document.querySelector('[data-right-column]')!.getBoundingClientRect()
    return [...document.querySelectorAll<HTMLElement>('[data-right-column] [data-ask-line] :is(button, h2), [data-right-column] [data-ask-past-empty]')]
      .filter((el) => {
        const { left, right } = el.getBoundingClientRect()
        return left < column.left || right > column.right + 0.5 || (el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0)
      })
      .map((el) => el.innerText || el.getAttribute('aria-label'))
  })

const asked = await six()
/* the order that the server has: the last line of each conversation, the newest first */
const chat = (await call(maya, 'GET', `/api/canvases/${app}/chat`)) as Any as Any[]
const ORDER = [...new Set(chat.map((line) => (line.threadId ?? line.id) as string))]

await open(maya, app)
await maya.locator('[data-ask-new]').click()
await maya.waitForSelector(`${COLUMN} [data-ask-start]`)
await check('1. the server keeps six conversations', async () => ORDER.length, 6)
await check('1. the head of Agent: before Runs, with a clock', () => maya.$$eval(`${COLUMN} [data-ask-line] button`, (all) => all.slice(0, 2).map((el) => [el.textContent, !!el.querySelector('svg')])), [[NAME, true], ['Runs', false]])
await check('6. "Recent" is under the start of a new conversation', () => rows(maya, `${COLUMN} [data-ask-start]`), ORDER.slice(0, 4))
await maya.click(CLOCK)
await check('1. all of them, the last one first', () => rows(maya), ORDER)
await check('1. the first words, then where the work stands, or the age', () => told(maya), ORDER.map((id) => [chat.find((line) => line.id === id)!.text, asked.slice(0, 3).some((one) => one.id === id) ? 'an age' : 'needs_input']))
await check('1. it has its name, and the keyboard is on the way back', async () => [await maya.$eval(`${COLUMN} [data-ask-line]`, (el) => (el as HTMLElement).innerText.includes('Past conversations')), await keyboard(maya)], [true, 'the way back'])
await maya.click(BACK)
await check('1. the way back', async () => [await isOpen(maya), await maya.$(`${COLUMN} [data-ask-start]`).then(Boolean)], [false, true])

await maya.click(CLOCK)
await maya.waitForSelector(PAST)
await maya.keyboard.press('Tab')
const walked = [await keyboard(maya)]
for (const key of ['ArrowDown', 'ArrowDown', 'ArrowUp', 'End', 'Home'] as const) {
  await maya.keyboard.press(key)
  walked.push(await keyboard(maya))
}
await check('2. the arrows, End and Home go from row to row', async () => walked, [0, 1, 2, 1, 5, 0].map((i) => ORDER[i]))
await maya.keyboard.press('ArrowDown')
await maya.keyboard.press('Enter')
await check('2. Enter opens the conversation, and the field has the keyboard', async () => [await thread(maya), await keyboard(maya)], [[ORDER[1]], 'the field'])
await maya.click(CLOCK)
await maya.click(`${PAST} [data-ask-recent="${ORDER[3]}"]`)
await check('2. a press opens another one', () => thread(maya), [ORDER[3]])
await maya.click(CLOCK)
await maya.waitForSelector(PAST)
await maya.keyboard.press('Escape')
await check('2. Esc gives the canvas the keyboard and closes nothing', async () => [await keyboard(maya), await isOpen(maya)], ['the canvas', true])
await maya.click(BACK)

await maya.click(`${FIELD} [data-ask-plus]`)
await check('3. "+": after the separator', () => maya.$$eval(`${MENU} > *`, (all) => { const said = all.map((el) => (el.getAttribute('role') === 'separator' ? '-' : (el as HTMLElement).innerText.split('\n')[0])); return said.slice(said.indexOf('-')) }), ['-', NAME, 'Compare models', 'Connect an agent'])
await maya.keyboard.press('Escape')
await maya.waitForSelector(MENU, { hidden: true })
await choose(maya, FIELD)
await check('3. "+" of Agent opens the list', () => rows(maya), ORDER)
await maya.click(BACK)
await maya.waitForSelector(`${FIELD} textarea`)
await maya.focus(`${FIELD} textarea`)
await maya.keyboard.type('/')
await check('3. it is in the list of "/"', async () => (await text(maya, `${FIELD} [role="option"]`)).includes(NAME), true)
await maya.keyboard.press('Backspace')
await slash(maya, FIELD)
await check('3. "/" of Agent opens the list', () => rows(maya), ORDER)
await maya.click(BACK)

for (const from of ['a folded column', 'Settings'])
  for (const [door, go] of [['"+"', choose], ['"/"', slash]] as const) {
    if (from === 'Settings') await maya.click('::-p-xpath(//*[@data-right-column]//*[@role="tab"][normalize-space(.)="Settings"])')
    else await maya.click('[aria-label="Fold the right column"]')
    await check(`3. from ${from}: Agent is out of view`, async () => !(await maya.$(`${FIELD} textarea`).then((el) => el?.isVisible())), true)
    await openLine(maya, 'Pricing')
    if (!(await maya.$eval(`${LINE} textarea`, (el) => (el as HTMLTextAreaElement).value))) await maya.keyboard.type('Warmer')
    await go(maya, LINE)
    await check(`3. from ${from}, ${door} of the line opens Agent on the list, and the line closes`, async () => [await rows(maya), await maya.$(LINE).then(Boolean), await maya.$eval(PAST, (el) => (el as HTMLElement).checkVisibility({ visibilityProperty: true }))], [ORDER, false, true])
    await openLine(maya, 'Pricing')
    await check(`3. from ${from}, ${door}: the line kept its words`, () => maya.$eval(`${LINE} textarea`, (el) => (el as HTMLTextAreaElement).value.trim()), 'Warmer')
    await maya.keyboard.press('Escape')
    await maya.waitForSelector(LINE, { hidden: true })
  }

/* the agent at work: "Go design" gives it three screens to draw */
await call(maya, 'POST', `/api/chat/${asked[3]!.plan}/launch`)
await check('1. the one the agent works on says so, and is the first now', async () => (await told(maya))[0], [TEXTS[3], 'running'])

const bare = (await call(maya, 'POST', '/api/canvases', { name: 'Nothing asked' })).id as string
await call(maya, 'POST', `/api/canvases/${bare}/frames`, { name: 'One', x: 0, y: 0, width: 600, height: 400, html: '<body><h1>One</h1></body>' })
await open(maya, bare)
await maya.click(CLOCK)
await check('4. a canvas where nobody asked anything', () => text(maya, PAST), ['Nothing asked yet'])

/* the two widths of the column, in the two languages */
for (const [locale, name, none] of [['en', NAME, 'Nothing asked yet'], ['pt-BR', 'Conversas anteriores', 'Nenhum pedido ainda']] as const)
  for (const [width, wanted] of [[1440, 320], [901, 268]] as const) {
    await maya.evaluate((narrow) => {
      localStorage.setItem('doop:panel-layout', narrow ? 'floating' : 'docked')
      localStorage.setItem('doop:rulers', narrow ? '1' : '0')
    }, wanted === 268)
    await open(maya, bare, { width, locale })
    const said = `7. ${locale}, ${wanted}px`
    await check(`${said}: the width of the column`, () => maya.$eval(COLUMN, (el) => Math.round(el.getBoundingClientRect().width)), wanted)
    await check(`${said}: the button has its name, and nothing is cut`, async () => [await maya.$eval(CLOCK, (el) => el.textContent), await cut(maya)], [name, []])
    await maya.click(CLOCK)
    await check(`${said}: the empty list, and nothing is cut`, async () => [await text(maya, PAST), await cut(maya)], [[none], []])
  }
await maya.evaluate(() => {
  localStorage.setItem('doop:panel-layout', 'docked')
  localStorage.setItem('doop:rulers', '0')
})

await open(maya, app, { width: 900, ready: '' })
await maya.click('[data-editor-bar] [data-ask]')
await maya.waitForSelector('[data-ask-heading]', { visible: true })
await check('5. at 900px, nothing of it in the sheet', () => maya.$$eval('[data-ask-past], [data-ask-view="past"]', (all) => all.length), 0)
await maya.focus('[data-ask-field] textarea')
await maya.keyboard.type('/')
await check('5. at 900px, nor in its list of "/"', async () => { const all = await text(maya, '[data-ask-field] [role="option"]'); return [all.length > 0, all.includes(NAME)] }, [true, false])

/* by the link: nobody, then an account that may comment, then one that may only look */
await call(maya, 'PATCH', `/api/canvases/${app}`, { linkAccess: 'comment' })
const guest = await visitor()
await open(guest, app, { ready: '' })
await check('5. a guest has no conversation, so none of it', () => guest.$$eval('[data-ask-past], [data-ask-view]', (all) => all.length), 0)
await call(guest, 'POST', '/api/auth/sign-up/email', { email: 'reader@fieldnote.example', password: 'fieldnote-demo-only', name: 'Rae Reader' })
for (const access of ['comment', 'view']) {
  await call(maya, 'PATCH', `/api/canvases/${app}`, { linkAccess: access })
  const now = [...new Set(((await call(maya, 'GET', `/api/canvases/${app}/chat`)) as Any as Any[]).map((line) => (line.threadId ?? line.id) as string))]
  await guest.evaluate(() => localStorage.removeItem('doop:reader-column'))
  await open(guest, app, { ready: '' })
  await guest.click('[data-column-menu]')
  await guest.click('::-p-xpath(//*[@role="menuitem"][contains(., "Conversation")])')
  await guest.waitForSelector(CLOCK)
  await check(`5. ${access}: has a field`, () => guest.$(`${FIELD} textarea`).then(Boolean), access === 'comment')
  await check(`5. ${access}: the button is before Runs`, () => guest.$$eval(`${COLUMN} [data-ask-line] button`, (all) => all.slice(0, 2).map((el) => el.textContent)), [NAME, 'Runs'])
  /* folded to its glyph beside the name: its words are its tip, where a pointer hovers */
  if (await guest.evaluate(() => matchMedia('(hover: hover)').matches)) {
    await guest.hover(CLOCK)
    await check(`5. ${access}: the tip of the clock`, async () => (await text(guest, '[data-slot="tooltip"]'))[0]?.split(' | ')[0], NAME)
  } else console.log(`--  5. ${access}: no pointer that hovers here, the tip was not read`)
  await guest.click(CLOCK)
  await check(`5. ${access}: the same list`, () => rows(guest), now)
  await guest.click(BACK)
  await check(`5. ${access}: the way back`, () => isOpen(guest), false)
  await guest.click(CLOCK)
  await guest.click(`${PAST} [data-ask-recent="${now[2]}"]`)
  await check(`5. ${access}: a press opens the conversation`, () => thread(guest), [now[2]])
}

console.log(bad ? `${bad} wrong` : 'all right')
await browser.close()
process.exit(bad ? 1 : 0)
CHECK
node_modules/.bin/tsx .playwright-mcp/DIA-129-past/check.mts
FIN_DU_MORCEAU
echo "######## 4. Write the script and run it"
demarrer
( time timeout 1200 bash trial/1-write-the-script-and-run-it.sh ) 2>&1 | tee trial-out/1-write-the-script-and-run-it.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-write-the-script-and-run-it.log
arreter
cat > trial/2-the-pictures-again.sh <<'FIN_DU_MORCEAU'
cat > .playwright-mcp/DIA-129-past/pictures.mts <<'PICTURES'
/* Throwaway. The two pictures of the pull request, on a fresh demo. Demo data only. */
import { existsSync } from 'node:fs'
import puppeteer, { type Page } from 'puppeteer-core'

const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const CHROME = process.env.CHROME_PATH
if (!CHROME || !existsSync(CHROME)) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
type Any = Record<string, any>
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
async function visitor() {
  const page = await (await browser.createBrowserContext()).newPage()
  page.setDefaultTimeout(8000)
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.goto(WEB, { waitUntil: 'domcontentloaded', timeout: 30_000 })
  return page
}
const COLUMN = '[data-right-column]'
const PAST = `${COLUMN} [data-ask-view="past"]`
const still = (page: Page) =>
  page.evaluate(async () => {
    await Promise.all(document.getAnimations().filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime ?? Infinity)).map((a) => a.finished.catch(() => {})))
    for (let i = 0; i < 2; i++) await new Promise((done) => requestAnimationFrame(done))
  })
async function open(page: Page, canvas: string, { width = 1440, locale = 'en', theme = 'light', ready = '[data-right-column] [data-ask-past]' } = {}) {
  await page.setViewport({ width, height: 900 })
  await page.evaluate((locale, theme) => {
    localStorage.setItem('doop-locale', locale)
    localStorage.setItem('doop-theme', theme)
    localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  }, locale, theme)
  await page.goto(`${WEB}/c/${canvas}`, { waitUntil: 'domcontentloaded', timeout: 30_000 })
  await page.waitForSelector('[data-frame-surface]', { timeout: 30_000 })
  if (ready) await page.waitForSelector(ready)
  await still(page)
}
/** Ask for something in a conversation of its own. The demo answers any request with a plan. */
async function ask(page: Page, canvas: string, text: string) {
  const { id } = await call(page, 'POST', `/api/canvases/${canvas}/chat`, { text })
  for (let i = 0; i < 100; i++) {
    const chat = (await call(page, 'GET', `/api/canvases/${canvas}/chat`)) as Any as Any[]
    const plan = chat.find((line) => line.threadId === id && line.plan)
    if (plan) return { id: id as string, plan: plan.id as string }
    await new Promise((done) => setTimeout(done, 200))
  }
  throw new Error(`no plan for "${text}"`)
}
const maya = await visitor()
await call(maya, 'POST', '/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' })
const all = (await call(maya, 'GET', '/api/canvases')) as Any as Any[]
const app = all.find((one) => one.name.startsWith('Fieldnote — Web'))!.id as string
/* six conversations: the one of the demo, then five. Three plans are set aside, so their rows have
   an age; "Go design" on the fifth gives the agent three cards to draw: that one is at work. */
const TEXTS = ['Make the pricing page warmer.', 'Try a shorter headline on the landing page.', 'Give the dashboard a quiet empty state.', 'Draw the first three screens of the mobile app.', 'Check the contrast of every button.']
async function six() {
  const asked = []
  for (const text of TEXTS) asked.push(await ask(maya, app, text))
  for (const i of [0, 1, 2]) await call(maya, 'POST', `/api/chat/${asked[i]!.plan}/cancel`)
  return asked
}
const OUT = '.playwright-mcp/DIA-129-past'
const work = (await six())[3]!
const rowsOf = (page: Page) => page.$$eval(`${PAST} [data-ask-recent]`, (rows) => rows.map((row) => [row.children[0]!.textContent, row.querySelector('[data-ask-state]')?.getAttribute('data-ask-state') ?? 'an age']))
/* one window for each theme, both open on the list before the agent starts */
const dark = await visitor()
await call(dark, 'POST', '/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' })
const windows = [['light', maya], ['dark', dark]] as const
for (const [theme, page] of windows) {
  await page.bringToFront()
  await open(page, app, { theme })
  await page.click(`${COLUMN} [data-ask-past]`)
  await page.waitForSelector(PAST)
  await page.evaluate(() => (document.activeElement as HTMLElement).blur())
  await page.mouse.move(150, 700)
  await still(page)
}
/* "Go design": the agent draws the three screens of the plan, one after the other */
await call(maya, 'POST', `/api/chat/${work.plan}/launch`)
for (const [theme, page] of windows) {
  await page.bringToFront()
  await page.waitForSelector(`${PAST} [data-ask-recent="${work.id}"] [data-ask-state="running"]`)
  await still(page)
  const before = await rowsOf(page)
  await page.screenshot({ path: `${OUT}/1440-past-${theme}.png` })
  const same = JSON.stringify(await rowsOf(page)) === JSON.stringify(before)
  console.log(`1440-past-${theme}.png, ${same ? 'the same rows before and after it' : 'NO, a row changed meanwhile'}: ${JSON.stringify(before)}`)
}
await browser.close()
PICTURES
node_modules/.bin/tsx .playwright-mcp/DIA-129-past/pictures.mts
FIN_DU_MORCEAU
echo "######## 5. The pictures again"
demarrer
( time timeout 1200 bash trial/2-the-pictures-again.sh ) 2>&1 | tee trial-out/2-the-pictures-again.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/2-the-pictures-again.log
arreter
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
