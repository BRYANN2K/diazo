/* Throwaway. Three moments of the editor, on the interface of before and on the new one. */
import { mkdirSync } from 'node:fs'
import puppeteer from 'puppeteer-core'
const WEB = `http://localhost:${process.env.DEMO_WEB_PORT}`
const OUT = 'trial-out/'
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
const make = () => p.evaluate(async (small) => {
  const json = async (method: string, url: string, body?: object) => (await fetch(url, { method, headers: { 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })).json()
  await json('POST', '/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' })
  const id = (await json('POST', '/api/canvases', { name: 'Mobile app' })).id
  for (const [i, [name, html]] of small.entries()) await json('POST', `/api/canvases/${id}/frames`, { name, html, x: i * 380, y: 0, width: 330, height: 480 })
  return id
}, [['Today', SCREEN('Good morning')], ['Calls', SCREEN('Three calls')], ['Notes', SCREEN('All your notes')]] as [string, string][])
const row = (name: string) => `::-p-xpath(//*[@data-layers-panel]//*[@role="treeitem"][.//*[normalize-space(.)="${name}"]])`
const shot = async (name: string) => { await p.mouse.move(700, 895); await wait(700); await p.screenshot({ path: `${OUT}${name}.png` as `${string}.png` }); console.log('ok', name) }
const pick = async () => {
  await p.locator(row('Today')).click()
  for (let i = 0; i < 3; i++) { await p.keyboard.press('ArrowRight'); await wait(250) }
  await p.locator(row('Title')).click()
  await wait(500)
  await p.evaluate(() => (document.activeElement as HTMLElement).blur())
}
try {
  for (const theme of ['light', 'dark']) {
    /* a canvas of its own and an empty browser: nothing is remembered from the other theme */
    await p.goto(WEB)
    const app = await make()
    await p.evaluate((theme) => { localStorage.clear(); localStorage.setItem('doop-theme', theme); localStorage.setItem('doop-locale', 'en'); localStorage.setItem('doop:onboarding', '{"dismissed":true}') }, theme)
    await p.goto(`${WEB}/c/${app}`)
    await p.waitForSelector('[data-frame-surface]')
    await wait(2000)
    const isNew = !!(await p.$('[data-right-column]'))
    console.log(theme, isNew ? 'the new interface' : 'the interface of before')
    await shot(`opened-${theme}`)
    if (!(await p.$('[data-layers-panel]'))) { await p.keyboard.press('l'); await p.waitForSelector('[data-layers-panel]') }
    await pick()
    if (isNew) await p.locator('::-p-xpath(//*[@data-right-column]//*[@role="tab"][starts-with(normalize-space(.), "Settings")])').click()
    await p.evaluate(() => (document.activeElement as HTMLElement).blur())
    await shot(`picked-${theme}`)
    /* asking about the same text: the sheet of before is on ⌘/, the line of now on / */
    if (isNew) await p.keyboard.press('/')
    else { await p.keyboard.down('Control'); await p.keyboard.press('/'); await p.keyboard.up('Control') }
    await wait(900)
    await p.keyboard.type('Say good morning with the name of the person')
    await shot(`asked-${theme}`)
  }
} catch (e) {
  await p.screenshot({ path: `${OUT}error.png` })
  console.log(await p.evaluate(() => document.body.innerText.slice(0, 1500)))
  throw e
} finally {
  await b.close()
}
process.exit(0)
