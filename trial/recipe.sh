set +e
mkdir -p trial-out
bun install --frozen-lockfile
export CHROME_PATH="${CHROME_PATH:-$(./node_modules/.bin/browsers install "chrome@$(cat .chrome-version)" --path "$HOME/.cache/doop-chrome" | sed 's/^[^ ]* //' | tail -1)}"
"$CHROME_PATH" --version

export DEMO_API_PORT=4584
export DEMO_WEB_PORT=4484

demarrer() {
  set -a
export DEMO_API_PORT=4584 DEMO_WEB_PORT=4484
node_modules/.bin/tsx scripts/seed-demo.ts > /tmp/dia129plus-demo.log 2>&1 &
DEMO_PID=$!
for i in $(seq 1 60); do grep -q 'demo ready' /tmp/dia129plus-demo.log && break; sleep 2; done; tail -1 /tmp/dia129plus-demo.log

  set +a
}
arreter() { pkill -f seed-demo; sleep 1; pkill -9 -f 'seed-demo|vite|server/index' ; sleep 1; }
cat > trial/1-write-the-script-and-run-it.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-129-plus
cat > .playwright-mcp/DIA-129-plus/check.mts <<'CHECK'
/* Throwaway. The lines of the "+" of DIA-129 in the demo: real pages, a real pointer, real keys,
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
async function signIn(email: string) {
  const page = await (await browser.createBrowserContext()).newPage()
  page.setDefaultTimeout(8000)
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.goto(WEB)
  await call(page, 'POST', '/api/auth/sign-in/email', { email, password: 'fieldnote-demo-only' })
  return page
}
const LINE = '[data-ask-beside]'
const AGENT = '[data-right-column] [data-ask-field]'
const MENU = '[data-ask-plus-menu]'
const still = (page: Page) =>
  page.evaluate(async () => {
    await Promise.all(document.getAnimations().filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime ?? Infinity)).map((a) => a.finished.catch(() => {})))
    for (let i = 0; i < 2; i++) await new Promise((done) => requestAnimationFrame(done))
  })
async function open(page: Page, canvas: string, { width = 1440, locale = 'en', theme = 'light', field = `${AGENT} textarea` } = {}) {
  await page.setViewport({ width, height: 900 })
  await page.evaluate((locale, theme) => {
    localStorage.setItem('doop-locale', locale)
    localStorage.setItem('doop-theme', theme)
    localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  }, locale, theme)
  await page.goto(`${WEB}/c/${canvas}`)
  await page.waitForSelector('[data-frame-surface]', { timeout: 30_000 })
  if (field) await page.waitForSelector(field)
  await still(page)
}
/** The line, on the frame of this name. */
async function openLine(page: Page, name: string) {
  await page.locator(`::-p-xpath(//*[@data-layers-panel]//*[@role="treeitem"][.//*[normalize-space(.)="${name}"]])`).click()
  await page.evaluate(() => (document.activeElement as HTMLElement).blur())
  await page.keyboard.press('/')
  await page.waitForSelector(`${LINE}[data-side]:not(.opacity-0)`)
  await still(page)
}
/** The demo opens on a plan that waits, where the field has other words: a new thread is the empty one. */
const fresh = (page: Page) => page.locator('[data-ask-new]').click()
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
const text = (page: Page, selector: string) => page.$$eval(selector, (all) => all.map((el) => (el as HTMLElement).innerText.replaceAll('\n', ' | ')))
/** The words with "|" where the caret is, then the list that is open. */
const words = (page: Page, box: string) =>
  page.$eval(`${box} textarea`, (el) => {
    const { value, selectionEnd: at } = el as HTMLTextAreaElement
    const list = el.closest('form')!.querySelector('[data-ask-menu]')?.getAttribute('data-ask-menu') ?? 'no list'
    return [document.activeElement === el ? `${value.slice(0, at)}|${value.slice(at)}` : `${value} (left)`, list]
  })
async function write(page: Page, box: string, value: string) {
  await page.focus(`${box} textarea`)
  await page.$eval(`${box} textarea`, (el) => (el as HTMLTextAreaElement).select())
  await page.keyboard.press('Backspace')
  await page.keyboard.type(value)
}
async function choose(page: Page, box: string, row: string) {
  await page.click(`${box} [data-ask-plus]`)
  await page.waitForSelector(MENU)
  await still(page)
  await page.click(`::-p-xpath(//*[@data-ask-plus-menu]//*[@role="menuitem"][starts-with(., "${row}")])`)
  await page.waitForSelector(MENU, { hidden: true })
}
const whole = (page: Page, selector: string) =>
  page.$eval(selector, (el) => {
    const { left, top, right, bottom } = el.getBoundingClientRect()
    return left >= 0 && top >= 0 && right <= innerWidth && bottom <= innerHeight
  })
const DIALOG = '[role="dialog"]:not([aria-hidden])'

const maya = await signIn('maya@fieldnote.example')
const all = (await call(maya, 'GET', '/api/canvases')) as Any as Any[]
const app = all.find((one) => one.name.startsWith('Fieldnote — Web'))!.id as string
const bare = (await call(maya, 'POST', '/api/canvases', { name: 'No skill yet' })).id as string
await call(maya, 'POST', `/api/canvases/${bare}/frames`, { name: 'One', x: 0, y: 0, width: 600, height: 400, html: '<body><h1>One</h1></body>' })
const paste = (await maya.evaluate(() => /mac/i.test(navigator.platform))) ? '⌘V' : 'Ctrl+V'
const SHARED = [`Attach images | ${paste}`, 'Compare models', 'Connect an agent']

await open(maya, app)
await fresh(maya)
await check('6. the empty field of Agent', () => text(maya, `${AGENT} [data-ask-placeholder]`), ['Ask for a change, or type / for skills'])
for (const [where, box] of [['Agent', AGENT], ['the line', LINE]] as const) {
  if (box === LINE) await openLine(maya, 'Pricing')
  await write(maya, box, 'Warmer')
  await maya.click(`${box} [data-ask-plus]`)
  await maya.waitForSelector(MENU)
  await still(maya)
  await check(`1. ${where}: the menu of "+"`, () => text(maya, `${MENU} [role="menuitem"]`), [SHARED[0], 'Point at a frame or a page | @', 'Use a skill | /', ...SHARED.slice(1)])
  await check(`1. ${where}: one separator, after three lines`, () => maya.$$eval(`${MENU} > *`, (l) => l.map((el) => el.getAttribute('role') === 'separator').indexOf(true)), 3)
  await check(`8. ${where}: the menu is whole in the window`, () => whole(maya, MENU), true)
  await maya.keyboard.press('Escape')
  await maya.waitForSelector(MENU, { hidden: true })
  await choose(maya, box, 'Point at')
  await check(`2. ${where}: "@" after a word, with a space, and its list`, () => words(maya, box), ['Warmer @|', 'point'])
  await maya.keyboard.press('Escape')
  await check(`2. ${where}: Esc leaves the sign`, () => words(maya, box), ['Warmer @|', 'no list'])
  await maya.keyboard.press('Backspace')
  await choose(maya, box, 'Use a skill')
  await check(`2. ${where}: "/" after a space`, () => words(maya, box), ['Warmer /|', 'act'])
  const skills = await maya.$$eval(`${box} [data-ask-menu] [title]`, (l) => l.map((el) => ({ title: el.getAttribute('title') === el.textContent, line: Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)), end: getComputedStyle(el).textOverflow })))
  await check(`4. ${where}: each skill has its use on one line, whole under the pointer`, async () => [skills.length > 1, skills.every((s) => s.title && s.line === 1 && s.end === 'ellipsis')], [true, true])
  await check(`4. ${where}: the rows after the skills`, async () => (await text(maya, `${box} [role="option"]`)).filter((row) => !row.startsWith('/')), ['New skill', ...SHARED])
  await check(`5. ${where}: the foot`, () => text(maya, `${box} [data-ask-menu-foot]`), ['@ points at a frame or a page.'])
  await check(`5. ${where}: the foot is inside the list`, () => maya.$eval(`${box} [data-ask-menu]`, (el) => el.querySelector('[data-ask-menu-foot]')!.getBoundingClientRect().bottom <= el.getBoundingClientRect().bottom), true)
  await maya.keyboard.type('new')
  await check(`7. ${where}: typing narrows it`, () => text(maya, `${box} [role="option"]`), ['New skill'])
  await maya.keyboard.press('Enter')
  await maya.waitForSelector(`${DIALOG} input`)
  const name = box === LINE ? 'from-the-line' : 'from-agent'
  await maya.type(`${DIALOG} input`, name)
  await maya.type(`${DIALOG} input:not([maxlength="64"])`, 'For the check')
  await maya.type(`${DIALOG} textarea`, 'Words.')
  await maya.click(`::-p-xpath(//*[@role="dialog"]//button[normalize-space(.)="Save"])`)
  await maya.waitForSelector(DIALOG, { hidden: true })
  await check(`4. ${where}: once it is saved, the words are there and the list is open`, () => words(maya, box), ['Warmer /|', 'act'])
  await check(`4. ${where}: and the skill is in it`, async () => (await text(maya, `${box} [role="option"]`)).includes(`/${name} | For the check`), true)
  await maya.keyboard.press('Escape')
  for (const row of ['Compare models', 'Connect an agent']) {
    await choose(maya, box, row)
    await maya.waitForSelector(DIALOG)
    await still(maya)
    await maya.keyboard.press('Escape')
    await maya.waitForSelector(DIALOG, { hidden: true })
    await check(`1. ${where}: "${row}", closed, gives the field the keyboard`, () => words(maya, box), ['Warmer /|', 'no list'])
  }
  await write(maya, box, '')
}
await maya.click('[data-ask-beside-skills]')
await check('3. "Skills" opens the list with one press', () => words(maya, LINE), ['/|', 'act'])
await check('3. "Skills" is right after "+", and Agent has none', () => maya.evaluate(() => {
  const all = document.querySelectorAll('[data-ask-beside-skills]')
  const plus = document.querySelector('[data-ask-beside] [data-ask-plus]')!.getBoundingClientRect()
  return [all.length, all[0]!.getBoundingClientRect().left - plus.right <= 8]
}), [1, true])

/* 8: with the strip of tabs of the desktop app, drawn in this browser. The menu is read after each paint */
const tabs = await signIn('maya@fieldnote.example')
await tabs.evaluateOnNewDocument(() => Object.assign(window, { __DOOP_DESKTOP__: '0.2.0', __DOOP_DESKTOP_PLATFORM__: 'macos' }))
await open(tabs, app)
await openLine(tabs, 'Pricing')
/** Moves the camera with the wheel, and says how far from 8px the menu ever was, and whether the line moved. */
async function follows(move: () => Promise<void>) {
  await tabs.evaluate((LINE, MENU) => {
    const seen: number[][] = []
    const recorder = { seen, on: true }
    Object.assign(window, { recorder })
    const painted = new MessageChannel()
    painted.port1.onmessage = () => {
      const [line, menu] = [LINE, MENU].map((one) => document.querySelector(one)?.getBoundingClientRect())
      if (line && menu) seen.push([menu.top > line.top ? menu.top - line.bottom : line.top - menu.bottom, line.top])
      if (recorder.on) requestAnimationFrame(() => painted.port2.postMessage(null))
    }
    painted.port2.postMessage(null)
  }, LINE, MENU)
  await move()
  const seen = await tabs.evaluate(() => {
    const { recorder } = window as unknown as { recorder: { seen: number[][]; on: boolean } }
    recorder.on = false
    return recorder.seen
  })
  const tops = seen.map(([, top]) => top!)
  return [seen.length > 10, seen.every(([gap]) => Math.abs(gap! - 8) <= 1), Math.max(...tops) - Math.min(...tops) > 5]
}
const wheel = async (times: number, deltaX: number, deltaY: number) => {
  for (let i = 0; i < times; i++) {
    await tabs.mouse.wheel({ deltaX, deltaY })
    await still(tabs)
  }
}
const under = () => tabs.$eval(MENU, (el) => { const b = el.getBoundingClientRect(); return b.top >= 40 + 11.5 && b.bottom <= innerHeight - 11.5 })
await tabs.click(`${LINE} [data-ask-plus]`)
await tabs.waitForSelector(MENU)
await still(tabs)
await tabs.mouse.move(330, 780)
const [panned, zoomed] = [await follows(() => wheel(15, 4, 8)), await follows(async () => {
  await tabs.keyboard.down('Control')
  await wheel(10, 0, -4)
  await tabs.keyboard.up('Control')
})]
await check('8. the line: through a pan, some paints were read, the menu was 8px from the line at each, and the line moved', async () => panned, [true, true, true])
await check('8. the line: the same through a zoom', async () => zoomed, [true, true, true])
await check('8. the line: the menu is whole, 12px under the strip and over the foot of the window', under, true)
await wheel(1, 0, 3000)
await check('8. the line: the same with the line just above the bar', async () => [await tabs.$eval(LINE, (el) => el.getAttribute('data-side')), await under()], ['bar', true])
await tabs.setViewport({ width: 1100, height: 600 })
await still(tabs)
await check('8. the line: and in a window of 1100 by 600', under, true)
await tabs.click(`${LINE} [data-model-chip]`)
await tabs.waitForSelector('[data-model-menu]')
await still(tabs)
await check('8. a press on the model opens its menu alone', () => tabs.evaluate((MENU) => [!!document.querySelector('[data-model-menu]'), !!document.querySelector(MENU)], MENU), [true, false])
await tabs.click(`${LINE} [data-ask-plus]`)
await tabs.waitForSelector(MENU)
await still(tabs)
await check('8. and a press on "+" opens its own alone', () => tabs.evaluate((MENU) => [!!document.querySelector('[data-model-menu]'), !!document.querySelector(MENU)], MENU), [false, true])
const left = () => tabs.evaluate((LINE, MENU) => [!!document.querySelector(MENU), !!document.querySelector(LINE)], LINE, MENU)
await tabs.keyboard.press('Escape')
await check('8. Esc closes the menu and leaves the line', left, [false, true])
await still(tabs)
await tabs.keyboard.press('Escape')
await check('8. a second Esc closes the line', left, [false, false])

await open(maya, bare)
await write(maya, AGENT, '/')
await check('4. a canvas without a skill', () => text(maya, `${AGENT} [role="option"]`), ['New skill', ...SHARED])

await open(maya, app, { locale: 'pt-BR' })
await fresh(maya)
await check('10. Agent in Portuguese', () => text(maya, `${AGENT} [data-ask-placeholder]`), ['Peça uma mudança, ou digite / para skills'])
await maya.click(`${AGENT} [data-ask-plus]`)
await check('10. the menu in Portuguese', () => text(maya, `${MENU} [role="menuitem"]`), [`Anexar imagens | ${paste}`, 'Apontar um frame ou uma página | @', 'Usar uma skill | /', 'Comparar modelos', 'Conectar um agente'])

await open(maya, app, { width: 900, field: '' })
await maya.click('[data-editor-bar] [data-ask]')
await maya.waitForSelector('[data-ask-field] textarea', { visible: true })
await fresh(maya)
await maya.focus('[data-ask-field] textarea')
await check('9. at 900px, the clip and the words of before', () => maya.evaluate(() => [!!document.querySelector('[data-ask-field] button[aria-label="Attach images"]'), document.querySelectorAll('[data-ask-plus], [data-ask-beside-skills]').length, document.querySelector('[data-ask-placeholder]')!.textContent]), [true, 0, 'Ask for a change, or type / for actions'])
await maya.keyboard.type('/')
await check('9. at 900px, the list of before', async () => (await text(maya, '[data-ask-field] [role="option"]')).slice(-3), ['Attach images', 'Compare models on this brief', 'Connect AI'])

/* by the link: first somebody with an account who may comment, then nobody */
await call(maya, 'PATCH', `/api/canvases/${bare}`, { linkAccess: 'comment' })
const guest = await (await browser.createBrowserContext()).newPage()
guest.setDefaultTimeout(8000)
await guest.evaluateOnNewDocument('globalThis.__name = (f) => f')
await guest.goto(WEB)
const NONE = '[data-ask-plus], [data-ask-beside-skills], [data-ask-menu]'
await open(guest, bare, { field: '' })
await check('9. a guest has no field and none of it', () => guest.evaluate((none) => [document.querySelectorAll('[data-ask-field]').length, document.querySelectorAll(none).length], NONE), [0, 0])
await call(guest, 'POST', '/api/auth/sign-up/email', { email: 'reader@fieldnote.example', password: 'fieldnote-demo-only', name: 'Rae Reader' })
await open(guest, bare, { field: '' })
await guest.click('[data-column-menu]')
await guest.click('::-p-xpath(//*[@role="menuitem"][contains(., "Conversation")])')
await guest.waitForSelector(`${AGENT} textarea`)
await guest.focus(`${AGENT} textarea`)
await guest.keyboard.type('/')
await still(guest)
await check('9. somebody who can only comment writes "/" and has none of it', () => guest.evaluate((none) => [document.querySelector<HTMLTextAreaElement>('[data-right-column] [data-ask-field] textarea')!.value, document.querySelectorAll(none).length], NONE), ['/', 0])

console.log(bad ? `${bad} wrong` : 'all right')
await browser.close()
process.exit(bad ? 1 : 0)
CHECK
node_modules/.bin/tsx .playwright-mcp/DIA-129-plus/check.mts
FIN_DU_MORCEAU
echo "######## 4. Write the script and run it"
demarrer
( time timeout 1200 bash trial/1-write-the-script-and-run-it.sh ) 2>&1 | tee trial-out/1-write-the-script-and-run-it.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-write-the-script-and-run-it.log
arreter
cat > trial/2-the-pictures-again.sh <<'FIN_DU_MORCEAU'
cat > .playwright-mcp/DIA-129-plus/pictures.mts <<'PICTURES'
/* Throwaway. The five pictures of the pull request, on a fresh demo. Demo data only. */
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
async function signIn(email: string) {
  const page = await (await browser.createBrowserContext()).newPage()
  page.setDefaultTimeout(8000)
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.goto(WEB)
  await call(page, 'POST', '/api/auth/sign-in/email', { email, password: 'fieldnote-demo-only' })
  return page
}
const LINE = '[data-ask-beside]'
const AGENT = '[data-right-column] [data-ask-field]'
const MENU = '[data-ask-plus-menu]'
const still = (page: Page) =>
  page.evaluate(async () => {
    await Promise.all(document.getAnimations().filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime ?? Infinity)).map((a) => a.finished.catch(() => {})))
    for (let i = 0; i < 2; i++) await new Promise((done) => requestAnimationFrame(done))
  })
async function open(page: Page, canvas: string, { width = 1440, locale = 'en', theme = 'light', field = `${AGENT} textarea` } = {}) {
  await page.setViewport({ width, height: 900 })
  await page.evaluate((locale, theme) => {
    localStorage.setItem('doop-locale', locale)
    localStorage.setItem('doop-theme', theme)
    localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  }, locale, theme)
  await page.goto(`${WEB}/c/${canvas}`)
  await page.waitForSelector('[data-frame-surface]', { timeout: 30_000 })
  if (field) await page.waitForSelector(field)
  await still(page)
}
/** The line, on the frame of this name. */
async function openLine(page: Page, name: string) {
  await page.locator(`::-p-xpath(//*[@data-layers-panel]//*[@role="treeitem"][.//*[normalize-space(.)="${name}"]])`).click()
  await page.evaluate(() => (document.activeElement as HTMLElement).blur())
  await page.keyboard.press('/')
  await page.waitForSelector(`${LINE}[data-side]:not(.opacity-0)`)
  await still(page)
}
const OUT = '.playwright-mcp/DIA-129-plus'
const page = await signIn('maya@fieldnote.example')
const all = (await call(page, 'GET', '/api/canvases')) as Any as Any[]
const app = all.find((one) => one.name.startsWith('Fieldnote — Web'))!.id as string
async function shot(name: string) {
  await page.mouse.move(720, 20)
  await still(page)
  await page.screenshot({ path: `${OUT}/${name}.png` })
  console.log(`${name}.png`)
}
for (const theme of ['light', 'dark']) {
  await open(page, app, { theme })
  if (theme === 'light') {
    await page.click(`${AGENT} [data-ask-plus]`)
    await page.waitForSelector(MENU)
    await shot('1440-agent-menu-light')
    await page.keyboard.press('Escape')
    await page.waitForSelector(MENU, { hidden: true })
  }
  await openLine(page, 'Pricing')
  await page.click(`${LINE} [data-ask-plus]`)
  await page.waitForSelector(MENU)
  await shot(`1440-line-menu-${theme}`)
  await page.keyboard.press('Escape')
  await page.waitForSelector(MENU, { hidden: true })
  await page.click('[data-ask-beside-skills]')
  await page.waitForSelector(`${LINE} [data-ask-menu]`)
  await shot(`1440-line-skills-${theme}`)
  /* the words would wait for the other theme */
  await page.keyboard.press('Backspace')
  await page.waitForSelector(`${LINE} [data-ask-menu]`, { hidden: true })
}
await browser.close()
PICTURES
node_modules/.bin/tsx .playwright-mcp/DIA-129-plus/pictures.mts
FIN_DU_MORCEAU
echo "######## 5. The pictures again"
demarrer
( time timeout 1200 bash trial/2-the-pictures-again.sh ) 2>&1 | tee trial-out/2-the-pictures-again.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/2-the-pictures-again.log
arreter
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
