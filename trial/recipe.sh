set +e
mkdir -p trial-out
bun install --frozen-lockfile
export CHROME_PATH="${CHROME_PATH:-$(./node_modules/.bin/browsers install "chrome@$(cat .chrome-version)" --path "$HOME/.cache/doop-chrome" | sed 's/^[^ ]* //' | tail -1)}"
"$CHROME_PATH" --version


demarrer() {
  set -a
kill $DEMO_PID; sleep 3
node_modules/.bin/tsx scripts/seed-demo.ts > /tmp/dia143-shots.log 2>&1 &
DEMO_PID=$!
for i in $(seq 1 60); do grep -q 'demo ready' /tmp/dia143-shots.log && break; sleep 2; done; tail -1 /tmp/dia143-shots.log

  set +a
}
arreter() { pkill -f seed-demo; sleep 1; pkill -9 -f 'seed-demo|vite|server/index' ; sleep 1; }
cat > trial/1-every-gesture-and-door.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-143
cat > .playwright-mcp/DIA-143/lib.mts <<'SCRIPT'
/* Throwaway: what the two scripts share. Demo data only. */
import { existsSync } from 'node:fs'
import puppeteer, { type Page } from 'puppeteer-core'

export const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const CHROME = process.env.CHROME_PATH
if (!CHROME || !existsSync(CHROME)) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
export const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
export type Any = Record<string, any>
export const pause = (ms: number) => new Promise((done) => setTimeout(done, ms))
let bad = 0
/** Read until it is what it should be, for eight seconds at most. */
export async function check(what: string, read: () => Promise<unknown>, wanted: unknown) {
  const until = Date.now() + 8000
  let got: unknown
  do {
    got = await read().catch((error) => String(error).split('\n')[0])
    if (JSON.stringify(got) === JSON.stringify(wanted)) break
    await pause(100)
  } while (Date.now() < until)
  const right = JSON.stringify(got) === JSON.stringify(wanted)
  if (!right) bad++
  console.log(`${right ? 'ok ' : 'NO '} ${what}: ${JSON.stringify(got)}${right ? '' : `, not ${JSON.stringify(wanted)}`}`)
}
export async function end() {
  console.log(bad ? `${bad} wrong` : 'all right')
  await browser.close()
  process.exit(bad ? 1 : 0)
}
export const call = (page: Page, method: string, url: string, data?: object): Promise<Any> =>
  page.evaluate(
    async (m, u, d) => {
      const body = d ? { body: JSON.stringify(d) } : {}
      const res = await fetch(u, { method: m, headers: { 'content-type': 'application/json' }, ...body })
      if (!res.ok) throw new Error(`${m} ${u}: ${res.status}`)
      return res.json().catch(() => ({}))
    },
    method,
    url,
    data,
  )
const PASSWORD = 'fieldnote-demo-only'
/** A browser of its own. `join` makes an account. */
export async function person(who?: { email: string; join?: string }, size = { width: 1440, height: 900 }): Promise<Page> {
  const page = await (await browser.createBrowserContext()).newPage()
  page.setDefaultTimeout(10_000)
  /* the first page of a fresh demo is compiled as it loads */
  page.setDefaultNavigationTimeout(90_000)
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.setViewport(size)
  await page.goto(WEB)
  await page.evaluate(() => {
    localStorage.setItem('doop-locale', 'en')
    localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  })
  if (who?.join) await call(page, 'POST', '/api/auth/sign-up/email', { name: who.join, email: who.email, password: PASSWORD })
  else if (who) await call(page, 'POST', '/api/auth/sign-in/email', { email: who.email, password: PASSWORD })
  return page
}
export async function open(page: Page, path: string) {
  await page.goto(`${WEB}/c/${path}`)
  await page.waitForSelector('[data-editor-bar]')
  await page.waitForSelector('[data-frame-surface]')
}
export const MAYA = { email: 'maya@fieldnote.example' }
const HERO = `<body style="margin:0;font-family:Georgia,serif;background:#f6f1e7;color:#26221b"><main style="padding:72px 64px">
<h1 data-doop-id="title1" style="font-size:64px;line-height:1.05;margin:0 0 24px;font-weight:400">Plan the winter garden</h1>
<p data-doop-id="intro1" style="font-size:20px;line-height:1.6;max-width:520px;margin:0 0 32px">Sow, cover, wait. A calm list of what to do each week, from the first frost to the first leaf.</p>
<button data-doop-id="start1" style="font:inherit;font-size:18px;padding:14px 28px;border:0;border-radius:4px;background:#2f4a36;color:#fff">Start planning</button></main></body>`
/** A canvas of its own: a frame, a comment nobody answered, one that Noé answered, one solved with two answers. */
export async function garden(maya: Page, noe: Page) {
  const { id, pages } = await call(maya, 'POST', '/api/canvases', { name: 'Winter garden' })
  await call(maya, 'PATCH', `/api/canvases/${id}`, { linkAccess: 'comment' })
  const frame = await call(maya, 'POST', `/api/canvases/${id}/frames`, { name: 'Landing Hero', html: HERO, x: 0, y: 0, width: 820, height: 520 })
  /* as somebody does it: Mark, a click on the thing, the words, Enter */
  const on = async (who: Page, text: string, x: number, y: number, words: string) => {
    if (!who.url().includes(id)) await open(who, id)
    await who.keyboard.press('m')
    const box = await (await who.waitForSelector('[data-frame-surface]'))!.boundingBox()
    await who.mouse.click(box!.x + (x / 820) * box!.width, box!.y + (y / 520) * box!.height)
    await who.waitForSelector('[data-mark-window]')
    await who.keyboard.type(words)
    await who.keyboard.press('Enter')
    await who.keyboard.press('v')
    for (let i = 0; i < 80; i++) {
      const made = (await kept(who, id)).find((c) => c.text === words)
      if (made) return made
      await pause(100)
    }
    throw new Error(`the comment on ${text} never reached the server`)
  }
  const answer = (who: Page, root: string, text: string) => call(who, 'POST', `/api/comments/${root}/replies`, { text })
  const solved = await on(noe, 'the button', 150, 388, 'Darker green, it is lost on the paper')
  await answer(maya, solved.id, 'Like the leaf in the logo?')
  await answer(noe, solved.id, 'Yes, that one')
  await call(noe, 'POST', `/api/comments/${solved.id}/resolve`)
  const alone = await on(maya, 'the title', 420, 110, 'Softer, and on two lines')
  const answered = await on(maya, 'the words', 330, 178, 'One sentence is enough here')
  await answer(noe, answered.id, 'I would keep the frost, it says when')
  return { id: id as string, page: pages[0].id as string, frame: frame.id as string, alone, answered, solved }
}
/** The comments of a canvas, as the server has them. */
export const kept = async (page: Page, id: string): Promise<Any[]> =>
  page.evaluate(
    (id) =>
      new Promise((done) => {
        const room = new WebSocket(`${location.origin.replace('http', 'ws')}/ws`)
        const me = { type: 'join', canvasId: id, clientId: `look-${Math.random()}`, name: 'look', kind: 'user' }
        room.onopen = () => room.send(JSON.stringify(me))
        room.onmessage = ({ data }) => {
          const told = JSON.parse(data)
          if (told.type === 'init') (done(told.comments), room.close())
        }
      }),
    id,
  ) as Promise<Any[]>
SCRIPT
cat > .playwright-mcp/DIA-143/check.mts <<'SCRIPT'
/* Throwaway. The list of the comments on the demo: real pages, real keys, the real server. */
import type { Page } from 'puppeteer-core'
import { call, check, end, garden, kept, MAYA, open, person } from './lib.mts'

const maya = await person(MAYA)
const noe = await person({ email: `noe-${Date.now()}@fieldnote.example`, join: 'Noé' })
const on = await garden(maya, noe)
const LIST = '[data-ask-view="comments"]'
const line = (id: string) => `[data-comment-row="${id}"]`
const part = (id: string, what: string) => `[data-thread-row]:has(${line(id)}) ${what}`
const text = (page: Page, selector: string) => async () => page.$eval(selector, (el) => (el as HTMLElement).innerText.replace(/\s+/g, ' ').replace(/just now|\d+s ago|\d+ min ago|\d+m ago/, 'AGE').trim())
const there = (page: Page, selector: string) => async () => !!(await page.$(selector))
const tabs = (page: Page) => async () => page.$$eval(`${LIST} [role="tab"]`, (all) => all.map((el) => el.textContent))
const tab = (page: Page, state: string) => page.locator(`[data-comments-tab="${state}"]`).click()
const button = (id: string, words: string) => part(id, `::-p-xpath(.//button[.="${words}"])`)
const of = async (id: string) => (await kept(maya, on.id)).find((c) => c.id === id)
const menu = (page: Page) => async () => page.$$eval('[data-comment-menu] [role="menuitem"]', (all) => all.map((el) => (el as HTMLElement).innerText.split('\n')[0]))
const row = (words: string) => `[data-comment-menu] ::-p-xpath(.//*[@role="menuitem"][starts-with(., "${words}")])`

await open(maya, on.id)
await open(noe, on.id)
await maya.click('[data-head-comments]')
await check('1. the two tabs count', tabs(maya), ['Open 2', 'Solved 1'])
await check('2. a line: who, when, the words, the thing and its frame', text(maya, line(on.alone.id)), 'M Maya Lindqvist AGE Softer, and on two lines Title , Landing Hero')
await check('2. the thing, then its frame', async () => maya.$eval(`${line(on.alone.id)} [data-row-thing]`, (el) => el.textContent), 'Title, Landing Hero')
await check('3. no field without an answer', there(maya, part(on.alone.id, 'textarea')), false)
await check('3. the answer, under it', async () => (await text(maya, part(on.answered.id, '[data-row-answer]'))()).endsWith('I would keep the frost, it says when'), true)
await maya.locator(line(on.alone.id)).click()
await check('4. a click opens its thread', there(maya, '[data-comment-popover]'), true)
await maya.keyboard.press('Escape')

/* typed words stay, and solving by somebody else does not take them */
const field = part(on.answered.id, 'textarea')
await maya.locator(field).click()
await maya.keyboard.type('Then keep it')
await maya.click('[data-column-close]')
await check('5. the list is closed', there(maya, LIST), false)
await maya.click('[data-head-comments]')
await check('5. the words are there again', () => maya.$eval(field, (el) => (el as HTMLTextAreaElement).value), 'Then keep it')
await call(noe, 'POST', `/api/comments/${on.answered.id}/resolve`)
await check('6. solved by somebody else, the line stays', tabs(maya), ['Open 2', 'Solved 1'])
await check('6. and says who', text(maya, part(on.answered.id, '[data-row-solved]')), 'Solved by Noé')
await maya.locator(button(on.answered.id, 'Open again')).click()
await check('6. Open again, from there', async () => (await of(on.answered.id))?.resolvedAt ?? null, null)
await maya.focus(field)
await maya.keyboard.press('Enter')
await maya.keyboard.press('Enter')
await check('7. Enter twice sends once', async () => (await kept(maya, on.id)).filter((c) => c.text === 'Then keep it').length, 1)

/* the menu, on a line and on a pin */
for (const [where, does] of [
  ['a line', () => maya.click(line(on.alone.id), { button: 'right' })],
  ['a pin', () => maya.click('[data-comment-pin][aria-label*="Softer"]', { button: 'right' })],
] as const) {
  await does()
  await check(`8. the menu of ${where}`, menu(maya), ['Open', 'Copy the link', 'Solve'])
  await maya.keyboard.press('Escape')
  await check('8. Esc closes it alone', there(maya, '[data-comment-menu]'), false)
}

/* a Solve that does not go through */
await maya.setRequestInterception(true)
let isDown = true
maya.on('request', (request) => void (isDown && request.url().endsWith('/resolve') ? request.respond({ status: 500, body: '{}' }) : request.continue()))
await maya.locator(button(on.answered.id, 'Solve')).click()
await check('9. it says so beside the button', there(maya, part(on.answered.id, '[role="alert"]')), true)
await check('9. and the comment is open', async () => (await of(on.answered.id))?.resolvedAt ?? null, null)
isDown = false
await maya.locator(button(on.answered.id, 'Solve')).click()
await check('9. the next press solves it', async () => (await of(on.answered.id))?.resolvedBy, 'Maya Lindqvist')
await check('9. it is in the other tab', tabs(maya), ['Open 1', 'Solved 2'])

/* the solved ones */
await tab(maya, 'resolved')
await check('10. where, who, when', text(maya, `${line(on.solved.id)} [data-row-solved]`), 'Landing Hero, solved by Noé AGE')
await maya.focus(line(on.solved.id))
await maya.keyboard.press('Enter')
await check('10. Enter unfolds the answers', () => maya.$$eval(part(on.solved.id, 'li p'), (all) => all.map((el) => el.textContent)), ['Like the leaf in the logo?', 'Yes, that one'])
await maya.locator(part(on.solved.id, '[data-go-to-it]')).click()
await check('10. Go to it opens nothing', there(maya, '[data-comment-popover]'), false)
await maya.click(line(on.solved.id), { button: 'right' })
await check('10. its menu', menu(maya), ['Open again', 'Go to it', 'Copy the link'])
await maya.locator(row('Open again')).click()
await check('10. it is open again', async () => (await of(on.solved.id))?.resolvedAt ?? null, null)

/* a pin that one drags */
const pin = await (await maya.waitForSelector('[data-comment-pin][aria-label*="Softer"]'))!.boundingBox()
await maya.mouse.move(pin!.x + 12, pin!.y + 12)
await maya.mouse.down()
await maya.mouse.move(pin!.x + 40, pin!.y + 60, { steps: 5 })
await check('11. what the hand does', text(maya, '[data-pin-line]'), 'Let go to move it. Esc puts it back.')
await maya.keyboard.press('Escape')
await maya.mouse.up()
await check('11. Esc puts it back', async () => (await of(on.alone.id))?.x, on.alone.x)

/* a large drawing: all of it, never closer */
const points = Array.from({ length: 12 }, (_, i) => ({ x: 1000 + i * 260, y: i % 2 ? 1700 : 800 }))
const drawn = await call(maya, 'POST', `/api/canvases/${on.id}/marks`, { pageId: on.page, strokes: [{ kind: 'pen', points }] })
await open(maya, `${on.id}?comment=${drawn.id}`)
await check('12. a link shows the whole drawing', () =>
  maya.$eval('[data-ink] path', (el) => {
    const { left, right, top, bottom } = el.getBoundingClientRect()
    return left >= 0 && top >= 48 && right <= innerWidth - 320 && bottom <= innerHeight
  }), true)

/* an empty list, and who can only look */
const empty = await call(maya, 'POST', '/api/canvases', { name: 'Nothing yet' })
await call(maya, 'POST', `/api/canvases/${empty.id}/frames`, { name: 'Hero', html: '<h1>Hi</h1>', x: 0, y: 0, width: 400, height: 300 })
await call(maya, 'PATCH', `/api/canvases/${empty.id}`, { linkAccess: 'view' })
await open(maya, empty.id)
await maya.click('[data-head-comments]')
await check('13. an empty list', text(maya, '[data-comments-empty]'), 'No comments yet Press M, then click a thing or draw on it. Add a comment')
await maya.locator('[data-add-comment]').click()
await check('13. its button takes Mark', there(maya, '[data-tool="mark"][aria-pressed="true"]'), true)
await open(noe, empty.id)
await noe.click('[data-head-comments]')
await check('14. who can only look reads the title alone', text(noe, '[data-comments-empty]'), 'No comments yet')
await end()
SCRIPT
node_modules/.bin/tsx .playwright-mcp/DIA-143/check.mts
FIN_DU_MORCEAU
echo "######## 4. Every gesture and door"
demarrer
( time timeout 1200 bash trial/1-every-gesture-and-door.sh ) 2>&1 | tee trial-out/1-every-gesture-and-door.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-every-gesture-and-door.log
arreter
cat > trial/2-the-three-pictures-again-on-a-fresh-demo.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-143
cat > .playwright-mcp/DIA-143/shots.mts <<'SCRIPT'
/* Throwaway. The three pictures, at 1440, on a fresh demo: shots.mts <folder> */
import { end, garden, MAYA, open, pause, person } from './lib.mts'

const folder = process.argv[2] ?? '.'
const maya = await person(MAYA)
const noe = await person({ email: `noe-${Date.now()}@fieldnote.example`, join: 'Noé' })
const on = await garden(maya, noe)
await maya.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 })
const line = `[data-comment-row="${on.solved.id}"]`
for (const [name, theme, isSolved] of [['open-1440-light', 'light', false], ['open-1440-dark', 'dark', false], ['solved-1440-light', 'light', true]] as const) {
  await maya.evaluate((theme) => localStorage.setItem('doop-theme', theme), theme)
  await open(maya, on.id)
  await maya.click('[data-head-comments]')
  if (isSolved) {
    await maya.locator('[data-comments-tab="resolved"]').click()
    await maya.locator(line).click()
    await maya.waitForSelector('[data-row-unfolded]')
  } else await maya.waitForSelector('[data-row-reply]')
  await maya.mouse.move(330, 600)
  await pause(1500)
  await maya.screenshot({ path: `${folder}/${name}.png` as `${string}.png` })
  console.log(`ok  ${name}: ${await maya.evaluate(() => document.documentElement.classList.contains('dark'))}`)
}
await end()
SCRIPT
node_modules/.bin/tsx .playwright-mcp/DIA-143/shots.mts .playwright-mcp/DIA-143
FIN_DU_MORCEAU
echo "######## 5. The three pictures again, on a fresh demo"
demarrer
( time timeout 1200 bash trial/2-the-three-pictures-again-on-a-fresh-demo.sh ) 2>&1 | tee trial-out/2-the-three-pictures-again-on-a-fresh-demo.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/2-the-three-pictures-again-on-a-fresh-demo.log
arreter
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
