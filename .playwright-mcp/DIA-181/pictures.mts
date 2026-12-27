/* Throwaway. The pictures of the pull request, on a fresh demo. Demo data only. */
import { existsSync } from 'node:fs'
import puppeteer from 'puppeteer-core'

const OUT = '.playwright-mcp/DIA-181'
const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const CHROME = process.env.CHROME_PATH
if (!CHROME || !existsSync(CHROME)) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))

const maya = await browser.createBrowserContext()
const setup = await maya.newPage()
await setup.goto(WEB, { timeout: 120_000 })
const canvas = await setup.evaluate(async () => {
  await fetch('/api/auth/sign-in/email', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' }),
  })
  const all = (await (await fetch('/api/canvases')).json()) as { id: string; name: string }[]
  return all.find((c) => c.name.startsWith('Fieldnote — Web'))!.id
})
for (const theme of ['light', 'dark'] as const)
  for (const [name, path, settled] of [
    ['canvas', `/c/${canvas}`, '[data-frame-surface]'],
    ['desktop-tabs', `/c/${canvas}`, '[data-frame-surface]'],
    ['home', '/', '::-p-text(Fieldnote — Web)'],
    ['sign-in', '/', 'input[type="email"]'],
    ['not-there', '/c/nothing-here', '[data-slot="page-state-screen"]'],
  ] as const) {
    const context = name === 'sign-in' ? await browser.createBrowserContext() : maya
    const page = await context.newPage()
    await page.setViewport({ width: 1440, height: 900 })
    await page.evaluateOnNewDocument((t) => {
      localStorage.setItem('doop-theme', t)
      localStorage.setItem('doop-locale', 'en')
      localStorage.setItem('doop:onboarding', '{"dismissed":true}')
    }, theme)
    if (name === 'desktop-tabs')
      await page.evaluateOnNewDocument("globalThis.__DOOP_DESKTOP__ = '0.16.0'; globalThis.__DOOP_DESKTOP_PLATFORM__ = 'macos'")
    await page.goto(WEB + path)
    await page.waitForSelector(settled, { timeout: 30_000 })
    await wait(2500)
    await page.screenshot({ path: `${OUT}/1440-${name}-${theme}.png` })
    console.log(`1440-${name}-${theme}.png`)
    await page.close()
  }
await browser.close()
