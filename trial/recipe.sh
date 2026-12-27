set +e
mkdir -p trial-out
bun install --frozen-lockfile
export CHROME_PATH="${CHROME_PATH:-$(./node_modules/.bin/browsers install "chrome@$(cat .chrome-version)" --path "$HOME/.cache/doop-chrome" | sed 's/^[^ ]* //' | tail -1)}"
"$CHROME_PATH" --version

export DEMO_API_PORT=4586
export DEMO_WEB_PORT=4486

demarrer() {
  set -a
export DEMO_API_PORT=4586 DEMO_WEB_PORT=4486
node_modules/.bin/tsx scripts/seed-demo.ts > /tmp/dia181-demo.log 2>&1 &
DEMO_PID=$!
for i in $(seq 1 60); do grep -q 'demo ready' /tmp/dia181-demo.log && break; sleep 2; done; tail -1 /tmp/dia181-demo.log

  set +a
}
arreter() { pkill -f seed-demo; sleep 1; pkill -9 -f 'seed-demo|vite|server/index' ; sleep 1; }
cat > trial/1-write-the-script-and-run-it.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-181
cat > .playwright-mcp/DIA-181/check.mts <<'CHECK'
/* Throwaway. DIA-181 on the demo: real pages, real keys, the real server, and the files the server gives. Demo data only. */
import { existsSync } from 'node:fs'
import puppeteer, { type Page } from 'puppeteer-core'
import sharp from 'sharp'

const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const CHROME = process.env.CHROME_PATH
if (!CHROME || !existsSync(CHROME)) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
let bad = 0

/** Read until it is what it should be, for twenty seconds at most. */
async function check(what: string, read: () => Promise<unknown>, wanted: unknown) {
  const until = Date.now() + 20_000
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

/** Each mark in view: its size, its colours, how many ellipses, and its name for a screen reader. */
const marks = (page: Page) => () =>
  page.$$eval('svg[data-mark]', (all) =>
    all
      .filter((svg) => svg.checkVisibility())
      .map((svg) => {
        const box = svg.getBoundingClientRect()
        const around = svg.closest('button, a')
        const own = svg.getAttribute('aria-hidden') === 'true' ? null : svg.getAttribute('aria-label')
        const name = around ? around.getAttribute('aria-label') || around.textContent!.trim() || around.getAttribute('title') : own
        const colours = [...new Set([...svg.children].map((one) => getComputedStyle(one).fill))].join()
        return `${Math.round(box.width * 10) / 10}x${Math.round(box.height * 10) / 10} ${colours} ${svg.querySelectorAll('ellipse').length} "${name}"`
      })
      .sort(),
  )
const reds = (page: Page) => () =>
  page.evaluate(
    () =>
      [...document.querySelectorAll('*')].filter((el) => {
        const { color, fill, backgroundColor, backgroundImage } = getComputedStyle(el)
        return /rgb\((241, 9, 83|254, 92, 142)\)/.test([color, fill, backgroundColor, backgroundImage].join())
      }).length,
  )

/* the first page of a fresh demo builds the app: slow once, then quick */
const warm = await browser.newPage()
await warm.goto(WEB, { timeout: 120_000 })
await warm.waitForSelector('svg[data-mark]', { timeout: 120_000 })

for (const [theme, ink] of [['light', 'rgb(11, 11, 12)'], ['dark', 'rgb(244, 244, 245)']] as const) {
  const mark = (size: string, name: string) => `${size} ${ink} 6 "${name}"`
  /* the demo has a memory suggestion, whose button has the mark at 16px */
  const suggestion = mark('16x16', 'Memory suggestion — review')
  async function visitor(signedIn: boolean) {
    const context = await browser.createBrowserContext()
    const setup = await context.newPage()
    await setup.goto(WEB, { waitUntil: 'domcontentloaded', timeout: 60_000 })
    await setup.evaluate((t) => {
      localStorage.setItem('doop-theme', t)
      localStorage.setItem('doop-locale', 'en')
      localStorage.setItem('doop:onboarding', '{"dismissed":true}')
    }, theme)
    if (signedIn)
      await setup.evaluate(() =>
        fetch('/api/auth/sign-in/email', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' }),
        }).then((r) => r.status),
      )
    return async (path: string, width = 1440, desktop = false) => {
      const page = await context.newPage()
      await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
      await page.setViewport({ width, height: 900 })
      if (desktop) await page.evaluateOnNewDocument("globalThis.__DOOP_DESKTOP__ = '0.16.0'")
      await page.goto(WEB + path, { waitUntil: 'domcontentloaded', timeout: 60_000 })
      return page
    }
  }
  const [out, maya] = await Promise.all([visitor(false), visitor(true)])
  const first = await maya('/')
  const { canvas, automation } = await first.evaluate(async () => {
    const send = (url: string, body: object) =>
      fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json())
    const canvas = ((await (await fetch('/api/canvases')).json()) as { id: string; name: string }[]).find((c) => c.name.startsWith('Fieldnote — Web'))!.id
    const schedule = { kind: 'weekly', weekday: 5, hour: 16, minute: 0, tz: 'Europe/Berlin' }
    return { canvas, automation: (await send('/api/automations', { name: 'Friday review', schedule, steps: [] })).id as string }
  })
  const [editor, tabs, robot, signIn, gone, phone] = await Promise.all([
    maya(`/c/${canvas}`),
    maya(`/c/${canvas}`, 1440, true),
    maya(`/automations/${automation}`),
    out('/'),
    maya('/c/nothing-here'),
    maya('/automations', 390),
  ])
  await check(`2. ${theme}, Home, the rail`, marks(first), [mark('24x24', 'Diazo home')])
  await check(`2. ${theme}, Home, no red`, reds(first), 0)

  await check(`2. ${theme}, the head of the left column, open`, marks(editor), [suggestion, mark('18x18', 'Main menu')])
  await editor.bringToFront()
  await editor.keyboard.press('l')
  await check(`2. ${theme}, L folds the column`, () => editor.$eval('[data-column-toggle]', (el) => el.getAttribute('aria-expanded')), 'false')
  await check(`2. ${theme}, the head of the left column, folded`, marks(editor), [suggestion, mark('18x18', 'Main menu')])
  await editor.keyboard.press('l')
  await check(`2. ${theme}, the editor, no red`, reds(editor), 0)

  await check(`2. ${theme}, the tabs of the desktop app, then the head`, marks(tabs), [suggestion, mark('18x18', 'All canvases'), mark('18x18', 'Main menu')])
  await check(`2. ${theme}, the head of an automation`, marks(robot), [mark('24x24', 'Automations')])
  await check(`3. ${theme}, the sign-in, with the word`, marks(signIn), [mark('74.3x22', 'Diazo')])
  await check(`3. ${theme}, the sign-in, no red`, reds(signIn), 0)
  await check(`3. ${theme}, a page that is not there, with the word`, marks(gone), [mark('74.3x22', 'Diazo')])
  await check(`3. ${theme}, a page on a phone, with the word`, marks(phone), [mark('74.3x22', 'Diazo home')])
  /* the real tree of accessibility: the picture says Diazo, once */
  const tree = await gone.accessibility.snapshot()
  const names: string[] = []
  const walk = (node: typeof tree) => {
    if (node?.name === 'Diazo') names.push(node.role)
    node?.children?.forEach(walk)
  }
  walk(tree)
  await check(`3. ${theme}, a screen reader hears Diazo once`, async () => names, ['image'])
  await Promise.all([editor, tabs, robot, signIn, gone, phone, first].map((page) => page.close()))
}

/* the images as the server gives them */
const page = await browser.newPage()
await page.goto(WEB)
const links = await page.$$eval('link[rel*="icon"]', (all) => all.map((el) => el.getAttribute('href')!))
await check('5. the page names its icons', async () => links, ['/favicon.ico', '/favicon.png', '/favicon.svg', '/apple-touch-icon.png'])
const file = async (path: string) => Buffer.from(await (await fetch(WEB + path)).arrayBuffer())
const pixels = async (source: Buffer) => {
  const { data, info } = await sharp(source).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const at = (x: number, y: number) => [...data.subarray((y * info.width + x) * 4, (y * info.width + x) * 4 + 4)]
  return { side: info.width, at, data }
}
const near = (a: number[], b: number[]) => a.every((value, i) => Math.abs(value - b[i]!) <= 3)
for (const [path, side] of [['/favicon.png', 96], ['/favicon.svg', 32], ['/logo.png', 512], ['/apple-touch-icon.png', 180]] as const) {
  const { side: got, at } = await pixels(await file(path))
  await check(`5. ${path}: its size, red in the middle`, async () => [got, near(at(got >> 1, got >> 1), [241, 9, 83, 255])], [side, true])
  const last = got - 1
  const corners = [at(0, 0), at(last, 0), at(0, last), at(last, last)].map(([, , , a]) => a)
  await check(`5. ${path}: the alpha of its corners`, async () => corners, path.startsWith('/apple') ? [255, 255, 255, 255] : [0, 0, 0, 0])
}
const svg = (await file('/favicon.svg')).toString()
await check('6. favicon.svg says nothing of a dark browser', async () => /prefers-color-scheme|<style/.test(svg), false)
const ico = await file('/favicon.ico')
await check('5. favicon.ico holds 16, 32 and 48', async () => Array.from({ length: ico.readUInt16LE(4) }, (_, i) => ico[6 + 16 * i]), [16, 32, 48])

console.log(bad ? `${bad} wrong` : 'all right')
await browser.close()
process.exit(bad ? 1 : 0)
CHECK
node_modules/.bin/tsx .playwright-mcp/DIA-181/check.mts
FIN_DU_MORCEAU
echo "######## 4. Write the script and run it"
demarrer
( time timeout 1200 bash trial/1-write-the-script-and-run-it.sh ) 2>&1 | tee trial-out/1-write-the-script-and-run-it.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-write-the-script-and-run-it.log
arreter
cat > trial/2-the-pictures-again.sh <<'FIN_DU_MORCEAU'
cat > .playwright-mcp/DIA-181/pictures.mts <<'PICTURES'
/* Throwaway. The pictures of the pull request, on a fresh demo. Demo data only. */
import { existsSync } from 'node:fs'
import puppeteer from 'puppeteer-core'

const OUT = '.playwright-mcp/DIA-181'
const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const CHROME = process.env.CHROME_PATH
if (!CHROME || !existsSync(CHROME)) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))

const maya = await browser.createBrowserContext()
const setup = await maya.newPage()
await setup.goto(WEB, { timeout: 120_000 })
const canvas = await setup.evaluate(async () => {
  await fetch('/api/auth/sign-in/email', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' }),
  })
  const all = (await (await fetch('/api/canvases')).json()) as { id: string; name: string }[]
  return all.find((c) => c.name.startsWith('Fieldnote — Web'))!.id
})
for (const theme of ['light', 'dark'] as const)
  for (const [name, path, settled] of [
    ['canvas', `/c/${canvas}`, '[data-frame-surface]'],
    ['desktop-tabs', `/c/${canvas}`, '[data-frame-surface]'],
    ['home', '/', '::-p-text(Fieldnote — Web)'],
    ['sign-in', '/', 'input[type="email"]'],
    ['not-there', '/c/nothing-here', '[data-slot="page-state-screen"]'],
  ] as const) {
    const context = name === 'sign-in' ? await browser.createBrowserContext() : maya
    const page = await context.newPage()
    await page.setViewport({ width: 1440, height: 900 })
    await page.evaluateOnNewDocument((t) => {
      localStorage.setItem('doop-theme', t)
      localStorage.setItem('doop-locale', 'en')
      localStorage.setItem('doop:onboarding', '{"dismissed":true}')
    }, theme)
    if (name === 'desktop-tabs')
      await page.evaluateOnNewDocument("globalThis.__DOOP_DESKTOP__ = '0.16.0'; globalThis.__DOOP_DESKTOP_PLATFORM__ = 'macos'")
    await page.goto(WEB + path)
    await page.waitForSelector(settled, { timeout: 30_000 })
    await wait(2500)
    await page.screenshot({ path: `${OUT}/1440-${name}-${theme}.png` })
    console.log(`1440-${name}-${theme}.png`)
    await page.close()
  }
await browser.close()
PICTURES
node_modules/.bin/tsx .playwright-mcp/DIA-181/pictures.mts
FIN_DU_MORCEAU
echo "######## 5. The pictures again"
demarrer
( time timeout 1200 bash trial/2-the-pictures-again.sh ) 2>&1 | tee trial-out/2-the-pictures-again.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/2-the-pictures-again.log
arreter
cat > trial/3-the-pictures-again.sh <<'FIN_DU_MORCEAU'
cat > .playwright-mcp/DIA-181/icons-sheet.mts <<'SHEET'
/* Throwaway. Every icon of the table at its own size, on a light and on a dark ground, with its name. */
import { readFileSync } from 'node:fs'
import sharp from 'sharp'
import { BRAND_FILES } from '../../scripts/brand-images.ts'
const items: { name: string; data: Buffer; w: number; h: number }[] = []
for (const file of Object.keys(BRAND_FILES)) {
  const data = readFileSync(file)
  if (file.endsWith('.ico')) {
    for (let i = 0; i < data.readUInt16LE(4); i++) {
      const at = 6 + 16 * i, from = data.readUInt32LE(at + 12), size = data[at] || 256
      items.push({ name: `${file} (${size})`, data: data.subarray(from, from + data.readUInt32LE(at + 8)), w: size, h: size })
    }
  } else if (!file.endsWith('.icns')) {
    const png = await sharp(data).png().toBuffer({ resolveWithObject: true })
    items.push({ name: file, data: png.data, w: png.info.width, h: png.info.height })
  }
}
items.sort((a, b) => a.h - b.h)
const W = 2200, half = W, out: sharp.OverlayOptions[] = []
let x = 20, y = 20, row = 0
const words: string[] = []
const place: { x: number; y: number; it: (typeof items)[number] }[] = []
for (const it of items) {
  const cell = Math.max(it.w, 190) + 20
  if (x + cell > W) { x = 20; y += row + 44; row = 0 }
  place.push({ x, y, it }); row = Math.max(row, it.h); x += cell
}
const H = y + row + 60
for (const [n, ink] of [[0, '#0b0b0c'], [1, '#f4f4f5']] as const)
  for (const { x, y, it } of place) {
    out.push({ input: it.data, left: x, top: y + n * H })
    const parts = it.name.replace('desktop/src-tauri/', '').replace('ios/Doop/Assets.xcassets/', 'ios/').split(/(?<=\/)(?=[^/]+$)/)
    parts.forEach((part, i) => words.push(`<text x="${x}" y="${y + n * H + it.h + 13 + i * 13}" font-size="11" font-family="Helvetica, Arial, sans-serif" fill="${ink}">${part}</text>`))
  }
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${half}" height="${H * 2}"><rect width="${W}" height="${H}" fill="#fff"/><rect y="${H}" width="${W}" height="${H}" fill="#1a1a1c"/>${words.join('')}</svg>`
await sharp(Buffer.from(svg)).composite(out).png({ palette: true, compressionLevel: 9 }).toFile('.playwright-mcp/DIA-181/icons-sheet.png')
SHEET
node_modules/.bin/tsx .playwright-mcp/DIA-181/icons-sheet.mts
FIN_DU_MORCEAU
echo "######## 5. The pictures again"
demarrer
( time timeout 1200 bash trial/3-the-pictures-again.sh ) 2>&1 | tee trial-out/3-the-pictures-again.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/3-the-pictures-again.log
arreter
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
