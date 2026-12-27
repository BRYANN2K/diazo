/* Throwaway. The two pictures of the pull request, on the demo. */
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import puppeteer, { type Page } from 'puppeteer-core'

const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const CHROME = process.env.CHROME_PATH
if (!CHROME || !existsSync(CHROME)) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
type Any = Record<string, any>

const PASSWORD = 'fieldnote-demo-only'
/** Somebody in a browser of their own; `api` speaks to the server as they do. */
async function person(email: string, name?: string) {
  const page = await (await browser.createBrowserContext()).newPage()
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.setViewport({ width: 1440, height: 900 })
  await page.goto(WEB)
  const api = (method: string, path: string, body?: object) =>
    page.evaluate(
      async (method, path, body) => {
        const res = await fetch(path, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) })
        return { status: res.status, body: await res.json().catch(() => null) }
      },
      method,
      path,
      body as Any | undefined,
    ) as Promise<{ status: number; body: Any }>
  if (name) await api('POST', '/api/auth/sign-up/email', { email, password: PASSWORD, name })
  await api('POST', '/api/auth/sign-in/email', { email, password: PASSWORD })
  await page.evaluate(() => {
    localStorage.setItem('doop-locale', 'en')
    localStorage.setItem('doop-theme', 'light')
    localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  })
  return { page, api }
}

const maya = await person('maya@fieldnote.example')
const priya = await person(`priya-${Date.now()}@fieldnote.example`, 'Priya Raman')
const OUT = fileURLToPath(new URL('./', import.meta.url))
const canvas = (await maya.api('GET', '/api/canvases')).body.find((c: Any) => c.name.startsWith('Fieldnote — Web'))
await maya.api('PATCH', `/api/canvases/${canvas.id}`, { linkAccess: 'comment' })
try {
  const open = async (page: Page) => {
    await page.goto(`${WEB}/c/${canvas.id}`)
    await page.waitForSelector('[data-frame-surface] iframe')
    await wait(1800)
    /* the notice of the demo is not ours */
    const x = await page.$('::-p-xpath(//button[.//text()[contains(., "Memory suggestion")] or contains(., "Memory suggestion")]/following::button[1])')
    await x?.click()
    await page.keyboard.press('m')
    await wait(400)
  }
  await open(maya.page)
  await wait(500)
  await maya.page.screenshot({ path: `${OUT}pen-1440.png` as `${string}.png` })

  /* one frame, big enough to read */
  const zoom = async (page: Page) => {
    await page.keyboard.press('v')
    const name = (await page.waitForSelector('[data-frame-name]'))!
    await name.click()
    await page.keyboard.down('Shift')
    await page.keyboard.press('Digit2')
    await page.keyboard.up('Shift')
    await wait(900)
    await page.keyboard.press('Escape')
    await page.keyboard.press('m')
    await wait(500)
  }
  /** A loop round part of the frame, in tenths of it. */
  const loop = async (page: Page, x: number, y: number, w: number, h: number) => {
    const box = (await (await page.$('[data-frame-surface]'))!.boundingBox())!
    const at = (k: number) => [box.x + box.width * (x + w / 2 - (w / 2) * Math.cos(k)), box.y + box.height * (y + h / 2 - (h / 2) * Math.sin(k))] as const
    await page.mouse.move(...at(0))
    await page.mouse.down()
    for (let i = 1; i <= 40; i++) await page.mouse.move(...at((i / 40) * 2 * Math.PI * 1.03))
    await page.mouse.up()
    await page.waitForSelector('[data-mark-note-open] textarea')
  }
  await open(priya.page)
  await zoom(priya.page)
  await loop(priya.page, 0.53, 0.16, 0.42, 0.2)
  await priya.page.keyboard.press('Escape')
  await wait(500)
  await zoom(maya.page)
  await loop(maya.page, 0.04, 0.2, 0.3, 0.27)
  await maya.page.keyboard.press('Escape')
  await priya.page.mouse.move(1300, 800)
  await maya.page.mouse.move(720, 700)
  /* the name of who just changed a frame shows for 1.2 s, then goes */
  await wait(2500)
  await maya.page.waitForFunction(() => !document.querySelector('[data-frame-flash]'), { timeout: 5000 })
  await maya.page.screenshot({ path: `${OUT}ink-1440.png` as `${string}.png` })
} finally {
  await browser.close()
}
