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
