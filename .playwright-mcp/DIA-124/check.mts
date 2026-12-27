/* Throwaway. ⌘Z in the running demo while the answers of the server are held back: real pages, real keys,
   and the frames read back from the server. Demo data only. */
import { existsSync } from 'node:fs'
import { Client as Mcp } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import puppeteer, { type KeyInput } from 'puppeteer-core'

const CHROME = process.env.CHROME_PATH
if (!CHROME || !existsSync(CHROME)) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
const API = `http://localhost:${process.env.DEMO_API_PORT ?? 4410}`
const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
type Any = Record<string, any>
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
let bad = 0
async function check(what: string, read: () => unknown, wanted: unknown) {
  const until = Date.now() + 4000
  let got: unknown
  do {
    got = await Promise.resolve().then(read).catch((error) => String(error).split('\n')[0])
    if (JSON.stringify(got) === JSON.stringify(wanted)) break
    await wait(100)
  } while (Date.now() < until)
  const right = JSON.stringify(got) === JSON.stringify(wanted)
  if (!right) bad++
  console.log(`${right ? 'ok ' : 'NO '} ${what}: ${JSON.stringify(got)}${right ? '' : `, not ${JSON.stringify(wanted)}`}`)
}

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
try {
  const page = await browser.newPage()
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  page.setDefaultTimeout(8000)
  await page.setViewport({ width: 1440, height: 900 })
  await page.goto(WEB)
  await page.evaluate(() => {
    localStorage.setItem('doop-locale', 'en')
    localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  })
  /** A request with the session of the page, but not through what is held back. */
  const call = async (method: string, url: string, data?: object): Promise<Any> => {
    const cookie = (await browser.cookies()).map((c) => `${c.name}=${c.value}`).join('; ')
    const headers = { 'content-type': 'application/json', origin: WEB, cookie }
    const res = await fetch(API + url, { method, headers, ...(data ? { body: JSON.stringify(data) } : {}) })
    if (!res.ok) throw new Error(`${method} ${url}: ${res.status} ${await res.text()}`)
    return res.json() as Promise<Any>
  }
  await page.evaluate(
    (email, password) =>
      fetch('/api/auth/sign-in/email', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email, password }),
      }).then((r) => r.status),
    'maya@fieldnote.example',
    'fieldnote-demo-only',
  )
  const { secret } = await call('POST', '/api/agent-keys', { name: 'Painter' })

  /* the slow server: it does what it is asked, and its answers wait until `release` */
  const cdp = await page.createCDPSession()
  let holding = false
  let asked: string[] = []
  let held: string[] = []
  const let_ = (requestId: string) => cdp.send('Fetch.continueRequest', { requestId }).catch(() => {})
  cdp.on('Fetch.requestPaused', ({ requestId, request }) => {
    if (request.method === 'GET') return void let_(requestId)
    if (holding) held.push(requestId)
    else void let_(requestId)
  })
  await cdp.send('Fetch.enable', {
    patterns: ['*/api/frames/*', '*/api/canvases/*/frames'].map((urlPattern) => ({ urlPattern, requestStage: 'Response' as const })),
  })
  /* the checks of a design, which the app starts by itself, are not counted */
  const writes = (req: Any) => req.method() !== 'GET' && /\/api\/(frames\/|canvases\/[^/]+\/frames)/.test(req.url()) && !/\/(checks|lint)$/.test(req.url())
  let pending = 0
  page.on('request', (req) => { if (writes(req)) { asked.push(`${req.method()} ${new URL(req.url()).pathname.replace(/[^/]{8,}/g, 'id')} ${(req.postData() ?? '').slice(0, 60)}`); pending++ } })
  page.on('requestfinished', (req) => { if (writes(req)) pending-- })
  page.on('requestfailed', (req) => { if (writes(req)) pending-- })
  /** From here no answer comes. Those of what was done before are read first. */
  const hold = async () => {
    for (let n = 0; n < 100 && pending > 0; n++) await wait(50)
    await wait(100)
    holding = true
    asked = []
  }
  const release = async () => {
    holding = false
    for (const id of held.splice(0)) await let_(id)
    await wait(600)
  }

  const mac = await page.evaluate(() => /mac/i.test(navigator.platform))
  const MOD: KeyInput = mac ? 'Meta' : 'Control'
  const chord = async (key: KeyInput, ...with_: KeyInput[]) => {
    for (const k of with_) await page.keyboard.down(k)
    await page.keyboard.press(key)
    for (const k of [...with_].reverse()) await page.keyboard.up(k)
  }
  const undo = () => chord('z', MOD)
  const redo = () => chord('z', MOD, 'Shift')

  let canvas: Any = {}
  const html = (words: string) => `<!doctype html><html><body><h1>${words}</h1></body></html>`
  /** A new canvas with a frame for each name, side by side, open in the page. */
  const open = async (...names: string[]) => {
    canvas = await call('POST', '/api/canvases', { name: 'Undo to try' })
    for (const [i, name] of names.entries())
      await call('POST', `/api/canvases/${canvas.id}/frames`, { name, x: i * 400, y: 0, width: 320, height: 300, html: html(name) })
    await page.goto(`${WEB}/c/${canvas.id}`)
    await page.waitForSelector('[data-editor-bar]')
    if (names.length) await page.waitForSelector('[data-frame-title]')
    await wait(1000)
  }
  const frames = async (): Promise<Any[]> => (await call('GET', `/api/canvases/${canvas.id}`)).frames
  const frame = async (name: string) => (await frames()).find((f) => f.name === name)!
  /** Where each frame is, on the server. */
  const places = async () => Object.fromEntries((await frames()).map((f) => [f.name, `${f.x},${f.y}`]))
  const title = async (name: string) => (await page.waitForSelector(`[data-frame-name]::-p-text(${name})`))!
  const pick = async (name: string) => (await title(name)).click()
  /** Drag a frame by its title, down, right, down: the app joins quick moves along one axis in one step. Its places on the server, the first one before it moved. */
  const drag = async (name: string, times: number) => {
    await wait(700)
    const trail = [(await places())[name]!]
    for (let i = 0; i < times; i++) {
      const box = (await (await title(name)).boundingBox())!
      await page.mouse.move(box.x + 8, box.y + 6)
      await page.mouse.down()
      await page.mouse.move(box.x + 8 + (i % 2 ? 40 : 0), box.y + 6 + (i % 2 ? 0 : 40), { steps: 4 })
      await page.mouse.up()
      for (let n = 0; n < 40 && (await places())[name] === trail.at(-1); n++) await wait(50)
      trail.push((await places())[name]!)
    }
    if (new Set(trail).size !== times + 1) throw new Error(`the frame did not move: ${trail.join(' / ')}`)
    return trail
  }
  const boxOf = async (name: string) => {
    const box = (await (await title(name)).boundingBox())!
    return { x: box.x, y: box.y + 30 }
  }
  const click = async (selector: string) => (await page.waitForSelector(selector))!.click()
  const menuItem = async (label: string) => (await page.waitForSelector(`[role^="menuitem"]::-p-text(${label})`))!
  /** Somebody else writes in a frame, from another session. */
  const ben = (id: string, words: string) => call('PATCH', `/api/frames/${id}`, { html: html(words) })

  /* ---- 1. ⌘Z waits its turn ---- */
  const doors: [string, () => Promise<void>][] = [
    ['the keys', undo],
    ['"…" in the bar', async () => {
      await click('[data-editor-bar] [aria-label="More"]')
      await (await menuItem('Undo')).click()
      await wait(250)
    }],
    ['the main menu', async () => {
      await click('[aria-label="Main menu"]')
      await (await menuItem('Edit')).click()
      await (await menuItem('Undo')).click()
      await wait(250)
    }],
    ['the palette', async () => {
      await chord('k', MOD)
      await page.waitForSelector('[cmdk-input]')
      await page.keyboard.type('Undo')
      await wait(200)
      await page.keyboard.press('Enter')
      await wait(300)
    }],
  ]
  const only = process.argv.slice(2)
  /** One part of the script. One that stops says so, and the next one goes on. */
  const part = async (n: string, run: () => Promise<void>) => {
    if (only.length && !only.includes(n)) return
    await run().catch(async (error) => {
      bad++
      console.log(`NO  part ${n} stopped:`, String(error?.stack ?? error).slice(0, 700))
      await page.screenshot({ path: `/tmp/dia124-undo-stopped-${n}.png` })
    })
    await release()
  }
  await part('1', async () => {
    await open('One', 'Two')
    const two = (await places()).Two
    for (const [door, press] of doors) {
      const [start] = await drag('One', 3)
      await hold()
      for (let i = 0; i < 3; i++) await press()
      await wait(200)
      await check(`1. ${door}: one request at a time`, () => asked.length, 1)
      if (asked.length !== 1) console.log('    asked:', asked)
      await release()
      await check(`1. ${door}: three presses undo three moves`, places, { One: start, Two: two })
    }

    let trail = await drag('One', 3)
    await hold()
    await undo(); await undo(); await redo()
    await release()
    await check('1. undo, undo, redo, in this order', places, { One: trail[2], Two: two })

    await hold()
    await page.keyboard.down(MOD)
    for (let i = 0; i < 30; i++) { await page.keyboard.down('z'); await wait(10) }
    await page.keyboard.up('z'); await page.keyboard.up(MOD)
    await release()
    await check('1. a key held while one is on its way undoes one, and stops with the finger', places, { One: trail[1], Two: two })

    trail = await drag('One', 3)
    await hold()
    await undo(); await undo(); await undo()
    const moved = (await drag('Two', 1))[1]
    await release()
    await check('1. a frame moved meanwhile stays, and the two that waited go away', places, { One: trail[2], Two: moved })
    await undo()
    await check('1. the next press undoes that move', places, { One: trail[2], Two: two })

    await open('One', 'Two')
    trail = await drag('One', 2)
    await hold()
    await drag('Two', 1) // the answer to its save is held: the presses wait for it
    await undo(); await undo(); await undo()
    await call('DELETE', `/api/frames/${(await frame('Two')).id}`)
    await release()
    await check('1. one that fails: those behind it go away', places, { One: trail[2] })

    await open('One')
    trail = await drag('One', 3)
    await hold()
    await undo(); await undo(); await undo()
    await page.evaluate(() => { history.pushState({}, '', '/'); dispatchEvent(new PopStateEvent('popstate')) })
    await page.waitForSelector('[data-editor-bar]', { hidden: true, timeout: 8000 })
    await release()
    await check('1. the canvas is left: what waited goes away', places, { One: trail[2] })
  })

  /* ---- 2. an answer older than the screen ---- */
  await part('2', async () => {
  await open('Hero')
  const hero = await frame('Hero')
  await ben(hero.id, 'Second')
  await wait(800)
  const drawIn = async () => {
    const at = await boxOf('Hero')
    await page.keyboard.press('r')
    await page.mouse.move(at.x + 20, at.y + 60)
    await page.mouse.down()
    await page.mouse.move(at.x + 80, at.y + 110, { steps: 4 })
    await page.mouse.up()
    await page.keyboard.press('v')
  }
  const restore = async () => {
    await pick('Hero')
    await chord('k', MOD)
    await page.waitForSelector('[cmdk-input]')
    await page.keyboard.type('Show version history')
    await wait(200)
    await page.keyboard.press('Enter')
    await click('[role="dialog"] button::-p-text(v1)')
    await wait(600)
    await click('[role="dialog"] button::-p-text(Restore)')
  }
  await call('POST', `/api/canvases/${canvas.id}/components`, { name: 'Pill', html: '<button>Pill</button>' })
  await page.reload()
  await title('Hero')
  await wait(1500)
  const place = async () => {
    await pick('Hero')
      if (!(await page.$('[data-component-menu]'))) {
        if (!(await page.$('[data-layers-panel]'))) await page.keyboard.press('l')
        await click('[data-layers-view]')
        await (await menuItem('Components')).click()
      }
    await click('[data-component-menu]')
    await (await menuItem('Insert instance')).click()
  }
  const design = async () => (await frame('Hero')).html as string
  for (const [door, change] of [['a drawing in a frame', drawIn], ['a version restored', restore], ['a component placed', place]] as const) {
    const before = await design()
    await change()
    await wait(900)
    await check(`2. ${door}: it changes the frame`, async () => (await design()) !== before, true)
    await undo()
    await check(`2. ${door}: ⌘Z undoes it`, async () => (await design()) === before, true)
    await hold()
    await change()
    await wait(700)
    await ben(hero.id, `Ben, ${door}`)
    await wait(500)
    await release()
    const theirs = await design()
    await undo()
    await wait(1200)
    await check(`2. ${door}: ⌘Z leaves what somebody else wrote before the answer`, async () => [(await design()) === theirs, theirs.includes(`Ben, ${door}`)], [true, true])
    if (door === 'a version restored') await page.keyboard.press('Escape')
    await page.reload()
    await title('Hero')
    await wait(1500)
  }
  await hold()
  const known = (await frames()).map((f) => f.id)
  await page.keyboard.press('r')
  await page.mouse.move(900, 700); await page.mouse.down(); await page.mouse.move(980, 760, { steps: 4 }); await page.mouse.up()
  await wait(700)
  const drawn = (await frames()).find((f) => !known.includes(f.id))!
  await call('PATCH', `/api/frames/${drawn.id}`, { name: 'Named by Ben' })
  await wait(400)
  await release()
  await page.keyboard.press('v')
  await undo()
  await check('2. a creation keeps its step: ⌘Z takes it away', async () => (await frames()).some((f) => f.id === drawn.id), false)
  })

  /* ---- 3. a frame comes back as it left ---- */
  await part('3', async () => {
  const agent = new Mcp({ name: 'painter', version: '1.0.0' })
  await agent.connect(new StreamableHTTPClientTransport(new URL('/mcp', API), { requestInit: { headers: { Authorization: `Bearer ${secret}` } } }))
  const paint = (id: string, words: string) =>
    agent.callTool({ name: 'set_frame_html', arguments: { frame_id: id, html: html(words) + `<!--${'x'.repeat(4000)}-->`, agent_name: 'Painter' } })
  const back = async (id: string) => (await frames()).find((f) => f.id === id)
  const newest = async () => (await frames()).at(-1)!
  const CHANGED = { name: 'By an agent', x: 520, y: 40, width: 300, height: 280, locked: false }
  const seen = (f: Any | undefined) => f && Object.fromEntries(Object.keys(CHANGED).map((k) => [k, f[k] ?? false]))

  await open()
  await page.keyboard.press('r')
  await page.mouse.move(500, 300); await page.mouse.down(); await page.mouse.move(700, 500, { steps: 4 }); await page.mouse.up()
  await wait(900)
  await page.keyboard.press('v')
  const made = await newest()
  await call('PATCH', `/api/frames/${made.id}`, CHANGED)
  await paint(made.id, 'Drawn since')
  await wait(500) // the design still plays on the page: it holds only a part of it
  await undo()
  await check('3. created, then ⌘Z: gone', () => back(made.id).then((f) => !f), true)
  await redo()
  await check('3. ⇧⌘Z: back with what an agent drew', async () => (await newest())?.html.includes('Drawn since</h1></body></html>'), true)
  await check('3. and its name, place and size', async () => seen(await newest()), CHANGED)

  await open('Left')
  await pick('Left')
  await page.keyboard.press('Delete')
  await check('3. deleted', async () => (await frames()).length, 0)
  await undo()
  await check('3. ⌘Z: back', async () => (await frames()).length, 1)
  const again = await newest()
  await call('PATCH', `/api/frames/${again.id}`, CHANGED)
  await paint(again.id, 'Drawn since')
  await wait(6000)
  await redo()
  await check('3. ⇧⌘Z: gone again', async () => (await frames()).length, 0)
  await undo()
  await check('3. ⌘Z: back with what an agent drew', async () => (await newest())?.html.includes('Drawn since</h1></body></html>'), true)
  await check('3. and its name, place and size', async () => seen(await newest()), CHANGED)

  await open('A', 'B')
  await pick('A')
  await page.keyboard.down('Shift'); await pick('B'); await page.keyboard.up('Shift')
  await chord('d', MOD)
  await check('3. two frames duplicated', async () => (await frames()).length, 4)
  await wait(600)
  const copy = await newest()
  await ben(copy.id, 'Ben in the copy')
  await wait(500)
  await undo()
  await check('3. ⌘Z: both copies gone', async () => (await frames()).length, 2)
  await redo()
  await check('3. ⇧⌘Z: both back, one with what was drawn in it', async () => {
    const all = await frames()
    return [all.length, all.filter((f) => f.html.includes('Ben in the copy')).length]
  }, [4, 1])
  await agent.close()
  })
} catch (error) {
  bad++
  console.log('NO  stopped:', error)
  await (await browser.pages()).at(-1)?.screenshot({ path: '/tmp/dia124-undo-stopped.png' })
} finally {
  await browser.close()
}
console.log(bad ? `${bad} wrong` : 'all right')
process.exit(bad ? 1 : 0)
