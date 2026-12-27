/* Throwaway. Help & docs, the addresses of ours and one that nobody knows, on the demo:
   real pages, real clicks and keys, the real server. Demo data only. */
import puppeteer, { type BrowserContext, type Page } from 'puppeteer-core'
import { DEMO_EMAIL, DEMO_PASSWORD, WEB } from '../../scripts/seed-demo.ts'

const README = 'https://github.com/BRYANN2K/diazo#readme'
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
let bad = 0
async function check(what: string, read: () => unknown, wanted: unknown) {
  const until = Date.now() + 10_000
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

const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH!, headless: true, args: ['--no-sandbox'] })
async function open(context: BrowserContext, path: string, locale = 'en', desktop = false): Promise<Page> {
  const page = await context.newPage()
  await page.setViewport({ width: 1440, height: 900 })
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.evaluateOnNewDocument((picked, shell) => {
    localStorage.setItem('doop-locale', picked)
    localStorage.setItem('doop:onboarding', '{"dismissed":true}')
    if (!shell) return
    /* what the desktop app tells its page; the system browser is a list here */
    const w = window as any
    w.sent = []
    w.__DOOP_DESKTOP__ = '1.0.0'
    w.__TAURI__ = { opener: { openUrl: async (url: string) => void w.sent.push(url) } }
  }, locale, desktop)
  await page.goto(WEB + path)
  return page
}
/** What a person sees: the words of the page, or the form's fields. */
const words = (page: Page) => page.evaluate(() => document.body.innerText)
async function seen(page: Page): Promise<string> {
  const text = await words(page)
  if (text.includes('There is nothing here')) return 'nothing here'
  if (await page.$('input[autocomplete="current-password"]')) return 'sign-in form'
  if (await page.$('input[autocomplete="new-password"]')) return 'new password form'
  if (await page.$('[data-editor-bar]')) return 'canvas'
  if (await page.$('textarea[aria-label="Ask Diazo what to design"]')) return 'Home'
  return page.evaluate(() => {
    const main = document.querySelector('h1')?.textContent?.trim()
    return main || document.body.innerText.trim().split('\n')[0] || ''
  })
}
const guest = await browser.createBrowserContext()
const maya = await browser.createBrowserContext()
try {
  const first = await open(maya, '/')
  const signedIn = await first.evaluate(async (email, password) => {
    const body = JSON.stringify({ email, password })
    const res = await fetch('/api/auth/sign-in/email', { method: 'POST', headers: { 'content-type': 'application/json' }, body })
    return res.status
  }, DEMO_EMAIL, DEMO_PASSWORD)
  await check('0. signed in on the server', () => signedIn, 200)
  const canvas = await first.evaluate(async () => (await (await fetch('/api/canvases')).json())[0].id as string)

  /* 1. Help, from each door */
  const newTab = async () => {
    const tabs = (await maya.pages()).filter((p) => p.url().startsWith('https://github.com/'))
    const urls = tabs.map((p) => p.url())
    await Promise.all(tabs.map((p) => p.close()))
    return urls
  }
  const click = async (page: Page, selector: string) => {
    const el = await page.waitForSelector(selector)
    await wait(300)
    await el!.click()
  }
  const doors: [string, string, (page: Page) => Promise<void>][] = [
    ['the account menu', '/', async (page) => {
      await click(page, '[aria-label="Account"]')
      await click(page, '[role="menuitem"] ::-p-text(Help & docs)')
    }],
    ['the Help menu of a canvas', `/c/${canvas}`, async (page) => {
      await click(page, '[data-top-island="left"] [aria-haspopup="menu"]')
      await click(page, '[role="menuitem"] ::-p-text(Help)')
      await click(page, '[role="menuitem"] ::-p-text(Docs)')
    }],
    ['the palette, by its keys', `/c/${canvas}`, async (page) => {
      await page.waitForSelector('[data-editor-bar]')
      const mod = await page.evaluate(() => (/mac/i.test(navigator.platform) ? 'Meta' : 'Control'))
      await page.keyboard.down(mod)
      await page.keyboard.press('k')
      await page.keyboard.up(mod)
      await page.waitForSelector('[cmdk-input]')
      await page.keyboard.type('Docs')
      await wait(300)
      await page.keyboard.press('Enter')
    }],
  ]
  for (const [door, path, go] of doors) {
    const page = await open(maya, path)
    await go(page)
    await check(`1. ${door}: a new tab on the README`, newTab, [README])
    await check(`1. ${door}: the page one was on stays`, () => new URL(page.url()).pathname, path)
    await page.close()
    const app = await open(maya, path, 'en', true)
    await go(app)
    await check(`1. ${door}, as the desktop app: the system browser gets it`, () => app.evaluate(() => (window as any).sent), [README])
    await app.close()
  }

  /* 2. an address nobody knows */
  for (const [who, context, back] of [['signed in', maya, 'Home'], ['signed out', guest, 'sign-in form']] as const) {
    for (const path of ['/nothing-here', '/docs', '/privacy', '/settingsx', '/c/']) {
      const page = await open(context, path)
      await check(`2. ${who}, ${path}`, () => seen(page), 'nothing here')
      await page.close()
    }
    const page = await open(context, '/nothing-here')
    await click(page, 'main button ::-p-text(Back to your canvases)')
    await check(`2. ${who}, the button leads to /`, () => new URL(page.url()).pathname, '/')
    if (back === 'Home') await check(`2. ${who}, with one's canvases`, async () => (await seen(page)) === 'Home' && (await words(page)).includes('Recent'), true)
    else await check(`2. ${who}, with the form`, () => seen(page), back)
    await page.goBack()
    await check(`2. ${who}, Back shows it again`, () => seen(page), 'nothing here')
    await page.close()
  }

  /* 3. the addresses of ours: the same page as before the change */
  const HOME = 'Home'
  const ours: [string, string, string?][] = [
    ['/', HOME],
    ['/auth', HOME],
    ['/auth?error=desktop_handoff', HOME],
    ['/auth/reset?token=abc', HOME, 'new password form'],
    ['/?redirect_to=%2Fsettings', HOME],
    ['/?signup=google', HOME],
    ['/oauth/consent?client_id=x&consent_code=y', 'Connect your agent'],
    ['/desktop/signin', 'Something went wrong.', 'Something went wrong.'],
    ['/desktop/connect', 'Something went wrong.', 'Something went wrong.'],
    ['/desktop/handoff', 'Something went wrong.'],
    [`/desktop/connect/codex?origin=${encodeURIComponent('https://other.example')}`, 'Open the matching Diazo server'],
    ['/settings?pane=general&server=choose', 'Settings'],
    ['/settings?pane=agent', 'Settings'],
    ['/integrations?linear=connected', 'Integrations'],
    ['/admin', 'Not found'],
    ['/community', 'Community'],
    ['/libraries', 'Libraries'],
    ['/l/nope', 'Library not found'],
    ['/w/nope', 'Workspace not found'],
    ['/automations', 'Automations'],
    ['/automations/nope', 'That automation doesn’t exist any more.'],
    [`/c/${canvas}`, 'canvas'],
    ['/c/nope', 'Canvas not found'],
    ['/c/nope/proto', 'Prototype not found'],
  ]
  for (const [path, home, form = 'sign-in form'] of ours) {
    for (const [who, context, wanted] of [['signed in', maya, home], ['signed out', guest, form]] as const) {
      const page = await open(context, path)
      await check(`3. ${who}, ${path}`, () => seen(page), wanted)
      await page.close()
    }
  }

  /* 4. Portuguese */
  for (const [who, context] of [['signed in', maya], ['signed out', guest]] as const) {
    const page = await open(context, '/nothing-here', 'pt-BR')
    const said = ['Não há nada aqui', 'Nenhuma página tem este endereço.', 'Voltar para seus canvases']
    await check(`4. ${who}, in Portuguese`, async () => { const all = await words(page); return said.map((s) => all.includes(s)) }, [true, true, true])
    await page.close()
  }
} catch (error) {
  bad++
  console.log('NO  stopped:', error)
} finally {
  await browser.close()
}
console.log(bad ? `${bad} wrong` : 'all right')
process.exit(bad ? 1 : 0)
