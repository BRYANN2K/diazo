/* Throwaway. The phone's "Getting started", the shortcuts on two systems, the reasons in a menu.
   Real pages, real keys, a real finger, the real server of the demo. Demo data only. */
import { existsSync } from 'node:fs'
import path from 'node:path'
import puppeteer, { type Page } from 'puppeteer-core'

const { WEB, DEMO_EMAIL, DEMO_PASSWORD } = await import(path.resolve('scripts/seed-demo.ts'))
const CHROME = process.env.CHROME_PATH
if (!CHROME || !existsSync(CHROME)) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
type Any = Record<string, any>
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
let bad = 0
async function check(what: string, read: () => unknown, wanted: unknown) {
  const until = Date.now() + 8000
  let got: unknown
  do {
    got = await Promise.resolve().then(read).catch((error) => String(error).split('\n')[0])
    if (JSON.stringify(got) === JSON.stringify(wanted)) break
    await wait(150)
  } while (Date.now() < until)
  const right = JSON.stringify(got) === JSON.stringify(wanted)
  if (!right) bad++
  console.log(`${right ? 'ok ' : 'NO '} ${what}: ${JSON.stringify(got)}${right ? '' : `, not ${JSON.stringify(wanted)}`}`)
}

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
const call = (page: Page, method: string, url: string, data?: object): Promise<Any> =>
  page.evaluate(
    async (m, u, d) => {
      const body = d ? { body: JSON.stringify(d) } : {}
      const res = await fetch(u, { method: m, headers: { 'content-type': 'application/json' }, ...body })
      if (!res.ok) throw new Error(`${m} ${u}: ${res.status} ${await res.text()}`)
      return res.json()
    }, method, url, data)

interface Look { width?: number; height?: number; locale?: string; system?: string; onboarding?: string }
/** Somebody with a browser of their own; a width under 700 is a phone, with a finger. */
async function person() {
  const context = await browser.createBrowserContext()
  return async (url: string, look: Look = {}) => {
    const { width = 1280, height = 900, locale = 'en', system = 'Linux x86_64', onboarding = '{"dismissed":true}' } = look
    const page = await context.newPage()
    /* tsx wraps every function in __name, which the page does not have */
    await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
    await page.evaluateOnNewDocument((l, s, o) => {
      localStorage.setItem('doop-locale', l)
      localStorage.setItem('doop:onboarding', o)
      Object.defineProperty(Navigator.prototype, 'platform', { configurable: true, get: () => s })
    }, locale, system, onboarding)
    const phone = width < 700
    await page.setViewport({ width, height, isMobile: phone, hasTouch: phone })
    await page.goto(WEB + url)
    if (url.startsWith('/c/')) {
      await page.waitForSelector('[data-editor-bar]')
      await wait(1500)
    }
    return page
  }
}
const text = (page: Page, selector: string) => page.$eval(selector, (el) => (el as HTMLElement).innerText)
const press = async (page: Page, words: string) => (await page.waitForSelector(`button::-p-text(${words})`, { visible: true }))!.click()
/** The rows of the open menu: its words and its key. */
const rows = (page: Page) =>
  page.$$eval('[role="menu"] [role^="menuitem"]', (all) =>
    all.map((row) => ({
      words: (row as HTMLElement).innerText.split('\n').filter(Boolean),
      off: row.getAttribute('aria-disabled') === 'true',
      key: row.querySelector('[data-slot="kbd"], [data-slot="menu-hint"]')?.textContent ?? '',
    })))
/** Whether a notice has these words; if not, all that were seen. */
const notice = (words: string, page: Page, seen = new Set<string>()) => async () => {
  for (const one of await page.$$eval('[data-slot="toast"]', (all) => all.map((t) => t.textContent!))) seen.add(one)
  return [...seen].some((one) => one.includes(words)) || [...seen]
}
const keyOf = async (page: Page, label: string) => (await rows(page)).find((row) => row.words[0] === label)?.key

try {
  const maya = await person()
  const home = await maya('/')
  await call(home, 'POST', '/api/auth/sign-in/email', { email: DEMO_EMAIL, password: DEMO_PASSWORD })
  const list = async (page: Page) => { const all: Any = await call(page, 'GET', '/api/canvases'); return (all.canvases ?? all) as Any[] }
  const app = (await list(home)).find((c) => c.name.includes('Web app'))!
  const kit = (await list(home)).find((c) => c.name === 'Fieldnote UI kit')!

  /* 1. somebody new, whose browser never saw Diazo: an account of their own, and its first canvas */
  const theo = await person()
  const hello = await theo('/')
  await call(hello, 'POST', '/api/auth/sign-up/email', { email: `theo${Date.now()}@fieldnote.example`, password: DEMO_PASSWORD, name: 'Theo Park' })
  const first = await call(hello, 'POST', '/api/canvases', { name: 'A first canvas with a long name' })
  const START = '[data-chrome-layer] button[aria-haspopup="dialog"]'
  /** Whether a finger meets the button at its corners and its middle, and what it runs into. */
  const start = (page: Page) =>
    page.evaluate((selector) => {
      const button = document.querySelector(selector)
      if (!button) return 'no button'
      const box = button.getBoundingClientRect()
      const free = [[0.05, 0.2], [0.95, 0.2], [0.5, 0.5], [0.05, 0.8], [0.95, 0.8]].every(([x, y]) =>
        button.contains(document.elementFromPoint(box.left + box.width * x!, box.top + box.height * y!)))
      const others = ['[data-top-island="left"]', '[data-top-island="right"]', '[data-chrome-layer] > div > .glass', '[data-run-card]', '[data-editor-bar]', '[data-zoom-controls]']
      const meets = others.filter((other) => {
        const it = document.querySelector(other)?.getBoundingClientRect()
        return it?.width && it.left < box.right && it.right > box.left && it.top < box.bottom && it.bottom > box.top
      })
      return [button.textContent!.trim(), free ? 'free' : 'covered', box.left >= 0 && box.right <= innerWidth ? 'inside' : 'outside', ...meets]
    }, START)
  for (const [locale, name, lede] of [
    ['en', 'Getting started', 'Two steps to bring your own agent onto the canvas.'],
    ['pt-BR', 'Primeiros passos', 'Dois passos para trazer seu próprio agente para o canvas.'],
  ] as const)
    for (const width of [390, 360]) {
      const page = await theo(`/c/${first.id}`, { width, height: 740, locale, onboarding: '{}' })
      await check(`1. ${locale}, ${width}px: the button`, () => start(page), [`${name}0/2`, 'free', 'inside'])
      await page.tap(START)
      await check(`1. ${locale}, ${width}px: a tap opens it`, async () => (await text(page, '[role="dialog"]')).includes(lede), true)
      await page.close()
    }
  /* with a notice of Memory, which the demo has waiting, and an agent at work */
  const busy = await maya(`/c/${app.id}`, { width: 360, height: 740, onboarding: '{}' })
  await check('1. a notice of Memory is there', async () => (await busy.$$('[data-chrome-layer] > div > .glass')).length > 0, true)
  await check('1. beside it, the button', () => start(busy), ['Getting started0/2', 'free', 'inside'])
  await call(home, 'POST', `/api/canvases/${app.id}/cards`, { title: 'Try a warmer pricing page' })
  await check('1. the card of a run is there', async () => (await busy.$$('[data-run-card]')).length > 0, true)
  await check('1. beside it, the button', () => start(busy), ['Getting started0/2', 'free', 'inside'])
  await busy.close()
  for (const [who, open, access] of [['somebody who can comment', theo, 'comment'], ['a guest', await person(), 'view']] as const) {
    await call(home, 'PATCH', `/api/canvases/${app.id}`, { linkAccess: access })
    const page = await open(`/c/${app.id}`, { width: 390, height: 740, onboarding: '{}' })
    await check(`1. ${who} has none, as before`, () => start(page), 'no button')
    await page.close()
  }

  /* 2. the shortcuts, on each system */
  const box = await call(home, 'POST', '/api/canvases', { name: 'Keys to read' })
  const items: Any = await call(home, 'GET', `/api/libraries/${kit.id}/items`)
  const item = items.hits[0].item.id
  const html = `<body style="margin:0"><main data-doop-id="mmmmmm" style="padding:40px"><div data-doop-ref="${item}" data-doop-ref-lib="${kit.id}" data-doop-ref-rev="0" data-doop-id="bbbbbb" style="height:120px">Block</div></main></body>`
  const card = await call(home, 'POST', `/api/canvases/${box.id}/frames`, { name: 'Card', x: 0, y: 0, width: 500, height: 400, html })
  /* a library with one item that Find can lift out of its frame: the demo's own items are whole frames */
  const shelf = await call(home, 'POST', '/api/canvases', { name: 'A shelf' })
  await call(home, 'POST', `/api/canvases/${shelf.id}/frames`, {
    name: 'cp.badge — Badge', x: 0, y: 0, width: 300, height: 120,
    html: '<body style="margin:0"><main style="padding:40px"><div data-doop-item="cp.badge" data-doop-id="badge1">New</div></main></body>',
  })
  await call(home, 'POST', '/api/libraries', { canvasId: shelf.id, preset: 'sheets' })
  const shelved = async () => (await call(home, 'GET', `/api/libraries/${shelf.id}/items`)).hits.map((h: Any) => [h.item.id, h.item.locator])
  await check('2. an item to insert', shelved, [['cp.badge', { elementId: 'badge1' }]])
  /* the runs of Usage that changed a frame which is still there, by their place in the list */
  const undoable: string[] = []
  for (const run of (await call(home, 'GET', `/api/canvases/${app.id}/usage`)).runs as Any[]) {
    const told = await call(home, 'GET', `/api/canvases/${app.id}/runs/${run.id}`).catch(() => null)
    if (told?.frames.some((f: Any) => f.exists && (f.created || f.beforeVersionId))) undoable.push(run.id)
  }
  for (const [system, m, a, s, locale] of [
    ['MacIntel', '⌘', '⌥', '⇧', 'en'],
    ['Linux x86_64', 'Ctrl+', 'Alt+', 'Shift+', 'en'],
    ['Linux x86_64', 'Ctrl+', 'Alt+', 'Shift+', 'pt-BR'],
  ] as const) {
    const on = `2. ${system.slice(0, 5)}, ${locale}`
    const en = locale === 'en'
    const look = { system, locale }
    const rail = await maya('/libraries', look)
    const search = en ? `Search canvases (${m}K)` : `Buscar canvases (${m}K)`
    await rail.waitForSelector('button[aria-label*="canvases ("]')
    await check(`${on}: the name of the rail's search`, () => rail.$eval('button[aria-label*="canvases ("]', (el) => el.ariaLabel), search)
    await rail.hover('button[aria-label*="canvases ("]')
    await check(`${on}: its tip`, () => rail.$eval('[data-slot="tooltip"]', (el) => el.firstChild!.textContent), search)
    await rail.close()
    const community = await maya('/community', look)
    await check(`${on}: the gallery's search`, () => community.$$eval('kbd', (l) => l.map((k) => k.textContent)), [`${m}K`])
    await community.close()
    const library = await maya(`/l/${kit.id}`, look)
    await check(`${on}: a library's search`, () => library.$$eval('kbd', (l) => l.map((k) => k.textContent)), [`${m}F`])
    await library.close()
    const none = await theo('/libraries', look)
    await check(`${on}: no library yet`, async () => (await text(none, 'body')).includes(en ? `from ${m}F, browse` : `pelo ${m}F, navega`), true)
    await none.close()

    const page = await maya(`/c/${box.id}?frame=${card.id}`, look)
    const title = async () => { const at = (await (await page.waitForSelector('[data-frame-title]'))!.boundingBox())!; return [at.x + 15, at.y + at.height / 2] as const }
    await page.mouse.click(...(await title()), { button: 'right' })
    await page.waitForSelector('[role="menu"]')
    await check(`${on}: a frame's menu, Hide`, () => keyOf(page, en ? 'Hide' : 'Ocultar'), `${m}${s}H`)
    await check(`${on}: a frame's menu, Lock`, () => keyOf(page, en ? 'Lock' : 'Bloquear'), `${m}${s}L`)
    await page.keyboard.press('Escape')
    await page.waitForSelector('[role="menu"]', { hidden: true })
    await page.click('[data-zoom-controls] button')
    await page.waitForSelector('[role="menu"]')
    await check(`${on}: the menu of the zoom`, async () => (await rows(page)).map((row) => row.key).filter(Boolean), [`${m}+`, `${m}−`, `${s}1`, `${s}2`, `${m}0`, `${s}R`, `${s}'`, `${m}${a}\\`, `${s}C`])
    await page.keyboard.press('Escape')
    await page.waitForSelector('[role="menu"]', { hidden: true })
    /* a block whose item moved on in its library: its Update asks first */
    await page.goto(`${WEB}/c/${box.id}?frame=${card.id}&element=bbbbbb`)
    await press(page, en ? 'Update' : 'Atualizar')
    await check(`${on}: before a block is replaced`, async () => (await text(page, '[role="alertdialog"]')).includes(en ? `${m}Z undoes it.` : `${m}Z desfaz.`), true)
    await page.keyboard.press('Escape')
    await page.waitForSelector('[role="alertdialog"]', { hidden: true })
    /* find in the libraries, and insert into the frame */
    await page.goto(`${WEB}/c/${box.id}?frame=${card.id}`)
    await page.waitForSelector('[data-frame-title]')
    await wait(1500)
    const mod = system === 'MacIntel' ? 'Meta' : 'Control'
    await page.keyboard.down(mod)
    await page.keyboard.press('f')
    await page.keyboard.up(mod)
    await page.waitForSelector('[role="search"] input')
    await (await page.waitForSelector(`[role="search"] [data-slot="segmented-item"]::-p-text(${en ? 'Library' : 'Biblioteca'})`))!.click()
    await page.focus('[role="search"] input')
    await page.keyboard.type('cp.badge')
    await wait(2000) // the answer of the server to the whole word
    await check(`${on}: Find, its foot`, () => page.$$eval('[role="search"] kbd', (l) => l.map((k) => k.textContent).filter((k) => k !== '⌥↩' && k !== 'Alt+↩')), ['↩', `${s}↩`, `${m}C`])
    await check(`${on}: Find, for a screen reader`, async () => (await page.$eval('[role="search"] .sr-only[aria-live]', (el) => el.textContent))!.includes(en ? `${s}click: go to it` : `${s}clique: ir até ele`), true)
    await page.keyboard.press('Enter')
    await check(`${on}: the notice of an insert`, notice(en ? `${m}Z to undo` : `${m}Z para desfazer`, page), true)
    await page.close()
    /* a hidden frame, picked in Layers */
    await call(home, 'PATCH', `/api/frames/${card.id}`, { hidden: true })
    const hidden = await maya(`/c/${box.id}`, look)
    /* the panel stays open from one visit to the next */
    if (!(await hidden.$('[role="treeitem"]'))) await hidden.click('[data-layers-toggle]')
    await (await hidden.waitForSelector('[role="treeitem"] ::-p-text(Card)'))!.click()
    await check(`${on}: the button of a hidden frame`, () => hidden.$$eval('.stage button kbd', (l) => l.map((k) => k.textContent)), [`${m}${s}H`])
    await hidden.close()
    await call(home, 'PATCH', `/api/frames/${card.id}`, { hidden: false })
  }
  /* a run rolled back, once for each system: Usage has the runs of the demo */
  for (const [n, system, m] of [[0, 'MacIntel', '⌘'], [1, 'Linux x86_64', 'Ctrl+']] as const) {
    const page = await maya(`/c/${app.id}`, { system })
    await page.click('[data-editor-more]')
    await (await page.waitForSelector('[role="menuitem"]::-p-text(Usage)'))!.click()
    await page.waitForSelector('[title="Open the run"]')
    const listed = (await call(page, 'GET', `/api/canvases/${app.id}/usage`)).runs as Any[]
    await (await page.$$('[title="Open the run"]'))[listed.findIndex((run) => run.id === undoable[n])]!.click()
    await press(page, 'Roll back this run')
    await wait(800)
    const anyway = await page.$('[role="alertdialog"] button::-p-text(Roll back anyway)')
    await anyway?.click()
    await check(`2. ${system.slice(0, 5)}: the notice of a rollback`, notice(`${m}Z puts`, page), true)
    await page.close()
  }

  /* 3. why a row is off, under a finger */
  await call(home, 'PATCH', `/api/frames/${card.id}`, { locked: true })
  await home.evaluate(() => localStorage.setItem('doop:layers-open', '0')) // Layers was left open, and covers a phone
  /** A finger that goes down, stays a second and goes up: the first row of each menu that opened. */
  const held = async (page: Page, x: number, y: number) => {
    const finger = await page.touchscreen.touchStart(x, y)
    await wait(1000)
    await finger.end()
    await wait(400)
    return page.$$eval('[role="menu"]', (all) => all.map((menu) => (menu.querySelector('[role^="menuitem"]') as HTMLElement).innerText.split('\n')[0]))
  }
  const closed = async (page: Page) => { await page.keyboard.press('Escape'); await page.waitForSelector('[role="menu"]', { hidden: true }) }
  const off = async (page: Page) => (await rows(page)).filter((row) => row.off).map((row) => row.words.filter((w) => w !== row.key).join(' | '))
  const fit = (page: Page) =>
    page.$eval('[role="menu"]', (menu) => {
      const at = menu.getBoundingClientRect()
      menu.scrollTop = menu.scrollHeight
      const last = [...menu.querySelectorAll('[role^="menuitem"]')].at(-1)!.getBoundingClientRect()
      return [at.top >= 0 && at.bottom <= innerHeight && at.right <= innerWidth ? 'inside' : 'outside', last.bottom <= at.bottom ? 'to the last row' : 'cut']
    })
  for (const [locale, width, height, lock, cut, paste, none, remove, history, why] of [
    ['en', 390, 740, 'This frame is locked. Unlock it first.', 'Cut', 'Paste', 'No frame copied yet.', 'Delete frame', 'Show version history', 'Select one frame to see its versions'],
    ['pt-BR', 360, 520, 'Este frame está bloqueado. Desbloqueie-o primeiro.', 'Recortar', 'Colar', 'Nenhum frame copiado ainda.', 'Excluir frame', 'Mostrar histórico de versões', 'Selecione um frame para ver as versões dele'],
  ] as const) {
    const page = await maya(`/c/${box.id}`, { width, height, locale })
    const on = `3. ${locale}, ${width} by ${height}`
    const at = (await (await page.waitForSelector('[data-frame-title]'))!.boundingBox())!
    const copy = locale === 'en' ? 'Copy' : 'Copiar'
    const inside = await held(page, at.x + 15, at.y + at.height + 60)
    await check(`${on}: a finger held inside the frame opens one menu`, () => inside, [copy])
    await closed(page)
    const canvas = await held(page, width - 30, 140)
    await check(`${on}: held on the empty canvas, one menu`, () => canvas, [paste])
    await closed(page)
    const named = await held(page, at.x + 15, at.y + at.height / 2)
    await check(`${on}: held on the frame's name, one menu`, () => named, [copy])
    await check(`${on}: a locked frame`, () => off(page), [`${cut} | ${lock}`, `${paste} | ${none}`, `${remove} | ${lock}`])
    await check(`${on}: each reason meets the finger`, () =>
      page.$$eval('[role="menu"] [aria-disabled="true"]', (all) =>
        all.map((row) => {
          row.scrollIntoView({ block: 'nearest' })
          const reason = row.querySelector(':scope > span > span')!
          const it = reason.getBoundingClientRect()
          return document.elementFromPoint(it.left + it.width / 2, it.top + it.height / 2) === reason
        })), [true, true, true])
    await check(`${on}: the menu fits, and scrolls`, () => fit(page), ['inside', 'to the last row'])
    await page.keyboard.press('Escape')
    await page.waitForSelector('[role="menu"]', { hidden: true })
    await page.goto(`${WEB}/c/${box.id}`)
    await page.waitForSelector('[data-frame-title]')
    await wait(1500)
    await page.tap('[data-editor-more]')
    await page.waitForSelector('[role="menu"]')
    await check(`${on}: "…", Version history`, async () => (await off(page)).includes(`${history} | ${why}`), true)
    await check(`${on}: "…" fits, and scrolls`, () => fit(page), ['inside', 'to the last row'])
    await page.close()
  }
  /* on a computer: the row alone, and the tip under the pointer */
  const wide = await maya(`/c/${box.id}`)
  const name = (await (await wide.waitForSelector('[data-frame-title]'))!.boundingBox())!
  await wide.mouse.click(name.x + 15, name.y + name.height / 2, { button: 'right' })
  await wide.waitForSelector('[role="menu"]')
  await check('3. on a computer: the rows say no more', () => off(wide), ['Cut', 'Paste', 'Delete frame'])
  await (await wide.waitForSelector('[role="menuitem"]::-p-text(Delete frame)'))!.hover()
  await check('3. on a computer: the tip', () => wide.$eval('[data-slot="tooltip"]', (el) => el.firstChild!.textContent), 'This frame is locked. Unlock it first.')
} catch (error) {
  bad++
  console.log('NO  stopped:', error)
  const last = (await Promise.all(browser.browserContexts().map((context) => context.pages()))).flat().at(-1)
  await last?.screenshot({ path: '/tmp/dia34-stopped.png' })
} finally {
  await browser.close()
}
console.log(bad ? `${bad} wrong` : 'all right')
process.exit(bad ? 1 : 0)
