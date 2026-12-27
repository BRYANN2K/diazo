set +e
mkdir -p trial-out
bun install --frozen-lockfile
export CHROME_PATH=/usr/bin/google-chrome   # yours

export DEMO_API_PORT=4536
export DEMO_WEB_PORT=4436

demarrer() {
  set -a
export DEMO_API_PORT=4536 DEMO_WEB_PORT=4436
node_modules/.bin/tsx scripts/seed-demo.ts > /tmp/dia136-demo.log 2>&1 &
DEMO_PID=$!
for i in $(seq 1 60); do grep -q 'demo ready' /tmp/dia136-demo.log && break; sleep 2; done; tail -1 /tmp/dia136-demo.log

  set +a
}
arreter() { pkill -f seed-demo; sleep 1; pkill -9 -f 'seed-demo|vite|server/index' ; sleep 1; }
cat > trial/1-write-the-script-and-run-it.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-136
cat > .playwright-mcp/DIA-136/check.mts <<'CHECK'
/* Throwaway. The pins, their ink and their thread, read in the running demo with the real
   pointer and keys: each gesture and each door has its own line. It makes a canvas of its own. */
import puppeteer, { type Page } from 'puppeteer-core'
import sharp from 'sharp'

type Any = Record<string, any>
type Point = { x: number; y: number }
const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH!, headless: true, args: ['--no-sandbox'] })
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
let bad = 0
/* undo is ⌘Z on a Mac */
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control'
function is(what: string, got: unknown, wanted: unknown) {
  const ok = JSON.stringify(got) === JSON.stringify(wanted)
  if (!ok) bad++
  console.log(ok ? `ok  ${what}` : `NO  ${what}\n    got    ${JSON.stringify(got)}\n    wanted ${JSON.stringify(wanted)}`)
}
const PASSWORD = 'fieldnote-demo-only'
async function person(email: string, name?: string) {
  const page = await (await browser.createBrowserContext()).newPage()
  page.setDefaultTimeout(8_000)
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
    localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  })
  return { page, api }
}
const maya = await person('maya@fieldnote.example')
const priya = await person(`priya-${Date.now()}@fieldnote.example`, 'Priya Raman')
const { page, api } = maya

const canvas = (await api('POST', '/api/canvases', { name: 'Pins' })).body
const url = `/api/canvases/${canvas.id}`
const [first, second] = [canvas.pages[0].id as string, `${canvas.id}:b`]
await api('PUT', `${url}/pages`, { pages: [{ ...canvas.pages[0], name: 'First' }, { id: second, name: 'Second' }], expectedPages: canvas.pages })
await api('PATCH', url, { linkAccess: 'edit' })
const html = '<body style="margin:0;background:#fff"><h1 style="margin:0;height:300px;font:700 30px Arial">Every interview</h1></body>'
const frame = (await api('POST', `${url}/frames`, { name: 'Landing', x: 0, y: 0, width: 400, height: 300, html })).body
const draw = async (points: Point[], note: string, on?: string) => {
  const { body } = await api('POST', `${url}/marks`, { pageId: first, strokes: [{ kind: 'arrow', points }], ...(on ? { frameId: on } : {}) })
  return (await api('PATCH', `/api/comments/${body.id}/mark`, { note })).body
}
const drawn = await draw([{ x: 60, y: 60 }, { x: 200, y: 110 }], 'Too far left', frame.id)
const clicked = (await priya.api('POST', `/api/frames/${frame.id}/comments`, { x: 300, y: 220, text: 'Too small' })).body
await draw([{ x: 60, y: 400 }, { x: 180, y: 440 }], 'More air here')
const loose = (await priya.api('POST', `${url}/comments`, { pageId: first, x: 300, y: 420, text: 'A second hero?' })).body

const pin = (words: string) => `button[aria-label*="${words}"]`
const THREAD = '[role="dialog"][aria-label^="Comment by"]'
const names = (on: Page = page) =>
  on.evaluate(() =>
    [...document.querySelectorAll('.world button[aria-haspopup="dialog"]')].map((el) => el.getAttribute('aria-label')!),
  )
/** What one reads in the thread, or null without one. */
const thread = (on: Page = page) =>
  on.evaluate((sel) => {
    const el = document.querySelector<HTMLElement>(sel)
    return el ? el.innerText.split('\n').map((l) => l.trim()).filter(Boolean) : null
  }, THREAD)
/** How many drawings show their ink, as boxes on the screen. */
const inks = (on: Page = page) =>
  on.$$eval('.world svg[aria-hidden] path:first-child', (all) =>
    all
      .filter((el) => getComputedStyle(el.parentElement!).strokeLinecap === 'round' && !el.closest('button'))
      .map((el) => {
        const { x, y, right, bottom } = el.getBoundingClientRect()
        return { x, y, right, bottom }
      }),
  )
const box = (sel: string, on: Page = page) =>
  on.$eval(sel, (el) => {
    const { x, y, width, height, right, bottom } = el.getBoundingClientRect()
    return { x, y, width, height, right, bottom }
  })
const middle = (b: Awaited<ReturnType<typeof box>>) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 })
const tool = () => page.evaluate(() => document.querySelector<HTMLElement>('[data-editor-bar] [data-tool][aria-pressed="true"]')?.dataset.tool)
const focus = () => page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.tagName)
const count = () => page.$eval('[data-head-comments]', (el) => el.textContent)
/** Waits until something reads as wanted, and gives what it reads then. */
async function once<T>(read: () => Promise<T>, wanted: T): Promise<T> {
  let got = await read()
  for (let i = 0; i < 25 && JSON.stringify(got) !== JSON.stringify(wanted); i++) (await wait(120), (got = await read()))
  return got
}
const inkCount = (n: number) => once(async () => (await inks()).length, n)
async function point(words: string) {
  const at = middle(await box(pin(words)))
  await page.mouse.move(at.x - 40, at.y - 40)
  await page.mouse.move(at.x, at.y, { steps: 4 })
}
const away = () => page.mouse.move(8, 890, { steps: 6 })
async function open(query = '') {
  await page.goto(`${WEB}/c/${canvas.id}${query}`)
  await page.waitForSelector('[data-comment-pin], [data-frame-surface] iframe')
  await wait(900)
}
/** The list of comments in the column at the right, opened from the head and closed by its cross. */
const LIST = '[data-right-list="comments"]'
async function openList() {
  if (!(await page.$(LIST))) await page.click('[data-head-comments]')
  await page.waitForSelector(LIST)
}
async function closeList() {
  await page.click(`${LIST} [data-column-close]`)
  await page.waitForSelector(LIST, { hidden: true })
}
/** The tab with the pages, whichever was used last. */
async function openLayers() {
  await (await page.waitForSelector('::-p-xpath(//*[@data-left-column]//button[@role="tab"][.="Layers"])'))!.click()
  await page.waitForSelector('[title="Second"]')
}
const move = (patch: object) => priya.api('PATCH', `/api/frames/${frame.id}`, patch)
/** The pin of the drawing is at the top right of its ink. */
async function atCorner() {
  await wait(700)
  await point('Too far left')
  await inkCount(1)
  const [ink] = await inks()
  const at = await box(pin('Too far left'))
  await away()
  await inkCount(0)
  return !!ink && Math.abs(at.x - ink.right) < 2 && Math.abs(at.bottom - ink.y) < 2
}

try {
  console.log('\n1. The pins')
  await open()
  const ALL = ['Priya Raman: A second hero?', 'Maya Chen: More air here', 'Priya Raman: Too small', 'Maya Chen: Too far left']
  is('one for each comment, in the order of the list, with who and the words', (await names()).map((n) => n.replace(/^Maya[^:]*/, 'Maya Chen')), ALL)
  const looks = await page.$$eval('.world button[aria-haspopup="dialog"]', (all) => all.map((el) => [el.textContent, getComputedStyle(el).backgroundColor, Math.round(el.getBoundingClientRect().width)]))
  is('24px, one letter, yellow for you and pink for somebody else', looks, [['P', 'rgb(243, 196, 212)', 24], ['M', 'rgb(255, 255, 45)', 24], ['P', 'rgb(243, 196, 212)', 24], ['M', 'rgb(255, 255, 45)', 24]])
  await page.keyboard.press('m')
  await wait(200)
  await page.keyboard.press('v')
  is('they stay when the pen is put away', (await names()).length, 4)
  const shiftC = async () => (await page.keyboard.down('Shift'), await page.keyboard.press('KeyC'), await page.keyboard.up('Shift'))
  await shiftC()
  is('Shift C hides them', await once(async () => (await names()).length, 0), 0)
  await page.keyboard.press('m')
  is('and Mark shows them all the same', await once(async () => (await names()).length, 4), 4)
  await page.keyboard.press('v')
  await shiftC()
  is('Shift C shows them', await once(async () => (await names()).length, 4), 4)

  console.log('\n2. The ink')
  for (const key of ['v', 'm'] as const) {
    await page.keyboard.press(key)
    await away()
    is(`${key === 'm' ? 'with the pen on' : 'at rest'}: none shows`, await inkCount(0), 0)
    await point('Too far left')
    is('the pointer on its pin: it shows', await inkCount(1), 1)
    await away()
    is('and goes', await inkCount(0), 0)
  }
  await page.keyboard.press('v')
  await openList()
  await (await page.waitForSelector(`${LIST} ::-p-text(Too far left)`))!.hover()
  is('the pointer on its row: it shows', await inkCount(1), 1)
  await closeList()
  await away()

  console.log('\n3. The tip')
  await priya.api('POST', `/api/comments/${clicked.id}/replies`, { text: 'How much bigger?' })
  await wait(400)
  const tip = () => page.evaluate(() => document.querySelector<HTMLElement>('[data-slot="tooltip"] > span')?.innerText.split('\n').filter(Boolean) ?? null)
  await point('Too small')
  await page.waitForSelector('[data-slot="tooltip"]')
  is('somebody else: who and when, the words, how many answers', (await tip())!.map((l) => l.replace(/, .*/, '')), ['Priya Raman', 'Too small', '1 reply'])
  await away()
  await page.waitForSelector('[data-slot="tooltip"]', { hidden: true })
  await point('Too far left')
  await page.waitForSelector('[data-slot="tooltip"]')
  is('your own: the words alone', await tip(), ['Too far left'])
  await away()

  console.log('\n4. The thread')
  await page.click(pin('Too small'))
  await page.waitForSelector(THREAD)
  const words = (await thread())!
  is('the thing, Solve, the two messages, Send', ['Solve', 'Too small', 'How much bigger?', 'Send'].map((w) => words.includes(w)), [true, true, true, true])
  is('its field', await page.$eval(`${THREAD} textarea`, (el) => (el as HTMLTextAreaElement).placeholder).catch(() => null), 'Reply, or @ to ask an agent')
  await wait(500)
  const [at, p] = [await box(THREAD), await box(pin('Too small'))]
  is('whole between the columns, beside the pin', at.x >= 292 && at.right <= 1440 - 320 && at.y >= 0 && at.bottom <= 900 && (at.x >= p.right || at.right <= p.x || at.y >= p.bottom || at.bottom <= p.y), true)
  await page.click(`${THREAD} textarea`)
  await page.keyboard.type('Twice')
  await page.keyboard.down('Shift')
  await page.keyboard.press('Enter')
  await page.keyboard.up('Shift')
  await page.keyboard.type('as big')
  await page.keyboard.press('Enter')
  is('Enter sends it, with its two lines', await once(async () => (await thread())!.slice(-4, -1).includes('as big') || (await thread())!.includes('as big'), true), true)
  is('and the field is empty', await once(() => page.$eval(`${THREAD} textarea`, (el) => (el as HTMLTextAreaElement).value), ''), '')
  let down = true
  await page.setRequestInterception(true)
  page.on('request', (r) => void (down && r.method() === 'POST' && r.url().endsWith('/replies') ? r.abort('connectionrefused') : r.continue()))
  await page.keyboard.type('Not yet')
  await page.keyboard.press('Enter')
  is('not sent: it says so', await once(async () => (await thread())!.includes('Not sent. It may be solved already.'), true), true)
  is('and the words stay', await page.$eval(`${THREAD} textarea`, (el) => (el as HTMLTextAreaElement).value), 'Not yet')
  down = false
  await (await page.$(`::-p-xpath(//*[@role="dialog"]//button[.="Try again"])`))!.click()
  is('Try again sends it', await once(async () => (await thread())!.includes('Not sent. It may be solved already.'), false), false)
  await page.click(pin('Too far left'))
  is('a click on another pin: one thread at a time', await once(async () => [(await page.$$(THREAD)).length, (await thread())!.includes('Too far left')], [1, true]), [1, true])
  await page.mouse.move(8, 890)
  is('its ink shows while it is open', await inkCount(1), 1)
  await (await page.$('::-p-xpath(//*[@role="dialog"]//button[starts-with(., "Too far left")])'))!.click()
  const window = await page.waitForSelector('[role="dialog"] textarea[aria-label="Your words"]').catch(() => null)
  is('a click on your own words opens the window on them', await window?.evaluate((el) => (el as HTMLTextAreaElement).value), 'Too far left')
  await page.keyboard.press('Escape')
  await wait(300)

  console.log('\n5. The keyboard alone')
  await open()
  const [first] = await names()
  for (let i = 0; i < 90 && (await focus()) !== first; i++) await page.keyboard.press('Tab')
  const walked: string[] = []
  for (let i = 0; i < 4; i++) (walked.push((await focus())!), i < 3 && (await page.keyboard.press('Tab')))
  is('Tab goes from pin to pin, in their order', walked, await names())
  const last = walked[3]
  await page.keyboard.press('Enter')
  await page.waitForSelector(THREAD)
  is('Enter opens one, with the keyboard in its field', await once(focus, 'Your reply'), 'Your reply')
  await page.keyboard.press('Escape')
  is('Esc closes it and gives the focus back', [await thread(), await focus()], [null, last!])

  console.log('\n6. The frame moves')
  await open()
  const before = middle(await box(pin('Too small')))
  const free = await box(pin('A second hero?'))
  await move({ x: 60, y: -20 })
  is('moved by somebody else: the pin and the ink go with it', await atCorner(), true)
  const after = middle(await box(pin('Too small')))
  is('and the pin of the click', [after.x > before.x + 20, after.y < before.y], [true, true])
  await move({ rotation: 90 })
  is('turned', await atCorner(), true)
  is('what is off the frame stays', await box(pin('A second hero?')), free)
  await move({ hidden: true })
  is('hidden: its two pins go', await once(async () => (await names()).length, 2), 2)
  await move({ hidden: false })
  is('shown: they are back', await once(async () => (await names()).length, 4), 4)
  await move({ pageId: second })
  is('on another page: they go, and the count follows', [await once(async () => (await names()).length, 2), await once(count, '2')], [2, '2'])
  await openLayers()
  await page.click('[title="Second"]')
  is('they are on that page', [await once(async () => (await names()).length, 2), await once(count, '2')], [2, '2'])
  await wait(600)
  is('with the ink', await atCorner(), true)

  console.log('\n7. The frame is deleted')
  /* a click on a page leaves the keyboard to the list of the pages: start again without it */
  await open(`?page=${second}`)
  await page.click('[data-frame-title]')
  await page.keyboard.press('Backspace')
  is('no pin, no count', [await once(async () => (await names()).length, 0), await once(count, '')], [0, ''])
  await page.keyboard.down(MOD)
  await page.keyboard.press('z')
  await page.keyboard.up(MOD)
  is('undone: both are back', [await once(async () => (await names()).length, 2), await once(count, '2')], [2, '2'])
  is('with the ink', await atCorner(), true)

  console.log('\n8. A link')
  await shiftC()
  await open(`?comment=${drawn.id}&page=${first}`)
  is('opens the thread on the page where the frame is now, with the pins hidden', await once(async () => !!(await thread())?.includes('Too far left'), true), true)
  is('and its ink shows', await inkCount(1), 1)
  await page.keyboard.press('Escape')
  await shiftC()

  console.log('\n9. Who can only look')
  await api('PATCH', url, { linkAccess: 'view' })
  await priya.page.goto(`${WEB}/c/${canvas.id}?comment=${loose.id}&page=${first}`)
  await priya.page.waitForSelector(THREAD)
  const maya_ = (await api('GET', '/api/auth/get-session')).body.user.name as string
  is('reads whom to ask', await once(async () => !!(await thread(priya.page))?.includes(`You can read here. To reply, ask ${maya_}.`), true), true)
  is('without Solve, and without a field', [(await thread(priya.page))!.includes('Solve'), !!(await priya.page.$(`${THREAD} textarea`))], [false, false])

  console.log('\n10. Solve')
  await open(`?comment=${loose.id}&page=${first}`)
  await page.waitForSelector(THREAD)
  await (await page.$('::-p-xpath(//*[@role="dialog"]//button[.="Solve"])'))!.click()
  is('the pin and the thread go', [await once(async () => (await names()).length, 1), await thread()], [1, null])

  console.log('\n11. The tip beside the ink')
  const third = canvas.id + ':c'
  const now = (await api('GET', url)).body.pages
  await api('PUT', `${url}/pages`, { pages: [...now, { id: third, name: 'Third' }], expectedPages: now })
  const loop = Array.from({ length: 41 }, (_, i) => ({ x: 100 + 80 * Math.cos((i / 40) * 2 * Math.PI), y: 100 + 30 * Math.sin((i / 40) * 2 * Math.PI) }))
  const { body: round } = await api('POST', `${url}/marks`, { pageId: third, strokes: [{ kind: 'pen', points: loop }] })
  await api('PATCH', `/api/comments/${round.id}/mark`, { note: 'A loop' })
  await open(`?page=${third}`)
  const apart = (a: { x: number; y: number; right: number; bottom: number }, b: typeof a) => a.right <= b.x || b.right <= a.x || a.bottom <= b.y || b.bottom <= a.y
  /** Pans until the pin is there, then says what its tip hides. */
  async function tipAt(x: number, y: number) {
    await page.mouse.move(700, 600, { steps: 6 })
    for (let i = 0; i < 12; i++) {
      const at = middle(await box(pin('A loop')))
      const by = { deltaX: Math.round(at.x - x), deltaY: Math.round(at.y - y) }
      if (Math.abs(by.deltaX) < 2 && Math.abs(by.deltaY) < 2) break
      await page.mouse.wheel(by)
      await wait(150)
    }
    await wait(400)
    await point('A loop')
    await page.waitForSelector('[data-slot="tooltip"]')
    await inkCount(1)
    await wait(500)
    const [tip, ink, column] = [await box('[data-slot="tooltip"]'), (await inks())[0]!, await box('[data-right-column]')]
    await page.mouse.move(700, 600, { steps: 6 })
    await page.waitForSelector('[data-slot="tooltip"]', { hidden: true })
    return [apart(tip, ink), apart(tip, await box(pin('A loop'))), apart(tip, column), tip.x >= 292 && tip.y >= 48]
  }
  is('in the middle: off the ink, off the pin, between the columns, under the head', await tipAt(700, 300), [true, true, true, true])
  is('near the right column', await tipAt(1100, 300), [true, true, true, true])
  is('near the bar', await tipAt(700, 780), [true, true, true, true])

  console.log('\n12. The edge of a pin')
  /** The pixels between the page and the yellow, going in from the left, and from the bottom: the two
   *  straight sides of a pin. Its top and its right are a curve, which some browsers draw over two pixels. */
  async function edges() {
    const at = await box(pin('A loop'))
    const from = { x: Math.floor(at.x) - 6, y: Math.floor(at.y) - 6 }
    const png = await page.screenshot({ clip: { ...from, width: 36, height: 36 }, captureBeyondViewport: false })
    const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true })
    const at_ = (x: number, y: number) => '#' + data.subarray((y * info.width + x) * 3, (y * info.width + x) * 3 + 3).toString('hex')
    const page_ = at_(0, 0)
    const between = (line: string[]) => {
      const inside = line.slice(0, line.indexOf('#ffff2d'))
      return inside.slice(inside.lastIndexOf(page_) + 1)
    }
    const all = [...Array(36).keys()]
    return [between(all.map((x) => at_(x, 6 + 16))), between(all.map((y) => at_(6 + 7, y)).reverse())]
  }
  for (const steps of [0, 3, 4]) {
    await page.mouse.move(701, 401)
    await page.keyboard.down('Control')
    for (let i = 0; i < steps; i++) (await page.mouse.wheel({ deltaY: 11 }), await wait(60))
    await page.keyboard.up('Control')
    await wait(900)
    const zoom = await page.$eval('.world', (el) => Number((el as HTMLElement).style.getPropertyValue('--zoom')))
    is(`one black pixel at the left and at the bottom, at ${Math.round(zoom * 100)}%`, await edges(), [['#0b0b0c'], ['#0b0b0c']])
  }

  console.log('\n13. At 900px and under')
  for (const width of [900, 390]) {
    await page.setViewport({ width, height: 844 })
    await open(`?comment=${drawn.id}`)
    await page.waitForSelector(THREAD)
    await wait(700)
    const b = await box(THREAD)
    is(`${width}px: the thread is whole on the screen`, b.x >= 0 && b.right <= width && b.y >= 0 && b.bottom <= 844, true)
    is(`${width}px: the pin beside it`, (await names()).length > 0, true)
  }
  void tool
  console.log(bad ? `\n${bad} NOT right` : '\nall right')
} catch (err) {
  /* what it looked like */
  await page.screenshot({ path: '/tmp/dia136-check.png' })
  bad++
  console.log(`NO  it stopped: ${String(err)}`)
} finally {
  await browser.close()
  process.exitCode = bad ? 1 : 0
}
CHECK
node_modules/.bin/tsx .playwright-mcp/DIA-136/check.mts
FIN_DU_MORCEAU
echo "######## 4. Write the script and run it"
demarrer
( time timeout 1200 bash trial/1-write-the-script-and-run-it.sh ) 2>&1 | tee trial-out/1-write-the-script-and-run-it.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-write-the-script-and-run-it.log
arreter
cat > trial/2-the-pictures.sh <<'FIN_DU_MORCEAU'
cat > .playwright-mcp/DIA-136/shots.mts <<'SHOTS'
/* Throwaway. The pictures of the pull request and of the report, on the demo. With WHEN=before it takes
   only those that are compared, for the code from before. */
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'
import sharp from 'sharp'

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
  await page.waitForSelector('[data-mark-window] textarea:focus')
}
const shot = async (name: string) => {
  await wait(2500)
  await page.screenshot({ path: `${OUT}${name}.png` as `${string}.png` })
}
async function say(words: string) {
  await page.keyboard.type(words, { delay: 15 })
  await page.waitForFunction(() => document.querySelector('[data-mark-window] [role="status"]')?.textContent?.trim() === 'Saved')
  await page.keyboard.press('Enter')
  await page.waitForSelector('[data-mark-window]', { hidden: true })
}
const DRAWN = [
  ['AI tags for every interview', 'say what it saves'],
  ['by Monday.', 'softer, no promise'],
  ['Watch a 2-minute tour', 'quieter, just a link'],
] as const
const WHEN = process.env.WHEN ?? 'after'
const LOOP = '[data-comment-pin][aria-label*="say what it saves"]'
const PIN = '[data-comment-pin][aria-label*="quieter, just a link"]'
try {
  await open('light', 'Landing')
  for (const [on, words] of DRAWN) {
    await loop(on, 12)
    await page.mouse.move(1000, 850)
    await say(words)
    await wait(1800)
  }
  /* the two points of the second look, before and after */
  await open('light', 'Landing')
  await page.keyboard.press('v')
  await page.mouse.move(1000, 870)
  await wait(900)
  const pin = (await (await page.$(LOOP))!.boundingBox())!
  const clip = { x: Math.floor(pin.x) - 6, y: Math.floor(pin.y) - 6, width: 36, height: 36 }
  const small = await page.screenshot({ clip, captureBeyondViewport: false })
  await sharp(small).resize(288, 288, { kernel: 'nearest' }).toFile(`${OUT}pin-8x-${WHEN}.png`)
  await page.hover(LOOP)
  await page.waitForSelector('[data-pin-tip]')
  await shot(`tip-loop-${WHEN}`)
  await page.mouse.move(700, 600)
  await page.mouse.wheel({ deltaX: Math.round(pin.x - 1085) })
  await wait(900)
  await page.hover(LOOP)
  await page.waitForSelector('[data-pin-tip]')
  await shot(`tip-column-${WHEN}`)
  await page.mouse.move(1000, 870)
  if (WHEN === 'before') process.exit(await browser.close().then(() => 0))
  for (const theme of ['light', 'dark']) {
    await open(theme, 'Landing')
    await page.keyboard.press('v')
    await page.mouse.move(1000, 870)
    await shot(`pins-${theme}-1440`)
  }
  await open('light', 'Landing')
  await page.keyboard.press('v')
  await page.click(PIN)
  await page.waitForSelector('[data-comment-popover]')
  await page.mouse.move(1000, 870)
  await shot('thread-light-1440')
  await page.keyboard.press('Escape')
  await page.mouse.move(1000, 870)
  await wait(400)
  /* for the report, not for the pull request: the tip, then a phone */
  await page.hover(PIN)
  await page.waitForSelector('[data-pin-tip]')
  await shot('tip-light-1440')
  const id = await page.$eval(PIN, (el) => (el as HTMLElement).dataset.commentPin)
  await page.setViewport({ width: 390, height: 844 })
  await page.goto(`${WEB}/c/${canvas.id}?comment=${id}`)
  await page.waitForSelector('[data-comment-popover]')
  await shot('thread-light-390')
} finally {
  await browser.close()
}
SHOTS
node_modules/.bin/tsx .playwright-mcp/DIA-136/shots.mts
FIN_DU_MORCEAU
echo "######## 5. The pictures"
demarrer
( time timeout 1200 bash trial/2-the-pictures.sh ) 2>&1 | tee trial-out/2-the-pictures.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/2-the-pictures.log
arreter
cat > trial/3-the-page-from-before-and-900px-and-under.sh <<'FIN_DU_MORCEAU'
mkdir -p /tmp/dia-136/base && git archive 97f0a99c | tar -x -C /tmp/dia-136/base && ln -s "$PWD/node_modules" /tmp/dia-136/base/node_modules
cat > .playwright-mcp/DIA-136/old-page.mts <<'OLD'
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
OLD
node_modules/.bin/tsx .playwright-mcp/DIA-136/old-page.mts
FIN_DU_MORCEAU
echo "######## 7. The page from before, and 900px and under"
demarrer
( time timeout 1200 bash trial/3-the-page-from-before-and-900px-and-under.sh ) 2>&1 | tee trial-out/3-the-page-from-before-and-900px-and-under.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/3-the-page-from-before-and-900px-and-under.log
arreter
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
