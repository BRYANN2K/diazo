/* Throwaway. The pictures of the pull request, on a fresh demo. */
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'
const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const OUT = fileURLToPath(new URL('./pictures/', import.meta.url))
mkdirSync(OUT, { recursive: true })
const b = await puppeteer.launch({ executablePath: process.env.CHROME_PATH, headless: true, args: ['--no-sandbox'] })
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const p = await b.newPage()
p.setDefaultTimeout(15000)
await p.evaluateOnNewDocument('globalThis.__name = (f) => f')
await p.setViewport({ width: 1440, height: 900 })
await p.goto(WEB)
const card = (name: string, more: string) => `<div class="card" data-doop-name="${name}"><b>${name}</b><span>${more}</span></div>`
const STYLE = 'body{margin:0;font:15px/1.4 Geist,system-ui,sans-serif;background:#f7f4ea;color:#17211c}main{padding:28px 24px}h1{font-size:30px;line-height:1.1;margin:4px 0 20px}.card{display:flex;flex-direction:column;background:#fff;border-radius:12px;padding:14px 16px;margin:0 0 12px}.card span{color:#66705f;font-size:13px}'
const SCREEN = (title: string) => `<!doctype html><html><head><style>${STYLE}</style></head><body><main><small>Tuesday</small><h1 data-doop-name="Title">${title}</h1>${card('Onboarding call', 'Today at 14:00, 45 min')}${card('Discovery', 'Tomorrow at 10:30')}${card('Pricing survey', 'Friday at 16:15')}${card('Weekly notes', 'Friday at 17:00')}</main></body></html>`
const WIDE = (title: string, i: number) => `<!doctype html><html><head><style>${STYLE}main{padding:80px 120px}h1{font-size:88px}.card{padding:40px;font-size:32px}.card span{font-size:24px}body{background:${['#f7f4ea', '#e8f1ea', '#eaeef8', '#f8eaea'][i % 4]}}</style></head><body><main><h1>${title}</h1>${card('Onboarding call', 'Today at 14:00, 45 min')}${card('Discovery', 'Tomorrow at 10:30')}${card('Pricing survey', 'Friday at 16:15')}</main></body></html>`
const ids = await p.evaluate(async (small, wide) => {
  const json = async (method: string, url: string, body?: object) => (await fetch(url, { method, headers: { 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })).json()
  await json('POST', '/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' })
  const film = (await json('GET', '/api/canvases')).find((c: { name: string }) => c.name.startsWith('Fieldnote — Web')).id
  const app = (await json('POST', '/api/canvases', { name: 'Mobile app' })).id
  for (const [i, [name, html]] of small.entries()) await json('POST', `/api/canvases/${app}/frames`, { name, html, x: i * 380, y: 0, width: 330, height: 480 })
  const twelve = (await json('POST', '/api/canvases', { name: 'Web app, all screens' })).id
  for (const [i, [name, html]] of wide.entries()) await json('POST', `/api/canvases/${twelve}/frames`, { name, html, x: i * 1520, y: 0, width: 1440, height: 900 })
  return { film, app, twelve }
}, [['Today', SCREEN('Good morning')], ['Calls', SCREEN('Three calls')], ['Notes', SCREEN('All your notes')]] as [string, string][],
['Home', 'Calls', 'Notes', 'People', 'Search', 'Pricing', 'Sign in', 'Settings', 'Team', 'Billing', 'Reports', 'Help'].map((name, i) => [name, WIDE(name, i)] as [string, string]))
const row = (name: string) => `::-p-xpath(//*[@data-layers-panel]//*[@role="treeitem"][.//*[normalize-space(.)="${name}"]])`
const tab = (name: string) => `::-p-xpath(//*[@data-right-column]//*[@role="tab"][starts-with(normalize-space(.), "${name}")])`
const shot = async (name: string) => { await p.mouse.move(700, 895); await wait(600); await p.screenshot({ path: `${OUT}${name}.png` as `${string}.png` }); console.log(name) }
const open = async (id: string, theme: string, started: boolean, width = 1440) => {
  await p.setViewport({ width, height: 900 })
  await p.evaluate((theme, started) => { localStorage.setItem('doop-theme', theme); localStorage.setItem('doop-locale', 'en'); if (started) localStorage.removeItem('doop:onboarding'); else localStorage.setItem('doop:onboarding', '{"dismissed":true}') }, theme, started)
  await p.goto(`${WEB}/c/${id}`)
  await p.waitForSelector('[data-frame-surface]')
  await wait(1800)
}
for (const [theme, width] of [['light', 1440], ['dark', 1440], ['light', 1024]] as const) {
  const at = `${width}-${theme}`
  await open(ids.app, theme, true, width)
  await shot(`opened-with-getting-started-${at}`)
  await open(ids.app, theme, false, width)
  await shot(`opened-${at}`)
  await p.locator(row('Today')).click()
  for (let i = 0; i < 3; i++) { await p.keyboard.press('ArrowRight'); await wait(250) }
  await p.locator(row('Title')).click()
  await wait(500)
  await p.evaluate(() => (document.activeElement as HTMLElement).blur())
  await shot(`text-picked-agent-${at}`)
  await p.locator(tab('Settings')).click()
  await p.evaluate(() => (document.activeElement as HTMLElement).blur())
  await shot(`text-picked-settings-${at}`)
}
await open(ids.twelve, 'light', false)
/* the pictures of the frames are drawn after the first look */
await wait(8000)
await open(ids.twelve, 'light', false)
await shot('twelve-wide-frames-1440-light')
/* far out, for the one who decides: what is picked, a comment, the rulers, somebody else's pointer is not there */
await p.evaluate(async (id) => {
  const canvas = await (await fetch(`/api/canvases/${id}`)).json()
  await fetch(`/api/frames/${canvas.frames[4].id}/comments`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'A larger title?', x: 400, y: 300, snippet: '' }) })
  localStorage.setItem('doop:rulers', '1')
}, ids.twelve)
await open(ids.twelve, 'light', false)
await p.mouse.move(700, 450)
await p.keyboard.down('Control')
for (let i = 0; i < 25; i++) await p.mouse.wheel({ deltaY: 40 })
await p.keyboard.up('Control')
await p.locator(row('Calls')).click()
await wait(800)
await shot('at-2-percent-rulers-picked-comment')
await p.evaluate(() => localStorage.removeItem('doop:rulers'))
await open(ids.film, 'light', false)
await p.locator('::-p-xpath(//*[@data-page-id]//button[.="Launch film"])').click()
await wait(700)
await p.click('[data-canvas-title] [aria-haspopup="menu"]')
for (const name of ['View', 'Motion']) await p.locator(`::-p-xpath(//*[starts-with(@role,"menuitem")][starts-with(.,"${name}")])`).click()
await p.waitForSelector('[data-slot="motion-timeline"]')
await wait(1200)
await shot('timeline-head-1440-light')
await b.close()
