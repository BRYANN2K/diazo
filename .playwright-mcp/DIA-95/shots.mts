/* Throwaway. The ten pictures of the pull request, on a fresh demo. */
import { fileURLToPath } from 'node:url'
import puppeteer, { type Page } from 'puppeteer-core'
const WEB = `http://localhost:${process.env.DEMO_WEB_PORT}`
const OUT = fileURLToPath(new URL('./pictures/', import.meta.url))
const b = await puppeteer.launch({ executablePath: process.env.CHROME_PATH, headless: true, args: ['--no-sandbox'] })
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const LINE = '[data-ask-beside]'
const p = await b.newPage()
await p.evaluateOnNewDocument('globalThis.__name = (f) => f')
await p.setViewport({ width: 1440, height: 900 })
await p.goto(WEB)
const card = (name: string, more: string) => `<div class="card" data-doop-name="${name}"><b>${name}</b><span>${more}</span></div>`
const SCREEN = (title: string) => `<!doctype html><html><head><style>body{margin:0;font:15px/1.4 Geist,system-ui,sans-serif;background:#f7f4ea;color:#17211c}main{padding:28px 24px}h1{font-size:30px;line-height:1.1;margin:4px 0 20px}.card{display:flex;flex-direction:column;background:#fff;border-radius:12px;padding:14px 16px;margin:0 0 12px}.card span{color:#66705f;font-size:13px}</style></head><body><main><small>Tuesday</small><h1 data-doop-name="Title">${title}</h1>${card('Onboarding call', 'Today at 14:00, 45 min')}${card('Discovery', 'Tomorrow at 10:30')}${card('Pricing survey', 'Friday at 16:15')}${card('Weekly notes', 'Friday at 17:00')}</main></body></html>`
const id = await p.evaluate(async (screens) => {
  const json = async (method: string, url: string, body: object) =>
    (await fetch(url, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json()
  await json('POST', '/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' })
  const { id } = await json('POST', '/api/canvases', { name: 'Mobile app' })
  for (const [i, [name, html]] of Object.entries(screens)) await json('POST', `/api/canvases/${id}/frames`, { name, html, x: Number(i) * 380, y: 0, width: 330, height: 480 })
  return id as string
}, [['Today', SCREEN('Good morning')], ['Calls', SCREEN('Three calls')], ['Notes', SCREEN('All your notes')]] as [string, string][])
const row = (name: string) => `::-p-xpath(//*[@data-layers-panel]//*[@role="treeitem"][.//*[normalize-space(.)="${name}"]])`
const blur = () => p.evaluate(() => (document.activeElement as HTMLElement).blur())
const pick = async (name: string) => { await p.locator(row(name)).click(); await wait(500); await blur() }
const ask = async (words: string) => { await p.keyboard.press('/'); await p.waitForSelector(`${LINE}[data-side]:not(.opacity-0)`); await p.keyboard.type(words); await wait(900) }
const shot = async (name: string) => { await p.mouse.move(700, 895); await wait(300); await p.screenshot({ path: `${OUT}${name}.png` as `${string}.png` }); console.log(name, await p.$eval(LINE, (el) => el.getAttribute('data-side'))) }
const shut = async () => { for (let i = 0; i < 2 && (await p.$(LINE)); i++) await p.keyboard.press('Escape'); await wait(300) }
for (const theme of ['light', 'dark']) {
  await p.evaluate((theme) => { localStorage.setItem('doop-theme', theme); localStorage.setItem('doop-locale', 'en'); localStorage.setItem('doop:onboarding', '{"dismissed":true}') }, theme)
  await p.goto(`${WEB}/c/${id}`)
  await p.waitForSelector('[data-frame-surface]')
  await wait(1800)
  await p.locator(row('Today')).click()
  for (let i = 0; i < 3; i++) { await p.keyboard.press('ArrowRight'); await wait(250) }
  await pick('Title')
  await ask('bigger')
  await shot(`under-${theme}`)
  await shut()
  await pick('Weekly notes')
  /* lower in the view: no room is left under it */
  const pan = async (deltaY: number) => { await p.mouse.move(900, 700); await p.mouse.wheel({ deltaY }); await wait(400) }
  await pan(-230)
  await ask('in green')
  await shot(`above-${theme}`)
  await shut()
  await pan(230)
  await p.keyboard.press('Escape')
  await p.keyboard.press('Escape')
  await wait(300)
  await ask('')
  await shot(`page-${theme}`)
  await shut()
  const mod = process.platform === 'darwin' ? 'Meta' : 'Control'
  await p.keyboard.down(mod); await p.keyboard.press('a'); await p.keyboard.up(mod)
  await wait(500)
  await ask('same spacing')
  await shot(`three-frames-${theme}`)
  await shut()
  await p.keyboard.press('Escape')
  await pick('Title')
  /* the network goes: what one types gets no answer */
  await (p as Page).setOfflineMode(true)
  await p.keyboard.press('/')
  await p.waitForSelector(`${LINE}[data-side]:not(.opacity-0)`)
  if (!(await p.$eval(`${LINE} textarea`, (el) => (el as HTMLTextAreaElement).value))) await p.keyboard.type('bigger')
  await p.keyboard.press('Enter')
  await p.waitForSelector('[data-ask-beside-problem]')
  await wait(900)
  await shot(`error-${theme}`)
  await p.setOfflineMode(false)
}
await b.close()
