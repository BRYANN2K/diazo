/* Throwaway. The pictures of the pull request, on a fresh demo: what Maya sees while Inês pulls a slider and has not
   let go, in the two themes. Demo data only, on a canvas of its own. */
import { existsSync, mkdirSync } from 'node:fs'
import puppeteer, { type Page } from 'puppeteer-core'

const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const OUT = process.env.OUT ?? '.playwright-mcp/DIA-165'
const CHROME = process.env.CHROME_PATH
if (!CHROME || !existsSync(CHROME)) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
mkdirSync(OUT, { recursive: true })
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))

const slider = (name: string, value: number, ends: string) =>
  `<style data-doop-slider="${name}" data-by="Claude Code" ${ends}>:root{--${name.toLowerCase()}:${value}}</style>`
const PART = 'data-min="0" data-max="100" data-step="1" data-unit="%"'
const LANDSCAPE = `<!doctype html><html><head><title>Lake</title>
${slider('Time', 16, 'data-min="5" data-max="21" data-step="0.25" data-unit="time"')}
${slider('Water', 38, PART)}${slider('Mist', 31, PART)}${slider('Wind', 12, 'data-min="0" data-max="40" data-step="1" data-unit=" km/h"')}
<style>
:root{--late:clamp(0,calc((var(--time) - 13)/8),1)}
body{margin:0;height:100vh;overflow:hidden;position:relative;background:linear-gradient(color-mix(in srgb,#7a6aa8 calc(var(--late)*100%),#9fc9e8),color-mix(in srgb,#f2a65a calc(var(--late)*100%),#eaf4f6) 62%)}
.sun{position:absolute;width:110px;height:110px;border-radius:50%;background:#fff1b8;left:calc((var(--time) - 5)/16*82% + 4%);top:calc(70px + (var(--time) - 13)*(var(--time) - 13)*5px)}
svg{position:absolute;inset:0;width:100%;height:100%}
.water{position:absolute;inset:auto 0 0;height:calc(var(--water)*1%);background:linear-gradient(#2f7f86,#123f52);overflow:hidden}
.water i{position:absolute;left:-10%;width:120%;height:3px;border-radius:2px;background:#ffffff55;transform:rotate(calc(var(--wind)*.12deg))}
.mist{position:absolute;left:0;right:0;top:34%;height:40%;background:linear-gradient(transparent,#fff,transparent);opacity:calc(var(--mist)/100)}
.reed{position:absolute;bottom:0;width:6px;height:210px;background:#1c3a2c;border-radius:3px;transform-origin:bottom;transform:rotate(calc(var(--wind)*1.1deg))}
</style></head><body><div class="sun"></div>
<svg viewBox="0 0 960 640" preserveAspectRatio="none"><path d="M0 420 L170 210 L300 340 L470 150 L690 360 L820 250 L960 380 V640 H0Z" fill="#5d7390"/><path d="M0 470 L220 340 L420 440 L640 330 L960 450 V640 H0Z" fill="#35525c"/></svg>
<div class="water"><i style="top:18%"></i><i style="top:36%"></i><i style="top:60%"></i></div><div class="mist"></div>
<div class="reed" style="left:70px"></div><div class="reed" style="left:96px;height:160px"></div><div class="reed" style="left:128px;height:240px"></div></body></html>`

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
const post = (page: Page, url: string, data: object) =>
  page.evaluate(
    async (url, body) => {
      const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body })
      if (!res.ok) throw new Error(`${url}: ${res.status}`)
      return res.json()
    },
    url,
    JSON.stringify(data),
  )
async function person(url: string, body: object) {
  const page = await (await browser.createBrowserContext()).newPage()
  page.setDefaultTimeout(20_000)
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.setViewport({ width: 1440, height: 900 })
  await page.goto(WEB)
  await page.evaluate(() => {
    localStorage.setItem('doop-locale', 'en')
    localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  })
  await post(page, url, body)
  return page
}
/** A canvas opens on Agent. What is read here is in Settings, the tab beside it. */
async function settings(page: Awaited<ReturnType<typeof person>>) {
  const tab = '[data-right-column] [role="tab"][id$="-trigger-settings"]'
  await page.bringToFront()
  await page.locator(tab).click()
  await page.waitForSelector(`${tab}[aria-selected="true"]`)
}
const password = 'fieldnote-demo-only'
const maya = await person('/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password })
const ines = await person('/api/auth/sign-up/email', { email: 'ines@fieldnote.example', password, name: 'Inês' })
const canvas = await post(maya, '/api/canvases', { name: 'Lake at dusk' })
const lake = { name: 'Lake', width: 760, height: 560, html: LANDSCAPE }
const frame = await post(maya, `/api/canvases/${canvas.id}/frames`, lake)
await post(maya, `/api/canvases/${canvas.id}/members`, { email: 'ines@fieldnote.example' })
const ROW = '[data-tune-row="--time"]'
for (const page of [maya, ines]) {
  await page.goto(`${WEB}/c/${canvas.id}?frame=${frame.id}`)
  await settings(page)
  await page.waitForSelector(ROW)
}
await ines.bringToFront()
const row = (await (await ines.$(ROW))!.boundingBox())!
await ines.mouse.move(row.x + 100, row.y + 8)
await ines.mouse.down()
await ines.mouse.move(row.x + 100 + (row.width * 3.5) / 16, row.y + 8, { steps: 8 })
await maya.bringToFront()
await maya.waitForSelector(`${ROW} [aria-valuetext="19:30"]`)
for (const theme of ['light', 'dark']) {
  await maya.evaluate((theme) => document.documentElement.classList.toggle('dark', theme === 'dark'), theme)
  await maya.mouse.move(700, 780)
  await maya.evaluate(() => document.fonts.ready.then(() => undefined))
  await wait(900)
  await maya.waitForSelector(`${ROW} [aria-valuetext="19:30"]`)
  const { html } = await maya.evaluate((id) => fetch(`/api/frames/${id}`).then((res) => res.json()), frame.id)
  if (!html.includes('--time:16')) throw new Error('it is saved: the hand has let go')
  await maya.screenshot({ path: `${OUT}/${theme}.png` })
  console.log(`${theme}.png`)
}
await browser.close()
