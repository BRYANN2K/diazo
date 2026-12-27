/* Throwaway. The three pictures of the pull request, on a fresh demo. Demo data only. */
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

async function open(canvas: string, width: number, locale = 'en') {
  await page.setViewport({ width, height: 900 })
  await page.evaluate((l) => {
    localStorage.setItem('doop-locale', l)
    localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  }, locale)
  await page.goto(`${WEB}/c/${canvas}`)
  await page.waitForSelector('[data-frame-surface]', { timeout: 30_000 })
  await wait(1200)
}
const surface = () => page.$eval('[data-frame-surface]', (el) => { const b = el.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height } })
const BAR = '[data-element-bar]'

const OUT = '.playwright-mcp/DIA-180w'
const all = (await page.evaluate(() => fetch('/api/canvases').then((r) => r.json()))) as Any[]
const demo = (await call(page, 'GET', `/api/canvases/${all.find((c) => c.name.startsWith('Fieldnote — Web'))!.id}`)) as Any
const landing = (demo.frames as Any[]).find((f) => f.name === 'Pricing')!
const { id } = await call(page, 'POST', '/api/canvases', { name: 'Fieldnote pricing' })
await call(page, 'POST', `/api/canvases/${id}/frames`, { name: 'Pricing', x: 0, y: 0, width: 1440, height: 900, html: landing.html })
for (const [width, theme] of [[901, 'light'], [1024, 'light'], [1024, 'dark']] as const) {
  await page.evaluate((t) => localStorage.setItem('doop-theme', t), theme)
  await open(id, width)
  const at = await surface()
  const zoom = at.w / 1440
  /* the last text of the page that ends near the right column */
  const point = await (await (await page.$('[data-frame-surface] iframe'))!.contentFrame())!.evaluate(() => {
    const texts = [...document.querySelectorAll('h1, h2, h3, p, a, li, span, button, div')].filter((el) => !el.children.length && el.textContent!.trim().length > 3)
    const boxes = texts.map((el) => el.getBoundingClientRect()).filter((b) => b.top > 250 && b.bottom < 850)
    const last = boxes.sort((a, b) => b.left - a.left)[0]!
    return { x: last.left + Math.min(20, last.width / 2), y: last.top + last.height / 2 }
  })
  for (let i = 0; i < 2 && !(await page.$('[data-element-bar]')); i++) {
    await page.mouse.click(at.x + point.x * zoom, at.y + point.y * zoom)
    await wait(700)
  }
  await page.waitForSelector('[data-element-bar]')
  await page.mouse.move(width / 2, 640)
  await wait(500)
  await page.screenshot({ path: `${OUT}/${width}-bar-${theme}.png` })
  console.log(`${width}-bar-${theme}.png`)
}
await browser.close()
