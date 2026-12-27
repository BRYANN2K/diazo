/* Throwaway. The two pictures of the pull request, on a fresh demo: a canvas of its own, demo data only. */
import { existsSync, mkdirSync } from 'node:fs'
import puppeteer, { type Page } from 'puppeteer-core'

const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const OUT = process.env.OUT ?? '.playwright-mcp/DIA-164'
const CHROME = process.env.CHROME_PATH
if (!CHROME || !existsSync(CHROME)) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
mkdirSync(OUT, { recursive: true })
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
const slider = (name: string, value: number, ends: string) =>
  `<style data-doop-slider="${name}" data-by="Claude Code" ${ends}>:root{--${name.toLowerCase()}:${value}}</style>`
const FACE = '500 1px Georgia, serif'
/* `wide` is the room of the title on a phone: between its width at 72 and at 73 */
const poster = (wide: number) => `<!doctype html><html><head><title>Harbour</title>
${slider('Title', 48, 'data-min="24" data-max="96" data-step="1"')}${slider('Mist', 31, 'data-min="0" data-max="100" data-step="1" data-unit="%"')}<style>
body{margin:0;height:100vh;position:relative;overflow:hidden;background:linear-gradient(#bcd7dc,#eef3ee 58%,#2f6f78 58%,#163f4c)}
.card{position:absolute;left:32px;top:40px;width:640px;overflow:hidden;color:#12343f}
h1{margin:0;font:${FACE};font-size:calc(var(--title)*1px);line-height:1.25;white-space:nowrap}
p{margin:10px 0 0;font:18px Georgia,serif}
.mist{position:absolute;left:0;right:0;top:44%;height:26%;background:linear-gradient(transparent,#fff,transparent);opacity:calc(var(--mist)/100)}
.hull{position:absolute;top:52%;width:150px;height:34px;background:#12343f;border-radius:4px 4px 60px 60px}
.mast{position:absolute;top:34%;width:5px;height:19%;background:#12343f}
@media (max-width:400px){.card{left:24px;width:${wide}px}}</style></head><body>
<div class="card"><h1>Harbour</h1><p>Boats leave at ten.</p></div>
<i class="mast" style="left:470px"></i><i class="hull" style="left:400px"></i><i class="mast" style="left:640px"></i><i class="hull" style="left:570px"></i><div class="mist"></div></body></html>`

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
const page = await browser.newPage()
page.setDefaultTimeout(20_000)
await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
await page.setViewport({ width: 1240, height: 720, deviceScaleFactor: 2 })
await page.goto(WEB)
const em = await page.evaluate((face) => {
  const c = document.createElement('canvas').getContext('2d')!
  c.font = face.replace('1px', '100px')
  return c.measureText('Harbour').width / 100
}, FACE)
const path = await page.evaluate(async (html) => {
  localStorage.setItem('doop-locale', 'en')
  localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  const post = async (url: string, data: object) => {
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) })
    if (!res.ok) throw new Error(`${url}: ${res.status}`)
    return res.json()
  }
  await post('/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' })
  const canvas = await post('/api/canvases', { name: 'Harbour poster' })
  const frame = await post(`/api/canvases/${canvas.id}/frames`, { name: 'Harbour', width: 760, height: 560, html })
  return `${canvas.id}?frame=${frame.id}`
}, poster(em * 72.5 - 1))
/** A canvas opens on Agent. What is read here is in Settings, the tab beside it. */
async function settings(page: Page) {
  const tab = '[data-right-column] [role="tab"][id$="-trigger-settings"]'
  await page.bringToFront()
  await page.locator(tab).click()
  await page.waitForSelector(`${tab}[aria-selected="true"]`)
}
await page.goto(`${WEB}/c/${path}`)
await settings(page)
await page.waitForSelector('[data-tune-break="past"]')
await page.focus('[data-tune-row="--title"] [role="slider"]')
for (let at = 48; at < 78; at++) await page.keyboard.press('ArrowRight')
await page.waitForSelector('::-p-text(Past 72, the title is cut on a phone.)')
await page.evaluate(() => (document.activeElement as HTMLElement).blur())
for (const theme of ['light', 'dark']) {
  await page.evaluate((theme) => document.documentElement.classList.toggle('dark', theme === 'dark'), theme)
  await page.mouse.move(330, 600) // on the empty canvas: on a tool of the bar, its tip covers the line above
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  await wait(900)
  await page.screenshot({ path: `${OUT}/in-the-red-${theme}.png` })
  console.log(`in-the-red-${theme}.png`)
}
await browser.close()
