/* Throwaway. The three lines of "A tip, a phone, a template" on a running demo:
   real pages, real keys, real fingers, the real server. Demo data only. */
import { existsSync } from 'node:fs'
import puppeteer, { type Page } from 'puppeteer-core'

const CHROME = process.env.CHROME_PATH
if (!CHROME || !existsSync(CHROME)) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
const WEB = `http://localhost:${process.env.DEMO_WEB_PORT || 4310}`
/* PICTURES: a folder and a first word, for the pictures of the pull request */
const PICTURES = process.env.PICTURES
type Any = Record<string, any>
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
let bad = 0
type Check = (what: string, read: () => unknown, wanted: unknown) => Promise<void>
async function look(say: (line: string) => void, what: string, read: () => unknown, wanted: unknown) {
  const until = Date.now() + 5000
  let got: unknown
  do {
    got = await Promise.resolve().then(read).catch((error) => String(error).split('\n')[0])
    if (JSON.stringify(got) === JSON.stringify(wanted)) break
    await wait(100)
  } while (Date.now() < until)
  const right = JSON.stringify(got) === JSON.stringify(wanted)
  if (!right) bad++
  say(`${right ? 'ok ' : 'NO '} ${what}: ${JSON.stringify(got)}${right ? '' : `, not ${JSON.stringify(wanted)}`}`)
}

const COMPUTER = { width: 1440, height: 900 }
const PHONE = { width: 390, height: 844, hasTouch: true, isMobile: true }
const TABLET = { width: 1024, height: 1366, hasTouch: true, isMobile: true }
const MENU = '[role="menu"]'
const TIP = '[data-slot="tooltip"]'
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })

/** A page of its own person: its own cookies and settings. */
async function person(settings: Record<string, string> = {}) {
  const page = await (await browser.createBrowserContext()).newPage()
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  page.setDefaultTimeout(10_000)
  /* the parts run side by side: each page keeps its focus */
  await (await page.createCDPSession()).send('Emulation.setFocusEmulationEnabled', { enabled: true })
  await page.setViewport(COMPUTER)
  await page.goto(WEB)
  await set(page, { 'doop-locale': 'en', 'doop:onboarding': '{"dismissed":true}', ...settings })
  return page
}
const set = (page: Page, all: Record<string, string>) =>
  page.evaluate((all) => Object.entries(all).forEach(([k, v]) => localStorage.setItem(k, v)), all)
const call = (page: Page, method: string, url: string, data?: object): Promise<Any> =>
  page.evaluate(
    async (m, u, d) => {
      const body = d ? { body: JSON.stringify(d) } : {}
      const res = await fetch(u, { method: m, headers: { 'content-type': 'application/json' }, ...body })
      if (!res.ok) throw new Error(`${m} ${u}: ${res.status} ${await res.text()}`)
      return res.json()
    }, method, url, data)
const picture = async (page: Page, name: string) => {
  if (PICTURES) await page.screenshot({ path: `${PICTURES}-${name}.png` })
}

const MOD = process.platform === 'darwin' ? 'Meta' : 'Control'
const middle = (page: Page, selector: string) =>
  page.$eval(selector, (el) => { const b = el.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2] as const })

/** Maya, with a new canvas of one frame. */
async function start(theme = 'light') {
  const maya = await person({ 'doop-theme': theme })
  await call(maya, 'POST', '/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' })
  const canvas = await call(maya, 'POST', '/api/canvases', { name: 'Small repairs' })
  const url = `/api/canvases/${canvas.id}`
  const html = '<!doctype html><html><body style="font-family:sans-serif;padding:32px"><h1>Welcome</h1><p>Hello there</p></body></html>'
  const frame = await call(maya, 'POST', `${url}/frames`, { name: 'Welcome', x: 0, y: 0, width: 600, height: 400, html })
  const open = async (page: Page, picked = true) => {
    await page.goto(`${WEB}/c/${canvas.id}${picked ? `?frame=${frame.id}` : ''}`)
    await page.waitForSelector('[data-frame-title]')
    await wait(1500)
  }
  return { maya, url, frame, open }
}

/* ---- 1. the tip ---- */
async function theTip(check: Check) {
  const { maya, open } = await start()
  await open(maya)
  await maya.keyboard.press('l')
  await maya.waitForSelector('[aria-label="Search layers"]')
  await wait(600)
  const PAGES = '[aria-haspopup="menu"][aria-label*="switch page"]'
  await maya.mouse.click(...(await middle(maya, PAGES)))
  await maya.waitForSelector(MENU)
  await maya.keyboard.press('Escape')
  await maya.waitForSelector(MENU, { hidden: true })
  await check('1. after Esc in the menu of the pages, its tip is open', () => maya.$eval(TIP, (el) => el.textContent), 'Page 1')
  const over = await maya.evaluate((tip) => {
    const a = document.querySelector(tip)!.getBoundingClientRect()
    const b = document.querySelector('[aria-label="Search layers"]')!.getBoundingClientRect()
    const [left, right] = [Math.max(a.left, b.left), Math.min(a.right, b.right)]
    const [top, bottom] = [Math.max(a.top, b.top), Math.min(a.bottom, b.bottom)]
    return right > left && bottom > top ? [(left + right) / 2, (top + bottom) / 2] : null
  }, TIP)
  await check('1. it lies over the button beside it, "Search layers"', () => !!over, true)
  const [x, y] = over ?? [0, 0]
  await check('1. what is there for the pointer', () =>
    maya.evaluate((x, y) => document.elementFromPoint(x, y)?.closest('button, [data-slot="tooltip"]')?.getAttribute('aria-label') ?? 'the tip', x!, y!), 'Search layers')
  await maya.mouse.click(x!, y!)
  await check('1. one click there opens the search of Layers', () => maya.evaluate(() => document.activeElement?.tagName), 'INPUT')

  /** Every button that shows a tip when it takes the focus: how many tips, and those that take the pointer. */
  const tips = async (page: Page) => {
    const all = await page.$$('button, [role="button"], a')
    let seen = 0
    const taken: string[] = []
    for (const button of all) {
      await button.evaluate((el) => { (document.activeElement as HTMLElement | null)?.blur(); (el as HTMLElement).focus() }).catch(() => {})
      await wait(40)
      const met = await page.evaluate((tip) => {
        const el = document.querySelector(tip)
        if (!el) return null
        const b = el.getBoundingClientRect()
        const at = [[b.left + 2, b.top + 2], [b.right - 2, b.bottom - 2], [b.x + b.width / 2, b.y + b.height / 2]] as const
        const boxes = at.map(([x, y]) => document.elementFromPoint(x, y))
        return { words: el.textContent!, takes: boxes.some((m) => !!m && (el.contains(m) || m.contains(el) && m !== document.body && m !== document.documentElement)) }
      }, TIP)
      if (!met) continue
      seen++
      if (met.takes) taken.push(met.words)
    }
    return { seen, taken }
  }
  await open(maya)
  await maya.keyboard.press('l')
  await wait(800)
  for (const place of ['the editor', 'Home']) {
    if (place === 'Home') { await maya.goto(WEB); await wait(2500) }
    const { seen, taken } = await tips(maya)
    await check(`1. tips opened one by one in ${place}, more than four`, () => seen > 4, true)
    await check(`1. those of the ${seen} that take the pointer`, () => taken, [])
  }

}

/* ---- 2. the phone ---- */
async function thePhone(check: Check, say: (line: string) => void) {
  const { maya, url, open } = await start()
  const sam = await person()
  await call(sam, 'POST', '/api/auth/sign-up/email', { email: 'sam@fieldnote.example', password: 'fieldnote-demo-only', name: 'Sam Ortiz' })
  const guest = await person()
  /** A point of the empty canvas, in the upper half: clear of the bar. */
  const empty = (page: Page) =>
    page.evaluate(() => {
      for (let y = 140; y < innerHeight; y += 10)
        for (let x = 30; x < innerWidth; x += 10) {
          const around = [[x, y], [x + 20, y], [x, y + 20]].map(([a, b]) => document.elementFromPoint(a!, b!))
          if (around.every((m) => m?.classList.contains('stage') || m?.classList.contains('world'))) return [x, y] as const
        }
      throw new Error('no empty canvas')
    })
  /** The rows of the menus that are open, without the reason under a label. */
  const rows = (page: Page) =>
    page.$$eval('[role="menuitem"]', (all) => all.map((el) => (el as HTMLElement).innerText.split('\n')[0]))
  const hold = async (page: Page, x: number, y: number) => {
    const finger = await page.touchscreen.touchStart(x, y)
    await wait(1000)
    await finger.end()
    await wait(400)
  }
  const NONE: string[] = []
  const BOTH = ['Paste', 'New frame']
  const frames = async (): Promise<Any[]> => (await call(maya, 'GET', url)).frames
  const people = [
    { who: 'an editor', page: maya, link: 'none', wanted: BOTH },
    { who: 'a commenter', page: sam, link: 'comment', wanted: NONE },
    { who: 'a viewer', page: sam, link: 'view', wanted: NONE },
    { who: 'a guest with no account', page: guest, link: 'view', wanted: NONE },
  ]
  for (const { who, page, link, wanted } of people) {
    await call(maya, 'PATCH', url, { linkAccess: link })
    for (const [on, size] of [['a phone', PHONE], ['a tablet', TABLET]] as const) {
      await page.setViewport(size)
      await open(page, false)
      await hold(page, ...(await empty(page)))
      await check(`2. ${who} holds a finger on the empty canvas of ${on}`, () => rows(page), wanted)
      if (page === guest && on === 'a phone') {
        await picture(page, 'phone-light')
        await page.keyboard.press('Escape')
        await wait(300)
        const name = await page.$eval('[data-frame-title]', (el) => { const b = el.getBoundingClientRect(); return [b.x + 12, b.y + b.height / 2] as const })
        const body = await middle(page, '[data-frame-surface]')
        for (const [on, at] of [['the name of a frame', name], ['a frame', body]] as const) {
          await hold(page, ...at)
          say(`    (the same finger on ${on}: ${(await rows(page)).join(', ') || 'nothing'})`)
          await page.keyboard.press('Escape')
          await wait(300)
        }
        if (PICTURES) {
          await set(page, { 'doop-theme': 'dark' })
          await open(page, false)
          await hold(page, ...(await empty(page)))
          await picture(page, 'phone-dark')
          await set(page, { 'doop-theme': 'light' })
        }
      }
    }
    if (wanted === BOTH) {
      const [, add] = await page.$$('[role="menuitem"]')
      await add!.tap()
      await check('2. and "New frame" makes one, on the server', async () => (await frames()).map((f) => f.name).sort(), ['Frame 2', 'Welcome'])
      for (const made of (await frames()).filter((f) => f.name !== 'Welcome')) await call(maya, 'DELETE', `/api/frames/${made.id}`)
    }
    await page.setViewport(COMPUTER)
    await open(page, false)
    await page.evaluate(() => addEventListener('contextmenu', (e) => ((window as Any).stopped = e.defaultPrevented)))
    await page.mouse.click(...(await empty(page)), { button: 'right' })
    await wait(300)
    await check(`2. ${who} right-clicks it on a computer`, () => rows(page), wanted)
    await check('2. and the menu of the browser is stopped', () => page.evaluate(() => (window as Any).stopped), true)
  }

}

/* ---- 3. the template ---- */
async function theTemplate(check: Check) {
  const { maya, frame, open } = await start()
  const sheet = async () => (await call(maya, 'GET', `/api/frames/${frame.id}`)).html as string
  const chord = async (key: 'f' | 'z') => { await maya.keyboard.down(MOD); await maya.keyboard.press(key); await maya.keyboard.up(MOD) }
  const undo = MOD === 'Meta' ? '⌘Z' : 'Ctrl+Z'
  const INSERTED = `Inserted cp.tag into “Welcome” · ${undo} to undo`
  /** ⌘F on the picked frame, for an item of the demo's library. */
  const find = async (words: string) => {
    await open(maya)
    await chord('f')
    await maya.waitForSelector('[role="search"] input')
    const library = await maya.evaluate(() => (localStorage.getItem('doop-locale') === 'en' ? 'Library' : 'Biblioteca'))
    await (await maya.waitForSelector(`[role="search"] button::-p-text(${library})`))!.click()
    await maya.focus('[role="search"] input')
    await maya.keyboard.type(words)
    await maya.waitForSelector('[id^="find-row-"]')
    await wait(800)
  }
  /** What the notice says once the copy is over. */
  const notice = async () => {
    const all = await maya.$$eval('[data-slot="toast"]', (l) => l.map((el) => el.textContent))
    return all.find((words) => /cp\.tag/.test(words!) && !/^(Copying|Copiando)/.test(words!))
  }
  const count = async () => (await sheet()).match(/<[^>]+data-doop-ref="cp\.tag"/g)?.length ?? 0
  const ROW = '[id^="find-row-"] button, [id^="find-row-"] [role="button"]'

  await find('cp.tag')
  await maya.keyboard.press('Enter')
  await check('3. ↩ on cp.tag, a whole frame', notice, INSERTED)
  await picture(maya, 'notice-light')
  await check('3. it is on the page, on the server', count, 1)
  await maya.keyboard.press('Escape')
  await wait(300)
  await chord('z')
  await check(`3. ${undo} takes it out, on the server`, count, 0)

  const ways: [string, () => Promise<unknown>][] = [
    ['a click on its row', async () => {
      const row = await maya.$$(ROW)
      for (const el of row) if ((await el.evaluate((e) => e.textContent)).includes('cp.tag')) return el.click()
      throw new Error('no row')
    }],
    ['Insert, beside its preview', async () => (await maya.waitForSelector('[role="search"] button::-p-text(Insert into)'))!.click()],
    ['a drag of its row onto the frame', async () => {
      const to = await middle(maya, `[data-frame-surface]`)
      const from = await middle(maya, '[id^="find-row-"]')
      await maya.mouse.move(...from)
      await maya.mouse.down()
      await maya.mouse.move(from[0] + 20, from[1] + 20, { steps: 4 })
      await maya.mouse.move(...to, { steps: 10 })
      await wait(300)
      await maya.mouse.up()
    }],
  ]
  let there = 0
  for (const [way, act] of ways) {
    await find('cp.tag')
    await act()
    await check(`3. ${way}`, notice, INSERTED)
    await check('3. and on the server', count, ++there)
  }

  await find('Interview card')
  await maya.keyboard.press('Enter')
  await check('3. another one, found by its name', () => maya.$$eval('[data-slot="toast"]', (l) => l.map((el) => el.textContent)), [
    INSERTED.replace('cp.tag', 'cp.note-card')])

  /* a variant of a sheet that has no text with its id is lost in it: the sentence of before */
  await find('cp.tag')
  await maya.keyboard.down('Alt')
  await maya.keyboard.press('Enter')
  await maya.keyboard.up('Alt')
  await maya.keyboard.press('ArrowDown')
  await maya.keyboard.press('Enter')
  await check('3. an item that is lost in its sheet, one of its variants', async () => (await notice())?.replace(/green|amber|outline/, '…'), 'cp.tag-… was not found in its sheet: the whole sheet was copied')

  await set(maya, { 'doop-locale': 'pt-BR', 'doop-theme': 'dark' })
  await find('cp.tag')
  await maya.keyboard.press('Enter')
  await check('3. in Portuguese', notice, `cp.tag inserido em “Welcome” · ${undo} para desfazer`)
  if (PICTURES) {
    await set(maya, { 'doop-locale': 'en' })
    await find('cp.tag')
    await maya.keyboard.press('Enter')
    await check('   (picture)', notice, INSERTED)
    await picture(maya, 'notice-dark')
  }
}

/* the three parts at the same time, each with its own canvas; their lines are printed in order */
async function part(run: (check: Check, say: (line: string) => void) => Promise<void>) {
  const lines: string[] = []
  const say = (line: string) => void lines.push(line)
  await run((what, read, wanted) => look(say, what, read, wanted), say).catch((error) => {
    bad++
    say(`NO  stopped: ${(error as Error).stack}`)
  })
  return lines
}
const ONLY = process.env.ONLY
const all = Object.entries({ tip: theTip, phone: thePhone, template: theTemplate }).filter(([name]) => !ONLY || ONLY === name)
try {
  for (const lines of await Promise.all(all.map(([, run]) => part(run)))) console.log(lines.join('\n'))
  if (bad) for (const [i, page] of (await Promise.all(browser.browserContexts().map((c) => c.pages()))).flat().entries())
    await page.screenshot({ path: `/tmp/dia124-stopped-${i}.png` }).catch(() => {})
} finally {
  await browser.close()
}
console.log(bad ? `${bad} wrong` : 'all right')
process.exit(bad ? 1 : 0)
