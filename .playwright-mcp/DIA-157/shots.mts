/* Throwaway. The pictures of the pull request, on a fresh demo: a canvas of its own, demo data only. */
import { existsSync, mkdirSync } from 'node:fs'
import puppeteer, { type Page } from 'puppeteer-core'

const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const OUT = process.env.OUT ?? '.playwright-mcp/DIA-157'
const CHROME = process.env.CHROME_PATH
if (!CHROME || !existsSync(CHROME)) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
mkdirSync(OUT, { recursive: true })
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))

const slider = (name: string, value: number, ends: string) =>
  `<style data-doop-slider="${name}" data-by="Claude Code" ${ends}>:root{--${name.toLowerCase()}:${value}}</style>`
const other = (name: string, kind: string, value: string, options = '') =>
  `<style data-doop-slider="${name}" data-kind="${kind}" ${options && `data-options="${options}"`} data-by="Claude Code">:root{--${name.toLowerCase()}:${value}}</style>`
const PART = 'data-min="0" data-max="100" data-step="1" data-unit="%"'
const LANDSCAPE = `<!doctype html><html><head><title>Lake</title>
${slider('Time', 16, 'data-min="5" data-max="21" data-step="0.25" data-unit="time"')}
${slider('Water', 38, PART)}
${other('Colour', 'colour', '#2F7F86', '#2F7F86,#1D4E89,#E8C46A,#8A3324')}${other('Season', 'choice', 'summer', 'Summer,Winter')}
${other('Birds', 'switch', 'on')}${other('Sign', 'word', '"Brightside"')}
<style>
:root{--late:clamp(0,calc((var(--time) - 13)/8),1)}
body{margin:0;height:100vh;overflow:hidden;position:relative;background:linear-gradient(color-mix(in srgb,#7a6aa8 calc(var(--late)*100%),#9fc9e8),color-mix(in srgb,#f2a65a calc(var(--late)*100%),#eaf4f6) 62%)}
.sun{position:absolute;width:110px;height:110px;border-radius:50%;background:#fff1b8;left:calc((var(--time) - 5)/16*82% + 4%);top:calc(70px + (var(--time) - 13)*(var(--time) - 13)*5px)}
svg{position:absolute;inset:0;width:100%;height:100%}
.water{position:absolute;inset:auto 0 0;height:calc(var(--water)*1%);background:linear-gradient(var(--colour),color-mix(in srgb,var(--colour) 45%,#0b1c28));overflow:hidden}
.water i{position:absolute;left:-10%;width:120%;height:3px;border-radius:2px;background:#ffffff55;transform:rotate(calc(1.5deg))}
.mist{position:absolute;left:0;right:0;top:34%;height:40%;background:linear-gradient(transparent,#fff,transparent);opacity:.3}
.birds{position:absolute;left:90px;top:90px;font:600 30px system-ui;color:#22323c;letter-spacing:14px;display:none}
.sign{position:absolute;left:390px;bottom:70px;padding:12px 22px;background:#f6efe0;border-radius:4px;font:600 26px system-ui;color:#22323c;box-shadow:0 60px 0 -28px #4a3a28}.sign::after{content:var(--sign)}
@container style(--birds: on){.birds{display:block}}
@container style(--season: winter){svg path{fill:#dfe9ef}svg path+path{fill:#b9cbd6}}
.reed{position:absolute;bottom:0;width:6px;height:210px;background:#1c3a2c;border-radius:3px;transform-origin:bottom;transform:rotate(calc(13deg))}
</style></head><body><div class="sun"></div>
<svg viewBox="0 0 960 640" preserveAspectRatio="none"><path d="M0 420 L170 210 L300 340 L470 150 L690 360 L820 250 L960 380 V640 H0Z" fill="#5d7390"/><path d="M0 470 L220 340 L420 440 L640 330 L960 450 V640 H0Z" fill="#35525c"/></svg>
<div class="water"><i style="top:18%"></i><i style="top:36%"></i><i style="top:60%"></i></div><div class="mist"></div><div class="birds">v v v</div><div class="sign"></div>
<div class="reed" style="left:70px"></div><div class="reed" style="left:96px;height:160px"></div><div class="reed" style="left:128px;height:240px"></div></body></html>`

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
const page: Page = await browser.newPage()
page.setDefaultTimeout(20_000)
await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
await page.setViewport({ width: 1440, height: 900 })
await page.goto(WEB)
const canvasId = await page.evaluate(async (html) => {
  localStorage.setItem('doop-locale', 'en')
  localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  const post = async (url: string, data: object) => {
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) })
    if (!res.ok) throw new Error(`${url}: ${res.status}`)
    return res.json()
  }
  await post('/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' })
  const canvas = await post('/api/canvases', { name: 'Lake at dusk' })
  const frame = await post(`/api/canvases/${canvas.id}/frames`, { name: 'Lake', width: 760, height: 560, html: '' })
  const { secret } = await post('/api/agent-keys', { name: 'pictures' })
  /* an empty frame, drawn by the agent: its squares are white */
  const agent = async (frame_id: string, html: string) => {
    const res = await fetch('/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${secret}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'set_frame_html', arguments: { agent_name: 'Claude Code', frame_id, html } } }),
    })
    if (!res.ok || (await res.text()).includes('"isError":true')) throw new Error('the agent did not draw')
  }
  await agent(frame.id, html)
  /* then it goes on elsewhere, so the four squares of the lake are the yellow ones */
  const next = await post(`/api/canvases/${canvas.id}/frames`, { name: 'Harbour', width: 760, height: 560, x: 4000, y: 120, html: '' })
  await agent(next.id, '<h1>Harbour</h1>')
  return `${canvas.id}?frame=${frame.id}`
}, LANDSCAPE)
/** A canvas opens on Agent. What is read here is in Settings, the tab beside it. */
async function settings(page: Page) {
  const tab = '[data-right-column] [role="tab"][id$="-trigger-settings"]'
  await page.bringToFront()
  await page.locator(tab).click()
  await page.waitForSelector(`${tab}[aria-selected="true"]`)
}
await page.goto(`${WEB}/c/${canvasId}`)
await settings(page)
await page.waitForSelector('[data-tune-row="--sign"] input:not([aria-disabled])')
const shot = async (name: string) => {
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  await wait(600)
  await page.screenshot({ path: `${OUT}/${name}.png` })
  console.log(`${name}.png`)
}

const theme = (name: string) =>
  page.evaluate((isDark) => document.documentElement.classList.toggle('dark', isDark), name === 'dark')
await wait(2500)
await shot('1-five-kinds-light')
await theme('dark')
await shot('2-five-kinds-dark')
await theme('light')
const row = (name: string) => `[data-tune-row="--${name}"]`
await page.click(`${row('colour')} [aria-posinset="2"]`)
await page.click(`${row('season')} [aria-posinset="2"]`)
await page.click(`${row('birds')} [role="switch"]`)
await page.click(`${row('sign')} input`, { count: 3 })
await page.keyboard.type('Lakeside')
await page.keyboard.press('Enter')
/* the focus leaves the group: no ring but the one of the chosen colour */
await page.evaluate(() => (document.activeElement as HTMLElement).blur())
await wait(1500)
for (const name of ['light', 'dark']) {
  await theme(name)
  await page.mouse.move(700, 780)
  await wait(400)
  await page.hover(`${row('sign')} [data-tune-back]`)
  await page.waitForSelector('::-p-text(Back to Brightside)')
  await shot(`${name === 'light' ? 3 : 4}-set-by-you-${name}`)
}
await browser.close()
