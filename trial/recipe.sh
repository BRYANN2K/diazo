set +e
mkdir -p trial-out
bun install --frozen-lockfile
export CHROME_PATH=/usr/bin/google-chrome   # yours

export DEMO_API_PORT=4494
export DEMO_WEB_PORT=4394

demarrer() {
  set -a
export DEMO_API_PORT=4494 DEMO_WEB_PORT=4394
node_modules/.bin/tsx scripts/seed-demo.ts > /tmp/dia134-demo.log 2>&1 &
DEMO_PID=$!
for i in $(seq 1 60); do grep -q 'demo ready' /tmp/dia134-demo.log && break; sleep 2; done; tail -1 /tmp/dia134-demo.log

  set +a
}
arreter() { pkill -f seed-demo; sleep 1; pkill -9 -f 'seed-demo|vite|server/index' ; sleep 1; }
cat > trial/1-write-the-script-and-run-it.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-134
cat > .playwright-mcp/DIA-134/check.mts <<'CHECK'
/* Throwaway. The window for two words, read in the running demo with the real pointer and
   keys: each gesture and each door has its own line. It makes a canvas of its own. */
import puppeteer, { type Page } from 'puppeteer-core'

type Any = Record<string, any>
const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH!, headless: true, args: ['--no-sandbox'] })
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
let bad = 0
function is(what: string, got: unknown, wanted: unknown) {
  const ok = JSON.stringify(got) === JSON.stringify(wanted)
  if (!ok) bad++
  console.log(ok ? `ok  ${what}` : `NO  ${what}\n    got    ${JSON.stringify(got)}\n    wanted ${JSON.stringify(wanted)}`)
}
const PASSWORD = 'fieldnote-demo-only'
async function person(email: string, name?: string) {
  const page = await (await browser.createBrowserContext()).newPage()
  page.setDefaultTimeout(10_000)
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
const make = async (name: string) => (await api('POST', '/api/canvases', { name })).body
const [canvas, away] = [await make('Two words'), await make('Elsewhere')]
const url = `/api/canvases/${canvas.id}`
const pageId = canvas.pages[0].id as string
await api('PUT', `${url}/pages`, { pages: [{ ...canvas.pages[0], name: 'First' }, { id: `${canvas.id}:b`, name: 'Second' }], expectedPages: canvas.pages })
const html = '<body style="margin:0"><h1 style="margin:0;height:300px;font:700 40px Arial">Every interview, searchable</h1><p style="margin:0;height:300px;font:20px Arial">Below</p></body>'
const frame = (await api('POST', `${url}/frames`, { name: 'Landing', x: 0, y: 0, width: 800, height: 600, html })).body
await api('PATCH', url, { linkAccess: 'comment' })

const comments = (): Promise<Any[]> =>
  priya.page.evaluate(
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
/** The words on the server, once they are these or after three seconds. */
async function texts(wanted: string[]) {
  let got: string[] = []
  for (let i = 0; i < 15; i++) {
    got = (await comments()).map((c) => c.text as string).sort()
    if (JSON.stringify(got) === JSON.stringify([...wanted].sort())) break
    await wait(200)
  }
  return got
}
/** Start again with no comment. */
async function clean() {
  for (const c of await comments()) await api('DELETE', `/api/comments/${c.id}/mark`)
}

const FIELD = '[data-mark-window] textarea'
const BIN = '[data-mark-window] [data-window-stop="1"]'
/** What one reads in the window, or null without one. */
const read = () =>
  page.evaluate(() => {
    const el = document.querySelector<HTMLElement>('[role="dialog"][data-mark-window]')
    if (!el) return null
    const field = el.querySelector('textarea')!
    const box = el.getBoundingClientRect()
    const foot = [...el.lastElementChild!.children].filter((c) => (c as HTMLElement).offsetWidth && (c as HTMLElement).innerText.trim())
    return {
      words: field.value,
      hint: field.placeholder,
      typing: document.activeElement === field,
      foot: foot.map((c) => (c as HTMLElement).innerText.trim()),
      title: (el.querySelector('[data-thing-line]') as HTMLElement).innerText.replace(/\s+/g, ' ').trim(),
      buttons: [...el.querySelectorAll('button')].map((b) => b.getAttribute('aria-label') ?? b.innerText.trim()),
      box: { x: box.x, y: box.y, right: box.right, bottom: box.bottom },
    }
  })
const tool = () => page.evaluate(() => document.querySelector<HTMLElement>('[data-editor-bar] [data-tool][aria-pressed="true"]')?.dataset.tool)
const notice = () => page.evaluate(() => document.querySelector<HTMLElement>('[data-slot="toast"]')?.innerText.replace(/\s+/g, ' ').trim() ?? null)
const typing = () => page.waitForFunction((el) => document.activeElement === document.querySelector(el), {}, FIELD)
const foot = async (words: string) => {
  await page.waitForFunction((w) => document.querySelector<HTMLElement>('[role="dialog"][data-mark-window]')?.innerText.includes(w), {}, words).catch(() => {})
  return (await read())?.foot ?? null
}

async function open(at = canvas.id as string) {
  await page.goto(`${WEB}/c/${at}`)
  await page.waitForSelector('[data-editor-bar]')
  if (at !== canvas.id) return
  await page.waitForSelector('[data-frame-surface] iframe')
  await wait(900)
}
const spotOf = async (fx: number, fy: number) => {
  const b = (await (await page.waitForSelector('[data-frame-surface]'))!.boundingBox())!
  return { x: b.x + b.width * fx, y: b.y + b.height * fy }
}
async function use(name: 'mark' | 'comment' | 'select') {
  if ((await tool()) !== name) await page.keyboard.press({ mark: 'm', comment: 'c', select: 'v' }[name] as 'm')
  await wait(150)
}
async function draw(fx: number, fy: number) {
  const at = await spotOf(fx, fy)
  await page.mouse.move(at.x, at.y)
  await page.mouse.down()
  for (let i = 1; i <= 8; i++) await page.mouse.move(at.x + 8 * i, at.y + 6 * Math.sin(i))
  await page.mouse.up()
}
async function begin(kind: string, fx: number, fy: number) {
  await use(kind === 'stroke' ? 'mark' : 'comment')
  if (kind === 'stroke') await draw(fx, fy)
  else {
    const at = await spotOf(fx, fy)
    await page.mouse.click(at.x, at.y)
  }
  await typing()
}
/** A free place of the canvas between the two columns, away from the window. */
const elsewhere = () =>
  page.evaluate(() => {
    const stage = document.querySelector('.stage')!
    const window = document.querySelector('[data-mark-window]')?.getBoundingClientRect()
    for (let y = 110; y < 780; y += 30)
      for (let x = 1100; x > 310; x -= 30) {
        const far = !window || x < window.left - 20 || x > window.right + 20 || y < window.top - 20 || y > window.bottom + 20
        const on = document.elementFromPoint(x, y)
        if (far && on && stage.contains(on) && !on.closest('button, a, [data-comment-ui], [data-ink-ui], [data-frame-name]')) return { x, y }
      }
    throw new Error('no free place on the canvas')
  })
async function home() {
  await page.click('[data-canvas-title] [aria-haspopup="menu"], [data-column-head] [aria-haspopup="menu"]')
  await (await page.waitForSelector('::-p-xpath(//*[@role="menuitem"][contains(., "Go to files")])'))!.click()
}
let failing: 'no' | 'silent' = 'no'
await page.setRequestInterception(true)
page.on('request', (r) => {
  const save = r.method() !== 'GET' && /\/(comments|marks|mark)$/.test(new URL(r.url()).pathname)
  if (save && failing === 'silent') void r.abort('connectionrefused')
  else void r.continue()
})

try {
  console.log('\n1. The window')
  await open()
  for (const kind of ['stroke', 'click']) {
    await begin(kind, 0.2, 0.2)
    const w = (await read())!
    is(`${kind}: names the thing and its frame, one field, a bin and no other button`, [w.title, w.hint, w.buttons], ['Every interview, searchable in Landing', 'Two words, or @ to ask an agent', [kind === 'stroke' ? 'Delete this drawing' : 'Delete this comment']])
    const at = await spotOf(0.2, 0.2)
    is(`${kind}: whole between the column and the head, beside the thing`, w.box.x > 292 && w.box.right < 1440 && w.box.y > 48 && w.box.bottom < 840 && w.box.x > at.x + (kind === 'stroke' ? 64 : 12), true)
    await page.keyboard.press('Escape')
  }
  const toolbar = async (label: string) => {
    await use('select')
    const at = await spotOf(0.1, 0.1)
    for (let i = 0; i < 3 && !(await page.$(`::-p-xpath(//*[@data-comment-ui]//button[contains(., "${label}")])`)); i++) (await page.mouse.click(at.x, at.y), await wait(500))
    await (await page.waitForSelector(`::-p-xpath(//*[@data-comment-ui]//button[contains(., "${label}")])`))!.click()
    await typing()
    return (await read())!.words
  }
  is('Comment over an element opens it, empty', await toolbar('Comment'), '')
  await page.keyboard.press('Escape')
  is('Ask AI opens it with the name of the agent', await toolbar('Ask AI'), '@Diazo ')
  is('its foot says who picks it up', (await read())!.foot, ['Diazo will pick this up'])
  await page.keyboard.press('Escape')
  await clean()

  console.log('\n2. Saved, by the server')
  await open()
  await begin('click', 0.3, 0.7)
  is('a click alone is not saved', (await read())!.foot, [])
  await page.keyboard.type('Too long')
  is('not said at the last key', (await read())!.foot, [])
  is('said a second later', await foot('Saved'), ['Saved'])
  is('and the server has it', await texts(['Too long']), ['Too long'])
  await page.keyboard.type('!')
  is('goes at the next key', (await read())!.foot, [])
  await page.keyboard.press('Enter')
  is('the last key is saved when it closes', await texts(['Too long!']), ['Too long!'])
  await clean()

  console.log('\n3. Closing')
  await open()
  let n = 0
  const kept: string[] = []
  for (const kind of ['stroke', 'click'])
    for (const [way, close] of Object.entries({
      Enter: () => page.keyboard.press('Enter'),
      Esc: () => page.keyboard.press('Escape'),
      'a click elsewhere': async () => {
        /* with Comment, that click begins the next comment: its window goes with Escape */
        const id = await page.$eval('[data-mark-window]', (el) => el.getAttribute('data-mark-window'))
        const at = await elsewhere()
        await page.mouse.click(at.x, at.y)
        if (kind === 'click') {
          await page.waitForFunction((id) => (document.querySelector('[data-mark-window]')?.getAttribute('data-mark-window') ?? id) !== id, {}, id)
          await typing()
          await page.keyboard.press('Escape')
        }
      },
      'a click in the right column': () => page.click('[data-right-column] [role="tab"][aria-selected="true"]'),
    }))
      for (const words of ['', `${kind} ${way}`]) {
        await begin(kind, 0.1 + 0.05 * (n % 12), n < 6 ? 0.2 : 0.7)
        n++
        await page.keyboard.type(words)
        await close()
        await wait(150)
        if (words || kind === 'stroke') kept.push(words)
        is(`${kind}, ${way}, ${words ? 'words' : 'no word'}: closed, the tool stays, the comment is ${words || kind === 'stroke' ? 'kept' : 'not there'}`, [await read(), await tool(), await texts(kept)], [null, kind === 'stroke' ? 'mark' : 'comment', [...kept].sort()])
      }
  await page.keyboard.press('Escape')
  is('Esc once more puts the tool away', await tool(), 'select')
  await clean()

  console.log('\n4. Keys')
  await open()
  await begin('click', 0.3, 0.3)
  await page.keyboard.type('m')
  await page.keyboard.down('Shift')
  await page.keyboard.press('Enter')
  await page.keyboard.up('Shift')
  await page.keyboard.type('v')
  is('the keys of the tools are letters, Shift+Enter a line', [(await read())!.words, await tool()], ['m\nv', 'comment'])
  await page.keyboard.press('Tab')
  is('Tab reaches the bin', await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Delete this comment')
  await page.keyboard.press('Tab')
  is('and comes back to the field', (await read())!.typing, true)
  await page.keyboard.press('Escape')
  is('after it, the keyboard is the canvas’s', await page.evaluate(() => document.activeElement?.tagName), 'BODY')
  await clean()

  console.log('\n5. The bin and Undo')
  for (const kind of ['stroke', 'click']) {
    await open()
    await begin(kind, 0.3, 0.3)
    await page.keyboard.type('Keep me')
    await foot('Saved')
    const [before] = await comments()
    await page.click(BIN)
    is(`${kind}: gone from the server`, await texts([]), [])
    is(`${kind}: the notice`, await notice(), kind === 'stroke' ? 'Drawing deleted. Undo' : 'Comment deleted. Undo')
    await page.keyboard.press('Tab')
    await page.keyboard.press('Enter')
    await texts(['Keep me'])
    is(`${kind}: Undo by the keyboard brings the same one back`, (await comments())[0], before)
    await clean()
  }

  console.log('\n6. When the server does not answer')
  await open()
  await begin('stroke', 0.2, 0.3)
  failing = 'silent'
  await page.keyboard.type('Kept here')
  is('it says so, with Try again', await foot('Not saved'), ['Not saved', 'Try again'])
  await page.keyboard.press('Escape')
  await draw(0.2, 0.8)
  is('it stays, and nothing else is drawn', [(await read())?.words, await page.$$eval('[data-ink] path', (all) => all.length)], ['Kept here', 1])
  await home()
  const stay = await page.waitForSelector('::-p-xpath(//*[@role="alertdialog"]//button[.="Stay"])').catch(() => null)
  is('Home asks first', !!stay, true)
  await stay?.click()
  await page.waitForSelector('[role="alertdialog"]', { hidden: true })
  failing = 'no'
  await (await page.$('[data-mark-window] [data-window-stop="2"]'))?.click()
  is('it is saved once it can', await foot('Saved'), ['Saved'])
  is('once', await texts(['Kept here']), ['Kept here'])
  await page.keyboard.type(' and')
  const [mine] = await comments()
  await priya.api('POST', `/api/comments/${mine!.id}/replies`, { text: 'Agreed' })
  is('somebody answers meanwhile: it says why', await foot('Not saved'), ['Not saved. Somebody has answered, so this stays as it is.'])
  await page.click(BIN)
  is('the bin gives up the rest', await texts(['Kept here', 'Agreed']), ['Agreed', 'Kept here'])

  console.log('\n7. Leaving 200 ms after the last key')
  const ways: Record<string, () => Promise<unknown>> = {
    'another page': () => page.click('[title="Second"]'),
    'another canvas': () => page.goto(`${WEB}/c/${away.id}`),
    Home: home,
    Back: () => page.evaluate(() => history.back()),
    'a reload': () => page.reload(),
    'another site': () => page.goto('about:blank'),
  }
  const all = ['Agreed', 'Kept here']
  for (const [way, leave] of Object.entries(ways)) {
    await open(away.id)
    await open()
    await begin('click', 0.1 + 0.09 * Object.keys(ways).indexOf(way), 0.85)
    await page.keyboard.type(`by ${way}`)
    await wait(200)
    await leave()
    all.push(`by ${way}`)
    is(way, await texts(all), [...all].sort())
  }

  console.log('\n8. One’s own words, later')
  await open()
  await use('select')
  await (await page.waitForSelector('[title*="by Back"]'))!.click()
  await (await page.waitForSelector('[data-own-words]'))!.click()
  await typing()
  is('the window opens on them', (await read())!.words, 'by Back')
  await page.keyboard.type(' again')
  await page.keyboard.press('Enter')
  is('changed', (await texts([...all.filter((w) => w !== 'by Back'), 'by Back again'])).includes('by Back again'), true)
  const reply = (await comments()).find((c) => c.text === 'by Home')!
  await priya.api('POST', `/api/comments/${reply.id}/replies`, { text: 'Seen' })
  await wait(400)
  await (await page.waitForSelector('[title*="by Home"]'))!.click()
  await wait(500)
  is('once somebody answered, only read', await page.$('[data-own-words]'), null)

  console.log('\n9. On a phone, the same window')
  for (const width of [900, 390]) {
    await page.setViewport({ width, height: 844 })
    await open()
    for (const kind of ['stroke', 'click']) {
      await begin(kind, 0.4, kind === 'stroke' ? 0.12 : 0.62)
      const { box } = (await read())!
      is(`${kind} at ${width}px: whole on the screen`, box.x >= 0 && box.right <= width && box.y >= 0 && box.bottom <= 844, true)
      await page.click(BIN)
      await wait(300)
    }
  }
  is('no comment was made on the page for nothing', (await comments()).every((c) => c.pageId === pageId || c.frameId === frame.id), true)
  console.log(bad ? `\n${bad} NOT right` : '\nall right')
} catch (err) {
  /* what it looked like */
  await page.screenshot({ path: '/tmp/dia134-check.png' })
  bad++
  console.log(`NO  it stopped: ${String(err)}`)
} finally {
  await browser.close()
  process.exitCode = bad ? 1 : 0
}
CHECK
node_modules/.bin/tsx .playwright-mcp/DIA-134/check.mts
FIN_DU_MORCEAU
echo "######## 4. Write the script and run it"
demarrer
( time timeout 1200 bash trial/1-write-the-script-and-run-it.sh ) 2>&1 | tee trial-out/1-write-the-script-and-run-it.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-write-the-script-and-run-it.log
arreter
cat > trial/2-the-pictures.sh <<'FIN_DU_MORCEAU'
cat > .playwright-mcp/DIA-134/shots.mts <<'SHOTS'
/* Throwaway. The four pictures of the pull request, on the demo. */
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
  await page.waitForSelector('[data-mark-window] textarea:focus')
}
const shot = async (name: string) => {
  await wait(3500)
  await page.screenshot({ path: `${OUT}${name}.png` as `${string}.png` })
}
/** Words as a hand types them, saved. */
async function say(words: string) {
  await page.keyboard.type(words, { delay: 15 })
  await page.waitForFunction(() => document.querySelector('[data-mark-window] [role="status"]')?.textContent?.trim() === 'Saved')
}
let down = false
await page.setRequestInterception(true)
page.on('request', (request) => {
  const isSave = request.method() !== 'GET' && /\/(comments|marks|mark)$/.test(new URL(request.url()).pathname)
  if (down && isSave) void request.abort('connectionrefused')
  else void request.continue()
})
try {
  for (const theme of ['light', 'dark']) {
    await open(theme, 'Landing')
    await loop('Watch a 2-minute tour', 14)
    await page.mouse.move(700, 120)
    await say('quieter, just a link')
    await shot(`stroke-${theme}-1440`)
    /* the bin, so that the next one starts on a clean page */
    await page.click('[data-mark-window] [data-window-stop="1"]')
    await wait(800)
  }
  await open('light', 'Landing')
  await page.keyboard.press('Escape')
  await page.keyboard.press('c')
  const on = await boxOf('Every customer')
  await page.mouse.click(on.x + on.width / 2, on.y + on.height / 2)
  await page.waitForSelector('[data-mark-window] textarea:focus')
  await say('Can we say it in fewer words?')
  await shot('click-light-1440')
  await page.click('[data-mark-window] [data-window-stop="1"]')
  await wait(800)
  await open('light', 'Landing')
  await loop('Watch a 2-minute tour', 14)
  await page.mouse.move(700, 120)
  await say('quieter')
  down = true
  await page.keyboard.type(', just a link')
  await page.waitForFunction(() => document.querySelector('[data-mark-window]')?.textContent?.includes('Not saved'))
  await shot('not-saved-light-1440')
} finally {
  await browser.close()
}
SHOTS
node_modules/.bin/tsx .playwright-mcp/DIA-134/shots.mts
FIN_DU_MORCEAU
echo "######## 5. The pictures"
demarrer
( time timeout 1200 bash trial/2-the-pictures.sh ) 2>&1 | tee trial-out/2-the-pictures.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/2-the-pictures.log
arreter
cat > trial/3-the-page-from-before-and-what-does-not-c.sh <<'FIN_DU_MORCEAU'
rm -rf /tmp/dia134-base && mkdir -p /tmp/dia134-base
git archive $(git merge-base HEAD origin/feat/dia-133-tell-once 2>/dev/null || echo 9af73ca9) | tar -x -C /tmp/dia134-base
ln -s "$PWD/node_modules" /tmp/dia134-base/node_modules
cat > .playwright-mcp/DIA-134/old-page.mts <<'OLD'
/* Throwaway. The app as it was before this branch against the server of this branch, then the
   same screens at 900 and 390px in both. BASE is a folder with the code from before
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
const BASE = process.env.BASE ?? '/tmp/dia-134/base'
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

const work = mkdtempSync(path.join(tmpdir(), 'dia134-'))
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

/* repainting only a part of a tile leaves the soft edge of a round shape a little different from one load to the next */
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--disable-partial-raster'] })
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
  await call('POST', '/api/auth/sign-up/email', { email: `${name.toLowerCase()}@dia134.test`, password: 'password12345', name })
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

  /* 1. the page from before, open while the server is the new one */
  const { page } = ann
  await page.goto(`${origin}/c/${canvas.id}`)
  await page.waitForSelector('[data-frame-surface] iframe')
  await wait(800)
  const at = (await (await page.$('[data-frame-surface]'))!.boundingBox())!
  is('it is the page from before', await page.evaluate(() => !document.querySelector('[data-mark-window]')), true)
  await page.keyboard.press('m')
  await page.mouse.move(at.x + 60, at.y + 120)
  await page.mouse.down()
  for (let i = 1; i <= 8; i++) await page.mouse.move(at.x + 60 + 12 * i, at.y + 120 + (i % 2) * 6)
  await page.mouse.up()
  await page.waitForSelector('[data-mark-note-open] textarea')
  await page.keyboard.type('From before')
  await page.keyboard.press('Enter')
  await until(async () => (await texts()).includes('From before'))
  is('old page: a stroke and its words are saved', await texts(), ['From before'])
  const [drawing] = await comments()
  await page.keyboard.press('v')
  await page.keyboard.press('c')
  await page.mouse.click(at.x + at.width / 2, at.y + at.height * 0.8)
  await page.waitForSelector('textarea[placeholder^="Leave a comment"]')
  await page.keyboard.type('A click from before')
  await page.keyboard.down('Control')
  await page.keyboard.press('Enter')
  await page.keyboard.up('Control')
  await until(async () => (await texts()).length === 2)
  is('old page: a click is posted once', (await texts()).sort(), ['A click from before', 'From before'])
  const count = () => page.$eval('[data-head-comments]', (el) => el.textContent)
  /* a page of now, beside it */
  const half = (await ben.call('POST', `/api/canvases/${canvas.id}/comments`, { id: 'half-said-1', pageId, x: 40, y: 400, text: 'Half a sent', done: false })).body
  await until(async () => (await count()) === '3')
  is('old page: sees a comment of a page of now while it is written', await count(), '3')
  await ben.call('DELETE', `/api/comments/${half.id}/mark`)
  await until(async () => (await count()) === '2')
  is('old page: sees it go with the bin', await count(), '2')
  await ben.call('POST', `/api/comments/${half.id}/restore`, {})
  await until(async () => (await count()) === '3')
  is('old page: sees it come back with Undo', await count(), '3')
  await ben.call('PATCH', `/api/comments/${half.id}/mark`, { done: true })
  is('old page: its words of 12,000 letters are kept whole', (await ann.call('POST', `/api/frames/${frame.id}/comments`, { selector: 'h1', snippet: '', text: 'a'.repeat(12_000) })).body.text.length, 12_000)
  const long = await ann.call('PATCH', `/api/comments/${drawing!.id}/mark`, { note: 'a'.repeat(3_000) })
  is('old page: a note of 3,000 letters, cut at 2,000 before, is whole', [long.status, long.body.text.length], [200, 3_000])
  await ann.call('PATCH', `/api/comments/${drawing!.id}/mark`, { note: 'From before' })

  /* 2. the same screens, before and after */
  await ben.call('POST', `/api/canvases/${canvas.id}/marks`, { pageId, frameId: frame.id, strokes: [{ kind: 'pen', points: [{ x: 380, y: 200 }, { x: 480, y: 220 }] }] })
  const theirs = (await comments()).find((c) => c.ink && c.from === 'Ben')!
  const shots = async () => {
    const all: Record<string, string> = {}
    for (const width of [900, 390]) {
      const view = await ann.page.browserContext().newPage()
      view.setDefaultTimeout(10_000)
      await view.setViewport({ width, height: 844 })
      const open = async (query = '') => {
        await view.goto(`${origin}/c/${canvas.id}${query}`)
        await view.waitForSelector('[data-frame-surface] iframe')
        await wait(2500)
        /* the cursor of a field blinks by the clock */
        await view.addStyleTag({ content: '* { caret-color: transparent !important }' })
      }
      /* once two pictures in a row are the same: nothing is being painted any more */
      const take = async (name: string) => {
        await wait(700)
        let last = ''
        for (let i = 0; i < 20; i++) {
          const now = await view.screenshot({ encoding: 'base64' })
          if (now === last) break
          last = now
          await wait(300)
        }
        all[`${name}, ${width}px`] = last
      }
      await open()
      await take('the canvas at rest')
      await view.keyboard.press('m')
      await take('the pen')
      await view.keyboard.press('v')
      await view.keyboard.press('c')
      await take('the Comment tool')
      await open(`?comment=${theirs.id}`)
      await take('the note of somebody else')
      await open(`?comment=${half.id}`)
      await take('a thread')
      await view.close()
    }
    return all
  }
  const before = await shots()
  await front.close()
  front = await serve(dist.new)
  const after = await shots()
  /* the second set is of the new page: one stroke there opens the new window */
  await page.goto(`${origin}/c/${canvas.id}`)
  await page.waitForSelector('[data-frame-surface] iframe')
  await wait(800)
  await page.keyboard.press('m')
  await page.mouse.move(at.x + 60, at.y + 220)
  await page.mouse.down()
  for (let i = 1; i <= 8; i++) await page.mouse.move(at.x + 60 + 12 * i, at.y + 220 + (i % 2) * 6)
  await page.mouse.up()
  is('the second set is of the page of now', !!(await page.waitForSelector('[data-mark-window] textarea').catch(() => null)), true)
  for (const name of Object.keys(before)) {
    const { count: off, where } = await ben.page.evaluate(
      async (a, b, width) => {
        const read = async (png: string) => {
          const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob())
          const on = new OffscreenCanvas(image.width, image.height).getContext('2d')!
          on.drawImage(image, 0, 0)
          return on.getImageData(0, 0, image.width, image.height).data
        }
        const [one, two] = [await read(a), await read(b)]
        let count = one.length === two.length ? 0 : -1
        const where: string[] = []
        for (let i = 0; i < one.length; i++)
          if (Math.abs(one[i]! - two[i]!) > 3) {
            count++
            const pixel = i >> 2
            if (where.length < 8) where.push(`${pixel % width},${Math.floor(pixel / width)} ${'rgba'[i & 3]}: ${one[i]} then ${two[i]}`)
          }
        return { count, where }
      },
      before[name]!,
      after[name]!,
      Number(/(\d+)px$/.exec(name)![1]),
    )
    is(`the same pixels before and after: ${name}`, off, 0)
    if (off) console.log(`    where: ${where.join('; ')}`)
    if (off) {
      /* both pictures stay beside this script */
      const { writeFileSync } = await import('node:fs')
      const file = path.join(path.dirname(fileURLToPath(import.meta.url)), `differs ${name}`.replaceAll(/[ ,]+/g, '-'))
      writeFileSync(`${file}-before.png`, before[name]!, 'base64')
      writeFileSync(`${file}-after.png`, after[name]!, 'base64')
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
BASE=/tmp/dia134-base node_modules/.bin/tsx .playwright-mcp/DIA-134/old-page.mts
FIN_DU_MORCEAU
echo "######## 6. The page from before, and what does not change on a phone"
demarrer
( time timeout 1200 bash trial/3-the-page-from-before-and-what-does-not-c.sh ) 2>&1 | tee trial-out/3-the-page-from-before-and-what-does-not-c.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/3-the-page-from-before-and-what-does-not-c.log
arreter
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
