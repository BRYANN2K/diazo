/* Throwaway. The pictures of the pull request, on the demo. */
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import puppeteer, { type Page } from 'puppeteer-core'
const WEB = `http://localhost:${process.env.DEMO_WEB_PORT}`
const OUT = fileURLToPath(new URL('./pictures/', import.meta.url))
mkdirSync(OUT, { recursive: true })
const b = await puppeteer.launch({ executablePath: process.env.CHROME_PATH, headless: true, args: ['--no-sandbox'] })
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const post = (page: Page, method: string, url: string, body?: object) =>
  page.evaluate(async (method, url, body) => {
    const res = await fetch(url, { method, headers: { 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })
    if (!res.ok) throw new Error(`${method} ${url}: ${res.status}`)
    return res.json()
  }, method, url, body)
async function person() {
  const page = await (await b.createBrowserContext()).newPage()
  page.setDefaultTimeout(8000)
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.goto(WEB)
  return page
}
const maya = await person()
await post(maya, 'POST', '/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' })
const id = (await post(maya, 'GET', '/api/canvases')).find((c: { name: string }) => c.name.startsWith('Fieldnote — Web')).id
await post(maya, 'PATCH', `/api/canvases/${id}`, { linkAccess: 'comment' })
const lou = await person()
await post(lou, 'POST', '/api/auth/sign-up/email', { name: 'Lou', email: `lou-${Date.now()}@fieldnote.example`, password: 'fieldnote-demo-only' })
for (const [width, theme] of [[1440, 'light'], [1440, 'dark'], [901, 'light']] as const) {
  const shot = async (p: Page, name: string) => {
    await wait(700)
    await p.mouse.move(width / 2, 700)
    await wait(300)
    await p.screenshot({ path: `${OUT}${name}-${width}-${theme}.png` as `${string}.png` })
  }
  const open = async (p: Page) => {
    await p.setViewport({ width, height: 900 })
    await p.evaluate((theme) => {
      for (const [k, v] of Object.entries({ 'doop-theme': theme, 'doop-locale': 'en', 'doop:onboarding': '{"dismissed":true}' })) localStorage.setItem(k, v)
      localStorage.removeItem('doop:reader-column')
    }, theme)
    await p.goto(`${WEB}/c/${id}`)
    await p.waitForSelector('[data-frame-title]')
    await wait(1200)
    await p.click('[data-head-comments]')
  }
  await open(maya)
  await shot(maya, 'comments')
  for (const name of ['Memory', 'Usage']) {
    await maya.locator('[data-editor-more]').click()
    await maya.locator(`::-p-xpath(//*[starts-with(@role,"menuitem")][.//*[starts-with(.,"${name}")]])`).click()
    await shot(maya, name.toLowerCase())
  }
  await maya.goto(WEB)
  await open(lou)
  await shot(lou, 'commenter')
  await lou.goto(WEB)
}
await b.close()
