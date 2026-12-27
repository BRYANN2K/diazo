/* Throwaway. The eleven pictures of the pull request, on the demo. */
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import puppeteer, { type Page } from 'puppeteer-core'
const WEB = `http://localhost:${process.env.DEMO_WEB_PORT}`
const OUT = fileURLToPath(new URL('./pictures/', import.meta.url))
mkdirSync(OUT, { recursive: true })
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH, headless: true, args: ['--no-sandbox'] })
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const call = (page: Page, method: string, url: string, body?: object) =>
  page.evaluate(async (method, url, body) => {
    const res = await fetch(url, { method, headers: { 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })
    if (!res.ok) throw new Error(`${method} ${url}: ${res.status}`)
    return res.json()
  }, method, url, body)
async function person() {
  const page = await (await browser.createBrowserContext()).newPage()
  page.setDefaultTimeout(8000)
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.goto(WEB)
  return page
}
const password = 'fieldnote-demo-only'
const maya = await person()
await call(maya, 'POST', '/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password })
const id = (await call(maya, 'GET', '/api/canvases')).find((c: { name: string }) => c.name.startsWith('Fieldnote — Web')).id
await call(maya, 'PATCH', `/api/canvases/${id}`, { linkAccess: 'comment' })
const ana = await person()
await call(ana, 'POST', '/api/auth/sign-up/email', { name: 'Ana Prado', email: `ana-${Date.now()}@fieldnote.example`, password })
const guest = await person()
const open = async (page: Page, theme: string, { width = 1440, tab = 'settings' } = {}) => {
  await page.setViewport({ width, height: 900 })
  await page.evaluate((kept) => { for (const [k, v] of Object.entries(kept)) localStorage.setItem(k, v) }, {
    ...{ 'doop-theme': theme, 'doop-locale': 'en', 'doop:onboarding': '{"dismissed":true}' },
    ...{ 'doop:right-tab': tab, 'doop:right-column': 'open' },
  })
  await page.goto(`${WEB}/c/${id}`)
  await page.waitForSelector('[data-frame-title]')
  await wait(1500)
}
const shot = async (page: Page, name: string) => {
  await wait(500)
  await page.screenshot({ path: `${OUT}${name}.png` as `${string}.png` })
  /* one canvas, one person at a time: nobody's face is in the picture of another */
  await page.goto(WEB)
}
/* a first visit, so that each frame has its picture before the first shot */
await open(maya, 'light')
await wait(7000)
await maya.goto(WEB)
for (const theme of ['light', 'dark']) {
  await call(maya, 'PATCH', `/api/canvases/${id}`, { linkAccess: 'comment' })
  await open(maya, theme)
  await shot(maya, `bar-editor-1440-${theme}`)
  await open(ana, theme)
  await shot(ana, `bar-commenter-1440-${theme}`)
  await call(maya, 'PATCH', `/api/canvases/${id}`, { linkAccess: 'view' })
  await open(ana, theme)
  await shot(ana, `bar-viewer-1440-${theme}`)
  await open(guest, theme)
  await shot(guest, `bar-guest-1440-${theme}`)
  await open(maya, theme, { tab: 'agent' })
  const at = await maya.waitForSelector('[data-right-column] :is([data-ask-thread], [data-ask-recent])')
  if (await at!.evaluate((el) => el.hasAttribute('data-ask-recent'))) await at!.click()
  await maya.waitForSelector('[data-ask-plan="proposed"]')
  await shot(maya, `ask-outlined-1440-${theme}`)
  if (theme === 'light') {
    await open(maya, theme, { width: 901 })
    await shot(maya, 'bar-901-light')
  }
}
await browser.close()
