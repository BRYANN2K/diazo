set +e
mkdir -p trial-out
bun install --frozen-lockfile
export CHROME_PATH="${CHROME_PATH:-$(./node_modules/.bin/browsers install "chrome@$(cat .chrome-version)" --path "$HOME/.cache/doop-chrome" | sed 's/^[^ ]* //' | tail -1)}"
"$CHROME_PATH" --version

export DEMO_API_PORT=4550
export DEMO_WEB_PORT=4450

demarrer() {
  set -a
export DEMO_API_PORT=4550 DEMO_WEB_PORT=4450
node_modules/.bin/tsx scripts/seed-demo.ts > /tmp/dia150-demo.log 2>&1 &
DEMO_PID=$!
for i in $(seq 1 60); do grep -q 'demo ready' /tmp/dia150-demo.log && break; sleep 2; done; tail -1 /tmp/dia150-demo.log

  set +a
}
arreter() { pkill -f seed-demo; sleep 1; pkill -9 -f 'seed-demo|vite|server/index' ; sleep 1; }
cat > trial/1-write-the-script-and-run-it.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-150
cat > .playwright-mcp/DIA-150/check.mts <<'CHECK'
/* Throwaway. A sketch: real page, real pointer, the real server. Demo data only.
   Prints ok or NO for each thing, and what the server has after each stroke. */
import puppeteer, { type Page } from 'puppeteer-core'

const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const API = `http://localhost:${process.env.DEMO_API_PORT ?? 4410}`
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH, headless: true, args: ['--no-sandbox'] })
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
type Any = Record<string, any>
type Path = Array<[number, number]>
let bad = 0
/** Read until it is what it should be, for six seconds at most. */
async function check(what: string, read: () => Promise<unknown>, wanted: unknown) {
  const until = Date.now() + 6000
  let got: unknown
  do {
    got = await read().catch((error) => String(error).split('\n')[0])
    if (JSON.stringify(got) === JSON.stringify(wanted)) break
    await wait(60)
  } while (Date.now() < until)
  const right = JSON.stringify(got) === JSON.stringify(wanted)
  if (!right) bad++
  console.log(`${right ? 'ok ' : 'NO '} ${what}: ${JSON.stringify(got)}${right ? '' : `, not ${JSON.stringify(wanted)}`}`)
}
const call = (page: Page, method: string, url: string, data?: object): Promise<any> =>
  page.evaluate(
    async (m, u, d) => {
      const res = await fetch(u, { method: m, headers: { 'content-type': 'application/json' }, ...(d ? { body: JSON.stringify(d) } : {}) })
      if (!res.ok) throw new Error(`${m} ${u}: ${res.status}`)
      return res.json().catch(() => null)
    },
    ...([method, url, data] as [string, string, object]),
  )
const errors: string[] = []
async function person({ name = '', locale = 'en', width = 1440, height = 900, isPhone = false } = {}) {
  const page = await (await browser.createBrowserContext()).newPage()
  page.setDefaultTimeout(8000)
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.setViewport({ width, height, hasTouch: isPhone, isMobile: isPhone })
  /* the first page of a new demo is slow to come */
  await page.goto(WEB, { timeout: 90_000 })
  await page.evaluate((locale) => {
    localStorage.setItem('doop-locale', locale)
    localStorage.setItem('doop-theme', 'light')
    localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  }, locale)
  if (name) await call(page, 'POST', '/api/auth/sign-up/email', { name, email: `${name.toLowerCase()}-${Date.now()}@fieldnote.example`, password: 'fieldnote-demo-only' })
  else await call(page, 'POST', '/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' })
  return page
}
const maya = await person()
const app = ((await call(maya, 'GET', '/api/canvases')) as Any[]).find((c) => c.name.includes('Web app'))!
const source = ((await call(maya, 'GET', `/api/canvases/${app.id}`)).frames as Any[]).find((f) => f.name === 'Pricing')!
const html: string = source.html ?? (await call(maya, 'GET', `/api/frames/${source.id}`)).html
async function board(name: string) {
  const { id } = await call(maya, 'POST', '/api/canvases', { name })
  /* taller than the demo's own, so that there is room under the cards, as on the screen 094 */
  const frame = await call(maya, 'POST', `/api/canvases/${id}/frames`, { name: 'Pricing', x: 0, y: 0, width: 1440, height: 1000, html })
  await call(maya, 'PATCH', `/api/canvases/${id}`, { linkAccess: 'comment' })
  const comments = (): Promise<Any[]> =>
    maya.evaluate(
      (id) =>
        new Promise<Any[]>((done) => {
          const ws = new WebSocket(`${location.origin.replace('http', 'ws')}/ws`)
          ws.onopen = () => ws.send(JSON.stringify({ type: 'join', canvasId: id, clientId: `c${Math.random()}`, name: 'x', kind: 'user' }))
          ws.onmessage = (e) => {
            const said = JSON.parse(e.data)
            if (said.type === 'init') (ws.close(), done(said.comments.filter((c: { parentId?: string }) => !c.parentId).sort((a: { at: number }, b: { at: number }) => a.at - b.at)))
          }
        }),
      id,
    )
  const counts = async () => (await comments()).map((c) => c.ink?.strokes.length ?? 0)
  return { id, frame, comments, counts }
}
const WINDOW = '[data-mark-window]'
async function open(page: Page, id: string) {
  await page.goto(`${WEB}/c/${id}`)
  await page.waitForSelector('[data-frame-surface] iframe[title="Pricing"]', { timeout: 30_000 })
  await wait(2500)
}
/** Where a point of the frame is on the screen. */
const at = (page: Page, [x, y]: [number, number]) =>
  page.evaluate(
    (x, y) => {
      const world = document.querySelector<HTMLElement>('.world')!
      const stage = document.querySelector('.stage')!.getBoundingClientRect()
      const css = parseFloat(getComputedStyle(world).zoom) || 1
      const m = new DOMMatrix(getComputedStyle(world).transform)
      const zoom = Number(world.style.getPropertyValue('--zoom'))
      return { x: stage.left + m.e * css + x * zoom, y: stage.top + m.f * css + y * zoom, zoom }
    },
    x,
    y,
  )
async function draw(page: Page, path: Path) {
  const [first, ...rest] = await Promise.all(path.map((p) => at(page, p)))
  await page.mouse.move(first!.x, first!.y)
  await page.mouse.down()
  for (const { x, y } of rest) await page.mouse.move(x, y, { steps: 3 })
  await page.mouse.up()
}
const rect = (x: number, y: number, w: number, h: number): Path => [[x, y], [x + w, y + 2], [x + w - 1, y + h], [x + 1, y + h - 2], [x, y + 3]]
const circle = (x: number, y: number, r: number): Path => Array.from({ length: 25 }, (_, i) => [x + r * Math.cos((i / 24) * 6.283), y + r * Math.sin((i / 24) * 6.283)])
const text = (page: Page, selector: string) => page.$eval(selector, (el) => (el as HTMLElement).innerText.replace(/\s+/g, ' ').trim())
const words = (page: Page) => () => text(page, `${WINDOW} [data-sketch-words]`)
const head = (page: Page) => () => text(page, `${WINDOW} [data-thing-line]`)

async function part(title: string, play: () => Promise<void>) {
  const from = Date.now()
  console.log(`\n${title}`)
  await play().catch((error) => (bad++, console.log(`NO  stopped: ${String(error).split('\n')[0]}`)))
  console.log(`    ${((Date.now() - from) / 1000).toFixed(1)} s`)
}

const made = await call(maya, 'POST', '/api/agent-keys', { name: 'DIA-150 check' })
const secret = [...JSON.stringify(made).matchAll(/dpk_[\w-]+/g)].map((m) => m[0]).sort((x, y) => y.length - x.length)[0]!
async function agent(tool: string, args: object): Promise<string> {
  const res = await fetch(`${API}/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${secret}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: args } }),
  })
  const raw = await res.text()
  const said = JSON.parse(raw.startsWith('{') ? raw : raw.split('\n').find((l) => l.startsWith('data:'))!.slice(5))
  return said.result.content.map((c: Any) => c.text ?? `[${c.type}]`).join('\n')
}

const walk = await board('Marketing site')
/* where the cards end, as the page draws them */
await open(maya, walk.id)
const doc = (await (await maya.$('[data-frame-surface] iframe'))!.contentFrame())!
const cards = await doc.$$eval('section > div > div', (all) => Math.round(Math.max(...all.map((el) => el.getBoundingClientRect().bottom))))
const top = cards + 40
const BOX = rect(357, top, 706, 170)
const INSIDE: Array<[Path, string]> = [
  [circle(436, top + 85, 50), 'Looks like a photo.'],
  [[[527, top + 62], [700, top + 58], [843, top + 60]], 'Looks like a photo and a line.'],
  [[[527, top + 106], [660, top + 108], [779, top + 104]], 'Looks like a photo and two lines.'],
  [rect(890, top + 53, 135, 62), 'Looks like a photo, two lines and a button.'],
]
console.log(`the cards end at ${cards}px of a frame of 1000`)

await part('1. The sketch of 094, three seconds between two strokes', async () => {
  /* as the server has it: it may have given ids to the things of a page when the page was made */
  const page = async () => {
    const now = (await call(maya, 'GET', `/api/canvases/${walk.id}`)).frames[0]
    return [now.html ?? (await call(maya, 'GET', `/api/frames/${now.id}`)).html, now.updatedAt] as [string, number]
  }
  const was = await page()
  const writes: string[] = []
  maya.on('request', (r) => {
    if (r.method() !== 'GET' && /\/(comments|marks)(\/|$)/.test(new URL(r.url()).pathname)) writes.push(`${r.method()} ${new URL(r.url()).pathname.replace(/[\w-]{10,}/g, 'id')}`)
  })
  await maya.keyboard.press('m')
  await draw(maya, BOX)
  await check('its window', head(maya), 'Sketch in Pricing')
  await check('with no part it says nothing', words(maya), '')
  await check('the server has', walk.counts, [1])
  for (const [i, [path, said]] of INSIDE.entries()) {
    await wait(3000)
    await draw(maya, path)
    await check(`stroke ${i + 2}`, words(maya), said)
    await check('the server has', walk.counts, [i + 2])
  }
  const [one] = await walk.comments()
  console.log(`    saved with it: ${JSON.stringify(one!.ink.sketch)}`)
  await check('it is about no thing', async () => (await walk.comments())[0]!.targets ?? [], [])
  await check('no line round a thing', () => maya.$$eval('[data-about-line]', (all) => all.length), 0)
  await check('the page has the bytes it had, and the same version', async () => (await page()).map((v, i) => v === was[i]), [true, true])
  await check('what left the page for five strokes', async () => writes, ['POST /api/canvases/id/marks', ...Array(4).fill('PATCH /api/comments/id/mark')])
  /* past the 1.4 s in which a press is a dot */
  await wait(1700)
  const inBox = await at(maya, [700, top + 150])
  await maya.mouse.click(inBox.x, inBox.y)
  await wait(700)
  await check('a press in the box, later, does nothing', walk.counts, [5])
  await maya.keyboard.type('Marco’s quote, from the landing page')
  await check('its foot', async () => (await text(maya, WINDOW)).includes('Saved'), true)
  await maya.keyboard.press('Enter')
  await check('its words', async () => (await walk.comments())[0]!.text, 'Marco’s quote, from the landing page')
  await maya.reload()
  await maya.waitForSelector('[data-comment-pin]')
  await check('after a reload: one pin, no window, five strokes', async () => [(await maya.$$('[data-comment-pin]')).length, (await maya.$$(WINDOW)).length, (await walk.counts())[0]], [1, 0, 5])
})

await part('2. What an agent reads', async () => {
  const review = await agent('get_review', { canvas_id: walk.id })
  console.log(review.split('\n').slice(0, 30).map((l) => `    | ${l.slice(0, 220)}`).join('\n'))
  await check('get_review says', async () => review.includes('Sketch, Pricing: a photo, two lines, a button'), true)
  await check('and gives a picture', async () => review.includes('[image]'), true)
  const all = await agent('get_comments', { canvas_id: walk.id })
  console.log(all.split('\n').slice(0, 45).map((l) => `    | ${l.slice(0, 220)}`).join('\n'))
  await check('get_comments says', async () => all.includes('Sketch, Pricing: a photo, two lines, a button'), true)
})

await part('3. Where a sketch ends', async () => {
  const other = await board('Another site')
  const noe = await person({ name: 'Noe' })
  await open(maya, other.id)
  await maya.keyboard.press('m')
  await draw(maya, BOX)
  await check('a box', other.counts, [1])
  const { zoom } = await at(maya, [0, 0])
  await wait(1700)
  await draw(maya, [[357 - 18 / zoom, top + 20], [357 - 18 / zoom, top + 90]])
  await check('18px beside it: the same comment', other.counts, [2])
  await wait(1700)
  await draw(maya, [[357 - 40 / zoom, top + 20], [357 - 40 / zoom, top + 90]])
  await check('40px beside it: another', other.counts, [2, 1])
  const third = await board('A third site')
  await open(maya, third.id)
  await maya.keyboard.press('m')
  await draw(maya, BOX)
  await check('a new box', third.counts, [1])
  await call(noe, 'POST', `/api/comments/${(await third.comments())[0]!.id}/replies`, { text: 'Nice' })
  await wait(1700)
  await draw(maya, INSIDE[1]![0])
  await check('somebody answered: another comment, the first as it was', third.counts, [1, 1])
  await wait(1700)
  await maya.keyboard.press('Escape')
  await draw(maya, rect(300, 60 + 56, 840, 90))
  await check('a box round the title is no sketch', async () => (await third.comments()).map((c) => !!c.ink?.sketch), [true, false, false])
})

await part('4. A phone, in Portuguese', async () => {
  const phone = await person({ locale: 'pt-BR', width: 390, height: 844, isPhone: true })
  const small = await board('Um site')
  await open(phone, small.id)
  await phone.tap('[data-editor-bar] [data-tool="mark"]')
  const finger = async (path: Path) => {
    const points = await Promise.all(path.map((p) => at(phone, p)))
    const touch = await phone.touchscreen.touchStart(points[0]!.x, points[0]!.y)
    for (const { x, y } of points.slice(1)) await touch.move(x, y)
    await touch.end()
  }
  await finger(BOX)
  await check('its window', head(phone), 'Esboço em Pricing')
  await wait(1700)
  await finger(INSIDE[0]![0])
  await check('one comment', small.counts, [2])
  await check('what it looks like', words(phone), 'Parece uma foto.')
})

await part('5. Without a word: the pin, the list and the thread, in two languages', async () => {
  for (const [locale, name] of [['en', 'Sketch'], ['pt-BR', 'Esboço']] as const) {
    const page = await person({ locale })
    const site = await board(`Words ${locale}`)
    await open(page, site.id)
    await page.keyboard.press('m')
    await draw(page, BOX)
    await draw(page, INSIDE[0]![0])
    await draw(page, INSIDE[1]![0])
    await check('one comment', site.counts, [3])
    await page.keyboard.press('Enter')
    await page.waitForSelector(WINDOW, { hidden: true })
    const said = (words: string) => [name, ...(locale === 'en' ? ['a photo', 'a line'] : ['uma foto', 'uma linha'])].filter((part) => !words.includes(part))
    const reads = async (what: string, read: () => Promise<string>) => {
      await check(`${locale}, ${what}: words that are missing`, async () => said(await read()), [])
      console.log(`    | ${await read()}`)
    }
    await reads('the pin', () => page.$eval('[data-comment-pin]', (el) => el.getAttribute('aria-label') ?? el.textContent ?? ''))
    const { id } = (await site.comments())[0]!
    await call(maya, 'POST', `/api/comments/${id}/replies`, { text: 'Fine' })
    await page.goto(`${WEB}/c/${site.id}?comment=${id}`)
    await page.waitForSelector('[data-comment-popover]')
    await reads('the thread', () => text(page, '[data-comment-popover]'))
    await page.keyboard.press('Escape')
    await page.click('[data-head-comments]')
    await reads('the list', () => text(page, '[data-right-column]'))
    await page.close()
  }
})

await part('6. A sketch that an agent has, with its name in the words', async () => {
  const site = await board('Asked')
  await open(maya, site.id)
  await maya.keyboard.press('m')
  await draw(maya, BOX)
  await draw(maya, INSIDE[0]![0])
  await maya.waitForSelector(WINDOW)
  await maya.keyboard.type('@Diazo')
  await maya.waitForSelector('[data-mention-list]')
  await maya.keyboard.press('Enter')
  await maya.keyboard.type('make this one')
  await wait(700)
  await maya.screenshot({ path: '.playwright-mcp/DIA-150/sketch-name.png' })
  const { id } = (await site.comments())[0]!
  await maya.keyboard.press('Enter')
  await maya.waitForSelector(WINDOW, { hidden: true })
  await maya.waitForSelector('[data-pin-square]', { timeout: 15_000 })
  await check('the square is on the top right corner of its pin, 3px out of it', () =>
    maya.evaluate((id) => {
      const pin = document.querySelector(`[data-comment-pin="${id}"]`)!.getBoundingClientRect()
      const square = document.querySelector('[data-pin-square] > *')!.getBoundingClientRect()
      return [Math.round(square.right - pin.right), Math.round(pin.top - square.top)]
    }, id), [3, 3])
  const all = await agent('get_comments', { canvas_id: site.id })
  await check('an agent reads the sketch and the words', async () => [all.includes('Sketch, Pricing: a photo'), all.includes('make this one')], [true, true])
  await maya.screenshot({ path: '.playwright-mcp/DIA-150/sketch-square.png' })
  const before = await site.comments()
  await check('nobody can put it on a thing', () =>
    maya.evaluate(async (id, frameId) => {
      const body = JSON.stringify({ frameId, selector: 'h1', snippet: '<h1>', x: 9, y: 9 })
      return (await fetch(`/api/comments/${id}/anchor`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body })).status
    }, id, before[0]!.ink.frameId), 400)
})

console.log(`\nerrors of the pages: ${errors.length ? errors.join(' | ') : 'none'}`)
console.log(bad ? `${bad} NO` : 'all right')
await browser.close()
process.exit(bad ? 1 : 0)
CHECK
node_modules/.bin/tsx .playwright-mcp/DIA-150/check.mts
FIN_DU_MORCEAU
echo "######## 4. Write the script and run it"
demarrer
( time timeout 1200 bash trial/1-write-the-script-and-run-it.sh ) 2>&1 | tee trial-out/1-write-the-script-and-run-it.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-write-the-script-and-run-it.log
arreter
cat > trial/2-the-pictures-again.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-150
cat > .playwright-mcp/DIA-150/shots.mts <<'SHOTS'
/* Throwaway. The two pictures of the pull request, on the demo's own Landing. Demo data only.
   A picture of a browser has no pointer: the drawing of `cursor-mark` is laid at the point where the pointer is, by its tip. */
import puppeteer, { type Page } from 'puppeteer-core'

const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const OUT = process.env.OUT ?? '.playwright-mcp/DIA-150/'
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH, headless: true, args: ['--no-sandbox'] })
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
type Any = Record<string, any>
const call = (page: Page, method: string, url: string, data?: object): Promise<any> =>
  page.evaluate(
    async (m, u, d) => {
      const res = await fetch(u, { method: m, headers: { 'content-type': 'application/json' }, ...(d ? { body: JSON.stringify(d) } : {}) })
      if (!res.ok) throw new Error(`${m} ${u}: ${res.status}`)
      return res.json()
    },
    ...([method, url, data] as [string, string, object]),
  )
let link = ''
let top = 0
type Point = [number, number]
/* a hand is never quite straight */
const line = (from: Point, to: Point, sway: number): Point[] =>
  Array.from({ length: 13 }, (_, i) => {
    const t = i / 12
    return [from[0] + (to[0] - from[0]) * t + (from[0] === to[0] ? Math.sin(t * 5) * sway : 0), from[1] + (to[1] - from[1]) * t + (from[0] === to[0] ? 0 : Math.sin(t * 5) * sway)]
  })
const rect = (x: number, y: number, w: number, h: number, sway: number): Point[] => [
  ...line([x + 4, y + 4], [x + w, y], sway),
  ...line([x + w, y], [x + w, y + h], sway),
  ...line([x + w, y + h], [x, y + h], sway),
  ...line([x, y + h], [x, y + 8], sway),
]
const circle = (x: number, y: number, r: number): Point[] => Array.from({ length: 33 }, (_, i) => [x + r * Math.cos((i / 32) * 6.4 - 1.6), y + r * 0.97 * Math.sin((i / 32) * 6.4 - 1.6)])
for (const theme of ['light', 'dark']) {
  const page = await (await browser.createBrowserContext()).newPage()
  page.setDefaultTimeout(10_000)
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.setViewport({ width: 1440, height: 900 })
  await page.goto(WEB, { timeout: 90_000 })
  await page.evaluate((theme) => {
    localStorage.setItem('doop-locale', 'en')
    localStorage.setItem('doop-theme', theme)
    localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  }, theme)
  await call(page, 'POST', '/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' })
  const app = ((await call(page, 'GET', '/api/canvases')) as Any[]).find((c) => c.name.includes('Web app'))!
  const pricing = ((await call(page, 'GET', `/api/canvases/${app.id}`)).frames as Any[]).find((f) => f.name === 'Pricing')!
  const html = pricing.html ?? (await call(page, 'GET', `/api/frames/${pricing.id}`)).html
  const { id } = await call(page, 'POST', '/api/canvases', { name: 'Marketing site' })
  await call(page, 'POST', `/api/canvases/${id}/frames`, { name: 'Pricing', x: 0, y: 0, width: 1440, height: 1000, html })
  link = `${WEB}/c/${id}`
  await page.goto(link)
  await page.waitForSelector('[data-frame-surface] iframe')
  /* as in 094, nothing at the right: folded once, this browser keeps it, and the page opens larger */
  await page.click('button[aria-label="Fold the right column"]')
  await wait(500)
  await page.reload()
  const surface = (await page.waitForSelector('[data-frame-surface] iframe'))!
  await wait(2500)
  const doc = (await surface.contentFrame())!
  top = 40 + (await doc.$$eval('section > div > div', (all) => Math.round(Math.max(...all.map((el) => el.getBoundingClientRect().bottom)))))
  const box = (await surface.boundingBox())!
  const zoom = box.width / 1440
  const draw = async (path: Point[]) => {
    const [first, ...rest] = path.map(([x, y]) => [box.x + x * zoom, box.y + y * zoom] as const)
    await page.mouse.move(...first!)
    await page.mouse.down()
    for (const point of rest) await page.mouse.move(...point, { steps: 2 })
    await page.mouse.up()
    await wait(500)
  }
  await page.keyboard.press('m')
  await draw(rect(357, top, 706, 170, 3))
  await draw(circle(436, top + 85, 50))
  await draw(line([527, top + 62], [843, top + 58], 3))
  await draw(line([527, top + 106], [779, top + 102], 3))
  await draw(rect(890, top + 53, 135, 62, 2))
  await page.waitForFunction(() => document.querySelector('[data-sketch-words]')?.textContent?.includes('button'))
  await page.keyboard.type('Marco’s quote, from the landing page')
  const [x, y] = [box.x + 985 * zoom, box.y + (top + 215) * zoom].map(Math.round) as [number, number]
  await page.mouse.move(x, y, { steps: 4 })
  await page.waitForFunction(() => document.querySelector('[data-mark-window]')?.textContent?.includes('Saved'))
  await wait(900)
  const cursor = await page.evaluate((x, y) => getComputedStyle(document.elementFromPoint(x, y)!).cursor, x, y)
  const [, svg, tipX, tipY] = /url\("(.*)"\) (\d+) (\d+)/.exec(cursor)!
  await page.evaluate(
    (svg, left, top) => {
      const drawn = Object.assign(new Image(), { src: svg })
      drawn.style.cssText = `position:fixed;left:${left}px;top:${top}px;z-index:99999;pointer-events:none`
      document.body.append(drawn)
      return drawn.decode()
    },
    svg!, x - Number(tipX), y - Number(tipY),
  )
  await page.screenshot({ path: `${OUT}sketch-1440-${theme}.png` as `${string}.png` })
  console.log(`${theme}: the pencil at ${x}, ${y}, "${await page.$eval('[data-tool-line]', (el) => el.textContent)}"`)
  await page.close()
}
await browser.close()
SHOTS
node_modules/.bin/tsx .playwright-mcp/DIA-150/shots.mts
FIN_DU_MORCEAU
echo "######## 5. The pictures again"
demarrer
( time timeout 1200 bash trial/2-the-pictures-again.sh ) 2>&1 | tee trial-out/2-the-pictures-again.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/2-the-pictures-again.log
arreter
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
