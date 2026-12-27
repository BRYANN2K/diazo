/* Throwaway. The app as it was before this branch against the server of this branch, then the
   screens without a comment at 900 and 390px in both. BASE is a folder with the code from before
   (git archive of the commit the branch starts from) and its node_modules. */
import { execFile, spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { createServer, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'
import { promisify } from 'node:util'
import puppeteer, { type Page } from 'puppeteer-core'
import { preview } from 'vite'

type Any = Record<string, any>
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const BASE = process.env.BASE ?? '/tmp/dia-136/base'
const CHROME = process.env.CHROME_PATH!
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
let bad = 0
const is = (what: string, got: unknown, wanted: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(wanted)
  if (!ok) bad++
  console.log(ok ? `ok  ${what}` : `NO  ${what}\n    got    ${JSON.stringify(got)}\n    wanted ${JSON.stringify(wanted)}`)
}
const freePort = () =>
  new Promise<number>((done) => {
    const probe = createServer().listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as AddressInfo
      probe.close(() => done(port))
    })
  })

const work = mkdtempSync(path.join(tmpdir(), 'dia136-'))
const built = async (from: string, name: string) => {
  const out = path.join(process.env.DIST ?? work, name)
  if (!existsSync(path.join(out, 'index.html')))
    await promisify(execFile)(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--outDir', out, '--emptyOutDir'], { cwd: from, env: { ...process.env, NODE_ENV: 'production' }, maxBuffer: 1 << 26 })
  return out
}
const dist = { old: await built(BASE, 'old'), new: await built(ROOT, 'new') }
const [api, web] = [await freePort(), await freePort()]
const origin = `http://localhost:${web}`
const server = spawn(process.execPath, ['--import', pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href, path.join(ROOT, 'server/index.ts')], {
  cwd: work,
  stdio: 'ignore',
  env: { PATH: process.env.PATH, HOME: work, PORT: String(api), BETTER_AUTH_URL: origin, RESIDENT_TASK_LIMIT: '25', REQUIRE_EMAIL_VERIFICATION: 'false' },
})
process.on('exit', () => server.kill('SIGKILL'))
for (let i = 0; !(await fetch(`http://localhost:${api}/healthz`).then((r) => r.ok, () => false)); i++) {
  if (i > 300) throw new Error('the server did not start')
  await wait(200)
}
const target = { target: `http://localhost:${api}` }
const serve = (outDir: string) =>
  preview({ configFile: false, logLevel: 'error', appType: 'spa', build: { outDir }, preview: { port: web, strictPort: true, proxy: { '/api': target, '/i': target, '/ws': { target: `ws://localhost:${api}`, ws: true } } } })

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
async function person(name: string) {
  const page = await (await browser.createBrowserContext()).newPage()
  page.setDefaultTimeout(10_000)
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.setViewport({ width: 1440, height: 900 })
  await page.goto(origin)
  const call = (method: string, url: string, body?: object) =>
    page.evaluate(
      async (method, url, body) => {
        const res = await fetch(url, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) })
        return { status: res.status, body: await res.json().catch(() => null) }
      },
      method,
      url,
      body as Any | undefined,
    ) as Promise<{ status: number; body: Any }>
  await call('POST', '/api/auth/sign-up/email', { email: `${name.toLowerCase()}@dia136.test`, password: 'password12345', name })
  await page.evaluate(() => {
    localStorage.setItem('doop-locale', 'en')
    localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  })
  return { page, call }
}

let front = await serve(dist.old)
try {
  const [ann, ben] = [await person('Ann'), await person('Ben')]
  const canvas = (await ann.call('POST', '/api/canvases', { name: 'Old page' })).body
  const pageId = canvas.pages[0].id as string
  const html = '<body style="margin:0"><h1 style="margin:0;height:300px;font:700 40px Arial">Notes that write themselves</h1></body>'
  const frame = (await ann.call('POST', `/api/canvases/${canvas.id}/frames`, { name: 'Hero', x: 0, y: 0, width: 600, height: 300, html })).body
  await ann.call('PATCH', `/api/canvases/${canvas.id}`, { linkAccess: 'comment' })
  const comments = () =>
    ann.page.evaluate(
      (id) =>
        new Promise<Any[]>((done) => {
          const ws = new WebSocket(`${location.origin.replace('http', 'ws')}/ws`)
          ws.onopen = () => ws.send(JSON.stringify({ type: 'join', canvasId: id, clientId: `check-${Math.random()}`, name: 'check', kind: 'user' }))
          ws.onmessage = (e) => {
            const said = JSON.parse(e.data)
            if (said.type === 'init') (ws.close(), done(said.comments))
          }
        }),
      canvas.id,
    )
  const texts = async () => (await comments()).map((c) => c.text)
  async function until(read: () => Promise<boolean>) {
    for (let i = 0; i < 40 && !(await read()); i++) await wait(200)
  }

  const { page } = ann
  const open = async (view: Page, query = '') => {
    await view.goto(`${origin}/c/${canvas.id}${query}`)
    await view.waitForSelector('[data-frame-surface] iframe')
    await wait(1200)
  }
  const stroke = async (view: Page, dy: number, note = '') => {
    const at = (await (await view.$('[data-frame-surface]'))!.boundingBox())!
    const from = { x: at.x + at.width * 0.3, y: at.y + at.height * dy }
    await view.mouse.move(from.x, from.y)
    await view.mouse.down()
    for (let i = 1; i <= 8; i++) await view.mouse.move(from.x + 8 * i, from.y + (i % 2) * 6)
    await view.mouse.up()
    await view.waitForSelector('[data-mark-window] textarea')
    if (note) await view.keyboard.type(note)
    return from
  }
  const clean = async () => {
    for (const c of await comments()) await ann.call('DELETE', `/api/comments/${c.id}/mark`)
    await until(async () => !(await comments()).length)
  }

  /* 1. the screens without a comment, before and after */
  const shots = async () => {
    const all: Record<string, string> = {}
    for (const width of [900, 390]) {
      const view = await ann.page.browserContext().newPage()
      view.setDefaultTimeout(10_000)
      await view.setViewport({ width, height: 844 })
      const take = async (name: string) => (await wait(600), void (all[`${name}, ${width}px`] = await view.screenshot({ encoding: 'base64' })))
      await open(view)
      await wait(1500)
      await take('the canvas at rest')
      await view.keyboard.press('m')
      await take('the pen')
      await view.keyboard.press('v')
      await view.keyboard.press('c')
      await take('the Comment tool')
      await view.close()
    }
    return all
  }
  const before = await shots()

  /* 2. the page from before, open while the server is the new one, on a frame that is turned */
  const quarter = await ann.call('PATCH', `/api/frames/${frame.id}`, { rotation: 90 })
  is('the frame is turned', quarter.status, 200)
  await open(page)
  is('it is the page from before', await page.evaluate(() => !document.querySelector('[data-comment-pins]')), true)
  await page.keyboard.press('m')
  await stroke(page, 0.5, 'From before')
  await page.keyboard.press('Enter')
  await until(async () => (await texts()).includes('From before'))
  is('old page: a stroke and its words are saved, once', await texts(), ['From before'])
  const [drawing] = await comments()
  is('and the server keeps the turn of the frame that the page did not say', drawing!.ink.turn, 90)
  const theirs = (await ben.call('POST', `/api/frames/${frame.id}/comments`, { x: 40, y: 40, text: 'Too small' })).body
  const count = () => page.$eval('[data-head-comments]', (el) => el.textContent)
  await until(async () => (await count()) === '2')
  is('old page: sees a comment of a page of now', await count(), '2')
  await ben.call('POST', `/api/comments/${theirs.id}/resolve`)
  await until(async () => (await count()) === '1')
  is('old page: sees it solved', await count(), '1')

  /* 3. the page of now, on what the page from before drew */
  await front.close()
  front = await serve(dist.new)
  await open(page, `?comment=${drawing!.id}`)
  await page.waitForSelector('[data-comment-popover]')
  await wait(800)
  const seen = await page.evaluate((points) => {
    const world = document.querySelector<HTMLElement>('.world')!
    const stage = document.querySelector('.stage')!.getBoundingClientRect()
    const css = parseFloat(getComputedStyle(world).zoom) || 1
    const m = new DOMMatrix(getComputedStyle(world).transform)
    const zoom = Number(world.style.getPropertyValue('--zoom'))
    const ink = document.querySelector('[data-ink] path')!.getBoundingClientRect()
    const left = Math.min(...points.map((p: { x: number }) => p.x))
    return Math.abs(stage.left + m.e * css + left * zoom - ink.x) < 2
  }, drawing!.ink.strokes[0].points)
  is('page of now: its ink is where it was drawn', seen, true)
  await ann.call('PATCH', `/api/frames/${frame.id}`, { rotation: 0 })
  await clean()
  const after = await shots()
  for (const name of Object.keys(before)) {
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
    is(`the same pixels before and after: ${name}`, off, 0)
    if (off && process.env.KEEP) {
      const { writeFileSync } = await import('node:fs')
      writeFileSync(`${process.env.KEEP}/${name} before.png`, before[name]!, 'base64')
      writeFileSync(`${process.env.KEEP}/${name} after.png`, after[name]!, 'base64')
    }
  }
  console.log(bad ? `${bad} NOT right` : 'all right')
} finally {
  await browser.close()
  await front.close()
  server.kill('SIGTERM')
  await wait(500)
  rmSync(work, { recursive: true, force: true })
  process.exitCode = bad ? 1 : 0
}
