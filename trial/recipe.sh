set +e
mkdir -p trial-out
bun install --frozen-lockfile
export CHROME_PATH="${CHROME_PATH:-$(./node_modules/.bin/browsers install "chrome@$(cat .chrome-version)" --path "$HOME/.cache/doop-chrome" | sed 's/^[^ ]* //' | tail -1)}"
"$CHROME_PATH" --version

export DEMO_API_PORT=4529
export DEMO_WEB_PORT=4429

demarrer() {
  set -a
export DEMO_API_PORT=4529 DEMO_WEB_PORT=4429
node_modules/.bin/tsx scripts/seed-demo.ts > /tmp/dia129-demo.log 2>&1 &
DEMO_PID=$!
for i in $(seq 1 60); do grep -q 'demo ready' /tmp/dia129-demo.log && break; sleep 2; done; tail -1 /tmp/dia129-demo.log

  set +a
}
arreter() { pkill -f seed-demo; sleep 1; pkill -9 -f 'seed-demo|vite|server/index' ; sleep 1; }
cat > trial/1-write-the-script-and-run-it.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-129
cat > .playwright-mcp/DIA-129/check.mts <<'CHECK'
/* Throwaway. What the line beside a thing lists, holds and keeps, on the demo: real pages, real keys, the real server. Demo data only. */
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import puppeteer, { type KeyInput, type Page } from 'puppeteer-core'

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
/** A browser of its own: Maya's, or somebody new. */
async function person(who: 'maya' | 'kim', width = 1440): Promise<Page> {
  const page = await (await browser.createBrowserContext()).newPage()
  page.setDefaultTimeout(10000)
  page.setDefaultNavigationTimeout(60000)
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.setViewport({ width, height: 900 })
  await page.goto(WEB)
  await page.evaluate(() => {
    localStorage.setItem('doop-locale', 'en')
    localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  })
  if (who === 'maya') await call(page, 'POST', '/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' })
  else await call(page, 'POST', '/api/auth/sign-up/email', { email: `kim${Date.now()}@fieldnote.example`, password: 'fieldnote-demo-only', name: 'Kim Reyes' })
  return page
}
const LINE = '[data-ask-beside]'
const FIELD = `${LINE} textarea`
const LIST = `${LINE} [data-ask-menu]`
const HINT = '[data-ask-hint]'
const KEPT = '[data-ask-beside-kept]'
const COLUMN = '[data-right-column]'
const LAYERS = '[data-layers-panel]'
const AGENT = `${COLUMN} [data-ask-field] textarea`
const MOD: KeyInput = process.platform === 'darwin' ? 'Meta' : 'Control'
const press = async (page: Page, key: KeyInput, ...held: KeyInput[]) => {
  for (const one of held) await page.keyboard.down(one)
  await page.keyboard.press(key)
  for (const one of held) await page.keyboard.up(one)
  await wait(120)
}
const blur = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement).blur())
const there = (page: Page, selector: string) => async () => !!(await page.$(selector))
const text = (page: Page, selector: string) => async () => page.$eval(selector, (el) => el.textContent)
const words = (page: Page, field = FIELD) => async () => page.$eval(field, (el) => (el as HTMLTextAreaElement).value)
const tag = (page: Page) => text(page, '[data-ask-beside-tag]')
const focus = (page: Page) => async () => page.evaluate(() => (document.activeElement === document.body ? 'canvas' : (document.activeElement?.getAttribute('aria-label') ?? '')))
type Box = { left: number; top: number; right: number; bottom: number }
const box = (page: Page, selector: string) =>
  page.$$eval(selector, (all) => {
    const el = all.find((one) => one.checkVisibility())
    if (!el) return null
    const { left, top, right, bottom } = el.getBoundingClientRect()
    return { left, top, right, bottom }
  }) as Promise<Box | null>
const row = (name: string) => `::-p-xpath(//*[@data-layers-panel]//*[@role="treeitem"][.//*[normalize-space(.)="${name}"]])`
const pick = async (page: Page, name: string) => { await page.locator(row(name)).click(); await wait(350); await blur(page) }
const leave = async (page: Page) => { for (let i = 0; i < 3 && (await page.$(LINE)); i++) await press(page, 'Escape'); await wait(150) }
/** Opens it and waits until it holds still. */
const ask = async (page: Page) => { await blur(page); await page.keyboard.press('/'); await page.waitForSelector(`${LINE}[data-side]:not(.opacity-0)`); await wait(400) }
const camera = (page: Page) => page.$eval('.stage .world', (el) => (el as HTMLElement).style.transform)
/* ---- a canvas of its own, one for each part ---- */
const card = (name: string) => `<p class="card">${name}</p>`
const html = (...names: string[]) => `<!doctype html><html><head><style>body { margin: 0; font: 20px sans-serif } .card { height: 60px; margin: 10px; background: #eef }</style></head><body><main>${names.map(card).join('')}</main></body></html>`
const maya = await person('maya')
interface Board { id: string; frames: Record<string, string>; chat: () => Promise<Any[]>; html: () => Promise<string>; put: (html: string) => Promise<Any>; add: (name: string, x: number) => Promise<Any> }
const canvas = async (name: string, extra = 0): Promise<Board> => {
  const { id } = await call(maya, 'POST', '/api/canvases', { name })
  const frames: Record<string, string> = {}
  const add = (name: string, x: number, more: object = {}) => call(maya, 'POST', `/api/canvases/${id}/frames`, { name, x, y: 0, width: 360, height: 260, html: html('Solo'), ...more })
  frames.Cards = (await add('Cards', 0, { html: html('Alpha', 'Bravo', 'Charlie') })).id
  frames.Prices = (await add('Prices', 420)).id
  for (let i = 0; i < extra; i++) await add(`Extra ${i}`, i * 420, { y: 320 })
  const now = async () => (await call(maya, 'GET', `/api/frames/${frames.Cards}`)).html as string
  return {
    id, frames, html: now, add,
    chat: async () => (await call(maya, 'GET', `/api/canvases/${id}/chat`) as Any[]).filter((line) => !line.agent).sort((a, b) => a.at - b.at),
    put: (html) => call(maya, 'PATCH', `/api/frames/${frames.Cards}`, { html }),
  }
}
const open = async (page: Page, { id }: Board) => { await page.goto(`${WEB}/c/${id}`); await page.waitForSelector('[data-frame-surface]'); await wait(1500) }
const unfold = async (page: Page) => { await page.locator(row('Cards')).click(); for (let i = 0; i < 3; i++) await press(page, 'ArrowRight'); await page.waitForSelector(row('Bravo')) }

const rows = (page: Page, list = LIST) => async () => page.$$eval(`${list} [role="option"]`, (all) => all.map((el) => el.textContent))
const chips = (page: Page) => async () => page.$$eval(`${LINE} [data-ask-chip]`, (all) => all.map((el) => el.textContent))
const names = (id: string) => async () => ((await call(maya, 'GET', `/api/canvases/${id}`)).frames as Any[]).map(({ name }) => name).sort()
const said = (page: Page, selector: string) => async () => page.$eval(selector, (el) => (el as HTMLElement).innerText.replace(/\s+/g, ' ').trim())
const parked = (page: Page) => async () => page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('doop:beside-draft:')).length)
/** What the list lies on, of what it must not. */
const listCovers = (page: Page) => async () => {
  const list = await box(page, LIST)
  if (!list) return 'no list'
  const window = page.viewport()!
  const out = list.left < 0 || list.top < 0 || list.right > window.width || list.bottom > window.height ? ['the window'] : []
  for (const [name, selector] of Object.entries({ line: `${LINE} > .glass-strong:last-child`, layers: LAYERS, column: COLUMN, bar: '[data-editor-bar]', head: '[data-people-head]' })) {
    const other = await box(page, selector)
    if (!other) out.push(`no ${name}`)
    else if (list.left < other.right && other.left < list.right && list.top < other.bottom && other.top < list.bottom) out.push(name)
  }
  return out
}
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
const folder = mkdtempSync(join(tmpdir(), 'dia-129-'))
const file = (name: string, bytes = Buffer.from(PNG, 'base64')) => { writeFileSync(join(folder, name), bytes); return join(folder, name) }
/** Files dragged from the desktop and let go there, by the browser itself. */
const drop = async (page: Page, x: number, y: number, ...files: string[]) => {
  const session = await page.createCDPSession()
  const data = { items: [], files, dragOperationsMask: 1 }
  for (const type of ['dragEnter', 'dragOver', 'drop'] as const) await session.send('Input.dispatchDragEvent', { type, x, y, data })
  await session.detach()
}
const paste = (page: Page, text: string) =>
  page.$eval(FIELD, (field, png, text) => {
    const clipboardData = new DataTransfer()
    clipboardData.items.add(new File([Uint8Array.from(atob(png), (one) => one.charCodeAt(0))], 'pasted.png', { type: 'image/png' }))
    if (text) clipboardData.setData('text/plain', text)
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData })
    field.dispatchEvent(event)
    return event.defaultPrevented
  }, PNG, text)

/* ---- the lists ---- */
async function lists() {
  const page = await person('maya')
  const board = await canvas('Lists', 10)
  await call(maya, 'PUT', `/api/canvases/${board.id}/skills/contrast-check`, { description: 'Can everybody read it', markdown: 'Look at the contrast' })
  await open(page, board)
  await unfold(page)
  await pick(page, 'Bravo')
  await ask(page)
  await page.keyboard.type('/')
  await page.waitForSelector(LIST)
  const here = await rows(page)()
  await check('1. "/" lists the skill first', async () => here[0]!.includes('contrast-check'), true)
  await check('3. the list is away from the thing, and on nothing it must not cover', listCovers(page), [])
  await check('3. it is under a line that is under its thing', () => page.$eval(LIST, (el) => (el as HTMLElement).dataset.at), 'below')
  await press(page, 'Escape')
  await check('3. Esc closes the list alone, and keeps the words', async () => [!!(await page.$(LIST)), await words(page)()], [false, '/'])
  await press(page, 'Backspace')
  await page.keyboard.type('/contr')
  await press(page, 'Enter')
  await check('1. Enter writes the skill', words(page), '/contrast-check ')
  await page.keyboard.type('like @pri')
  await check('1. "@" finds a frame as one types', rows(page), ['Prices'])
  await press(page, 'Tab')
  await check('2. what one names is under the field, with its cross', chips(page), ['Prices'])
  await press(page, 'Enter')
  await check('2. the server has the words, the thing and the frame named', async () => { const [sent] = await board.chat(); return [sent!.text, sent!.context.element.label, sent!.context.frames.map((f: Any) => f.id)] }, ['/contrast-check like', 'Bravo', [board.frames.Prices]])
  await check('2. and the line is closed', there(page, LINE), false)
  /* a page, with nothing picked */
  await press(page, 'Escape')
  await press(page, 'Escape')
  await ask(page)
  const open_ = await tag(page)()
  await page.keyboard.type('@Page')
  await page.waitForSelector(LIST)
  await press(page, 'Enter')
  await page.keyboard.type('calmer')
  await press(page, 'Enter')
  await check('2. a page, named with nothing picked, is in the request once', async () => { const sent = (await board.chat())[1]; return [open_, sent?.context.pages?.length] }, ['Page 1', 1])
  /* the server has the request before the page has its answer: until then the line is open, and Ctrl+A is its field's */
  await check('2. and the line is closed again', async () => [!!(await page.$(LINE)), await focus(page)()], [false, 'canvas'])
  /* the twelve that one request holds */
  await press(page, 'a', MOD)
  await check('2. all the frames are picked', () => page.$eval(COLUMN, (el) => (el as HTMLElement).dataset.rightColumn), 'frames')
  const { id: late } = await board.add('Late', 5000)
  await page.waitForSelector(row('Late'))
  await blur(page)
  await ask(page)
  await check('2. the tag says the twelve frames', tag(page), '12 frames')
  await page.keyboard.type('@Late')
  await page.waitForSelector(LIST)
  await press(page, 'Enter')
  await check('2. with one more named, it says what still goes', tag(page), '11 of 12 frames')
  await page.keyboard.type('the same')
  await press(page, 'Enter')
  await check('2. the server has twelve, the one named with them', async () => { const ids = (await board.chat())[2]?.context.frames.map((f: Any) => f.id) as string[] | undefined; return [ids?.length, ids?.includes(late)] }, [12, true])
  /* the same rows as Agent: the first of its own is New thread */
  await press(page, '/', MOD)
  await page.waitForSelector(AGENT)
  await page.focus(AGENT)
  await page.keyboard.type('/')
  await check('1. Agent has the same rows, and New thread', async () => (await rows(page, `${COLUMN} [data-ask-menu]`)()).filter((one) => !here.includes(one)).length, 1)
  await page.close()
}

/* ---- the pictures ---- */
async function pictures() {
  const page = await person('maya')
  const board = await canvas('Pictures')
  await open(page, board)
  await unfold(page)
  await pick(page, 'Bravo')
  await ask(page)
  const plus = `${LINE} [data-ask-beside-attach]`
  await check('4. "+" is at the left of the menu of the model', async () => (await box(page, plus))!.right <= (await box(page, `${LINE} [data-model-chip]`))!.left, true)
  const chooser = page.waitForFileChooser()
  await page.click(plus)
  await (await chooser).accept([file('poster.png')])
  await check('4. chosen with "+"', chips(page), ['poster.png'])
  const line = (await box(page, LINE))!
  await drop(page, line.left + 200, line.top + 20, file('mood.png'))
  await check('4. let go over the line', chips(page), ['poster.png', 'mood.png'])
  await paste(page, '')
  await check('4. pasted', chips(page), ['poster.png', 'mood.png', 'pasted.png'])
  await check('4. a paste with words of its own is left to the field', () => paste(page, '42 calls'), false)
  await page.click('[aria-label="Remove mood.png"]')
  await check('4. its cross takes it off', chips(page), ['poster.png', 'pasted.png'])
  const problem = said(page, '[data-ask-beside-problem]')
  await drop(page, line.left + 200, line.top + 20, file('notes.txt', Buffer.from('words')))
  const words1 = await problem().catch(() => '')
  await check('4. a file that is no picture is said', async () => /notes\.txt/.test(await problem()), true)
  await drop(page, line.left + 200, line.top + 20, ...Array.from({ length: 8 }, (_, i) => file(`more-${i}.png`)))
  await check('4. too many are said, in other words', async () => { const now = await problem(); return !!now && now !== words1 }, true)
  await drop(page, line.left + 200, line.top + 20)
  for (let n = (await chips(page)()).length; n > 1; n--) await page.click(`${LINE} [data-ask-chip]:last-child button`)
  await check('4. one is left', chips(page), ['poster.png'])
  await check('4. nothing is on the canvas before Send', names(board.id), ['Cards', 'Prices'])
  /* the way of the request is cut, not the way of the picture */
  await page.setRequestInterception(true)
  let cut = true
  page.on('request', (r) => void (cut && r.method() === 'POST' && r.url().endsWith('/chat') ? r.abort() : r.continue()))
  await page.focus(FIELD)
  await page.keyboard.type('like on this poster')
  await press(page, 'Enter')
  await check('5. a request that fails keeps its words and its picture', async () => [!!(await problem()), await words(page)(), await chips(page)()], [true, 'like on this poster', ['poster.png']])
  await check('5. the picture had gone', names(board.id), ['Cards', 'Prices', 'poster'])
  cut = false
  await page.focus(FIELD)
  await press(page, 'Enter')
  await check('5. sent again, it goes and closes', async () => [(await board.chat()).length, !!(await page.$(LINE))], [1, false])
  await check('5. the request has the picture', async () => (await board.chat())[0]?.context.attachments?.length, 1)
  await check('5. and the canvas has it once', names(board.id), ['Cards', 'Prices', 'poster'])
  await page.close()
}

/* ---- the words ---- */
async function memory() {
  const page = await person('maya')
  const board = await canvas('Memory')
  await call(maya, 'PATCH', `/api/canvases/${board.id}`, { linkAccess: 'edit' })
  await open(page, board)
  await unfold(page)
  await pick(page, 'Bravo')
  await ask(page)
  const line = (await box(page, LINE))!
  await drop(page, line.left + 200, line.top + 20, file('gone.png'))
  await page.keyboard.type('bigger')
  await wait(1200)
  await open(page, board)
  await check('6. after a reload it does not open by itself', there(page, LINE), false)
  await unfold(page)
  await pick(page, 'Bravo')
  await ask(page)
  await check('6. the words are there, the picture is not', async () => [await words(page)(), await chips(page)()], ['bigger', []])
  const kept = said(page, KEPT)
  await check('6. "Kept from" and the hour, and that a picture is gone', async () => { const line = await kept(); return [/^Kept from \d\d:\d\d/.test(line), line.length > 'Kept from 14:02'.length] }, [true, true])
  await page.keyboard.type(', and closer')
  await check('6. it goes as one types', there(page, KEPT), false)
  await wait(700)
  await leave(page)
  await pick(page, 'Charlie')
  await ask(page)
  await check('6. another thing does not have them', words(page), '')
  await leave(page)
  await check('6. nothing was sent', async () => (await board.chat()).length, 0)
  /* twenty things of one canvas, each with its words */
  for (let i = 0; i < 20; i++) await board.add(`Thing ${i}`, i * 420)
  await page.waitForSelector(row('Thing 19'))
  for (let i = 0; i < 20; i++) { await pick(page, `Thing ${i}`); await ask(page); await page.keyboard.type(`words ${i}`); await leave(page) }
  await wait(700)
  await open(page, board)
  const back: string[] = []
  for (const i of [0, 10, 19]) { await pick(page, `Thing ${i}`); await ask(page); back.push(await words(page)()); await leave(page) }
  await check('7. twenty more things keep theirs', async () => back, ['words 0', 'words 10', 'words 19'])
  await unfold(page)
  await pick(page, 'Bravo')
  await ask(page)
  await check('7. and the first one too', words(page), 'bigger, and closer')
  await leave(page)
  /* she signs out with the button, and somebody else comes in the same browser */
  await page.goto(WEB)
  await page.locator('[aria-label="Account"]').click()
  await page.locator('::-p-xpath(//*[@role="menuitem"][contains(., "Log out")])').click()
  await check('7. signing out takes them away', parked(page), 0)
  await call(page, 'POST', '/api/auth/sign-up/email', { email: `lou${Date.now()}@fieldnote.example`, password: 'fieldnote-demo-only', name: 'Lou Park' })
  await open(page, board)
  await unfold(page)
  await pick(page, 'Bravo')
  await ask(page)
  await check('7. somebody else reads nothing', words(page), '')
  await page.close()
}

/* ---- the first times, and who has none of it ---- */
async function first() {
  const page = await person('maya')
  const board = await canvas('First')
  await open(page, board)
  await check('8. nothing picked: no black line', there(page, HINT), false)
  await pick(page, 'Cards')
  await check('8. picked: it says the key', said(page, HINT), 'Cards / to ask for a change, right beside it.')
  await press(page, 'h')
  await check('8. with another tool it goes', there(page, HINT), false)
  await press(page, 'v')
  await check('8. with Select it is back', there(page, HINT), true)
  await ask(page)
  await check('8. it goes when the line opens', there(page, HINT), false)
  await leave(page)
  await open(page, board)
  await pick(page, 'Cards')
  await wait(500)
  await check('8. and never comes back in this browser', there(page, HINT), false)
  /* a phone of her own, then people with less */
  const small = await person('maya', 900)
  await open(small, board)
  await small.click('[data-frame-title]')
  await wait(500)
  await check('9. 900px: no black line', there(small, HINT), false)
  await small.close()
  const kim = await person('kim')
  for (const linkAccess of ['view', 'comment']) {
    await call(maya, 'PATCH', `/api/canvases/${board.id}`, { linkAccess })
    await open(kim, board)
    await kim.click('[data-frame-title]')
    await wait(500)
    const hint = await there(kim, HINT)()
    await blur(kim)
    await press(kim, '/')
    await check(`9. who can only ${linkAccess}: no black line, and "/" opens no line`, async () => [hint, await there(kim, LINE)()], [false, false])
  }
  await page.close()
}

const PARTS: Record<string, () => Promise<void>> = { lists, pictures, memory, first }
const wanted = process.env.ONLY ? [process.env.ONLY] : Object.keys(PARTS)
await Promise.all(
  wanted.map((name) => PARTS[name]!().catch((error) => { bad++; console.log(`NO  ${name} stopped: ${String(error).split('\n')[0]}`) })),
)
await browser.close()
rmSync(folder, { recursive: true, force: true })
console.log(bad ? `${bad} wrong` : 'all right')
process.exit(bad ? 1 : 0)
CHECK
node_modules/.bin/tsx .playwright-mcp/DIA-129/check.mts
FIN_DU_MORCEAU
echo "######## 4. Write the script and run it"
demarrer
( time timeout 1200 bash trial/1-write-the-script-and-run-it.sh ) 2>&1 | tee trial-out/1-write-the-script-and-run-it.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-write-the-script-and-run-it.log
arreter
cat > trial/2-the-six-pictures.sh <<'FIN_DU_MORCEAU'
cat > .playwright-mcp/DIA-129/shots.mts <<'SHOTS'
/* Throwaway. The six pictures of the pull request, on a fresh demo. */
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'
const WEB = `http://localhost:${process.env.DEMO_WEB_PORT}`
const OUT = fileURLToPath(new URL('./pictures/', import.meta.url))
mkdirSync(OUT, { recursive: true })
const b = await puppeteer.launch({ executablePath: process.env.CHROME_PATH, headless: true, args: ['--no-sandbox'] })
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const LINE = '[data-ask-beside]'
const p = await b.newPage()
await p.evaluateOnNewDocument('globalThis.__name = (f) => f')
await p.setViewport({ width: 1440, height: 900 })
await p.goto(WEB)
const card = (name: string, more: string) => `<div class="card" data-doop-name="${name}"><b>${name}</b><span>${more}</span></div>`
const SCREEN = (title: string) => `<!doctype html><html><head><style>body{margin:0;font:15px/1.4 Geist,system-ui,sans-serif;background:#f7f4ea;color:#17211c}main{padding:28px 24px}h1{font-size:30px;line-height:1.1;margin:4px 0 20px}.card{display:flex;flex-direction:column;background:#fff;border-radius:12px;padding:14px 16px;margin:0 0 12px}.card span{color:#66705f;font-size:13px}</style></head><body><main><small>Tuesday</small><h1 data-doop-name="Title">${title}</h1>${card('Onboarding call', 'Today at 14:00, 45 min')}${card('Discovery', 'Tomorrow at 10:30')}${card('Pricing survey', 'Friday at 16:15')}${card('Weekly notes', 'Friday at 17:00')}</main></body></html>`
const id = await p.evaluate(async (screens) => {
  const json = async (method: string, url: string, body: object) =>
    (await fetch(url, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json()
  await json('POST', '/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' })
  const { id } = await json('POST', '/api/canvases', { name: 'Mobile app' })
  for (const [name, description] of [['onboarding-flow', 'Sign-up and first-run screens'], ['contrast-check', 'Can everybody read it']])
    await json('PUT', `/api/canvases/${id}/skills/${name}`, { description, markdown: description })
  for (const [i, [name, html]] of Object.entries(screens)) await json('POST', `/api/canvases/${id}/frames`, { name, html, x: Number(i) * 380, y: 0, width: 330, height: 480 })
  return id as string
}, [['Today', SCREEN('Good morning')], ['Calls', SCREEN('Three calls')], ['Notes', SCREEN('All your notes')]] as [string, string][])
const row = (name: string) => `::-p-xpath(//*[@data-layers-panel]//*[@role="treeitem"][.//*[normalize-space(.)="${name}"]])`
const shot = async (name: string) => { await p.mouse.move(700, 895); await wait(500); await p.screenshot({ path: `${OUT}${name}.png` as `${string}.png` }); console.log(name) }
const ask = async () => { await p.keyboard.press('/'); await p.waitForSelector(`${LINE}[data-side]:not(.opacity-0)`); await wait(300) }
/* a poster, drawn here */
const png = await p.evaluate(async () => {
  const c = Object.assign(document.createElement('canvas'), { width: 300, height: 400 }); const g = c.getContext('2d')!
  g.fillStyle = 'rgb(230 96 60)'; g.fillRect(0, 0, 300, 400); g.fillStyle = 'white'; g.beginPath(); g.arc(150, 170, 90, 0, 7); g.fill()
  return c.toDataURL('image/png').split(',')[1]!
})
writeFileSync('/tmp/poster.png', Buffer.from(png, 'base64'))
const open = async (theme: string) => {
  await p.evaluate((theme) => { localStorage.setItem('doop-theme', theme); localStorage.setItem('doop-locale', 'en'); localStorage.setItem('doop:onboarding', '{"dismissed":true}') }, theme)
  await p.goto(`${WEB}/c/${id}`)
  await p.waitForSelector('[data-frame-surface]')
  await wait(1500)
  await p.locator(row('Today')).click()
  for (let i = 0; i < 3; i++) { await p.keyboard.press('ArrowRight'); await wait(250) }
  await p.locator(row('Title')).click()
  await wait(500)
  await p.evaluate(() => (document.activeElement as HTMLElement).blur())
}
await open('light')
await p.waitForSelector('[data-ask-hint]')
await shot('first-time-light')
for (const theme of ['light', 'dark']) {
  if (theme === 'dark') await open(theme)
  await ask()
  await p.keyboard.type('/')
  await p.waitForSelector(`${LINE} [role="option"]`)
  await shot(`skills-${theme}`)
  await p.keyboard.press('Escape')
  await p.keyboard.press('Backspace')
  await p.keyboard.type('like on this poster')
  const chooser = p.waitForFileChooser()
  await p.click(`${LINE} [data-ask-beside-attach]`)
  await (await chooser).accept(['/tmp/poster.png'])
  await p.waitForSelector(`${LINE} [data-ask-chip]`)
  await shot(`picture-${theme}`)
  /* it goes, or the next picture would say that it did not stay */
  await p.click(`${LINE} [data-ask-chip] button`)
  for (let i = 0; i < 40; i++) await p.keyboard.press('Backspace')
  if (theme === 'light') {
    await p.keyboard.type('bigger, and closer to the edge')
    await wait(900)
    await open('light')
    await ask()
    await p.waitForSelector('[data-ask-beside-kept]')
    await shot('kept-light')
    for (let i = 0; i < 40; i++) await p.keyboard.press('Backspace')
  }
  await p.keyboard.press('Escape')
}
await b.close()
SHOTS
node_modules/.bin/tsx .playwright-mcp/DIA-129/shots.mts && ls .playwright-mcp/DIA-129/pictures
FIN_DU_MORCEAU
echo "######## 4b. The six pictures"
demarrer
( time timeout 1200 bash trial/2-the-six-pictures.sh ) 2>&1 | tee trial-out/2-the-six-pictures.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/2-the-six-pictures.log
arreter
cat > trial/3-900px-and-under-and-who-cannot-edit-pixe.sh <<'FIN_DU_MORCEAU'
export BASE=${BASE:-$(git merge-base HEAD origin/feat/dia-100-only-the-tools)}
git log --oneline -1 "$BASE"
rm -rf /tmp/dia129-before && mkdir -p /tmp/dia129-before && git archive "$BASE" | tar -x -C /tmp/dia129-before
ln -s "$PWD/node_modules" /tmp/dia129-before/node_modules
(cd /tmp/dia129-before && node_modules/.bin/vite build) > /tmp/dia129-before.log 2>&1
export GIT_INDEX_FILE=/tmp/dia129-index
rm -f "$GIT_INDEX_FILE"; git read-tree HEAD
for c in $(git log --topo-order --no-merges --format=%H HEAD --not "$BASE" origin/feat/dia-101-tool-line -- src); do
  git log --oneline -1 "$c"
  git diff --binary "$c" "$c^" -- src | git apply --cached --3way - 2> /dev/null || echo "NO  $c cannot be taken back"
done
WITHOUT=$(git write-tree); unset GIT_INDEX_FILE
rm -rf /tmp/dia129-without && mkdir -p /tmp/dia129-without && git archive "$WITHOUT" | tar -x -C /tmp/dia129-without
ln -s "$PWD/node_modules" /tmp/dia129-without/node_modules
(cd /tmp/dia129-without && node_modules/.bin/vite build) > /tmp/dia129-without.log 2>&1
node_modules/.bin/vite build > /tmp/dia129-after.log 2>&1
cat > .playwright-mcp/DIA-129/phone.mts <<'PHONE'
/* Throwaway. Before and after at 900px and under, pixel by pixel, on the demo.
   BEFORE and AFTER are two builds (dist folders); WIDTH is one width. With ROLE set to
   view or comment, it is what somebody with that link sees at 1440, and nobody else. */
import { mkdirSync, writeFileSync } from 'node:fs'
import puppeteer, { type Page } from 'puppeteer-core'
import { preview } from 'vite'
const { BEFORE, AFTER, DEMO_API_PORT, DEMO_WEB_PORT, CHROME_PATH } = process.env
if (!BEFORE || !AFTER || !DEMO_API_PORT || !DEMO_WEB_PORT || !CHROME_PATH) throw new Error('set BEFORE, AFTER, DEMO_API_PORT, DEMO_WEB_PORT and CHROME_PATH')
const role = process.env.ROLE as 'view' | 'comment' | undefined
const width = Number(process.env.WIDTH ?? (role ? 1440 : 390))
const serve = async (outDir: string) => {
  const api = `http://localhost:${DEMO_API_PORT}`
  const headers = { origin: `http://localhost:${DEMO_WEB_PORT}` }
  const server = await preview({ configFile: false, logLevel: 'error', appType: 'spa', build: { outDir }, preview: { port: 0, proxy: { '/api': { target: api, headers }, '/i': { target: api }, '/ws': { target: `ws://localhost:${DEMO_API_PORT}`, ws: true } } } })
  return { url: server.resolvedUrls!.local[0]!.replace(/\/$/, ''), close: () => server.close() }
}
const before = await serve(BEFORE)
const after = await serve(AFTER)
const browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: true, args: ['--no-sandbox'] })
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
const ask = async (p: Page) => { await p.click('[data-ask]'); await p.waitForSelector('[role="dialog"] [data-ask-field]'); await wait(700) }
/** A row of "…", counted from its end, where the views of Ask are. */
const more = (back: number) => async (p: Page) => {
  await p.click('[data-editor-more]')
  await p.waitForSelector('[data-editor-menu] [role^="menuitem"]')
  await wait(400)
  const rows = await p.$$('[data-editor-menu] > [role^="menuitem"]')
  await rows.at(-back)!.click()
  await p.waitForSelector('[role="dialog"] [data-ask-view]')
}
const READER: Record<string, (p: Page) => Promise<unknown>> = {
  rest: async () => {},
  picked: (p) => p.click('[data-frame-title]'),
  'picked, and "/"': async (p) => { await p.click('[data-frame-title]'); await wait(300); await p.keyboard.press('/') },
}
const EDITOR: Record<string, (p: Page) => Promise<unknown>> = {
  rest: async () => {},
  picked: (p) => p.click('[data-frame-title]'),
  Ask: ask,
  'Ask, by its key': async (p) => { await p.keyboard.press('/'); await wait(900) },
  'Ask, by ⌘/': async (p) => { await p.keyboard.down('Meta'); await p.keyboard.press('/'); await p.keyboard.up('Meta'); await wait(900) },
  'Ask, a menu of the field': async (p) => { await ask(p); await p.focus('[data-ask-field] textarea'); await p.keyboard.type('/') },
  'Ask, the menu of the model': async (p) => { await ask(p); await p.click('[data-model-chip]') },
  'Ask, a frame picked': async (p) => { await p.click('[data-frame-title]'); await wait(800); await p.click('[role="dialog"] button[aria-label*="lose"]'); await wait(500); await ask(p) },
  'Ask closed again': async (p) => { await ask(p); await p.keyboard.press('Escape') },
  'the comments': more(1),
}
const STATES = role ? READER : EDITOR
/* one clock for all the pictures: "5m ago" must not become "6m ago" between two. It still
   goes on by a millisecond at each look, or the second of two requests would be the first */
const NOW = Date.now()
let id = ''
async function shoot(url: string, theme: string, act: (p: Page) => Promise<unknown>) {
  const context = await browser.createBrowserContext()
  const p = await context.newPage()
  p.setDefaultTimeout(8000)
  await p.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await p.evaluateOnNewDocument((now) => { let at = now; Date.now = () => at++ }, NOW)
  await p.evaluateOnNewDocument((theme) => { localStorage.setItem('doop-locale', 'en'); localStorage.setItem('doop-theme', theme); localStorage.setItem('doop:onboarding', '{"dismissed":true}') }, theme)
  await p.setViewport({ width, height: 844, isMobile: width < 500, hasTouch: width < 500 })
  await p.goto(url)
  const got = await p.evaluate(async () => {
    const res = await fetch('/api/auth/sign-in/email', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' }) })
    return { status: res.status, list: await (await fetch('/api/canvases')).json() }
  })
  if (got.status !== 200) throw new Error(`sign in: ${got.status}`)
  id ||= got.list.find((c: { name: string }) => c.name.startsWith('Fieldnote — Web')).id
  if (role) {
    /* the canvas is Maya's: she gives the link, and Kim opens it */
    const kim = await p.evaluate(async (id, linkAccess, email) => {
      const send = (method: string, path: string, body: object) => fetch(path, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      await send('PATCH', `/api/canvases/${id}`, { linkAccess })
      await send('POST', '/api/auth/sign-out', {})
      const known = await send('POST', '/api/auth/sign-in/email', { email, password: 'fieldnote-demo-only' })
      return known.ok || (await send('POST', '/api/auth/sign-up/email', { email, password: 'fieldnote-demo-only', name: 'Kim Reyes' })).ok
    }, id, role, 'kim-reads@fieldnote.example')
    if (!kim) throw new Error('Kim could not sign in')
  }
  await p.goto(`${url}/c/${id}`)
  await p.waitForSelector('[data-frame-title]')
  await wait(900)
  await act(p).catch(async (error) => { mkdirSync('/tmp/dia-129/phone', { recursive: true }); await p.screenshot({ path: '/tmp/dia-129/phone/lost.png' }); throw error })
  await wait(800)
  const png = await p.screenshot({ encoding: 'base64' })
  await context.close()
  return png as string
}
const lab = await browser.newPage()
await lab.evaluate('globalThis.__name = (f) => f')
const compare = (a: string, b: string) =>
  lab.evaluate(async (a, b) => {
    const read = async (src: string) => { const i = new Image(); i.src = 'data:image/png;base64,' + src; await i.decode(); const c = new OffscreenCanvas(i.width, i.height).getContext('2d')!; c.drawImage(i, 0, 0); return { w: i.width, d: c.getImageData(0, 0, i.width, i.height).data } }
    const [x, y] = [await read(a), await read(b)]
    let count = 0, box = [1e9, 1e9, 0, 0]
    for (let i = 0; i < x.d.length; i += 4) if ([0, 1, 2].some((k) => Math.abs(x.d[i + k]! - y.d[i + k]!) > 3)) { count++; const at = i / 4, cx = at % x.w, cy = Math.floor(at / x.w); box = [Math.min(box[0]!, cx), Math.min(box[1]!, cy), Math.max(box[2]!, cx), Math.max(box[3]!, cy)] }
    return { count, box: count ? box : null }
  }, a, b)
let bad = 0
const only = process.env.ONLY?.split('|')
for (const [name, act] of Object.entries(STATES)) {
  if (only && !only.includes(name)) continue
  const theme = name === 'Ask' || name === 'picked' ? 'dark' : 'light'
  /* one at a time: two sessions on one canvas would show each other's face */
  const a = await shoot(before.url, theme, act)
  await wait(300)
  const b = await shoot(after.url, theme, act)
  await wait(300)
  const { count, box } = await compare(a, b)
  if (count) { bad++; const out = '/tmp/dia-129/phone'; const file = `${out}/${role ?? 'editor'}-${width}-${name.replace(/[^a-z0-9]+/gi, '-').replace(/-$/, '')}`; mkdirSync(out, { recursive: true }); writeFileSync(`${file}-before.png`, a, 'base64'); writeFileSync(`${file}-after.png`, b, 'base64') }
  console.log(`${count ? 'NO ' : 'ok '} ${role ?? 'editor'}, ${width}px, ${name}, ${theme}: ${count} pixels differ${box ? ` in ${box}` : ''}`)
}
await browser.close(); await before.close(); await after.close()
process.exit(bad ? 1 : 0)
PHONE
export BEFORE=/tmp/dia129-before/dist AFTER=$PWD/dist
for w in 900 390; do WIDTH=$w node_modules/.bin/tsx .playwright-mcp/DIA-129/phone.mts; done
for role in view comment; do BEFORE=/tmp/dia129-without/dist ROLE=$role node_modules/.bin/tsx .playwright-mcp/DIA-129/phone.mts; done
FIN_DU_MORCEAU
echo "######## 5. 900px and under, and who cannot edit, pixel by pixel"
demarrer
( time timeout 1200 bash trial/3-900px-and-under-and-who-cannot-edit-pixe.sh ) 2>&1 | tee trial-out/3-900px-and-under-and-who-cannot-edit-pixe.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/3-900px-and-under-and-who-cannot-edit-pixe.log
arreter
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
