/* Throwaway. The six pictures of the pull request, on a fresh demo. */
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'
const WEB = `http://localhost:${process.env.DEMO_WEB_PORT}`
const OUT = fileURLToPath(new URL('./pictures/', import.meta.url))
mkdirSync(OUT, { recursive: true })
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
  for (const [name, description] of [['onboarding-flow', 'Sign-up and first-run screens'], ['contrast-check', 'Can everybody read it']])
    await json('PUT', `/api/canvases/${id}/skills/${name}`, { description, markdown: description })
  for (const [i, [name, html]] of Object.entries(screens)) await json('POST', `/api/canvases/${id}/frames`, { name, html, x: Number(i) * 380, y: 0, width: 330, height: 480 })
  return id as string
}, [['Today', SCREEN('Good morning')], ['Calls', SCREEN('Three calls')], ['Notes', SCREEN('All your notes')]] as [string, string][])
const row = (name: string) => `::-p-xpath(//*[@data-layers-panel]//*[@role="treeitem"][.//*[normalize-space(.)="${name}"]])`
const shot = async (name: string) => { await p.mouse.move(700, 895); await wait(500); await p.screenshot({ path: `${OUT}${name}.png` as `${string}.png` }); console.log(name) }
const ask = async () => { await p.keyboard.press('/'); await p.waitForSelector(`${LINE}[data-side]:not(.opacity-0)`); await wait(300) }
/* a poster, drawn here */
const png = await p.evaluate(async () => {
  const c = Object.assign(document.createElement('canvas'), { width: 300, height: 400 }); const g = c.getContext('2d')!
  g.fillStyle = 'rgb(230 96 60)'; g.fillRect(0, 0, 300, 400); g.fillStyle = 'white'; g.beginPath(); g.arc(150, 170, 90, 0, 7); g.fill()
  return c.toDataURL('image/png').split(',')[1]!
})
writeFileSync('/tmp/poster.png', Buffer.from(png, 'base64'))
const open = async (theme: string) => {
  await p.evaluate((theme) => { localStorage.setItem('doop-theme', theme); localStorage.setItem('doop-locale', 'en'); localStorage.setItem('doop:onboarding', '{"dismissed":true}') }, theme)
  await p.goto(`${WEB}/c/${id}`)
  await p.waitForSelector('[data-frame-surface]')
  await wait(1500)
  await p.locator(row('Today')).click()
  for (let i = 0; i < 3; i++) { await p.keyboard.press('ArrowRight'); await wait(250) }
  await p.locator(row('Title')).click()
  await wait(500)
  await p.evaluate(() => (document.activeElement as HTMLElement).blur())
}
await open('light')
await p.waitForSelector('[data-ask-hint]')
await shot('first-time-light')
for (const theme of ['light', 'dark']) {
  if (theme === 'dark') await open(theme)
  await ask()
  await p.keyboard.type('/')
  await p.waitForSelector(`${LINE} [role="option"]`)
  await shot(`skills-${theme}`)
  await p.keyboard.press('Escape')
  await p.keyboard.press('Backspace')
  await p.keyboard.type('like on this poster')
  const chooser = p.waitForFileChooser()
  await p.click(`${LINE} [data-ask-beside-attach]`)
  await (await chooser).accept(['/tmp/poster.png'])
  await p.waitForSelector(`${LINE} [data-ask-chip]`)
  await shot(`picture-${theme}`)
  /* it goes, or the next picture would say that it did not stay */
  await p.click(`${LINE} [data-ask-chip] button`)
  for (let i = 0; i < 40; i++) await p.keyboard.press('Backspace')
  if (theme === 'light') {
    await p.keyboard.type('bigger, and closer to the edge')
    await wait(900)
    await open('light')
    await ask()
    await p.waitForSelector('[data-ask-beside-kept]')
    await shot('kept-light')
    for (let i = 0; i < 40; i++) await p.keyboard.press('Backspace')
  }
  await p.keyboard.press('Escape')
}
await b.close()
