/* Throwaway. The two frames of docs/sliders.md on the demo: real pages, real keys, the real server.
   Each line is ok or NO, read back from the server, the clipboard, the saved file or the screen. */
import { existsSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import puppeteer, { type Page } from 'puppeteer-core'
import { readSliders } from '../../shared/sliders.ts'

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

const [CSS_FRAME, SCRIPT_FRAME] = [
  ...readFileSync('docs/sliders.md', 'utf8').matchAll(/```html\n(<!doctype html>[^]*?)```/g),
].map((m) => m[1]!) as [string, string]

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
const canvas = (await call('POST', '/api/canvases', { name: 'Sliders' })).id as string
const add = async (name: string, html: string, x: number) =>
  (await call('POST', `/api/canvases/${canvas}/frames`, { name, html, x, y: 0, width: 800, height: 600 })).id as string
const lake = await add('Lake', CSS_FRAME, 0)
const sky = await add('Sky', SCRIPT_FRAME, 1000)
const bare = await add('Bare', '<!doctype html><html><head></head><body><p>Bare</p></body></html>', 2000)
const other = await add('Other', CSS_FRAME.replace('--water:40', '--water:70').replace('--birds:on', '--birds:off'), 3000)

const html = async (id: string) => (await call('GET', `/api/frames/${id}`)).html as string
const frames = async () => (await call('GET', `/api/canvases/${canvas}`)).frames as Any[]
/** The `<style>` of each slider, as it is written. */
const written = (text: string) => text.match(/<style data-doop-slider[^>]*>[^<]*(?:<\\\/[^<]*)*<\/style>/g) ?? []
const same = async (id: string, from: string) => JSON.stringify(written(await html(id))) === JSON.stringify(written(from))

async function open(id: string) {
  await page.goto('about:blank')
  await page.goto(`${WEB}/c/${canvas}?frame=${id}`)
  await page.waitForSelector(`iframe`)
  await wait(1800)
}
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
/** Picks a frame by the name over it. */
async function pick(name: string) {
  await page.keyboard.press('Escape')
  const at = await page.$$eval('[data-frame-title]', (els, name) => {
    const el = els.find((el) => el.textContent?.includes(name))
    const r = el?.getBoundingClientRect()
    return r ? [r.left + 12, r.top + r.height / 2] : null
  }, name)
  if (!at) throw new Error(`no title ${name}`)
  await page.mouse.click(at[0]!, at[1]!)
  await wait(400)
}
const menu = async (row: string) => {
  await page.click('[aria-label="More actions"]')
  await page.waitForSelector('[role="menu"]')
  await wait(250)
  await page.evaluate((row) => {
    const item = [...document.querySelectorAll('[role^="menuitem"]')].find((el) => el.textContent?.trim() === row)
    item!.setAttribute('data-check-row', '')
  }, row)
  await page.click('[data-check-row]')
  await wait(400)
}
const saved = () => {
  const file = readdirSync(downloads).filter((name) => name.endsWith('.html')).at(-1)
  return file ? readFileSync(path.join(downloads, file), 'utf8') : ''
}
/** What must hold of the HTML that leaves Diazo. */
const leaves = (text: string, values: string[]) =>
  !/data-doop-slider|data-doop-grip|data-left|data-set-by|data-by|data-min|data-options|data-kind/.test(text) &&
  values.every((value) => text.includes(`<style>:root{${value}}</style>`))
const LAKE_VALUES = ['--water:40', '--paint:#1F5C43', '--season:late-summer', '--birds:on', '--sign:"Brightside"']

console.log('\nThe frame in CSS')
await check('saved by the server as it was written', () => html(lake), CSS_FRAME)
await check('its five sliders are read', async () => readSliders(await html(lake)).sliders.map((s) => s.kind), ['number', 'colour', 'choice', 'switch', 'word'])
await open(lake)
await check('drawn with its values', async () => {
  const { doc } = await inside('The lake')
  return doc.evaluate(() => [
    getComputedStyle(document.querySelector('.water')!).height,
    getComputedStyle(document.querySelector('.water')!).backgroundColor,
    getComputedStyle(document.querySelector('.birds')!).display,
    getComputedStyle(document.querySelector('h1')!, '::after').content,
  ])
}, ['240px', 'rgb(31, 92, 67)', 'block', '"Brightside"'])

const [x, y] = await point('The lake', 'p')
await page.mouse.click(x, y)
await wait(500)
await page.mouse.click(x, y, { count: 2 })
await wait(500)
await page.keyboard.down(mod)
await page.keyboard.press('a')
await page.keyboard.up(mod)
await page.keyboard.type('Boats leave at noon.')
await page.keyboard.press('Escape')
await check('a text edited by hand is saved', async () => /Boats leave at noon\./.test(await html(lake)))
await check('... and each slider is as it was written', () => same(lake, CSS_FRAME))
await check('... and the grip too', async () => (await html(lake)).includes('data-doop-grip="--water"'))

const edited = await html(lake)
await open(lake)
const [px, py] = await point('The lake', 'p')
await page.mouse.click(px, py)
await page.waitForSelector('[aria-label="Width"]')
await wait(500)
await page.click('[aria-label="Width"]', { count: 3 })
await page.keyboard.type('333')
await page.keyboard.press('Enter')
await check('a style changed by hand is saved', async () => /width: 333px/.test(await html(lake)))
await check('... and each slider is as it was written', () => same(lake, CSS_FRAME))

console.log('\nTokens')
await call('PUT', `/api/canvases/${canvas}/token-themes`, { themes: ['dark'] }).catch(() => {})
await call('POST', `/api/canvases/${canvas}/tokens`, { tokens: [{ name: '--paint', type: 'color', value: '#ff0000', themes: { dark: '#00ff00' } }] })
await check('a new token with the name of a slider changes nothing in the frame', () => same(lake, CSS_FRAME))
await check('... and is not written there', async () => (await html(lake)).includes('data-doop-tokens'), false)
const paint = () => inside('The lake').then(({ doc }) => doc.$eval('.water', (el) => getComputedStyle(el).backgroundColor))
await check('... and the screen shows the slider', paint, 'rgb(31, 92, 67)')
const themedHtml = (await html(lake)).replace('<html lang="en">', '<html lang="en" data-doop-theme="dark">')
/* what a page opened before the update would save: the token in the block, after the slider */
const old = themedHtml.replace('</head>', '<style data-doop-tokens>:root{--paint:#ff0000}\n:root[data-doop-theme="dark"],[data-doop-theme="dark"]{--paint:#00ff00}</style></head>')
await call('PATCH', `/api/frames/${lake}`, { html: old })
await check('a page opened before the update saves its block: the server takes the variable out', async () => (await html(lake)).includes('--paint:#ff0000'), false)
await open(lake)
await check('... and the dark theme shows the slider too', paint, 'rgb(31, 92, 67)')
const noSlider = (await html(lake)).replace(written(CSS_FRAME)[1]!, '')
await call('PATCH', `/api/frames/${lake}`, { html: noSlider })
await check('without the slider, the token is back at the next save', async () => (await html(lake)).includes(':root{--paint:#ff0000}'))

console.log('\nVersions')
await call('PATCH', `/api/frames/${lake}`, { html: edited })
await call('PATCH', `/api/frames/${lake}`, { html: '<!doctype html><html><body><main>Another design, from the first word to the last one</main></body></html>' })
await wait(600)
const versions = (await call('GET', `/api/frames/${lake}/versions`)) as unknown as { id: string }[]
await call('POST', `/api/frames/${lake}/versions/${versions[0]!.id}/restore`)
await check('an older version put back has its sliders', () => same(lake, CSS_FRAME))

console.log('\nOut of Diazo')
await open(lake)
await pick('Lake')
await menu('Copy HTML')
await check('Copy HTML: the values stay, the marks go', async () => leaves(await page.evaluate(() => navigator.clipboard.readText()), LAKE_VALUES))
await menu('Export HTML')
await check('Export HTML: the same, in the file', () => leaves(saved(), LAKE_VALUES))
await menu('Edit the HTML')
await check('Edit the HTML: all the marks are there', () => page.$eval('textarea', (el) => (el.value.match(/data-doop-slider/g) ?? []).length), 5)
await menu('Edit the HTML')
const drawn = await browser.newPage()
await drawn.setViewport({ width: 800, height: 600 })
await drawn.setContent(saved())
await check('the file looks the same outside Diazo', () => drawn.evaluate(() => [
  getComputedStyle(document.querySelector('.water')!).height,
  getComputedStyle(document.querySelector('.birds')!).display,
  getComputedStyle(document.querySelector('h1')!, '::after').content,
]), ['240px', 'block', '"Brightside"'])
await drawn.close()
await page.bringToFront()

console.log('\nCopies')
async function duplicate(id: string, name: string, from: string) {
  await open(id)
  const before = (await frames()).map((f) => f.id)
  await pick(id === lake ? 'Lake' : 'Sky')
  await page.keyboard.down(mod)
  await page.keyboard.press('d')
  await page.keyboard.up(mod)
  let copy: string | undefined
  await check(`${name}: duplicated with the keys`, async () => !!(copy = (await frames()).find((f) => !before.includes(f.id))?.id))
  if (copy) await check('... and each slider is as it was written', () => same(copy!, from))
}

async function carry(selector: string, to: string, title: string) {
  await open(lake)
  const [cx, cy] = await point('The lake', selector)
  await page.mouse.click(cx, cy)
  await wait(700)
  await page.keyboard.down(mod)
  await page.keyboard.press('c', native('copy'))
  await page.keyboard.up(mod)
  await open(to)
  const [bx, by] = await point(title, 'p')
  await page.mouse.click(bx, by)
  await wait(700)
  await page.keyboard.down(mod)
  await page.keyboard.press('v', native('paste'))
  await page.keyboard.up(mod)
  await wait(900)
}
/* the bare frame has no <title>: give it one, so that it can be found */
await call('PATCH', `/api/frames/${bare}`, { html: '<!doctype html><html><head><title>Bare</title></head><body><p>Bare</p></body></html>' })
await call('PATCH', `/api/frames/${other}`, { html: (await html(other)).replace('The lake', 'Another lake') })
await carry('.birds', bare, 'Bare')
await check('an element pasted in a frame without the slider keeps its look', async () => (await inside('Bare')).doc.$eval('.birds', (el) => getComputedStyle(el).display), 'block')
await check('... and brings no slider', async () => written(await html(bare)).length, 0)
await carry('.water', other, 'Another lake')
await check('pasted beside the same slider, it follows it', async () => (await inside('Another lake')).doc.$$eval('.water', (els) => els.map((el) => getComputedStyle(el).height)), ['420px', '420px'])
await check('... and brings no value of its own', async () => ((await html(other)).match(/--water:\s*[\d.]+/g) ?? []), ['--water:70'])
/* last: a copy lies over the frame it comes from, and would take the clicks */
await duplicate(lake, 'the frame in CSS', CSS_FRAME)
await duplicate(sky, 'the frame of a script', SCRIPT_FRAME)

console.log('\nThe frame drawn by a script')
await check('saved by the server as it was written', () => html(sky), SCRIPT_FRAME)
await open(sky)
const sun = async () => {
  const { doc } = await inside('The sky')
  return doc.$eval('canvas', (el) => {
    const { data } = el.getContext('2d')!.getImageData(0, 0, 800, 600)
    for (let i = 0; i < data.length; i += 4) if (data[i] === 255 && data[i + 1] === 211 && data[i + 2] === 107) return Math.round((i / 4) % 800 / 10)
    return -1
  })
}
const at = (time: number) => Math.round((60 + ((time - 5) / 16) * 680) / 10)
await check('it draws the value it reads when it starts', async () => Math.abs((await sun()) - at(18.75)) <= 1)
await (await inside('The sky')).doc.evaluate(() => document.dispatchEvent(new CustomEvent('doop:tune', { detail: { name: '--time', value: '9' } })))
await check('it draws again when it hears doop:tune', async () => Math.abs((await sun()) - at(9)) <= 1)
await pick('Sky')
await menu('Edit the HTML')
await page.waitForSelector('textarea')
await page.evaluate(() => {
  const area = document.querySelector('textarea')!
  const from = area.value.indexOf('The sky')
  area.focus()
  area.setSelectionRange(from, from + 'The sky'.length)
})
await page.keyboard.type('The evening')
await check('a text edited in its HTML is saved, and nothing else moves', () => html(sky), SCRIPT_FRAME.replace('The sky', 'The evening'))
await menu('Copy HTML')
await check('Copy HTML: the value stays, the marks go', async () => leaves(await page.evaluate(() => navigator.clipboard.readText()), ['--time:18.75']))
const count = readdirSync(downloads).length
await menu('Export HTML')
await check('Export HTML: the same, in the file', () => {
  const file = readdirSync(downloads).find((name) => name.startsWith('Sky'))
  return readdirSync(downloads).length > count && !!file && leaves(readFileSync(path.join(downloads, file), 'utf8'), ['--time:18.75'])
})

await browser.close()
console.log(bad ? `\n${bad} NO` : '\nall ok')
process.exit(bad ? 1 : 0)
