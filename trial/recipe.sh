set +e
mkdir -p trial-out
bun install --frozen-lockfile
export CHROME_PATH="${CHROME_PATH:-$(./node_modules/.bin/browsers install "chrome@$(cat .chrome-version)" --path "$HOME/.cache/doop-chrome" | sed 's/^[^ ]* //' | tail -1)}"
"$CHROME_PATH" --version

export DEMO_API_PORT=4551
export DEMO_WEB_PORT=4451

demarrer() {
  set -a
export DEMO_API_PORT=4551 DEMO_WEB_PORT=4451
node_modules/.bin/tsx scripts/seed-demo.ts > /tmp/dia151-check.log 2>&1 &
DEMO_PID=$!
for i in $(seq 1 60); do grep -q 'demo ready' /tmp/dia151-check.log && break; sleep 2; done; tail -1 /tmp/dia151-check.log

  set +a
}
arreter() { pkill -f seed-demo; sleep 1; pkill -9 -f 'seed-demo|vite|server/index' ; sleep 1; }
cat > trial/1-each-gesture-and-each-door.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-151
cat > .playwright-mcp/DIA-151/check.mts <<'CHECK'
/* Throwaway. Comments without a network on the demo: real pages, a real pointer and real
   keys, the real server. Prints ok or NO for each thing, read back on the page or on the
   server. A demo that has just started, demo data only. */
import { existsSync } from 'node:fs'
import puppeteer, { type Page } from 'puppeteer-core'

const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const CHROME = process.env.CHROME_PATH
if (!CHROME || !existsSync(CHROME)) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
const context = await browser.createBrowserContext()
const left: string[] = []

async function tab(width = 1440, height = 900): Promise<Page> {
  const page = await context.newPage()
  page.setDefaultTimeout(20_000)
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.setViewport({ width, height })
  page.on('request', (r) => {
    if (r.method() !== 'GET' && /\/(comments|marks|mark)(\/|$)/.test(new URL(r.url()).pathname))
      left.push(`${r.method()} ${new URL(r.url()).pathname.replace(/[^/]{12,}/g, '…')}`)
  })
  return page
}
const call = (page: Page, method: string, url: string, data?: object) =>
  page.evaluate(
    async (m, u, d) => {
      const body = d ? { body: JSON.stringify(d) } : {}
      const res = await fetch(u, { method: m, headers: { 'content-type': 'application/json' }, ...body })
      return res.json()
    },
    method,
    url,
    data,
  )
/** What the server has: what it gives to somebody who opens the canvas. */
const has = (page: Page, canvasId: string): Promise<string[]> =>
  page.evaluate(
    (canvasId) =>
      new Promise<string[]>((done) => {
        const ws = new WebSocket(`${location.origin.replace('http', 'ws')}/ws`)
        ws.onopen = () =>
          ws.send(JSON.stringify({ type: 'join', canvasId, clientId: 'look', name: 'look', kind: 'user' }))
        ws.onmessage = (e) => {
          const said = JSON.parse(String(e.data)) as { type: string; comments: { text: string; at: number }[] }
          if (said.type !== 'init') return
          ws.close()
          /* it gives the newest first */
          done(said.comments.sort((a, b) => a.at - b.at).map((c) => c.text))
        }
      }),
    canvasId,
  )

let bad = 0
/** Read until it is what it should be, for ten seconds at most. */
async function check(what: string, read: () => Promise<unknown>, wanted: unknown) {
  const until = Date.now() + 10_000
  let got: unknown
  do {
    got = await read().catch((error) => String(error).split('\n')[0])
    if (JSON.stringify(got) === JSON.stringify(wanted)) break
    await new Promise((done) => setTimeout(done, 100))
  } while (Date.now() < until)
  const right = JSON.stringify(got) === JSON.stringify(wanted)
  if (!right) bad++
  console.log(
    `${right ? 'ok ' : 'NO '} ${what}: ${JSON.stringify(got)}${right ? '' : `, not ${JSON.stringify(wanted)}`}`,
  )
}
const FOOT = '[data-mark-window] [role="status"]'
const FIELD = '[data-mark-window] textarea'
const HERE = 'Saved on this computer'
const HTML = '<body style="margin:0;background:#fff"><h1>Notes that write themselves</h1></body>'
const text = (page: Page, el: string) => async () => page.$eval(el, (one) => (one as HTMLElement).innerText.trim())
const many = (page: Page, el: string) => async () => page.$$eval(el, (all) => all.length)
const kept = (page: Page) => async () =>
  page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('doop:comment:')).length)
const xpath = (words: string) => `::-p-xpath(//button[normalize-space(.)="${words}"])`

async function draw(page: Page, words: string, at: number) {
  if (!(await page.$('[data-tool="mark"][aria-pressed="true"]'))) await page.click('[data-tool="mark"]')
  await page.waitForSelector('[data-tool="mark"][aria-pressed="true"]')
  const frame = (await (await page.$('[data-frame-surface]'))!.boundingBox())!
  const [x, y] = [Math.max(frame.x, 0) + 40, frame.y + frame.height * at]
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 80, y + 4, { steps: 6 })
  await page.mouse.up()
  await page.waitForSelector(FIELD)
  await page.click(FIELD)
  await page.keyboard.type(words)
}
const close = async (page: Page) => {
  await page.keyboard.press('Enter')
  await page.waitForSelector('[data-mark-window]', { hidden: true })
}
const first = await tab()
await first.goto(WEB)
await first.evaluate(() => {
  localStorage.setItem('doop-locale', 'en')
  localStorage.setItem('doop:onboarding', '{"dismissed":true}')
})
await call(first, 'POST', '/api/auth/sign-in/email', {
  email: 'maya@fieldnote.example',
  password: 'fieldnote-demo-only',
})
async function canvas(name: string) {
  const { id } = (await call(first, 'POST', '/api/canvases', { name })) as { id: string }
  const frame = { name: 'Hero', x: 0, y: 0, width: 600, height: 400, html: HTML }
  const { id: frameId } = (await call(first, 'POST', `/api/canvases/${id}/frames`, frame)) as { id: string }
  return { id, frameId }
}
async function open(id: string, width?: number, height?: number) {
  const page = await tab(width, height)
  await page.goto(`${WEB}/c/${id}`)
  await page.waitForSelector('[data-frame-surface] iframe')
  return page
}

/* 1. with a network nothing changes */
const a = await canvas('Offline check')
const page = await open(a.id)
await draw(page, 'With a network', 0.2)
await check('1. the foot with a network', text(page, FOOT), 'Saved')
await close(page)
await check('1. the server has it', () => has(first, a.id), ['With a network'])

/* 2. without */
await page.setOfflineMode(true)
await draw(page, 'Alpha', 0.45)
await check('2. the foot without a network', text(page, FOOT), HERE)
await close(page)
await draw(page, 'Beta', 0.7)
await close(page)
await page.click('[data-head-comments]')
await check(
  '2. rows of the list that say so',
  async () =>
    (await page.$$eval('[data-unsent-row]', (all) => all.map((el) => (el as HTMLElement).innerText))).filter((row) =>
      row.includes(HERE),
    ).length,
  2,
)
await check('2. their pins', many(page, '[data-unsent="late"]'), 2)
await check('2. kept in the browser', kept(page), 2)
await check('2. nothing on the server', () => has(first, a.id), ['With a network'])

/* 3. what needs the network is off */
await page.click('[data-comment-pin][aria-label*="With a network"]')
await page.waitForSelector('[data-comment-popover]')
const solve = (await page.waitForSelector('::-p-xpath(//*[@data-comment-popover]//button[contains(., "Solve")])'))!
await check('3. Solve is off', () => solve.evaluate((el) => el.getAttribute('aria-disabled')), 'true')
await solve.hover()
await check('3. and says why', text(page, '[data-slot="tooltip"]'), 'No connection')
await page.keyboard.press('Escape')

/* 4. the bin of what never left, then Home without a question, and Log out */
await draw(page, 'Never', 0.9)
await page.click('[data-mark-window] [data-window-stop="1"]')
await check('4. the bin takes it away', kept(page), 2)
await page.keyboard.press('Escape')
await page.click('[data-canvas-title] [aria-haspopup="menu"]')
await (await page.waitForSelector('::-p-xpath(//*[@role="menuitem"][contains(., "Go to files")])'))!.click()
await page.waitForSelector('[aria-label="Account"]')
await check('5. no question on the way to Home', many(page, '[role="alertdialog"]'), 0)
await page.click('[aria-label="Account"]')
await (await page.waitForSelector('::-p-xpath(//*[@role="menuitem"][contains(., "Log out")])'))!.click()
await check(
  '6. Log out asks',
  async () =>
    (await text(page, '[role="alertdialog"]')()).includes(
      '2 comments are only on this computer. Logging out deletes them.',
    ),
  true,
)
await check('6. "Stay" has the focus', () => page.evaluate(() => document.activeElement?.textContent), 'Stay')
await page.keyboard.press('Enter')
await check('6. and keeps them', kept(page), 2)

/* 7. the network, on Home */
await page.setOfflineMode(false)
await check('7. sent from Home, in order', () => has(first, a.id), ['With a network', 'Alpha', 'Beta'])
await check('7. nothing kept any more', kept(page), 0)
await page.close()

/* 8. a frame deleted meanwhile */
const b = await canvas('Offline check, frame gone')
const gone = await open(b.id)
await gone.setOfflineMode(true)
await draw(gone, 'Orphan', 0.5)
await close(gone)
await call(first, 'DELETE', `/api/frames/${b.frameId}`)
await gone.setOfflineMode(false)
await check('8. refused, in red, in its place', many(gone, '[data-unsent="refused"]'), 1)
await gone.click('[data-head-comments]')
await check(
  '8. and why',
  async () => (await text(gone, '[data-unsent-row]')()).includes('Not saved. Its frame is gone.'),
  true,
)
await gone.click('[data-unsent-row]')
await call(first, 'POST', `/api/canvases/${b.id}/frames`, {
  id: b.frameId,
  name: 'Hero',
  x: 0,
  y: 0,
  width: 600,
  height: 400,
  html: HTML,
})
await gone.waitForSelector('[data-frame-surface]')
await (await gone.waitForSelector(xpath('Try again')))!.click()
await check('8. "Try again" once the frame is back', () => has(first, b.id), ['Orphan'])

/* 9. new words on what the server has */
await gone.setOfflineMode(true)
await gone.keyboard.press('Escape')
await gone.click('[data-comment-pin]')
await (await gone.waitForSelector('[data-comment-popover] button[title="Change your words"]'))!.click()
await gone.waitForFunction((el) => document.activeElement === document.querySelector(el), {}, FIELD)
await gone.keyboard.type(', found')
await check('9. new words say so too', text(gone, FOOT), HERE)
await close(gone)
await gone.setOfflineMode(false)
await check('9. and leave', () => has(first, b.id), ['Orphan, found'])
await gone.close()

/* 10. a phone */
const c = await canvas('Offline check, phone')
const phone = await open(c.id, 390, 844)
await phone.setOfflineMode(true)
await draw(phone, 'Small', 0.5)
await check('10. the foot at 390px', text(phone, FOOT), 'Saved on this phone')
await phone.setOfflineMode(false)
await check('10. and it leaves', () => has(first, c.id), ['Small'])

console.log(bad ? `${bad} wrong` : 'all right')
await browser.close()
process.exit(bad ? 1 : 0)
CHECK
node_modules/.bin/tsx .playwright-mcp/DIA-151/check.mts
FIN_DU_MORCEAU
echo "######## 4. Each gesture and each door"
demarrer
( time timeout 1200 bash trial/1-each-gesture-and-each-door.sh ) 2>&1 | tee trial-out/1-each-gesture-and-each-door.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-each-gesture-and-each-door.log
arreter
cat > trial/2-three-comments-a-page-that-is-killed-the.sh <<'FIN_DU_MORCEAU'
cat > .playwright-mcp/DIA-151/kill.mts <<'KILL'
/* Throwaway. Three comments without a network, a page that is killed, then the network
   back: what the server has, in which order, and every request that left. A demo that has
   just started, demo data only. */
import { existsSync } from 'node:fs'
import puppeteer, { type Page } from 'puppeteer-core'

const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const CHROME = process.env.CHROME_PATH
if (!CHROME || !existsSync(CHROME)) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
const context = await browser.createBrowserContext()
const left: string[] = []

async function tab(): Promise<Page> {
  const page = await context.newPage()
  page.setDefaultTimeout(20_000)
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.setViewport({ width: 1440, height: 900 })
  page.on('request', (r) => {
    if (r.method() !== 'GET' && /\/(comments|marks|mark)(\/|$)/.test(new URL(r.url()).pathname))
      left.push(`${r.method()} ${new URL(r.url()).pathname.replace(/[^/]{12,}/g, '…')}`)
  })
  return page
}
const call = (page: Page, method: string, url: string, data?: object) =>
  page.evaluate(
    async (m, u, d) => {
      const body = d ? { body: JSON.stringify(d) } : {}
      const res = await fetch(u, { method: m, headers: { 'content-type': 'application/json' }, ...body })
      return res.json()
    },
    method,
    url,
    data,
  )
/** What the server has: what it gives to somebody who opens the canvas. */
const has = (page: Page, canvasId: string): Promise<string[]> =>
  page.evaluate(
    (canvasId) =>
      new Promise<string[]>((done) => {
        const ws = new WebSocket(`${location.origin.replace('http', 'ws')}/ws`)
        ws.onopen = () =>
          ws.send(JSON.stringify({ type: 'join', canvasId, clientId: 'look', name: 'look', kind: 'user' }))
        ws.onmessage = (e) => {
          const said = JSON.parse(String(e.data)) as { type: string; comments: { text: string; at: number }[] }
          if (said.type !== 'init') return
          ws.close()
          /* it gives the newest first */
          done(said.comments.sort((a, b) => a.at - b.at).map((c) => c.text))
        }
      }),
    canvasId,
  )

const one = await tab()
await one.goto(WEB)
await one.evaluate(() => {
  localStorage.setItem('doop-locale', 'en')
  localStorage.setItem('doop:onboarding', '{"dismissed":true}')
})
await call(one, 'POST', '/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' })
const { id } = (await call(one, 'POST', '/api/canvases', { name: 'Without a network' })) as { id: string }
const html = '<body style="margin:0;background:#fff"><h1>Notes that write themselves</h1></body>'
await call(one, 'POST', `/api/canvases/${id}/frames`, { name: 'Hero', x: 0, y: 0, width: 600, height: 400, html })
await one.goto(`${WEB}/c/${id}`)
await one.waitForSelector('[data-frame-surface] iframe')

await one.setOfflineMode(true)
await one.keyboard.press('m')
await one.waitForSelector('[data-tool="mark"][aria-pressed="true"]')
const frame = (await (await one.$('[data-frame-surface]'))!.boundingBox())!
for (const [i, words] of ['One', 'Two', 'Three'].entries()) {
  const [x, y] = [frame.x + 60, frame.y + frame.height * (0.25 + i * 0.25)]
  await one.mouse.move(x, y)
  await one.mouse.down()
  await one.mouse.move(x + 80, y + 4, { steps: 6 })
  await one.mouse.up()
  await one.waitForFunction(() => document.activeElement?.matches('[data-mark-window] textarea'))
  await one.keyboard.type(words)
  await one.waitForFunction(() =>
    document
      .querySelector<HTMLElement>('[data-mark-window] [role="status"]')
      ?.innerText.includes('Saved on this computer'),
  )
  await one.keyboard.press('Enter')
  await one.waitForSelector('[data-mark-window]', { hidden: true })
}
console.log('drawn without a network, kept here:', await one.$$eval('[data-unsent="late"]', (all) => all.length))
const sizes = await one.evaluate(() =>
  Object.entries(localStorage)
    .filter(([k]) => k.startsWith('doop:comment:'))
    .map(([k, v]) => k.length + v.length),
)
console.log('letters each one takes in the browser, which has 5 million:', JSON.stringify(sizes))
/* the process of the page dies: nothing it had to say on its way out is said */
const session = await one.createCDPSession()
const dead = new Promise((done) => one.once('error', done))
session.send('Page.crash').catch(() => {})
await dead
await one.close()
left.length = 0

const two = await tab()
/* a file of the site, not the app: nothing can leave from it */
await two.goto(`${WEB}/favicon.svg`)
console.log('page killed. The server has:', JSON.stringify(await has(two, id)))
await two.goto(`${WEB}/c/${id}`)
const until = Date.now() + 20_000
while ((await has(two, id)).length < 3 && Date.now() < until) await new Promise((done) => setTimeout(done, 200))
/* and time for one too many */
await new Promise((done) => setTimeout(done, 4_000))
const now = await has(two, id)
console.log('network back. The server has:', JSON.stringify(now))
console.log('what left:', JSON.stringify(left, null, 1))
console.log(
  'left in the browser:',
  await two.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('doop:comment:')).length),
)
console.log('pins on the page:', await two.$$eval('[data-comment-pin]', (all) => all.length))
const makes = left.filter((l) => /^POST .*(comments|marks)$/.test(l)).length
const right = JSON.stringify(now) === '["One","Two","Three"]' && makes === 3
console.log(right ? 'all right' : `NO: ${makes} requests that make a comment`)
await browser.close()
process.exit(right ? 0 : 1)
KILL
node_modules/.bin/tsx .playwright-mcp/DIA-151/kill.mts
FIN_DU_MORCEAU
echo "######## 5. Three comments, a page that is killed, the network back"
demarrer
( time timeout 1200 bash trial/2-three-comments-a-page-that-is-killed-the.sh ) 2>&1 | tee trial-out/2-three-comments-a-page-that-is-killed-the.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/2-three-comments-a-page-that-is-killed-the.log
arreter
cat > trial/3-the-picture.sh <<'FIN_DU_MORCEAU'
cat > .playwright-mcp/DIA-151/picture.mts <<'PICTURE'
/* Throwaway. The picture of the pull request, 1440 wide, light, on the demo: "Saved on this
   computer" in the window and in the list. A demo that has just started. */
import { existsSync } from 'node:fs'
import puppeteer, { type Page } from 'puppeteer-core'

const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const CHROME = process.env.CHROME_PATH
if (!CHROME || !existsSync(CHROME)) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
const context = await browser.createBrowserContext()
const left: string[] = []

async function tab(width = 1440, height = 900): Promise<Page> {
  const page = await context.newPage()
  page.setDefaultTimeout(20_000)
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.setViewport({ width, height })
  page.on('request', (r) => {
    if (r.method() !== 'GET' && /\/(comments|marks|mark)(\/|$)/.test(new URL(r.url()).pathname))
      left.push(`${r.method()} ${new URL(r.url()).pathname.replace(/[^/]{12,}/g, '…')}`)
  })
  return page
}
const call = (page: Page, method: string, url: string, data?: object) =>
  page.evaluate(
    async (m, u, d) => {
      const body = d ? { body: JSON.stringify(d) } : {}
      const res = await fetch(u, { method: m, headers: { 'content-type': 'application/json' }, ...body })
      return res.json()
    },
    method,
    url,
    data,
  )
const first = await tab()
await first.goto(WEB)
await first.evaluate(() => {
  localStorage.setItem('doop-locale', 'en')
  localStorage.setItem('doop:onboarding', '{"dismissed":true}')
})
await call(first, 'POST', '/api/auth/sign-in/email', {
  email: 'maya@fieldnote.example',
  password: 'fieldnote-demo-only',
})
const all = (await call(first, 'GET', '/api/canvases')) as { id: string; name: string }[]
const page = await tab()
await page.goto(`${WEB}/c/${all.find((c) => c.name.startsWith('Fieldnote — Web'))!.id}`)
await page.waitForFunction(() => document.querySelectorAll('[data-frame-surface] iframe').length > 0)
await page.waitForNetworkIdle({ idleTime: 1500 }).catch(() => {})
await page.setOfflineMode(true)
await page.click('[data-head-comments]')
await page.click('[data-tool="mark"]')
const frame = (await (await page.$('[data-frame-surface]'))!.boundingBox())!
for (const [i, words] of ['Say it in five words', 'Bigger, it is the first thing one looks for'].entries()) {
  const [x, y] = [frame.x + frame.width * 0.12, frame.y + frame.height * (0.36 + i * 0.3)]
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + frame.width * 0.2, y + 2, { steps: 8 })
  await page.mouse.up()
  await page.waitForFunction(() => document.activeElement?.matches('[data-mark-window] textarea'))
  await page.keyboard.type(words)
  await page.waitForFunction(() =>
    document.querySelector<HTMLElement>('[data-mark-window] [role="status"]')?.innerText.includes('Saved on'),
  )
  if (i === 0) await page.keyboard.press('Enter')
}
await page.waitForFunction(() => document.querySelectorAll('[data-unsent-row]').length === 2)
await new Promise((done) => setTimeout(done, 800))
await page.screenshot({ path: process.env.OUT ?? '.playwright-mcp/DIA-151/saved-here-1440-light.png' })
await browser.close()
PICTURE
node_modules/.bin/tsx .playwright-mcp/DIA-151/picture.mts
FIN_DU_MORCEAU
echo "######## 6. The picture"
demarrer
( time timeout 1200 bash trial/3-the-picture.sh ) 2>&1 | tee trial-out/3-the-picture.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/3-the-picture.log
arreter
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
