set +e
mkdir -p trial-out
bun install --frozen-lockfile
export CHROME_PATH="${CHROME_PATH:-$(./node_modules/.bin/browsers install "chrome@$(cat .chrome-version)" --path "$HOME/.cache/doop-chrome" | sed 's/^[^ ]* //' | tail -1)}"
"$CHROME_PATH" --version

export DEMO_API_PORT=4498
export DEMO_WEB_PORT=4398

demarrer() {
  set -a
export DEMO_API_PORT=4498 DEMO_WEB_PORT=4398
node_modules/.bin/tsx scripts/seed-demo.ts > /tmp/dia94-demo.log 2>&1 &
DEMO_PID=$!
for i in $(seq 1 60); do grep -q 'demo ready' /tmp/dia94-demo.log && break; sleep 2; done; tail -1 /tmp/dia94-demo.log

  set +a
}
arreter() { pkill -f seed-demo; sleep 1; pkill -9 -f 'seed-demo|vite|server/index' ; sleep 1; }
cat > trial/1-write-the-script-and-run-it.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-94
cat > .playwright-mcp/DIA-94/check.mts <<'CHECK'
/* Throwaway. The tab Agent of the right column, on the demo: real pages, real keys, the real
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
/** A browser of its own: Maya's, somebody new, or somebody with no account. */
async function person(who: 'maya' | 'kim' | 'guest', width = 1440): Promise<Page> {
  const page = await (await browser.createBrowserContext()).newPage()
  page.setDefaultTimeout(15000)
  page.setDefaultNavigationTimeout(60000)
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  /* no microphone here: an ear that hears what `hear` tells it, in place of the browser's */
  await page.evaluateOnNewDocument(`
    class Ear { start() { window.ear = this; window.last = this } stop() { window.ear = null; this.onend?.() } abort() { window.ear = null } }
    window.SpeechRecognition = window.webkitSpeechRecognition = Ear`)
  await page.setViewport({ width, height: 900 })
  await page.goto(WEB)
  await page.evaluate(() => {
    localStorage.setItem('doop-locale', 'en')
    localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  })
  if (who === 'maya') await call(page, 'POST', '/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' })
  if (who === 'kim') await call(page, 'POST', '/api/auth/sign-up/email', { email: `kim${Date.now()}@fieldnote.example`, password: 'fieldnote-demo-only', name: 'Kim Reyes' })
  return page
}
async function open(page: Page, canvas = id) {
  await page.goto(`${WEB}/c/${canvas}`)
  await page.waitForSelector('[data-editor-bar]')
  await wait(1200)
}
const COLUMN = '[data-right-column]'
const FIELD = `${COLUMN} [data-ask-field] textarea`
const AGENT = ['Settings', 'Agent (open)']
const SETTINGS = ['Settings (open)', 'Agent']
const tab = (value: 'settings' | 'agent') => `${COLUMN} [role="tab"][id$="-trigger-${value}"]`
const row = (name: string) => `::-p-xpath(//*[starts-with(@role,"menuitem")][.//*[starts-with(.,"${name}")]])`
/** The two tabs one sees, or none. */
const tabs = (page: Page) => async () =>
  page.$$eval(`${COLUMN} [role="tablist"][aria-label="Right column"] [role="tab"]`, (all) =>
    all.filter((one) => one.checkVisibility()).map((one) => one.textContent + (one.getAttribute('aria-selected') === 'true' ? ' (open)' : '')),
  )
const press = async (page: Page, key: KeyInput, ...held: KeyInput[]) => {
  for (const one of held) await page.keyboard.down(one)
  await page.keyboard.press(key)
  for (const one of held) await page.keyboard.up(one)
  await wait(80)
}
const MOD: KeyInput = process.platform === 'darwin' ? 'Meta' : 'Control'
/** Empties the field: ⌘A sent this way selects nothing on a Mac. */
const empty = async (page: Page) => { await page.focus(FIELD); await page.$eval(FIELD, (el) => (el as HTMLTextAreaElement).select()); await press(page, 'Backspace') }
const blur = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement).blur())
const seen = (page: Page, selector: string) => async () => page.$$eval(selector, (all) => all.some((el) => el.checkVisibility()))
const there = (page: Page, selector: string) => async () => !!(await page.$(selector))
const onField = (page: Page) => async () => page.$eval(FIELD, (el) => el === document.activeElement)
const on = (page: Page) => page.evaluate(() => document.activeElement?.tagName)
const draft = (page: Page) => async () => page.$eval(FIELD, (el) => (el as HTMLTextAreaElement).value)
const chips = (page: Page) => async () => page.$$eval(`${COLUMN} [data-ask-field] [data-ask-chip]`, (all) => all.map((one) => (one.textContent ?? '').trim()))
const name = (page: Page) => async () => page.$eval(`${COLUMN} [data-ask-line] h2`, (el) => el.textContent)
const choose = async (page: Page, value: 'settings' | 'agent') => { await (await page.waitForSelector(tab(value)))!.click(); await wait(200) }
const kept = (page: Page) => page.evaluate(() => [localStorage.getItem('doop:right-tab'), localStorage.getItem('doop:right-column')])
const places = (page: Page) => page.$$eval('[data-frame-surface]', (all) => all.map((el) => { const { x, y, width } = el.getBoundingClientRect(); return [x, y, width].map(Math.round).join() }))
const fold = async (page: Page) => { await page.click('[data-right-toggle]'); await wait(200) }
/** What is on the screen when a door is used. */
const FROM: Record<string, (page: Page) => Promise<unknown>> = {
  'a folded column': async (page) => { if (await page.$(COLUMN)) await fold(page) },
  Settings: async (page) => { if (!(await page.$(COLUMN))) await fold(page); await choose(page, 'settings') },
}
const fromMore = async (page: Page, name: string) => {
  await (await page.waitForSelector('[data-editor-more]'))!.click()
  await wait(250)
  await (await page.waitForSelector(row(name)))!.click()
  await wait(250)
}
const palette = async (page: Page, words: string) => {
  await press(page, 'k', MOD)
  await page.waitForSelector('[cmdk-input]')
  await page.keyboard.type(words)
  await press(page, 'Enter')
  await page.waitForSelector('[cmdk-input]', { hidden: true })
}
/** A row with a tick in the View menu of the app. */
const viewItem = async (page: Page, name = 'Ask') => {
  await page.click('[data-canvas-title] [aria-haspopup="menu"]')
  await wait(250)
  await page.focus(row('View'))
  await page.keyboard.press('ArrowRight')
  await wait(250)
  return (await page.waitForSelector(`::-p-xpath(//*[@role="menuitemcheckbox"][starts-with(normalize-space(.),"${name}")])`))!
}
const tick = async (page: Page) => (await viewItem(page)).evaluate((el) => el.getAttribute('aria-checked'))
const closeMenus = async (page: Page) => { for (let i = 0; i < 3 && (await page.$('[role="menu"]')); i++) { await press(page, 'Escape'); await wait(200) } }
const listens = (page: Page) => page.evaluate(() => !!(window as any).ear)
const hear = (page: Page, words: string) =>
  page.evaluate((transcript) => (window as any).last.onresult({ resultIndex: 0, results: [Object.assign([{ transcript }], { isFinal: true })] }), words)
const square = (page: Page) => () =>
  page.$eval(tab('agent'), (el) => [el.querySelector('[data-slot="row-mark"]')?.getAttribute('data-who') ?? null, el.getAttribute('aria-label') ?? el.textContent])

const maya = await person('maya')
const id = ((await call(maya, 'GET', '/api/canvases')) as Any[]).find((c) => c.name.startsWith('Fieldnote — Web'))!.id as string

/* the owner's hand on who may open the canvas, on a page that nobody reloads */
const desk = await person('maya')

/* the parts stand side by side, each in a browser of its own */
async function editor() {
  /* 1: two tabs */
  await open(maya)
  await check('1. the first time', tabs(maya), SETTINGS)
  await check('17. the tabs of the left column', () => maya.$$eval('[data-layers-panel] [role="tablist"]:first-of-type > [role="tab"]', (l) => l.map((e) => e.textContent)), ['Layers', 'Assets'])
  await choose(maya, 'settings') // whichever tab is open the first time
  const before = await places(maya)
  const ground = async () => { await maya.screenshot(); await wait(150); return maya.screenshot({ encoding: 'base64', clip: { x: 320, y: 860, width: 30, height: 30 } }) }
  const without = await ground()
  await choose(maya, 'agent')
  await check('2. no dialog, and the middle of the page is the canvas', () =>
    maya.evaluate(() => [!!document.querySelector('[role="dialog"]'), [[720, 400], [720, 760], [420, 600]].every(([x, y]) => !!document.elementFromPoint(x!, y!)?.closest('.stage'))]), [false, true])
  await check('2. the ground has the same colour, no veil', async () => (await ground()) === without, true)
  await check('18. the canvas has not moved with the tab', () => places(maya), before)
  await open(maya)
  await check('1. after a reload, the tab used last', tabs(maya), AGENT)
  const other = (await call(maya, 'POST', '/api/canvases', { name: 'Another one' })).id as string
  await open(maya, other)
  await check('1. and on another canvas', tabs(maya), AGENT)
  await open(maya)

  /* 4: one line */
  await check('4. between the tabs and the thread', () =>
    maya.$eval(COLUMN, (panel) => {
      const from = panel.querySelector('[role="tablist"]')!.getBoundingClientRect().bottom
      const to = panel.querySelector('[data-ask-thread]')!.parentElement!.getBoundingClientRect().top
      return [...panel.querySelectorAll('button, h2, h3')].filter((el) => { const box = el.getBoundingClientRect(); return el.checkVisibility() && box.top >= from && box.bottom <= to }).map((el) => el.getAttribute('aria-label') || el.textContent)
    }), ['Runs', 'New thread'])
  await check('4. the yellow mark on Runs: a plan waits', () => maya.$$eval('[data-ask-runs] *', (l) => l.some((e) => getComputedStyle(e).backgroundColor === 'rgb(255, 255, 45)')), true)
  await check('7. the square and the name of the tab, Agent in view', square(maya), ['you', 'Agent, a run waits for an answer'])
  await check('7. its size, with its edge', () => maya.$eval(`${tab('agent')} [data-slot="row-mark"]`, (el) => { const b = el.getBoundingClientRect(); return [b.width, b.height, getComputedStyle(el).backgroundColor] }), [10, 10, 'rgb(255, 255, 45)'])
  await choose(maya, 'settings')
  await check('7. and with Settings in view', square(maya), ['you', 'Agent, a run waits for an answer'])

  /* 5 and 9: each door, from each state, twice */
  const VIEWS = [['Runs', 'runs'], ['Agent activity', 'activity'], ['Memory', 'memory'], ['Usage', 'usage'], ['Comments', 'comments']] as const
  for (const [from, put] of Object.entries(FROM)) {
    for (const [name, view] of VIEWS) {
      await put(maya)
      await fromMore(maya, name)
      await check(`9. ${name} in "…", from ${from}`, async () => [await tabs(maya)(), await seen(maya, `${COLUMN} [data-ask-view="${view}"]`)()], [AGENT, true])
      await maya.click(`${COLUMN} [data-ask-back]`)
      await check(`5. the way back from ${name}`, async () => [await seen(maya, FIELD)(), await seen(maya, `${COLUMN} [data-ask-view="${view}"]`)()], [true, false])
    }
    const doors: [string, () => Promise<unknown>][] = [
      ['9. Ask in the bar', () => maya.click('[data-ask]')],
      ['9. the palette', () => palette(maya, 'Ask the agent')],
      ['13. /', () => press(maya, '/')],
      ['13. ⌘/', () => press(maya, '/', MOD)],
    ]
    for (const [name, go] of doors) {
      await put(maya)
      await blur(maya)
      await go()
      await check(`${name}, from ${from}: the tab and the cursor in the field`, async () => [await tabs(maya)(), await onField(maya)()], [AGENT, true])
      await blur(maya)
    }
    await put(maya)
    await maya.click('[data-head-comments]')
    await check(`9. the comments button of the head, from ${from}`, async () => [await tabs(maya)(), await seen(maya, `${COLUMN} [data-ask-view="comments"]`)()], [AGENT, true])
    await maya.click('[data-head-comments]')
    await check('9. twice, it closes nothing', tabs(maya), AGENT)
    await maya.click(`${COLUMN} [data-ask-back]`)

    await put(maya)
    await (await maya.waitForSelector('[data-run-card] ::-p-text(Review)'))!.click()
    await check(`9. a card above the bar opens its plan, from ${from}`, async () => [await tabs(maya)(), await seen(maya, `${COLUMN} [data-ask-plan]`)(), await there(maya, '[data-run-card]')()], [AGENT, true, false])

    await put(maya)
    await check(`11. Ask in the View menu is not ticked, from ${from}`, () => tick(maya), 'false')
    await closeMenus(maya)
    await (await viewItem(maya)).click()
    await check(`9. Ask in the View menu, from ${from}`, tabs(maya), AGENT)
    await check('11. ticked while in view', () => tick(maya), 'true')
    await closeMenus(maya)
    await (await viewItem(maya)).click()
    await check('11. chosen again: Settings', tabs(maya), SETTINGS)

    await put(maya)
    await maya.click('[data-talk]')
    await check(`9. Talk, from ${from}: the tab, then it listens`, async () => [await tabs(maya)(), await listens(maya)], [AGENT, true])
    await hear(maya, 'heard')
    await (from === 'Settings' ? choose(maya, 'settings') : fold(maya))
    await check(`8. it stops with ${from === 'Settings' ? 'the other tab' : 'the folded column'}`, () => listens(maya), false)
    if (from !== 'Settings') await fold(maya)
    await choose(maya, 'agent')
    await check('8. what was heard stays in the field', async () => (await draft(maya)()).includes('heard'), true)
    await empty(maya)
    await blur(maya)
  }
  await maya.click('[data-talk]')
  await blur(maya)
  await press(maya, '.', MOD)
  await check('8. it stops with ⌘.', () => listens(maya), false)
  await press(maya, '.', MOD)
  await maya.click('[data-ask]')
  await maya.click('[data-ask]')
  await check('9. Ask in the bar twice closes nothing', tabs(maya), AGENT)
  for (const [name, go] of [['/', () => press(maya, '/')], ['⌘/', () => press(maya, '/', MOD)], ['the palette', () => palette(maya, 'Ask the agent')]] as [string, () => Promise<unknown>][]) {
    await blur(maya)
    await press(maya, '.', MOD)
    const hidden = await tabs(maya)()
    await go()
    await check(`9. ${name} with the interface hidden (${hidden.length} tabs in view)`, tabs(maya), AGENT)
  }
  await blur(maya)
  await check('11. the row of L in the View menu', async () => !!(await viewItem(maya, 'Layers, assets')), true)
  await closeMenus(maya)
  await fromMore(maya, 'Runs')
  await (await maya.waitForSelector('[data-run-row]'))!.click()
  await check('5. one run in the tab', seen(maya, `${COLUMN} [data-run-detail]`), true)
  await maya.click('[data-run-back]')
  await check('5. back to the runs', seen(maya, `${COLUMN} [data-run-row]`), true)
  await maya.click(`${COLUMN} [data-ask-back]`)
  await FROM.Settings!(maya)
  await (await maya.waitForSelector('::-p-xpath(//button[contains(.,"Memory suggestion")])'))!.click()
  await check('9. the suggestion of Memory', async () => [await tabs(maya)(), await seen(maya, `${COLUMN} [data-ask-view="memory"]`)()], [AGENT, true])
  await maya.click(`${COLUMN} [data-ask-back]`)

  /* 6: the field keeps what it holds */
  await empty(maya)
  await maya.keyboard.type('half a thought')
  await maya.$eval(`${COLUMN} [data-ask-field]`, async (field) => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 2, height: 2 })
    const blob = await new Promise<Blob>((done) => canvas.toBlob((b) => done(b!)))
    const dataTransfer = new DataTransfer()
    dataTransfer.items.add(new File([blob], 'mood.png', { type: 'image/png' }))
    const { x, y } = field.getBoundingClientRect()
    const drag = { bubbles: true, cancelable: true, dataTransfer, clientX: x + 20, clientY: y - 80 }
    const target = document.elementFromPoint(x + 20, y - 80)!
    target.dispatchEvent(new DragEvent('dragover', drag))
    target.dispatchEvent(new DragEvent('drop', drag))
  })
  await check('6. an image let go over the tab', seen(maya, `${COLUMN} [data-ask-field] img`), true)
  const model = await maya.$eval(`${COLUMN} [data-model-chip]`, (el) => el.textContent)
  const holds = async () => [await draft(maya)(), await seen(maya, `${COLUMN} [data-ask-field] img`)(), await maya.$eval(`${COLUMN} [data-model-chip]`, (el) => el.textContent)]
  await choose(maya, 'settings')
  await choose(maya, 'agent')
  await check('6. words, image and model behind Settings', holds, ['half a thought', true, model])
  await fold(maya)
  await check('18. the canvas has not moved with the folded column', () => places(maya), before)
  await fold(maya)
  await check('6. and behind a folded column', holds, ['half a thought', true, model])
  await check('6. the field at the foot of the column', () => maya.$eval(`${COLUMN} [data-ask-field]`, (el) => innerHeight - el.getBoundingClientRect().bottom < 16), true)
  await maya.setViewport({ width: 800, height: 900 })
  await wait(700)
  await check('19. across 900px, no sheet opens by itself', there(maya, `${COLUMN}, [role="dialog"] [data-ask-field]`), false)
  await maya.setViewport({ width: 1440, height: 900 })
  await wait(700)
  await check('6. and back, nothing is lost', holds, ['half a thought', true, model])
  await maya.reload()
  await maya.waitForSelector(FIELD)
  await wait(1200)

  /* 3, 12 and 14: what is picked, and the keys */
  const frames = async () => ((await call(maya, 'GET', `/api/canvases/${id}`)).frames as Any[]).map((f) => [f.id, f.x, f.y, f.html.length]).sort()
  await choose(maya, 'settings')
  await maya.click('[data-frame-title]')
  await check('3. picking with Settings in view changes no tab', tabs(maya), SETTINGS)
  await choose(maya, 'agent')
  const chip = await chips(maya)()
  await check(`3. the field names it (${chip})`, async () => (await chips(maya)()).length, 1)
  const saved = await frames()
  await maya.mouse.click(1280, 400)
  for (const key of ['Backspace', 'Delete', 'ArrowLeft', 'ArrowDown', 'PageUp', 'Home', 'End'] as KeyInput[]) await press(maya, key)
  for (const [name] of VIEWS) {
    await fromMore(maya, name)
    await maya.focus(`${COLUMN} [data-ask-back]`)
    for (const key of ['Backspace', 'Delete', 'ArrowLeft', 'ArrowDown', 'PageDown', 'Home', 'End'] as KeyInput[]) await press(maya, key)
    await maya.click(`${COLUMN} [data-ask-back]`)
  }
  await wait(1200)
  await check('14. the keys of six views moved and deleted nothing', frames, saved)
  await check('3. still picked', chips(maya), chip)
  await empty(maya)
  await maya.keyboard.type('@')
  await maya.waitForSelector('[data-ask-menu]')
  await press(maya, 'Escape')
  await check('14. Esc closes the menu of the field, and stays there', async () => [await there(maya, '[data-ask-menu]')(), await onField(maya)()], [false, true])
  await press(maya, 'Escape')
  await check('14. Esc again: the keyboard on the canvas, Agent open, still picked', async () => [await on(maya), await tabs(maya)(), await chips(maya)()], ['BODY', AGENT, chip])
  /* 14: what else opens from the tab closes alone, one layer for each Esc */
  const LAYER = ':is([role="dialog"], [role="alertdialog"], [role="menu"]):not([inert] *, [inert], [data-state="closed"])'
  const layers = () => maya.$$eval(LAYER, (all) => all.length)
  const at = () => maya.evaluate((layer) => {
    const el = document.activeElement!
    if (el === document.body) return 'the canvas'
    if (el.closest('[data-model-list]')) return 'the models'
    if (el.closest('[data-model-menu]')) return 'the menu'
    if (el.matches('[data-model-chip]')) return 'its button'
    return el.closest(layer) ? 'a layer' : el.closest('[data-right-column]') ? 'the tab' : 'elsewhere'
  }, LAYER)
  const picked = () => there(maya, '[data-layers-panel] [role="treeitem"][aria-selected="true"]')()
  await maya.click('[data-model-chip]')
  await maya.waitForSelector('[data-model-menu]')
  await maya.click('[data-provider] [data-cell="main"]')
  await check('14. the menu of the model and its second panel', async () => [await layers(), await at(), await picked()], [2, 'the models', true])
  for (const [n, what, open, keyboard] of [[1, 'the second panel', 1, 'the menu'], [2, 'the menu', 0, 'its button'], [3, 'nothing more', 0, 'the canvas']] as const) {
    await press(maya, 'Escape')
    await check(`14. Esc ${n} closes ${what}; still picked`, async () => [await layers(), await at(), await picked(), await chips(maya)()], [open, keyboard, true, chip])
  }
  const compare = async () => { await maya.click('[data-model-chip]'); await (await maya.waitForSelector('[data-model-menu] ::-p-text(Compare two models)'))!.click() }
  const OPENS: [string, () => Promise<unknown>][] = [
    ['"Compare two models"', compare],
    ['the agents of the runs', async () => { await fromMore(maya, 'Runs'); await maya.click('[data-run-agent]') }],
    ['the menu of a comment', async () => { await fromMore(maya, 'Comments'); await maya.click(`${COLUMN} [data-ask-view="comments"] [role="button"][title]`, { button: 'right' }) }],
    ['a skill of Memory', async () => { await fromMore(maya, 'Memory'); await (await maya.waitForSelector(`${COLUMN} ::-p-text(/onboarding-flow)`))!.click() }],
    ['a run of Usage', async () => { await fromMore(maya, 'Usage'); await (await maya.waitForSelector(`${COLUMN} [title="Open the run"]`))!.click() }],
  ]
  for (const [what, go] of OPENS) {
    await go()
    await check(`14. ${what} opens, and has the keyboard`, async () => [await layers(), await at(), await picked()], [1, 'a layer', true])
    await press(maya, 'Escape')
    await check(`14. Esc closes ${what} alone; still picked`, async () => [await layers(), await picked(), await tabs(maya)()], [0, true, AGENT])
    if (await maya.$(`${COLUMN} [data-ask-back]`)) await maya.click(`${COLUMN} [data-ask-back]`)
  }
  await blur(maya)
  await press(maya, 'Escape')
  await check('3. Esc on the canvas lets go, and leaves the tab', async () => [await chips(maya)(), await tabs(maya)()], [[], AGENT])
  await maya.click('[data-frame-title]')
  await check('3. picking with Agent in view leaves the tab', async () => [await chips(maya)(), await tabs(maya)()], [chip, AGENT])
  await maya.click('[data-layers-panel] [data-page-id] > [aria-current="page"]')
  await check('12. a click on the name of the page lets go, and leaves the tab', async () => [await chips(maya)(), await tabs(maya)()], [[], AGENT])
  for (const folded of [false, true]) {
    await maya.click('[data-frame-title]')
    await choose(maya, 'agent')
    if (folded) await fold(maya)
    await fromMore(maya, 'Page settings')
    await check(`12. "Page settings", Agent ${folded ? 'folded' : 'in view'}`, async () => [await tabs(maya)(), await maya.$eval(COLUMN, (el) => el.getAttribute('data-right-column'))], [SETTINGS, 'page'])
  }
  await maya.focus('[data-layers-panel] [role="tree"]')
  await press(maya, '/')
  await check('13. / in the list of layers opens its search', async () => [await maya.evaluate(() => document.activeElement?.getAttribute('aria-label')), await tabs(maya)()], ['Search layers', SETTINGS])
  await press(maya, 'Escape')

  /* 10: Adapt, on a block that the search adds */
  await blur(maya)
  await maya.click('[data-frame-title]')
  await press(maya, 'f', MOD)
  await wait(700)
  await maya.keyboard.type('button')
  await wait(1500)
  await press(maya, 'Enter')
  const adapt = await maya.waitForSelector('.world ::-p-xpath(//button[.="Adapt"])', { timeout: 15000 }).catch(() => null)
  await check('10. the search added a block', async () => !!adapt, true)
  if (adapt) {
    /* the search stays open for a second block: the box waits behind it */
    await maya.click('button[aria-label="Close find"]')
    await wait(600)
    await adapt.click()
    await check('10. Adapt opens the tab on the line it sent', async () => [await tabs(maya)(), (await maya.$eval(`${COLUMN} [data-ask-thread]`, (el) => el.textContent))!.includes('Adapt')], [AGENT, true])
    await check('10. no notice says where it went', () => maya.evaluate(() => /went to Ask|sent to Ask/i.test(document.body.innerText)), false)
    await check('10. and the answer comes there', () => maya.$$eval(`${COLUMN} [data-ask-thread] [data-ask-state]`, (l) => ['done', 'needs_input', 'needs_review'].includes(l.at(-1)?.getAttribute('data-ask-state') ?? '')), true)
  }
}
async function roles() {
  const cross = `${COLUMN} [data-column-close]`
  await call(desk, 'PATCH', `/api/canvases/${id}`, { linkAccess: 'comment' })
  const kim = await person('kim')
  const own = (await call(kim, 'POST', '/api/canvases', { name: 'Kim’s own' })).id as string
  await open(kim, own)
  await choose(kim, 'agent')
  const asEditor = await kept(kim)
  await open(kim)
  await check('15. a commenter whose browser keeps Agent open: closed on arrival, no button', async () => [await there(kim, COLUMN)(), await there(kim, '[data-right-toggle]')()], [false, false])
  const before = await places(kim)
  const doors: [string, () => Promise<unknown>, string][] = [
    ['the comments button of the head', () => kim.click('[data-head-comments]'), 'Comments'],
    ['Comments in their bar', async () => (await kim.waitForSelector('[data-editor-bar] ::-p-text(Comments)'))!.click(), 'Comments'],
    ['Comments in "…"', () => fromMore(kim, 'Comments'), 'Comments'],
    ['Runs in "…"', () => fromMore(kim, 'Runs'), 'Runs'],
    ['16. /', () => press(kim, '/'), 'Conversation'],
    ['16. ⌘/', () => press(kim, '/', MOD), 'Conversation'],
  ]
  for (const [door, go, title] of doors) {
    await blur(kim)
    await go()
    await check(`${/^\d/.test(door) ? '' : '15. '}${door}: a name, a cross, no tabs`, async () => [await name(kim)(), await there(kim, cross)(), await tabs(kim)()], [title, true, []])
    if (title === 'Conversation') await check(`${door}: the cursor in the field`, onField(kim), true)
    await check('18. the canvas has not moved', () => places(kim), before)
    await kim.click(cross)
    await check('15. the cross closes it, the keyboard on the canvas', async () => [await there(kim, COLUMN)(), await on(kim)], [false, 'BODY'])
  }
  await fromMore(kim, 'Runs')
  await (await kim.waitForSelector('[data-run-row]'))!.click()
  await check('15. one run, by its name', name(kim), 'Run')
  await kim.click('[data-run-back]')
  await check('15. back to the runs', name(kim), 'Runs')
  await kim.click(`${COLUMN} [data-ask-back]`)
  await check('15. back to the conversation', name(kim), 'Conversation')
  await blur(kim)
  await press(kim, '/')
  await kim.keyboard.type('Lovely green')
  await press(kim, 'Enter')
  await check('16. what they write goes to the room', async () => ((await call(desk, 'GET', `/api/canvases/${id}/chat`)) as Any[]).some((l) => l.text === 'Lovely green' && !l.forAgent), true)
  await press(kim, 'Escape')
  await check('14. Esc gives the canvas the keyboard and closes nothing', async () => [await on(kim), await there(kim, COLUMN)()], ['BODY', true])
  await (await viewItem(kim)).click()
  await check('11. Ask in the View menu, in view: it closes the column', there(kim, COLUMN), false)
  await kim.click('[data-head-comments]')
  await check('15. nothing of it is kept', () => kept(kim), asEditor)
  await open(kim)
  await check('15. closed again after a reload', there(kim, COLUMN), false)
  await open(kim, own)
  await check('1. on a canvas of their own, the tab they had', tabs(kim), AGENT)

  await call(desk, 'PATCH', `/api/canvases/${id}`, { linkAccess: 'view' })
  await open(kim)
  await check('15. somebody who can only look: closed on arrival', there(kim, COLUMN), false)
  await (await viewItem(kim)).click()
  await check('16. they read, with no field', async () => [await name(kim)(), await there(kim, '[data-ask-field]')(), await seen(kim, `${COLUMN} :is([data-ask-thread], [data-ask-recent])`)()], ['Conversation', false, true])
  const guest = await person('guest')
  await open(guest)
  await press(guest, '/')
  await press(guest, '/', MOD)
  await check('16. a guest has neither the conversation, nor the comments, nor a button', there(guest, `${COLUMN}, [data-ask-field], [data-head-comments], [data-right-toggle]`), false)
}
async function phones() {
  /* 19: a phone, and the last width with its layout */
  for (const width of [390, 900]) {
    const phone = await person('maya', width)
    await open(phone)
    await check(`19. ${width}px: closed on arrival`, there(phone, '[role="dialog"]'), false)
    await phone.click('[data-ask]')
    await check(`19. ${width}px: Ask is a sheet, with no tab`, async () => [await seen(phone, '[role="dialog"] [data-ask-field]')(), await there(phone, COLUMN)()], [true, false])
    await wait(600)
    await press(phone, 'Escape')
    await press(phone, 'Escape')
    await check(`19. ${width}px: Esc closes it`, there(phone, '[role="dialog"]'), false)
    await phone.close()
  }
}
/** A canvas of Maya's with one frame, for a part that changes it. */
async function own(page: Page, name: string) {
  const canvas = (await call(page, 'POST', '/api/canvases', { name })).id as string
  const html = '<body style="margin:0;font:16px sans-serif"><main style="padding:40px"><h1>Every interview</h1><p>Searchable by Monday.</p></main></body>'
  const frame = (await call(page, 'POST', `/api/canvases/${canvas}/frames`, { name: 'Hero', x: 0, y: 0, width: 800, height: 500, html })).id as string
  return { canvas, frame }
}
/* 9: the View menu of the desktop app. The page is told that it is in the shell, and gets from
   it what desktop/src-tauri/src/view_menu.rs sends: the event `view-command`, with `agents`. */
async function desktop() {
  const page = await person('maya')
  await page.evaluateOnNewDocument(() => {
    const told: Record<string, (event: { payload: unknown }) => void> = {}
    Object.assign(window, {
      __DOOP_DESKTOP__: '0.0.0', __DOOP_DESKTOP_PLATFORM__: 'macos', __DOOP_VIEW_MENU__: true, shell: { told, menu: null as unknown },
      __TAURI__: {
        event: { listen: (name: string, hear: (event: { payload: unknown }) => void) => { told[name] = hear; return Promise.resolve(() => {}) } },
        core: { invoke: (command: string, args: unknown) => { if (command === 'view_menu_state') (window as any).shell.menu = args; return Promise.resolve(null) } },
      },
    })
  })
  const { canvas } = await own(page, 'In the desktop app')
  await open(page, canvas)
  const send = async () => { await page.evaluate(() => (window as any).shell.told['view-command']({ payload: 'agents' })); await wait(250) }
  const ticked = () => page.evaluate(() => (window as any).shell.menu?.agents)
  const hide = async (page: Page) => { await FROM.Settings!(page); await blur(page); await press(page, '.', MOD); await page.waitForFunction((at) => !document.querySelector(at)?.checkVisibility(), {}, COLUMN) }
  for (const [from, put] of [...Object.entries(FROM), ['the interface hidden by ⌘.', hide]] as [string, (page: Page) => Promise<unknown>][]) {
    await put(page)
    await check(`11. desktop, not ticked, from ${from}`, ticked, false)
    await send()
    await check(`9. desktop, Ask in View, from ${from}: the tab, ticked`, async () => [await tabs(page)(), await ticked()], [AGENT, true])
    await send()
    await check('11. desktop, chosen again: Settings, no more ticked', async () => [await tabs(page)(), await ticked()], [SETTINGS, false])
  }
}
/* 9: "Saved to Memory". What one asks an agent in a comment is a decision once it is resolved */
async function memory() {
  const page = await person('maya')
  const { canvas, frame } = await own(page, 'What is settled')
  await call(page, 'POST', `/api/frames/${frame}/comments`, { text: 'About the title', x: 60, y: 60, snippet: '' })
  await open(page, canvas)
  await page.click('[data-head-comments]')
  await (await page.waitForSelector(`${COLUMN} [data-ask-view="comments"] input`))!.click()
  await page.keyboard.type('@diazo warmer titles, everywhere')
  await press(page, 'Enter')
  /* the list shows no reply of an open comment: the field that is empty again says that it went */
  await check('9. a comment asks @diazo', () => page.$eval(`${COLUMN} [data-ask-view="comments"] input`, (el) => (el as HTMLInputElement).value), '')
  await (await page.waitForSelector(`${COLUMN} [data-ask-view="comments"] ::-p-text(Resolve)`))!.click()
  await fold(page)
  const notice = await page.waitForSelector('[title="Open Memory"] ::-p-text(Saved to Memory)', { timeout: 20000 }).catch(() => null)
  await check('9. the notice "Saved to Memory" comes, the column folded', async () => [!!notice, await there(page, COLUMN)()], [true, false])
  await notice?.click()
  await check('9. a press on it opens Memory in the tab', async () => [await tabs(page)(), await seen(page, `${COLUMN} [data-ask-view="memory"]`)()], [AGENT, true])
  await open(page, canvas)
  await fromMore(page, 'Memory')
  await check('9. and the server has kept it, in its own words: a decision of Maya, after a reload', () => page.$eval(`${COLUMN} [data-ask-view="memory"]`, (el) => /Decisions.*Maya Lindqvist to Diazo/.test(el.textContent ?? '')), true)
}
/* 9: a card above the bar whose run was asked in no conversation: the one of the seed */
async function card() {
  const page = await person('maya')
  const TITLE = 'Add a monthly / yearly toggle above the pricing cards'
  await open(page)
  const run = () => page.evaluate(async (id, title) => {
    const runs = await (await fetch(`/api/canvases/${id}/runs`)).json()
    return runs.find((one: any) => one.title === title)
  }, id, TITLE)
  const row = (await run()) as Any
  await check('9. a run of the seed with no conversation', async () => [!!row, row?.threadId ?? null, row?.chatMessageId ?? null], [true, null, null])
  for (const [from, put] of Object.entries(FROM)) {
    await put(page)
    const review = await page.waitForSelector(`::-p-xpath(//*[@data-run-card][.//*[starts-with(.,"Add a monthly")]]//button[.="Review"])`).catch(() => null)
    await review?.click()
    await check(`9. its card above the bar, from ${from}: that run, in the tab`, async () => [!!review, await tabs(page)(), await page.$eval(`${COLUMN} [data-run-detail] h3`, (el) => el.textContent), await page.$eval(`${COLUMN} [data-run-id]`, (el) => el.textContent)], [true, AGENT, TITLE, row.id])
  }
}
/* 10: the same Adapt on a phone */
async function adaptOnPhone() {
  const page = await person('maya', 390)
  const { canvas } = await own(page, 'On a phone')
  await open(page, canvas)
  const middle = async (q: string) => {
    const at = (await (await page.waitForSelector(q))!.boundingBox())!
    return [at.x + at.width / 2, at.y + at.height / 2] as const
  }
  await wait(1500)
  const frame = await middle('[data-frame-surface]')
  await press(page, 'f', MOD)
  await page.waitForSelector('button[aria-label="Close find"]')
  await wait(700)
  await page.keyboard.type('button')
  /* the item of the library is dragged onto the frame: to pick a frame first opens its settings here */
  const item = '::-p-xpath(//*[starts-with(normalize-space(.), "cp.button") and not(*)])'
  await page.waitForSelector(item)
  await wait(1500) // its picture comes, and the row goes down
  const row = await middle(item)
  await page.mouse.move(...row)
  await page.mouse.down()
  await page.mouse.move(row[0] - 10, row[1] - 10, { steps: 3 })
  await page.mouse.move(...frame, { steps: 12 })
  await wait(400)
  await page.mouse.up()
  const button = await page.waitForSelector('::-p-xpath(//button[.="Adapt"])', { timeout: 15000 }).catch(() => null)
  await check('10. 390px: the block is added', async () => !!button, true)
  await page.click('button[aria-label="Close find"]')
  await wait(600)
  /* its box is past the right edge: slide the canvas, as with two fingers */
  await page.mouse.move(195, 620)
  for (let i = 0; i < 8 && ((await button?.boundingBox())?.x ?? 0) > 300; i++) { await page.mouse.wheel({ deltaX: 60 }); await wait(150) }
  /* the box stands at the corner of the frame until the block is measured, then goes beside it: press once it has
     held still for a second, and only if the button is what lies there */
  let at = (await button!.boundingBox())!
  for (let still = 0, i = 0; still < 5 && i < 50; i++) { await wait(200); const next = (await button!.boundingBox())!; still = next.x === at.x && next.y === at.y ? still + 1 : 0; at = next }
  await check('10. 390px: Adapt can be reached', async () => at.x > 0 && at.x + at.width < 390, true)
  await check('10. 390px: Adapt is what lies under the pointer', () => page.evaluate((x, y) => document.elementFromPoint(x, y)?.closest('button')?.textContent, at.x + at.width / 2, at.y + at.height / 2), 'Adapt')
  await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2)
  await check('10. 390px: the notice says that it went to Ask', () => page.evaluate(() => document.body.innerText.includes('Sent to Ask')), true)
  await wait(1500)
  await check('10. 390px: no sheet opens by itself, no column', there(page, `[role="dialog"], ${COLUMN}`), false)
  await check('10. 390px: the server has the line', async () => ((await call(page, 'GET', `/api/canvases/${canvas}/chat`)) as Any[]).some((l) => l.text.includes('Adapt')), true)
}
/* 7: cyan needs a canvas where nothing waits */
async function cyan() {
  const page = await person('maya')
  const calm = (await call(page, 'POST', '/api/canvases', { name: 'Nothing waits' })).id as string
  await open(page, calm)
  await check('7. no run, no square', square(page), [null, 'Agent'])
  await press(page, '/')
  await page.waitForSelector(FIELD)
  await page.keyboard.type('Make the pricing page calmer')
  /* listens in the page: the demo's agent starts when it can, and does not work for long */
  const seen = page.waitForFunction((q: string) => {
    const el = document.querySelector(q)
    const who = el?.querySelector('[data-slot="row-mark"]')?.getAttribute('data-who')
    return who === 'agent' && [who, el!.getAttribute('aria-label')]
  }, { polling: 'mutation', timeout: 30000 }, tab('agent')).then((h) => h.jsonValue(), () => null)
  await press(page, 'Enter')
  const cyanSeen = await seen
  await check('7. an agent at work', async () => cyanSeen, ['agent', 'Agent, one is at work'])
}
/* 14: Esc belongs to what is open over the canvas, press by press, with a frame picked, then an
   element. The wall comes by the answer of the server to "what is left": this browser gets
   "3 of 3 used" in its place, as nothing in the demo uses tasks up. The rest is the demo's own. */
async function escapes() {
  const page = await person('maya')
  await page.setRequestInterception(true)
  page.on('request', (request) =>
    void (new URL(request.url()).pathname === '/api/agent-allowance'
      ? request.respond({ contentType: 'application/json', body: JSON.stringify({ limit: 3, used: 3, byoModel: false }) })
      : request.continue()))
  const { canvas } = await own(page, 'Esc, one at a time')
  await open(page, canvas)
  if (!(await page.$(COLUMN))) await fold(page)
  await choose(page, 'agent')
  const LAYER = ':is([role="dialog"], [role="alertdialog"], [role="menu"]):not([inert] *, [inert], [data-state="closed"])'
  const MAIN = '[data-canvas-title] [aria-haspopup="menu"]'
  const LIST = '[data-slot="modal"] [data-provider]'
  /** What is open, where the keyboard is, what is picked. */
  const now = async () => [
    await page.$$eval(LAYER, (all, list) => all.map((el) => (el.querySelector(list) ? 'a list in ' : '') + (el.getAttribute('role') === 'menu' ? 'a menu' : 'a window')).join(), '[data-provider]'),
    await page.evaluate((layer, main) => {
      const el = document.activeElement!
      return el === document.body ? 'the canvas' : el.closest(layer) ? 'inside' : el.matches(main) ? 'its button' : 'elsewhere'
    }, LAYER, MAIN),
    await chips(page)(),
  ]
  const typed = async (words: string) => { await empty(page); await page.keyboard.type(words); await wait(300); await press(page, 'Enter'); await page.waitForSelector(LAYER) }
  const connect = () => typed('/Connect')
  const DOORS: [string, () => Promise<unknown>, [string, string][]][] = [
    ['/Connect', connect, [['a window', 'inside'], ['', 'the canvas']]],
    ['/Connect, then an agent', async () => { await connect(); await (await page.waitForSelector('[data-slot="modal"] ::-p-text(Cursor)'))!.click(); await page.waitForSelector('::-p-text(Connect Cursor)') }, [['a window', 'inside'], ['', 'the canvas']]],
    ['the wall, no task left', () => typed('Warmer'), [['a window', 'inside'], ['', 'the canvas']]],
    ['/Compare, a list open in it', async () => { await typed('/Compare'); await page.click('[data-slot="modal"] [role="group"] button'); await page.waitForSelector(LIST) }, [['a list in a window', 'inside'], ['a window', 'inside'], ['', 'the canvas']]],
    ['the main menu', () => page.click(MAIN), [['a menu', 'inside'], ['', 'its button']]],
  ]
  const PICKS: [string, string, () => Promise<unknown>][] = [
    ['a frame', 'Hero', () => page.click('[data-frame-title]')],
    ['an element', 'Every interview', async () => {
      /* ⌘ click picks it at once: a second click would edit its words, the keyboard in the frame */
      const box = (await (await page.waitForSelector('[data-frame-surface]'))!.boundingBox())!
      const scale = box.width / 800
      await page.keyboard.down(MOD)
      await page.mouse.click(box.x + 90 * scale, box.y + 78 * scale)
      await page.keyboard.up(MOD)
    }],
  ]
  for (const [what, chip, pick] of PICKS) {
    for (const [door, go, steps] of DOORS) {
      await empty(page)
      await blur(page)
      await pick()
      await check(`14. ${what} picked, for ${door}`, chips(page), [chip])
      await go()
      for (const [n, [open, keyboard]] of steps.entries()) {
        if (n) await press(page, 'Escape')
        await check(`14. ${what}, ${door}: ${n ? `Esc ${n}` : 'open'} (open, keyboard, picked)`, now, [open, keyboard, [chip]])
        await wait(400) // the window has left, and the next one hears
      }
      await press(page, 'Escape')
      await check(`14. ${what}, ${door}: Esc ${steps.length} lets go`, async () => (await now())[2], [])
    }
    await blur(page)
    await pick()
    await page.hover('[data-composer-send]')
    await page.waitForSelector('[role="tooltip"]')
    await check(`14. ${what}, the tip of Send, open`, async () => [await there(page, '[role="tooltip"]')(), ...(await now())], [true, '', 'the canvas', [chip]])
    await press(page, 'Escape')
    await check(`14. ${what}, the tip of Send: Esc closes it and lets go`, async () => [await there(page, '[role="tooltip"]')(), ...(await now())], [false, '', 'the canvas', []])
    await page.mouse.move(720, 800)
  }
}
/* Kim's part changes who may open the canvas, so it stands beside the others, which are Maya's */
await card() // before the others give the canvas newer runs
await Promise.all([editor(), roles(), phones(), cyan()])
/* these ask Diazo too: after the part that waits for the agent at work */
await Promise.all([desktop(), memory(), adaptOnPhone(), escapes()])

console.log(bad ? `${bad} wrong` : 'all right')
await browser.close()
process.exit(bad ? 1 : 0)
CHECK
node_modules/.bin/tsx .playwright-mcp/DIA-94/check.mts
FIN_DU_MORCEAU
echo "######## 4. Write the script and run it"
demarrer
( time timeout 1200 bash trial/1-write-the-script-and-run-it.sh ) 2>&1 | tee trial-out/1-write-the-script-and-run-it.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-write-the-script-and-run-it.log
arreter
cat > trial/2-the-fifteen-pictures.sh <<'FIN_DU_MORCEAU'
cat > .playwright-mcp/DIA-94/shots.mts <<'SHOTS'
/* Throwaway. The fifteen pictures of the pull request, on a fresh demo: five scenes at
   1440 in light, 1440 in dark and 1024 in light. Demo data only. */
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import puppeteer, { type Page } from 'puppeteer-core'
const WEB = `http://localhost:${process.env.DEMO_WEB_PORT}`
const OUT = process.env.OUT ?? fileURLToPath(new URL('./', import.meta.url))
mkdirSync(OUT, { recursive: true })
const b = await puppeteer.launch({ executablePath: process.env.CHROME_PATH, headless: true, args: ['--no-sandbox'] })
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control'
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const p = await b.newPage()
await p.evaluateOnNewDocument('globalThis.__name = (f) => f')
await p.goto(WEB)
const id = await p.evaluate(async () => {
  const init = { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' }) }
  await fetch('/api/auth/sign-in/email', init)
  localStorage.setItem('doop-locale', 'en')
  localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  return (await (await fetch('/api/canvases')).json()).find((c: { name: string }) => c.name.startsWith('Fieldnote — Web')).id
})
/* a page that was still drawing gives the picture before: take two */
const shot = async (p: Page, name: string) => { await p.screenshot(); await wait(150); await p.screenshot({ path: `${OUT}/${name}.png` as `${string}.png` }) }
async function open(p: Page, theme: string, width: number, tab = 'agent') {
  await p.setViewport({ width, height: 900 })
  await p.evaluate((theme, tab) => { localStorage.setItem('doop-theme', theme); localStorage.setItem('doop:right-tab', tab) }, theme, tab)
  await p.goto(`${WEB}/c/${id}`)
  await p.waitForSelector('[data-editor-bar]')
  /* nobody's pointer rests on the page */
  await p.mouse.move(width / 2, 895)
  await wait(1500)
}
/** The title of the Dashboard frame: it stands in the room between the two columns at both widths. */
async function pickTitle(p: Page) {
  const at = await p.evaluate(() => {
    const title = [...document.querySelectorAll('[data-frame-title]')].find((el) => el.textContent?.startsWith('Dashboard'))!
    const { left, bottom } = title.getBoundingClientRect()
    const frame = [...document.querySelectorAll('[data-frame-surface]')].map((el) => el.getBoundingClientRect()).find((box) => Math.abs(box.left - left) < 12 && box.top >= bottom - 12)!
    return { x: frame.left + frame.width * 0.22, y: frame.top + frame.height * 0.055 }
  })
  await p.keyboard.down(MOD)
  await p.mouse.click(at.x, at.y)
  await p.keyboard.up(MOD)
  await p.waitForSelector('[data-right-column="agent"] [data-ask-field] [data-ask-chip]')
  await p.mouse.move(640, 895)
  await wait(900)
}
const SIZES = [['light', 1440], ['dark', 1440], ['light', 1024]] as const
for (const [theme, width] of SIZES) {
  /* yesterday's plan is the open thread, and it waits for an answer */
  await open(p, theme, width)
  await shot(p, `plan-${width}-${theme}`)
  await p.click('[data-ask-new]')
  await p.waitForSelector('[data-ask-thread]', { hidden: true })
  await p.evaluate(() => (document.activeElement as HTMLElement).blur())
  await p.mouse.move(width / 2, 895)
  await wait(500)
  await shot(p, `empty-${width}-${theme}`)
  await open(p, theme, width, 'settings')
  await p.click('[data-frame-title]')
  await p.mouse.move(width / 2, 895)
  await wait(700)
  await shot(p, `settings-${width}-${theme}`)
}
/* what a commenter sees, in a browser of their own */
await p.evaluate((id) => fetch(`/api/canvases/${id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: '{"linkAccess":"comment"}' }), id)
const kim = await (await b.createBrowserContext()).newPage()
await kim.evaluateOnNewDocument('globalThis.__name = (f) => f')
await kim.goto(WEB)
await kim.evaluate(async () => {
  const body = JSON.stringify({ email: `kim${Date.now()}@fieldnote.example`, password: 'fieldnote-demo-only', name: 'Kim Reyes' })
  await fetch('/api/auth/sign-up/email', { method: 'POST', headers: { 'content-type': 'application/json' }, body })
  localStorage.setItem('doop-locale', 'en')
  localStorage.setItem('doop:onboarding', '{"dismissed":true}')
})
for (const [theme, width] of SIZES) {
  await open(kim, theme, width)
  await kim.click('[data-head-comments]')
  await kim.waitForSelector('[data-right-column] [data-column-close]')
  await kim.mouse.move(width / 2, 895)
  await wait(700)
  await shot(kim, `commenter-${width}-${theme}`)
}
/** Puts away the plan that waits, so that the square is cyan while the agent works. */
async function putAway() {
  await open(p, 'light', 1440)
  await p.click('[data-ask-plan="proposed"] ::-p-text(Cancel)')
  await p.waitForFunction(() => !document.querySelector('[data-agents="needs_input"]'), { timeout: 20000 })
}
for (const [theme, width] of SIZES) {
  await putAway()
  await open(p, theme, width)
  if (await p.$('[data-ask-thread]')) await p.click('[data-ask-new]')
  await pickTitle(p)
  await p.focus('[data-ask-field] textarea')
  await p.keyboard.type('Make this page calmer, with one call to action')
  await p.keyboard.press('Enter')
  await p.waitForSelector('[data-agents="running"]')
  await p.waitForSelector('[data-ask-thread] [data-ask-state="running"]')
  await wait(350)
  await p.screenshot({ path: `${OUT}/work-${width}-${theme}.png` as `${string}.png` })
  console.log(theme, width, await p.$$eval('[data-ask-thread] [data-ask-state]', (l) => l.map((e) => e.getAttribute('data-ask-state'))))
  /* it answers with a plan */
  await p.waitForSelector('[data-agents="needs_input"]', { timeout: 20000 })
}
await b.close()
console.log('fifteen pictures')
SHOTS
node_modules/.bin/tsx .playwright-mcp/DIA-94/shots.mts && ls .playwright-mcp/DIA-94/*.png
FIN_DU_MORCEAU
echo "######## 4b. The fifteen pictures"
demarrer
( time timeout 1200 bash trial/2-the-fifteen-pictures.sh ) 2>&1 | tee trial-out/2-the-fifteen-pictures.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/2-the-fifteen-pictures.log
arreter
cat > trial/3-900px-and-under-pixel-by-pixel.sh <<'FIN_DU_MORCEAU'
export BASE=${BASE:-aa515e0e}
rm -rf /tmp/dia94-before && mkdir -p /tmp/dia94-before && git archive "$BASE" | tar -x -C /tmp/dia94-before
ln -s "$PWD/node_modules" /tmp/dia94-before/node_modules
(cd /tmp/dia94-before && bun run build) > /tmp/dia94-before.log 2>&1; bun run build > /tmp/dia94-after.log 2>&1
cat > .playwright-mcp/DIA-94/phone.mts <<'PHONE'
/* Throwaway. Before and after at 900px and under, pixel by pixel, on the demo.
   BEFORE and AFTER are two builds (dist folders); WIDTH is one width. */
import { mkdirSync, writeFileSync } from 'node:fs'
import puppeteer, { type Page } from 'puppeteer-core'
import { preview } from 'vite'
const { BEFORE, AFTER, DEMO_API_PORT, DEMO_WEB_PORT, CHROME_PATH } = process.env
if (!BEFORE || !AFTER || !DEMO_API_PORT || !DEMO_WEB_PORT || !CHROME_PATH) throw new Error('set BEFORE, AFTER, DEMO_API_PORT, DEMO_WEB_PORT and CHROME_PATH')
const width = Number(process.env.WIDTH ?? 390)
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
const sheet = async (p: Page) => { await p.keyboard.press('l'); await p.waitForSelector('[role="dialog"] [data-layers-view]'); await wait(700) }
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
const STATES: Record<string, (p: Page) => Promise<unknown>> = {
  rest: async () => {},
  picked: (p) => p.click('[data-frame-title]'),
  layers: sheet,
  'layers, menu of views': async (p) => { await sheet(p); await p.click('[data-layers-view]') },
  Ask: ask,
  'Ask, a new thread': async (p) => { await ask(p); await p.click('[data-ask-new]') },
  'Ask, a menu of the field': async (p) => { await ask(p); await p.focus('[data-ask-field] textarea'); await p.keyboard.type('/') },
  'Ask, a frame picked': async (p) => { await p.click('[data-frame-title]'); await wait(800); await p.click('[role="dialog"] button[aria-label*="lose"]'); await wait(500); await ask(p) },
  'Ask closed again': async (p) => { await ask(p); await p.keyboard.press('Escape') },
  'one run': async (p) => { await more(5)(p); await p.waitForSelector('[data-run-row]'); await p.click('[data-run-row]') },
  runs: more(5),
  activity: more(4),
  memory: more(3),
  usage: more(2),
  comments: more(1),
  'the menu "…"': (p) => p.click('[data-editor-more]'),
  'the main menu, View': async (p) => { await p.click('[data-canvas-title] [aria-haspopup="menu"]'); await wait(400); await (await p.waitForSelector('::-p-xpath(//*[@role="menuitem"][.="View"])'))!.click() },
}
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
  await p.goto(`${url}/c/${id}`)
  await p.waitForSelector('[data-frame-title]')
  await wait(900)
  await act(p).catch(async (error) => { mkdirSync('/tmp/dia94-phone', { recursive: true }); await p.screenshot({ path: '/tmp/dia94-phone/lost.png' }); throw error })
  await wait(800)
  /* the picture is the one the screen holds: two the same in a row, or the last of twelve */
  let png = await p.screenshot({ encoding: 'base64' })
  for (let i = 0; i < 12; i++) { await wait(200); const next = await p.screenshot({ encoding: 'base64' }); const still = next === png; png = next; if (still) break }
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
/* one for nothing on each side: the first page of a fresh demo is slower than all the others,
   and the agent that filled it stays among the faces for a while: wait until it has left */
await shoot(before.url, 'light', (p) => p.waitForFunction(() => !document.querySelector('[data-slot="avatar"][data-who="agent"]'), { timeout: 240_000, polling: 500 }))
await shoot(after.url, 'light', async () => {})
let bad = 0
const only = process.env.ONLY?.split('|')
for (const [name, act] of Object.entries(STATES)) {
  if (only && !only.includes(name)) continue
  const theme = name === 'Ask' || name === 'runs' || name === 'layers' ? 'dark' : 'light'
  /* one at a time: two sessions on one canvas would show each other's face */
  const a = await shoot(before.url, theme, act)
  await wait(300)
  const b = await shoot(after.url, theme, act)
  await wait(300)
  const { count, box } = await compare(a, b)
  if (count) { bad++; const out = import.meta.dirname; writeFileSync(`${out}/NO-${width}-${name.replace(/\W+/g, '-')}-before.png`, a, 'base64'); writeFileSync(`${out}/NO-${width}-${name.replace(/\W+/g, '-')}-after.png`, b, 'base64') }
  console.log(`${count ? 'NO ' : 'ok '} ${width}px, ${name}, ${theme}: ${count} pixels differ${box ? ` in ${box}` : ''}`)
}
await browser.close(); await before.close(); await after.close()
process.exit(bad ? 1 : 0)
PHONE
for w in 900 390; do BEFORE=/tmp/dia94-before/dist AFTER=$PWD/dist WIDTH=$w node_modules/.bin/tsx .playwright-mcp/DIA-94/phone.mts; done
FIN_DU_MORCEAU
echo "######## 5. 900px and under, pixel by pixel"
demarrer
( time timeout 1200 bash trial/3-900px-and-under-pixel-by-pixel.sh ) 2>&1 | tee trial-out/3-900px-and-under-pixel-by-pixel.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/3-900px-and-under-pixel-by-pixel.log
arreter
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
