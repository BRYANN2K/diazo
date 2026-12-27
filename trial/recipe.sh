set +e
mkdir -p trial-out
bun install --frozen-lockfile
export CHROME_PATH="${CHROME_PATH:-$(./node_modules/.bin/browsers install "chrome@$(cat .chrome-version)" --path "$HOME/.cache/doop-chrome" | sed 's/^[^ ]* //' | tail -1)}"
"$CHROME_PATH" --version

export DEMO_API_PORT=4541
export DEMO_WEB_PORT=4441

demarrer() {
  set -a
export DEMO_API_PORT=4541 DEMO_WEB_PORT=4441
node_modules/.bin/tsx scripts/seed-demo.ts > /tmp/dia141-demo.log 2>&1 &
DEMO_PID=$!
for i in $(seq 1 60); do grep -q 'demo ready' /tmp/dia141-demo.log && break; sleep 2; done; tail -1 /tmp/dia141-demo.log

  set +a
}
arreter() { pkill -f seed-demo; sleep 1; pkill -9 -f 'seed-demo|vite|server/index' ; sleep 1; }
cat > trial/1-write-the-script-and-run-it.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-141
cat > .playwright-mcp/DIA-141/check.mts <<'CHECK'
/* Throwaway. The line round what an open comment is about: real pages, a real pointer and keys, the real server.
   Demo data only. Prints ok or NO for each thing it reads, from the boxes on the screen. */
import puppeteer, { type Page } from 'puppeteer-core'

const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const API = `http://localhost:${process.env.DEMO_API_PORT ?? 4410}`
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH, headless: true, args: ['--no-sandbox'] })
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
type Any = Record<string, any>
type Box = { x: number; y: number; width: number; height: number }
type At = Box & { rotation?: number }
let bad = 0
/** Read until it is what it should be, for five seconds at most. */
async function check(what: string, read: () => Promise<unknown>, wanted: unknown) {
  const until = Date.now() + 5000
  let got: unknown
  do {
    got = await read().catch((error) => String(error).split('\n')[0])
    if (JSON.stringify(got) === JSON.stringify(wanted)) break
    await wait(80)
  } while (Date.now() < until)
  const right = JSON.stringify(got) === JSON.stringify(wanted)
  if (!right) bad++
  console.log(`${right ? 'ok ' : 'NO '} ${what}${right ? '' : `: ${JSON.stringify(got)}, not ${JSON.stringify(wanted)}`}`)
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
async function person(signsIn = true, width = 1440, height = 900) {
  const page = await (await browser.createBrowserContext()).newPage()
  page.setDefaultTimeout(8000)
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.setViewport({ width, height })
  await page.goto(WEB)
  await page.evaluate(() => {
    localStorage.setItem('doop-locale', 'en')
    localStorage.setItem('doop-theme', 'light')
    localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  })
  if (signsIn) await call(page, 'POST', '/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' })
  return page
}
const maya = await person()
const errors: string[] = []
maya.on('pageerror', (e) => errors.push(String(e)))
const card = (i: number, title: string) =>
  `<div id="card${i}" style="background:#fff;border-radius:8px;padding:12px;height:70px;box-sizing:border-box"><p style="margin:0 0 6px;font-weight:700">${title}</p><p style="margin:0">Said on the phone.</p></div>`
const doors = ['Start free', 'Watch a tour', 'Sign in']
const button = (words: string) => `<button style="height:36px;padding:0 16px;border:0;background:#1f5c43;color:#fff">${words}</button>`
const LANDING = `<body style="margin:0;background:#f7f4ec;font:14px/18px Arial"><main style="padding:20px 24px 0;height:510px;box-sizing:border-box">
<p id="small" style="margin:0;width:max-content">New: AI tags for every interview</p>
<h1 id="title" style="margin:12px 0;width:380px;font-size:34px;line-height:42px">Every customer interview, searchable by Monday.</h1>
<div id="doors" style="display:flex;gap:10px">${doors.map(button).join('')}</div>
<div id="board" style="margin-top:20px;width:400px;background:#ece7da;padding:12px;display:flex;flex-direction:column;gap:12px">
${['Onboarding call, Priya', 'Churn interview, Marco', 'Discovery, Lena'].map((t, i) => card(i, t)).join('')}</div></main>
<footer style="height:130px;box-sizing:border-box;padding:40px 24px;background:#101418;color:#fff"><p id="dark" style="margin:0;width:300px;height:40px">Fieldnote, 2026</p></footer></body>`
const { id, pages } = await call(maya, 'POST', '/api/canvases', { name: 'DIA-141' })
const HOME: At = { x: 0, y: 0, width: 480, height: 640 }
const landing = await call(maya, 'POST', `/api/canvases/${id}/frames`, { name: 'Landing Hero', ...HOME, html: LANDING })
const edit = (patch: object) => call(maya, 'PATCH', `/api/frames/${landing.id}`, patch)
const [first, second] = ['#doors button:nth-child(1)', '#doors button:nth-child(2)']

/* ---- what is on the screen ---- */
const THING = '[data-about-line="thing"]'
const PAGE = '[data-about-line="frame"]'
const GOES = '[data-about-goes] line'
const WINDOW = '[data-mark-window]'
const THREAD = '[data-comment-popover]'
const boxes = (page: Page, selector: string): Promise<Box[]> =>
  page.$$eval(selector, (all) => all.map((el) => el.getBoundingClientRect()).map(({ x, y, width, height }) => ({ x, y, width, height })))
/** The upright box on the screen of things of the frame, which is at `at` on the canvas, turned or not. */
async function things(page: Page, selectors: string[], at: At): Promise<Box[]> {
  const doc = (await (await page.$('[data-frame-surface] iframe'))!.contentFrame())!
  const own = await doc.evaluate((all) => all.map((s) => document.querySelector(s)!.getBoundingClientRect()).map(({ x, y, width, height }) => ({ x, y, width, height })), selectors)
  return page.evaluate(
    (list, f) => {
      const world = document.querySelector<HTMLElement>('.world')!
      const stage = document.querySelector('.stage')!.getBoundingClientRect()
      const css = parseFloat(getComputedStyle(world).zoom) || 1
      const m = new DOMMatrix(getComputedStyle(world).transform)
      const zoom = Number(world.style.getPropertyValue('--zoom'))
      const turn = ((f.rotation ?? 0) * Math.PI) / 180
      return list.map((b) => {
        const points = [[b.x, b.y], [b.x + b.width, b.y], [b.x, b.y + b.height], [b.x + b.width, b.y + b.height]].map(([x, y]) => {
          const [dx, dy] = [x! - f.width / 2, y! - f.height / 2]
          const wx = f.x + f.width / 2 + dx * Math.cos(turn) - dy * Math.sin(turn)
          const wy = f.y + f.height / 2 + dx * Math.sin(turn) + dy * Math.cos(turn)
          return [stage.left + m.e * css + wx * zoom, stage.top + m.f * css + wy * zoom]
        })
        const [xs, ys] = [points.map((p) => p[0]!), points.map((p) => p[1]!)]
        return { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) }
      })
    },
    own,
    at,
  )
}
const near = (a: Box, b: Box) => [a.x - b.x, a.y - b.y, a.width - b.width, a.height - b.height].every((d) => Math.abs(d) < 0.75)
/** "yes" when there is one line round each of these, and no other. */
const round = (selectors: string[], at = HOME, page = maya) => async () => {
  const [lines, own] = [await boxes(page, THING), await things(page, selectors, at)]
  return lines.length === own.length && own.every((b, i) => near(lines[i]!, b)) ? 'yes' : { lines, own }
}
const count = (page = maya) => async () => (await page.$$(`${THING}, ${PAGE}, ${GOES}`)).length
const colour = (selector: string) => () =>
  maya.$eval(selector, (el) => (/rgb\((\d+)/.exec(getComputedStyle(el, '::before').boxShadow)?.[1] ?? '') === '255' ? 'white' : 'black')
const thick = (selector: string) => () =>
  maya.$eval(selector, (el) => {
    const zoom = Number(document.querySelector<HTMLElement>('.world')!.style.getPropertyValue('--zoom'))
    const spread = /0px 0px 0px ([\d.]+)px/.exec(getComputedStyle(el, '::before').boxShadow)![1]
    return Math.round(Number(spread) * zoom * 10) / 10
  })
const at = (b: Box, x: number, y: number): [number, number] => [b.x + b.width * x, b.y + b.height * y]
const of = async (selector: string) => (await things(maya, [selector], HOME))[0]!
async function draw(points: [number, number][]) {
  await maya.mouse.move(...points[0]!)
  await maya.mouse.down()
  for (const [x, y] of points.slice(1)) await maya.mouse.move(x, y, { steps: 4 })
  await maya.mouse.up()
}
const loop = (a: Box, b: Box): [number, number][] => {
  const [x, y, w, h] = [a.x, a.y, b.x + b.width - a.x, b.y + b.height - a.y]
  return Array.from({ length: 25 }, (_, i): [number, number] => {
    const t = (i / 24) * 2 * Math.PI
    return [x + w / 2 + (w / 2 + 14) * Math.cos(t), y + h / 2 + (h / 2 + 10) * Math.sin(t)]
  })
}
const open = async (page: Page, more = '') => {
  await page.goto(`${WEB}/c/${id}${more}`)
  const doc = (await (await page.waitForSelector('[data-frame-surface] iframe'))!.contentFrame())!
  await doc.waitForSelector('#dark')
  await wait(1200)
}
const closed = async (what: string) => {
  await maya.keyboard.press('Escape')
  await maya.waitForSelector(WINDOW, { hidden: true })
  await check(`${what}, closed: no line`, count(), 0)
}

await open(maya)
await check('no comment open: no line', count(), 0)
console.log('\n1. Each thing, and the whole page')
const [small, title, one, two, three, holder] = await Promise.all(['#small', '#title', '#card0', '#card1', '#card2', '#board'].map(of))
await maya.keyboard.press('m')
await draw([at(small!, -0.02, 0.5), at(small!, 1.02, 0.5)])
await check('a line through a small line: one line, on it', round(['#small']), 'yes')
await maya.waitForFunction((w) => document.querySelector(w)?.textContent?.includes('Saved'), {}, WINDOW)
await check('the same once it is saved', round(['#small']), 'yes')
await check('black on the light page', colour(THING), 'black')
await check('1px', thick(THING), 1)
await check('no yellow square round it', async () => (await maya.$$(`${THING} *`)).length, 0)
await closed('a stroke')
await draw(loop(await of(first!), await of(second!)))
await check('a loop round two buttons: one line each', round([first!, second!]), 'yes')
await maya.keyboard.type('Bigger')
await maya.waitForFunction((w) => document.querySelector(w)?.textContent?.includes('Saved'), {}, WINDOW)
await closed('two buttons')
await maya.keyboard.press('c')
await maya.mouse.click(...at(title!, 0.3, 0.3))
await check('a click: one line, on the title', round(['#title']), 'yes')
/* a hand settles: the frame is asked every 40 ms at most */
for (const x of [0.4, 0.5]) {
  await maya.mouse.move(...at(small!, x, 0.5))
  await wait(80)
}
await check('the pointer on another thing: the same line there, both at once', async () => {
  const hover = (await boxes(maya, '[data-hover-outline]'))[0]
  return !!hover && near(hover, small!) && (await round(['#title'])()) === 'yes'
}, true)
await closed('a click')
await maya.mouse.click(...at(await of('#dark'), 0.1, 0.3))
await check('a click on the dark part', round(['#dark']), 'yes')
await check('white there', colour(THING), 'white')
await closed('the dark part')
await maya.mouse.click(...at(title!, 1.1, 0.5))
await check('a click beside everything: the line of the frame, and no other', async () => {
  const [[line], [frame], other] = [await boxes(maya, PAGE), await boxes(maya, '[data-frame-surface]'), await count()()]
  return !!line && near(line, frame!) && other === 1
}, true)
await closed('the whole page')
const [surface] = await boxes(maya, '[data-frame-surface]')
await maya.mouse.click(surface!.x - 60, surface!.y + 200)
await maya.waitForSelector(WINDOW)
await wait(400)
await check('a click off every frame: a window and no line', count(), 0)
await maya.keyboard.press('Escape')
await maya.waitForSelector(WINDOW, { hidden: true })

console.log('\n2. A move')
const dashed = (y: number, beside: Box) => async () => {
  const lines = await boxes(maya, GOES)
  return lines.length === 1 && near(lines[0]!, { x: beside.x, y, width: beside.width, height: 0 }) ? 'yes' : { lines, y }
}
await maya.keyboard.press('m')
await draw([at(three!, 0.7, 0.5), at(one!, 0.8, 0.2)])
await check('to the top: the line round the card', round(['#card2']), 'yes')
await check('and a dashed one between the first card and the edge of what holds it, as wide as the card', dashed((holder!.y + one!.y) / 2, one!), 'yes')
await closed('a move to the top')
await draw([at(one!, 0.7, 0.5), at(three!, 0.8, 0.8)])
await check('to the bottom: under the last card', dashed((holder!.y + holder!.height + three!.y + three!.height) / 2, three!), 'yes')
await closed('a move to the bottom')
await draw([at(one!, 0.7, 0.5), at(two!, 0.8, 0.8)])
await check('below another: once, between the two', dashed((two!.y + two!.height + three!.y) / 2, two!), 'yes')
await closed('a move below another')

console.log('\n3. Each door')
await maya.keyboard.press('v')
const pin = '[data-comment-pin][aria-label*="Bigger"]'
await maya.click(pin)
await maya.waitForSelector(THREAD)
await check('from the pin', round([first!, second!]), 'yes')
await maya.keyboard.press('Escape')
await check('Esc: no line', count(), 0)
await maya.click('[data-head-comments]')
await (await maya.waitForSelector('::-p-xpath(//*[@role="button"][.//*[contains(@class,"line-clamp-3")][contains(., "Bigger")]])'))!.click()
await maya.waitForSelector(THREAD)
await wait(900)
await check('from the list', round([first!, second!]), 'yes')
const comment = await maya.$eval(THREAD, (el) => el.getAttribute('data-comment-popover'))
await open(maya, `?frame=${landing.id}&comment=${comment}`)
await maya.waitForSelector(THREAD)
await check('from a link, on a page just loaded', round([first!, second!]), 'yes')
await call(maya, 'PATCH', `/api/canvases/${id}`, { linkAccess: 'view' })
const link = `?frame=${landing.id}&comment=${comment}`
const reader = await person(false)
await call(reader, 'POST', '/api/auth/sign-up/email', { name: 'Noor Reader', email: 'reader@fieldnote.example', password: 'fieldnote-demo-only' })
await open(reader, link)
await check('for somebody with an account who can only look', async () => ((await reader.$(THREAD)) ? round([first!, second!], HOME, reader)() : 'no thread'), 'yes')
await reader.close()
const guest = await person(false)
await open(guest, link)
await check('a guest is sent no comment, so has no pin, no thread and no line', async () => [(await guest.$$(`[data-comment-pin], ${THREAD}`)).length, await count(guest)()], [0, 0])
await guest.close()

console.log('\n4. It follows')
const heard = (ms: number) =>
  maya.evaluate(async (time) => {
    let n = 0
    const hear = (e: MessageEvent) => void (e.data?.type === 'doop:about-at' && n++)
    addEventListener('message', hear)
    await new Promise((done) => setTimeout(done, time))
    removeEventListener('message', hear)
    return n
  }, ms)
await check('nothing moves for two seconds: the frame says nothing', () => heard(2000), 0)
const zoom = async (deltaY: number, times: number) => {
  const [frame] = await boxes(maya, '[data-frame-surface]')
  await maya.mouse.move(...at(frame!, 0.5, 0.5))
  await maya.keyboard.down('Control')
  for (let i = 0; i < times; i++) await maya.mouse.wheel({ deltaY })
  await maya.keyboard.up('Control')
  await wait(800)
}
await zoom(100, 8)
await check(`seen from afar, the frame ${Math.round((await boxes(maya, '[data-frame-surface]'))[0]!.width)}px wide`, round([first!, second!]), 'yes')
await check('still 1px', thick(THING), 1)
await zoom(-100, 8)
await check('and near again', round([first!, second!]), 'yes')
await check('1px', thick(THING), 1)
const html = (await call(maya, 'GET', `/api/frames/${landing.id}`)).html as string
const more = html.replace('<p id="small"', '<p id="more" style="margin:0 0 14px">A line above everything</p><p id="small"')
await edit({ html: more.replace('Watch a tour', 'Watch a short tour') })
await wait(500)
await check('a line comes above, and other words in the second button', round([first!, second!]), 'yes')
const moved = { ...HOME, x: 80, y: -40 }
await edit({ x: 80, y: -40 })
await check('the frame is moved', round([first!, second!], moved), 'yes')
const turned = { ...moved, width: 440, rotation: 14 }
await edit({ width: 440, rotation: 14 })
await check('resized, and turned', round([first!, second!], turned), 'yes')
await edit({ html: more.replace(/<button[^>]*>Watch a tour<\/button>/, '') })
await check('the second button leaves, the third takes its place: one line, on the first', round([first!], turned), 'yes')
await edit({ html: '<body><h1 id="dark">Another page</h1></body>' })
await check('all of it leaves: no line', count(), 0)
await edit({ html: more, ...HOME, rotation: 0 })
await check('and it comes back: the line too', round([first!, second!]), 'yes')

console.log('\n5. It takes no click, and is nowhere else')
const [line] = await boxes(maya, THING)
await maya.mouse.click(line!.x + line!.width / 2, line!.y - 0.5)
await check('a click on the line closes the thread, and picks what is under it', async () => [!!(await maya.$(THREAD)), !!(await maya.$('[data-element-outline]'))], [false, true])
await check('no line', count(), 0)
await maya.keyboard.press('Escape')
const made = await call(maya, 'POST', '/api/agent-keys', { name: 'DIA-141 check' })
const key = [...JSON.stringify(made).matchAll(/dpk_[\w-]+/g)].map((m) => m[0]).sort((a, b) => b.length - a.length)[0]!
const picture = async () => {
  const res = await fetch(`${API}/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_frame_screenshot', arguments: { frame_id: landing.id } } }),
  })
  const said = (await res.json()) as Any
  return said.result.content.find((c: Any) => c.type === 'image')?.data ?? JSON.stringify(said).slice(0, 200)
}
const without = await picture()
await open(maya, `?frame=${landing.id}&comment=${comment}`)
await maya.waitForSelector(THREAD)
await check('open again', round([first!, second!]), 'yes')
await check('the picture an agent gets is the same, byte for byte', async () => without.length > 1000 && (await picture()) === without, true)
await check('nothing is written in the page of the frame', async () => {
  const doc = (await (await maya.$('[data-frame-surface] iframe'))!.contentFrame())!
  return doc.evaluate(() => /about-line|about-goes/.test(document.body.outerHTML))
}, false)
await maya.click('[data-head-play]')
await wait(1500)
await check('Play: no line', count(), 0)
for (const width of [900, 390]) {
  const page = await person(true, width, 844)
  await open(page)
  await check(`${width}px, nothing open: no line`, count(page), 0)
  await open(page, `?frame=${landing.id}&comment=${comment}`)
  await check(`${width}px, the thread open`, round([first!, second!], HOME, page), 'yes')
  await page.close()
}

console.log('\n6. Somebody solves it')
await open(maya, `?frame=${landing.id}&comment=${comment}`)
await maya.waitForSelector(THREAD)
await call(maya, 'POST', `/api/comments/${comment}/resolve`)
await maya.waitForSelector(`${THREAD} [role="status"]`)
await check('solved meanwhile: the thread stays to say so, with its line', round([first!, second!]), 'yes')
await maya.keyboard.press('Escape')
await check('and closed, no line', count(), 0)
await check('no error in the page', async () => errors, [])
await browser.close()
console.log(bad ? `\n${bad} NO` : '\nall right')
process.exit(bad ? 1 : 0)
CHECK
node_modules/.bin/tsx .playwright-mcp/DIA-141/check.mts
FIN_DU_MORCEAU
echo "######## 4. Write the script and run it"
demarrer
( time timeout 1200 bash trial/1-write-the-script-and-run-it.sh ) 2>&1 | tee trial-out/1-write-the-script-and-run-it.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-write-the-script-and-run-it.log
arreter
cat > trial/2-the-pictures-again-and-the-cost.sh <<'FIN_DU_MORCEAU'
cat > .playwright-mcp/DIA-141/shots.mts <<'SHOTS'
/* Throwaway. The two pictures of the pull request, on the demo's own Landing, then what the line costs. Demo data only. */
import puppeteer, { type Page } from 'puppeteer-core'

const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const OUT = process.env.OUT ?? '.playwright-mcp/DIA-141/'
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH, headless: true, args: ['--no-sandbox'] })
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
type Any = Record<string, any>
type Box = { x: number; y: number; width: number; height: number }
const call = (page: Page, method: string, url: string, data?: object): Promise<any> =>
  page.evaluate(
    async (m, u, d) => {
      const res = await fetch(u, { method: m, headers: { 'content-type': 'application/json' }, ...(d ? { body: JSON.stringify(d) } : {}) })
      if (!res.ok) throw new Error(`${m} ${u}: ${res.status}`)
      return res.json()
    },
    ...([method, url, data] as [string, string, object]),
  )
async function person(locale: string, width: number, height = 900) {
  const page = await (await browser.createBrowserContext()).newPage()
  page.setDefaultTimeout(8000)
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.setViewport({ width, height })
  await page.goto(WEB)
  await page.evaluate((l) => {
    localStorage.setItem('doop-locale', l)
    localStorage.setItem('doop-theme', 'light')
    localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  }, locale)
  await call(page, 'POST', '/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' })
  return page
}
async function measure(page: Page, frames: number, own: number) {
  const all = await Promise.all((await page.$$('[data-frame-surface] iframe')).map(async (el) => ({ el, box: (await el.boundingBox())! })))
  if (all.length !== frames) throw new Error('frames')
  all.sort((a, b) => a.box.x - b.box.x)
  const doc = (await all[0]!.el.contentFrame())!
  const zoom = all[0]!.box.width / own
  const at = all[0]!.box
  /** Where the smallest thing with these words is on the screen. */
  const of = async (words: string, up = 0): Promise<Box> => {
    const b = await doc.evaluate(
      (w, n) => {
        const hits = [...document.body.querySelectorAll('*')].filter((el) => el.textContent!.replace(/\s+/g, ' ').includes(w))
        let el = hits[hits.length - 1] as Element
        if (!el) throw new Error(`no “${w}” in: ${document.body.textContent!.replace(/\s+/g, ' ').slice(0, 300)}`)
        for (let i = 0; i < n; i++) el = el.parentElement!
        const r = document.createRange()
        const text = [...el.childNodes].find((c) => c.nodeType === 3 && c.textContent!.includes(w))
        if (!n && text) (r.setStart(text, text.textContent!.indexOf(w)), r.setEnd(text, text.textContent!.indexOf(w) + w.length))
        const { x, y, width, height } = (!n && text ? r : el).getBoundingClientRect()
        return { x, y, width, height }
      },
      words,
      up,
    )
    return { x: at.x + b.x * zoom, y: at.y + b.y * zoom, width: b.width * zoom, height: b.height * zoom }
  }
  return { of, other: all[1]?.box ?? at, at }
}
const draw = async (page: Page, points: number[][]) => {
  await page.mouse.move(points[0]![0]!, points[0]![1]!)
  await page.mouse.down()
  for (const [x, y] of points.slice(1)) await page.mouse.move(x!, y!, { steps: 5 })
  await page.mouse.up()
}
const line = ({ x, y, width, height }: Box) => [[x - 2, y + height / 2], [x + width + 2, y + height / 2]]
const WINDOW = '[data-mark-window]'
const read = (page: Page) =>
  page.$$eval(`${WINDOW} [data-thing-line] > span`, (all) =>
    all.map((el) => el.textContent + (el.scrollWidth > el.clientWidth ? ' [cut]' : '')).join(' / '))

const page = await person('en', 1440)
const app = ((await call(page, 'GET', '/api/canvases')) as Any[]).find((c) => c.name.includes('Web app'))!
const hero = ((await call(page, 'GET', `/api/canvases/${app.id}`)).frames as Any[]).find((f) => f.name.startsWith('Landing'))!
const html = hero.html ?? (await call(page, 'GET', `/api/frames/${hero.id}`)).html
const { id } = await call(page, 'POST', '/api/canvases', { name: 'Fieldnote' })
await call(page, 'POST', `/api/canvases/${id}/frames`, { name: 'Landing Hero', x: 0, y: 0, width: 1440, height: 900, html })
await page.goto(`${WEB}/c/${id}`)
await page.waitForSelector('[data-frame-surface] iframe')
await wait(2500)
/* close enough for a hand to strike a line of 13px, then along to the cards */
const box = (await (await page.$('[data-frame-surface]'))!.boundingBox())!
await page.mouse.move(box.x + 40, box.y + 60)
await page.keyboard.down('Control')
for (let i = 0; i < 2; i++) await page.mouse.wheel({ deltaY: -30 })
await page.keyboard.up('Control')
await wait(1200)
await page.keyboard.press('m')
await wait(300)
const shoot = async (name: string, points: number[][]) => {
  await draw(page, points)
  await page.waitForSelector(WINDOW)
  await page.waitForFunction((w) => document.querySelector(w)?.textContent?.includes('Saved'), {}, WINDOW)
  await page.mouse.move(1280, 600)
  await wait(900)
  const lines = await page.$$eval('[data-about-line], [data-about-goes]', (all) => all.length)
  console.log(`${name}: ${await read(page)}, ${lines} line(s)`)
  await page.screenshot({ path: `${OUT}${name}.png` as `${string}.png` })
  await page.keyboard.press('Escape')
  await page.waitForSelector(WINDOW, { hidden: true })
  await wait(1500)
}
await shoot('small-line-goes-away-1440-light', line(await (await measure(page, 1, 1440)).of('New · AI tags for every interview')))
await page.mouse.move(700, 500)
await page.mouse.wheel({ deltaX: 620, deltaY: 60 })
await wait(1200)
const { of } = await measure(page, 1, 1440)
const [top, last] = [await of('Onboarding call', 2), await of('Discovery', 2)]
await shoot('card-moves-to-the-top-1440-light', [[last.x + last.width * 0.5, last.y + last.height * 0.5], [top.x + top.width * 0.8, top.y + top.height * 0.2]])

/* what it costs: a page of 1,500 things, a comment closed, open, open while something else moves */
const big = `<body style="margin:0;font:12px Arial"><p id="tick" style="margin:0">0</p>${Array.from({ length: 1500 }, (_, i) => `<span style="display:inline-block;width:40px">${i}</span>`).join('')}</body>`
const other = await call(page, 'POST', '/api/canvases', { name: 'Cost' })
const frame = await call(page, 'POST', `/api/canvases/${other.id}/frames`, { name: 'Many', x: 0, y: 0, width: 900, height: 800, html: big })
const comment = await call(page, 'POST', `/api/frames/${frame.id}/comments`, { selector: 'body > span:nth-of-type(700)', snippet: '', text: 'This one', x: 5, y: 5 })
const cdp = await page.createCDPSession()
await cdp.send('Performance.enable')
const busy = async () => (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'TaskDuration')!.value * 1000
/* the link of the frame against that of its comment, each twice: the link alone costs something too */
const [closed, open] = [`?frame=${frame.id}`, `?frame=${frame.id}&comment=${comment.id}`]
for (const [what, link, moves] of [['closed, still', closed, false], ['open, still', open, false], ['closed, a clock runs', closed, true], ['open, a clock runs', open, true], ['closed, a clock runs', closed, true], ['open, a clock runs', open, true]] as const) {
  await page.goto(`${WEB}/c/${other.id}${link}`)
  const doc = (await (await page.waitForSelector('[data-frame-surface] iframe', { timeout: 30_000 }))!.contentFrame())!
  await doc.waitForSelector('#tick')
  await wait(3500)
  const lines = await page.$$eval('[data-about-line]', (all) => all.length)
  if (moves) await doc.evaluate(() => void setInterval(() => (document.querySelector('#tick')!.textContent = String(Date.now())), 16))
  await page.evaluate(() => {
    ;(window as any).heard = 0
    addEventListener('message', (e) => e.data?.type === 'doop:about-at' && (window as any).heard++)
  })
  const from = await busy()
  await wait(5000)
  console.log(`cost, ${what}: ${lines} line, ${Math.round((await busy()) - from)} ms of work in 5 s, ${await page.evaluate(() => (window as any).heard)} answers`)
}
await browser.close()
SHOTS
node_modules/.bin/tsx .playwright-mcp/DIA-141/shots.mts
FIN_DU_MORCEAU
echo "######## 5. The pictures again, and the cost"
demarrer
( time timeout 1200 bash trial/2-the-pictures-again-and-the-cost.sh ) 2>&1 | tee trial-out/2-the-pictures-again-and-the-cost.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/2-the-pictures-again-and-the-cost.log
arreter
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
