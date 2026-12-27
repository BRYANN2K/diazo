/* Throwaway. The two pictures of the pull request, on a fresh demo. Demo data only. */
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
async function visitor() {
  const page = await (await browser.createBrowserContext()).newPage()
  page.setDefaultTimeout(8000)
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.goto(WEB, { waitUntil: 'domcontentloaded', timeout: 30_000 })
  return page
}
const COLUMN = '[data-right-column]'
const PAST = `${COLUMN} [data-ask-view="past"]`
const still = (page: Page) =>
  page.evaluate(async () => {
    await Promise.all(document.getAnimations().filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime ?? Infinity)).map((a) => a.finished.catch(() => {})))
    for (let i = 0; i < 2; i++) await new Promise((done) => requestAnimationFrame(done))
  })
async function open(page: Page, canvas: string, { width = 1440, locale = 'en', theme = 'light', ready = '[data-right-column] [data-ask-past]' } = {}) {
  await page.setViewport({ width, height: 900 })
  await page.evaluate((locale, theme) => {
    localStorage.setItem('doop-locale', locale)
    localStorage.setItem('doop-theme', theme)
    localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  }, locale, theme)
  await page.goto(`${WEB}/c/${canvas}`, { waitUntil: 'domcontentloaded', timeout: 30_000 })
  await page.waitForSelector('[data-frame-surface]', { timeout: 30_000 })
  if (ready) await page.waitForSelector(ready)
  await still(page)
}
/** Ask for something in a conversation of its own. The demo answers any request with a plan. */
async function ask(page: Page, canvas: string, text: string) {
  const { id } = await call(page, 'POST', `/api/canvases/${canvas}/chat`, { text })
  for (let i = 0; i < 100; i++) {
    const chat = (await call(page, 'GET', `/api/canvases/${canvas}/chat`)) as Any as Any[]
    const plan = chat.find((line) => line.threadId === id && line.plan)
    if (plan) return { id: id as string, plan: plan.id as string }
    await new Promise((done) => setTimeout(done, 200))
  }
  throw new Error(`no plan for "${text}"`)
}
const maya = await visitor()
await call(maya, 'POST', '/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' })
const all = (await call(maya, 'GET', '/api/canvases')) as Any as Any[]
const app = all.find((one) => one.name.startsWith('Fieldnote — Web'))!.id as string
/* six conversations: the one of the demo, then five. Three plans are set aside, so their rows have
   an age; "Go design" on the fifth gives the agent three cards to draw: that one is at work. */
const TEXTS = ['Make the pricing page warmer.', 'Try a shorter headline on the landing page.', 'Give the dashboard a quiet empty state.', 'Draw the first three screens of the mobile app.', 'Check the contrast of every button.']
async function six() {
  const asked = []
  for (const text of TEXTS) asked.push(await ask(maya, app, text))
  for (const i of [0, 1, 2]) await call(maya, 'POST', `/api/chat/${asked[i]!.plan}/cancel`)
  return asked
}
const OUT = '.playwright-mcp/DIA-129-past'
const work = (await six())[3]!
const rowsOf = (page: Page) => page.$$eval(`${PAST} [data-ask-recent]`, (rows) => rows.map((row) => [row.children[0]!.textContent, row.querySelector('[data-ask-state]')?.getAttribute('data-ask-state') ?? 'an age']))
/* one window for each theme, both open on the list before the agent starts */
const dark = await visitor()
await call(dark, 'POST', '/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' })
const windows = [['light', maya], ['dark', dark]] as const
for (const [theme, page] of windows) {
  await page.bringToFront()
  await open(page, app, { theme })
  await page.click(`${COLUMN} [data-ask-past]`)
  await page.waitForSelector(PAST)
  await page.evaluate(() => (document.activeElement as HTMLElement).blur())
  await page.mouse.move(150, 700)
  await still(page)
}
/* "Go design": the agent draws the three screens of the plan, one after the other */
await call(maya, 'POST', `/api/chat/${work.plan}/launch`)
for (const [theme, page] of windows) {
  await page.bringToFront()
  await page.waitForSelector(`${PAST} [data-ask-recent="${work.id}"] [data-ask-state="running"]`)
  await still(page)
  const before = await rowsOf(page)
  await page.screenshot({ path: `${OUT}/1440-past-${theme}.png` })
  const same = JSON.stringify(await rowsOf(page)) === JSON.stringify(before)
  console.log(`1440-past-${theme}.png, ${same ? 'the same rows before and after it' : 'NO, a row changed meanwhile'}: ${JSON.stringify(before)}`)
}
await browser.close()
