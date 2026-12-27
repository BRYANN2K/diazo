/* Throwaway. The three pictures of the pull request, and two for the report, on the demo. */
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
const OUT = fileURLToPath(new URL('./', import.meta.url))
const canvas = (await maya.api('GET', '/api/canvases')).body.find((c: Any) => c.name.startsWith('Fieldnote — Web'))
const { page } = maya
/** The canvas in a theme, with this frame big enough to read and the pen on. */
async function open(theme: string, name: string) {
  await page.evaluate((theme) => localStorage.setItem('doop-theme', theme), theme)
  await page.goto(`${WEB}/c/${canvas.id}`)
  await page.waitForSelector('[data-frame-surface] iframe')
  await wait(1800)
  /* the notice of the demo is not ours */
  const x = await page.$('::-p-xpath(//button[.//text()[contains(., "Memory suggestion")] or contains(., "Memory suggestion")]/following::button[1])')
  await x?.click()
  await (await page.waitForSelector(`::-p-xpath(//*[@data-frame-name][contains(., "${name}")])`))!.click()
  await page.keyboard.down('Shift')
  await page.keyboard.press('Digit2')
  await page.keyboard.up('Shift')
  await wait(1000)
  await page.keyboard.press('Escape')
  await page.keyboard.press('m')
  /* closer, from the corner of the frame, so that one reads the words */
  const corner = (await (await page.waitForSelector(`::-p-xpath(//*[@data-frame-name][contains(., "${name}")])`))!.boundingBox())!
  await page.mouse.move(corner.x + 2, corner.y + 30)
  await page.keyboard.down('Control')
  for (let i = 0; i < 40; i++) {
    if ((await page.$eval('.world', (el) => Number((el as HTMLElement).style.getPropertyValue('--zoom')))) >= 0.7) break
    await page.mouse.wheel({ deltaY: -25 })
    await wait(40)
  }
  await page.keyboard.up('Control')
  await wait(900)
}
/** Where words of a frame are on the screen. */
async function boxOf(words: string) {
  for (const frame of page.frames().slice(1)) {
    const box = await frame
      .evaluate((words) => {
        const all = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
        for (let n = all.nextNode(); n; n = all.nextNode()) {
          const from = n.textContent!.indexOf(words)
          if (from < 0) continue
          const range = document.createRange()
          range.setStart(n, from)
          range.setEnd(n, from + words.length)
          const { x, y, width, height } = range.getBoundingClientRect()
          return { x, y, width, height, all: innerWidth }
        }
        return null
      }, words)
      .catch(() => null)
    if (!box) continue
    const host = (await (await frame.frameElement())!.boundingBox())!
    const k = host.width / box.all
    return { x: host.x + box.x * k, y: host.y + box.y * k, width: box.width * k, height: box.height * k }
  }
  throw new Error(`no "${words}" on the page`)
}
/** A loop as a hand draws it: it cuts through the first and the last letters, or leaves them `room`. */
async function loop(words: string, room = 2) {
  const b = await boxOf(words)
  const at = (k: number) => [b.x + b.width / 2 - (b.width / 2 + room) * Math.cos(k), b.y + b.height / 2 - (b.height / 2 + room / 2) * Math.sin(k)] as const
  await page.mouse.move(...at(0))
  await wait(150)
  await page.mouse.down()
  for (let i = 1; i <= 40; i++) await page.mouse.move(...at((i / 40) * 2 * Math.PI * 1.04))
  await page.mouse.up()
  await page.waitForSelector('[data-mark-window] textarea:focus')
}
const shot = async (name: string) => {
  await wait(2500)
  await page.screenshot({ path: `${OUT}${name}.png` as `${string}.png` })
}
async function say(words: string) {
  await page.keyboard.type(words, { delay: 15 })
  await page.waitForFunction(() => document.querySelector('[data-mark-window] [role="status"]')?.textContent?.trim() === 'Saved')
  await page.keyboard.press('Enter')
  await page.waitForSelector('[data-mark-window]', { hidden: true })
}
const DRAWN = [
  ['AI tags for every interview', 'say what it saves'],
  ['by Monday.', 'softer, no promise'],
  ['Watch a 2-minute tour', 'quieter, just a link'],
] as const
const PIN = '[data-comment-pin][aria-label*="quieter, just a link"]'
try {
  await open('light', 'Landing')
  for (const [on, words] of DRAWN) {
    await loop(on, 12)
    await page.mouse.move(1000, 850)
    await say(words)
    await wait(1800)
  }
  for (const theme of ['light', 'dark']) {
    await open(theme, 'Landing')
    await page.keyboard.press('v')
    await page.mouse.move(1000, 870)
    await shot(`pins-${theme}-1440`)
  }
  await open('light', 'Landing')
  await page.keyboard.press('v')
  await page.click(PIN)
  await page.waitForSelector('[data-comment-popover]')
  await page.mouse.move(1000, 870)
  await shot('thread-light-1440')
  await page.keyboard.press('Escape')
  await page.mouse.move(1000, 870)
  await wait(400)
  /* for the report, not for the pull request: the tip, then a phone */
  await page.hover(PIN)
  await page.waitForSelector('[data-pin-tip]')
  await shot('tip-light-1440')
  const id = await page.$eval(PIN, (el) => (el as HTMLElement).dataset.commentPin)
  await page.setViewport({ width: 390, height: 844 })
  await page.goto(`${WEB}/c/${canvas.id}?comment=${id}`)
  await page.waitForSelector('[data-comment-popover]')
  await shot('thread-light-390')
} finally {
  await browser.close()
}
