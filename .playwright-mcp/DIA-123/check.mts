/* Throwaway. The place where an agent will draw next, in the running demo: an agent connected
   over MCP takes a card and waits, so the place stays as long as we look. Demo data only. */
import { existsSync } from 'node:fs'
import { Client as Mcp } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import puppeteer, { type Page } from 'puppeteer-core'
import sharp from 'sharp'

const CHROME = process.env.CHROME_PATH
if (!CHROME || !existsSync(CHROME)) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
const WEB = `http://localhost:${process.env.DEMO_WEB_PORT}`
const API = `http://localhost:${process.env.DEMO_API_PORT}`
const { DEMO_EMAIL, DEMO_PASSWORD } = await import(`${process.cwd()}/scripts/seed-demo.ts`)
const SHOTS = process.env.SHOTS /* a prefix for pictures */
type Any = Record<string, any>
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
let bad = 0
async function check(what: string, read: () => unknown, wanted: unknown) {
  const until = Date.now() + 8000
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
const page: Page = await browser.newPage()
try {
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.setViewport({ width: 1440, height: 900 })
  await page.goto(WEB)
  const call = (method: string, url: string, data?: object): Promise<Any> =>
    page.evaluate(
      async (m, u, d) => {
        const body = d ? { body: JSON.stringify(d) } : {}
        const res = await fetch(u, { method: m, headers: { 'content-type': 'application/json' }, ...body })
        if (!res.ok) throw new Error(`${m} ${u}: ${res.status} ${await res.text()}`)
        return res.json()
      }, method, url, data)
  await call('POST', '/api/auth/sign-in/email', { email: DEMO_EMAIL, password: DEMO_PASSWORD })
  const canvas = await call('POST', '/api/canvases', { name: 'Marketing site' })
  const url = `/api/canvases/${canvas.id}`
  const { secret } = await call('POST', '/api/agent-keys', { name: 'Scout' })
  const agent = new Mcp({ name: 'scout', version: '1.0.0' })
  await agent.connect(new StreamableHTTPClientTransport(new URL('/mcp', API), { requestInit: { headers: { Authorization: `Bearer ${secret}` } } }))
  const tool = async (name: string, args: Any, agent_name = 'Scout'): Promise<string> => {
    const answer: Any = await agent.callTool({ name, arguments: { canvas_id: canvas.id, agent_name, ...args } })
    if (answer.isError) throw new Error(`${name}: ${answer.content[0].text}`)
    return answer.content[0].text
  }
  const design = (title: string) =>
    `<!doctype html><html><body style="margin:0;font-family:sans-serif;background:#f6f2e8;color:#17352b"><main style="padding:48px"><p>Fieldnote</p><h1 style="font-size:44px">${title}</h1><p>Your team will find every interview here.</p></main></body></html>`
  await call('POST', `${url}/frames`, { name: 'Onboarding', width: 640, height: 480, x: 0, y: 120, html: design('Name your workspace') })

  /** A card that the agent takes, and does nothing with yet. */
  const take = async (title: string, name = 'Scout') => {
    await call('POST', `${url}/cards`, { title, route: { to: 'outside' } })
    const { cards } = JSON.parse((await tool('list_queued_cards', {}, name)).split('\n\n')[0]!)
    await tool('claim_card', { run_id: cards[0].run_id }, name)
    await tool('set_status', { status: 'Reading the brief' }, name)
    return cards[0].run_id as string
  }
  const state = async (run: string) => (await call('GET', `/api/runs/${run}`)).run?.state

  const GHOST = '[data-ghost-frame]'
  const ghosts = () => page.$$eval(GHOST, (all) => all.length)
  const inside = (selector: string) => page.$$eval(`${GHOST} ${selector}`, (all) => all.length)
  /** The words over the place that one can see whole, piece by piece, each with its colours. */
  const title = () =>
    page.$eval(GHOST, (ghost) => {
      const row = ghost.firstElementChild!.getBoundingClientRect()
      return [...ghost.firstElementChild!.children].flatMap((el) => {
        const box = el.getBoundingClientRect()
        if (box.top > row.bottom - 1 || box.right > row.right + 1) return []
        const css = getComputedStyle(el)
        return [[el.textContent, css.color, css.backgroundColor]]
      })
    })
  const zoomShown = () => page.evaluate(() => /(\d+)%/.exec(document.body.innerText)?.[1])
  /** The strip of the screen over the left side of the place: how much of its
   *  height the line covers, and how dark or light the line is there. */
  const side = async () => {
    const box = (await (await page.$(GHOST))!.boundingBox())!
    const clip = { x: Math.floor(box.x) - 4, y: Math.round(box.y) + 8, width: 5, height: Math.min(160, Math.floor(box.height) - 16) }
    const { data, info } = await sharp(await page.screenshot({ clip })).removeAlpha().raw().toBuffer({ resolveWithObject: true })
    const rows = Array.from({ length: info.height }, (_, y) =>
      Array.from({ length: info.width }, (_, x) => data[(y * info.width + x) * info.channels]!))
    const page0 = rows[0]![0]!
    const black = page0 > 127
    /* a white line stands 1 px off, so the last column, where the inside may begin, is left out */
    const marked = rows.filter((row) => (black ? row : row.slice(0, 4)).some((value) => (black ? value < page0 - 80 : value > page0 + 80))).length / rows.length
    return [black ? 'black' : 'white', marked === 0 ? 'no line' : marked > 0.8 ? 'solid' : marked > 0.3 && marked < 0.75 ? 'dashed' : `${marked}`]
  }
  const picture = async (name: string) => {
    if (!SHOTS) return
    await wait(1500)
    await page.screenshot({ path: `${SHOTS}${name}.png` })
  }
  const width = () => page.$eval(GHOST, (el) => el.getBoundingClientRect().width)
  /** Zoom out with the wheel until the place is this wide, then bring it to the middle with the wheel. */
  const look = async (wide: number) => {
    await page.mouse.move(720, 420)
    await page.keyboard.down('Control')
    for (let i = 0; i < 80 && (await width()) > wide; i++) {
      await page.mouse.wheel({ deltaY: (await width()) > wide * 1.3 ? 30 : 6 })
      await wait(50)
    }
    await page.keyboard.up('Control')
    const box = (await (await page.$(GHOST))!.boundingBox())!
    await page.mouse.wheel({ deltaX: Math.round(box.x + box.width / 2 - (wide > 200 ? 1020 : 720)), deltaY: Math.round(box.y + box.height / 2 - 420) })
    await wait(600)
  }
  const show = async (locale: string, theme: string) => {
    await page.evaluate((l, t) => {
      localStorage.setItem('doop-locale', l)
      localStorage.setItem('doop-theme', t)
      localStorage.setItem('doop:onboarding', '{"dismissed":true}')
    }, locale, theme)
    /* an agent that says nothing for a while leaves the canvas */
    await tool('set_status', { status: 'Reading the brief' })
    await page.goto(`${WEB}/c/${canvas.id}`)
    await page.waitForSelector('[data-frame-title]')
    await wait(1000)
    if (await ghosts()) await look(520)
  }

  const CYAN = 'rgb(16, 203, 255)'
  const BLACK = 'rgb(11, 11, 12)'
  const NONE = 'rgba(0, 0, 0, 0)'
  const name = ['Scout', BLACK, CYAN]

  const first = await take('The page people see after they sign up')
  await show('en', 'light')
  await check('0. the place is there', ghosts, 1)
  await check('1. light page: its line', side, ['black', 'dashed'])
  await check('1. squares', () => inside('.pick-square'), 0)
  await check('2. over it', title, [name, ['Works here next', 'rgb(102, 102, 107)', NONE]])
  await check('3. jellyfish', () => inside('canvas'), 0)
  const still = async () => {
    const clip = (await (await page.$(GHOST))!.boundingBox())!
    const one = await page.screenshot({ clip, encoding: 'base64' })
    await wait(700)
    return (await page.screenshot({ clip, encoding: 'base64' })) === one
  }
  await check('3. two pictures 0.7 s apart are the same', still, true)
  await picture('light')

  /* zoom out with the wheel, as far as a frame of 64 px */
  await look(66)
  console.log(`    zoom ${await zoomShown()}%, the place is ${await page.$eval(GHOST, (el) => Math.round(el.getBoundingClientRect().width))} px wide`)
  await check('2. zoomed out: the name is left alone', title, [name])
  await check('1. zoomed out: its line', async () => (await side())[0], 'black')

  await show('en', 'dark')
  await check('1. dark page: its line', side, ['white', 'dashed'])
  await check('2. dark: over it', title, [name, ['Works here next', 'rgb(164, 164, 171)', NONE]])
  await picture('dark')

  await show('pt-BR', 'light')
  await check('6. in Portuguese', async () => (await title()).map((piece) => piece[0]), ['Scout', 'Trabalha aqui em seguida'])
  const paint = (color: string | null) => call('PUT', `${url}/pages/${encodeURIComponent(canvas.pages[0].id)}/background`, { color })
  await paint('#12324a')
  await check('1. on a page painted dark blue: its line', side, ['white', 'dashed'])
  await check('2. and its words', async () => (await title())[1]?.[1], 'rgb(255, 255, 255)')
  await paint(null)
  await show('en', 'light')

  /* 4. the agent starts */
  const made = JSON.parse((await tool('create_frame', { name: 'Welcome', width: 640, height: 480, html: design('Welcome') })).split('\n\n')[0]!)
  const real = `[data-frame-id="${made.id ?? made.frame?.id ?? made.frame_id}"]`
  await wait(300)
  await check('4. it starts: the place is gone', ghosts, 0)
  await check('4. a real frame is there', () => page.$$eval('[data-frame-name]', (all) => all.map((el) => el.textContent)), ['Onboarding', 'Welcome'])
  await check('4. with four cyan squares', () => page.$$eval('[data-holder-squares=agent] > *', (all) => all.map((el) => getComputedStyle(el).backgroundColor)), Array(4).fill(CYAN))
  await tool('finish_card', { run_id: first, outcome: 'done', summary: 'The page is in.' })
  await tool('set_status', { status: '' })

  /* 5. it stops, or fails, before it draws: agents that have drawn nothing here yet */
  const second = await take('A page to stop', 'Scout Two')
  await check('5. another card: the place is there', ghosts, 1)
  const stop = await page.waitForSelector('button ::-p-text(Stop)', { visible: true, timeout: 5000 }).catch(() => null)
  if (stop) await stop.click()
  else console.log('    no Stop button')
  await check('5. Stop in the app: the server says', () => state(second), 'stopped')
  await check('5. and the place is gone', ghosts, 0)
  await tool('set_status', { status: '' }, 'Scout Two')
  const third = await take('A page that fails', 'Scout Three')
  await check('5. a third card: the place is there', ghosts, 1)
  await tool('finish_card', { run_id: third, outcome: 'failed', summary: 'The brief is empty.' }, 'Scout Three')
  await check('5. it fails: the server says', () => state(third), 'failed')
  await check('5. and the place is gone', ghosts, 0)

  /* the agent of the demo itself, with its stand-in model: it answers and draws nothing */
  await page.evaluate((selector) => {
    const seen = new Set<string>()
    Object.assign(window, { seenGhosts: seen })
    new MutationObserver(() => document.querySelectorAll<HTMLElement>(selector).forEach((el) => seen.add(el.innerText.replace(/\s+/g, ' ').trim())))
      .observe(document.body, { childList: true, subtree: true, characterData: true })
  }, GHOST)
  await call('POST', `${url}/cards`, { title: 'Say what is on this canvas' })
  await check('7. the Diazo Agent, for a moment', () => page.evaluate(() => [...(window as any).seenGhosts]), ['Diazo Works here next'])
  await check('7. and gone when it is done', ghosts, 0)
} catch (error) {
  bad++
  console.log('NO  stopped:', error)
  await page.screenshot({ path: '/tmp/dia123-stopped.png' })
} finally {
  await browser.close()
}
console.log(bad ? `${bad} wrong` : 'all right')
process.exit(bad ? 1 : 0)
