/* Throwaway. The ways out of Diazo that were added last: Copy HTML of an element, and the SVG. */
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import puppeteer, { type Page } from 'puppeteer-core'

const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const CHROME = process.env.CHROME_PATH
if (!CHROME || !existsSync(CHROME)) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
const mod = process.platform === 'darwin' ? 'Meta' : 'Control'
/* a Mac's browser only copies and pastes when it is told that the keys mean it */
const native = (command: string) => (process.platform === 'darwin' ? { commands: [command] } : {})
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
let bad = 0

async function check(what: string, read: () => unknown, wanted: unknown = true) {
  const until = Date.now() + 6000
  let got: unknown
  do {
    got = await Promise.resolve().then(read).catch((error: unknown) => String(error).split('\n')[0])
    if (JSON.stringify(got) === JSON.stringify(wanted)) break
    await wait(150)
  } while (Date.now() < until)
  const right = JSON.stringify(got) === JSON.stringify(wanted)
  if (!right) bad++
  console.log(`${right ? 'ok ' : 'NO '} ${what}${right ? '' : `: ${JSON.stringify(got)}, not ${JSON.stringify(wanted)}`}`)
}

const RAIN = '<style data-doop-slider="Rain" data-min="0" data-max="9" data-left="2" data-by="Diazo" data-set-by="u1">:root{--rain:4}</style>'
const BOARD = `<!doctype html><html><head><title>Board</title>${RAIN}<style>
body { margin: 0; font: 32px system-ui; background: #f3ead8 } td { width: 400px; height: calc(var(--rain) * 50px); background: #1d4e89; color: #fff }
</style></head><body><table><tbody><tr><td data-doop-grip="--rain">Rain</td></tr></tbody></table><script>
const rain = getComputedStyle(document.documentElement).getPropertyValue('--rain')
const by = document.querySelector('[data-doop-slider]').dataset.setBy
document.querySelector('[data-doop-grip]').textContent = 'Rain ' + rain + ', set by ' + (by ? 'hand' : 'nobody')
</script></body></html>`

const page: Page = await browser.newPage()
page.setDefaultTimeout(10_000)
await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
await page.setViewport({ width: 1440, height: 900 })
await page.goto(WEB)
await browser.defaultBrowserContext().overridePermissions(WEB, ['clipboard-read', 'clipboard-write', 'clipboard-sanitized-write'])
const downloads = mkdtempSync(path.join(tmpdir(), 'sliders-'))
await (await page.createCDPSession()).send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads })

type Any = Record<string, any>
const call = (method: string, url: string, data?: object): Promise<Any> =>
  page.evaluate(
    async (m, u, d) => {
      const res = await fetch(u, { method: m, headers: { 'content-type': 'application/json' }, ...(d ? { body: JSON.stringify(d) } : {}) })
      if (!res.ok) throw new Error(`${m} ${u}: ${res.status} ${await res.text()}`)
      return res.json()
    },
    method,
    url,
    data,
  )
await page.evaluate(() => {
  localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  localStorage.setItem('doop-theme', 'light')
})
await call('POST', '/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' })
const canvas = (await call('POST', '/api/canvases', { name: 'Ways out' })).id as string
const board = (await call('POST', `/api/canvases/${canvas}/frames`, { name: 'Board', html: BOARD, x: 0, y: 0, width: 800, height: 600 })).id as string
await page.goto(`${WEB}/c/${canvas}?frame=${board}`)
await page.waitForSelector('iframe')
await wait(1800)
/** The document of a frame on the canvas, and where a selector of it is on the screen. */
async function inside(title: string) {
  for (const handle of await page.$$('iframe')) {
    const doc = await handle.contentFrame()
    if (doc && (await doc.title().catch(() => '')) === title) return { doc, handle }
  }
  throw new Error(`no frame ${title}`)
}
async function point(title: string, selector: string) {
  const { doc, handle } = await inside(title)
  const el = await doc.$eval(selector, (e) => { const r = e.getBoundingClientRect(); return [r.left + Math.min(40, r.width / 2), r.top + r.height / 2] })
  const box = await handle.evaluate((e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width / (e as HTMLElement).clientWidth] })
  return [box[0]! + el[0]! * box[2]!, box[1]! + el[1]! * box[2]!] as const
}
const row = async (label: string) => {
  await page.waitForSelector('[role="menu"]')
  await wait(250)
  const item = await page.evaluateHandle((label) => [...document.querySelectorAll('[role="menuitem"]')].find((el) => el.textContent?.trim() === label)!, label)
  await item.asElement()!.click()
  await wait(400)
}
const MARKS = /data-doop-slider|data-doop-grip|data-left|data-set-by|data-by|data-min|data-max/
/* a live frame gives its rules as the browser writes them, `:root { --rain: 4; }`: spaces and `;` do not count */
const leaves = (text: string) => [MARKS.exec(text)?.[0] ?? 'no mark', /<style>[^<]*<\/style>/.exec(text)?.[0].replace(/[\s;]/g, '')]
const files = () => readdirSync(downloads).filter((name) => name.endsWith('.svg') && !name.startsWith('look-'))
/** The box and the words of the cell, in the SVG opened as a page of its own. */
async function look(svg: string) {
  const file = path.join(downloads, `look-${Date.now()}.xhtml.svg`)
  writeFileSync(file, svg)
  const tab = await browser.newPage()
  try {
    await tab.goto(`file://${file}`)
    return await tab.$eval('td', (el) => [el.textContent, getComputedStyle(el).height, getComputedStyle(el).backgroundColor])
  } finally {
    await tab.close()
    await page.bringToFront()
  }
}
const SHOWN = ['Rain 4, set by hand', '200px', 'rgb(29, 78, 137)']
async function saveSvg() {
  const before = files()
  await page.waitForSelector('[role="dialog"]')
  await wait(400)
  const button = await page.evaluateHandle(() => [...document.querySelectorAll('[role="dialog"] button')].find((el) => /SVG/.test(el.textContent ?? ''))!)
  await button.asElement()!.click()
  const until = Date.now() + 10_000
  for (;;) {
    const name = files().find((name) => !before.includes(name))
    if (name) { await wait(200); console.log(`    ${name}`); return readFileSync(path.join(downloads, name), 'utf8') }
    if (Date.now() > until) throw new Error('no file')
    await wait(150)
  }
}

console.log('\nThe frame, live')
await check('its script reads the slider and who set it', async () => (await inside('Board')).doc.$eval('td', (el) => el.textContent), SHOWN[0])

console.log('\nCopy HTML of an element')
const cell = await point('Board', 'td')
await page.mouse.click(cell[0], cell[1])
await wait(700)
await page.mouse.click(cell[0], cell[1], { button: 'right' })
await row('Copy HTML')
await check('the cell, with no mark', () => page.evaluate(() => navigator.clipboard.readText()), '<td>Rain</td>')

console.log('\nThe SVG of an element, from the app')
await page.mouse.click(cell[0], cell[1], { button: 'right' })
await row('Export…')
const ofCell = await saveSvg()
await check('the marks go, the value stays', () => leaves(ofCell), ['no mark', '<style>:root{--rain:4}</style>'])
await check('it looks the same', () => look(ofCell), SHOWN)

console.log('\nThe SVG of the frame, from the app')
await page.keyboard.press('Escape')
const title = await page.$eval('[data-frame-title]', (el) => { const r = el.getBoundingClientRect(); return [r.left + 12, r.top + r.height / 2] })
await page.mouse.click(title[0]!, title[1]!, { button: 'right' })
await row('Export…')
const ofFrame = await saveSvg()
await check('the marks go, the value stays', () => leaves(ofFrame), ['no mark', '<style>:root{--rain:4}</style>'])
await check('it looks the same', () => look(ofFrame), SHOWN)

console.log('\nThe address that export_layer gives, opened by nobody in particular')
const res = await fetch(`http://localhost:${process.env.DEMO_API_PORT ?? 4300}/i/${board}.svg?selector=${encodeURIComponent('[data-doop-grip]')}`)
await check('it opens with no account', () => [res.status, res.headers.get('content-type')?.split(';')[0]], [200, 'image/svg+xml'])
const open = await res.text()
await check('the marks go, the value stays', () => leaves(open), ['no mark', '<style>:root{--rain:4}</style>'])
await check('the script had read them before', () => look(open), SHOWN)

console.log('\nInside Diazo')
await check('the frame on the server has not moved', async () => (await call('GET', `/api/frames/${board}`)).html, BOARD)
await page.mouse.click(cell[0], cell[1])
await wait(700)
await page.keyboard.down(mod)
await page.keyboard.press('c', native('copy'))
await page.keyboard.up(mod)
await page.keyboard.down(mod)
await page.keyboard.press('v', native('paste'))
await page.keyboard.up(mod)
await check('an element copied and pasted with the keys keeps its grip', async () => ((await call('GET', `/api/frames/${board}`)).html.match(/<td[^>]*data-doop-grip="--rain"/g) ?? []).length, 2)

await browser.close()
console.log(bad ? `\n${bad} NO` : '\nall ok')
process.exit(bad ? 1 : 0)
