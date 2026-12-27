/* Throwaway. A page opened before the update, kept open, over the new server.
   OLD is the build of the branch before; the demo serves the new one. */
import puppeteer, { type Page } from 'puppeteer-core'
import { preview } from 'vite'
const { OLD, DEMO_API_PORT, DEMO_WEB_PORT, CHROME_PATH } = process.env
if (!OLD || !DEMO_API_PORT || !DEMO_WEB_PORT || !CHROME_PATH) throw new Error('set OLD, DEMO_API_PORT, DEMO_WEB_PORT and CHROME_PATH')
const WEB = `http://localhost:${DEMO_WEB_PORT}`
const target = `http://localhost:${DEMO_API_PORT}`
const server = await preview({ configFile: false, logLevel: 'error', appType: 'spa', build: { outDir: OLD }, preview: { port: 0, proxy: { '/api': { target, headers: { origin: WEB } }, '/i': { target }, '/ws': { target: target.replace('http', 'ws'), ws: true } } } })
const OLD_WEB = server.resolvedUrls!.local[0]!.replace(/\/$/, '')
const browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: true, args: ['--no-sandbox'] })
type Any = Record<string, any>
let bad = 0
const check = async (what: string, read: () => Promise<unknown>, wanted: unknown) => {
  const until = Date.now() + 5000
  let got: unknown
  do {
    got = await read().catch((e) => String(e))
    if (JSON.stringify(got) === JSON.stringify(wanted)) break
    await new Promise((done) => setTimeout(done, 60))
  } while (Date.now() < until)
  const right = JSON.stringify(got) === JSON.stringify(wanted)
  if (!right) bad++
  console.log(`${right ? 'ok ' : 'NO '} ${what}: ${JSON.stringify(got)}${right ? '' : `, not ${JSON.stringify(wanted)}`}`)
}
const call = (page: Page, method: string, url: string, data?: object): Promise<any> =>
  page.evaluate(async (m, u, d) => (await fetch(u, { method: m, headers: { 'content-type': 'application/json' }, ...(d ? { body: JSON.stringify(d) } : {}) })).json(), method, url, data)
const open = async (web: string): Promise<Page> => {
  const page = await (await browser.createBrowserContext()).newPage()
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.setViewport({ width: 1440, height: 900 })
  await page.goto(web)
  await page.evaluate(() => { localStorage.setItem('doop-locale', 'en'); localStorage.setItem('doop:onboarding', '{"dismissed":true}') })
  await call(page, 'POST', '/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' })
  return page
}
const [before, now] = [await open(OLD_WEB), await open(WEB)]
const { id } = (await call(now, 'POST', '/api/canvases', { name: 'Old page' })) as Any
const hero = (await call(now, 'POST', `/api/canvases/${id}/frames`, { name: 'Hero', x: 0, y: 0, width: 300, height: 300, html: '<h1>Hero</h1>' })) as Any
await call(now, 'POST', `/api/frames/${hero.id}/comments`, { selector: 'h1', x: 60, y: 60, text: 'Too small' })
for (const [page, web] of [[before, OLD_WEB], [now, WEB]] as const) await page.goto(`${web}/c/${id}`)
const pins = (page: Page) => () => page.$$eval('[data-comment-ui] [data-who]', (all) => all.length)
const names = (page: Page) => () => page.$$eval('[data-frame-title]', (all) => all.length)
const frames = async () => ((await call(now, 'GET', `/api/canvases/${id}`)) as Any).frames.map((f: Any) => f.id)
const MOD = process.platform === 'darwin' && !process.env.LINUX_KEYS ? 'Meta' : 'Control'
const undo = async (page: Page) => { await page.keyboard.down(MOD); await page.keyboard.press('z'); await page.keyboard.up(MOD) }
const remove = async (page: Page) => { await (await page.waitForSelector('[data-frame-title]'))!.click(); await page.keyboard.press('Backspace') }
await check('old page: the pin', pins(before), 1)
await remove(now)
await check('the new page deletes: the old one has no frame and no pin', async () => [await names(before)(), await pins(before)()], [0, 0])
await undo(now)
await check('the new page undoes: the old one has both again', async () => [await names(before)(), await pins(before)()], [1, 1])
await check('under the same id', frames, [hero.id])
await remove(before)
await check('the old page deletes: the new one has nothing', async () => [await names(now)(), await pins(now)()], [0, 0])
await undo(before)
await check('the old page undoes: one frame', async () => (await frames()).length, 1)
await check('under a new id, as before the update', async () => (await frames())[0] === hero.id, false)
await check('without its comments, on both pages', async () => [await pins(now)(), await pins(before)()], [0, 0])
console.log(bad ? `${bad} to look at` : 'all right')
await browser.close()
await server.close()
process.exit(bad ? 1 : 0)
