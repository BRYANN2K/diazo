/* Throwaway. The same canvas, with a comment of each kind, in the page from before and in the page
   of now, on one server: compared pixel by pixel at 1440, 900 and 390px. Then what each build weighs.
   OLD_DIST is the build of the commit from before, NEW_DIST the one of now (dist/); WORK keeps the pictures. */
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'
import { gzipSync } from 'node:zlib'
import puppeteer, { type Page } from 'puppeteer-core'
import { preview } from 'vite'

type Any = Record<string, any>
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const OUT = process.env.WORK!
mkdirSync(path.join(OUT, 'shots'), { recursive: true })
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
let bad = 0
const is = (what: string, ok: boolean, got: unknown = '') => {
  if (!ok) bad++
  console.log(ok ? `ok  ${what}` : `NO  ${what}: ${JSON.stringify(got)}`)
}
const freePort = () =>
  new Promise<number>((done) => {
    const probe = createServer().listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as AddressInfo
      probe.close(() => done(port))
    })
  })

const dist = { old: process.env.OLD_DIST!, new: process.env.NEW_DIST ?? path.join(ROOT, 'dist') }
function weigh(dir: string) {
  const all = { js: [0, 0], css: [0, 0] }
  let text = ''
  for (const file of readdirSync(path.join(dir, 'assets'))) {
    const kind = file.endsWith('.js') ? 'js' : file.endsWith('.css') ? 'css' : null
    if (!kind) continue
    const bytes = readFileSync(path.join(dir, 'assets', file))
    all[kind][0]! += bytes.length
    all[kind][1]! += gzipSync(bytes).length
    if (kind === 'js') text += bytes.toString()
  }
  return { ...all, words: text.includes('{count} a corrigir') }
}
const weight = { old: weigh(dist.old), new: weigh(dist.new) }
for (const kind of ['js', 'css'] as const)
  console.log(`weight ${kind}: ${weight.old[kind].join(' / ')} before, ${weight.new[kind].join(' / ')} after (bytes / gzip)`)
is('the words of the counts are in the build from before, and not in this one', weight.old.words && !weight.new.words)

const work = mkdtempSync(path.join(tmpdir(), 'dia137-'))
const [api, web] = [await freePort(), await freePort()]
const origin = `http://localhost:${web}`
let server: ChildProcess
const log = openSync(path.join(OUT, 'server.log'), 'w')
async function start() {
  server = spawn(process.execPath, ['--import', pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href, path.join(ROOT, 'server/index.ts')], {
    cwd: work,
    stdio: ['ignore', log, log],
    env: { PATH: process.env.PATH, HOME: work, PORT: String(api), BETTER_AUTH_URL: origin, REQUIRE_EMAIL_VERIFICATION: 'false', BETTER_AUTH_SECRET: 'only-for-this-comparison-0123456789' },
  })
  for (let i = 0; !(await fetch(`http://localhost:${api}/healthz`).then((r) => r.ok, () => false)); i++) {
    if (i > 300) throw new Error('the server did not start')
    await wait(200)
  }
}
async function stop() {
  if (server.exitCode !== null || server.signalCode !== null) return
  const old = server
  const gone = new Promise((done) => old.once('exit', done))
  const late = setTimeout(() => old.kill('SIGKILL'), 8000)
  old.kill('SIGTERM')
  await gone
  clearTimeout(late)
}
process.on('exit', () => server?.kill('SIGKILL'))
await start()
const target = { target: `http://localhost:${api}` }
const serve = (outDir: string) =>
  preview({ configFile: false, logLevel: 'error', appType: 'spa', build: { outDir }, preview: { port: web, strictPort: true, proxy: { '/api': target, '/i/': target, '/ws': { target: `ws://localhost:${api}`, ws: true } } } })
let front = await serve(dist.old)

const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH!, headless: true, args: ['--no-sandbox'] })
async function person(name: string) {
  const page = await (await browser.createBrowserContext()).newPage()
  page.setDefaultTimeout(15_000)
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.goto(origin)
  const call = async (method: string, url: string, body?: object) => {
    const res = (await page.evaluate(
      async (method, url, body) => {
        const res = await fetch(url, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) })
        return { status: res.status, body: await res.json().catch(() => null) }
      },
      method,
      url,
      body as Any | undefined,
    )) as { status: number; body: Any }
    if (res.status >= 300) throw new Error(`${method} ${url}: ${res.status} ${JSON.stringify(res.body)}`)
    return res.body
  }
  await call('POST', '/api/auth/sign-up/email', { email: `${name.toLowerCase()}@dia137.test`, password: 'password12345', name })
  await page.evaluate(() => {
    localStorage.setItem('doop-locale', 'en')
    localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  })
  return { page, call }
}

try {
  const [ann, ben] = [await person('Ann'), await person('Ben')]
  const canvas = await ann.call('POST', '/api/canvases', { name: 'Same screen' })
  const pageId = canvas.pages[0].id as string
  const html = (words: string) => `<body style="margin:0;background:#fff"><h1 style="margin:0;padding:30px;font:700 40px Arial">${words}</h1><button style="margin:30px">Start</button></body>`
  const add = (name: string, x: number, words: string) => ann.call('POST', `/api/canvases/${canvas.id}/frames`, { name, x, y: 0, width: 500, height: 400, html: html(words) })
  const hero = await add('Landing page, hero', 0, 'Notes that write themselves')
  const plans = await add('Pricing', 620, 'Plans for every team')
  await ann.call('PATCH', `/api/frames/${plans.id}`, { locked: true })
  await ann.call('PATCH', `/api/canvases/${canvas.id}`, { linkAccess: 'edit' })
  const draw = async (points: number[][], note: string, frameId?: string) => {
    const strokes = [{ kind: 'arrow', points: points.map(([x, y]) => ({ x, y })) }]
    const { id } = await ann.call('POST', `/api/canvases/${canvas.id}/marks`, { pageId, strokes, ...(frameId ? { frameId } : {}) })
    await ann.call('PATCH', `/api/comments/${id}/mark`, { note })
    return id as string
  }
  const drawn = await draw([[60, 200], [200, 260]], 'Too far left', hero.id)
  await draw([[60, 480], [180, 520]], 'More air here')
  await draw([[430, 300], [700, 330]], 'One line for both', hero.id)
  const clicked = await ben.call('POST', `/api/frames/${hero.id}/comments`, { x: 300, y: 330, text: 'Too small' })
  await ann.call('POST', `/api/comments/${clicked.id}/replies`, { text: 'Twice as big?' }).catch((e) => console.log('note:', e.message))
  await ben.call('POST', `/api/canvases/${canvas.id}/comments`, { pageId, x: 300, y: 500, text: 'A second hero?' })
  const solved = await ben.call('POST', `/api/frames/${plans.id}/comments`, { x: 40, y: 350, text: 'Done already' })
  await ann.call('POST', `/api/comments/${solved.id}/resolve`)

  /* the three marks of a review from before, and one comment of an agent, written as the server
     wrote them then; and everything three days old, so that no clock moves between two pictures */
  await wait(1500)
  await stop()
  {
    process.env.NODE_ENV = 'development' // vite's preview says production, and the schema reads the settings
    const { PGlite } = await import('@electric-sql/pglite')
    const { drizzle } = await import('drizzle-orm/pglite')
    const t = await import(pathToFileURL(path.join(ROOT, 'server/db/schema.ts')).href)
    const client = new PGlite(path.join(work, 'data/pg'))
    const db = drizzle(client)
    const at = Date.now() - 3 * 24 * 3600_000 - 3600_000
    const by = { canvasId: canvas.id, pageId }
    await db.insert(t.reviews).values({ ...by, id: 'old', authorName: 'Ben', authorUserId: null, createdAt: at, status: 'sent', sentAt: at })
    const old = (color: string, intent: string, y: number) => ({
      ...by, id: `old-${intent}`, x: 660, y, snippet: '', fromName: 'Ben', text: `Old ${intent}`, at, intent, targets: [], refs: [], reviewId: 'old',
      ink: { strokes: [{ kind: 'pen', points: [{ x: 660, y }, { x: 800, y: y + 30 }] }], color, bbox: { x: 660, y, width: 140, height: 30 }, frameId: plans.id, frameVersion: 1, localBbox: { x: 40, y, width: 140, height: 30 } },
    })
    await db.insert(t.comments).values([old('red', 'fix', 150), old('green', 'keep', 220), old('blue', 'idea', 290)] as never)
    await db.insert(t.comments).values({ ...by, id: 'agent', frameId: hero.id, x: 440, y: 40, snippet: '', fromName: 'Diazo', text: 'I made it shorter', at } as never)
    await db.update(t.comments).set({ at } as never)
    await client.close()
  }
  await start()

  const views = async (): Promise<Record<string, string>> => {
    const all: Record<string, string> = {}
    for (const width of [1440, 900, 390]) {
      const view = await ann.page.browserContext().newPage()
      view.setDefaultTimeout(8_000)
      await view.setViewport({ width, height: 900 })
      await view.goto(`${origin}/c/${canvas.id}`)
      await view.waitForSelector('[data-comment-pin]').catch(async (e) => {
        await view.screenshot({ path: path.join(OUT, 'failed.png') as `${string}.png` })
        console.log('on the page:', (await view.evaluate(() => document.body.innerText)).slice(0, 400))
        throw e
      })
      await wait(1200)
      const take = async (name: string) => (await wait(450), void (all[`${name}, ${width}px`] = (await view.screenshot({ encoding: 'base64' })) as string))
      all[`pins ${width}`] = String(await view.$$eval('[data-comment-pin]', (pins) => pins.length))
      await take('at rest')
      await view.keyboard.press('m')
      await take('the pen')
      await view.keyboard.press('v')
      await view.focus(`[data-comment-pin="${drawn}"]`)
      await take('a pin looked at, with its ink')
      await view.keyboard.press('Enter')
      await view.waitForSelector('[data-comment-popover]')
      await take('its thread')
      await view.keyboard.press('Escape')
      /* small frames: the line over them folds as far as it goes */
      await view.mouse.move(width / 2, 700)
      await view.keyboard.down('Control')
      for (const step of [1, 2, 3, 4]) {
        for (let i = 0; i < 6; i++) await view.mouse.wheel({ deltaY: 25 })
        await take(`zoomed out, step ${step}`)
      }
      await view.keyboard.up('Control')
      all[`levels ${width}`] = (await view.$$eval('[data-frame-title]', (l) => l.map((el) => (el as HTMLElement).dataset.titleLevel))).join()
      await view.close()
    }
    return all
  }
  const before = await views()
  await front.close()
  front = await serve(dist.new)
  const after = await views()
  for (const name of Object.keys(before)) {
    if (/^(pins|levels) /.test(name)) {
      console.log(`    ${name}: ${before[name]} before, ${after[name]} after`)
      continue
    }
    const off = await ben.page.evaluate(
      async (a, b) => {
        const read = async (png: string) => {
          const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob())
          const on = new OffscreenCanvas(image.width, image.height).getContext('2d')!
          on.drawImage(image, 0, 0)
          return on.getImageData(0, 0, image.width, image.height).data
        }
        const [one, two] = [await read(a), await read(b)]
        let count = one.length === two.length ? 0 : -1
        for (let i = 0; i < one.length; i++) if (Math.abs(one[i]! - two[i]!) > 3) count++
        return count
      },
      before[name]!,
      after[name]!,
    )
    is(`the same pixels: ${name}`, off === 0, off)
    const file = path.join(OUT, 'shots', name.replaceAll(/[ ,]+/g, '-'))
    writeFileSync(`${file}-before.png`, before[name]!, 'base64')
    writeFileSync(`${file}-after.png`, after[name]!, 'base64')
  }
  console.log(bad ? `${bad} NOT right` : 'all right')
} catch (error) {
  bad++
  console.error(error)
} finally {
  await browser.close()
  await front.close()
  await stop()
  rmSync(work, { recursive: true, force: true })
  process.exitCode = bad ? 1 : 0
}
