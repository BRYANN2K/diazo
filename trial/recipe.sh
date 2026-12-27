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
node_modules/.bin/tsx scripts/seed-demo.ts > /tmp/dia155-check.log 2>&1 &
DEMO_PID=$!
for i in $(seq 1 60); do grep -q 'demo ready' /tmp/dia155-check.log && break; sleep 2; done; tail -1 /tmp/dia155-check.log

  set +a
}
arreter() { pkill -f seed-demo; sleep 1; pkill -9 -f 'seed-demo|vite|server/index' ; sleep 1; }
cat > trial/1-write-the-script-and-run-it.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-155
cat > .playwright-mcp/DIA-155/check.mts <<'CHECK'
/* Throwaway. Pulls sliders on the demo through the door: real pages, the real server,
   demo data only. It makes a canvas of its own. */
import { existsSync } from 'node:fs'
import puppeteer, { type Frame as Doc, type Page } from 'puppeteer-core'

const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const CHROME = process.env.CHROME_PATH
if (!CHROME || !existsSync(CHROME)) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
type Any = Record<string, any>
let bad = 0

/** Read until it is what it should be, for ten seconds at most. */
async function check(what: string, read: () => unknown, wanted: unknown) {
  const until = Date.now() + 10_000
  let got: unknown
  do {
    try {
      got = await read()
    } catch (error) {
      got = String(error).split('\n')[0]
    }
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
/** A browser of its own, signed in. */
async function person(): Promise<Page> {
  const page = await (await browser.createBrowserContext()).newPage()
  page.setDefaultTimeout(15_000)
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.setViewport({ width: 1440, height: 900 })
  await page.goto(WEB)
  await page.evaluate(() => {
    localStorage.setItem('doop-locale', 'en')
    localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  })
  await call(page, 'POST', '/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' })
  return page
}

const slider = (extra = '', value = '16') =>
  `<style data-doop-slider="Time" data-min="5" data-max="21" data-step="0.25"${extra}>:root{--time:${value}}</style>`
const html = (extra = '', value = '16', words = 'Tonight') => `<!doctype html><html><head><title>Sky</title>${slider(extra, value)}
<style>body{margin:0;background:#10131f;color:#fff}</style></head><body><canvas width="200" height="100"></canvas><svg width="100" height="20"></svg><p id="foot">${words}</p>
<script>
(function () {
  var s = window.sky = window.sky || { runs: 0, heard: [] }
  s.runs++
  var pen = document.querySelector('canvas').getContext('2d')
  s.added = document.createElementNS('http://www.w3.org/2000/svg', 'circle')
  document.querySelector('svg').append(s.added)
  pen.fillStyle = 'rgb(9,' + Math.floor(Math.random() * 256) + ',' + Math.floor(Math.random() * 256) + ')'
  pen.fillRect(0, 0, 20, 20)
  if (s.runs === 1) document.addEventListener('doop:tune', function (e) {
    s.heard.push(e.detail.value)
    pen.clearRect(20, 0, 180, 100); pen.fillStyle = '#fc0'; pen.fillRect(20, 0, e.detail.value * 5, 100)
  })
})()
</script></body></html>`

const one = await person()
const two = await person()
const me = (await call(one, 'GET', '/api/auth/get-session')).user.id as string
const canvas = await call(one, 'POST', '/api/canvases', { name: 'Sliders, to throw away' })
const frame = await call(one, 'POST', `/api/canvases/${canvas.id}/frames`, { name: 'Sky', width: 800, height: 600, html: html() })
const saved = async () => (await call(two, 'GET', `/api/frames/${frame.id}`)).html as string

const doc = async (page: Page): Promise<Doc> => (await (await page.waitForSelector('iframe[title="Sky"]'))!.contentFrame())!
for (const page of [one, two]) {
  await page.goto(`${WEB}/c/${canvas.id}`)
  await (await doc(page)).waitForFunction('window.sky && window.sky.runs > 0')
  /* the door and the store as the app itself has them: Vite serves one module for one address */
  await page.evaluate(`Promise.all([import('/src/lib/sliderEdits.ts'), import('/src/lib/store.ts')]).then(([door, store]) => { window.door = door; window.appStore = store.useStore })`)
}
await check('the store beside the door is the one the app draws', () => one.evaluate('window.appStore.getState().canvas.name'), 'Sliders, to throw away')

const requests: string[] = []
one.on('request', (r) => {
  if (r.method() !== 'GET' && !r.url().endsWith('/lint')) requests.push(`${r.method()} ${new URL(r.url()).pathname.replace(frame.id, ':id')}`)
})
const pull = (text: string) => JSON.stringify([{ frameId: frame.id, variable: '--time', text }])
const show = (page: Page, text: string) => page.evaluate(`window.door.showSliders(${pull(text)})`)
const keep = (page: Page, text: string) => page.evaluate(`window.door.keepSliders(${pull(text)}, ${JSON.stringify(me)})`)
const value = async (page: Page) => (await doc(page)).evaluate(`getComputedStyle(document.documentElement).getPropertyValue('--time').trim()`)
const drawing = async (page: Page) =>
  (await doc(page)).evaluate(`(() => { const p = document.querySelector('canvas').getContext('2d').getImageData(5, 5, 1, 1).data; return [sky.runs, sky.added.isConnected, [...p].join()] })()`)
const heard = async (page: Page) => (await doc(page)).evaluate('sky.heard.at(-1)')
const foot = async (page: Page) => (await doc(page)).evaluate(`document.querySelector('#foot').textContent`)
const undo = async (page: Page) => {
  await page.bringToFront()
  await page.keyboard.down('Meta')
  await page.keyboard.press('KeyZ')
  await page.keyboard.up('Meta')
}
const drawn = [await drawing(one), await drawing(two)]

const hold = await one.evaluate(`(async () => {
  let longest = 0
  for (let i = 0; i < 60; i++) {
    const t = performance.now()
    window.door.showSliders([{ frameId: ${JSON.stringify(frame.id)}, variable: '--time', text: String(5 + i / 4) }])
    longest = Math.max(longest, performance.now() - t)
    await new Promise(requestAnimationFrame)
  }
  return longest
})()`)
await check('1. sixty values show', () => value(one), '19.75')
await check('1. the script heard the last one', () => heard(one), '19.75')
await check('1. nothing was sent', () => requests, [])
await check('1. the other browser sees nothing yet', () => value(two), '16')
await one.evaluate(`window.door.giveSlidersBack(${pull('')})`)
await check('1. given back, the saved one shows', () => value(one), '16')
await check('4. and the script heard it', () => heard(one), '16')
await check('2. the server has the frame as it was', async () => (await saved()) === html(), true)

await show(one, '17')
await call(two, 'PATCH', `/api/frames/${frame.id}`, { html: html('', '16', 'Tomorrow') })
await check('3. somebody else changed the frame: the new HTML is in', () => foot(one), 'Tomorrow')
await check('3. and the value stays under the hand', () => value(one), '17')
await one.evaluate(`window.door.giveSlidersBack(${pull('')})`)
await call(two, 'PATCH', `/api/frames/${frame.id}`, { html: html() })
await check('(the frame is back as it was)', async () => [await foot(one), await foot(two)], ['Tonight', 'Tonight'])
await Promise.all([one, two].map((page) => page.reload()))
for (const page of [one, two]) {
  await (await doc(page)).waitForFunction('window.sky && window.sky.runs > 0')
  await page.evaluate(`Promise.all([import('/src/lib/sliderEdits.ts'), import('/src/lib/store.ts')]).then(([door, store]) => { window.door = door; window.appStore = store.useStore })`)
}
drawn[0] = await drawing(one)
drawn[1] = await drawing(two)

requests.length = 0
await show(one, '18')
await keep(one, '18')
await check('5. kept with one save', () => requests, ['PATCH /api/frames/:id'])
await check('5. the other browser has it', () => value(two), '18')
await check('5. what the script drew stays, and it did not run again', async () => [await drawing(one), await drawing(two)], drawn)
await check('10. only the slider changed, with the account', async () => (await saved()) === html(` data-left="16" data-set-by="${me}"`, '18'), true)

await call(two, 'PATCH', `/api/frames/${frame.id}`, { html: (await saved()).replace('Tonight', 'Sunday').replace(':18}', ':9}') })
await check('11. (somebody else moved the slider and changed a text)', () => value(one), '9')
await undo(one)
await check('11. ⌘Z gives back the value from before the pull', () => value(two), '16')
await check('11. and nothing else', async () => (await saved()) === html(' data-left="16"', '16', 'Sunday'), true)

await keep(one, '12')
await keep(one, '13')
await undo(one)
await check('13. two quick values are one step', () => value(two), '16')

await keep(one, '14')
await call(two, 'PATCH', `/api/frames/${frame.id}`, { html: '<!doctype html><html><body><p id="foot">New</p></body></html>' })
await check('8. (somebody else took the slider away)', () => foot(one), 'New')
await undo(one)
await check('12. ⌘Z says why it changes nothing', () => one.evaluate('window.appStore.getState().notice?.text'), '“Time” is not in this frame any more. Nothing was changed.')
await check('12. and the frame is left alone', async () => (await saved()).includes('Time'), false)

console.log(`longest call of the door in sixty values: ${(hold as number).toFixed(1)} ms`)
await call(one, 'DELETE', `/api/canvases/${canvas.id}`).catch((error) => console.log('the canvas stays:', String(error)))
await browser.close()
console.log(bad ? `${bad} wrong` : 'all right')
process.exit(bad ? 1 : 0)
CHECK
node_modules/.bin/tsx .playwright-mcp/DIA-155/check.mts
FIN_DU_MORCEAU
echo "######## 4. Write the script and run it"
demarrer
( time timeout 1200 bash trial/1-write-the-script-and-run-it.sh ) 2>&1 | tee trial-out/1-write-the-script-and-run-it.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-write-the-script-and-run-it.log
arreter
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
