/* Throwaway. The window of the plans, for the owner, an admin and a member, while the
   workspace loads and after. Real pages, real keys, the real server of the demo. */
import { createHmac } from 'node:crypto'
import puppeteer, { type HTTPRequest, type Page } from 'puppeteer-core'
import { cutWords } from '../../tests/cutWords.ts'

const WEB = `http://localhost:${process.env.DEMO_WEB_PORT || 4310}`
const API = `http://localhost:${process.env.DEMO_API_PORT || 4410}`
const SHOTS = process.env.SHOTS /* a prefix: leaves pictures */
const MAYA = 'maya@fieldnote.example'
const PASSWORD = 'fieldnote-demo-only'
type Any = Record<string, any>
let bad = 0
const say = (what: string, got: unknown, wanted: unknown) => {
  const right = JSON.stringify(got) === JSON.stringify(wanted)
  if (!right) bad++
  console.log(`${right ? 'ok ' : 'NO '} ${what}: ${JSON.stringify(got)}${right ? '' : `, not ${JSON.stringify(wanted)}`}`)
}

/* somebody of the demo, over HTTP */
async function person(email: string, name?: string) {
  const headers: Record<string, string> = { 'content-type': 'application/json', origin: WEB }
  const call = async (method: string, path: string, body?: object): Promise<Any> => {
    const res = await fetch(API + path, { method, headers, ...(body && { body: JSON.stringify(body) }) })
    if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`)
    const set = res.headers.getSetCookie().map((c) => c.split(';')[0])
    if (set.length) headers.cookie = set.join('; ')
    return res.json()
  }
  await call('POST', `/api/auth/sign-${name ? 'up' : 'in'}/email`, { email, password: PASSWORD, ...(name && { name }) })
  return { email, call }
}

/* what Stripe would say of the plan of a workspace. No subscription id: the server then has nothing to ask Stripe */
async function plan(workspaceId: string, status: string, at: number) {
  const object = { id: '', customer: 'cus_demo', status, cancel_at_period_end: false, metadata: { workspaceId }, items: { data: [] } }
  const body = JSON.stringify({ id: `evt_${at}`, object: 'event', type: 'customer.subscription.updated', created: at, data: { object } })
  const t = Math.floor(Date.now() / 1000)
  const v1 = createHmac('sha256', process.env.STRIPE_WEBHOOK_SECRET!).update(`${t}.${body}`).digest('hex')
  const res = await fetch(`${API}/stripe/webhook`, { method: 'POST', headers: { 'stripe-signature': `t=${t},v1=${v1}` }, body })
  if (!res.ok) throw new Error(`webhook: ${res.status} ${await res.text()}`)
}

const maya = await person(MAYA)
const sam = await person('sam@fieldnote.example', 'Sam Okafor')
const ada = await person('ada@fieldnote.example', 'Ada Moreau')
const ws = await maya.call('POST', '/api/workspaces', { name: 'Fieldnote' })
const now = Math.floor(Date.now() / 1000)
await plan(ws.id, 'active', now)
await maya.call('POST', `/api/workspaces/${ws.id}/members`, { email: sam.email })
await maya.call('POST', `/api/workspaces/${ws.id}/members`, { email: ada.email, role: 'admin' })
await plan(ws.id, 'canceled', now + 1)
for (const who of [maya, ada, sam]) {
  const { role, active } = await who.call('GET', `/api/workspaces/${ws.id}`)
  console.log(`    the server: ${who.email} is ${role}, the workspace ${active ? 'has' : 'has no'} plan`)
}
const sketch = await sam.call('POST', '/api/canvases', { name: 'A sketch' })

const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH!, headless: true, args: ['--no-sandbox'] })
const WINDOW = '[role="dialog"]'
type Who = { email: string }
type Door = (page: Page) => Promise<unknown>

const WORDS = {
  en: { receipts: 'Receipts go to', ask: 'Ask Maya Lindqvist to choose a plan', more: 'Need invoicing, SSO or a bigger team? Talk to us.' },
  'pt-BR': { receipts: 'Os recibos vão para', ask: 'Peça a Maya Lindqvist para escolher um plano', more: 'Precisa de faturamento, SSO ou uma equipe maior? Fale com a gente.' },
}
type Locale = keyof typeof WORDS

/** The window as somebody reads it: its words, and where the way to ask for more is. */
const read = (page: Page, email: string, locale: Locale) =>
  page.evaluate((sel, address, w) => {
    const box = [...document.querySelectorAll<HTMLElement>(sel)].at(-1)!
    const text = box.innerText.replace(/\s+/g, ' ')
    const link = [...box.querySelectorAll('a')].at(-1)!
    const line = link.closest('p')!
    /* the words of the line, as the screen breaks them */
    const lines: string[] = []
    let last = -99
    const walk = document.createTreeWalker(line, NodeFilter.SHOW_TEXT)
    for (let n = walk.nextNode(); n; n = walk.nextNode())
      for (const m of n.textContent!.matchAll(/\S+/g)) {
        const r = document.createRange()
        r.setStart(n, m.index)
        r.setEnd(n, m.index + m[0].length)
        const { top } = r.getBoundingClientRect()
        if (Math.abs(top - last) > 4) lines.push(m[0])
        else lines.push(`${lines.pop()}${m[0] === '.' ? '' : ' '}${m[0]}`)
        last = top
      }
    const at = link.getBoundingClientRect().top
    return {
      address: text.includes(address),
      receipts: text.includes(w.receipts),
      ask: text.includes(w.ask),
      more: text.includes(w.more) && link.href.startsWith('mailto:'),
      at,
      under: Math.round((at - line.previousElementSibling!.getBoundingClientRect().bottom) * 10) / 10,
      lines,
    }
  }, WINDOW, email, WORDS[locale])

async function open(who: Who, path: string, door: Door, o: { width?: number; locale?: Locale; dark?: boolean; fail?: boolean } = {}) {
  const { width = 1440, locale = 'en', dark = false, fail = false } = o
  const context = await browser.createBrowserContext()
  const page = await context.newPage()
  await page.setViewport({ width, height: width < 600 ? 812 : 900 })
  await page.evaluateOnNewDocument((l, d) => {
    ;(globalThis as Any).__name = (f: unknown) => f
    localStorage.setItem('doop-locale', l)
    localStorage.setItem('doop-theme', d ? 'dark' : 'light')
  }, locale, dark)
  await page.goto(WEB)
  await page.evaluate((email, password) => fetch('/api/auth/sign-in/email', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }),
  }).then((r) => { if (!r.ok) throw new Error(`sign in ${r.status}`) }), who.email, PASSWORD)
  await page.goto(WEB + path, { waitUntil: 'networkidle2' })
  /* from here the answer about the workspace waits for us */
  const held: HTTPRequest[] = []
  let hold = true
  await page.setRequestInterception(true)
  page.on('request', (r) => {
    if (hold && r.url().endsWith(`/api/workspaces/${ws.id}`)) held.push(r)
    else void r.continue()
  })
  await door(page)
  await page.waitForSelector(WINDOW)
  await page.waitForFunction((s) => [...document.querySelectorAll(s)].at(-1)!.textContent!.includes('Enterprise'), {}, WINDOW)
  await new Promise((done) => setTimeout(done, 700))
  const answer = async () => {
    hold = false
    for (const r of held) void (fail ? r.respond({ status: 500, contentType: 'application/json', body: '{"error":"no"}' }) : r.continue())
    if (!fail) await page.waitForFunction((s) => /3 (seats|assentos)/.test([...document.querySelectorAll(s)].at(-1)!.textContent!), {}, WINDOW)
    await new Promise((done) => setTimeout(done, 400))
  }
  const shot = async (name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}${name}.png` }) }
  return { page, answer, shot, held, read: () => read(page, who.email, locale), close: () => context.close() }
}

const home = `/?scope=ws:${ws.id}`
const N: Door = async (page) => { await page.evaluate(() => (document.activeElement as HTMLElement)?.blur()); await page.keyboard.press('n') }


/* on a phone the button of Home has no key beside it: it is pressed */
const press = (words: RegExp): Door => async (page) => {
  for (const b of await page.$$('button')) {
    const is = await b.evaluate((el, w) => new RegExp(w).test((el as HTMLElement).innerText.trim()) && el.checkVisibility(), words.source)
    if (is) return b.click()
  }
  throw new Error(`no button ${words}`)
}
const share: Door = async (page) => {
  await (await page.waitForSelector('[data-share]'))!.click()
  await (await page.waitForSelector('[role="dialog"] [aria-label="Workspace this canvas lives in"]'))!.click()
  await (await page.waitForSelector('[role="option"]::-p-text(Fieldnote)'))!.click()
  await page.waitForFunction(() => [...document.querySelectorAll('[role="dialog"]')].some((d) => d.textContent!.includes('Team')))
}
const seen = ({ address, receipts, ask, more }: Any) => ({ address, receipts, ask, more })
const LOADING = { address: false, receipts: false, ask: false, more: true }
const OWNER = { address: true, receipts: true, ask: false, more: true }
const OTHER = { address: false, receipts: false, ask: true, more: true }

try {
  /* 1. each door, by who comes through it */
  const doors: [string, Who, string, Door, Any][] = [
    ['owner, Home, the key N', maya, home, N, OWNER],
    ['owner, Home, "Choose a plan"', maya, home, press(/^Choose a plan$/), OWNER],
    ['owner, the page of the workspace, its button', maya, `/w/${ws.id}`, press(/^(Reactivate|Choose a plan)/), OWNER],
    ['admin, Home, the key N', ada, home, N, OTHER],
    ['member, Home, the key N', sam, home, N, OTHER],
    ['member, Share on a canvas, moved to the workspace', sam, `/c/${sketch.id}`, share, OTHER],
  ]
  for (const [name, who, path, door, wanted] of doors) {
    const w = await open(who, path, door).catch((error) => say(`1. ${name}: the window opens`, String(error).split('\n')[0], true))
    if (!w) continue
    say(`1. ${name}: the answer is held`, w.held.length > 0, true)
    say(`1. ${name}: while it loads`, seen(await w.read()), LOADING)
    await w.answer()
    say(`1. ${name}: once it is there`, seen(await w.read()), wanted)
    await w.close()
  }

  /* 2. the server has the same idea of who can pay */
  for (const [name, who] of [['admin', ada], ['member', sam]] as const)
    say(`2. the server refuses a checkout by the ${name}`, await who.call('POST', `/api/workspaces/${ws.id}/billing/checkout`, { interval: 'month' }).then(() => 'taken', (e) => /: (\d+)/.exec(String(e))?.[1]), '403')

  /* 3. both languages, wide and on phones: whole words, and the way to ask holds its place under the box */
  for (const locale of ['en', 'pt-BR'] as const)
    for (const width of [1440, 375, 320])
      for (const [role, who, wanted] of [['owner', maya, OWNER], ['member', sam, OTHER]] as const) {
        const name = `3. ${role}, ${locale}, ${width}px`
        const w = await open(who, home, width < 900 ? press(/^(New|Novo)$/) : N, { width, locale })
        const before = await w.read()
        await w.shot(`${role}-${locale}-${width}-loading`)
        say(`${name}: while it loads`, seen(before), LOADING)
        await w.answer()
        const after = await w.read()
        say(`${name}: once it is there`, seen(after), wanted)
        say(`${name}: from the box to the way to ask, px moved`, after.under - before.under, 0)
        if (role === 'owner' && width === 1440) say(`${name}: on the screen, px moved`, after.at - before.at, 0)
        say(`${name}: words cut in the window`, (await cutWords(w.page, [])).filter((l) => /receipt|recibos|invoicing|faturamento|Talk|Fale|@|modal/i.test(l)), [])
        await w.page.$eval(WINDOW, (el) => el.scrollTo(0, el.scrollHeight))
        await w.shot(`${role}-${locale}-${width}-ready`)
        console.log(`    lines: ${JSON.stringify(after.lines)}`)
        await w.close()
      }

  /* 4. the workspace never comes */
  const w = await open(maya, home, N, { fail: true })
  await w.answer()
  say('4. the request fails: as while it loads', seen(await w.read()), LOADING)
  await w.shot('failed')
  await w.close()

  if (SHOTS)
    for (const dark of [false, true])
      for (const [role, who] of [['owner', maya], ['member', sam]] as const) {
        const w = await open(who, home, N, { dark })
        await w.answer()
        await w.shot(`picture-${role}-${dark ? 'dark' : 'light'}`)
        await w.close()
      }
} catch (error) {
  bad++
  console.log('NO  stopped:', error)
}
await browser.close()
console.log(bad ? `${bad} wrong` : 'all right')
process.exit(bad ? 1 : 0)
