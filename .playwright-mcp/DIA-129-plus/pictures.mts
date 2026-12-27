/* Throwaway. The five pictures of the pull request, on a fresh demo. Demo data only. */
import { existsSync } from 'node:fs'
import puppeteer, { type Page } from 'puppeteer-core'

const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const CHROME = process.env.CHROME_PATH
if (!CHROME || !existsSync(CHROME)) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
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
async function signIn(email: string) {
  const page = await (await browser.createBrowserContext()).newPage()
  page.setDefaultTimeout(8000)
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.goto(WEB)
  await call(page, 'POST', '/api/auth/sign-in/email', { email, password: 'fieldnote-demo-only' })
  return page
}
const LINE = '[data-ask-beside]'
const AGENT = '[data-right-column] [data-ask-field]'
const MENU = '[data-ask-plus-menu]'
const still = (page: Page) =>
  page.evaluate(async () => {
    await Promise.all(document.getAnimations().filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime ?? Infinity)).map((a) => a.finished.catch(() => {})))
    for (let i = 0; i < 2; i++) await new Promise((done) => requestAnimationFrame(done))
  })
async function open(page: Page, canvas: string, { width = 1440, locale = 'en', theme = 'light', field = `${AGENT} textarea` } = {}) {
  await page.setViewport({ width, height: 900 })
  await page.evaluate((locale, theme) => {
    localStorage.setItem('doop-locale', locale)
    localStorage.setItem('doop-theme', theme)
    localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  }, locale, theme)
  await page.goto(`${WEB}/c/${canvas}`)
  await page.waitForSelector('[data-frame-surface]', { timeout: 30_000 })
  if (field) await page.waitForSelector(field)
  await still(page)
}
/** The line, on the frame of this name. */
async function openLine(page: Page, name: string) {
  await page.locator(`::-p-xpath(//*[@data-layers-panel]//*[@role="treeitem"][.//*[normalize-space(.)="${name}"]])`).click()
  await page.evaluate(() => (document.activeElement as HTMLElement).blur())
  await page.keyboard.press('/')
  await page.waitForSelector(`${LINE}[data-side]:not(.opacity-0)`)
  await still(page)
}
const OUT = '.playwright-mcp/DIA-129-plus'
const page = await signIn('maya@fieldnote.example')
const all = (await call(page, 'GET', '/api/canvases')) as Any as Any[]
const app = all.find((one) => one.name.startsWith('Fieldnote — Web'))!.id as string
async function shot(name: string) {
  await page.mouse.move(720, 20)
  await still(page)
  await page.screenshot({ path: `${OUT}/${name}.png` })
  console.log(`${name}.png`)
}
for (const theme of ['light', 'dark']) {
  await open(page, app, { theme })
  if (theme === 'light') {
    await page.click(`${AGENT} [data-ask-plus]`)
    await page.waitForSelector(MENU)
    await shot('1440-agent-menu-light')
    await page.keyboard.press('Escape')
    await page.waitForSelector(MENU, { hidden: true })
  }
  await openLine(page, 'Pricing')
  await page.click(`${LINE} [data-ask-plus]`)
  await page.waitForSelector(MENU)
  await shot(`1440-line-menu-${theme}`)
  await page.keyboard.press('Escape')
  await page.waitForSelector(MENU, { hidden: true })
  await page.click('[data-ask-beside-skills]')
  await page.waitForSelector(`${LINE} [data-ask-menu]`)
  await shot(`1440-line-skills-${theme}`)
  /* the words would wait for the other theme */
  await page.keyboard.press('Backspace')
  await page.waitForSelector(`${LINE} [data-ask-menu]`, { hidden: true })
}
await browser.close()
