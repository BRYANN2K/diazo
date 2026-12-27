set +e
mkdir -p trial-out
bun install --frozen-lockfile
export CHROME_PATH="${CHROME_PATH:-$(./node_modules/.bin/browsers install "chrome@$(cat .chrome-version)" --path "$HOME/.cache/doop-chrome" | sed 's/^[^ ]* //' | tail -1)}"
"$CHROME_PATH" --version

export DEMO_API_PORT=4494
export DEMO_WEB_PORT=4394

demarrer() {
  set -a
export DEMO_API_PORT=4494 DEMO_WEB_PORT=4394
node_modules/.bin/tsx scripts/seed-demo.ts > /tmp/dia132-check.log 2>&1 &
DEMO_PID=$!
for i in $(seq 1 60); do grep -q 'demo ready' /tmp/dia132-check.log && break; sleep 2; done; tail -1 /tmp/dia132-check.log

  set +a
}
arreter() { pkill -f seed-demo; sleep 1; pkill -9 -f 'seed-demo|vite|server/index' ; sleep 1; }
cat > trial/1-write-the-script-and-run-it.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-132
cat > .playwright-mcp/DIA-132/check.mts <<'CHECK'
/* Throwaway. The look of the ink on the demo: real pages, the real pointer and keys,
   the real server, pixels of the screen. Two people. Demo data only. */
import { existsSync } from 'node:fs'
import puppeteer, { type Page } from 'puppeteer-core'
import sharp from 'sharp'

const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const CHROME = process.env.CHROME_PATH
if (!CHROME || !existsSync(CHROME)) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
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
  const ok = JSON.stringify(got) === JSON.stringify(wanted)
  if (!ok) bad++
  console.log(ok ? 'ok ' : 'NO ', what, ok ? '' : `\n     wanted ${JSON.stringify(wanted)}\n     got    ${JSON.stringify(got)}`)
}

const PASSWORD = 'fieldnote-demo-only'
/** Somebody in a browser of their own; `api` speaks to the server as they do. */
async function person(theme: string, email: string, name?: string) {
  const page = await (await browser.createBrowserContext()).newPage()
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.setViewport({ width: 1440, height: 900 })
  await page.goto(WEB)
  const api = (method: string, path: string, body?: object) =>
    page.evaluate(
      async (method, path, body) => {
        const res = await fetch(path, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) })
        return { status: res.status, body: await res.json().catch(() => null) }
      },
      method,
      path,
      body as Any | undefined,
    ) as Promise<{ status: number; body: Any }>
  if (name) await api('POST', '/api/auth/sign-up/email', { email, password: PASSWORD, name })
  await api('POST', '/api/auth/sign-in/email', { email, password: PASSWORD })
  await page.evaluate((theme) => {
    localStorage.setItem('doop-locale', 'en')
    localStorage.setItem('doop-theme', theme)
    localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  }, theme)
  return { page, api }
}
const maya = await person('light', 'maya@fieldnote.example')
const priya = await person('dark', `priya-${Date.now()}@fieldnote.example`, 'Priya Raman')
const canvas = (await maya.api('POST', '/api/canvases', { name: 'Ink check' })).body
const pageId = canvas.pages[0].id as string

const word = '<p style="margin:20px 30px;font:700 100px/1 Arial,sans-serif;color:#000">HHH</p>'
const doc = (style: string, html: string, attrs = '') => `<!doctype html><html><body ${attrs} style="margin:0;${style}">${html}</body></html>`
/* In two columns, so that the page opens close enough: a frame under 96px on its shorter side is shown
   as a picture, which cannot say what it paints, and ink over it is plain (src/lib/frameLod.ts). */
const FRAMES: Record<string, { x: number; y: number; html: string }> = {
  white: { x: 0, y: 0, html: doc('background:#fff', word) },
  black: { x: 0, y: 180, html: doc('background:#000', word) },
  words: { x: 0, y: 360, html: doc('', `<div data-doop-drawing="text" style="height:140px">${word}</div>`, 'data-doop-canvas-element="true"') },
  day: { x: 460, y: 0, html: doc('background:#fff', '<div style="position:absolute;left:10px;top:20px;width:110px;height:100px;background:#101014;color:#fff;font:700 30px/100px Arial">18:42</div><div style="position:absolute;left:200px;top:20px;width:150px;height:100px;background:linear-gradient(#fff,#eee);font:700 30px/100px Arial">Hill</div>') },
  empty: { x: 460, y: 360, html: doc('background:#fff', '') },
  night: { x: 460, y: 180, html: doc('background:#101014', '<button style="all:unset;position:absolute;left:20px;top:30px;width:150px;height:80px;background:#fff;font:700 24px/80px Arial;text-align:center">Start</button>') },
}
for (const [name, frame] of Object.entries(FRAMES)) await maya.api('POST', `/api/canvases/${canvas.id}/frames`, { name, width: 400, height: 140, ...frame })
await maya.api('PATCH', `/api/canvases/${canvas.id}`, { linkAccess: 'comment' })

const comments = (): Promise<Any[]> =>
  maya.page.evaluate(
    (id) =>
      new Promise<Any[]>((done) => {
        const ws = new WebSocket(`${location.origin.replace('http', 'ws')}/ws`)
        ws.onopen = () => ws.send(JSON.stringify({ type: 'join', canvasId: id, clientId: `check-${Math.random()}`, name: 'check', kind: 'user' }))
        ws.onmessage = (e) => {
          const said = JSON.parse(e.data)
          if (said.type !== 'init') return
          ws.close()
          done(said.comments)
        }
      }),
    canvas.id,
  )
const strokes = async () => (await comments()).sort((a, b) => a.at - b.at).flatMap((c) => c.ink.strokes as Any[])
/** What the server keeps with the stroke drawn last, once it has them all. */
let drawn = 0
const lastGround = async () => {
  const all = await strokes()
  return all.length === drawn ? (all.at(-1)!.ground ?? 'not known') : `${all.length} strokes saved of ${drawn}`
}

/** A point of a frame, on the screen. */
const at = (page: Page, name: string, x: number, y: number) =>
  page.evaluate(
    (x, y) => {
      const world = document.querySelector<HTMLElement>('.world')!
      const { left, top } = document.querySelector('.stage')!.getBoundingClientRect()
      const m = new DOMMatrix(getComputedStyle(world).transform)
      const css = parseFloat(getComputedStyle(world).zoom) || 1
      const zoom = Number(world.style.getPropertyValue('--zoom'))
      return { x: left + m.e * css + x * zoom, y: top + m.f * css + y * zoom, zoom }
    },
    FRAMES[name]!.x + x,
    FRAMES[name]!.y + y,
  )
async function pixels(page: Page, x: number, y: number, width: number, height: number) {
  const png = await page.screenshot({ clip: { x: Math.round(x), y: Math.round(y), width, height } })
  const raw = await sharp(png).removeAlpha().raw().toBuffer()
  return Array.from({ length: raw.length / 3 }, (_, i) => [...raw.subarray(i * 3, i * 3 + 3)])
}
const near = (a: number[], b: number[]) => a.every((v, i) => Math.abs(v - b[i]!) <= 3)
const YELLOW = [255, 255, 45]
const PINK = [243, 196, 212]
/** Along a stroke, where it crosses the word: are the letters read, or is it all ink? */
async function under(page: Page, name: string, ink: number[]) {
  const [from, to] = [await at(page, name, 34, 50), await at(page, name, 230, 50)]
  const row = await pixels(page, from.x, from.y, Math.round(to.x - from.x), 1)
  const share = (c: number[]) => row.filter((p) => near(p, c)).length / row.length
  return share(ink) === 1 ? 'plain' : share([0, 0, 0]) > 0.2 && share(ink) > 0.2 ? 'read' : 'neither'
}
/** The note that opens after a stroke would cover the next one. */
async function closeNote(page: Page) {
  if (!(await page.$('[data-mark-note-open]'))) return
  await page.keyboard.press('Escape')
  await page.waitForSelector('[data-mark-note-open]', { hidden: true })
}
/** Zoom where a point is, as with a wheel and Ctrl. */
async function zoomAt(page: Page, name: string, x: number, y: number, until: (zoom: number) => boolean, deltaY: number) {
  for (let i = 0; i < 60; i++) {
    const p = await at(page, name, x, y)
    if (until(p.zoom)) break
    await page.mouse.move(p.x, p.y)
    await page.keyboard.down('Control')
    await page.mouse.wheel({ deltaY })
    await page.keyboard.up('Control')
    await wait(40)
  }
  await wait(600)
}
async function draw(page: Page, points: [string, number, number][], { lift = true, arrow = false } = {}) {
  await closeNote(page)
  const [first, ...rest] = await Promise.all(points.map((p) => at(page, ...p)))
  if (arrow) await page.keyboard.down('Shift')
  await page.mouse.move(first!.x, first!.y)
  await wait(100)
  await page.mouse.down()
  for (const p of rest) await page.mouse.move(p.x, p.y, { steps: 6 })
  if (lift) await page.mouse.up()
  drawn++
  if (arrow) await page.keyboard.up('Shift')
}
const line = (name: string): [string, number, number][] => [[name, 10, 50], [name, 380, 50]]
async function open(page: Page, width = 1440, height = 900) {
  await page.setViewport({ width, height })
  await page.goto(`${WEB}/c/${canvas.id}`)
  await page.waitForFunction(() => document.querySelectorAll('[data-frame-surface]').length === 6)
  /* on a computer all six are documents, not pictures of them */
  if (width === 1440) await page.waitForFunction(() => document.querySelectorAll('[data-frame-surface] iframe').length === 6)
  await wait(1200)
  await page.keyboard.press('m')
  await page.waitForSelector('[data-tool="mark"][aria-pressed="true"]')
}

try {
  await Promise.all([open(maya.page), open(priya.page)])
  console.log('\n1. the words under the ink')
  await draw(maya.page, line('white'), { lift: false })
  await check('white frame, the pen still down: the word is read', () => under(maya.page, 'white', YELLOW), 'read')
  await maya.page.mouse.up()
  await check('white frame: the server keeps "light"', lastGround, 'light')
  await check('white frame, saved: the word is read', () => under(maya.page, 'white', YELLOW), 'read')
  await draw(maya.page, line('black'))
  await check('black frame: the server keeps "dark"', lastGround, 'dark')
  await check('black frame: the ink is plain', () => under(maya.page, 'black', YELLOW), 'plain')
  await draw(maya.page, line('words'))
  await check('words on the canvas itself: the server keeps "page"', lastGround, 'page')
  await check('on the page, light theme: the word is read', () => under(maya.page, 'words', YELLOW), 'read')

  console.log('\n2. the same ink for Priya, in pink and in the dark theme')
  await check('white frame: the word is read', () => under(priya.page, 'white', PINK), 'read')
  await check('black frame: plain', () => under(priya.page, 'black', PINK), 'plain')
  await check('on the page: plain, her page is dark', () => under(priya.page, 'words', PINK), 'plain')
  const colour = (color: string | null) => maya.api('PUT', `/api/canvases/${canvas.id}/pages/${pageId}/background`, { color })
  await colour('#101014')
  await check('the page gets a dark colour: plain for Maya too', () => under(maya.page, 'words', YELLOW), 'plain')
  await colour('#f0f0e0')
  await check('then a light one: read by Priya too', () => under(priya.page, 'words', PINK), 'read')
  await colour(null)

  console.log('\n3. the thing under the ink')
  await draw(maya.page, [['day', 20, 70], ['day', 110, 70]])
  await check('"18:42" on a dark card of a light frame: "dark"', lastGround, 'dark')
  await draw(maya.page, [['night', 40, 70], ['night', 150, 70]])
  await check('"Start" on a white button of a dark frame: "light"', lastGround, 'light')
  await draw(maya.page, [['day', 210, 70], ['day', 340, 70]])
  await check('on a gradient: not known, so plain', lastGround, 'not known')
  await draw(maya.page, [['white', 380, 130], ['day', 160, 130]], { arrow: true })
  await check('an arrow between two light frames: "page"', lastGround, 'page')
  /* the badge of the arrow before lies on its start */
  await draw(maya.page, [['white', 300, 132], ['night', 300, 100]], { arrow: true })
  await check('an arrow to a dark frame: "dark"', lastGround, 'dark')

  console.log('\n4. an old page, and a value nobody knows')
  const post = (ground?: unknown) => maya.api('POST', `/api/canvases/${canvas.id}/marks`, { pageId, strokes: [{ kind: 'pen', points: [{ x: 10, y: 110 }, { x: 240, y: 110 }], ground }] })
  await check('no ground: saved, and kept without one', async () => { const r = await post(); return [r.status, 'ground' in r.body.ink.strokes[0]] }, [200, false])
  await check('"red": saved, and dropped', async () => { const r = await post('red'); return [r.status, 'ground' in r.body.ink.strokes[0]] }, [200, false])
  await check('such ink is plain on a white frame', async () => { const [a, b] = [await at(maya.page, 'white', 34, 110), await at(maya.page, 'white', 100, 110)]; return (await pixels(maya.page, a.x, a.y, Math.round(b.x - a.x), 1)).every((p) => near(p, YELLOW)) }, true)

  console.log('\n5. the line')
  await draw(maya.page, [['empty', 60, 70], ['empty', 340, 70]])
  await draw(maya.page, [['empty', 200, 10], ['empty', 200, 130]])
  await maya.page.waitForSelector('[data-mark-note-open] textarea')
  await maya.page.keyboard.press('Escape')
  await maya.page.waitForSelector('[data-mark-note-open]', { hidden: true })
  /* far away, a frame is grey until its picture is there: the check reads again */
  for (const [until, deltaY] of [[() => true, 0], [(z: number) => z <= 0.4, 60], [(z: number) => z >= 2, -60]] as const) {
    await zoomAt(maya.page, 'empty', 200, 70, until, deltaY)
    const { x, y, zoom } = await at(maya.page, 'empty', 290, 70)
    const wide = Math.max(6, 6 * zoom)
    await check(`at ${Math.round(zoom * 100)}%: ${Math.round(wide)} wide, from white to yellow with no edge`, async () => { const column = await pixels(maya.page, x, y - Math.ceil(wide), 1, Math.ceil(wide) * 2); return [Math.abs(column.filter((p) => p[2]! < 150).length - wide) <= 1.5, column.every(([r, g]) => Math.min(r!, g!) >= 252)] }, [true, true])
    const cross = await at(maya.page, 'empty', 200, 70)
    await check(`at ${Math.round(zoom * 100)}%: where two strokes cross, the same yellow`, async () => near((await pixels(maya.page, cross.x, cross.y, 1, 1))[0]!, YELLOW), true)
  }

  console.log('\n6. on a phone')
  await open(maya.page, 390, 844)
  /* far away, the badges cover the letters */
  await zoomAt(maya.page, 'white', 130, 50, (z) => z >= 0.9, -20)
  await check('390px: the word is read on the white frame', () => under(maya.page, 'white', YELLOW), 'read')
  await check('390px: plain on the black one', () => under(maya.page, 'black', YELLOW), 'plain')
} finally {
  await browser.close()
}
console.log(bad ? `\n${bad} NOT right` : '\nall right')
process.exit(bad ? 1 : 0)
CHECK
node_modules/.bin/tsx .playwright-mcp/DIA-132/check.mts
FIN_DU_MORCEAU
echo "######## 4. Write the script and run it"
demarrer
( time timeout 1200 bash trial/1-write-the-script-and-run-it.sh ) 2>&1 | tee trial-out/1-write-the-script-and-run-it.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-write-the-script-and-run-it.log
arreter
cat > trial/2-the-pictures.sh <<'FIN_DU_MORCEAU'
cat > .playwright-mcp/DIA-132/shots.mts <<'SHOTS'
/* Throwaway. The three pictures of the pull request, on the demo. */
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import puppeteer, { type Page } from 'puppeteer-core'

const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const CHROME = process.env.CHROME_PATH
if (!CHROME || !existsSync(CHROME)) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
type Any = Record<string, any>

const PASSWORD = 'fieldnote-demo-only'
/** Somebody in a browser of their own; `api` speaks to the server as they do. */
async function person(email: string, name?: string) {
  const page = await (await browser.createBrowserContext()).newPage()
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.setViewport({ width: 1440, height: 900 })
  await page.goto(WEB)
  const api = (method: string, path: string, body?: object) =>
    page.evaluate(
      async (method, path, body) => {
        const res = await fetch(path, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) })
        return { status: res.status, body: await res.json().catch(() => null) }
      },
      method,
      path,
      body as Any | undefined,
    ) as Promise<{ status: number; body: Any }>
  if (name) await api('POST', '/api/auth/sign-up/email', { email, password: PASSWORD, name })
  await api('POST', '/api/auth/sign-in/email', { email, password: PASSWORD })
  await page.evaluate(() => {
    localStorage.setItem('doop-locale', 'en')
    localStorage.setItem('doop-theme', 'light')
    localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  })
  return { page, api }
}

const maya = await person('maya@fieldnote.example')
const OUT = fileURLToPath(new URL('./', import.meta.url))
const canvas = (await maya.api('GET', '/api/canvases')).body.find((c: Any) => c.name.startsWith('Fieldnote — Web'))
const { page } = maya
/** The canvas in a theme, with this frame big enough to read and the pen on. */
async function open(theme: string, name: string) {
  await page.evaluate((theme) => localStorage.setItem('doop-theme', theme), theme)
  await page.goto(`${WEB}/c/${canvas.id}`)
  await page.waitForSelector('[data-frame-surface] iframe')
  await wait(1800)
  /* the notice of the demo is not ours */
  const x = await page.$('::-p-xpath(//button[.//text()[contains(., "Memory suggestion")] or contains(., "Memory suggestion")]/following::button[1])')
  await x?.click()
  await (await page.waitForSelector(`::-p-xpath(//*[@data-frame-name][contains(., "${name}")])`))!.click()
  await page.keyboard.down('Shift')
  await page.keyboard.press('Digit2')
  await page.keyboard.up('Shift')
  await wait(1000)
  await page.keyboard.press('Escape')
  await page.keyboard.press('m')
  /* closer, from the corner of the frame, so that one reads the words */
  const corner = (await (await page.waitForSelector(`::-p-xpath(//*[@data-frame-name][contains(., "${name}")])`))!.boundingBox())!
  await page.mouse.move(corner.x + 2, corner.y + 30)
  await page.keyboard.down('Control')
  for (let i = 0; i < 40; i++) {
    if ((await page.$eval('.world', (el) => Number((el as HTMLElement).style.getPropertyValue('--zoom')))) >= 0.7) break
    await page.mouse.wheel({ deltaY: -25 })
    await wait(40)
  }
  await page.keyboard.up('Control')
  await wait(900)
}
/** Where words of a frame are on the screen. */
async function boxOf(words: string) {
  for (const frame of page.frames().slice(1)) {
    const box = await frame
      .evaluate((words) => {
        const all = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
        for (let n = all.nextNode(); n; n = all.nextNode()) {
          const from = n.textContent!.indexOf(words)
          if (from < 0) continue
          const range = document.createRange()
          range.setStart(n, from)
          range.setEnd(n, from + words.length)
          const { x, y, width, height } = range.getBoundingClientRect()
          return { x, y, width, height, all: innerWidth }
        }
        return null
      }, words)
      .catch(() => null)
    if (!box) continue
    const host = (await (await frame.frameElement())!.boundingBox())!
    const k = host.width / box.all
    return { x: host.x + box.x * k, y: host.y + box.y * k, width: box.width * k, height: box.height * k }
  }
  throw new Error(`no "${words}" on the page`)
}
/** A loop as a hand draws it: it cuts through the first and the last letters, or leaves them `room`. */
async function loop(words: string, room = 2) {
  const b = await boxOf(words)
  const at = (k: number) => [b.x + b.width / 2 - (b.width / 2 + room) * Math.cos(k), b.y + b.height / 2 - (b.height / 2 + room / 2) * Math.sin(k)] as const
  await page.mouse.move(...at(0))
  await wait(150)
  await page.mouse.down()
  for (let i = 1; i <= 40; i++) await page.mouse.move(...at((i / 40) * 2 * Math.PI * 1.04))
  await page.mouse.up()
  await page.waitForSelector('[data-mark-note-open] textarea')
  await page.keyboard.press('Escape')
  await page.mouse.move(700, 120)
}
const shot = async (name: string) => {
  /* the name of who is there fades from the frame first */
  await page.mouse.move(700, 120)
  await wait(3500)
  await page.screenshot({ path: `${OUT}${name}.png` as `${string}.png` })
}
try {
  await open('light', process.env.LIGHT_FRAME ?? 'Landing')
  await loop(process.env.LIGHT_WORDS ?? 'by Monday')
  await shot('light-ground-light-1440')
  await open('dark', process.env.LIGHT_FRAME ?? 'Landing')
  await shot('light-ground-dark-1440')
  await open('light', process.env.DARK_FRAME ?? 'Pricing')
  await loop(process.env.DARK_WORDS ?? '$24', 16)
  await shot('dark-ground-light-1440')
} finally {
  await browser.close()
}
SHOTS
node_modules/.bin/tsx .playwright-mcp/DIA-132/shots.mts
ls .playwright-mcp/DIA-132/*.png
FIN_DU_MORCEAU
echo "######## 5. The pictures"
demarrer
( time timeout 1200 bash trial/2-the-pictures.sh ) 2>&1 | tee trial-out/2-the-pictures.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/2-the-pictures.log
arreter
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
