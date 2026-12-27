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
export RESIDENT_TASK_LIMIT=5 # free tasks for a person with no model: a server gives none by itself
node_modules/.bin/tsx scripts/seed-demo.ts > /tmp/dia131-check.log 2>&1 &
DEMO_PID=$!
for i in $(seq 1 60); do grep -q 'demo ready' /tmp/dia131-check.log && break; sleep 2; done; tail -1 /tmp/dia131-check.log

  set +a
}
arreter() { pkill -f seed-demo; sleep 1; pkill -9 -f 'seed-demo|vite|server/index' ; sleep 1; }
cat > trial/1-write-the-script-and-run-it.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-131
cat > .playwright-mcp/DIA-131/check.mts <<'CHECK'
/* Throwaway. Drawing on the demo: real pages, the real pointer and keys, the real
   server. Two people. Demo data only. */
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
  const ok = JSON.stringify(got) === JSON.stringify(wanted)
  if (!ok) bad++
  console.log(ok ? 'ok ' : 'NO ', what, ok ? '' : `\n     wanted ${JSON.stringify(wanted)}\n     got    ${JSON.stringify(got)}`)
}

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
const priya = await person(`priya-${Date.now()}@fieldnote.example`, 'Priya Raman')
const canvas = (await maya.api('POST', '/api/canvases', { name: 'Drawing check' })).body
const first = canvas.pages[0].id as string
await maya.api('PUT', `/api/canvases/${canvas.id}/pages`, { pages: [{ id: first, name: 'First' }, { id: 'second', name: 'Second' }], expectedPages: canvas.pages })
const html = '<body style="margin:0"><h1 style="margin:0;height:300px;font-size:56px">Notes that write themselves</h1></body>'
const frame = (await maya.api('POST', `/api/canvases/${canvas.id}/frames`, { name: 'Landing Hero', x: 0, y: 0, width: 600, height: 300, html })).body
await maya.api('PATCH', `/api/canvases/${canvas.id}`, { linkAccess: 'comment' })

/** The canvas as the server gives it to somebody who opens it now. */
const state = (of = maya, id: string = canvas.id): Promise<Any> =>
  of.page.evaluate(
    (id) =>
      new Promise<Any>((done) => {
        const ws = new WebSocket(`${location.origin.replace('http', 'ws')}/ws`)
        ws.onopen = () => ws.send(JSON.stringify({ type: 'join', canvasId: id, clientId: `check-${Math.random()}`, name: 'check', kind: 'user' }))
        ws.onmessage = (e) => {
          const said = JSON.parse(e.data)
          if (said.type !== 'init') return
          ws.close()
          done(said)
        }
      }),
    id,
  )
const comments = async (): Promise<Any[]> => (await state()).comments
const count = async () => (await comments()).length
const used = async () => (await maya.api('GET', '/api/agent-allowance')).body.used
const status = async () => (await state()).canvas.frames[0].approval?.statusId ?? 'draft'

const MARK = '[data-tool="mark"]'
const NOTE = '[data-mark-note-open]'
async function open(page: Page, width = 1440, height = 900, id: string = canvas.id) {
  await page.setViewport({ width, height })
  await page.goto(`${WEB}/c/${id}`)
  await page.waitForSelector('[data-frame-surface] iframe')
  await wait(1200)
}
async function pen(page: Page) {
  await page.keyboard.press('m')
  await page.waitForSelector(`${MARK}[aria-pressed="true"]`)
}
/** A wave over the frame, `at` of its height down. */
async function stroke(page: Page, at: number, lift = true) {
  const box = (await (await page.$('[data-frame-surface]'))!.boundingBox())!
  const [x, y] = [box.x + box.width * 0.1, box.y + box.height * at]
  await page.mouse.move(x, y)
  await page.mouse.down()
  for (let i = 1; i <= 8; i++) await page.mouse.move(x + (box.width * 0.4 * i) / 8, y + 5 * Math.sin(i))
  if (lift) await page.mouse.up()
}
const text = (page: Page, selector: string) => page.$eval(selector, (el) => el.textContent)
const colours = (page: Page) => page.$$eval('[data-ink] g', (all) => [...new Set(all.map((el) => getComputedStyle(el).stroke))].sort())
const clear = async () => {
  for (const c of await comments()) if (!c.parentId) await maya.api('DELETE', `/api/comments/${c.id}/mark`)
}

try {
  const spent = await used()
  console.log('\n1. the stroke')
  await open(maya.page)
  await open(priya.page)
  await pen(maya.page)
  await stroke(maya.page, 0.3)
  await stroke(maya.page, 0.4)
  await maya.page.waitForSelector(NOTE)
  await check('two strokes are one open comment, with no review, intent, words or agent', async () => (await comments()).map((c) => [c.ink.strokes.length, c.text, c.reviewId ?? null, c.intent ?? null, c.forAgent ?? null, c.pageId === first]), [[2, '', null, null, null, true]])
  await check('Priya sees it counted at once', () => text(priya.page, '[data-head-comments]'), '1')
  await check('the activity says drew on “Landing Hero”', async () => (await state()).activity[0].message, 'drew on “Landing Hero”')
  await check('the first thing under it has an id, and the frame did not change since', async () => { const s = await state(); const [c] = s.comments; return [s.canvas.frames[0].html.includes(`data-doop-id="${c.targets[0].elementId}"`), s.canvas.frames[0].updatedAt === c.ink.frameVersion, s.canvas.frames[0].approval ?? null] }, [true, true, null])
  /* the Comments list, as Priya reads it */
  const listed = () => priya.page.$$eval('[role=button] .line-clamp-3', (all) => all.map((el) => el.textContent))
  const LIST = '[data-right-column] [data-ask-view="comments"]'
  if (!(await priya.page.$(LIST))) await priya.page.click('[data-head-comments]')
  await priya.page.waitForSelector(LIST, { visible: true })
  await check('with no words, the list has the name of the thing under the ink', async () => (await listed()).map((words) => words?.includes('Notes that write themselves')), [true])
  await maya.page.keyboard.type('Too long')
  await maya.page.keyboard.press('Enter')
  await check('its words are saved', async () => (await comments())[0]!.text, 'Too long')
  await check('and the list has them', listed, ['Too long'])
  const under = (await (await maya.page.$('[data-frame-surface]'))!.boundingBox())!
  await maya.page.mouse.move(under.x + 100, under.y + under.height + 60)
  await maya.page.mouse.down()
  for (let i = 1; i <= 8; i++) await maya.page.mouse.move(under.x + 100 + 15 * i, under.y + under.height + 60 + 5 * Math.sin(i))
  await maya.page.mouse.up()
  await check('on the empty canvas there is no thing: the list says Drawing', async () => (await listed()).sort(), ['Drawing', 'Too long'])
  await priya.page.click('[data-head-comments]')
  await priya.page.waitForSelector(LIST, { hidden: true })

  console.log('\n2. leaving at once')
  const other = (await maya.api('POST', '/api/canvases', { name: 'Another board' })).body
  const ways: [string, () => Promise<unknown>][] = [
    ['another canvas', async () => { await wait(100); await maya.page.evaluate((id) => { history.pushState({}, '', `/c/${id}`); dispatchEvent(new PopStateEvent('popstate')) }, other.id); await check('   the other canvas is open', async () => maya.page.$$eval('[data-frame-surface]', (all) => all.length), 0) }],
    ['another page', () => maya.page.click('[title="Second"]')],
    ['another tool', () => maya.page.keyboard.press('v')],
    ['Home', async () => { await maya.page.click('[aria-haspopup="menu"]'); await (await maya.page.waitForSelector('::-p-xpath(//*[@role="menuitem"][contains(., "Go to files")])'))!.click() }],
    ['a tab that closes', () => maya.page.goto(`${WEB}/favicon.svg`)],
  ]
  for (const [name, leave] of ways) {
    if (!maya.page.url().startsWith(WEB)) await maya.page.goto(WEB)
    await clear()
    await open(maya.page)
    await pen(maya.page)
    await stroke(maya.page, 0.5)
    await leave()
    await wait(1700)
    await maya.page.goto(WEB)
    await check(`${name}: one comment, on the page where it was drawn`, async () => (await comments()).map((c) => [c.pageId === first, c.ink.frameId === frame.id]), [[true, true]])
  }

  console.log('\n3. Escape, and the old keys')
  await clear()
  await open(maya.page)
  await pen(maya.page)
  for (const key of ['1', '2', '3'] as const) await maya.page.keyboard.press(key)
  await stroke(maya.page, 0.3)
  await stroke(maya.page, 0.4, false)
  await maya.page.keyboard.press('Escape')
  await maya.page.mouse.up()
  await check('Escape drops the stroke under the pen and saves the one before', async () => (await comments()).map((c) => c.ink.strokes.length), [1])
  await maya.page.keyboard.press('Escape')
  await check('a second Escape leaves the tool', () => maya.page.$eval('[data-editor-bar] [data-tool][aria-pressed="true"]', (el) => (el as HTMLElement).dataset.tool), 'select')

  await clear()
  await open(maya.page)
  await pen(maya.page)
  const box = (await (await maya.page.$('[data-frame-surface]'))!.boundingBox())!
  for (let i = 0; i < 41; i++) {
    await maya.page.mouse.move(box.x + 40 + i * 3, box.y + 60)
    await maya.page.mouse.down()
    await maya.page.mouse.move(box.x + 60 + i * 3, box.y + 90)
    await maya.page.mouse.move(box.x + 45 + i * 3, box.y + 95)
    await maya.page.mouse.up()
  }
  await check('41 strokes in a row: forty in one comment, then one in another', async () => (await comments()).map((c) => c.ink.strokes.length).sort((a, b) => a - b), [1, 40])

  console.log('\n   two fingers')
  await clear()
  await open(maya.page)
  await pen(maya.page)
  const before = (await (await maya.page.$('[data-frame-surface]'))!.boundingBox())!
  await stroke(maya.page, 0.3)
  const [fx, fy] = [before.x + before.width * 0.4, before.y + before.height * 0.7]
  const one = await maya.page.touchscreen.touchStart(fx, fy)
  for (let i = 1; i <= 4; i++) await one.move(fx - 10 * i, fy)
  const inkShown = () => maya.page.$$eval('[data-ink] path', (all) => all.length)
  await check('one finger draws a second stroke', inkShown, 2)
  const two = await maya.page.touchscreen.touchStart(fx + 40, fy)
  for (let i = 1; i <= 6; i++) { await one.move(fx - 40 - 12 * i, fy); await two.move(fx + 40 + 12 * i, fy) }
  await one.end()
  await two.end()
  await wait(1700)
  await check('another finger drops it and saves the stroke before', async () => [(await comments()).map((c) => c.ink.strokes.length), await inkShown()], [[1], 1])
  await check('and the page has zoomed', async () => (await (await maya.page.$('[data-frame-surface]'))!.boundingBox())!.width > before.width * 1.5, true)
  await clear()
  await open(maya.page)
  await pen(maya.page)
  await stroke(maya.page, 0.3)
  await check('(a drawing for what follows)', count, 1)
  await maya.page.keyboard.press('Escape')

  console.log('\n4. who may, and colours')
  await pen(maya.page)
  await pen(priya.page)
  await stroke(priya.page, 0.8)
  await check('Priya can draw too', count, 2)
  await check('yellow is yours and pink is the other’s, for each', async () => [await colours(maya.page), await colours(priya.page)], [['rgb(243, 196, 212)', 'rgb(255, 255, 45)'], ['rgb(243, 196, 212)', 'rgb(255, 255, 45)']])
  const mine = (await comments()).find((c) => c.from.startsWith('Maya'))!
  await check('Priya may not delete what Maya drew', async () => { const r = await priya.api('DELETE', `/api/comments/${mine.id}/mark`); return [r.status, r.body.error] }, [403, 'Only the person who drew this can change or delete it.'])
  await maya.api('PATCH', `/api/canvases/${canvas.id}`, { linkAccess: 'view' })
  await check('who can only look cannot draw', async () => (await priya.api('POST', `/api/canvases/${canvas.id}/marks`, { pageId: first, strokes: [{ kind: 'pen', points: [{ x: 1, y: 1 }] }] })).status, 403)
  await open(priya.page)
  await priya.page.keyboard.press('m')
  await check('nor has the tool', async () => (await priya.page.$$(MARK)).length, 0)
  await maya.api('PATCH', `/api/canvases/${canvas.id}`, { linkAccess: 'comment' })
  await priya.api('POST', `/api/comments/${mine.id}/replies`, { text: 'Agreed' })
  await check('once Priya answered, Maya may not either', async () => { const r = await maya.api('DELETE', `/api/comments/${mine.id}/mark`); return [r.status, r.body.error] }, [409, 'Somebody has answered, so this drawing stays as it is.'])

  console.log('\n5. the status')
  await check('drawing and writing left it alone', status, 'draft')
  const { updatedAt } = (await state()).canvas.frames[0]
  await maya.api('PUT', `/api/frames/${frame.id}/approval`, { statusId: 'changes', expectedUpdatedAt: updatedAt })
  const threads = (await comments()).filter((c) => !c.parentId)
  await maya.api('POST', `/api/comments/${threads[0]!.id}/resolve`)
  await check('one solved, one open: Changes requested', status, 'changes')
  await maya.api('POST', `/api/comments/${threads[1]!.id}/resolve`)
  await check('the last one solved: Ready for review', async () => (await state()).canvas.frames[0].approval.category, 'review')

  console.log('\n6. a tab from before')
  await check('Send says to reload', async () => { const r = await maya.api('POST', `/api/canvases/${canvas.id}/reviews/r/send`, {}); return [r.status, r.body.error] }, [409, 'Reload the page. What you draw is saved at once.'])
  await check('a colour is still taken, and not kept', async () => { const r = await maya.api('POST', `/api/canvases/${canvas.id}/marks`, { pageId: first, color: 'red', strokes: [{ kind: 'pen', points: [{ x: 1, y: 1 }, { x: 50, y: 50 }] }] }); return [r.status, r.body.ink?.color ?? null] }, [200, null])
  await check('nothing was spent on an agent', used, spent)

  console.log('\n   words that name a role')
  /* Priya has no model of their own: the request spends one of their free tasks. The
     demo gives some only when it is started with RESIDENT_TASK_LIMIT=5 */
  const own = (await priya.api('POST', '/api/canvases', { name: 'Priya asks' })).body
  await priya.api('POST', `/api/canvases/${own.id}/frames`, { name: 'Landing Hero', x: 0, y: 0, width: 600, height: 300, html })
  const priyaUsed = async () => (await priya.api('GET', '/api/agent-allowance')).body.used
  const had = await priyaUsed()
  await open(priya.page, 1440, 900, own.id)
  await pen(priya.page)
  await stroke(priya.page, 0.4)
  await priya.page.waitForSelector(NOTE)
  await check('the stroke alone asks nobody', async () => [(await state(priya, own.id)).comments.map((c: Any) => c.forAgent ?? null), (await priyaUsed()) - had], [[null], 0])
  await priya.page.keyboard.type('@ux tighten the title')
  const saved = priya.page.waitForResponse((res) => res.request().method() === 'PATCH' && res.url().endsWith('/mark'))
  await priya.page.click('::-p-xpath(//*[@data-mark-note-open]//button[normalize-space()="Save"])')
  const asked = (await (await saved).json()) as Any
  await check('typed after, @ux gives it the request', async () => [asked.text, asked.forAgent, asked.targetAgent], ['@ux tighten the title', true, 'UX Lead'])
  await check('and spends one task', async () => (await priyaUsed()) - had, 1)
  const again = await priya.api('PATCH', `/api/comments/${asked.id}/mark`, { note: '@ux tighten the title' })
  await wait(500)
  console.log('   the same words again:', again.status, again.body.error ?? 'taken')
  await check('the same words again: still one task', async () => (await priyaUsed()) - had, 1)

  console.log('\n7. the bar, at each width')
  for (const width of [1440, 901, 900, 390]) {
    await open(maya.page, width, 844)
    await pen(maya.page)
    await check(`${width}px: the tools, Mark pressed${width > 900 ? ', and its line' : ', no line'}`, async () => [await maya.page.$$eval('[data-editor-bar] [data-tool]', (all) => all.length), await maya.page.$$eval('[data-editor-bar] [aria-pressed="true"]', (all) => all.map((el) => (el as HTMLElement).dataset.tool)), await text(maya.page, '[data-tool-how]').catch(() => null), (await maya.page.$$('[data-review-panel], [data-send-review], [data-review-chip]')).length], [width > 900 ? 9 : 8, ['mark'], width > 900 ? 'Draw on the page. It is saved as a comment.' : null, 0])
  }
} finally {
  await browser.close()
}
console.log(bad ? `\n${bad} NOT right` : '\nall right')
process.exit(bad ? 1 : 0)
CHECK
node_modules/.bin/tsx .playwright-mcp/DIA-131/check.mts
FIN_DU_MORCEAU
echo "######## 4. Write the script and run it"
demarrer
( time timeout 1200 bash trial/1-write-the-script-and-run-it.sh ) 2>&1 | tee trial-out/1-write-the-script-and-run-it.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-write-the-script-and-run-it.log
arreter
cat > trial/2-the-pictures.sh <<'FIN_DU_MORCEAU'
cat > .playwright-mcp/DIA-131/shots.mts <<'SHOTS'
/* Throwaway. The two pictures of the pull request, on the demo. */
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
const priya = await person(`priya-${Date.now()}@fieldnote.example`, 'Priya Raman')
const OUT = fileURLToPath(new URL('./', import.meta.url))
const canvas = (await maya.api('GET', '/api/canvases')).body.find((c: Any) => c.name.startsWith('Fieldnote — Web'))
await maya.api('PATCH', `/api/canvases/${canvas.id}`, { linkAccess: 'comment' })
try {
  const open = async (page: Page) => {
    await page.goto(`${WEB}/c/${canvas.id}`)
    await page.waitForSelector('[data-frame-surface] iframe')
    await wait(1800)
    /* the notice of the demo is not ours */
    const x = await page.$('::-p-xpath(//button[.//text()[contains(., "Memory suggestion")] or contains(., "Memory suggestion")]/following::button[1])')
    await x?.click()
    await page.keyboard.press('m')
    await wait(400)
  }
  await open(maya.page)
  await wait(500)
  await maya.page.screenshot({ path: `${OUT}pen-1440.png` as `${string}.png` })

  /* one frame, big enough to read */
  const zoom = async (page: Page) => {
    await page.keyboard.press('v')
    const name = (await page.waitForSelector('[data-frame-name]'))!
    await name.click()
    await page.keyboard.down('Shift')
    await page.keyboard.press('Digit2')
    await page.keyboard.up('Shift')
    await wait(900)
    await page.keyboard.press('Escape')
    await page.keyboard.press('m')
    await wait(500)
  }
  /** A loop round part of the frame, in tenths of it. */
  const loop = async (page: Page, x: number, y: number, w: number, h: number) => {
    const box = (await (await page.$('[data-frame-surface]'))!.boundingBox())!
    const at = (k: number) => [box.x + box.width * (x + w / 2 - (w / 2) * Math.cos(k)), box.y + box.height * (y + h / 2 - (h / 2) * Math.sin(k))] as const
    await page.mouse.move(...at(0))
    await page.mouse.down()
    for (let i = 1; i <= 40; i++) await page.mouse.move(...at((i / 40) * 2 * Math.PI * 1.03))
    await page.mouse.up()
    await page.waitForSelector('[data-mark-note-open] textarea')
  }
  await open(priya.page)
  await zoom(priya.page)
  await loop(priya.page, 0.53, 0.16, 0.42, 0.2)
  await priya.page.keyboard.press('Escape')
  await wait(500)
  await zoom(maya.page)
  await loop(maya.page, 0.04, 0.2, 0.3, 0.27)
  await maya.page.keyboard.press('Escape')
  await priya.page.mouse.move(1300, 800)
  await maya.page.mouse.move(720, 700)
  /* the name of who just changed a frame shows for 1.2 s, then goes */
  await wait(2500)
  await maya.page.waitForFunction(() => !document.querySelector('[data-frame-flash]'), { timeout: 5000 })
  await maya.page.screenshot({ path: `${OUT}ink-1440.png` as `${string}.png` })
} finally {
  await browser.close()
}
SHOTS
node_modules/.bin/tsx .playwright-mcp/DIA-131/shots.mts
FIN_DU_MORCEAU
echo "######## 5. The pictures"
demarrer
( time timeout 1200 bash trial/2-the-pictures.sh ) 2>&1 | tee trial-out/2-the-pictures.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/2-the-pictures.log
arreter
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
