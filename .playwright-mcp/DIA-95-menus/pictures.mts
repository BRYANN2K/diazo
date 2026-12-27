/* Throwaway. The two pictures of the pull request, on a fresh demo. Demo data only. */
import { existsSync } from 'node:fs'
import puppeteer, { type Page } from 'puppeteer-core'

const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const CHROME = process.env.CHROME_PATH
if (!CHROME || !existsSync(CHROME)) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
type Any = Record<string, any>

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

const page = await (await browser.createBrowserContext()).newPage()
page.setDefaultTimeout(8000)
await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
await page.goto(WEB)
await call(page, 'POST', '/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' })


/* the app in its shell, in a plain browser: the strip of tabs shows as in the desktop app. The
   demo has no connection to a provider, so the page is told of two; the rest is the real server */
const provider = (id: string, name: string, models: string[]) => ({
  ...{ provider: id, name, model: models[0]!.toLowerCase().replaceAll(' ', '-') },
  models: models.map((model) => ({ id: model.toLowerCase().replaceAll(' ', '-'), name: model, blurb: '' })),
})
const claude = ['Claude Opus 5.6', 'Claude Sonnet 5.6', 'Claude Haiku 5.5', 'Claude Fable 5.2']
const RUNNERS = {
  default: 'anthropic-key',
  favorites: claude.map((name) => ({ provider: 'anthropic-key', model: name.toLowerCase().replaceAll(' ', '-'), name, connection: 'Claude API', available: true })),
  runners: [provider('anthropic-key', 'Claude API', claude), provider('openai-key', 'OpenAI API', ['GPT-6.3 Astra', 'GPT-6.3 Terra', 'GPT-6.3 Luna', 'GPT-6.2 Astra', 'GPT-6.2 Terra', 'GPT-6.2 Luna'])],
}
await page.evaluateOnNewDocument((runners) => {
  if (!sessionStorage.getItem('plain')) Object.assign(window, { __DOOP_DESKTOP__: '0.2.0', __DOOP_DESKTOP_PLATFORM__: 'macos' })
  const send = window.fetch
  window.fetch = async (input, init) => {
    const { pathname } = new URL(input instanceof Request ? input.url : String(input), location.href)
    if (pathname === '/api/agent-runners') return Response.json(runners)
    const answer = await send(input, init)
    if (pathname !== '/api/me' || !sessionStorage.getItem('borrowed')) return answer
    return Response.json({ ...(await answer.json()), impersonating: { byName: 'Ann' } })
  }
}, RUNNERS)

const [LINE, MENU, MODELS] = ['[data-ask-beside]', '[data-model-menu]', '[data-model-list]']
interface Box { left: number; top: number; right: number; bottom: number }
const boxOf = (selector: string): Promise<Box> =>
  page.$eval(selector, (el) => { const b = el.getBoundingClientRect(); return { left: b.left, top: b.top, right: b.right, bottom: b.bottom } })
async function open(canvas: string, width: number, height: number) {
  await page.setViewport({ width, height })
  await page.evaluate(() => {
    localStorage.setItem('doop-locale', 'en')
    localStorage.setItem('doop-theme', 'light')
    localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  })
  await page.goto(`${WEB}/c/${canvas}`)
  await page.waitForSelector('[data-frame-surface]', { timeout: 30_000 })
  await wait(1200)
}
/** Two fingers on the canvas, beside where the menus open. */
async function pan(deltaX: number, deltaY: number) {
  await page.mouse.wheel({ deltaX, deltaY })
  await wait(60)
}
async function bring(left: number, top: number) {
  await page.mouse.move(340, 500)
  const now = await boxOf('[data-frame-surface]')
  await pan(Math.round(now.left - left), Math.round(now.top - top))
}
async function openLine() {
  await page.click('[data-frame-title]')
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press('/')
  await page.waitForSelector(`${LINE}[data-side]:not(.opacity-0)`)
  await wait(400)
}
async function openMenu() {
  await page.click(`${LINE} [data-model-chip]`)
  await page.waitForSelector(`${MENU} [data-provider="openai-key"]`)
  await wait(400)
}
async function openModels() {
  await page.click(`${MENU} [data-provider="openai-key"] [data-cell="main"]`)
  await page.waitForSelector(MODELS)
  await wait(400)
}

const OUT = '.playwright-mcp/DIA-95-menus'
const all = (await page.evaluate(() => fetch('/api/canvases').then((r) => r.json()))) as Any[]
const demo = (await call(page, 'GET', `/api/canvases/${all.find((c) => c.name.startsWith('Fieldnote — Web'))!.id}`)) as Any
const pricing = (demo.frames as Any[]).find((f) => f.name === 'Pricing')!
const { id } = await call(page, 'POST', '/api/canvases', { name: 'Fieldnote pricing' })
await call(page, 'POST', `/api/canvases/${id}/frames`, { name: 'Pricing', x: 0, y: 0, width: 1440, height: 900, html: pricing.html })
await open(id, 1440, 900)
/* low on the page: the line is above the frame, and its menu above the line, under the strip */
await page.mouse.move(340, 500)
await bring(420, 540)
await openLine()
await openMenu()
await openModels()
await page.mouse.move(340, 500)
await wait(300)
await page.screenshot({ path: `${OUT}/1440-strip-menu-light.png` })
for (let i = 0; i < 10; i++) await pan(-6, -8)
await wait(300)
await page.screenshot({ path: `${OUT}/1440-strip-menu-after-pan-light.png` })
for (const selector of [LINE, MENU, MODELS]) console.log(selector, JSON.stringify(await boxOf(selector)))
await browser.close()
