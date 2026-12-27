set +e
mkdir -p trial-out
bun install --frozen-lockfile
export CHROME_PATH="${CHROME_PATH:-$(./node_modules/.bin/browsers install "chrome@$(cat .chrome-version)" --path "$HOME/.cache/doop-chrome" | sed 's/^[^ ]* //' | tail -1)}"
"$CHROME_PATH" --version

export DEMO_API_PORT=4499
export DEMO_WEB_PORT=4399

demarrer() {
  set -a
export DEMO_API_PORT=4499 DEMO_WEB_PORT=4399
node_modules/.bin/tsx scripts/seed-demo.ts > /tmp/dia99-check.log 2>&1 &
DEMO_PID=$!
for i in $(seq 1 60); do grep -q 'demo ready' /tmp/dia99-check.log && break; sleep 2; done; tail -1 /tmp/dia99-check.log

  set +a
}
arreter() { pkill -f seed-demo; sleep 1; pkill -9 -f 'seed-demo|vite|server/index' ; sleep 1; }
cat > trial/1-write-the-script-and-run-it.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-99
cat > .playwright-mcp/DIA-99/check.mts <<'CHECK'
/* Throwaway. The comments, Memory and Usage in the right column, on the demo: real pages,
   real keys, the real server. Demo data only. */
import { existsSync } from 'node:fs'
import puppeteer, { type KeyInput, type Page } from 'puppeteer-core'

const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const CHROME = process.env.CHROME_PATH
if (!CHROME || !existsSync(CHROME)) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
let bad = 0
/** Read until it is what it should be, for five seconds at most. */
async function check(what: string, read: () => Promise<unknown>, wanted: unknown) {
  const until = Date.now() + 5000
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
const call = (page: Page, method: string, url: string, data?: object): Promise<any> =>
  page.evaluate(
    async (m, u, d) => {
      const res = await fetch(u, { method: m, headers: { 'content-type': 'application/json' }, ...(d ? { body: JSON.stringify(d) } : {}) })
      if (!res.ok) throw new Error(`${m} ${u}: ${res.status}`)
      return res.json()
    },
    method,
    url,
    data,
  )
async function person(sign?: (page: Page) => Promise<unknown>) {
  const page = await (await browser.createBrowserContext()).newPage()
  page.setDefaultTimeout(8000)
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.setViewport({ width: 1440, height: 900 })
  await page.goto(WEB)
  await page.evaluate(() => {
    localStorage.setItem('doop-locale', 'en')
    localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  })
  await sign?.(page)
  return page
}
const open = async (page: Page, query = '') => {
  await page.goto(`${WEB}/c/${id}${query}`)
  await page.waitForSelector('[data-frame-title]')
  await wait(1000)
}
const COLUMN = '[data-right-column]'
const CROSS = `${COLUMN} [data-column-close]`
const HEAD = '[data-head-comments]'
const FOLD = '[data-right-toggle]'
const REPLY = `${COLUMN} input[aria-label^="Reply"]`
const shows = (page: Page) => () =>
  page.evaluate(() => {
    const column = document.querySelector('[data-right-column]')
    return column?.checkVisibility() ? column.getAttribute('data-right-column') : 'folded'
  })
const title = (page: Page) => () => page.$eval(`${COLUMN} [data-ask-line] h2`, (el) => el.textContent)
const press = async (page: Page, key: KeyInput, ...held: KeyInput[]) => {
  for (const one of held) await page.keyboard.down(one)
  await page.keyboard.press(key)
  for (const one of held) await page.keyboard.up(one)
  await wait(150)
}
const more = async (page: Page, name: string) => {
  await page.locator('[data-editor-more]').click()
  await page.locator(`::-p-xpath(//*[starts-with(@role,"menuitem")][.//*[starts-with(.,"${name}")]])`).click()
  await page.waitForSelector('[role="menu"]', { hidden: true })
}
const frame = (page: Page) => page.click('[data-frame-name]')
const letGo = (page: Page) => press(page, 'Escape')
const places = (page: Page) => () =>
  page.$$eval('[data-frame-surface]', (all) => all.map((el) => Math.round(el.getBoundingClientRect().x * 10)).join())

const maya = await person((page) =>
  call(page, 'POST', '/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' }),
)
const id = (await call(maya, 'GET', '/api/canvases')).find((c: { name: string }) => c.name.startsWith('Fieldnote — Web')).id
await call(maya, 'PATCH', `/api/canvases/${id}`, { linkAccess: 'comment' })

console.log('1, 2, 3. They open, in the place of the tabs')
await open(maya)
const before = await places(maya)()
const DOORS: [string, string, () => Promise<unknown>][] = [
  ['comments', 'Comments', () => maya.click(HEAD)],
  ['memory', 'Memory', () => more(maya, 'Memory')],
  ['usage', 'Usage', () => more(maya, 'Usage')],
]
for (const [list, name, go] of DOORS) {
  await go()
  await check(`${name}, in the column`, shows(maya), list)
  await check(`${name}, its name`, title(maya), name)
  await check(`${name}, no tab in view`, () => maya.$$eval(`${COLUMN} [role="tab"]`, (all) => all.filter((el) => el.checkVisibility()).length), 0)
  await check(`${name}, nothing moved on the canvas (16)`, places(maya), before)
}
await maya.click(CROSS)
await check('5. the cross, back on the tab', shows(maya), 'page')
await maya.click(HEAD)
await check('2. the button is lit', () => maya.$eval(HEAD, (el) => el.getAttribute('aria-pressed')), 'true')
await maya.click(HEAD)
await check('2. and closes them', shows(maya), 'page')
await maya.click(FOLD)
await maya.click(HEAD)
await check('4. from a folded column', shows(maya), 'comments')
await maya.click(CROSS)
await check('5. the cross folds it again', shows(maya), 'folded')
await maya.click(FOLD)

console.log('6, 7, 10. What one picks')
await maya.click(HEAD)
await frame(maya)
await check('6. a frame picked by hand', shows(maya), 'frame')
await maya.click(HEAD)
await letGo(maya)
await check('7. Esc lets go and closes nothing', shows(maya), 'comments')
await press(maya, 'a', 'Meta')
await check('7. several frames picked', shows(maya), 'comments')
await letGo(maya)
await maya.click('[data-row-key]')
await check('6. a frame picked in Layers', shows(maya), 'frame')
await letGo(maya)
await maya.click(HEAD)
await maya.click(`${COLUMN} [data-ask-view] [role="button"]`)
await wait(900)
await check('10. a comment one goes to', shows(maya), 'comments')

console.log('8, 9, 13. What takes its place, and what is kept')
await maya.click(REPLY)
await maya.keyboard.type('Half a')
await press(maya, '/', 'Meta')
await check('8. ⌘/ opens Agent', shows(maya), 'agent')
await maya.click(HEAD)
await check('what was typed is still there', () => maya.$eval(REPLY, (el) => (el as HTMLInputElement).value), 'Half a')
await maya.keyboard.press('Escape')
await maya.click(REPLY)
await maya.keyboard.type(' reply')
await maya.keyboard.press('Enter')
await check('13. a reply is sent', () => maya.$eval(REPLY, (el) => (el as HTMLInputElement).value), '')
await more(maya, 'Page settings')
await check('8. "Page settings"', shows(maya), 'page')
await maya.click(HEAD)
await maya.click(FOLD)
await check('8. the button folds the list', shows(maya), 'folded')
await maya.click(FOLD)
await check('8. and opens it again', shows(maya), 'comments')
await open(maya)
await check('8. a reload forgets it', shows(maya), 'page')

console.log('15. A link to a comment')
const { pages } = await call(maya, 'GET', `/api/canvases/${id}`)
const note = await call(maya, 'POST', `/api/canvases/${id}/comments`, { pageId: pages[0].id, x: 200, y: -200, text: 'By its link' })
await open(maya, `?comment=${note.id}`)
await check('its thread is open on the canvas', () => maya.$$eval('[data-comment-popover]', (all) => all.some((el) => el.textContent!.includes('By its link'))), true)
await check('and no list with it', shows(maya), 'page')

console.log('11, 12. Somebody who can only comment, then a guest')
const lou = await person((page) =>
  call(page, 'POST', '/api/auth/sign-up/email', { name: 'Lou', email: `lou-${Date.now()}@fieldnote.example`, password: 'fieldnote-demo-only' }),
)
await open(lou)
await check('11. folded the first time', shows(lou), 'folded')
await lou.click(FOLD)
await check('11. its button opens the comments', shows(lou), 'comments')
await check('11. no tabs', () => lou.$$eval(`${COLUMN} [role="tablist"]`, (all) => all.length), 0)
await frame(lou)
await wait(300)
await check('11. a frame picked leaves them', shows(lou), 'comments')
await open(lou)
await check('11. the browser keeps it', shows(lou), 'comments')
await lou.locator('[data-editor-more]').click()
await lou.waitForSelector('[role="menu"]')
await check('12. neither Memory nor Usage', () => lou.$eval('[role="menu"]', (el) => /Memory|Usage/.test(el.textContent!)), false)
await press(lou, 'Escape')
await lou.click(CROSS)
await check('5. the cross folds it', shows(lou), 'folded')
await lou.close()
await call(maya, 'PATCH', `/api/canvases/${id}`, { linkAccess: 'view' })
const guest = await person()
await open(guest)
await check('12. a guest has none of it', () => guest.$$eval(`${COLUMN}, ${FOLD}, ${HEAD}`, (all) => all.length), 0)

console.log('17. At 900px, a sheet as before')
await maya.setViewport({ width: 900, height: 900 })
await more(maya, 'Memory')
await maya.waitForSelector('[role="dialog"] [data-ask-view="memory"]')
await check('Memory in the sheet of Ask, with its way back', () => maya.$$eval('[role="dialog"] [data-ask-back]', (all) => all.length), 1)

await browser.close()
console.log(bad ? `${bad} wrong` : 'all right')
process.exit(bad ? 1 : 0)
CHECK
node_modules/.bin/tsx .playwright-mcp/DIA-99/check.mts
FIN_DU_MORCEAU
echo "######## 4. Write the script and run it"
demarrer
( time timeout 1200 bash trial/1-write-the-script-and-run-it.sh ) 2>&1 | tee trial-out/1-write-the-script-and-run-it.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-write-the-script-and-run-it.log
arreter
cat > trial/2-the-pictures.sh <<'FIN_DU_MORCEAU'
cat > .playwright-mcp/DIA-99/shots.mts <<'SHOTS'
/* Throwaway. The pictures of the pull request, on the demo. */
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import puppeteer, { type Page } from 'puppeteer-core'
const WEB = `http://localhost:${process.env.DEMO_WEB_PORT}`
const OUT = fileURLToPath(new URL('./pictures/', import.meta.url))
mkdirSync(OUT, { recursive: true })
const b = await puppeteer.launch({ executablePath: process.env.CHROME_PATH, headless: true, args: ['--no-sandbox'] })
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const post = (page: Page, method: string, url: string, body?: object) =>
  page.evaluate(async (method, url, body) => {
    const res = await fetch(url, { method, headers: { 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })
    if (!res.ok) throw new Error(`${method} ${url}: ${res.status}`)
    return res.json()
  }, method, url, body)
async function person() {
  const page = await (await b.createBrowserContext()).newPage()
  page.setDefaultTimeout(8000)
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.goto(WEB)
  return page
}
const maya = await person()
await post(maya, 'POST', '/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' })
const id = (await post(maya, 'GET', '/api/canvases')).find((c: { name: string }) => c.name.startsWith('Fieldnote — Web')).id
await post(maya, 'PATCH', `/api/canvases/${id}`, { linkAccess: 'comment' })
const lou = await person()
await post(lou, 'POST', '/api/auth/sign-up/email', { name: 'Lou', email: `lou-${Date.now()}@fieldnote.example`, password: 'fieldnote-demo-only' })
for (const [width, theme] of [[1440, 'light'], [1440, 'dark'], [901, 'light']] as const) {
  const shot = async (p: Page, name: string) => {
    await wait(700)
    await p.mouse.move(width / 2, 700)
    await wait(300)
    await p.screenshot({ path: `${OUT}${name}-${width}-${theme}.png` as `${string}.png` })
  }
  const open = async (p: Page) => {
    await p.setViewport({ width, height: 900 })
    await p.evaluate((theme) => {
      for (const [k, v] of Object.entries({ 'doop-theme': theme, 'doop-locale': 'en', 'doop:onboarding': '{"dismissed":true}' })) localStorage.setItem(k, v)
      localStorage.removeItem('doop:reader-column')
    }, theme)
    await p.goto(`${WEB}/c/${id}`)
    await p.waitForSelector('[data-frame-title]')
    await wait(1200)
    await p.click('[data-head-comments]')
  }
  await open(maya)
  await shot(maya, 'comments')
  for (const name of ['Memory', 'Usage']) {
    await maya.locator('[data-editor-more]').click()
    await maya.locator(`::-p-xpath(//*[starts-with(@role,"menuitem")][.//*[starts-with(.,"${name}")]])`).click()
    await shot(maya, name.toLowerCase())
  }
  await maya.goto(WEB)
  await open(lou)
  await shot(lou, 'commenter')
  await lou.goto(WEB)
}
await b.close()
SHOTS
node_modules/.bin/tsx .playwright-mcp/DIA-99/shots.mts
ls .playwright-mcp/DIA-99/pictures
FIN_DU_MORCEAU
echo "######## 5. The pictures"
demarrer
( time timeout 1200 bash trial/2-the-pictures.sh ) 2>&1 | tee trial-out/2-the-pictures.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/2-the-pictures.log
arreter
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
