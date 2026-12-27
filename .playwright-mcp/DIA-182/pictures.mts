/* Throwaway. The twelve pictures of the pull request, on a fresh demo. Demo data only. */
import { existsSync } from 'node:fs'
import puppeteer, { type Page } from 'puppeteer-core'

const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const CHROME = process.env.CHROME_PATH
if (!CHROME || !existsSync(CHROME)) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4'] })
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


async function open(on: Page, canvas: string, { width = 1440, locale = 'en', theme = 'light', link = '' } = {}) {
  await on.setViewport({ width, height: 900 })
  await on.evaluate((l, t) => {
    localStorage.setItem('doop-locale', l)
    localStorage.setItem('doop-theme', t)
    localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  }, locale, theme)
  await on.goto(`${WEB}/c/${canvas}${link}`)
  await on.waitForSelector('[data-frame-surface] iframe', { timeout: 30_000 })
  await wait(1200)
}
const BAR = '[data-element-bar]'
const MORE = `${BAR} [data-element-more]`
const MENU = '[role="menu"]'
/** Where the middle of an element of a frame is on the screen, and its box. */
async function where(on: Page, selector: string, frame = 0) {
  const surface = (await on.$$('[data-frame-surface]'))[frame]!
  const at = await surface.evaluate((el) => { const b = el.getBoundingClientRect(); return { x: b.left, y: b.top, zoom: b.width / (el as HTMLElement).offsetWidth } })
  const inside = (await (await surface.$('iframe'))!.contentFrame())!
  const b = await inside.$eval(selector, (el) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height } })
  const [left, top, width, height] = [at.x + b.left * at.zoom, at.y + b.top * at.zoom, b.width * at.zoom, b.height * at.zoom]
  return { left, top, right: left + width, bottom: top + height, x: left + Math.min(width / 2, 20), y: top + height / 2 }
}
/** Picks an element by real clicks: the first picks its frame, the next goes in. */
async function pick(on: Page, selector: string, frame = 0, corner = false) {
  await on.keyboard.press('Escape')
  await on.keyboard.press('Escape')
  await wait(250)
  for (let i = 0; i < 4; i++) {
    const { x, y, left, top } = await where(on, selector, frame)
    await on.mouse.click(corner ? left + 5 : x, corner ? top + 5 : y)
    await wait(500)
    if (await on.$(BAR)) break
  }
  await on.waitForSelector(BAR)
}
const button = (name: string) => `${BAR} button[aria-label="${name}"]`
const row = (words: string) => `::-p-xpath(//*[@role="menuitem"][starts-with(normalize-space(.),"${words}")])`
/** The switch of the bar at the bottom, by its name: it has no key. */
const prototype = (on: Page) => on.click('button[aria-label="Prototype mode"]')
/** The zoom the camera has, from a wheel with Ctrl over the middle of the canvas. */
async function zoomTo(on: Page, percent: number, x = 720, y = 400) {
  const figure = () => on.$eval('[data-people-head] [data-zoom-controls] button', (el) => Number.parseInt(el.textContent!))
  await on.mouse.move(x, y)
  await on.keyboard.down('Control')
  for (let i = 0; i < 200 && (await figure()) !== percent; i++) {
    const step = Math.max(-60, Math.min(60, Math.log((await figure()) / percent) * 90))
    await on.mouse.wheel({ deltaY: Math.abs(step) < 1 ? Math.sign(step) : step })
    await wait(30)
  }
  await on.keyboard.up('Control')
  await wait(700)
}
/** Somebody else, with an account of their own, or a guest. */
async function person(name?: string) {
  const on = await (await browser.createBrowserContext()).newPage()
  on.setDefaultTimeout(8000)
  await on.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await on.goto(WEB)
  if (name) await call(on, 'POST', '/api/auth/sign-up/email', { email: `${name.toLowerCase()}@fieldnote.example`, password: 'fieldnote-demo-only', name })
  return on
}

const OUT = '.playwright-mcp/DIA-182'
const shot = async (on: Page, name: string) => {
  await wait(500)
  await on.screenshot({ path: `${OUT}/${name}.png` })
  console.log(`${name}.png`)
}
const away = (on: Page) => on.mouse.move(700, 895, { steps: 5 })
const all = (await page.evaluate(() => fetch('/api/canvases').then((r) => r.json()))) as Any[]
const demo = (await call(page, 'GET', `/api/canvases/${all.find((c) => c.name.startsWith('Fieldnote — Web'))!.id}`)) as Any
const html = (name: string) => (demo.frames as Any[]).find((f) => f.name.startsWith(name))!.html as string
/* the sound of the call, a picture: it has no words to change */
const bars = [18, 34, 52, 28, 64, 40, 22, 58, 72, 36, 48, 26, 60, 30, 44, 20].map((h, i) => `%3Crect x='${20 + i * 20}' y='${45 - h / 2}' width='8' height='${h}' rx='4' fill='%232f6b4f'/%3E`).join('')
const SOUND = `<img alt="The sound of the call" style="display:block;width:350px;height:90px;border-radius:14px;background:#e3efe8" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 350 90'%3E${bars}%3C/svg%3E">`
const day = html('Mobile').replace('<div style="display:flex;gap:6px">', (all) => SOUND + all)
if (!day.includes(SOUND)) throw new Error('no place for the picture')
const night = day.replaceAll('background:#fff', 'background:#1f2b25').replace('</head>', '<style>:root{--fn-ink:#f1f3ee;--fn-ink-soft:#a9b5af;--fn-paper:#17201b;--fn-line:#2c3a33;--fn-green-soft:#24382e;--fn-green:#7fbf9c}</style></head>')
const { id } = await call(page, 'POST', '/api/canvases', { name: 'Fieldnote notes' })
const { id: notes } = await call(page, 'POST', `/api/canvases/${id}/frames`, { name: 'Interview notes', x: 0, y: 0, width: 390, height: 844, html: day.replace('<h1 ', '<h1 data-doop-id="lena01" ') })
await call(page, 'POST', `/api/canvases/${id}/frames`, { name: 'Night', x: 510, y: 0, width: 390, height: 844, html: night })
/* the title of the page, and its first card */
const WORDS = 'section h1'
const CARD = 'section > div:nth-of-type(3)'
const IMAGE = 'section > img'
/** Pans the canvas, so that the left top corner of an element comes to a place. */
async function bring(on: Page, selector: string, x: number, y: number) {
  const { left, top } = await where(on, selector)
  await on.mouse.move(430, 450)
  await on.mouse.wheel({ deltaX: left - x, deltaY: top - y })
  await wait(700)
}

await open(page, id)
await pick(page, WORDS)
await away(page)
await shot(page, '532-light')
await shot(page, '533-text-light')
await page.hover(button('Comment'))
await wait(700)
await shot(page, '533-tip-light')
/* out of the tip first, as a hand does */
await away(page)
await wait(400)
await page.click(MORE)
await wait(400)
await shot(page, '533-more-light')
await page.keyboard.press('Escape')
await page.click(button('Edit text'))
await page.waitForSelector('[data-text-bar]')
await page.keyboard.press('End')
await away(page)
await shot(page, '533-writing-light')
await page.keyboard.press('Escape')
await pick(page, IMAGE)
await away(page)
await shot(page, '533-image-light')
await pick(page, WORDS)
await bring(page, WORDS, 500, 30)
await away(page)
await shot(page, '533-under-light')
const right = await page.$eval('[data-right-column]', (el) => el.getBoundingClientRect().left)
await bring(page, WORDS, right - 100, 300)
await away(page)
await shot(page, '533-edge-light')

/* the square pulled from the card to the other page, and let go */
await open(page, id)
await prototype(page)
await pick(page, CARD, 0, true)
await page.waitForSelector('[data-proto-handle]')
const grip = await page.$eval('[data-proto-handle]', (el) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })
await page.mouse.move(grip.x, grip.y)
await page.mouse.down()
const middle = await (await page.$$('[data-frame-surface]'))[1]!.evaluate((el) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })
await page.mouse.move(middle.x, middle.y, { steps: 8 })
await page.mouse.up()
await page.waitForSelector('[data-proto-line]')
await away(page)
await wait(4500)
await shot(page, '533-prototype-light')

await call(page, 'PATCH', `/api/canvases/${id}`, { linkAccess: 'comment' })
/* Maya lets go, so that her marks are not in the picture of Lena */
for (let i = 0; i < 3; i++) await page.keyboard.press('Escape')
const lena = await person('Lena')
await open(lena, id, { link: `?frame=${notes}&element=lena01` })
await lena.waitForSelector(BAR)
await away(lena)
await shot(lena, '533-commenter-light')
await open(page, id, { theme: 'dark' })
await pick(page, WORDS, 1)
await away(page)
await shot(page, '533-dark')
await open(page, id, { width: 901, link: `?frame=${notes}&element=lena01` })
await page.waitForSelector(BAR)
await bring(page, WORDS, (await page.$eval('[data-right-column]', (el) => el.getBoundingClientRect().left)) - 100, 300)
await page.mouse.move(450, 895)
await shot(page, '901-edge-light')
await browser.close()
