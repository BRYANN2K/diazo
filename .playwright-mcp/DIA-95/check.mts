/* Throwaway. The line beside what is picked, on the demo: real pages, real keys, the real
   server. Demo data only. */
import { existsSync } from 'node:fs'
import puppeteer, { type KeyInput, type Page } from 'puppeteer-core'

const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const CHROME = process.env.CHROME_PATH
if (!CHROME || !existsSync(CHROME)) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
type Any = Record<string, any>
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
const MENU = '[data-model-menu]'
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
/** A key as another keyboard sends it: what it writes, where it is, and Shift. */
const layout = async (page: Page, code: string, held: 'mod' | null) => {
  await page.evaluate(
    (code, held, mac) => void document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '/', code, shiftKey: true, metaKey: !!held && mac, ctrlKey: !!held && !mac, bubbles: true, cancelable: true })),
    code, held, process.platform === 'darwin')
  await wait(200)
}
const blur = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement).blur())
const there = (page: Page, selector: string) => async () => !!(await page.$(selector))
const text = (page: Page, selector: string) => async () => page.$eval(selector, (el) => el.textContent)
const words = (page: Page, field = FIELD) => async () => page.$eval(field, (el) => (el as HTMLTextAreaElement).value)
const tag = (page: Page) => text(page, '[data-ask-beside-tag]')
const send = (page: Page) => async () => page.$eval('[data-ask-beside-send]', (el) => [el.textContent, (el as HTMLButtonElement).disabled])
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
/** What the line covers of what it must not: nothing. */
const covers = (page: Page) => async () => {
  const line = await box(page, LINE)
  const window = page.viewport()!
  if (!line) return 'no line'
  const out = line.left < 0 || line.top < 0 || line.right > window.width || line.bottom > window.height ? ['the window'] : []
  const named = { layers: LAYERS, column: COLUMN, bar: '[data-editor-bar]', head: '[data-people-head]', card: '[data-run-card]' }
  for (const [name, selector] of Object.entries(named)) {
    const other = await box(page, selector)
    if (other && line.left < other.right && other.left < line.right && line.top < other.bottom && other.top < line.bottom) out.push(name)
  }
  return out
}
const side = (page: Page) => async () => page.$eval(LINE, (el) => el.getAttribute('data-side'))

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

/* ---- opens, holds ---- */
async function opens() {
  const page = await person('maya')
  const board = await canvas('Opens', 13)
  await open(page, board)
  const tabs = () => page.$$eval(`${COLUMN} [role="tab"]`, (all) => all.map((el) => `${el.textContent} ${el.getAttribute('aria-selected')}`).join())
  const before = [await tabs(), JSON.stringify(await box(page, COLUMN)), await camera(page)]
  await pick(page, 'Cards')
  await check('1. picking opens nothing', there(page, LINE), false)
  const still = await camera(page)
  await ask(page)
  await check('1. "/" opens it, the cursor in it, named for a screen reader', focus(page), 'Ask about Cards')
  await check('1. the canvas does not move', () => camera(page), still)
  await check('4. the tab at the right and its column are as before', async () => [await tabs(), JSON.stringify(await box(page, COLUMN))], before.slice(0, 2))
  await check('5. Send is off while it is empty', send(page), ['Send', true])
  await check('5. the model menu is in it', there(page, `${LINE} [data-model-chip]`), true)
  await page.keyboard.type('a/b')
  await check('2. "/" in the field is a letter', words(page), 'a/b')
  await check('5. Send is on with words', send(page), ['Send', false])
  const high = () => page.$eval(FIELD, (el) => el.clientHeight)
  const one = await high()
  const grown: number[] = []
  for (let i = 0; i < 6; i++) { await press(page, 'Enter', 'Shift'); await page.keyboard.type('x'); grown.push(Math.round((await high()) / one)) }
  await check('6. Shift Enter makes lines, five at most', async () => grown, [2, 3, 4, 5, 5, 5])
  await check('6. and sends nothing', async () => (await board.chat()).length, 0)
  await page.evaluate((field) => void document.querySelector(field)!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true })), FIELD)
  await check('6. Enter that ends a word in Japanese sends nothing', async () => (await board.chat()).length, 0)
  await leave(page)
  await page.click('[data-ask]')
  await check('1. Ask in the bar opens it', there(page, LINE), true)
  await page.click('[data-ask]')
  await check('12. Ask again closes it', there(page, LINE), false)
  for (const [name, code] of [['French', 'Period'], ['German', 'Digit7'], ['Czech', 'BracketLeft']] as const) {
    await blur(page)
    await layout(page, code, null)
    await check(`2. "/" with Shift, ${name}, opens it`, there(page, LINE), true)
    await leave(page)
  }
  await layout(page, 'Digit7', 'mod')
  await check('2. ⌘⇧7 does not open Agent', there(page, AGENT), false)
  await layout(page, 'Period', 'mod')
  await check('2. ⌘/ of a French keyboard opens Agent', there(page, AGENT), true)
  await page.locator(`${COLUMN} [role="tab"][id$="-trigger-settings"]`).click()
  await blur(page)
  await press(page, '/', MOD)
  await check('2. ⌘/ opens Agent', focus(page), await page.$eval(AGENT, (el) => el.getAttribute('aria-label')))
  await blur(page)
  await press(page, '.', MOD)
  await check('2. ⌘. hides everything', async () => !!(await box(page, '[data-editor-bar]')), false)
  await press(page, '/')
  await check('2. "/" brings it back, and opens the line', async () => [!!(await box(page, '[data-editor-bar]')), !!(await page.$(LINE))], [true, true])
  await leave(page)
  await page.focus(`${LAYERS} [role="tree"]`)
  await press(page, '/')
  await check('2. in the layers "/" is their search', focus(page), 'Search layers')
  await press(page, 'Escape')
  await blur(page)
  /* what the tag names */
  await press(page, 'Escape')
  await ask(page)
  await check('3. nothing picked: the page', tag(page), 'Page 1')
  await check('8. just above the bar', side(page), 'bar')
  await check('9. it covers nothing', covers(page), [])
  await page.keyboard.type('calmer')
  await press(page, 'Enter')
  await check('3. and the page is what the server has', async () => (await board.chat()).map((line) => line.context?.pages?.length ?? 0), [1])
  await blur(page)
  await press(page, 'a', MOD)
  await ask(page)
  await check('3. fifteen frames', tag(page), '12 of 15 frames')
  await page.keyboard.type('same grid')
  await press(page, 'Enter')
  await check('3. and twelve are what the server has', async () => (await board.chat()).at(-1)?.context?.frames?.length, 12)
  await page.close()
}

/* ---- stands ---- */
async function stands() {
  const page = await person('maya')
  const board = await canvas('Stands')
  await call(maya, 'PATCH', `/api/frames/${board.frames.Prices}`, { rotation: 30 })
  await open(page, board)
  const at = async () => (await box(page, LINE))!
  await unfold(page)
  await pick(page, 'Alpha')
  await page.waitForSelector('[data-element-size]')
  await ask(page)
  await check('3. an element: its name', tag(page), 'Alpha')
  await check('10. the size under it is hidden', there(page, '[data-element-size]'), false)
  await check('10. the small bar over it is hidden', () => page.$$eval('button', (all) => all.some((el) => el.textContent?.trim() === 'Ask AI')), false)
  await check('9. it covers nothing', covers(page), [])
  await check('8. 440px wide', async () => { const { left, right } = await at(); return Math.round(right - left) }, 440)
  await page.click(`${LINE} [data-model-chip]`)
  await check('10. the model menu opens away from the thing', async () => { const [menu, line, where] = [await box(page, MENU), await at(), await side(page)()]; return !!menu && (where === 'under' ? menu.top >= line.bottom : menu.bottom <= line.top) }, true)
  await press(page, 'Escape')
  await check('11. Esc closes the menu first', async () => [await there(page, MENU)(), await there(page, LINE)()], [false, true])
  await press(page, 'Escape')
  await check('11. then the line; the canvas has the keyboard, the thing stays picked', async () => [await there(page, LINE)(), await focus(page)(), await there(page, '[data-element-size]')()], [false, 'canvas', true])
  /* follows, and does not shake */
  await pick(page, 'Cards')
  await ask(page)
  /* the first of the frames from the left */
  const cards = () => page.$$eval('[data-frame-surface]', (all) => all.map((el) => { const { left, top, right, bottom } = el.getBoundingClientRect(); return { left, top, right, bottom } }).sort((a, b) => a.left - b.left)[0]!)
  const beside = async () => { const [line, thing, where] = [await at(), await cards(), await side(page)()]; return [where, Math.round(line.left - thing.left), Math.round(where === 'above' ? thing.top - line.bottom : line.top - thing.bottom)] }
  await check('8. under a frame: on its left edge, 12px away', beside, ['under', 0, 12])
  await page.mouse.move(1000, 700)
  await page.mouse.wheel({ deltaX: 20, deltaY: 30 })
  await wait(300)
  await check('9. it follows the thing as one pans', beside, ['under', 0, 12])
  await page.keyboard.down(MOD); await page.mouse.wheel({ deltaY: 60 }); await page.keyboard.up(MOD)
  await wait(500)
  await check('9. and as one zooms: whole, and over nothing', covers(page), [])
  for (let i = 0; i < 12; i++) { await page.mouse.wheel({ deltaY: 80 }); await wait(30) }
  await check('8. out of view: just above the bar', side(page), 'bar')
  await check('9. it covers nothing', covers(page), [])
  await leave(page)
  await press(page, '1', 'Shift')
  await wait(500)
  await pick(page, 'Prices')
  await ask(page)
  await check('9. a frame turned by 30 degrees: it covers nothing', covers(page), [])
  await leave(page)
  await page.setViewport({ width: 901, height: 900 })
  await wait(600)
  await pick(page, 'Cards')
  await ask(page)
  await check('9. at 901px, both columns open: it covers nothing', covers(page), [])
  await check('8. 12px from each column', async () => { const [line, left, right] = [await at(), (await box(page, LAYERS))!, (await box(page, COLUMN))!]; return [Math.round(line.left - left.right), Math.round(right.left - line.right)] }, [12, 12])
  await page.close()
}

/* ---- closes, keeps ---- */
async function closes() {
  const page = await person('maya')
  const board = await canvas('Closes')
  await open(page, board)
  await unfold(page)
  await pick(page, 'Bravo')
  await ask(page)
  await page.keyboard.type('shorter')
  await check('13. the element has an id at the first letter', async () => /data-doop-id="[a-z0-9]{6}"[^>]*>Bravo/.test(await board.html()), true)
  await page.mouse.move(1000, 700)
  const drag = async (button: 'left' | 'middle') => { await page.mouse.down({ button }); await page.mouse.move(980, 690, { steps: 3 }); await page.mouse.up({ button }); await page.mouse.move(1000, 700); await wait(150) }
  await drag('middle')
  await check('12. a pan with the middle button leaves it open', there(page, LINE), true)
  await blur(page)
  await page.keyboard.down('Space'); await drag('left'); await page.keyboard.up('Space')
  await check('12. so does the space bar', there(page, LINE), true)
  await press(page, 'h'); await drag('left')
  await check('12. and Hand', there(page, LINE), true)
  await press(page, 'v')
  await page.locator(row('Charlie')).click()
  await check('12. another pick in Layers closes it', there(page, LINE), false)
  await blur(page)
  await ask(page)
  await check('13. the other thing has no words', async () => [await tag(page)(), await words(page)()], ['Charlie', ''])
  await page.mouse.click(1000, 760)
  await wait(300)
  await check('12. a click on the empty canvas closes it, and lets go', async () => [await there(page, LINE)(), await there(page, '[data-element-size]')()], [false, false])
  /* what is before it moves */
  await board.put((await board.html()).replace(card('Alpha'), ''))
  await wait(600)
  await pick(page, 'Bravo')
  await ask(page)
  await check('13. its words come back, also after another moved', async () => [await tag(page)(), await words(page)()], ['Bravo', 'shorter'])
  await board.put((await board.html()).replace(/<p[^>]*>Bravo<\/p>/, ''))
  await check('19. deleted: the line says so', text(page, '[data-ask-beside-problem]'), 'This was deleted. Nothing is sent, and your words stay here.')
  await press(page, 'Enter')
  await wait(400)
  await check('19. and sends nothing', async () => (await board.chat()).length, 0)
  await leave(page)
  await pick(page, 'Charlie')
  await ask(page)
  await check('13. what has its place has no words', async () => [await tag(page)(), await words(page)()], ['Charlie', ''])
  await page.close()
}

/* ---- sends ---- */
async function sends() {
  const page = await person('maya')
  const board = await canvas('Sends')
  await open(page, board)
  /* from Agent first: it leaves a watch for the next frame, and words in its field */
  await press(page, '/', MOD)
  await page.type(AGENT, 'What is on this canvas?')
  await press(page, 'Enter')
  await check('15. Agent has asked', async () => (await board.chat()).length, 1)
  await page.waitForFunction((field) => !document.querySelector<HTMLTextAreaElement>(field)?.value, {}, AGENT)
  await page.type(AGENT, 'half a thought')
  await wait(2500)
  await pick(page, 'Cards')
  await ask(page)
  await page.keyboard.type('warmer')
  await press(page, 'Enter')
  await check('14. sent: it closes, and the canvas has the keyboard', async () => [await there(page, LINE)(), await focus(page)()], [false, 'canvas'])
  const still = await camera(page)
  await ask(page)
  await page.keyboard.type('and rounder')
  await page.click('[data-ask-beside-send]')
  await check('17. another at once, on the same thing, with Send', async () => (await board.chat()).map((line) => line.text), ['What is on this canvas?', 'warmer', 'and rounder'])
  await check('15. each starts a conversation, about its frame', async () => (await board.chat()).slice(1).map((line) => [line.threadId ?? null, line.context?.frames?.[0]?.name]), [[null, 'Cards'], [null, 'Cards']])
  await check('15. what is written in Agent stays', words(page, AGENT), 'half a thought')
  await board.add('Later', 6000)
  await page.waitForSelector(row('Later'))
  await wait(700)
  await check('16. a new frame: the camera does not move', () => camera(page), still)
  await page.locator(`${COLUMN} [data-ask-new]`).click()
  await check('15. Agent lists the conversation', () => page.$eval(COLUMN, (el) => /warmer/.test(el.textContent ?? '')), true)
  /* the server out of reach */
  await page.setRequestInterception(true)
  let cut = true
  page.on('request', (request) => {
    if (cut && request.method() === 'POST' && request.url().endsWith('/chat')) setTimeout(() => void request.abort(), 900)
    else void request.continue()
  })
  await pick(page, 'Prices')
  await ask(page)
  await page.keyboard.type('bolder')
  await press(page, 'Enter')
  await check('14. it says that it is sending', send(page), ['Sending…', true])
  await check('18. not sent: "Try again", its words and why', async () => [await send(page)(), await words(page)(), !!(await page.$('[data-ask-beside-problem]'))], [['Try again', false], 'bolder', true])
  await press(page, 'Enter')
  await press(page, 'Escape')
  await check('18. left before it failed: a notice', () => page.evaluate(() => document.body.innerText.includes('Your words are still there')), true)
  cut = false
  await ask(page)
  await check('18. and the words are there', async () => [await tag(page)(), await words(page)()], ['Prices', 'bolder'])
  await press(page, 'Enter')
  await check('18. again: sent once', async () => (await board.chat()).filter((line) => line.text === 'bolder').length, 1)
  await page.close()
}

/* ---- for the others ---- */
async function others() {
  const board = await canvas('Others')
  await call(maya, 'PATCH', `/api/canvases/${board.id}`, { linkAccess: 'comment' })
  const kim = await person('kim')
  await open(kim, board)
  await press(kim, '/')
  await wait(500)
  await check('20. a commenter: "/" opens the conversation, no line', async () => [await there(kim, LINE)(), await there(kim, `${COLUMN} [data-ask-line]`)()], [false, true])
  await kim.close()
  const phone = await person('maya', 900)
  await open(phone, board)
  await press(phone, '/')
  await wait(700)
  await check('21. 900px: "/" opens Ask in its sheet, no line', async () => [await there(phone, LINE)(), await there(phone, '[role="dialog"] [data-ask-field]')()], [false, true])
  await phone.close()
}

const parts = { opens, stands, closes, sends, others }
const only = process.env.ONLY?.split(',')
await Promise.all(
  Object.entries(parts).filter(([name]) => !only || only.includes(name)).map(([name, run]) =>
    run().catch((error) => { bad++; console.log(`NO  ${name} stopped: ${String(error).split('\n').slice(0, 3).join(' ')}`) })),
)
await browser.close()
console.log(bad ? `${bad} wrong` : 'all right')
process.exit(bad ? 1 : 0)
