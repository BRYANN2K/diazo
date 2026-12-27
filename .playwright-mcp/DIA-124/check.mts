/* Throwaway. The window of the plans in the running demo: real pages, real keys, the real
   server with billing on (a fake Stripe key). Only the answer about ONE workspace is held,
   refused or cut on its way, to play a load that fails. Demo data only. */
import { existsSync } from 'node:fs'
import path from 'node:path'
import puppeteer, { type HTTPRequest, type Page } from 'puppeteer-core'
import Stripe from 'stripe'
/* the Portuguese catalogue of the code being read, to know what is not Portuguese */
const { ptBR } = await import(path.resolve('src/lib/i18n/pt-BR/index.ts'))

const CHROME = process.env.CHROME_PATH
if (!CHROME || !existsSync(CHROME)) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
const WEB = `http://localhost:${process.env.DEMO_WEB_PORT || 4310}`
const API = `http://localhost:${process.env.DEMO_API_PORT || 4410}`
const PICS = process.env.PICS
type Any = Record<string, any>
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
let bad = 0
async function check(what: string, read: () => unknown, wanted: unknown, patience = 3000) {
  const until = Date.now() + patience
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

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
const call = (page: Page, method: string, url: string, data?: object): Promise<Any> =>
  page.evaluate(
    async (m, u, d) => {
      const res = await fetch(u, { method: m, headers: { 'content-type': 'application/json' }, ...(d ? { body: JSON.stringify(d) } : {}) })
      const text = await res.text()
      if (!res.ok) throw new Error(`${m} ${u}: ${res.status} ${text}`)
      return JSON.parse(text)
    }, method, url, data)

/** What happens to the answer about one workspace, per page. */
type Way = 'pass' | 'hold' | 'error' | 'offline'
const ways = new Map<Page, Way>()
const held = new Map<Page, HTTPRequest[]>()
async function person(name: string, email: string, signUp = true): Promise<Page> {
  const page = await (await browser.createBrowserContext()).newPage()
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }])
  await page.setViewport({ width: 1440, height: 900 })
  await page.goto(WEB)
  await page.evaluate(() => localStorage.setItem('doop:onboarding', '{"dismissed":true}'))
  const password = 'fieldnote-demo-only'
  await call(page, 'POST', `/api/auth/sign-${signUp ? 'up' : 'in'}/email`, { email, password, ...(signUp ? { name } : {}) })
  ways.set(page, 'pass')
  held.set(page, [])
  await page.setRequestInterception(true)
  page.on('request', (request) => {
    const way = ways.get(page)!
    const one = request.method() === 'GET' && /\/api\/workspaces\/[^/?]+$/.test(request.url())
    if (!one || way === 'pass') return void request.continue()
    if (way === 'hold') return void held.get(page)!.push(request)
    if (way === 'offline') return void request.abort('internetdisconnected')
    return void request.respond({ status: 500, contentType: 'application/json', body: '{"error":"internal error"}' })
  })
  return page
}
async function release(page: Page) {
  ways.set(page, 'pass')
  for (const request of held.get(page)!.splice(0)) await request.continue()
}

/** A subscription event as Stripe sends it, signed with the fake secret: it opens or closes the workspace. */
async function subscription(workspaceId: string, status: string, created: number) {
  const item = { id: 'si', object: 'subscription_item', quantity: 1, current_period_end: created + 9e6, price: { id: 'price_month', object: 'price', recurring: { interval: 'month' } } }
  const object = { id: 'sub_demo', object: 'subscription', status, customer: 'cus_demo', cancel_at_period_end: false, metadata: { workspaceId }, items: { object: 'list', data: [item] } }
  const payload = JSON.stringify({ id: `evt_${created}`, object: 'event', type: 'customer.subscription.updated', created, data: { object } })
  const secret = process.env.STRIPE_WEBHOOK_SECRET!
  const signature = new Stripe('sk_test_doop_fake').webhooks.generateTestHeaderString({ payload, secret })
  const res = await fetch(`${API}/stripe/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'stripe-signature': signature }, body: payload })
  if (!res.ok) throw new Error(`webhook: ${res.status} ${await res.text()}`)
}

const DIALOG = '[role="dialog"]'
const said = (page: Page): Promise<string> => page.$eval(DIALOG, (el) => (el as HTMLElement).innerText.replace(/\s+/g, ' '))
const has = async (page: Page, words: string) => (await said(page)).includes(words)
const press = async (page: Page, words: string, inside = 'body') => {
  const button = await page.waitForSelector(`${inside} button::-p-text(${words})`, { timeout: 2500 })
  await button!.click()
}
const focused = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement).innerText.trim())
/** Tab until the keyboard is on these words; how many it took. */
async function tabTo(page: Page, words: string) {
  for (let n = 1; n <= 12; n++) {
    await page.keyboard.press('Tab')
    if ((await focused(page)) === words) return n
  }
  return 'never'
}
const W = {
  en: { counting: 'Counting seats', failed: 'Could not load the plans of this workspace.', retry: 'Try again', checkout: 'Continue to checkout', payment: /Stripe|checkout|set up payment/i, ask: 'Ask Maya Lindqvist to choose a plan', cancel: 'billing portal', loaded: 'Unlock Fieldnote' },
  'pt-BR': { counting: 'Contando assentos', failed: 'Não foi possível carregar os planos deste workspace.', retry: 'Tentar de novo', checkout: 'Continuar para o checkout', payment: /Stripe|checkout|configurar o pagamento/i, ask: 'Peça a Maya Lindqvist para escolher um plano', cancel: 'portal de cobrança', loaded: 'Desbloquear Fieldnote' },
}
type Lang = keyof typeof W
/** Where the title and the last line are, on a wide screen and on a phone. Nothing may move them when the answer comes. */
async function places(page: Page) {
  const found: number[][] = []
  for (const [width, height] of [[390, 844], [1440, 900]] as const) {
    await page.setViewport({ width, height })
    await wait(250)
    found.push(await page.$eval(DIALOG, (el) => {
      const link = [...el.querySelectorAll('a')].at(-1)!
      return [el.querySelector('h2')!, link].map((e) => Math.round(e.getBoundingClientRect().top + el.scrollTop))
    }))
  }
  return found
}
let workspaceId = ''
/** Each role through its own door: the owner in Plan & billing, an admin who invites, a member who adds a canvas. */
async function openWindow(page: Page, role: string, lang: Lang, way: Way) {
  await release(page)
  await page.setViewport({ width: 1440, height: 900 })
  await page.evaluate((l) => localStorage.setItem('doop-locale', l), lang)
  const pt = lang === 'pt-BR'
  await page.goto(role === 'member' ? `${WEB}/?scope=ws:${workspaceId}` : `${WEB}/w/${workspaceId}?pane=${role === 'owner' ? 'billing' : 'members'}`)
  if (role === 'owner') {
    await page.waitForSelector('[data-slot="callout"] button')
    ways.set(page, way)
    await page.click('[data-slot="callout"] button')
  } else if (role === 'admin') {
    await page.waitForSelector('input[type=email]')
    await page.type('input[type=email]', 'new@fieldnote.example')
    ways.set(page, way)
    await page.keyboard.press('Enter')
  } else {
    await page.waitForSelector('[data-slot="callout"]')
    ways.set(page, way)
    await press(page, pt ? 'Novo canvas' : 'New canvas')
  }
  await page.waitForSelector(`${DIALOG} ul`)
}
const theme = (page: Page, dark: boolean) => page.evaluate((d) => document.documentElement.classList.toggle('dark', d), dark)
async function picture(page: Page, name: string) {
  if (!PICS) return
  await wait(500)
  await page.screenshot({ path: `${PICS}/${name}.png` as `${string}.png` })
}

/** What the window shows, or gives to a screen reader, that no Portuguese message can have made. */
const forms = (c: object) => Object.values(c).flatMap((m: any) => (typeof m === 'string' ? [m] : [m.one, m.other]))
const known = [ptBR.home, ptBR.workspace, ptBR.common, ptBR.panels].flatMap(forms)
  .filter((m) => m.replace(/\{\w+\}/g, '').replace(/[^\p{L}]/gu, '').length > 3)
  .map((m) => new RegExp(`^${m.trim().split(/\{\w+\}/).map((w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.+')}$`))
async function notPortuguese(page: Page) {
  const texts = await page.$eval(DIALOG, (dialog) =>
    [dialog, ...dialog.querySelectorAll('*')].flatMap((el) => [
      ...[...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent!),
      ...['aria-label', 'title', 'placeholder', 'alt'].map((a) => el.getAttribute(a) ?? ''),
    ]).map((t) => t.trim()).filter((t) => /\p{L}/u.test(t)))
  return texts.filter((t) => !known.some((m) => m.test(t)) && t !== 'Maya Lindqvist')
}

try {
  const maya = await person('Maya Lindqvist', 'maya@fieldnote.example', false)
  const sam = await person('Sam Okafor', 'sam@fieldnote.example')
  const ines = await person('Inês Duarte', 'ines@fieldnote.example')
  workspaceId = (await call(maya, 'POST', '/api/workspaces', { name: 'Fieldnote' })).id
  const now = Math.floor(Date.now() / 1000)
  await subscription(workspaceId, 'active', now)
  await call(maya, 'POST', `/api/workspaces/${workspaceId}/members`, { email: 'sam@fieldnote.example', role: 'member' })
  await call(maya, 'POST', `/api/workspaces/${workspaceId}/members`, { email: 'ines@fieldnote.example', role: 'admin' })
  await subscription(workspaceId, 'canceled', now + 10)
  const people = [['owner', maya], ['admin', ines], ['member', sam]] as const
  for (const [role, page] of people)
    await check(`0. the server says ${role}, no plan`, async () => { const w = await call(page, 'GET', `/api/workspaces/${workspaceId}`); return [w.role, w.active] }, [role, false])

  /* 1. the workspace does not load */
  await openWindow(maya, 'owner', 'en', 'pass')
  await check('1. it loads', () => has(maya, W.en.checkout), true)
  const first = await said(maya)
  for (const way of ['error', 'offline'] as const) {
    const why = way === 'error' ? 'the server answers 500' : 'no network'
    await openWindow(maya, 'owner', 'en', way)
    await check(`1. ${why}: says so`, () => has(maya, W.en.failed), true)
    await check(`1. ${why}: no "Counting seats"`, () => has(maya, W.en.counting), false)
    if (way === 'error') { await picture(maya, 'does-not-load-light'); await theme(maya, true); await picture(maya, 'does-not-load-dark'); await theme(maya, false) }
    await check(`1. ${why}: the keyboard finds Try again`, async () => typeof (await tabTo(maya, W.en.retry)), 'number', 0)
    if ((await focused(maya)) !== W.en.retry) continue
    await maya.keyboard.press('Enter')
    await check(`1. ${why}: it fails again, and says so again`, () => has(maya, W.en.failed), true)
    await check(`1. ${why}: one Tab, and the keyboard is on Try again again`, () => tabTo(maya, W.en.retry), 1, 0)
    ways.set(maya, 'pass')
    await maya.keyboard.press('Enter')
    await check(`1. ${why}: Try again, and the window reads as the first time`, async () => (await said(maya)) === first, true)
    await check(`1. ${why}: one Tab, and the keyboard is on the checkout`, () => tabTo(maya, W.en.checkout), 1, 0)
  }
  await openWindow(maya, 'owner', 'en', 'hold')
  await check('1. no answer yet: it counts', () => has(maya, W.en.counting), true)
  await check('1. no answer for ten seconds: says so', () => has(maya, W.en.failed), true, 11_000)
  await release(maya)
  await check('1. the answer comes late: the window reads as the first time', async () => (await said(maya)) === first, true)

  /* 2. who cannot pay */
  for (const [role, page] of people) for (const lang of ['en', 'pt-BR'] as const) {
    const w = W[lang]
    const pays = async () => { const all = await said(page); return w.payment.test(all) || all.includes(w.cancel) }
    if (role !== 'owner') {
      await openWindow(page, role, lang, 'error')
      await wait(300)
      await check(`2. ${role}, ${lang}, did not load: a word of a payment`, pays, false, 0)
    }
    await openWindow(page, role, lang, 'hold')
    await check(`2. ${role}, ${lang}, while it loads: a word of a payment`, pays, false, 0)
    if (lang === 'pt-BR') await check(`3. ${role}, while it loads: not Portuguese`, () => notPortuguese(page), [], 0)
    const before = await places(page)
    await release(page)
    await page.waitForFunction((d, t) => document.querySelector(d)?.textContent?.includes(t), {}, DIALOG, w.loaded)
    await check(`4. ${role}, ${lang}: at 390 and 1440px, the title and the line under the row stay`, () => places(page), before, 0)
    await check(`2. ${role}, ${lang}, loaded: sent to the owner`, () => has(page, w.ask), role !== 'owner')
    await check(`2. ${role}, ${lang}, loaded: a word of a payment`, pays, role === 'owner')
    if (lang === 'pt-BR') {
      await check(`3. ${role}, loaded: not Portuguese`, () => notPortuguese(page), [], 0)
      if (role === 'member') await picture(page, 'cannot-pay-portuguese')
      await press(page, 'Anual', DIALOG)
      await check(`3. ${role}, by the year: not Portuguese`, () => notPortuguese(page), [], 0)
      await openWindow(page, role, lang, 'error')
      await check(`3. ${role}, did not load: says so in Portuguese`, () => has(page, W[lang].failed), true)
      await check(`3. ${role}, did not load: not Portuguese`, () => notPortuguese(page), [], 0)
    }
  }

  /* 3. the reason of a refused checkout, from the server: the workspace is gone */
  await release(maya)
  const other = (await call(maya, 'POST', '/api/workspaces', { name: 'Fieldnote' })).id
  const kept = workspaceId
  workspaceId = other
  await openWindow(maya, 'owner', 'pt-BR', 'pass')
  await check('3. another workspace: ready to pay', () => has(maya, W['pt-BR'].checkout), true)
  await call(maya, 'DELETE', `/api/workspaces/${other}`)
  await press(maya, W['pt-BR'].checkout, DIALOG)
  await check('3. the server refuses the checkout: the reason', () => has(maya, 'Workspace não encontrado'), true)
  await check('3. the server refuses the checkout: not Portuguese', () => notPortuguese(maya), [], 0)
  workspaceId = kept
} catch (error) {
  bad++
  console.log('NO  stopped:', error)
  for (const [i, page] of [...ways.keys()].entries()) {
    await page.screenshot({ path: `/tmp/dia124-stopped-${i}.png` })
    console.log(page.url(), await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 400)))
  }
} finally {
  await browser.close()
}
console.log(bad ? `${bad} wrong` : 'all right')
process.exit(bad ? 1 : 0)
