/* Throwaway. The lines of DIA-124, "Layers and the canvas", on a demo that runs already
   (DEMO_WEB_PORT, DEMO_API_PORT). Real pages, real keys, the real server. Demo data only. */
import { existsSync } from 'node:fs'
import { Client as Mcp } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import puppeteer, { type KeyInput, type Page } from 'puppeteer-core'

const CHROME = process.env.CHROME_PATH
if (!CHROME || !existsSync(CHROME)) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const API = `http://localhost:${process.env.DEMO_API_PORT ?? 4410}`
const ONLY = process.env.ONLY?.split(',')
const PICTURES = process.env.PICTURES
type Any = Record<string, any>
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
let bad = 0
/* part 4 waits for half a minute beside the others: its lines are kept, and printed after theirs */
const later: string[] = []
/** Reads until it is right, for `patience` ms at most, then prints what it read. */
async function check(what: string, read: () => unknown, wanted: unknown, patience = 6000, say: (line: string) => unknown = console.log) {
  const right = (got: unknown) => (typeof wanted === 'function' ? wanted(got) : JSON.stringify(got) === JSON.stringify(wanted))
  const until = Date.now() + patience
  let got: unknown
  do {
    got = await Promise.resolve().then(read).catch((error) => String(error).split('\n')[0])
    if (right(got)) break
    await wait(100)
  } while (Date.now() < until)
  if (!right(got)) bad++
  say(`${right(got) ? 'ok ' : 'NO '} ${what}: ${JSON.stringify(got)}${right(got) || typeof wanted === 'function' ? '' : `, not ${JSON.stringify(wanted)}`}`)
}
async function part(name: string, run: () => Promise<void>) {
  if (ONLY && !ONLY.includes(name[0]!)) return
  console.log(`\n${name}`)
  try {
    await run()
  } catch (error) {
    bad++
    console.log('NO  stopped:', error)
  }
}

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
const setUp = await browser.newPage()
await setUp.evaluateOnNewDocument('globalThis.__name = (f) => f')
const call = (method: string, url: string, data?: object): Promise<Any> =>
  setUp.evaluate(async (m, u, d) => {
    const res = await fetch(u, { method: m, headers: { 'content-type': 'application/json' }, ...(d ? { body: JSON.stringify(d) } : {}) })
    if (!res.ok) throw new Error(`${m} ${u}: ${res.status} ${await res.text()}`)
    const text = await res.text()
    return text ? JSON.parse(text) : {}
  }, method, url, data as any)
await setUp.goto(WEB)
await setUp.evaluate(() => {
  localStorage.setItem('doop-locale', 'en')
  localStorage.setItem('doop:onboarding', '{"dismissed":true}')
})
await call('POST', '/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' })

const doc = (body: string) => `<!doctype html><html><head><title>x</title></head><body style="margin:0;font:16px sans-serif">${body}</body></html>`
const SCREEN = doc('<h1 style="margin:24px">Weekly report</h1><p style="margin:24px">Six interviews</p><ul><li>One</li><li>Two</li><li>Three</li><li>Four</li></ul><footer>End</footer>')
const newCanvas = async (name: string) => (await call('POST', '/api/canvases', { name })).id as string
const newFrame = (canvas: string, name: string, x: number, more: object = {}) =>
  call('POST', `/api/canvases/${canvas}/frames`, { name, x, y: 0, width: 420, height: 320, html: SCREEN, ...more })
const framesOf = async (canvas: string): Promise<Any[]> => (await call('GET', `/api/canvases/${canvas}`)).frames
const names = async (canvas: string) => (await framesOf(canvas)).map((f) => f.name).sort()

/** What the room says to somebody who comes in now: who is here, what is drawn, the activity. */
const roomNow = (canvas: string): Promise<Any> =>
  setUp.evaluate((id) => new Promise<Any>((done, fail) => {
    const ws = new WebSocket(`${location.origin.replace('http', 'ws')}/ws`)
    ws.onopen = () => ws.send(JSON.stringify({ type: 'join', canvasId: id, clientId: `look-${Math.random()}`, name: 'look', kind: 'user' }))
    ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.type === 'init') { ws.close(); done(m) } }
    ws.onerror = () => fail(new Error('no room'))
  }), canvas)

async function open(canvas: string, viewport: Any = { width: 1440, height: 900 }, theme = 'light'): Promise<Page> {
  const page = await browser.newPage()
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.evaluateOnNewDocument((t) => localStorage.setItem('doop-theme', t), theme)
  /* several pages are open at once: each one keeps the focus */
  await (await page.createCDPSession()).send('Emulation.setFocusEmulationEnabled', { enabled: true })
  await page.setViewport(viewport as any)
  await page.goto(`${WEB}/c/${canvas}`)
  await page.waitForSelector('[data-editor-bar]')
  await page.waitForFunction(() => { const n = document.querySelector('[data-canvas-title]')?.textContent; return !!n && !n.includes('…') })
  await wait(1500)
  return page
}
const chord = async (page: Page, held: KeyInput, key: KeyInput) => {
  await page.keyboard.down(held)
  await page.keyboard.press(key)
  await page.keyboard.up(held)
}
const MOD: KeyInput = process.platform === 'darwin' ? 'Meta' : 'Control'
const ROW = (id: string) => `[data-row-key="${id}"]`
const topOf = (page: Page, id: string) => page.$eval(ROW(id), (el) => Math.round(el.getBoundingClientRect().top))
const middle = (page: Page, selector: string) => page.$eval(selector, (el) => { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width } })
/** A click on the name in a row, clear of its caret. */
const clickRow = async (page: Page, id: string, count = 1) => {
  /* a frame that an undo brought back has a new id: its row comes once the room has said so */
  await page.waitForSelector(ROW(id))
  const at = await page.$eval(ROW(id), (el) => { const r = el.getBoundingClientRect(); return { x: r.x + 60, y: r.y + r.height / 2 } })
  await page.mouse.click(at.x, at.y, { count })
}

await part('1. the sheet of a phone', async () => {
  const canvas = await newCanvas('Thirty screens')
  const all: Any[] = []
  for (let i = 1; i <= 30; i++) all.push(await newFrame(canvas, `Screen ${String(i).padStart(2, '0')}`, i * 500))
  const id = (n: number) => all[n - 1]!.id as string
  const page = await open(canvas, { width: 390, height: 844, isMobile: true, hasTouch: true })
  const tap = async (x: number, y: number) => { await page.touchscreen.tap(x, y) }
  const more = await middle(page, '[data-editor-more]')
  await tap(more.x, more.y)
  const layers = await page.waitForSelector('::-p-xpath(//*[starts-with(@role,"menuitem")][starts-with(normalize-space(.),"Layers")])')
  await wait(400)
  const box = (await layers!.boundingBox())!
  await tap(box.x + 40, box.y + box.height / 2)
  await page.waitForSelector('[role="tree"]')
  await wait(900)
  const tree = (await (await page.$('[role="tree"]'))!.boundingBox())!
  const scroll = (to: number) => page.$eval('[role="tree"]', (el, top) => { el.scrollTop = top }, to)
  const touchRow = async (what: string, row: string, want?: number) => {
    const before = await topOf(page, row)
    if (want !== undefined && (before < tree.y || before > tree.y + tree.height)) throw new Error(`${what}: the row is out of view`)
    await tap(140, before + 20)
    await wait(700)
    await check(`${what}: it is picked`, () => page.$eval(ROW(row), (el) => el.getAttribute('aria-selected')), 'true')
    await check(`${what}: how far the row went`, async () => (await topOf(page, row)) - before, (px: number) => Math.abs(px) <= 1, 800)
  }
  /** the frame whose row is nearest to a height of the sheet, 0 its top, 1 its foot */
  const rowAt = (share: number) => page.evaluate((y) => {
    const rows = [...document.querySelectorAll('[role="tree"] [data-row-key]')].filter((r) => !r.getAttribute('data-row-key')!.includes('|'))
    return rows.sort((a, b) => Math.abs(a.getBoundingClientRect().top + 20 - y) - Math.abs(b.getBoundingClientRect().top + 20 - y))[0]!.getAttribute('data-row-key')!
  }, tree.y + tree.height * share)
  await scroll(300)
  await wait(200)
  await touchRow('the first touch, in the middle of a scrolled list', await rowAt(0.5), 1)
  await touchRow('another one lower, with one open above it', await rowAt(0.85), 1)
  await scroll(500)
  await wait(200)
  await touchRow('one at the foot of the sheet', await rowAt(0.94), 1)
  await touchRow('one near the top', await rowAt(0.12), 1)
  await scroll(0)
  await wait(200)
  await touchRow('the second row, with the list at its top', id(29), 1)
  await scroll(0)
  await wait(200)
  await touchRow('one lower, with the list at its top again', await rowAt(0.6), 1)
  await scroll(0)
  await wait(200)
  await touchRow('the very first row', id(30), 1)
  await scroll(99999)
  await wait(200)
  await touchRow('the very last row', id(1), 1)
  await page.close()

  const wide = await open(canvas)
  await wide.$eval('[role="tree"]', (el) => { el.scrollTop = 200 })
  await wait(200)
  const wideTree = (await (await wide.$('[role="tree"]'))!.boundingBox())!
  for (const [where, share] of [['in the middle', 0.5], ['at the foot', 0.97]] as const) {
    const row = await wide.evaluate((y) => [...document.querySelectorAll('[role="tree"] [data-row-key]')].filter((r) => !r.getAttribute('data-row-key')!.includes('|') && r.getBoundingClientRect().bottom <= y).at(-1)!.getAttribute('data-row-key')!, wideTree.y + wideTree.height * share)
    const before = await topOf(wide, row)
    await clickRow(wide, row)
    await wait(700)
    await check(`on a computer, a row ${where}: how far it went`, async () => (await topOf(wide, row)) - before, (px: number) => Math.abs(px) <= 1, 800)
  }
  await wide.close()
})

await part('2. delete in Layers', async () => {
  const canvas = await newCanvas('To delete')
  const [a, b, c] = [await newFrame(canvas, 'Alpha', 0), await newFrame(canvas, 'Beta', 500), await newFrame(canvas, 'Gamma', 1000)]
  await newFrame(canvas, 'Delta', 1500)
  await call('PATCH', `/api/frames/${c.id}`, { locked: true })
  const page = await open(canvas)
  const undo = () => chord(page, MOD, 'z')
  await clickRow(page, a.id)
  await chord(page, MOD, 'a')
  await page.keyboard.press('Backspace')
  await check('a click in Layers, select all, Backspace: only the locked one is left', () => names(canvas), ['Gamma'])
  await undo()
  await check('one undo brings all of it back', () => names(canvas), ['Alpha', 'Beta', 'Delta', 'Gamma'])
  const now = await framesOf(canvas)
  const idOf = (name: string) => now.find((f) => f.name === name)!.id as string
  await clickRow(page, idOf('Beta'))
  await page.keyboard.press('Delete')
  await check('one frame, Delete: it alone goes', () => names(canvas), ['Alpha', 'Delta', 'Gamma'])
  await undo()
  await check('and comes back', () => names(canvas), ['Alpha', 'Beta', 'Delta', 'Gamma'])
  await clickRow(page, idOf('Gamma'))
  await page.keyboard.press('Backspace')
  await wait(600)
  await check('a locked frame alone stays', () => names(canvas), ['Alpha', 'Beta', 'Delta', 'Gamma'])
  const alpha = (await framesOf(canvas)).find((f) => f.name === 'Alpha')!.id as string
  await clickRow(page, alpha)
  const layer = await page.waitForSelector(`[data-row-key^="${alpha}|"][data-row-key*="h1"]`)
  await layer!.click({ offset: { x: 60, y: 10 } })
  await page.keyboard.press('Backspace')
  await check('an element picked: it goes, its frame stays', async () => {
    const f = (await framesOf(canvas)).find((one) => one.name === 'Alpha')
    return [!!f, f?.html.includes('Weekly report')]
  }, [true, false])
  await undo()
  await check('and comes back', async () => (await framesOf(canvas)).find((one) => one.name === 'Alpha')?.html.includes('Weekly report'), true)
  await clickRow(page, alpha, 2)
  await page.waitForSelector(`${ROW(alpha)} input`)
  await page.keyboard.press('End')
  await page.keyboard.press('Backspace')
  await check('a name being typed: Backspace takes a letter', () => page.$eval(`${ROW(alpha)} input`, (el) => (el as HTMLInputElement).value), 'Alph')
  await page.keyboard.press('Escape')
  await check('and no frame', () => names(canvas), ['Alpha', 'Beta', 'Delta', 'Gamma'])
  /* a page of the left column has the keyboard, then the mouse picks a frame on the canvas */
  await page.click('[data-testid="pages-list"] [aria-current="page"]')
  await check('a click on a page: it has the keyboard', () => page.evaluate(() => !!document.activeElement?.closest('[data-testid="pages-list"]')), true)
  await page.keyboard.press('Backspace')
  await wait(600)
  await check('Backspace there deletes nothing', () => names(canvas), ['Alpha', 'Beta', 'Delta', 'Gamma'])
  /* its name: a click in its page would pick an element there */
  const name = await page.evaluate(() => {
    const r = [...document.querySelectorAll('[data-frame-name]')].find((el) => el.textContent === 'Beta')!.getBoundingClientRect()
    return { x: r.x + 8, y: r.y + r.height / 2 }
  })
  await page.mouse.click(name.x, name.y)
  const beta = (await framesOf(canvas)).find((f) => f.name === 'Beta')!.id as string
  await check('then the mouse picks a frame on the canvas', () => page.$eval(ROW(beta), (el) => el.getAttribute('aria-selected')), 'true')
  await page.keyboard.press('Backspace')
  await check('Backspace: that frame goes', () => names(canvas), ['Alpha', 'Delta', 'Gamma'])
  await undo()
  await check('and comes back', () => names(canvas), ['Alpha', 'Beta', 'Delta', 'Gamma'])
  await page.close()
})

await part('3. a double-click with nothing typed', async () => {
  const canvas = await newCanvas('Nothing typed')
  const f = await newFrame(canvas, 'Report', 0)
  const page = await open(canvas)
  const state = async () => ({ said: (await roomNow(canvas)).activity.map((a: Any) => `${a.id} ${a.message}`), at: (await call('GET', `/api/frames/${f.id}`)).updatedAt })
  let before = await state()
  /** What the server wrote since the last look: lines of the activity, and whether the frame was saved. */
  const since = async () => {
    await wait(900)
    const now = await state()
    const got = { said: now.said.filter((line: string) => !before.said.includes(line)).map((line: string) => line.slice(line.indexOf(' ') + 1)), saved: now.at !== before.at }
    before = now
    return got
  }
  const still = (what: string) => check(what, since, { said: [], saved: false }, 0)
  const line = await middle(page, '[data-frame-name]')
  const words = async () => {
    const box = await page.$eval('[data-frame-surface]', (el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, k: r.width / 420 } })
    return { x: box.x + 90 * box.k, y: box.y + 45 * box.k }
  }
  await page.mouse.click(line.x, line.y, { count: 2, delay: 40 })
  await wait(400)
  await page.keyboard.press('Escape')
  await still('the line above a frame, twice, then Esc')
  const editing = () => page.waitForFunction(() => document.activeElement?.tagName === 'IFRAME')
  const twice = async () => { const at = await words(); await page.mouse.click(at.x, at.y, { count: 2, delay: 40 }); await editing(); await wait(200) }
  await twice()
  await page.keyboard.press('Escape')
  await still('its heading, twice, then Esc')
  await twice()
  await page.mouse.click(700, 780)
  await still('its heading, twice, then a click elsewhere')
  await page.keyboard.press('Escape')
  for (const [what, keys] of [['Esc', ['Escape']], ['Enter', ['Enter']], ['one more space, then Enter', ['End', 'Space', 'Enter']]] as const) {
    await clickRow(page, f.id, 2)
    await page.waitForSelector(`${ROW(f.id)} input`)
    for (const key of keys) await page.keyboard.press(key)
    await still(`its row in Layers, twice, then ${what}`)
  }
  await clickRow(page, f.id, 2)
  await page.waitForSelector(`${ROW(f.id)} input`)
  await page.mouse.click(700, 780)
  await still('its row in Layers, twice, then a click elsewhere')
  await twice()
  await page.keyboard.type('Monthly report')
  await page.keyboard.press('Escape')
  await check('something typed, then Esc: it is saved, and said once', since, { said: ['updated the design of “Report”'], saved: true }, 0)
  await check('and the words are there', async () => (await call('GET', `/api/frames/${f.id}`)).html.includes('Monthly report'), true)
  await page.close()
})

await part('7. an arrow after a drag in Layers', async () => {
  const canvas = await newCanvas('Dragged')
  const [from, to] = [await newFrame(canvas, 'From', 0), await newFrame(canvas, 'To', 500)]
  const page = await open(canvas)
  await clickRow(page, from.id)
  const layer = (await (await page.waitForSelector(`[data-row-key^="${from.id}|"][data-row-key*="h1"]`))!.boundingBox())!
  const over = (await (await page.$(ROW(to.id)))!.boundingBox())!
  await page.mouse.move(layer.x + 80, layer.y + 14)
  await page.mouse.down()
  await page.mouse.move(over.x + 80, over.y + 20, { steps: 8 })
  await page.mouse.move(over.x + 80, over.y + 14, { steps: 3 })
  await page.mouse.up()
  await check('the heading went from one frame to the other', async () => { const all = await framesOf(canvas); return ['From', 'To'].map((n) => all.find((f) => f.name === n)!.html.split('Weekly report').length - 1) }, [0, 2])
  await wait(700)
  const rowsOf = (id: string) => page.$$eval(`[data-row-key^="${id}|"]`, (all) => all.length > 0)
  const arrow = async (id: string) => { const r = (await (await page.$(`${ROW(id)} [data-icon]`))!.boundingBox())!; await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2) }
  const was = await rowsOf(to.id)
  await arrow(to.id)
  await check('the first click on its arrow turns it', () => rowsOf(to.id), !was, 1500)
  await arrow(to.id)
  await check('and the second one turns it back', () => rowsOf(to.id), was, 1500)
  await page.close()
})

const silent = part('4. an agent goes silent (what it read is at the end)', async () => {
  const { secret } = await call('POST', '/api/agent-keys', { name: 'Silent' })
  const quiet = async (says: boolean) => {
    const canvas = await newCanvas(says ? 'An agent that says' : 'An agent that does not')
    const agent = new Mcp({ name: 'silent', version: '1.0.0' })
    await agent.connect(new StreamableHTTPClientTransport(new URL('/mcp', API), { requestInit: { headers: { Authorization: `Bearer ${secret}` } } }))
    const tool = (name: string, args: object) => agent.callTool({ name, arguments: { agent_name: 'Robin', ...args } }).then((got: Any) => {
      if (got.isError) throw new Error(`${name}: ${got.content?.[0]?.text}`)
    })
    const page = await open(canvas)
    if (says) await tool('set_status', { canvas_id: canvas, status: 'Drawing the report' })
    const f = await newFrame(canvas, 'Drawn', 0, { html: '' })
    await tool('append_frame_html', { frame_id: f.id, html_chunk: '<!doctype html><html><body><h1>Half', start: true })
    const last = Date.now()
    const seen = () => page.evaluate(() => ({
      face: !!document.querySelector('[data-presence]')?.querySelector('[aria-label*="Robin"], [title*="Robin"]'),
      arrow: !!document.querySelector('[data-cursor="agent"]'),
      drafting: !!document.querySelector('[data-frame-title]')?.textContent?.includes('Robin'),
    }))
    const gone: Record<string, number> = {}
    let there: string[] = []
    await wait(1000)
    const first = await seen()
    const what = says ? 'one that had said what it does' : 'one that had not'
    await check(`${what}: its face, its arrow and its tag are there`, () => first, { face: true, arrow: true, drafting: true }, 0, (line) => later.push(line))
    while (Date.now() - last < 70_000) {
      const now = await seen()
      for (const [part, on] of Object.entries(now)) if (!on && !(part in gone)) gone[part] = Math.round((Date.now() - last) / 100) / 10
      there = Object.keys(now).filter((part) => !(part in gone))
      if (there.length === 0) break
      await wait(100)
    }
    await agent.close()
    await check(`${what}: seconds until each one left`, () => gone, (g: Any) => {
      const s = Object.values(g) as number[]
      return s.length === 3 && Math.max(...s) - Math.min(...s) <= 0.5 && Math.min(...s) >= 29.5 && Math.max(...s) <= 32
    }, 0, (line) => later.push(line))
    await page.close()
  }
  await Promise.all([quiet(false), quiet(true)])
})

await part('5. a screen reader and the line above a frame at rest', async () => {
  const canvas = await newCanvas('Read aloud')
  const f = await newFrame(canvas, 'Checkout', 0, { width: 900 })
  await newFrame(canvas, 'Other', 1100)
  const page = await open(canvas)
  const heard = async () => {
    const tree = await page.accessibility.snapshot({ interestingOnly: false })
    const out: string[] = []
    const walk = (n: Any | null) => { if (!n) return; if (n.role === 'StaticText' || n.role === 'img' || n.role === 'image') out.push(n.name); (n.children ?? []).forEach(walk) }
    walk(tree as Any)
    return out.filter((w) => /problem|all good/.test(w)).length
  }
  await check('the server knows what the checks found', async () => { const one = await call('GET', `/api/frames/${f.id}`); return !!one.lint && !!one.checks }, true, 60_000)
  await wait(500)
  await page.mouse.move(700, 800)
  await check('what a screen reader has of both frames, at rest', () => heard(), 2)
  const seen = () => page.$$eval('[data-checks]', (all) => all.filter((el) => { const r = el.getBoundingClientRect(); return r.width > 2 && getComputedStyle(el).visibility === 'visible' && getComputedStyle(el).display !== 'none' }).length)
  await check('nothing of it is seen', seen, 0)
  const line = await middle(page, '[data-frame-name]')
  await page.mouse.move(line.x, line.y)
  await check('under the pointer it is seen', seen, 1)
  await check('and is still heard once for each frame', () => heard(), 2)
  await page.close()
})

await part('6. the disc of Changes requested on the picked row', async () => {
  const canvas = await newCanvas('A red disc')
  const f = await newFrame(canvas, 'Checkout', 0)
  await newFrame(canvas, 'Pricing', 500)
  const g = await call('GET', `/api/frames/${f.id}`)
  await call('PUT', `/api/frames/${f.id}/approval`, { statusId: 'changes', expectedUpdatedAt: g.updatedAt })
  for (const theme of ['dark', 'light']) {
    const page = await open(canvas, { width: 1440, height: 900, deviceScaleFactor: 2 }, theme)
    const contrast = async () => {
      const at = await page.$eval(`${ROW(f.id)} [data-shape]`, (el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width } })
      const clip = { x: at.x - 6, y: at.y, width: at.w + 6, height: at.w }
      const png = await page.screenshot({ clip, encoding: 'base64' })
      return setUp.evaluate(async (data) => {
        const img = new Image()
        img.src = `data:image/png;base64,${data}`
        await img.decode()
        const c = document.createElement('canvas')
        c.width = img.width; c.height = img.height
        const g = c.getContext('2d')!
        g.drawImage(img, 0, 0)
        const lum = (x: number, y: number) => { const [r, gg, b] = [...g.getImageData(x, y, 1, 1).data].slice(0, 3).map((v) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4 }) as [number, number, number]; return 0.2126 * r + 0.7152 * gg + 0.0722 * b }
        const [a, b] = [lum(24, 12), lum(3, 12)].sort((x, y) => x - y) as [number, number]
        return Math.round(((b + 0.05) / (a + 0.05)) * 100) / 100
      }, png)
    }
    const three = (ratio: number) => ratio >= 3
    await page.mouse.move(800, 700)
    await check(`${theme}, the row at rest`, contrast, three, 1000)
    const box = await middle(page, ROW(f.id))
    await page.mouse.move(box.x - 60, box.y)
    await wait(300)
    await check(`${theme}, under the pointer`, contrast, three, 1000)
    await clickRow(page, f.id)
    await wait(300)
    await check(`${theme}, picked and under the pointer`, contrast, three, 1000)
    await page.mouse.move(800, 700)
    await wait(300)
    await check(`${theme}, picked`, contrast, three, 1000)
    if (PICTURES) {
      const panel = (await (await page.$('[data-layers-panel]'))!.boundingBox())!
      const row = (await (await page.$(ROW(f.id)))!.boundingBox())!
      await page.screenshot({ path: `${PICTURES}-${theme}.png` as `${string}.png`, clip: { x: panel.x, y: row.y - 80, width: panel.width, height: 260 } })
    }
    await page.close()
  }
})

await silent
console.log(`\n4. an agent goes silent\n${later.join('\n')}`)
await browser.close()
console.log(bad ? `\n${bad} wrong` : '\nall right')
process.exit(bad ? 1 : 0)
