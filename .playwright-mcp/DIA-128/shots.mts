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
/* no microphone here: what stands for the browser's own */
const ear = (page: Page) =>
  page.evaluateOnNewDocument(() => {
    class Ear {
      onresult: any = null
      onend: any = null
      onerror: any = null
      start() { Object.assign(window, { ear: this, last: this }) }
      stop() { Object.assign(window, { ear: null }); this.onend?.() }
      abort() { Object.assign(window, { ear: null }) }
    }
    Object.assign(window, { SpeechRecognition: Ear, webkitSpeechRecognition: Ear })
  })
async function person() {
  const page = await (await b.createBrowserContext()).newPage()
  page.setDefaultTimeout(8000)
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await ear(page)
  await page.goto(WEB)
  return page
}
const maya = await person()
await post(maya, 'POST', '/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' })
const id = (await post(maya, 'GET', '/api/canvases')).find((c: { name: string }) => c.name.startsWith('Fieldnote — Web')).id
await post(maya, 'PATCH', `/api/canvases/${id}`, { linkAccess: 'view' })
await post(maya, 'POST', `/api/canvases/${id}/repo`, { linkId: crypto.randomUUID(), name: 'fieldnote-web', deviceId: crypto.randomUUID() })
const guest = await person()
/* a first visit, so that each frame has its picture before the first shot */
await maya.setViewport({ width: 1440, height: 900 })
await maya.goto(`${WEB}/c/${id}`)
await maya.waitForSelector('[data-frame-title]')
await wait(9000)
const open = async (p: Page, theme: string) => {
  await p.setViewport({ width: 1440, height: 900 })
  await p.evaluate((theme) => {
    for (const [k, v] of Object.entries({ 'doop-theme': theme, 'doop-locale': 'en', 'doop:onboarding': '{"dismissed":true}' })) localStorage.setItem(k, v)
  }, theme)
  await p.goto(`${WEB}/c/${id}`)
  await p.waitForSelector('[data-frame-title]')
  await wait(1500)
}
const shot = async (p: Page, name: string) => {
  /* off what was pressed, so that no tip covers it */
  await p.mouse.move(900, 780)
  await wait(700)
  await p.screenshot({ path: `${OUT}${name}.png` as `${string}.png` })
}
const menu = async (p: Page, trigger: string) => { await p.locator(trigger).click(); await p.waitForSelector('[role="menu"]') }
for (const theme of ['light', 'dark']) {
  await open(maya, theme)
  await menu(maya, '[data-column-menu]')
  await shot(maya, `column-menu-editor-1440-${theme}`)
}
await open(maya, 'light')
await menu(maya, '[aria-label="Zoom level"][aria-haspopup="menu"]')
await shot(maya, 'zoom-menu-1440-light')
/* again from the start: after Esc the tip of the zoom lies over the tabs */
await open(maya, 'light')
await maya.click('[data-frame-name]')
await maya.waitForSelector('[data-right-column="frame"]')
await wait(500)
const AGENT = '[data-right-column] [role="tab"][id$="-trigger-agent"]'
await maya.locator(AGENT).click()
await maya.waitForSelector(`${AGENT}[aria-selected="true"]`)
await maya.locator('[data-ask-mic]').click().catch(async (error) => { await maya.screenshot({ path: '/tmp/dia-128/fail.png' }); throw error })
await maya.waitForFunction(() => !!(window as any).last)
await maya.evaluate(() => { (window as any).last.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: 'Make the first card wider and' }], { isFinal: false })] }) })
await shot(maya, 'microphone-1440-light')
await maya.goto(WEB)
await open(guest, 'light')
await menu(guest, '[data-column-menu]')
await shot(guest, 'column-menu-guest-1440-light')
await b.close()
