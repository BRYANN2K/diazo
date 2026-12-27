/* Throwaway. Before and after at 900px and under, pixel by pixel, on the demo.
   BEFORE and AFTER are two builds (dist folders); WIDTH is one width. */
import { mkdirSync, writeFileSync } from 'node:fs'
import puppeteer, { type Page } from 'puppeteer-core'
import { preview } from 'vite'
const { BEFORE, AFTER, DEMO_API_PORT, DEMO_WEB_PORT, CHROME_PATH } = process.env
if (!BEFORE || !AFTER || !DEMO_API_PORT || !DEMO_WEB_PORT || !CHROME_PATH) throw new Error('set BEFORE, AFTER, DEMO_API_PORT, DEMO_WEB_PORT and CHROME_PATH')
const width = Number(process.env.WIDTH ?? 390)
const serve = async (outDir: string) => {
  const api = `http://localhost:${DEMO_API_PORT}`
  const headers = { origin: `http://localhost:${DEMO_WEB_PORT}` }
  const server = await preview({ configFile: false, logLevel: 'error', appType: 'spa', build: { outDir }, preview: { port: 0, proxy: { '/api': { target: api, headers }, '/i': { target: api }, '/ws': { target: `ws://localhost:${DEMO_API_PORT}`, ws: true } } } })
  return { url: server.resolvedUrls!.local[0]!.replace(/\/$/, ''), close: () => server.close() }
}
const before = await serve(BEFORE)
const after = await serve(AFTER)
const browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: true, args: ['--no-sandbox'] })
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
const sheet = async (p: Page) => { await p.keyboard.press('l'); await p.waitForSelector('[role="dialog"] [data-layers-view]'); await wait(700) }
const ask = async (p: Page) => { await p.click('[data-ask]'); await p.waitForSelector('[role="dialog"] [data-ask-field]'); await wait(700) }
/** A row of "…", counted from its end, where the views of Ask are. */
const more = (back: number) => async (p: Page) => {
  await p.click('[data-editor-more]')
  await p.waitForSelector('[data-editor-menu] [role^="menuitem"]')
  await wait(400)
  const rows = await p.$$('[data-editor-menu] > [role^="menuitem"]')
  await rows.at(-back)!.click()
  await p.waitForSelector('[role="dialog"] [data-ask-view]')
}
const STATES: Record<string, (p: Page) => Promise<unknown>> = {
  rest: async () => {},
  picked: (p) => p.click('[data-frame-title]'),
  layers: sheet,
  'layers, menu of views': async (p) => { await sheet(p); await p.click('[data-layers-view]') },
  Ask: ask,
  'Ask, a new thread': async (p) => { await ask(p); await p.click('[data-ask-new]') },
  'Ask, a menu of the field': async (p) => { await ask(p); await p.focus('[data-ask-field] textarea'); await p.keyboard.type('/') },
  'Ask, a frame picked': async (p) => { await p.click('[data-frame-title]'); await wait(800); await p.click('[role="dialog"] button[aria-label*="lose"]'); await wait(500); await ask(p) },
  'Ask closed again': async (p) => { await ask(p); await p.keyboard.press('Escape') },
  'one run': async (p) => { await more(5)(p); await p.waitForSelector('[data-run-row]'); await p.click('[data-run-row]') },
  runs: more(5),
  activity: more(4),
  memory: more(3),
  usage: more(2),
  comments: more(1),
  'the menu "…"': (p) => p.click('[data-editor-more]'),
  'the main menu, View': async (p) => { await p.click('[data-canvas-title] [aria-haspopup="menu"]'); await wait(400); await (await p.waitForSelector('::-p-xpath(//*[@role="menuitem"][.="View"])'))!.click() },
}
/* one clock for all the pictures: "5m ago" must not become "6m ago" between two. It still
   goes on by a millisecond at each look, or the second of two requests would be the first */
const NOW = Date.now()
let id = ''
async function shoot(url: string, theme: string, act: (p: Page) => Promise<unknown>) {
  const context = await browser.createBrowserContext()
  const p = await context.newPage()
  p.setDefaultTimeout(8000)
  await p.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await p.evaluateOnNewDocument((now) => { let at = now; Date.now = () => at++ }, NOW)
  await p.evaluateOnNewDocument((theme) => { localStorage.setItem('doop-locale', 'en'); localStorage.setItem('doop-theme', theme); localStorage.setItem('doop:onboarding', '{"dismissed":true}') }, theme)
  await p.setViewport({ width, height: 844, isMobile: width < 500, hasTouch: width < 500 })
  await p.goto(url)
  const got = await p.evaluate(async () => {
    const res = await fetch('/api/auth/sign-in/email', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' }) })
    return { status: res.status, list: await (await fetch('/api/canvases')).json() }
  })
  if (got.status !== 200) throw new Error(`sign in: ${got.status}`)
  id ||= got.list.find((c: { name: string }) => c.name.startsWith('Fieldnote — Web')).id
  await p.goto(`${url}/c/${id}`)
  await p.waitForSelector('[data-frame-title]')
  await wait(900)
  await act(p).catch(async (error) => { mkdirSync('/tmp/dia94-phone', { recursive: true }); await p.screenshot({ path: '/tmp/dia94-phone/lost.png' }); throw error })
  await wait(800)
  /* the picture is the one the screen holds: two the same in a row, or the last of twelve */
  let png = await p.screenshot({ encoding: 'base64' })
  for (let i = 0; i < 12; i++) { await wait(200); const next = await p.screenshot({ encoding: 'base64' }); const still = next === png; png = next; if (still) break }
  await context.close()
  return png as string
}
const lab = await browser.newPage()
await lab.evaluate('globalThis.__name = (f) => f')
const compare = (a: string, b: string) =>
  lab.evaluate(async (a, b) => {
    const read = async (src: string) => { const i = new Image(); i.src = 'data:image/png;base64,' + src; await i.decode(); const c = new OffscreenCanvas(i.width, i.height).getContext('2d')!; c.drawImage(i, 0, 0); return { w: i.width, d: c.getImageData(0, 0, i.width, i.height).data } }
    const [x, y] = [await read(a), await read(b)]
    let count = 0, box = [1e9, 1e9, 0, 0]
    for (let i = 0; i < x.d.length; i += 4) if ([0, 1, 2].some((k) => Math.abs(x.d[i + k]! - y.d[i + k]!) > 3)) { count++; const at = i / 4, cx = at % x.w, cy = Math.floor(at / x.w); box = [Math.min(box[0]!, cx), Math.min(box[1]!, cy), Math.max(box[2]!, cx), Math.max(box[3]!, cy)] }
    return { count, box: count ? box : null }
  }, a, b)
/* one for nothing on each side: the first page of a fresh demo is slower than all the others,
   and the agent that filled it stays among the faces for a while: wait until it has left */
await shoot(before.url, 'light', (p) => p.waitForFunction(() => !document.querySelector('[data-slot="avatar"][data-who="agent"]'), { timeout: 240_000, polling: 500 }))
await shoot(after.url, 'light', async () => {})
let bad = 0
const only = process.env.ONLY?.split('|')
for (const [name, act] of Object.entries(STATES)) {
  if (only && !only.includes(name)) continue
  const theme = name === 'Ask' || name === 'runs' || name === 'layers' ? 'dark' : 'light'
  /* one at a time: two sessions on one canvas would show each other's face */
  const a = await shoot(before.url, theme, act)
  await wait(300)
  const b = await shoot(after.url, theme, act)
  await wait(300)
  const { count, box } = await compare(a, b)
  if (count) { bad++; const out = import.meta.dirname; writeFileSync(`${out}/NO-${width}-${name.replace(/\W+/g, '-')}-before.png`, a, 'base64'); writeFileSync(`${out}/NO-${width}-${name.replace(/\W+/g, '-')}-after.png`, b, 'base64') }
  console.log(`${count ? 'NO ' : 'ok '} ${width}px, ${name}, ${theme}: ${count} pixels differ${box ? ` in ${box}` : ''}`)
}
await browser.close(); await before.close(); await after.close()
process.exit(bad ? 1 : 0)
