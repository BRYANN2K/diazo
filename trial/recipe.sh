set +e
mkdir -p trial-out
bun install --frozen-lockfile
export CHROME_PATH="${CHROME_PATH:-$(./node_modules/.bin/browsers install "chrome@$(cat .chrome-version)" --path "$HOME/.cache/doop-chrome" | sed 's/^[^ ]* //' | tail -1)}"
"$CHROME_PATH" --version

export DEMO_API_PORT=4540
export DEMO_WEB_PORT=4440

demarrer() {
  set -a
export DEMO_API_PORT=4540 DEMO_WEB_PORT=4440
node_modules/.bin/tsx scripts/seed-demo.ts > /tmp/dia140-demo.log 2>&1 &
DEMO_PID=$!
for i in $(seq 1 60); do grep -q 'demo ready' /tmp/dia140-demo.log && break; sleep 2; done; tail -1 /tmp/dia140-demo.log

  set +a
}
arreter() { pkill -f seed-demo; sleep 1; pkill -9 -f 'seed-demo|vite|server/index' ; sleep 1; }
cat > trial/1-write-the-script-and-run-it.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-140
cat > .playwright-mcp/DIA-140/check.mts <<'CHECK'
/* Throwaway. What a stroke or a click says: real pages, a real pointer and keys, the real server, and an agent
   at the MCP door. Demo data only. Prints ok or NO for each thing it reads. */
import puppeteer, { type Page } from 'puppeteer-core'

const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const API = `http://localhost:${process.env.DEMO_API_PORT ?? 4410}`
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH, headless: true, args: ['--no-sandbox'] })
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
type Any = Record<string, any>
type Box = { x: number; y: number; width: number; height: number }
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
const call = (page: Page, method: string, url: string, data?: object): Promise<any> =>
  page.evaluate(
    async (m, u, d) => {
      const res = await fetch(u, { method: m, headers: { 'content-type': 'application/json' }, ...(d ? { body: JSON.stringify(d) } : {}) })
      if (!res.ok) throw new Error(`${m} ${u}: ${res.status}`)
      return res.json()
    },
    ...([method, url, data] as [string, string, object]),
  )
async function person(locale: string, width = 1440, height = 900) {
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
const maya = await person('en')
const card = (id: string, title: string, words: string) =>
  `<div id="${id}" style="background:#fff;border-radius:8px;padding:12px;height:76px;box-sizing:border-box"><p style="margin:0 0 6px;font-weight:700">${title}</p><p style="margin:0">${words}</p></div>`
const LANDING = `<body style="margin:0;background:#f7f4ec;font:14px/18px Arial"><main style="padding:20px 24px;height:560px;box-sizing:border-box">
<p id="small" style="margin:0;width:max-content">New: AI tags for every interview</p>
<h1 id="title" style="margin:12px 0;width:380px;font-size:34px;line-height:42px">Every customer interview, searchable by Monday.</h1>
<button id="start" style="height:36px;padding:0 16px;border:0;background:#1f5c43;color:#fff"><span id="label">Start free</span></button>
<div id="board" style="margin-top:20px;width:400px;background:#ece7da;padding:12px;display:flex;flex-direction:column;gap:12px">
${card('one', 'Onboarding call, Priya', 'We almost gave up during setup.')}
${card('two', 'Churn interview, Marco', 'Our analysts live in spreadsheets.')}
${card('three', 'Discovery, Lena', 'I take notes on my phone.')}
</div></main></body>`
const { id } = await call(maya, 'POST', '/api/canvases', { name: 'DIA-140' })
const frame = (name: string, x: number, width: number, html: string) =>
  call(maya, 'POST', `/api/canvases/${id}/frames`, { name, x, y: 0, width, height: 560, html })
const landing = await frame('Landing Hero', 0, 480, LANDING)
await frame('Pricing', 560, 200, '<body style="margin:0;background:#fff;font:14px Arial"><h1 style="margin:24px">Pricing</h1></body>')

/* ---- an agent ---- */
const { key } = await (async () => {
  const made = await call(maya, 'POST', '/api/agent-keys', { name: 'DIA-140 check' })
  return { key: [...JSON.stringify(made).matchAll(/dpk_[\w-]+/g)].map((m) => m[0]).sort((a, b) => b.length - a.length)[0]! }
})()
async function tool(name: string, args: Any): Promise<string[]> {
  const res = await fetch(`${API}/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  })
  return ((await res.json()) as Any).result.content.flatMap((b: Any) => (b.type === 'text' ? [b.text] : []))
}
const comments = async () => (JSON.parse((await tool('get_comments', { canvas_id: id }))[0]!) as Any[]).reverse()

/* ---- the page ---- */
async function open(page: Page) {
  await page.goto(`${WEB}/c/${id}`)
  await page.waitForFunction(() => document.querySelectorAll('[data-frame-surface] iframe').length === 2)
  await wait(1500)
  const all = await Promise.all((await page.$$('[data-frame-surface] iframe')).map(async (el) => ({ el, box: (await el.boundingBox())! })))
  all.sort((a, b) => a.box.x - b.box.x)
  const [first, second] = all as [(typeof all)[0], (typeof all)[0]]
  const doc = (await first.el.contentFrame())!
  const zoom = first.box.width / 480
  const of = async (selector: string, words?: string): Promise<Box> => {
    const b = await doc.evaluate(
      (s, w) => {
        const el = document.querySelector(s)!
        const r = document.createRange()
        r.selectNodeContents(el)
        const at = w ? el.firstChild!.textContent!.indexOf(w) : 0
        if (w) (r.setStart(el.firstChild!, at), r.setEnd(el.firstChild!, at + w.length))
        const { x, y, width, height } = (w ? r : el).getBoundingClientRect()
        return { x, y, width, height }
      },
      selector,
      words,
    )
    return { x: first.box.x + b.x * zoom, y: first.box.y + b.y * zoom, width: b.width * zoom, height: b.height * zoom }
  }
  return { of, pricing: second.box }
}
const at = (b: Box, x: number, y: number): [number, number] => [b.x + b.width * x, b.y + b.height * y]
async function draw(page: Page, points: [number, number][]) {
  await page.mouse.move(...points[0]!)
  await page.mouse.down()
  for (const [x, y] of points.slice(1)) await page.mouse.move(x, y, { steps: 4 })
  await page.mouse.up()
}
const loop = ({ x, y, width, height }: Box) =>
  Array.from({ length: 25 }, (_, i): [number, number] => {
    const a = (i / 24) * 2 * Math.PI
    return [x + width / 2 + (width / 2 + 14) * Math.cos(a), y + height / 2 + (height / 2 + 7) * Math.sin(a)]
  })
const WINDOW = '[data-mark-window]'
const line = (page: Page, where = WINDOW) => () =>
  page.$$eval(`${where} [data-thing-line] > span`, (all) => all.map((el) => el.textContent).join(' | '))
const close = async (page: Page) => (await page.keyboard.press('Escape'), await page.waitForSelector(WINDOW, { hidden: true }), await wait(300))

const { of, pricing } = await open(maya)
const [one, two, three, small, title] = [await of('#one'), await of('#two'), await of('#three'), await of('#small'), await of('#title')]
console.log('\n1. The window: the name, then what the gesture says')
await maya.keyboard.press('m')
for (const [what, points, said] of [
  ['a loop round words', loop(await of('#title', 'by Monday.')), 'Title | “by Monday.”'],
  ['a line through a small line', [at(small, -0.02, 0.5), at(small, 1.02, 0.5)], 'Small line | goes away'],
  ['a card pulled over the first', [at(three, 0.7, 0.5), at(one, 0.8, 0.2)], 'Card | moves to the top'],
  ['a card pulled under the second', [at(one, 0.7, 0.5), at(two, 0.8, 0.8)], 'Card | moves below “Churn interview, Marco…”'],
  ['a line from a button to a page', [at(await of('#start'), 0.5, 0.5), at(pricing, 0.5, 0.4)], 'Start free | opens Pricing'],
] as [string, [number, number][], string][]) {
  await draw(maya, points)
  await check(what, line(maya), said)
  await close(maya)
}
await maya.keyboard.press('c')
await maya.mouse.click(...at(await of('#label'), 0.5, 0.5))
await check('a click on the words of a button', line(maya), 'Start free | button')
await maya.keyboard.type('Bigger')
await maya.keyboard.press('Enter')
await maya.waitForSelector(WINDOW, { hidden: true })
await maya.mouse.click(...at(title, 1.1, 0.5))
await check('a click beside everything', line(maya), 'Landing Hero | the whole page')
await close(maya)

console.log('\n2. What an agent reads: get_comments, then get_review')
const SHOWN = [
  'Title, Landing Hero. Circled “by Monday.”: the comment is about these words',
  'Small line, Landing Hero. Struck: take it away',
  'Card, Landing Hero. A line to the top: move it above everything in the same group',
  'Card, Landing Hero. A line to Card “Churn interview, Marco Our analysts liv…”: move it below that one',
  'Start free (button), Landing Hero. A line to Pricing: it opens that page',
  'Start free (button), Landing Hero. Pointed at: the comment is about it',
]
await check('get_comments, shows', async () => (await comments()).map((c) => c.shows), SHOWN)
const review = async () => (await tool('get_review', { canvas_id: id, include_images: false })) as [string, string]
await check('get_review, the JSON says the same', async () => JSON.parse((await review())[0]).marks.map((m: Any) => m.shows), SHOWN)
await check('get_review, the words', async () => (await review())[1].includes('2 Small line, Landing Hero\n  struck: take it away'), true)
await check('no raw facts in either', async () => /"facts"|"goes"/.test((await review())[0] + JSON.stringify(await comments())), false)
const htmlNow = async () => JSON.parse((await tool('get_frame', { frame_id: landing.id }))[0]!).html as string
await check(
  'what moves is the first target, by its id, and it is the third card',
  async () => {
    const target = (await comments())[2].ink.targets[0]
    return new RegExp(`<div[^>]*id="three"[^>]*data-doop-id="${target.elementId}"`).test(await htmlNow())
  },
  true,
)

console.log('\n3. A pin dragged to another thing')
await maya.keyboard.press('v')
const pin = (words: string) => `[data-comment-pin][aria-label*="${words}"]`
const spot = (await (await maya.waitForSelector(pin('Bigger')))!.boundingBox())!
await maya.mouse.move(...at(spot, 0.5, 0.5))
await maya.mouse.down()
await maya.mouse.move(...at(title, 0.3, 0.3), { steps: 6 })
await maya.mouse.up()
await check('it is about the title now', async () => (await comments())[5].shows, 'Title, Landing Hero. Pointed at: the comment is about it')

console.log('\n4. The list, the thread and the tip, to each in their language')
async function everywhere(page: Page, words: string) {
  await page.mouse.move(400, 880)
  await page.hover(pin(words))
  await check('the tip', () => page.$eval('[data-pin-tip]', (el, w) => el.textContent!.includes(w), words), true)
  await page.click(pin(words))
  await check('the thread', () => page.$eval('[data-comment-popover] li', (el, w) => el.textContent!.includes(w), words), true)
  await page.keyboard.press('Escape')
  await page.click('[data-head-comments]')
  await check('the list', () => page.$$eval('[role=button] .line-clamp-3', (all, w) => all.some((el) => el.textContent === w), words), true)
}
await everywhere(maya, 'Small line, goes away')
const other = await person('pt-BR')
await open(other)
await everywhere(other, 'Texto pequeno, para remover')
await call(maya, 'PATCH', `/api/frames/${landing.id}`, { html: (await htmlNow()).replace('id="small"', 'id="small" data-doop-name="Announcement"') })
await wait(800)
await check('a new name in Layers does not change it', () => maya.$$eval('[data-comment-pin]', (all) => all.some((el) => el.getAttribute('aria-label')!.includes('Small line, goes away'))), true)

console.log('\n5. Facts that lie: the comment is saved without them')
const box = { x: 1, y: 1, width: 9, height: 9 }
const lie = (facts: object) =>
  call(maya, 'POST', `/api/canvases/${id}/marks`, {
    ...{ pageId: 'x', frameId: landing.id, strokes: [{ kind: 'pen', points: [{ x: 5, y: 5 }, { x: 60, y: 6 }] }] },
    pageId: landing.pageId ?? `${id}:page1`,
    targets: [{ frameId: landing.id, kind: 'element', relation: 'crosses', tag: 'p', bbox: box, facts }],
  })
const long = await lie({ does: 'strike', thing: { kind: 'text', name: `Line one\nline two ${'x'.repeat(10_000)}` }, frame: 'Another canvas' })
await check('a name of 10,000 letters with a line break', async () => {
  const facts = long.targets[0].facts
  return [facts.frame, [...facts.thing.name].length <= 80, /\n/.test(facts.thing.name)]
}, ['Landing Hero', true, false])
const bank = await lie({ does: 'open', thing: { kind: 'button' }, to: 'My bank' })
await check('a page that no stroke goes to', async () => bank.targets[0].facts, { does: 'line', thing: { kind: 'button' } })
const odd = await lie({ does: 'explode' })
await check('a deed nobody knows', async () => [typeof odd.id, 'facts' in odd.targets[0]], ['string', false])

await browser.close()
console.log(bad ? `\n${bad} NO` : '\nall right')
process.exit(bad ? 1 : 0)
CHECK
node_modules/.bin/tsx .playwright-mcp/DIA-140/check.mts
FIN_DU_MORCEAU
echo "######## 4. Write the script and run it"
demarrer
( time timeout 1200 bash trial/1-write-the-script-and-run-it.sh ) 2>&1 | tee trial-out/1-write-the-script-and-run-it.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-write-the-script-and-run-it.log
arreter
cat > trial/2-make-the-pictures-again.sh <<'FIN_DU_MORCEAU'
cat > .playwright-mcp/DIA-140/look.mts <<'LOOK'
/* Throwaway. What a stroke and a click say, on the demo's own Landing: pictures, and the words read back.
   SHOW=words|list|all. Demo data only. */
import { readFileSync } from 'node:fs'
import puppeteer, { type Page, type Frame as Doc } from 'puppeteer-core'

const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const OUT = process.env.OUT ?? '.playwright-mcp/DIA-140/'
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
const first = await person('en', 1440)
const app = ((await call(first, 'GET', '/api/canvases')) as Any[]).find((c) => c.name.includes('Web app'))!
const old = (await call(first, 'GET', `/api/canvases/${app.id}`)).frames as Any[]
const { id } = await call(first, 'POST', '/api/canvases', { name: 'Fieldnote' })
const [hero, pricing] = ['Landing', 'Pricing'].map((n) => old.find((f) => f.name.startsWith(n))!)
const html = async (f: Any) => f.html ?? (await call(first, 'GET', `/api/frames/${f.id}`)).html
for (const [name, f, x] of [['Landing Hero', hero, 0], ['Pricing', pricing, 1560]] as const)
  await call(first, 'POST', `/api/canvases/${id}/frames`, { name, x, y: 0, width: 1440, height: 900, html: await html(f) })

async function open(page: Page, canvas = id, frames = 2, own = 1440) {
  await page.goto(`${WEB}/c/${canvas}`)
  await page.waitForFunction((n) => document.querySelectorAll('[data-frame-surface] iframe').length === n, {}, frames)
  await wait(2500)
  return measure(page, frames, own)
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
    const b = await (doc as Doc).evaluate(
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
const loop = ({ x, y, width, height }: Box) =>
  Array.from({ length: 25 }, (_, i) => {
    const a = (i / 24) * 2 * Math.PI
    return [x + width / 2 + (width / 2 + 8) * Math.cos(a), y + height / 2 + (height / 2 + 4) * Math.sin(a)]
  })
const line = ({ x, y, width, height }: Box) => [[x - 2, y + height / 2], [x + width + 2, y + height / 2]]
const WINDOW = '[data-mark-window]'
const read = (page: Page) =>
  page.$$eval(`${WINDOW} [data-thing-line] > span`, (all) =>
    all.map((el) => el.textContent + (el.scrollWidth > el.clientWidth ? ' [cut]' : '')).join(' / '))

const PART = process.env.PART ?? 'desk phone picture'
for (const [locale, width] of PART.includes('desk') ? ([['en', 1440], ['pt-BR', 1440]] as const) : []) {
  const page = await person(locale, width, width === 375 ? 740 : 900)
  const { of, other } = await open(page)
  const cards = [await of('Onboarding call', 2), await of('Churn interview', 2), await of('Discovery', 2)]
  const into = (b: Box, x: number, y: number) => [b.x + b.width * x, b.y + b.height * y]
  const start = await of('Start free')
  const things: [string, number[][]][] = [
    ['loop', loop(await of('by Monday.'))],
    ['strike', line(await of('New · AI tags for every interview'))],
    ['top', [into(cards[2]!, 0.5, 0.5), into(cards[0]!, 0.8, 0.2)]],
    ['below', [into(cards[0]!, 0.5, 0.5), into(cards[1]!, 0.8, 0.9)]],
    ['open', [[start.x + start.width / 2, start.y + start.height / 2], [other.x + other.width * 0.5, other.y + other.height * 0.3]]],
  ]
  if (width === 375) await (await page.waitForSelector('[data-tool="mark"]'))!.click()
  else await page.keyboard.press('m')
  await wait(300)
  for (const [name, points] of things) {
    if (points.some(([x, y]) => x! < 0 || x! > width || y! < 0)) { console.log(`${locale} ${width} ${name}: off the screen`); continue }
    await draw(page, points)
    await page.waitForSelector(WINDOW).catch(() => null)
    await wait(900)
    console.log(`${locale} ${width} ${name}: ${await read(page).catch((e) => String(e).split('\n')[0])}`)
    if (name === 'strike' || name === 'below') await page.screenshot({ path: `${OUT}window-${name}-${width}-${locale}.png` as `${string}.png` })
    await page.keyboard.press('Escape')
    await page.waitForSelector(WINDOW, { hidden: true }).catch(() => console.log('  the window stayed'))
    await wait(1500)
  }
  await page.close()
}

/* a phone: a long name with a long gesture, then the short one that is never cut */
const PHONE = `<body style="margin:0;background:#f7f4ec;font:14px/18px Arial"><main style="padding:24px 20px;height:700px;box-sizing:border-box">
<p style="margin:0 0 20px;width:max-content">New: AI tags</p><div style="display:flex;flex-direction:column;gap:12px;background:#ece7da;padding:12px">
${['Onboarding call with Priya', 'Churn interview with Marco', 'Discovery with Lena'].map((n, i) => `<div ${i ? '' : 'data-doop-name="Card of the interview that everybody reads first"'} style="background:#fff;border-radius:8px;padding:12px;height:76px;box-sizing:border-box"><p style="margin:0 0 6px;font-weight:700">${n}</p><p style="margin:0">Our analysts live in spreadsheets.</p></div>`).join('')}
</div></main></body>`
const small = await call(first, 'POST', '/api/canvases', { name: 'Fieldnote phone' })
await call(first, 'POST', `/api/canvases/${small.id}/frames`, { name: 'Notes', x: 0, y: 0, width: 390, height: 700, html: PHONE })
for (const locale of PART.includes('phone') ? ['en', 'pt-BR'] : []) {
  const page = await person(locale, 375, 740)
  const { of } = await open(page, small.id, 1, 390)
  const top = await of('Onboarding call', 1)
  const next = await of('Churn interview', 1)
  const strike = line(await of('New: AI tags'))
  await (await page.waitForSelector('[data-tool="mark"]'))!.click()
  await wait(300)
  for (const [name, points] of [['long', [[top.x + top.width * 0.5, top.y + top.height * 0.5], [next.x + next.width * 0.8, next.y + next.height * 0.9]]], ['strike', strike]] as const) {
    await draw(page, points as number[][])
    if (!(await page.waitForSelector(WINDOW, { timeout: 4000 }).catch(() => null))) {
      console.log(`${locale} 375 ${name}: no window; saved ${await page.$$eval('[data-comment-pin]', (all) => all.map((el) => el.getAttribute('aria-label')))}`)
      await page.screenshot({ path: `${OUT}no-window-${locale}.png` as `${string}.png` })
      continue
    }
    await wait(900)
    console.log(`${locale} 375 ${name}: ${await read(page)}`)
    await page.screenshot({ path: `${OUT}window-${name}-375-${locale}.png` as `${string}.png` })
    await page.keyboard.press('Escape')
    await wait(1600)
  }
  await page.close()
}

/* the picture of the pull request: the window, and the list beside it */
if (PART.includes('picture')) {
  const own = await call(first, 'POST', '/api/canvases', { name: 'Fieldnote' })
  await call(first, 'POST', `/api/canvases/${own.id}/frames`, { name: 'Landing Hero', x: 0, y: 0, width: 1440, height: 900, html: await html(hero) })
  const page = await person('en', 1440)
  await open(page, own.id, 1)
  /* close enough for a hand to strike a line of 13px */
  const box = (await (await page.$('[data-frame-surface]'))!.boundingBox())!
  await page.mouse.move(box.x + 40, box.y + 60)
  await page.keyboard.down('Control')
  for (let i = 0; i < 2; i++) await page.mouse.wheel({ deltaY: -30 })
  await page.keyboard.up('Control')
  await wait(1200)
  const { of } = await measure(page, 1, 1440)
  await page.keyboard.press('m')
  await wait(300)
  await draw(page, line(await of('New · AI tags for every interview')))
  await page.waitForSelector(WINDOW)
  await wait(900)
  console.log(`window: ${await read(page)}`)
  await page.screenshot({ path: `${OUT}window-small-line-1440-light.png` })
  await page.keyboard.press('Escape')
  await page.waitForSelector(WINDOW, { hidden: true })
  await page.keyboard.press('v')
  await page.click('[data-head-comments]')
  await page.waitForSelector('[role=button] .line-clamp-3')
  await wait(500)
  console.log(`list: ${await page.$$eval('[role=button] .line-clamp-3', (all) => all.map((el) => el.textContent))}`)
  /* the list lies over the window at 1440, as before: two real pictures, side by side */
  const cut = async (x: number, y: number, width: number, height: number, from?: string) =>
    from ? { from, x, y, width, height } : { from: await page.screenshot({ encoding: 'base64' }), x, y, width, height }
  const parts = [
    await cut(350, 80, 720, 420, readFileSync(`${OUT}window-small-line-1440-light.png`, 'base64')),
    await cut(362, 248, 720, 420),
  ]
  const both = await (await browser.createBrowserContext()).newPage()
  await both.setViewport({ width: 1440, height: 420 })
  await both.setContent(
    `<body style="margin:0;display:flex">${parts
      .map((p) => `<div style="width:${p.width}px;height:${p.height}px;background:url(data:image/png;base64,${p.from}) -${p.x}px -${p.y}px"></div>`)
      .join('')}</body>`,
    { waitUntil: 'load' },
  )
  await both.screenshot({ path: `${OUT}window-and-list-1440-light.png` })
}
await browser.close()
LOOK
node_modules/.bin/tsx .playwright-mcp/DIA-140/look.mts
FIN_DU_MORCEAU
echo "######## 5. Make the pictures again"
demarrer
( time timeout 1200 bash trial/2-make-the-pictures-again.sh ) 2>&1 | tee trial-out/2-make-the-pictures-again.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/2-make-the-pictures-again.log
arreter
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
