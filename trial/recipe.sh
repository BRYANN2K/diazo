set +e
mkdir -p trial-out
bun install --frozen-lockfile
export CHROME_PATH="${CHROME_PATH:-$(./node_modules/.bin/browsers install "chrome@$(cat .chrome-version)" --path "$HOME/.cache/doop-chrome" | sed 's/^[^ ]* //' | tail -1)}"
"$CHROME_PATH" --version

export DEMO_API_PORT=4496
export DEMO_WEB_PORT=4396

demarrer() {
  set -a
export DEMO_API_PORT=4496 DEMO_WEB_PORT=4396 DOOP_CUSTOM_PROVIDER_PRIVATE_HOSTS=true
node_modules/.bin/tsx scripts/seed-demo.ts > /tmp/dia96-demo.log 2>&1 &
DEMO_PID=$!
for i in $(seq 1 60); do grep -q 'demo ready' /tmp/dia96-demo.log && break; sleep 2; done; tail -1 /tmp/dia96-demo.log

  set +a
}
arreter() { pkill -f seed-demo; sleep 1; pkill -9 -f 'seed-demo|vite|server/index' ; sleep 1; }
cat > trial/1-write-the-script-and-run-it.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-96
cat > .playwright-mcp/DIA-96/setup.mts <<'SETUP'
/* Throwaway. What the check and the pictures share: people, canvases, and an agent that says
   what the script wants. Demo data only. */
import { existsSync } from 'node:fs'
import puppeteer, { type KeyInput, type Page } from 'puppeteer-core'
import { StubModel, type StubReply } from '../../tests/stubModel.ts'

export const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
export const API = `http://localhost:${process.env.DEMO_API_PORT ?? 4410}`
const CHROME = process.env.CHROME_PATH
if (!CHROME || !existsSync(CHROME)) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
export const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
export const model = await StubModel.start()
export const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
type Any = Record<string, any>

export const call = (page: Page, method: string, url: string, data?: object): Promise<Any> =>
  page.evaluate(
    async (m, u, d) => {
      const body = d ? { body: JSON.stringify(d) } : {}
      const res = await fetch(u, { method: m, headers: { 'content-type': 'application/json' }, ...body })
      if (!res.ok) throw new Error(`${m} ${u}: ${res.status} ${await res.text()}`)
      return res.json()
    },
    method, url, data)

/** Somebody new, in a browser of their own. */
export async function person(name: string): Promise<Page> {
  const page = await (await browser.createBrowserContext()).newPage()
  page.setDefaultTimeout(10_000)
  page.setDefaultNavigationTimeout(60_000)
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.goto(WEB)
  const email = `${name.split(' ')[0]!.toLowerCase()}${Date.now()}@fieldnote.example`
  await call(page, 'POST', '/api/auth/sign-up/email', { email, password: 'fieldnote-demo-only', name })
  return page
}

const CARD = (name: string, more: string) => `<div class="card"><b>${name}</b><span>${more}</span></div>`
const SCREEN = (title: string) => `<!doctype html><html><head><style>body{margin:0;font:15px/1.4 Geist,system-ui,sans-serif;background:#f7f4ea;color:#17211c}main{padding:28px 24px}h1{font-size:30px;line-height:1.1;margin:4px 0 20px}.card{display:flex;flex-direction:column;background:#fff;border-radius:12px;padding:14px 16px;margin:0 0 12px}.card span{color:#66705f;font-size:13px}</style></head><body><main><small>Fieldnote</small><h1>${title}</h1>${CARD('Team', '12 a month, 5 seats')}${CARD('Studio', '29 a month, 20 seats')}${CARD('Research', 'Talk to us')}</main></body></html>`

/** A canvas with two frames, and one answer of the agent to `ask`. */
export async function canvas(page: Page, name: string, ask: string, reply: StubReply): Promise<{ id: string; frames: string[] }> {
  const { id } = await call(page, 'POST', '/api/canvases', { name })
  const frames: string[] = []
  for (const [i, title] of ['Pricing', 'Plans'].entries())
    frames.push((await call(page, 'POST', `/api/canvases/${id}/frames`, { name: title, html: SCREEN(title), x: i * 380, y: 0, width: 330, height: 480 })).id)
  model.says(() => reply)
  await call(page, 'POST', `/api/canvases/${id}/chat`, { text: ask })
  for (let i = 0; i < 100; i++) {
    const { runs } = await call(page, 'GET', `/api/canvases/${id}/runs?limit=5`).then((got) => ({ runs: Array.isArray(got) ? got : got.runs }))
    if (runs[0] && !['queued', 'running'].includes(runs[0].state)) return { id, frames }
    await wait(150)
  }
  throw new Error(`the agent never answered on ${name}`)
}

export const PLAN: StubReply = {
  calls: [{ name: 'propose_plan', args: {
    summary: 'A pricing page that says the price first, and a table to compare.',
    screens: [
      { name: 'Pricing, yearly first', width: 1440, height: 900, outline: 'Three plans, the yearly price in big.', reuse: ['Button', 'Card'] },
      { name: 'Compare the plans', width: 1440, height: 900, outline: 'One row for each thing a plan holds.' },
    ],
    open_questions: ['Is the free plan still there?'],
  } }],
}
export const QUESTION: StubReply = {
  calls: [{ name: 'ask_in_chat', args: {
    question: 'Which price leads the page?',
    options: ['Monthly, with the yearly one under it', 'Yearly, with what one saves', 'Both, side by side'],
    suggested: 'Yearly, with what one saves',
    why: 'Three teams of four pay for the year.',
  } }],
}
export const LONG = 'Donaudampfschifffahrtselektrizitätenhauptbetriebswerkbauunterbeamtengesellschaft'
export const TABLE: StubReply = {
  text: `Here is what each plan holds. ${LONG}\n\n| Plan | A month | Seats | What it holds |\n| --- | ---: | ---: | --- |\n| Team | 12 | 5 | Canvases, comments and one library |\n| Studio | 29 | 20 | The same, and shared libraries for every team |\n\n\`\`\`ts\nexport const price = (plan: Plan, yearly: boolean) => (yearly ? plan.month * 10 : plan.month * 12)\n\`\`\``,
}

export interface Look { width: number; height?: number; locale?: 'en' | 'pt-BR'; theme?: 'light' | 'dark'; tab?: 'agent' | 'settings'; steps?: string }
/** The canvas in one window: the column is 320px, or 268 at 901px with Floating and the rulers. */
export async function visit(page: Page, id: string, { width, height = 900, locale = 'en', theme = 'light', tab = 'agent', steps = '{"dismissed":true}' }: Look) {
  await page.setViewport({ width, height })
  await page.evaluate((kept) => { for (const [key, value] of Object.entries(kept)) localStorage.setItem(key, value) }, {
    'doop-locale': locale, 'doop-theme': theme, 'doop:right-tab': tab, 'doop:right-column': 'open', 'doop:onboarding': steps,
    'doop:panel-layout': width === 901 ? 'floating' : 'docked', 'doop:rulers': width === 901 ? '1' : '0',
  })
  await page.goto(`${WEB}/c/${id}`)
  await page.waitForSelector('[data-frame-title]')
  await wait(900)
}
export const MOD: KeyInput = process.platform === 'darwin' ? 'Meta' : 'Control'
export const press = async (page: Page, key: KeyInput, ...held: KeyInput[]) => {
  for (const one of held) await page.keyboard.down(one)
  await page.keyboard.press(key)
  for (const one of held) await page.keyboard.up(one)
  await wait(150)
}
/** Maya's stand-in: somebody whose asks go to the model of this script. */
export async function owner(name = 'Ines Duarte'): Promise<Page> {
  const page = await person(name)
  await model.connect({ post: async (url: string, body: object) => { await call(page, 'POST', url, body); return { status: 200, text: async () => '' } } } as never, { name: 'Fieldnote model', models: ['fieldnote-large'] })
  return page
}
export async function stop() { await browser.close(); await model.stop() }
SETUP
cat > .playwright-mcp/DIA-96/check.mts <<'CHECK'
/* Throwaway. The tab Agent in its narrow column, "Getting started" and the cards, on the demo:
   real pages, real keys, the real server, a real outside agent over MCP. Demo data only. */
import { Client as McpClient } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import type { Page } from 'puppeteer-core'
import { cutWords } from '../../tests/cutWords.ts'
import { API, call, canvas, LONG, MOD, owner, person, PLAN, press, QUESTION, stop, TABLE, visit, wait } from './setup.mts'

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
const COLUMN = '[data-right-column]'
const FIRST = `${COLUMN} [data-getting-started]`
const CARD = '[data-run-card]'
const tab = (value: string) => `${COLUMN} [role="tab"][id$="-trigger-${value}"]`
const seen = (page: Page, selector: string) => async () => page.$$eval(selector, (all) => all.some((el) => el.checkVisibility({ visibilityProperty: true })))
const choose = async (page: Page, value: string) => { await page.locator(tab(value)).click(); await wait(250) }
const ASKS = { plan: 'Plan the pricing page', question: 'Make the pricing page lead with one price', table: 'Compare the plans in a table' }
/* names, which may end in "…"; "Page 1" is the page's own name, at the head of the left column */
const TYPED = ['Page 1', 'Ines Duarte', 'Leo Brandt', 'Pricing review', 'Plan of the page', 'The table', 'Fieldnote model', 'fieldnote-large', 'Pricing', 'Plans', LONG, ...Object.values(ASKS), 'Which price leads the page?', 'Is the yearly price in big enough?']

/** The column is as wide as it should be, no word of ours is cut, nothing leaves the window,
 *  and nothing that scrolls down moves sideways as well. */
const reads = (page: Page) => async () => {
  const sideways = await page.$eval(COLUMN, (column) =>
    [column, ...column.querySelectorAll('*')]
      .filter((el) => el === column || (/auto|scroll/.test(getComputedStyle(el).overflowY) && el.localName !== 'textarea'))
      .filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => `${el.localName} moves sideways`))
  const width = await page.$eval(COLUMN, (el) => el.getBoundingClientRect().width)
  return [width, ...sideways, ...(await cutWords(page, TYPED))]
}
const WINDOWS = [[1440, 320], [901, 268]] as const
const LOCALES = ['en', 'pt-BR'] as const
const DOORS = { runs: ['Runs', 'Execuções'], activity: ['Agent activity', 'Atividade dos agentes'], comments: ['Comments', 'Comentários'], memory: ['Memory', 'Memória'], usage: ['Usage', 'Uso'] } as const
async function door(page: Page, view: keyof typeof DOORS, locale: 'en' | 'pt-BR') {
  await page.locator('[data-editor-more]').click()
  await page.locator(`::-p-xpath(//*[@data-editor-menu]//*[starts-with(@role,"menuitem")][starts-with(normalize-space(.),"${DOORS[view][locale === 'en' ? 0 : 1]}")])`).click()
  await page.waitForSelector('[data-editor-menu]', { hidden: true })
  await wait(400)
}

const ines = await owner()
const P = await canvas(ines, 'Plan of the page', ASKS.plan, PLAN)
const Q = await canvas(ines, 'Pricing review', ASKS.question, QUESTION)
const T = await canvas(ines, 'The table', ASKS.table, TABLE)
const page1 = (await call(ines, 'GET', `/api/canvases/${Q.id}`)).pages[0].id
await call(ines, 'POST', `/api/canvases/${Q.id}/comments`, { pageId: page1, x: 10, y: 10, text: 'Is the yearly price in big enough?' })

/* 1. everything in the tab, at 320 and 268px, in both languages */
for (const locale of LOCALES)
  for (const [width, column] of WINDOWS) {
    const at = `1. ${column}px, ${locale}`
    await visit(ines, P.id, { width, locale })
    await ines.waitForSelector(`${COLUMN} [data-ask-plan="proposed"]`)
    await check(`${at}, a plan`, reads(ines), [column])
    await visit(ines, T.id, { width, locale })
    await ines.waitForSelector(`${COLUMN} [data-ask-box]`)
    await check(`${at}, a table, a block of code and a long word`, reads(ines), [column])
    await visit(ines, Q.id, { width, locale })
    await ines.waitForSelector(`${COLUMN} [data-run-option]`)
    await check(`${at}, a question with choices`, reads(ines), [column])
    await ines.locator(`${COLUMN} [data-model-chip]`).click()
    await ines.waitForSelector('[data-model-menu]')
    await wait(400)
    await check(`${at}, the menu of the model`, reads(ines), [column])
    await press(ines, 'Escape')
    for (const view of Object.keys(DOORS) as (keyof typeof DOORS)[]) {
      await door(ines, view, locale)
      await check(`${at}, ${view}`, reads(ines), [column])
      if (view !== 'runs') continue
      await ines.locator(`${COLUMN} [data-run-row]`).click()
      await ines.waitForSelector(`${COLUMN} [data-run-detail]`)
      await wait(400)
      await check(`${at}, one run`, reads(ines), [column])
    }
  }
await visit(ines, T.id, { width: 901 })
const place = async () => (await call(ines, 'GET', `/api/canvases/${T.id}`)).frames.map((f: { x: number }) => f.x)
const before = await place()
await ines.click('[data-frame-title]')
for (const name of ['Table', 'Block of code']) {
  const box = `${COLUMN} [data-ask-box][aria-label="${name}"]`
  await ines.focus(box)
  await press(ines, 'ArrowRight')
  await press(ines, 'ArrowRight')
  await check(`1. the arrows move "${name}" in its box`, () => ines.$eval(box, (el) => el.scrollLeft > 0), true)
}
await check('1. and not the frame that is picked, on the server', place, before)

/* 2. somebody who can only comment, or read */
const leo = await person('Leo Brandt')
for (const linkAccess of ['comment', 'view'] as const) {
  await call(ines, 'PATCH', `/api/canvases/${Q.id}`, { linkAccess })
  for (const locale of LOCALES)
    for (const [width, column] of WINDOWS) {
      await visit(leo, Q.id, { width, locale })
      for (const view of ['comments', 'runs'] as const) {
        await door(leo, view, locale)
        await check(`2. "${linkAccess}", ${column}px, ${locale}, ${view}`, reads(leo), [column])
      }
      await leo.locator(`${COLUMN} [data-ask-back]`).click()
      await leo.waitForSelector(`${COLUMN} [data-ask-thread], ${COLUMN} [data-ask-recent]`)
      if (await leo.$(`${COLUMN} [data-ask-recent]`)) await leo.locator(`${COLUMN} [data-ask-recent]`).click()
      await wait(300)
      await check(`2. "${linkAccess}", ${column}px, ${locale}, the conversation`, reads(leo), [column])
    }
}
await check('3. no "Getting started" for somebody who cannot edit', async () => leo.evaluate(() => document.body.innerText.includes('Primeiros passos')), false)

/* 3 and 4. "Getting started" */
const words = () => ines.$eval(FIRST, (el) => (el as HTMLElement).innerText)
const ticked = async () => ines.$$eval(`${FIRST} span`, (all) => all.filter((el) => /^(Connect your own agent|Give it a task)$/.test(el.textContent!)).map((el) => getComputedStyle(el).textDecorationLine === 'line-through'))
await visit(ines, T.id, { width: 1440, tab: 'settings', steps: '{}' })
await check('3. it is in the settings of the page, right under its name', async () => {
  const [card, name, column] = await Promise.all([FIRST, '[data-page-frames]', COLUMN].map((s) => ines.$eval(s, (el) => { const { left, right, top, bottom } = el.getBoundingClientRect(); return { left, right, top, bottom } })))
  return [card!.left >= column!.left && card!.right <= column!.right, card!.top - name!.bottom < 24]
}, [true, true])
await check('4. with the left column open', seen(ines, '[data-layers-panel]'), true)
await press(ines, 'l')
await check('4. closed', seen(ines, '[data-layers-panel]'), false)
await check('4. and it is still there, once', () => ines.evaluate(() => document.body.innerText.split('Getting started').length - 1), 1)
await ines.locator(`${FIRST} ::-p-xpath(.//button[.="Connect AI"])`).click()
await ines.waitForSelector('[role="dialog"]')
await check('3. Connect AI opens its window', seen(ines, '[role="dialog"]'), true)
await press(ines, 'Escape')
await ines.waitForSelector('[role="dialog"]', { hidden: true })
await check('3. nothing is ticked yet', ticked, [false, false])
await choose(ines, 'agent')
const { secret } = await call(ines, 'POST', '/api/agent-keys', { name: 'Outside agent' })
const agent = new McpClient({ name: 'dia-96', version: '1.0.0' })
await agent.connect(new StreamableHTTPClientTransport(new URL('/mcp', API), { requestInit: { headers: { Authorization: `Bearer ${secret}` } } }))
const status = (text: string) => agent.callTool({ name: 'set_status', arguments: { agent_name: 'Claude Code', canvas_id: T.id, status: text } })
await status('Drawing the pricing page')
await wait(600)
await status('')
await choose(ines, 'settings')
await check('3. an agent worked while Agent was in view: both are ticked', ticked, [true, true])
await check('3. it says so', async () => (await words()).includes("That's the loop"), true)
await ines.locator(`${FIRST} ::-p-xpath(.//button[.="Got it"])`).click()
await check('3. "Got it" puts it away', seen(ines, FIRST), false)
await check('3. and the keyboard is in the settings', () => ines.evaluate(() => !!document.activeElement?.closest('[data-right-panel]')), true)
await ines.reload()
await ines.waitForSelector('[data-page-frames]')
await wait(600)
await check('3. it does not come back', seen(ines, FIRST), false)

/* 5. the cards above the bar: a run of this canvas waits for an answer */
await visit(ines, Q.id, { width: 1440, tab: 'settings' })
await check('5. Settings: the card shows', seen(ines, CARD), true)
await choose(ines, 'agent')
await check('5. Agent: no card', seen(ines, CARD), false)
await door(ines, 'memory', 'en')
await check('5. Agent, on Memory: no card, and the tab says that a run waits', async () => [await seen(ines, CARD)(), await ines.$eval(tab('agent'), (el) => el.getAttribute('aria-label'))], [false, 'Agent, a run waits for an answer'])
await ines.locator('[data-right-toggle]').click()
await check('5. folded: the card shows', seen(ines, CARD), true)
await ines.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
await press(ines, '.', MOD)
await check('5. everything hidden: no card', seen(ines, CARD), false)
await press(ines, '.', MOD)
await check('5. everything back: the card', seen(ines, CARD), true)
await press(ines, 'm')
await check('5. with Mark on: no card', seen(ines, CARD), false)
await press(ines, 'v')
await check('5. with Mark put away: the card', seen(ines, CARD), true)
await door(leo, 'comments', 'pt-BR').catch(() => {})
await check('5. a commenter or a reader, on their column: no card', seen(leo, CARD), false)

/* 6. a phone */
/* a canvas where no outside agent worked */
await visit(ines, P.id, { width: 390, height: 844, steps: '{}' })
const button = (await ines.waitForSelector('::-p-xpath(//button[starts-with(normalize-space(.),"Getting started")])'))!
const box = (await button.boundingBox())!
await check('6. 390px: the button at the top left', async () => [box.x, box.y, await button.evaluate((el) => el.textContent)], [12, 12, ' Getting started0/2'])
/* with the keyboard: the island with the name of the canvas lies over it, as before */
await button.focus()
await press(ines, 'Enter')
await check('6. and its sheet', async () => ines.$eval('[role="dialog"]', (el) => el.textContent!.includes('Dismiss checklist')), true)

await agent.close()
await stop()
console.log(bad ? `${bad} NO` : 'all right')
process.exit(bad ? 1 : 0)
CHECK
node_modules/.bin/tsx .playwright-mcp/DIA-96/check.mts
FIN_DU_MORCEAU
echo "######## 4. Write the script and run it"
demarrer
( time timeout 1200 bash trial/1-write-the-script-and-run-it.sh ) 2>&1 | tee trial-out/1-write-the-script-and-run-it.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-write-the-script-and-run-it.log
arreter
cat > trial/2-the-twelve-pictures.sh <<'FIN_DU_MORCEAU'
cat > .playwright-mcp/DIA-96/shots.mts <<'SHOTS'
/* Throwaway. The twelve pictures of the pull request, on a fresh demo. The right of the window:
   a piece of the canvas, then the column, always the same way. */
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { canvas, owner, PLAN, QUESTION, stop, visit, wait } from './setup.mts'
const OUT = fileURLToPath(new URL('./pictures/', import.meta.url))
mkdirSync(OUT, { recursive: true })
const page = await owner()
const id = { plan: (await canvas(page, 'Plan of the page', 'Plan the pricing page', PLAN)).id, question: (await canvas(page, 'Pricing review', 'Make the pricing page lead with one price', QUESTION)).id }
const READY = { plan: '[data-ask-plan="proposed"]', question: '[data-run-option]' }
const HEIGHT = 1000
async function shoot(name: string, width: number) {
  await page.mouse.move(width / 2, 100)
  await wait(500)
  await page.screenshot({ path: `${OUT}${name}.png` as `${string}.png`, captureBeyondViewport: false, clip: { x: width - 640, y: 0, width: 640, height: HEIGHT } })
  console.log(name)
}
/** One frame, drawn, right beside the column. */
const aim = async () => {
  await page.locator('::-p-xpath(//*[@data-layers-panel]//*[@role="treeitem"][.//*[normalize-space(.)="Pricing"]])').click()
  await page.keyboard.down('Shift')
  await page.keyboard.press('2')
  await page.keyboard.up('Shift')
  await wait(500)
  /* let go of it */
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press('Escape')
  await wait(1500)
}
for (const what of ['plan', 'question'] as const) {
  const looks = (['en', 'pt-BR'] as const).flatMap((locale) => [901, 1440].map((width) => ({ locale, width, theme: 'light' as const })))
  for (const look of [...looks, { locale: 'en' as const, width: 1440, theme: 'dark' as const }]) {
    await visit(page, id[what], { ...look, height: HEIGHT })
    await page.waitForSelector(`[data-right-column] ${READY[what]}`)
    await aim()
    await shoot(`${what}-${look.width === 901 ? 268 : 320}-${look.locale}-${look.theme}`, look.width)
  }
}
for (const theme of ['light', 'dark'] as const) {
  await visit(page, id.plan, { width: 1440, height: HEIGHT, theme, tab: 'settings', steps: '{}' })
  await page.waitForSelector('[data-getting-started]')
  await aim()
  await shoot(`getting-started-${theme}`, 1440)
}
await stop()
process.exit(0)
SHOTS
node_modules/.bin/tsx .playwright-mcp/DIA-96/shots.mts
FIN_DU_MORCEAU
echo "######## 5. The twelve pictures"
demarrer
( time timeout 1200 bash trial/2-the-twelve-pictures.sh ) 2>&1 | tee trial-out/2-the-twelve-pictures.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/2-the-twelve-pictures.log
arreter
cat > trial/3-the-twelve-pictures.sh <<'FIN_DU_MORCEAU'
cat > .playwright-mcp/DIA-96/duel.mts <<'DUEL'
/* Throwaway. The duel in Runs, on the demo. The demo has no duel, so the answer of the server
   about duels, and that one alone, is made here, on the canvas's own frames. OUT is a folder. */
import { mkdirSync } from 'node:fs'
import { call, canvas, owner, QUESTION, stop, visit, wait } from './setup.mts'
const OUT = process.env.OUT ?? '/tmp/dia-96/after'
mkdirSync(OUT, { recursive: true })
const page = await owner()
const { id } = await canvas(page, 'Pricing review', 'Make the pricing page lead with one price', QUESTION)
const frames: { id: string }[] = (await call(page, 'GET', `/api/canvases/${id}`)).frames
const entry = (at: number, label: string, status: string, model: string) => ({
  frameId: frames[at % frames.length]!.id, cardId: `card${at}`, runner: { provider: 'anthropic-key', model, effort: 'high' }, label, status, exists: true,
  ...(status === 'done' ? { lintScore: 98 - at, costUsd: 0.42 + at, durationMs: 100_000 * (at + 1) } : {}),
})
const duel = (n: number, entries: object[]) => ({ id: `duel${n}`, canvasId: id, brief: 'Make the pricing page lead with one price', createdBy: 'Ines Duarte', createdAt: Date.now(), entries: [], results: entries })
const DUELS = [
  duel(1, [entry(0, 'Claude · Opus 4.8', 'done', 'a'), entry(1, 'GPT-5', 'done', 'b')]),
  duel(2, [entry(0, 'Claude · Opus 4.8', 'running', 'a'), entry(1, 'Kimi K3', 'queued', 'b')]),
]
await page.setRequestInterception(true)
page.on('request', (request) => {
  if (new URL(request.url()).pathname === `/api/canvases/${id}/duels`) void request.respond({ contentType: 'application/json', body: JSON.stringify(DUELS) })
  else void request.continue()
})
for (const width of [901, 1440])
  for (const theme of ['light', 'dark'] as const)
    for (const locale of ['en', 'pt-BR'] as const) {
      await visit(page, id, { width, height: 1000, locale, theme })
      await page.locator('[data-editor-more]').click()
      await page.locator(`::-p-xpath(//*[@data-editor-menu]//*[starts-with(@role,"menuitem")][starts-with(normalize-space(.),"${locale === 'en' ? 'Runs' : 'Execuções'}")])`).click()
      await page.waitForSelector('[data-right-column] [data-duels]')
      await wait(1500)
      const levels = await page.$$eval('[data-duel-entry]', (all) => all.map((card) => [...card.children].map((el) => Math.round(el.getBoundingClientRect().top * 10) / 10).join(' ')))
      const name = `duel-${width === 901 ? 268 : 320}-${locale}-${theme}`
      await page.screenshot({ path: `${OUT}/${name}.png` as `${string}.png`, captureBeyondViewport: false, clip: { x: width - 340, y: 0, width: 340, height: 1000 } })
      console.log(levels[0] === levels[1] && levels[2] === levels[3] ? 'ok ' : 'NO ', name, levels.join(' | '))
    }
await stop()
process.exit(0)
DUEL
OUT=/tmp/dia96-duel node_modules/.bin/tsx .playwright-mcp/DIA-96/duel.mts
FIN_DU_MORCEAU
echo "######## 5. The twelve pictures"
demarrer
( time timeout 1200 bash trial/3-the-twelve-pictures.sh ) 2>&1 | tee trial-out/3-the-twelve-pictures.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/3-the-twelve-pictures.log
arreter
cat > trial/4-900px-and-under-before-and-after.sh <<'FIN_DU_MORCEAU'
git worktree add --detach /tmp/dia96-before origin/feat/dia-95-ask-beside
(cd /tmp/dia96-before && bun install --frozen-lockfile && bun run build)
bun run build
cat > .playwright-mcp/DIA-96/phone.mts <<'PHONE'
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
const ask = async (p: Page) => { await p.click('[data-ask]'); await p.waitForSelector('[role="dialog"] [data-ask-field]'); await wait(700) }
/** A row of "…", by its name. */
const more = (name: string) => async (p: Page) => {
  await p.click('[data-editor-more]')
  await p.waitForSelector('[data-editor-menu] [role^="menuitem"]')
  await wait(300)
  await p.locator(`::-p-xpath(//*[@data-editor-menu]//*[starts-with(@role,"menuitem")][starts-with(normalize-space(.),"${name}")])`).click()
  await p.waitForSelector('[role="dialog"] [data-ask-view]')
  await wait(500)
}
const FIRST_STEPS = '::-p-xpath(//button[starts-with(normalize-space(.),"Getting started")])'
/* with the keyboard: the island with the name of the canvas lies over the button, before and after */
const steps = async (p: Page) => { const button = (await p.waitForSelector(FIRST_STEPS))!; await button.focus(); await p.keyboard.press('Enter'); await p.waitForSelector('[role="dialog"]') }
const STATES: Record<string, (p: Page) => Promise<unknown>> = {
  'Getting started, its button': async (p) => { await p.waitForSelector(FIRST_STEPS) },
  'Getting started, its sheet': steps,
  'Getting started, one step done': steps,
  'Getting started, both done': steps,
  'Getting started, put away': async () => {},
  'Ask, on a plan': ask,
  'Ask, the list of /': async (p) => { await ask(p); await p.focus('[data-ask-field] textarea'); await p.keyboard.type('/') },
  'Ask, the menu of the model': async (p) => { await ask(p); await p.click('[data-model-chip]') },
  'the runs': more('Runs'),
  'one run': async (p) => { await more('Runs')(p); await p.locator('[role="dialog"] [data-run-row]').click(); await p.waitForSelector('[data-run-detail]') },
  'the activity': more('Agent activity'),
  Memory: more('Memory'),
  'the usage': more('Usage'),
  'the comments': more('Comments'),
}
const STEPS: Record<string, string> = { 'Getting started, its button': '{}', 'Getting started, its sheet': '{}', 'Getting started, one step done': '{"connected":true}', 'Getting started, both done': '{"connected":true,"tasked":true}' }
/* one clock for all the pictures: "5m ago" must not become "6m ago" between two. It still
   goes on by a millisecond at each look, or the second of two requests would be the first */
const NOW = Date.now()
let id = ''
async function shoot(url: string, theme: string, first: string, act: (p: Page) => Promise<unknown>) {
  const context = await browser.createBrowserContext()
  const p = await context.newPage()
  p.setDefaultTimeout(8000)
  await p.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await p.evaluateOnNewDocument((now) => { let at = now; Date.now = () => at++ }, NOW)
  await p.evaluateOnNewDocument((theme, first) => { localStorage.setItem('doop-locale', 'en'); localStorage.setItem('doop-theme', theme); localStorage.setItem('doop:onboarding', first) }, theme, first)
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
  await wait(600)
  await act(p).catch(async (error) => { mkdirSync('/tmp/dia96-phone', { recursive: true }); await p.screenshot({ path: '/tmp/dia96-phone/lost.png' }); throw error })
  await wait(600)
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
  const theme = name === 'Getting started, its sheet' || name === 'one run' ? 'dark' : 'light'
  const first = STEPS[name] ?? '{"dismissed":true}'
  /* one at a time: two sessions on one canvas would show each other's face. A picture of a frame
     that lands late is no difference: what differs is shot again, twice at most */
  let a = '', b = '', count = 0, box: number[] | null = null, tries = 0
  do {
    a = await shoot(before.url, theme, first, act)
    await wait(300)
    b = await shoot(after.url, theme, first, act)
    await wait(300)
    ;({ count, box } = await compare(a, b))
  } while (count && ++tries < 3)
  if (count) { bad++; const out = '/tmp/dia96-phone'; mkdirSync(out, { recursive: true }); writeFileSync(`${out}/${width}-${name}-before.png`, a, 'base64'); writeFileSync(`${out}/${width}-${name}-after.png`, b, 'base64') }
  console.log(`${count ? 'NO ' : 'ok '} ${width}px, ${name}, ${theme}: ${count} pixels differ${tries && !count ? ` (shot ${tries + 1} times)` : ''}${box ? ` in ${box}` : ''}`)
}
await browser.close(); await before.close(); await after.close()
process.exit(bad ? 1 : 0)
PHONE
export BEFORE=/tmp/dia96-before/dist AFTER="$PWD/dist"
for w in 390 900; do WIDTH=$w node_modules/.bin/tsx .playwright-mcp/DIA-96/phone.mts; done
FIN_DU_MORCEAU
echo "######## 6. 900px and under, before and after"
demarrer
( time timeout 1200 bash trial/4-900px-and-under-before-and-after.sh ) 2>&1 | tee trial-out/4-900px-and-under-before-and-after.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/4-900px-and-under-before-and-after.log
arreter
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
