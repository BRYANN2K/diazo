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
const ask = async (p: Page) => { await p.click('[data-ask]'); await p.waitForSelector('[role="dialog"] [data-ask-field]'); await wait(700) }
/** A row of "…", by its name. */
const more = (name: string) => async (p: Page) => {
  await p.click('[data-editor-more]')
  await p.waitForSelector('[data-editor-menu] [role^="menuitem"]')
  await wait(300)
  await p.locator(`::-p-xpath(//*[@data-editor-menu]//*[starts-with(@role,"menuitem")][starts-with(normalize-space(.),"${name}")])`).click()
  await p.waitForSelector('[role="dialog"] [data-ask-view]')
  await wait(500)
}
const FIRST_STEPS = '::-p-xpath(//button[starts-with(normalize-space(.),"Getting started")])'
/* with the keyboard: the island with the name of the canvas lies over the button, before and after */
const steps = async (p: Page) => { const button = (await p.waitForSelector(FIRST_STEPS))!; await button.focus(); await p.keyboard.press('Enter'); await p.waitForSelector('[role="dialog"]') }
const STATES: Record<string, (p: Page) => Promise<unknown>> = {
  'Getting started, its button': async (p) => { await p.waitForSelector(FIRST_STEPS) },
  'Getting started, its sheet': steps,
  'Getting started, one step done': steps,
  'Getting started, both done': steps,
  'Getting started, put away': async () => {},
  'Ask, on a plan': ask,
  'Ask, the list of /': async (p) => { await ask(p); await p.focus('[data-ask-field] textarea'); await p.keyboard.type('/') },
  'Ask, the menu of the model': async (p) => { await ask(p); await p.click('[data-model-chip]') },
  'the runs': more('Runs'),
  'one run': async (p) => { await more('Runs')(p); await p.locator('[role="dialog"] [data-run-row]').click(); await p.waitForSelector('[data-run-detail]') },
  'the activity': more('Agent activity'),
  Memory: more('Memory'),
  'the usage': more('Usage'),
  'the comments': more('Comments'),
}
const STEPS: Record<string, string> = { 'Getting started, its button': '{}', 'Getting started, its sheet': '{}', 'Getting started, one step done': '{"connected":true}', 'Getting started, both done': '{"connected":true,"tasked":true}' }
/* one clock for all the pictures: "5m ago" must not become "6m ago" between two. It still
   goes on by a millisecond at each look, or the second of two requests would be the first */
const NOW = Date.now()
let id = ''
async function shoot(url: string, theme: string, first: string, act: (p: Page) => Promise<unknown>) {
  const context = await browser.createBrowserContext()
  const p = await context.newPage()
  p.setDefaultTimeout(8000)
  await p.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await p.evaluateOnNewDocument((now) => { let at = now; Date.now = () => at++ }, NOW)
  await p.evaluateOnNewDocument((theme, first) => { localStorage.setItem('doop-locale', 'en'); localStorage.setItem('doop-theme', theme); localStorage.setItem('doop:onboarding', first) }, theme, first)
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
  await wait(600)
  await act(p).catch(async (error) => { mkdirSync('/tmp/dia96-phone', { recursive: true }); await p.screenshot({ path: '/tmp/dia96-phone/lost.png' }); throw error })
  await wait(600)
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
  const theme = name === 'Getting started, its sheet' || name === 'one run' ? 'dark' : 'light'
  const first = STEPS[name] ?? '{"dismissed":true}'
  /* one at a time: two sessions on one canvas would show each other's face. A picture of a frame
     that lands late is no difference: what differs is shot again, twice at most */
  let a = '', b = '', count = 0, box: number[] | null = null, tries = 0
  do {
    a = await shoot(before.url, theme, first, act)
    await wait(300)
    b = await shoot(after.url, theme, first, act)
    await wait(300)
    ;({ count, box } = await compare(a, b))
  } while (count && ++tries < 3)
  if (count) { bad++; const out = '/tmp/dia96-phone'; mkdirSync(out, { recursive: true }); writeFileSync(`${out}/${width}-${name}-before.png`, a, 'base64'); writeFileSync(`${out}/${width}-${name}-after.png`, b, 'base64') }
  console.log(`${count ? 'NO ' : 'ok '} ${width}px, ${name}, ${theme}: ${count} pixels differ${tries && !count ? ` (shot ${tries + 1} times)` : ''}${box ? ` in ${box}` : ''}`)
}
await browser.close(); await before.close(); await after.close()
process.exit(bad ? 1 : 0)
