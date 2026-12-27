/* Throwaway. The fifteen pictures of the pull request, on a fresh demo: five scenes at
   1440 in light, 1440 in dark and 1024 in light. Demo data only. */
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import puppeteer, { type Page } from 'puppeteer-core'
const WEB = `http://localhost:${process.env.DEMO_WEB_PORT}`
const OUT = process.env.OUT ?? fileURLToPath(new URL('./', import.meta.url))
mkdirSync(OUT, { recursive: true })
const b = await puppeteer.launch({ executablePath: process.env.CHROME_PATH, headless: true, args: ['--no-sandbox'] })
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control'
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const p = await b.newPage()
await p.evaluateOnNewDocument('globalThis.__name = (f) => f')
await p.goto(WEB)
const id = await p.evaluate(async () => {
  const init = { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' }) }
  await fetch('/api/auth/sign-in/email', init)
  localStorage.setItem('doop-locale', 'en')
  localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  return (await (await fetch('/api/canvases')).json()).find((c: { name: string }) => c.name.startsWith('Fieldnote — Web')).id
})
/* a page that was still drawing gives the picture before: take two */
const shot = async (p: Page, name: string) => { await p.screenshot(); await wait(150); await p.screenshot({ path: `${OUT}/${name}.png` as `${string}.png` }) }
async function open(p: Page, theme: string, width: number, tab = 'agent') {
  await p.setViewport({ width, height: 900 })
  await p.evaluate((theme, tab) => { localStorage.setItem('doop-theme', theme); localStorage.setItem('doop:right-tab', tab) }, theme, tab)
  await p.goto(`${WEB}/c/${id}`)
  await p.waitForSelector('[data-editor-bar]')
  /* nobody's pointer rests on the page */
  await p.mouse.move(width / 2, 895)
  await wait(1500)
}
/** The title of the Dashboard frame: it stands in the room between the two columns at both widths. */
async function pickTitle(p: Page) {
  const at = await p.evaluate(() => {
    const title = [...document.querySelectorAll('[data-frame-title]')].find((el) => el.textContent?.startsWith('Dashboard'))!
    const { left, bottom } = title.getBoundingClientRect()
    const frame = [...document.querySelectorAll('[data-frame-surface]')].map((el) => el.getBoundingClientRect()).find((box) => Math.abs(box.left - left) < 12 && box.top >= bottom - 12)!
    return { x: frame.left + frame.width * 0.22, y: frame.top + frame.height * 0.055 }
  })
  await p.keyboard.down(MOD)
  await p.mouse.click(at.x, at.y)
  await p.keyboard.up(MOD)
  await p.waitForSelector('[data-right-column="agent"] [data-ask-field] [data-ask-chip]')
  await p.mouse.move(640, 895)
  await wait(900)
}
const SIZES = [['light', 1440], ['dark', 1440], ['light', 1024]] as const
for (const [theme, width] of SIZES) {
  /* yesterday's plan is the open thread, and it waits for an answer */
  await open(p, theme, width)
  await shot(p, `plan-${width}-${theme}`)
  await p.click('[data-ask-new]')
  await p.waitForSelector('[data-ask-thread]', { hidden: true })
  await p.evaluate(() => (document.activeElement as HTMLElement).blur())
  await p.mouse.move(width / 2, 895)
  await wait(500)
  await shot(p, `empty-${width}-${theme}`)
  await open(p, theme, width, 'settings')
  await p.click('[data-frame-title]')
  await p.mouse.move(width / 2, 895)
  await wait(700)
  await shot(p, `settings-${width}-${theme}`)
}
/* what a commenter sees, in a browser of their own */
await p.evaluate((id) => fetch(`/api/canvases/${id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: '{"linkAccess":"comment"}' }), id)
const kim = await (await b.createBrowserContext()).newPage()
await kim.evaluateOnNewDocument('globalThis.__name = (f) => f')
await kim.goto(WEB)
await kim.evaluate(async () => {
  const body = JSON.stringify({ email: `kim${Date.now()}@fieldnote.example`, password: 'fieldnote-demo-only', name: 'Kim Reyes' })
  await fetch('/api/auth/sign-up/email', { method: 'POST', headers: { 'content-type': 'application/json' }, body })
  localStorage.setItem('doop-locale', 'en')
  localStorage.setItem('doop:onboarding', '{"dismissed":true}')
})
for (const [theme, width] of SIZES) {
  await open(kim, theme, width)
  await kim.click('[data-head-comments]')
  await kim.waitForSelector('[data-right-column] [data-column-close]')
  await kim.mouse.move(width / 2, 895)
  await wait(700)
  await shot(kim, `commenter-${width}-${theme}`)
}
/** Puts away the plan that waits, so that the square is cyan while the agent works. */
async function putAway() {
  await open(p, 'light', 1440)
  await p.click('[data-ask-plan="proposed"] ::-p-text(Cancel)')
  await p.waitForFunction(() => !document.querySelector('[data-agents="needs_input"]'), { timeout: 20000 })
}
for (const [theme, width] of SIZES) {
  await putAway()
  await open(p, theme, width)
  if (await p.$('[data-ask-thread]')) await p.click('[data-ask-new]')
  await pickTitle(p)
  await p.focus('[data-ask-field] textarea')
  await p.keyboard.type('Make this page calmer, with one call to action')
  await p.keyboard.press('Enter')
  await p.waitForSelector('[data-agents="running"]')
  await p.waitForSelector('[data-ask-thread] [data-ask-state="running"]')
  await wait(350)
  await p.screenshot({ path: `${OUT}/work-${width}-${theme}.png` as `${string}.png` })
  console.log(theme, width, await p.$$eval('[data-ask-thread] [data-ask-state]', (l) => l.map((e) => e.getAttribute('data-ask-state'))))
  /* it answers with a plan */
  await p.waitForSelector('[data-agents="needs_input"]', { timeout: 20000 })
}
await b.close()
console.log('fifteen pictures')
