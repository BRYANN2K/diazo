/* Throwaway. Reads "Tune" on the demo through real pages, a real pointer, real keys and the real server:
   two accounts and an agent that writes by MCP. Demo data only, on a canvas of its own. */
import { existsSync } from 'node:fs'
import puppeteer, { type Page } from 'puppeteer-core'
import { readSliders } from '../../shared/sliders.ts'

const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const CHROME = process.env.CHROME_PATH
if (!CHROME || !existsSync(CHROME)) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
type Any = Record<string, any>
let bad = 0

/** Read until it is what it should be, for eight seconds at most. */
async function check(what: string, read: () => unknown, wanted: unknown) {
  const until = Date.now() + 8_000
  let got: unknown
  do {
    try {
      got = await read()
    } catch (error) {
      got = String(error).split('\n')[0]
    }
    if (JSON.stringify(got) === JSON.stringify(wanted)) break
    await wait(100)
  } while (Date.now() < until)
  const right = JSON.stringify(got) === JSON.stringify(wanted)
  if (!right) bad++
  console.log(`${right ? 'ok ' : 'NO '} ${what}: ${JSON.stringify(got)}${right ? '' : `, not ${JSON.stringify(wanted)}`}`)
}
const call = (page: Page, method: string, url: string, data?: object): Promise<Any> =>
  page.evaluate(
    async (m, u, d) => {
      const body = d ? { body: JSON.stringify(d) } : {}
      const res = await fetch(u, { method: m, headers: { 'content-type': 'application/json' }, ...body })
      if (!res.ok) throw new Error(`${m} ${u}: ${res.status} ${await res.text()}`)
      return res.json()
    },
    method,
    url,
    data,
  )
async function person(url: string, body: object): Promise<Page> {
  const page = await (await browser.createBrowserContext()).newPage()
  page.setDefaultTimeout(15_000)
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.setViewport({ width: 1440, height: 900 })
  await page.goto(WEB)
  await page.evaluate(() => {
    localStorage.setItem('doop-locale', 'en')
    localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  })
  await call(page, 'POST', url, body).catch(() => call(page, 'POST', '/api/auth/sign-in/email', body))
  return page
}

/** A canvas opens on Agent. What is read here is in Settings, the tab beside it. */
async function settings(page: Page) {
  const tab = '[data-right-column] [role="tab"][id$="-trigger-settings"]'
  await page.bringToFront()
  if (!(await page.$(tab))) return
  await page.locator(tab).click()
  await page.waitForSelector(`${tab}[aria-selected="true"]`)
}

const slider = (name: string, value: number, ends: string) =>
  `<style data-doop-slider="${name}" data-by="Claude Code" ${ends}>:root{--${name.toLowerCase()}:${value}}</style>`
const PART = 'data-min="0" data-max="100" data-step="1" data-unit="%"'
const html = (time = 16, more = '') =>
  `<!doctype html><html><head><title>Lake</title>${slider('Time', time, 'data-min="5" data-max="21" data-step="0.25" data-unit="time"')}${slider('Mist', 31, PART)}<style>body{margin:0;height:100vh;background:#f3ead8}.sun{width:calc(var(--time)*10px);height:40px;background:#e0a030}</style></head><body><div class="sun"></div>${more}</body></html>`

const one = await person('/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' })
const two = await person('/api/auth/sign-up/email', { email: 'noe@fieldnote.example', password: 'fieldnote-demo-only', name: 'Noé' })
const canvas = await call(one, 'POST', '/api/canvases', { name: 'Sliders, to throw away' })
const frame = await call(one, 'POST', `/api/canvases/${canvas.id}/frames`, { name: 'Lake', width: 700, height: 500, html: html() })
await call(one, 'POST', `/api/canvases/${canvas.id}/frames`, { name: 'Bare', width: 700, height: 500, html: '<p>None</p>' })
await call(one, 'POST', `/api/canvases/${canvas.id}/members`, { email: 'noe@fieldnote.example' })
const { secret } = await call(one, 'POST', '/api/agent-keys', { name: 'check' })
async function agent(args: object) {
  const res = await fetch(`${WEB}/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${secret}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'set_frame_html', arguments: { agent_name: 'Claude Code', frame_id: frame.id, ...args } } }),
  })
  if (!res.ok) throw new Error(`mcp: ${res.status}`)
}
const saved = async (page = one) => {
  const [time] = readSliders((await call(page, 'GET', `/api/frames/${frame.id}`)).html).sliders
  return [time!.text, time!.left, time!.setBy !== null]
}

const ROW = '[data-tune-row="--time"]'
const SQUARE = `${ROW} [role="slider"]`
const TICK = `${ROW} [data-tune-tick]`
for (const page of [one, two]) {
  await page.goto(`${WEB}/c/${canvas.id}?frame=${frame.id}`)
  await settings(page)
  await page.waitForSelector(ROW)
}
const value = (page = one) => page.$eval(SQUARE, (el) => el.getAttribute('aria-valuetext'))
const colour = (page = one) => page.$eval(SQUARE, (el) => getComputedStyle(el).backgroundColor)
const box = (selector: string, page = one) =>
  page.$eval(selector, (el) => {
    const { x, y, width, height } = el.getBoundingClientRect()
    return { x, y, width, height }
  })
const tip = (page = one) => page.$$eval('[data-slot="tooltip"]', (all) => all.map((el) => el.firstChild?.textContent))
const sun = async (page = one) =>
  (await (await page.$('iframe[title="Lake"]'))!.contentFrame()).$eval('.sun', (el) => el.getBoundingClientRect().width)
const saves: string[] = []
one.on('request', (request) => void (request.method() === 'PATCH' && saves.push(request.url())))
async function pull(by: number, page = one) {
  const { x, y, width } = await box(ROW, page)
  await page.mouse.move(x + width / 2, y + 21)
  await page.mouse.down()
  await page.mouse.move(x + width / 2 + by, y + 21, { steps: 4 })
}


await one.bringToFront()
const cdp = await one.createCDPSession()
await cdp.send('Profiler.enable')
await cdp.send('Profiler.setSamplingInterval', { interval: 500 })
await one.evaluate(() => {
  const w = window as any
  w.long = []
  new PerformanceObserver((l) => { for (const e of l.getEntries()) w.long.push(Math.round(e.duration)) }).observe({ entryTypes: ['longtask'] })
})
const now = () => performance.now()
for (let tour = 0; tour < 3; tour++) {
  await one.evaluate(() => void ((window as any).long = []))
  await one.mouse.move(700, 500)
  await cdp.send('Profiler.start')
  const d = now()
  await agent({ html: html(19 - tour, `<p>${`Lake ${tour}, drawn by an agent once. `.repeat(1500)}</p>`) })
  await one.waitForFunction((s) => document.querySelector(s)?.getAttribute('aria-disabled') === 'true', { polling: 50, timeout: 9000 }, SQUARE).catch(() => console.log('jamais off'))
  const o = now() - d
  await one.hover(ROW)
  const h = now() - d
  await one.waitForFunction((s) => document.querySelector(s)?.getAttribute('aria-disabled') !== 'true', { polling: 50, timeout: 20000 }, SQUARE)
  const f = now() - d
  const { profile } = await cdp.send('Profiler.stop') as any
  const long = await one.evaluate(() => (window as any).long as number[])
  console.log(`tour ${tour} : off ${Math.round(o)}, survol fini ${Math.round(h)}, fin ${Math.round(f)}, longues ${long.length} max ${Math.max(0, ...long)} somme ${long.reduce((n, x) => n + x, 0)}`)
  const by = new Map<number, any>(profile.nodes.map((n: any) => [n.id, n])), up = new Map<number, number>()
  for (const n of profile.nodes) for (const c of n.children ?? []) up.set(c, n.id)
  const self = new Map<string, number>(), total = new Map<string, number>()
  const nom = (n: any) => `${n.callFrame.functionName || '(anonyme)'} ${n.callFrame.url.replace(/^https?:..[^/]+/, '').replace(/[?].*/, '').slice(-46)}:${n.callFrame.lineNumber + 1}`
  profile.samples.forEach((id: number, i: number) => {
    const dt = profile.timeDeltas[i] / 1000
    const seen = new Set<string>()
    self.set(nom(by.get(id)), (self.get(nom(by.get(id))) ?? 0) + dt)
    for (let at: number | undefined = id; at; at = up.get(at)) { const k = nom(by.get(at)); if (!seen.has(k)) { seen.add(k); total.set(k, (total.get(k) ?? 0) + dt) } }
  })
  const top = (m: Map<string, number>, k: number, f = (_: string) => true) => [...m].filter(([n]) => f(n)).sort((a, b) => b[1] - a[1]).slice(0, k).map(([n, t]) => `${Math.round(t)} ${n}`)
  if (tour) { console.log('  propre  ' + top(self, 14).join('\n          ')); console.log('  total   ' + top(total, 30, (n) => / \/src\/|shared/.test(n)).join('\n          ')) }
  await wait(1500)
}
await browser.close()
process.exit(0)
