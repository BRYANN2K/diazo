/* Throwaway. Before and after at 900px and under, pixel by pixel, on the demo.
   BEFORE and AFTER are two builds (dist folders); WIDTH is one width. With ROLE set to
   view or comment, it is what somebody with that link sees at 1440, and nobody else. */
import { mkdirSync, writeFileSync } from 'node:fs'
import puppeteer, { type Page } from 'puppeteer-core'
import { preview } from 'vite'
const { BEFORE, AFTER, DEMO_API_PORT, DEMO_WEB_PORT, CHROME_PATH } = process.env
if (!BEFORE || !AFTER || !DEMO_API_PORT || !DEMO_WEB_PORT || !CHROME_PATH) throw new Error('set BEFORE, AFTER, DEMO_API_PORT, DEMO_WEB_PORT and CHROME_PATH')
const role = process.env.ROLE as 'view' | 'comment' | undefined
const width = Number(process.env.WIDTH ?? (role ? 1440 : 390))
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
const READER: Record<string, (p: Page) => Promise<unknown>> = {
  rest: async () => {},
  picked: (p) => p.click('[data-frame-title]'),
  'picked, and "/"': async (p) => { await p.click('[data-frame-title]'); await wait(300); await p.keyboard.press('/') },
}
const EDITOR: Record<string, (p: Page) => Promise<unknown>> = {
  rest: async () => {},
  picked: (p) => p.click('[data-frame-title]'),
  Ask: ask,
  'Ask, by its key': async (p) => { await p.keyboard.press('/'); await wait(900) },
  'Ask, by ⌘/': async (p) => { await p.keyboard.down('Meta'); await p.keyboard.press('/'); await p.keyboard.up('Meta'); await wait(900) },
  'Ask, a menu of the field': async (p) => { await ask(p); await p.focus('[data-ask-field] textarea'); await p.keyboard.type('/') },
  'Ask, the menu of the model': async (p) => { await ask(p); await p.click('[data-model-chip]') },
  'Ask, a frame picked': async (p) => { await p.click('[data-frame-title]'); await wait(800); await p.click('[role="dialog"] button[aria-label*="lose"]'); await wait(500); await ask(p) },
  'Ask closed again': async (p) => { await ask(p); await p.keyboard.press('Escape') },
  'the comments': more(1),
}
const STATES = role ? READER : EDITOR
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
  if (role) {
    /* the canvas is Maya's: she gives the link, and Kim opens it */
    const kim = await p.evaluate(async (id, linkAccess, email) => {
      const send = (method: string, path: string, body: object) => fetch(path, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      await send('PATCH', `/api/canvases/${id}`, { linkAccess })
      await send('POST', '/api/auth/sign-out', {})
      const known = await send('POST', '/api/auth/sign-in/email', { email, password: 'fieldnote-demo-only' })
      return known.ok || (await send('POST', '/api/auth/sign-up/email', { email, password: 'fieldnote-demo-only', name: 'Kim Reyes' })).ok
    }, id, role, 'kim-reads@fieldnote.example')
    if (!kim) throw new Error('Kim could not sign in')
  }
  await p.goto(`${url}/c/${id}`)
  await p.waitForSelector('[data-frame-title]')
  await wait(900)
  await act(p).catch(async (error) => { mkdirSync('/tmp/dia-129/phone', { recursive: true }); await p.screenshot({ path: '/tmp/dia-129/phone/lost.png' }); throw error })
  await wait(800)
  const png = await p.screenshot({ encoding: 'base64' })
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
let bad = 0
const only = process.env.ONLY?.split('|')
for (const [name, act] of Object.entries(STATES)) {
  if (only && !only.includes(name)) continue
  const theme = name === 'Ask' || name === 'picked' ? 'dark' : 'light'
  /* one at a time: two sessions on one canvas would show each other's face */
  const a = await shoot(before.url, theme, act)
  await wait(300)
  const b = await shoot(after.url, theme, act)
  await wait(300)
  const { count, box } = await compare(a, b)
  if (count) { bad++; const out = '/tmp/dia-129/phone'; const file = `${out}/${role ?? 'editor'}-${width}-${name.replace(/[^a-z0-9]+/gi, '-').replace(/-$/, '')}`; mkdirSync(out, { recursive: true }); writeFileSync(`${file}-before.png`, a, 'base64'); writeFileSync(`${file}-after.png`, b, 'base64') }
  console.log(`${count ? 'NO ' : 'ok '} ${role ?? 'editor'}, ${width}px, ${name}, ${theme}: ${count} pixels differ${box ? ` in ${box}` : ''}`)
}
await browser.close(); await before.close(); await after.close()
process.exit(bad ? 1 : 0)
