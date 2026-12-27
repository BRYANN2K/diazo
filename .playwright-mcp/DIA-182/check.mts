/* Throwaway. The lines of DIA-182 on the demo: real pages, a real pointer, real keys, the
   real server. Demo data only. */
import { existsSync } from 'node:fs'
import puppeteer, { type Page } from 'puppeteer-core'

const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const CHROME = process.env.CHROME_PATH
if (!CHROME || !existsSync(CHROME)) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4'] })
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
type Any = Record<string, any>
let bad = 0

/** Read until it is what it should be, for five seconds at most. */
async function check(what: string, read: () => Promise<unknown>, wanted: unknown) {
  const until = Date.now() + 5000
  let got: unknown
  do {
    got = await read().catch((error) => String(error).split('\n')[0])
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
      if (!res.ok) throw new Error(`${m} ${u}: ${res.status}`)
      return res.json()
    },
    method,
    url,
    data,
  )

const page = await (await browser.createBrowserContext()).newPage()
page.setDefaultTimeout(8000)
await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
await page.goto(WEB)
await call(page, 'POST', '/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' })


async function open(on: Page, canvas: string, { width = 1440, locale = 'en', theme = 'light', link = '' } = {}) {
  await on.setViewport({ width, height: 900 })
  await on.evaluate((l, t) => {
    localStorage.setItem('doop-locale', l)
    localStorage.setItem('doop-theme', t)
    localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  }, locale, theme)
  await on.goto(`${WEB}/c/${canvas}${link}`)
  await on.waitForSelector('[data-frame-surface] iframe', { timeout: 30_000 })
  await wait(1200)
}
const BAR = '[data-element-bar]'
const MORE = `${BAR} [data-element-more]`
const MENU = '[role="menu"]'
/** Where the middle of an element of a frame is on the screen, and its box. */
async function where(on: Page, selector: string, frame = 0) {
  const surface = (await on.$$('[data-frame-surface]'))[frame]!
  const at = await surface.evaluate((el) => { const b = el.getBoundingClientRect(); return { x: b.left, y: b.top, zoom: b.width / (el as HTMLElement).offsetWidth } })
  const inside = (await (await surface.$('iframe'))!.contentFrame())!
  const b = await inside.$eval(selector, (el) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height } })
  const [left, top, width, height] = [at.x + b.left * at.zoom, at.y + b.top * at.zoom, b.width * at.zoom, b.height * at.zoom]
  return { left, top, right: left + width, bottom: top + height, x: left + Math.min(width / 2, 20), y: top + height / 2 }
}
/** Picks an element by real clicks: the first picks its frame, the next goes in. */
async function pick(on: Page, selector: string, frame = 0) {
  await on.keyboard.press('Escape')
  await on.keyboard.press('Escape')
  await wait(250)
  for (let i = 0; i < 4; i++) {
    const { x, y } = await where(on, selector, frame)
    await on.mouse.click(x, y)
    await wait(500)
    if (await on.$(BAR)) break
  }
  await on.waitForSelector(BAR)
}
const button = (name: string) => `${BAR} button[aria-label="${name}"]`
const row = (words: string) => `::-p-xpath(//*[@role="menuitem"][starts-with(normalize-space(.),"${words}")])`
/** The switch of the bar at the bottom, by its name: it has no key. */
const prototype = (on: Page) => on.click('button[aria-label="Prototype mode"]')
/** The zoom the camera has, from a wheel with Ctrl over the middle of the canvas. */
async function zoomTo(on: Page, percent: number, x = 720, y = 400) {
  const figure = () => on.$eval('[data-people-head] [data-zoom-controls] button', (el) => Number.parseInt(el.textContent!))
  await on.mouse.move(x, y)
  await on.keyboard.down('Control')
  for (let i = 0; i < 200 && (await figure()) !== percent; i++) {
    const step = Math.max(-60, Math.min(60, Math.log((await figure()) / percent) * 90))
    await on.mouse.wheel({ deltaY: Math.abs(step) < 1 ? Math.sign(step) : step })
    await wait(30)
  }
  await on.keyboard.up('Control')
  await wait(700)
}
/** Somebody else, with an account of their own, or a guest. */
async function person(name?: string) {
  const on = await (await browser.createBrowserContext()).newPage()
  on.setDefaultTimeout(8000)
  await on.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await on.goto(WEB)
  if (name) await call(on, 'POST', '/api/auth/sign-up/email', { email: `${name.toLowerCase()}@fieldnote.example`, password: 'fieldnote-demo-only', name })
  return on
}

/* a page to work on: a text, an image, a locked one, one with no id; and a dark page beside it */
const ONE =
  '<!doctype html><html><head><style>body{margin:0;background:#fff;font:40px/50px sans-serif}body>*{position:absolute;margin:0;font:inherit;left:100px;width:300px;height:50px}</style></head><body><h1 data-doop-id="titl01" style="top:200px">Title</h1><img data-doop-id="pict01" alt="" style="top:300px;background:#cfe3d8" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"><p data-doop-id="shut01" data-doop-locked="true" style="top:400px">Locked</p><p style="top:500px">No id</p></body></html>'
const DARK = '<!doctype html><html><body style="margin:0;background:#17201b"></body></html>'
const id = (await call(page, 'POST', '/api/canvases', { name: 'Small bar' })).id as string
const frame = async (name: string, x: number, html: string) => (await call(page, 'POST', `/api/canvases/${id}/frames`, { name, x, y: 0, width: 600, height: 700, html })).id as string
const a = await frame('One', 0, ONE)
const b = await frame('Two', 800, DARK)
const saved = async () => (await call(page, 'GET', `/api/frames/${a}`)).html as string
const [TITLE, PICTURE, SHUT, NO_ID] = ['[data-doop-id="titl01"]', '[data-doop-id="pict01"]', '[data-doop-id="shut01"]', 'body > p:last-of-type']

const names = (on: Page, bar = BAR) => on.$$eval(`${bar} button`, (all) => all.map((el) => el.getAttribute('aria-label') ?? [...el.childNodes].find((n) => n.nodeType === 3)!.textContent))
const size = (on: Page, bar = BAR) => on.$eval(bar, (el) => { const r = el.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)] })
const EN = ['Ask', 'Comment', 'Edit text', 'Code', 'Copy link to element', 'More']
const PT = ['Perguntar', 'Comentar', 'Editar texto', 'Código', 'Copiar link do elemento', 'Mais']
const noWords = EN.filter((name) => name !== 'Edit text')

/* 1: what it holds, its size at three zooms */
await open(page, id)
for (const zoom of [25, 100, 400]) {
  await pick(page, TITLE)
  const { x, y } = await where(page, TITLE)
  await zoomTo(page, zoom, x, y)
  await check(`1. ${zoom}%, a text: the names`, () => names(page), EN)
  await check(`1. ${zoom}%, a text: 242px at most, 36px tall`, async () => { const [w, h] = await size(page); return [w! <= 242, h] }, [true, 36])
}
await open(page, id)
/* a click passes through something locked: the link to it picks it, as Layers does */
const linkTo = (element: string) => `?frame=${a}&element=${element}`
for (const [what, selector] of [['an image', PICTURE], ['something locked', SHUT]] as const) {
  if (selector === SHUT) await open(page, id, { link: linkTo('shut01') })
  else await pick(page, selector)
  await page.waitForSelector(BAR)
  await check(`1. ${what}: the names`, () => names(page), noWords)
  await check(`1. ${what}: 212px at most`, async () => (await size(page))[0]! <= 212, true)
}
await open(page, id)
await pick(page, TITLE)
await check('1. 30px above a thing with its squares', async () => Math.round((await where(page, TITLE)).top - (await page.$eval(BAR, (el) => el.getBoundingClientRect().bottom))), 30)
await page.hover(button('Comment'))
await check('1. this browser has a pointer that hovers', () => page.evaluate(() => matchMedia('(hover: hover)').matches), true)
await check('1. the tip of the comment has its key', () => page.$eval('[role="tooltip"], [data-slot="tooltip"]', (el) => el.textContent!.startsWith('Comment') && el.textContent!.includes('C')), true)

/* 2: Ask, and no comment */
const comments = async () => ((await call(page, 'GET', `/api/canvases/${id}`)).comments ?? []).length as number
await page.click(`${BAR} button`)
await check('2. Ask opens the line, on the thing, in place of the bar', async () => [await page.$eval('[data-ask-beside-tag]', (el) => el.textContent), !!(await page.$(BAR)), await page.evaluate(() => document.activeElement!.matches('[data-ask-beside] textarea'))], ['Title', false, true])
await page.keyboard.press('Escape')
await check('2. Esc brings the bar back', async () => !!(await page.$(BAR)), true)
await check('2. and nobody commented, on the server', comments, 0)
await pick(page, NO_ID)
await page.click(`${BAR} button`)
await check('2. a thing with no id has its name', () => page.$eval('[data-ask-beside-tag]', (el) => el.textContent), 'No id')
await page.keyboard.press('Escape')

/* 3: "…" and the right click */
const rows = async () => {
  await page.waitForSelector(`${MENU} [role="menuitem"]`)
  await wait(300)
  return page.$$eval(`${MENU} [role="menuitem"], ${MENU} [role="separator"]`, (all) => all.map((el) => (el.role === 'separator' ? '-' : el.textContent + (el.ariaDisabled === 'true' ? ' (off)' : ''))))
}
for (const [what, selector] of [['a text', TITLE], ['an image', PICTURE], ['something locked', SHUT]] as const) {
  if (selector === SHUT) await open(page, id, { link: linkTo('shut01') })
  else await pick(page, selector)
  await page.waitForSelector(BAR)
  const { x, y } = await where(page, selector)
  await page.mouse.click(x, y, { button: 'right' })
  const right = await rows()
  await check(`3. ${what}: no bar during a right click`, async () => !!(await page.$(BAR)), false)
  await page.keyboard.press('Escape')
  await page.waitForSelector(MENU, { hidden: true })
  await page.waitForSelector(BAR)
  await page.click(MORE)
  await check(`3. ${what}: "…" has the ${right.length} rows of the right click, off ones too`, async () => JSON.stringify(await rows()) === JSON.stringify(right), true)
  await check(`3. ${what}: the bar stays`, async () => !!(await page.$(BAR)), true)
  await page.keyboard.press('Escape')
  await page.waitForSelector(MENU, { hidden: true })
  await check(`3. ${what}: Esc gives "…" the keyboard, and lets go of nothing`, async () => [await page.evaluate((more) => document.activeElement!.matches(more), MORE), !!(await page.$(BAR))], [true, true])
}
/* what its rows do, on the server */
await pick(page, TITLE)
await page.click(MORE)
await page.click(row('Duplicate'))
await check('3. Duplicate: two of them, on the server', async () => (await saved()).split('>Title<').length - 1, 2)
await page.waitForSelector(BAR)
await page.click(MORE)
await page.click(row('Delete element'))
await check('3. Delete element: one again', async () => (await saved()).split('>Title<').length - 1, 1)
await pick(page, NO_ID)
await page.click(MORE)
await page.click(row('Move up'))
await check('3. Move up: it is before the locked one', async () => { const html = await saved(); return html.indexOf('No id') < html.indexOf('Locked') }, true)
await pick(page, PICTURE)
await page.click(MORE)
await page.click(row('Export'))
await check('3. Export: the menu goes, its window stays', async () => [!!(await page.$('[role="dialog"]')), !!(await page.$(MENU))], [true, false])
await page.keyboard.press('Escape')
await page.waitForSelector('[role="dialog"]', { hidden: true })

/* 4: words, code, link, comment */
await open(page, id)
await pick(page, TITLE)
await page.click(button('Edit text'))
await page.waitForSelector('[data-text-bar]')
await check('4. while one writes: one bar, the one of the text', async () => [await names(page, '[data-text-bar]'), !!(await page.$(BAR))], [['Bold', 'Italic', 'Underline', 'Strikethrough', 'Bulleted list', 'Numbered list'], false])
await check('4. 36px tall, 8px above the text', async () => [(await size(page, '[data-text-bar]'))[1], Math.round((await where(page, TITLE)).top - (await page.$eval('[data-text-bar]', (el) => el.getBoundingClientRect().bottom)))], [36, 8])
await page.keyboard.type('Said anew')
await page.keyboard.press('Escape')
await check('4. the words are on the server, and the small bar is back', async () => [(await saved()).includes('Said anew'), !!(await page.$(BAR))], [true, true])
await page.click(button('Code'))
await check('4. Code opens the code, and its button is on', async () => [(await page.$eval('[data-comment-ui] pre', (el) => el.textContent!)).includes('Said anew'), await page.$eval(button('Code'), (el) => el.getAttribute('aria-expanded'))], [true, 'true'])
await page.click(button('Code'))
await page.click(button('Copy link to element'))
await check('4. Copy link says so', () => page.$$eval('[data-slot="toast"]', (all) => all.length > 0), true)
await page.click(button('Comment'))
await page.waitForSelector('[data-comment-ui] textarea')
await page.keyboard.type('Shorter')
await page.locator('::-p-xpath(//*[@data-comment-ui]//button[normalize-space(.)="Post"])').click()
await check('4. Comment leaves one comment, with no name before it', () => page.$$eval('[data-comment-ui] > [data-who]', (all) => all.map((el) => el.getAttribute('title')!.split(': ')[1])), ['Shorter'])

/* 5: in Prototype mode */
const other = await call(page, 'POST', '/api/canvases', { name: 'Small bar, links' })
const link = async (name: string, x: number, html: string) => (await call(page, 'POST', `/api/canvases/${other.id}/frames`, { name, x, y: 0, width: 600, height: 700, html })).id as string
const from = await link('One', 0, ONE)
const to = await link('Two', 800, DARK)
await open(page, other.id)
await prototype(page)
await pick(page, PICTURE)
await page.waitForSelector('[data-proto-handle]')
const boxes = () => page.evaluate(() => ['[data-proto-handle]', '[data-proto-square]'].map((s) => Math.round(document.querySelector(s)!.getBoundingClientRect().width)))
await check('5. a square of 9px, and 14px to grab', boxes, [14, 9])
const grip = await page.$eval('[data-proto-handle]', (el) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })
const side = await where(page, PICTURE)
await check('5. in the middle of the right side', async () => [Math.abs(grip.x - side.right) < 1, Math.abs(grip.y - side.y) < 1], [true, true])
const target = await (await page.$$('[data-frame-surface]'))[1]!.evaluate((el) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })
await page.mouse.move(grip.x, grip.y)
await page.mouse.down()
await page.mouse.move(target.x, target.y, { steps: 8 })
const line = () => page.$eval('[data-proto-line]', (el) => [[...el.querySelectorAll('path')].map((p) => getComputedStyle(p).stroke), el.querySelectorAll('[marker-end]').length, Math.round(el.querySelector('[data-proto-end]')!.getBoundingClientRect().width)])
const LOOK = [['rgb(11, 11, 12)', 'rgb(255, 255, 45)'], 0, 9]
await check('5. the line one pulls: yellow with a black edge, a square at its end, no arrow', line, LOOK)
await check('5. the frame under the pointer has the thin line', () => page.$eval('[data-proto-over]', (el) => el.classList.contains('trace-line')), true)
await page.mouse.up()
await check('5. the link is on the server', async () => ((await call(page, 'GET', `/api/frames/${from}`)).html as string).includes(`data-doop-action="navigate:${to}"`), true)
await check('5. let go, it keeps that look', line, LOOK)
await pick(page, TITLE)
await check('5. another thing picked: that link has the look from before', async () => [!!(await page.$('path[data-proto-connector][marker-end]')), !!(await page.$('[data-proto-line]'))], [true, false])

/* 6: who may only comment, who may only look, both languages */
await call(page, 'PATCH', `/api/canvases/${id}`, { linkAccess: 'comment' })
const lena = await person('Lena')
await open(lena, id, { link: linkTo('titl01') })
await lena.waitForSelector(BAR)
await check('6. somebody who comments', () => names(lena), ['Comment', 'Code', 'Copy link to element'])
await check('6. 96px wide', async () => (await size(lena))[0], 96)
await check('6. 8px above a thing with no squares', async () => Math.round((await where(lena, TITLE)).top - (await lena.$eval(BAR, (el) => el.getBoundingClientRect().bottom))), 8)
const guest = await person()
await open(guest, id, { link: linkTo('titl01') })
await guest.waitForSelector(BAR)
await check('6. a guest', () => names(guest), ['Code', 'Copy link to element'])
await open(page, id, { locale: 'pt-BR', theme: 'dark' })
await pick(page, TITLE)
await check('6. in Portuguese, in the dark', () => names(page), PT)

/* 7: near the right column at 901px, and under the strip of the desktop app */
await open(page, id, { width: 901 })
await pick(page, TITLE)
await check('7. 901px: whole between the columns', () => page.$eval(BAR, (el) => { const r = el.getBoundingClientRect(); return r.left >= document.querySelector('[data-layers-panel]')!.getBoundingClientRect().right && r.right <= document.querySelector('[data-right-column]')!.getBoundingClientRect().left }), true)
await open(page, id)
await page.evaluate(() => document.documentElement.style.setProperty('--app-inset', '40px'))
await pick(page, TITLE)
await page.click(MORE)
await rows()
await check('7. under a strip of 40px the menu is whole', () => page.$eval(MENU, (el) => { const r = el.getBoundingClientRect(); return r.top >= 48 && r.bottom <= 900 }), true)
/* 8: on a frame that is turned, the bar that a column pushes does not cover the thing */
for (const [turn, column, what] of [[30, '[data-right-column]', 'by the right column'], [-30, '[data-layers-panel]', 'by the left column']] as const) {
  const canvas = (await call(page, 'POST', '/api/canvases', { name: `Turned ${turn}` })).id as string
  const one = (await call(page, 'POST', `/api/canvases/${canvas}/frames`, { name: 'One', x: 0, y: 0, width: 600, height: 700, html: ONE })).id as string
  await call(page, 'PATCH', `/api/frames/${one}`, { rotation: turn })
  await open(page, canvas, { link: `?frame=${one}&element=titl01` })
  await page.waitForSelector(BAR)
  /* the pin of the bar says where the thing is: its place in the frame, turned */
  const corners = (selector: string) => page.$eval(selector, (el) => { const q = (el as HTMLElement).getBoundingClientRect(); return { left: q.left, right: q.right, top: q.top, bottom: q.bottom } })
  const edge = await corners(column)
  const now = await corners(BAR)
  await page.mouse.move(700, 500)
  await page.mouse.wheel({ deltaX: turn > 0 ? now.right - edge.left - 60 : now.left - edge.right + 60, deltaY: 0 })
  await wait(700)
  /* the four corners of the bar and of the thing, along the sides of the frame */
  const air = () => page.evaluate((bar, degrees) => {
    const angle = (-degrees * Math.PI) / 180
    const surface = document.querySelector('[data-frame-surface]') as HTMLElement
    const box = document.querySelector(bar) as HTMLElement
    const middle = (el: Element) => { const q = el.getBoundingClientRect(); return { x: (q.left + q.right) / 2, y: (q.top + q.bottom) / 2 } }
    const zoom = Number(getComputedStyle(surface).getPropertyValue('--zoom')) || 1
    const [m, f] = [middle(box), middle(surface)]
    const [dx, dy] = [m.x - f.x, m.y - f.y]
    const y = dx * Math.sin(angle) + dy * Math.cos(angle)
    /* the thing is 200 to 250 down in a frame of 700 */
    return { bottom: Math.round((200 - 350) * zoom - (y + box.offsetHeight / 2)) }
  }, BAR, turn)
  await check(`8. ${turn}°, ${what}: pushed, it keeps its 30px over the thing`, async () => (await air()).bottom, 30)
  await check(`8. ${turn}°, ${what}: whole between the columns`, () => page.$eval(BAR, (el) => { const q = el.getBoundingClientRect(); return q.left >= document.querySelector('[data-layers-panel]')!.getBoundingClientRect().right && q.right <= document.querySelector('[data-right-column]')!.getBoundingClientRect().left }), true)
}
void b
console.log(bad ? `${bad} wrong` : 'all right')
await browser.close()
process.exit(bad ? 1 : 0)
