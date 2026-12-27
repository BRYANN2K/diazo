set +e
mkdir -p trial-out
bun install --frozen-lockfile
export CHROME_PATH="${CHROME_PATH:-$(./node_modules/.bin/browsers install "chrome@$(cat .chrome-version)" --path "$HOME/.cache/doop-chrome" | sed 's/^[^ ]* //' | tail -1)}"
"$CHROME_PATH" --version

export DEMO_API_PORT=4581
export DEMO_WEB_PORT=4481

demarrer() {
  set -a
export DEMO_API_PORT=4581 DEMO_WEB_PORT=4481
node_modules/.bin/tsx scripts/seed-demo.ts > /tmp/dia180w-demo.log 2>&1 &
DEMO_PID=$!
for i in $(seq 1 60); do grep -q 'demo ready' /tmp/dia180w-demo.log && break; sleep 2; done; tail -1 /tmp/dia180w-demo.log

  set +a
}
arreter() { pkill -f seed-demo; sleep 1; pkill -9 -f 'seed-demo|vite|server/index' ; sleep 1; }
cat > trial/1-write-the-script-and-run-it.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-180w
cat > .playwright-mcp/DIA-180w/check.mts <<'CHECK'
/* Throwaway. The three lines of DIA-180 in a small window, on the demo: real pages, a real
   pointer, real keys, the real server. Demo data only. */
import { existsSync } from 'node:fs'
import puppeteer, { type Page } from 'puppeteer-core'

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
  const right = JSON.stringify(got) === JSON.stringify(wanted)
  if (!right) bad++
  console.log(`${right ? 'ok ' : 'NO '} ${what}: ${JSON.stringify(got)}${right ? '' : `, not ${JSON.stringify(wanted)}`}`)
}
const call = (page: Page, method: string, url: string, data?: object): Promise<Any> =>
  page.evaluate(
    async (m, u, d) => {
      const body = d ? { body: JSON.stringify(d) } : {}
      const res = await fetch(u, { method: m, headers: { 'content-type': 'application/json' }, ...body })
      if (!res.ok) throw new Error(`${m} ${u}: ${res.status}`)
      return res.json()
    },
    method,
    url,
    data,
  )

const page = await (await browser.createBrowserContext()).newPage()
page.setDefaultTimeout(8000)
await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
await page.goto(WEB)
await call(page, 'POST', '/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' })

const TEXTS =
  '<!doctype html><html><body style="margin:0;background:#fff;font:40px/50px sans-serif"><h1 style="position:absolute;margin:0;font:inherit;left:40px;top:300px">Left words</h1><h1 style="position:absolute;margin:0;font:inherit;right:0;top:300px">Right words</h1></body></html>'
/** A canvas of its own with one frame. */
async function made(name: string, width: number) {
  const canvas = (await call(page, 'POST', '/api/canvases', { name })).id as string
  const frame = (await call(page, 'POST', `/api/canvases/${canvas}/frames`, { name: 'One', x: 0, y: 0, width, height: 900, html: TEXTS })).id as string
  return { canvas, frame }
}
async function open(canvas: string, width: number, locale = 'en') {
  await page.setViewport({ width, height: 900 })
  await page.evaluate((l) => {
    localStorage.setItem('doop-locale', l)
    localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  }, locale)
  await page.goto(`${WEB}/c/${canvas}`)
  await page.waitForSelector('[data-frame-surface]', { timeout: 30_000 })
  await wait(1200)
}
const surface = () => page.$eval('[data-frame-surface]', (el) => { const b = el.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height } })
const BAR = '[data-element-bar]'

/* 2: the small bar */
const small = await made('Small window', 1440)
const NAMES = { en: ['Comment', 'Ask AI', 'Code', 'Copy link to element', 'Edit text'], 'pt-BR': ['Comentar', 'Pedir à IA', 'Código', 'Copiar link do elemento', 'Editar texto'] }
const bar = () =>
  page.$eval(BAR, (el) => {
    const { left, top, right } = el.getBoundingClientRect()
    const from = document.querySelector('[data-layers-panel]')!.getBoundingClientRect().right
    const to = document.querySelector('[data-right-column]')!.getBoundingClientRect().left
    const hit = [...el.querySelectorAll('button')].map((one) => {
      const b = one.getBoundingClientRect()
      return one.contains(document.elementFromPoint((b.left + b.right) / 2, (b.top + b.bottom) / 2))
    })
    return [left >= from - 0.5 && right <= to + 0.5 && top >= 0, hit.every(Boolean)]
  })
for (const locale of ['en', 'pt-BR'] as const)
  for (const width of [901, 1024, 1100]) {
    await open(small.canvas, width, locale)
    const at = await surface()
    const zoom = at.w / 1440
    /* the text at the right end of the frame, beside the right column: first the frame, then the text */
    for (let i = 0; i < 2; i++) {
      await page.mouse.click(at.x + at.w - 60 * zoom, at.y + 325 * zoom)
      await wait(600)
    }
    await page.waitForSelector(BAR)
    await check(`2. ${locale}, ${width}px: the whole bar is between the columns, and each button can be clicked`, bar, [true, true])
    await check(`2. ${locale}, ${width}px: its names`, () => page.$$eval(`${BAR} button`, (l) => l.map((e) => e.getAttribute('aria-label') ?? e.textContent!.trim())), NAMES[locale])
  }
await open(small.canvas, 1024)
const wide = await surface()
await page.mouse.click(wide.x + wide.w - 60 * (wide.w / 1440), wide.y + 325 * (wide.w / 1440))
await wait(600)
if (!(await page.$(BAR))) await page.mouse.click(wide.x + wide.w - 60 * (wide.w / 1440), wide.y + 325 * (wide.w / 1440))
await page.waitForSelector(BAR)
await wait(400)
await page.click(`${BAR} button:last-of-type`)
await wait(300)
await page.keyboard.type('Typed here')
await page.keyboard.press('Escape')
const html = async () => (await call(page, 'GET', `/api/frames/${small.frame}`)).html as string
await check('2. one click on Edit text, and what one types is in the text, on the server', async () => [(await html()).includes('Typed here'), (await html()).includes('Right words')], [true, false])

/* 4: "Edit text" on a box whose <style> comes before its text */
const styled = (await call(page, 'POST', '/api/canvases', { name: 'Style first' })).id as string
const STYLE = '<style>.words { color: #b4232c }</style>'
const styledFrame = (
  await call(page, 'POST', `/api/canvases/${styled}/frames`, {
    ...{ name: 'One', x: 0, y: 0, width: 800, height: 600 },
    html: `<!doctype html><html><body style="margin:0;background:#fff;font:40px/50px sans-serif"><div style="width:700px;height:400px;padding:100px 0 0 40px">${STYLE}<p class="words" style="margin:0">First words</p></div></body></html>`,
  })
).id as string
await open(styled, 1440)
const box = await surface()
/* on the box, under its text: first the frame, then the box */
for (let i = 0; i < 2; i++) {
  await page.mouse.click(box.x + 400 * (box.w / 800), box.y + 350 * (box.w / 800))
  await wait(600)
}
await page.waitForSelector(BAR)
await page.click(`${BAR} button:last-of-type`)
await wait(300)
await page.keyboard.type('Typed after a style')
await page.keyboard.press('Escape')
const styledHtml = async () => (await call(page, 'GET', `/api/frames/${styledFrame}`)).html as string
await check('4. Edit text on a box whose <style> comes first: the words are saved, the old ones gone, the <style> whole', async () => [(await styledHtml()).includes('Typed after a style'), (await styledHtml()).includes('First words'), (await styledHtml()).includes(STYLE)], [true, false, true])

/* 1: the notices over the head of the timeline, on every animation frame */
const all = (await page.evaluate(() => fetch('/api/canvases').then((r) => r.json()))) as Any[]
const film = all.find((c) => c.name.startsWith('Fieldnote — Web'))!.id as string
for (const width of [901, 1440]) {
  await open(film, width)
  await page.locator('::-p-xpath(//*[@data-page-id]//button[.="Launch film"])').click()
  await wait(800)
  if (!(await page.$('[data-slot="motion-timeline"]'))) {
    await page.click('[data-canvas-title] [aria-haspopup="menu"]')
    for (const name of ['View', 'Motion']) await page.locator(`::-p-xpath(//*[starts-with(@role,"menuitem")][starts-with(.,"${name}")])`).click()
  }
  await page.waitForSelector('[data-slot="motion-timeline"] header button:nth-of-type(2):enabled')
  await wait(800)
  await page.evaluate(() => {
    const seen = { frames: 0, over: [] as string[] }
    Object.assign(window, { seen })
    const read = () => {
      const notices = [...document.querySelectorAll('[data-slot="toast"]')].map((el) => el.getBoundingClientRect())
      if (notices.length) seen.frames++
      for (const button of document.querySelectorAll('[data-slot="motion-timeline"] header button')) {
        const b = button.getBoundingClientRect()
        const name = button.getAttribute('aria-label') ?? button.textContent!
        if (notices.some((n) => n.left < b.right && b.left < n.right && n.top < b.bottom && b.top < n.bottom) && !seen.over.includes(name)) seen.over.push(name)
      }
      requestAnimationFrame(read)
    }
    requestAnimationFrame(read)
  })
  await page.locator('::-p-xpath(//*[@data-slot="motion-timeline"]//header//button[@aria-label="Animate storyboard" or normalize-space(.)="Animate storyboard"])').click()
  await check(`1. ${width}px: Animate storyboard says something`, () => page.evaluate(() => (window as Any).seen.frames > 20), true)
  await wait(1000)
  await check(`1. ${width}px: no button of the head was under it, on any frame`, () => page.evaluate(() => (window as Any).seen.over), [])
}

/* 3: one click of the Comment tool, on a frame that is a picture of itself */
for (const [percent, wheels] of [[100, 0], [8, 1], [2, 2]] as const) {
  const { canvas } = await made(`Tiny ${percent}`, 1440)
  await open(canvas, 1440)
  const figure = () => page.$eval('[data-people-head] [data-zoom-controls] button', (el) => Number.parseInt(el.textContent!))
  await page.mouse.move(720, 400)
  await page.keyboard.down('Control')
  for (let i = 0; i < 200 && (await figure()) !== percent; i++) {
    const now = await figure()
    const step = Math.max(-60, Math.min(60, Math.log(now / percent) * 90))
    await page.mouse.wheel({ deltaY: Math.abs(step) < 1 ? Math.sign(step) : step })
    await wait(30)
  }
  await page.keyboard.up('Control')
  await wait(1000)
  await check(`3. the zoom`, figure, percent)
  if (wheels) await check(`3. ${percent}%: the frame has no document`, async () => !!(await page.$('[data-frame-surface] iframe')), false)
  await page.keyboard.press('c')
  const at = await surface()
  const zoom = at.w / 1440
  const x = Math.min(Math.max(at.x + 100 * zoom, 320), 1090)
  const y = Math.min(Math.max(at.y + 325 * zoom, 80), 780)
  await page.mouse.click(x, y)
  await check(`3. ${percent}%: one click, and the box has the keyboard`, () => page.evaluate(() => !!document.activeElement?.matches('[data-comment-ui] textarea')), true)
  await page.keyboard.type(`Said at ${percent}`)
  await page.locator('::-p-xpath(//*[@data-comment-ui]//button[normalize-space(.)="Post"])').click()
  await wait(600)
  /* the room sends the comments of the server to a page that opens */
  await open(canvas, 1440)
  const said = () => page.$$eval('[data-comment-ui] > [data-who]', (all) => all.map((el) => [el.getAttribute('title')!.split(': ')[1], !!el.closest('[data-frame-chrome]')]))
  await check(`3. ${percent}%: the comment is on that frame, on the server`, said, [[`Said at ${percent}`, true]])
}
console.log(bad ? `${bad} wrong` : 'all right')
await browser.close()
process.exit(bad ? 1 : 0)
CHECK
node_modules/.bin/tsx .playwright-mcp/DIA-180w/check.mts
FIN_DU_MORCEAU
echo "######## 4. Write the script and run it"
demarrer
( time timeout 1200 bash trial/1-write-the-script-and-run-it.sh ) 2>&1 | tee trial-out/1-write-the-script-and-run-it.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-write-the-script-and-run-it.log
arreter
cat > trial/2-the-pictures-again.sh <<'FIN_DU_MORCEAU'
cat > .playwright-mcp/DIA-180w/pictures.mts <<'PICTURES'
/* Throwaway. The three pictures of the pull request, on a fresh demo. Demo data only. */
import { existsSync } from 'node:fs'
import puppeteer, { type Page } from 'puppeteer-core'

const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const CHROME = process.env.CHROME_PATH
if (!CHROME || !existsSync(CHROME)) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
type Any = Record<string, any>

const call = (page: Page, method: string, url: string, data?: object): Promise<Any> =>
  page.evaluate(
    async (m, u, d) => {
      const body = d ? { body: JSON.stringify(d) } : {}
      const res = await fetch(u, { method: m, headers: { 'content-type': 'application/json' }, ...body })
      if (!res.ok) throw new Error(`${m} ${u}: ${res.status}`)
      return res.json()
    },
    method,
    url,
    data,
  )

const page = await (await browser.createBrowserContext()).newPage()
page.setDefaultTimeout(8000)
await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
await page.goto(WEB)
await call(page, 'POST', '/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' })

async function open(canvas: string, width: number, locale = 'en') {
  await page.setViewport({ width, height: 900 })
  await page.evaluate((l) => {
    localStorage.setItem('doop-locale', l)
    localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  }, locale)
  await page.goto(`${WEB}/c/${canvas}`)
  await page.waitForSelector('[data-frame-surface]', { timeout: 30_000 })
  await wait(1200)
}
const surface = () => page.$eval('[data-frame-surface]', (el) => { const b = el.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height } })
const BAR = '[data-element-bar]'

const OUT = '.playwright-mcp/DIA-180w'
const all = (await page.evaluate(() => fetch('/api/canvases').then((r) => r.json()))) as Any[]
const demo = (await call(page, 'GET', `/api/canvases/${all.find((c) => c.name.startsWith('Fieldnote — Web'))!.id}`)) as Any
const landing = (demo.frames as Any[]).find((f) => f.name === 'Pricing')!
const { id } = await call(page, 'POST', '/api/canvases', { name: 'Fieldnote pricing' })
await call(page, 'POST', `/api/canvases/${id}/frames`, { name: 'Pricing', x: 0, y: 0, width: 1440, height: 900, html: landing.html })
for (const [width, theme] of [[901, 'light'], [1024, 'light'], [1024, 'dark']] as const) {
  await page.evaluate((t) => localStorage.setItem('doop-theme', t), theme)
  await open(id, width)
  const at = await surface()
  const zoom = at.w / 1440
  /* the last text of the page that ends near the right column */
  const point = await (await (await page.$('[data-frame-surface] iframe'))!.contentFrame())!.evaluate(() => {
    const texts = [...document.querySelectorAll('h1, h2, h3, p, a, li, span, button, div')].filter((el) => !el.children.length && el.textContent!.trim().length > 3)
    const boxes = texts.map((el) => el.getBoundingClientRect()).filter((b) => b.top > 250 && b.bottom < 850)
    const last = boxes.sort((a, b) => b.left - a.left)[0]!
    return { x: last.left + Math.min(20, last.width / 2), y: last.top + last.height / 2 }
  })
  for (let i = 0; i < 2 && !(await page.$('[data-element-bar]')); i++) {
    await page.mouse.click(at.x + point.x * zoom, at.y + point.y * zoom)
    await wait(700)
  }
  await page.waitForSelector('[data-element-bar]')
  await page.mouse.move(width / 2, 640)
  await wait(500)
  await page.screenshot({ path: `${OUT}/${width}-bar-${theme}.png` })
  console.log(`${width}-bar-${theme}.png`)
}
await browser.close()
PICTURES
node_modules/.bin/tsx .playwright-mcp/DIA-180w/pictures.mts
FIN_DU_MORCEAU
echo "######## 5. The pictures again"
demarrer
( time timeout 1200 bash trial/2-the-pictures-again.sh ) 2>&1 | tee trial-out/2-the-pictures-again.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/2-the-pictures-again.log
arreter
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
