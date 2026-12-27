/* Throwaway. What Ask says when an action does not go through, on a running demo:
   real pages, real keys, the network cut in the browser, the real server. Demo data only. */
import { existsSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import puppeteer, { type Page } from 'puppeteer-core'

const CHROME = process.env.CHROME_PATH
if (!CHROME || !existsSync(CHROME)) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
type Any = Record<string, any>
const here = (file: string): Promise<Any> => import(path.resolve(file))
const { Client, WEB } = await here('scripts/seed-demo.ts')
const { StubModel } = await here('tests/stubModel.ts')
const SHOTS = process.env.SHOTS
if (SHOTS) mkdirSync(SHOTS, { recursive: true })

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
let bad = 0
async function check(what: string, read: () => unknown, wanted: unknown, ms = 2500) {
  const until = Date.now() + ms
  let got: unknown
  do {
    got = await Promise.resolve().then(read).catch((error) => String(error).split('\n')[0])
    if (JSON.stringify(got) === JSON.stringify(wanted)) break
    await wait(100)
  } while (Date.now() < until)
  const right = JSON.stringify(got) === JSON.stringify(wanted)
  if (!right) bad++
  console.log(`${right ? 'ok ' : 'NO '} ${what}: ${JSON.stringify(got)}${right ? '' : `, not ${JSON.stringify(wanted)}`}`)
}

const EN = 'That did not go through. Check your connection and try again.'
const PT = 'Não foi enviado. Verifique sua conexão e tente de novo.'
const WHY = 'The server is being repaired'

/* a new person, whose agent is a model that answers when this script says so */
const stub = await StubModel.start()
const me = new Client()
const email = `ana-${Date.now()}@fieldnote.example`
const password = 'fieldnote-demo-only'
await me.json('POST', '/api/auth/sign-up/email', { email, password, name: 'Ana Prado' })
await stub.connect({ post: (url: string, body: object) => me.req(url, { method: 'POST', body: JSON.stringify(body) }) })
const screens = [{ name: 'Pricing', width: 1280, height: 800, outline: 'Three tiers and a short FAQ.' }]
stub.says((turn: Any) =>
  turn.tools.includes('propose_plan') && turn.kickoff.includes('Plan')
    ? { calls: [{ name: 'propose_plan', args: { summary: 'A pricing page.', screens } }] }
    : new Promise(() => {}),
)

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
let page!: Page
/** Requests whose address matches are cut, or refused with a reason. */
let one: { match: RegExp; how: 'cut' | 'refuse' | 'limit' } | undefined
let sent: string[] = []

async function open(canvasId: string, { width = 1440, height = 900, locale = 'en', dark = false } = {}) {
  await page?.close()
  one = undefined
  page = await browser.newPage()
  await page.setViewport({ width, height })
  await page.evaluateOnNewDocument(
    (l, d) => {
      ;(globalThis as Any).__name = (f: unknown) => f
      localStorage.setItem('doop-locale', l)
      localStorage.setItem('doop-theme', d ? 'dark' : 'light')
      localStorage.setItem('doop:onboarding', '{"dismissed":true}')
    }, locale, dark)
  await page.goto(WEB)
  await page.evaluate(
    (body) => fetch('/api/auth/sign-in/email', { method: 'POST', headers: { 'content-type': 'application/json' }, body }),
    JSON.stringify({ email, password }))
  await page.setRequestInterception(true)
  page.on('request', (request) => {
    const url = new URL(request.url()).pathname
    if (request.method() !== 'GET' && /\/(chat|runs|cards)\//.test(url)) sent.push(url)
    if (!one || request.method() === 'GET' || !one.match.test(url)) return void request.continue()
    if (one.how === 'cut') return void request.abort('internetdisconnected')
    const [status, error] = one.how === 'limit' ? [403, 'resident_limit'] : [500, WHY]
    void request.respond({ status, contentType: 'application/json', body: JSON.stringify({ error, used: 1, limit: 1 }) })
  })
  await page.goto(`${WEB}/c/${canvasId}`)
  await page.waitForSelector('[data-editor-bar]')
  await (await page.waitForSelector('[data-ask]'))!.click()
  await page.waitForSelector('[data-ask-thread]')
  await wait(800)
}

/* the button by its words, as a person finds it: the last one in the conversation */
const find = async (words: string) => {
  const handle = await page.evaluateHandle((w) => {
    const all = [...document.querySelectorAll<HTMLElement>('[data-ask-thread] button')]
    return all.filter((el) => el.innerText.trim() === w || el.getAttribute('aria-label') === w).at(-1) ?? null
  }, words)
  const el = handle.asElement()
  if (!el) throw new Error(`no button "${words}"`)
  return el as Awaited<ReturnType<Page['$']>> & object
}
const press = async (words: string, key = false) => {
  await page.waitForFunction((w) => [...document.querySelectorAll<HTMLButtonElement>('[data-ask-thread] button')]
    .some((el) => (el.innerText.trim() === w || el.getAttribute('aria-label') === w) && !el.disabled), { timeout: 25_000 }, words)
  const button = await find(words)
  if (!key) return button.click()
  await button.focus()
  await page.keyboard.press('Enter')
}
/** What is told to a screen reader in the conversation, as one reads it. */
const lines = () => page.$$eval('[data-ask-thread] [role="alert"]', (l) => l.map((e) => (e as HTMLElement).innerText.trim()))
const near = async (words: string) => {
  /* the ✕ is in the corner of its reference, and the line goes under the whole of it */
  const pressed = await find(words)
  const button = (await pressed.evaluate((el) => {
    const { y, height } = (el.closest('[data-ask-plan] li div:has(> a)') ?? el).getBoundingClientRect()
    return { y, height }
  }))!
  const line = (await (await page.$('[data-ask-thread] [role="alert"]'))!.boundingBox())!
  return Math.max(line.y - button.y - button.height, button.y - line.y - line.height) < 16
}
const shot = async (name: string) => { if (SHOTS) { await wait(500); await page.screenshot({ path: `${SHOTS}/${name}.png` }) } }

const canvas = async (name: string) => (await me.json('POST', '/api/canvases', { name })).id as string
const chat = (id: string): Promise<Any[]> => me.json('GET', `/api/canvases/${id}/chat`)
const runs = (id: string): Promise<Any[]> => me.json('GET', `/api/canvases/${id}/runs`)
const states = async (id: string, kind: string) => (await runs(id)).filter((r) => r.kind === kind).map((r) => r.state).sort()
const plan = async (id: string) => (await chat(id)).find((m) => m.plan)!
const say = (id: string, text: string, threadId?: string) => me.json('POST', `/api/canvases/${id}/chat`, { text, ...(threadId ? { threadId } : {}) })
const until = async (read: () => Promise<boolean>, what: string) => {
  for (let i = 0; i < 200; i++) { if (await read().catch(() => false)) return; await wait(150) }
  throw new Error(`never: ${what}`)
}
const planned = async (name: string) => {
  const id = await canvas(name)
  await say(id, 'Plan the pricing')
  await until(async () => !!(await plan(id)), 'a plan')
  return id
}

/** The agent works on two runs at a time: what is read is stopped before the next. */
const free = async (id: string) => {
  for (const run of await runs(id)) if (['queued', 'running'].includes(run.state)) await me.json('POST', `/api/runs/${run.id}/stop`)
}

/** One button, three times: the network is cut (for the whole page), the server
 *  refuses with a reason, then it works. */
async function thrice(name: string, words: string, match: RegExp, server: () => unknown, before: unknown, after: unknown, picture = '') {
  await page.setOfflineMode(true)
  await press(words)
  await check(`${name}, without a network: the line names the connection`, lines, [EN])
  await check(`${name}: it is beside the button`, () => near(words), true)
  await check(`${name}: nothing changed on the server`, server, before)
  if (picture) await shot(picture)
  await page.setOfflineMode(false)
  one = { match, how: 'refuse' }
  await press(words, true)
  await check(`${name}, refused with a reason: the line keeps it`, lines, [WHY])
  one = undefined
  await press(words, words !== 'Remove this reference from the plan')
  await check(`${name}, pressed again: it works`, server, after, 20_000)
  await check(`${name}: and the line is gone`, lines, [])
}

try {
  const a = await canvas('An answer')
  await say(a, 'Is the hero fine?')
  await until(async () => (await states(a, 'chat'))[0] === 'running', 'the ask to run')
  await open(a)
  await thrice('1. Stop on an answer', 'Stop', /\/stop$/, () => states(a, 'chat'), ['running'], ['stopped'], 'after-stop-light')
  await thrice('2. Retry on an answer', 'Retry', /\/retry$/, () => states(a, 'chat'), ['stopped'], ['running'])

  await free(a)

  const b = await planned('A plan')
  const { id: planId } = await plan(b)
  /* a reference on its screen, as a library would give one */
  const reference = { libraryId: 'l1', canvasId: b, frameId: 'f1', label: 'Card', why: 'The tiers' }
  await me.json('PATCH', `/api/chat/${planId}/plan`, { plan: { summary: 'A pricing page.', screens: [{ ...screens[0], references: [reference] }] } })
  await open(b)
  const referencesLeft = async () => ((await plan(b)).plan.screens[0].references ?? []).length
  await thrice('3. The ✕ of a reference', 'Remove this reference from the plan', /\/references$/, referencesLeft, 1, 0)

  await press('Edit')
  const summary = (await page.waitForSelector('[aria-label="Plan summary"]'))!
  await summary.click({ count: 3 })
  await page.keyboard.type('One page, yearly first.')
  const summaryThere = async () => (await plan(b)).plan.summary
  await thrice('4. The edit of a plan', 'Save plan', /\/plan$/, summaryThere, 'A pricing page.', 'One page, yearly first.')

  await open(b)
  await thrice('5. Go design', 'Go design', /\/launch$/, async () => (await plan(b)).plan.status, 'approved', 'launched', 'after-go-design-light')
  await until(async () => (await states(b, 'task'))[0] === 'running', 'the card to run')
  await thrice('6. Stop on a screen of the plan', 'Stop', /\/stop$/, () => states(b, 'task'), ['running'], ['stopped'])
  await thrice('7. Retry on a screen of the plan', 'Retry', /\/retry$/, () => states(b, 'task'), ['stopped'], ['running'])

  await free(b)

  const c = await planned('A plan to drop')
  await open(c)
  one = { match: /\/launch$/, how: 'limit' }
  await press('Go design')
  await check('8. The free tasks are used up: their wall is up', async () => !!(await page.waitForSelector('[role="dialog"]', { timeout: 3000 })), true)
  await check('8. and no second line', lines, [])
  await open(c)
  await thrice('9. Cancel on a plan', 'Cancel', /\/cancel$/, async () => (await plan(c)).plan.status, 'proposed', 'canceled')

  /* two asks sent while the agent is busy wait together, in one turn */
  const d = await canvas('Two asks')
  const first = await say(d, 'Is the hero fine?')
  await until(async () => (await states(d, 'chat'))[0] === 'running', 'the first ask to run')
  const two = [await say(d, 'And the footer?', first.id), await say(d, 'And the header?', first.id)]
  await open(d)
  one = { match: new RegExp(`${two[1].id}/stop$`), how: 'cut' }
  sent = []
  await press('Stop')
  await check('10. Two asks, one Stop, one request cut: both were asked', () => sent.length, 2)
  await check('10. one line', lines, [EN])
  await check('10. the server stopped one', () => states(d, 'chat'), ['queued', 'running', 'stopped'])
  one = undefined
  sent = []
  await wait(500)
  await press('Stop')
  await check('10. pressed again: only the one that is left is asked', () => sent, [`/api/chat/${two[1].id}/stop`])
  await check('10. both are stopped, the first ask goes on', () => states(d, 'chat'), ['running', 'stopped', 'stopped'])
  await check('10. no line', lines, [])

  await free(d)

  /* Ask as wide as a column, 320px, in the two languages, and the dark theme */
  for (const [locale, stop, go, words] of [['en', 'Stop', 'Go design', EN], ['pt-BR', 'Parar', '', PT]] as const) {
    const id = await planned(`Narrow ${locale}`)
    await open(id, { width: 336, height: 760, locale, dark: locale === 'pt-BR' })
    const launch = go || (await page.$$eval('[data-ask-plan] button', (l) => (l.at(-1) as HTMLElement).innerText.trim()))
    await page.setOfflineMode(true)
    await press(launch)
    await check(`11. 320px, ${locale}, ${launch}: the line`, lines, [words])
    const fits = () => page.$eval('[data-ask-thread] [role="alert"]', (el) => {
      const box = el.getBoundingClientRect()
      const view = el.closest('[data-ask-thread]')!.parentElement!.getBoundingClientRect()
      return el.scrollWidth <= el.clientWidth && box.left >= view.left && box.right <= view.right && box.top >= view.top && box.bottom <= view.bottom
    })
    await check(`11. 320px, ${locale}, ${launch}: whole and in sight`, fits, true)
    await shot(`after-go-design-320-${locale}`)
    await page.setOfflineMode(false)
    await press(launch)
    await until(async () => (await states(id, 'task'))[0] === 'running', 'the card to run')
    await page.setOfflineMode(true)
    await press(stop)
    await check(`11. 320px, ${locale}, ${stop}: the line`, lines, [words])
    await check(`11. 320px, ${locale}, ${stop}: whole and in sight`, fits, true)
    await page.setOfflineMode(false)
    await press(stop)
    await check(`11. 320px, ${locale}, ${stop}, pressed again`, () => states(id, 'task'), ['stopped'], 20_000)
  }

  if (SHOTS) {
    await say(a, 'Is the footer fine?')
    await open(a, { dark: true })
    await page.setOfflineMode(true)
    await press('Stop')
    await shot('after-stop-dark')
  }
} catch (error) {
  bad++
  console.log('NO  stopped:', error)
  await page?.screenshot({ path: '/tmp/dia78-stopped.png' })
} finally {
  await browser.close()
  await stub.stop()
}
console.log(bad ? `${bad} wrong` : 'all right')
process.exit(bad ? 1 : 0)
