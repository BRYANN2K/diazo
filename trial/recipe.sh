set +e
mkdir -p trial-out
bun install --frozen-lockfile
export CHROME_PATH="${CHROME_PATH:-$(./node_modules/.bin/browsers install "chrome@$(cat .chrome-version)" --path "$HOME/.cache/doop-chrome" | sed 's/^[^ ]* //' | tail -1)}"
"$CHROME_PATH" --version

export DEMO_API_PORT=4592
export DEMO_WEB_PORT=4492

demarrer() {
  set -a
export DEMO_API_PORT=4592 DEMO_WEB_PORT=4492
node_modules/.bin/tsx scripts/seed-demo.ts > /tmp/dia153-demo.log 2>&1 &
DEMO_PID=$!
for i in $(seq 1 60); do grep -q 'demo ready' /tmp/dia153-demo.log && break; sleep 2; done; tail -1 /tmp/dia153-demo.log

  set +a
}
arreter() { pkill -f seed-demo; sleep 1; pkill -9 -f 'seed-demo|vite|server/index' ; sleep 1; }
cat > trial/1-write-the-script-and-run-it.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-153
cat > .playwright-mcp/DIA-153/check.mts <<'CHECK'
/* Throwaway. Mark on a phone, on the demo: real pages with a touch screen, real fingers, the real server.
   The keyboard and the microphone are stand-ins, since no headless browser has them: the page is given a
   `visualViewport` that this script shrinks, and a speech recognition that says what the script says.
   It reads the screen and the server, never the name of a class. Demo data only. */
import { existsSync } from 'node:fs'
import puppeteer, { type Page } from 'puppeteer-core'

const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const CHROME = process.env.CHROME_PATH
if (!CHROME || !existsSync(CHROME)) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
type Any = Record<string, any>
type At = { x: number; y: number }
let bad = 0

/** Read until it is what it should be, for eight seconds at most. */
async function check(what: string, read: () => Promise<unknown>, wanted: unknown) {
  const until = Date.now() + 8000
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
    async (method, url, data) => {
      const res = await fetch(url, {
        method,
        headers: { 'content-type': 'application/json' },
        ...(data ? { body: JSON.stringify(data) } : {}),
      })
      if (!res.ok) throw new Error(`${method} ${url}: ${res.status} ${(await res.text()).slice(0, 200)}`)
      return res.json()
    },
    method,
    url,
    data,
  )

/* ---- people ---- */
const PASSWORD = 'fieldnote-demo-only'
type Who = { email: string; name?: string }
/** Somebody in a browser of their own, on a phone unless said otherwise. */
async function person(who: Who, { width = 390, height = 844, locale = 'en', ear = true } = {}) {
  const page = await (await browser.createBrowserContext()).newPage()
  page.setDefaultTimeout(20_000)
  await page.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await page.evaluateOnNewDocument(
    (locale, ear) => {
      localStorage.setItem('doop-locale', locale)
      localStorage.setItem('doop:onboarding', '{"dismissed":true}')
      /* the keyboard: what it covers is taken off the height that is seen */
      let covered = 0
      const seen = Object.assign(new EventTarget(), { offsetTop: 0, offsetLeft: 0, scale: 1 })
      Object.defineProperties(seen, {
        height: { get: () => window.innerHeight - covered },
        width: { get: () => window.innerWidth },
      })
      Object.defineProperty(window, 'visualViewport', { configurable: true, get: () => seen })
      /* a frame that does not answer: what it says is kept from the app */
      const held: MessageEvent[] = []
      let holding = false
      window.addEventListener('message', (e) => {
        if (!holding || !e.source || e.source === window) return
        held.push(e)
        e.stopImmediatePropagation()
      })
      class Ear {
        onresult: ((e: unknown) => void) | null = null
        onend: (() => void) | null = null
        onerror = null
        start() {
          Object.assign(window, { listening: this, last: this })
        }
        stop() {
          Object.assign(window, { listening: null })
          this.onend?.()
        }
        abort() {
          Object.assign(window, { listening: null })
        }
      }
      const speech = ear ? Ear : undefined
      for (const name of ['SpeechRecognition', 'webkitSpeechRecognition'])
        Object.defineProperty(window, name, { configurable: true, value: speech })
      Object.assign(window, {
        keyboard(px: number) {
          covered = px
          seen.dispatchEvent(new Event('resize'))
        },
        hold: () => (holding = true),
        answer() {
          holding = false
          for (const e of held.splice(0))
            window.dispatchEvent(new MessageEvent('message', { data: e.data, source: e.source, origin: e.origin }))
        },
      })
    },
    locale,
    ear,
  )
  await page.setViewport({ width, height, hasTouch: width <= 900, isMobile: width <= 900 })
  await page.goto(WEB)
  const { email, name } = who
  await call(page, 'POST', name ? '/api/auth/sign-up/email' : '/api/auth/sign-in/email', {
    email,
    password: PASSWORD,
    ...(name ? { name } : {}),
  })
  return page
}
const MAYA = { email: 'maya@fieldnote.example' }

/* ---- a canvas of four frames: a phone keeps three of them alive ---- */
const NAMES = ['One', 'Two', 'Three', 'Four']
const spotOf = (name: string) => {
  const i = NAMES.indexOf(name)
  return { x: (i % 2) * 320, y: Math.floor(i / 2) * 320 }
}
const PLACED = 'style="position:absolute;margin:0;left:90px;top:120px;width:120px;height:60px"'
const HTML = `<body style="margin:0;background:#fff;font:16px/20px Arial"><button data-doop-id="buybt1" ${PLACED}>Buy</button></body>`
async function board(maker: Page, name: string) {
  const { id } = await call(maker, 'POST', '/api/canvases', { name })
  const frames: Record<string, string> = {}
  for (const frame of NAMES)
    frames[frame] = (
      await call(maker, 'POST', `/api/canvases/${id}/frames`, {
        name: frame,
        html: HTML,
        width: 300,
        height: 300,
        ...spotOf(frame),
      })
    ).id
  await call(maker, 'PATCH', `/api/canvases/${id}`, { linkAccess: 'comment' })
  return { id: id as string, frames }
}
/** The comments as somebody who joins now is told them, without the answers. */
const comments = (page: Page, canvasId: string): Promise<Any[]> =>
  page.evaluate(
    (canvasId) =>
      new Promise<Any[]>((resolve) => {
        const ws = new WebSocket(`ws://${location.host}/ws`)
        ws.onopen = () => ws.send(JSON.stringify({ type: 'join', canvasId, clientId: 'check', name: 'c', kind: 'user' }))
        ws.onmessage = (e) => {
          const msg = JSON.parse(e.data)
          if (msg.type !== 'init') return
          ws.close()
          resolve(msg.comments.filter((c: Any) => !c.parentId).sort((a: Any, b: Any) => a.at - b.at))
        }
      }),
    canvasId,
  )

/* ---- what one reads ---- */
const HEAD = '[data-phone-head]'
const FOOT = '[data-phone-foot]'
const HINT = '[data-phone-hint]'
const WINDOW = `${FOOT} [data-mark-window]`
const FIELD = `${WINDOW} textarea`
const THREAD = `${FOOT} [data-comment-popover]`
const text = (page: Page, selector: string) => () =>
  page.$$eval(selector, (all) => (all[0] as HTMLElement | undefined)?.innerText.replace(/\s*\n\s*/g, ' / ') ?? null)
const shows = (page: Page, selector: string) => () =>
  page.$$eval(selector, (all) => all.some((el) => el.checkVisibility({ visibilityProperty: true })))
const box = (page: Page, selector: string) =>
  page.$eval(selector, (el) => {
    const { x, y, width, height, bottom } = el.getBoundingClientRect()
    return { x, y, width, height, bottom }
  })
const view = (page: Page) =>
  page.evaluate(() => {
    const world = document.querySelector<HTMLElement>('.world')!
    const stage = document.querySelector('.stage')!.getBoundingClientRect()
    const css = parseFloat(getComputedStyle(world).zoom) || 1
    const m = new DOMMatrix(getComputedStyle(world).transform)
    const zoom = Number(world.style.getPropertyValue('--zoom'))
    return { x: stage.left + m.e * css, y: stage.top + m.f * css, zoom }
  })
async function still(page: Page) {
  let last = ''
  for (let i = 0; i < 80; i++) {
    const now = JSON.stringify(await view(page))
    if (now === last) return
    last = now
    await wait(150)
  }
}
/** The button of a frame, where it is on the screen now. */
async function buy(page: Page, name: string): Promise<At> {
  await still(page)
  const { x, y, zoom } = await view(page)
  return { x: x + (spotOf(name).x + 150) * zoom, y: y + (spotOf(name).y + 150) * zoom }
}
const picture = (page: Page) =>
  page.evaluate(
    (names) => names.find((name) => !document.querySelector(`[data-frame-surface] iframe[title="${name}"]`))!,
    NAMES,
  )
const threeAlive = (page: Page) =>
  page.waitForFunction(() => document.querySelectorAll('[data-frame-surface] iframe').length === 3)
/** Buttons, the zoom and the cards, outside the head, the foot, the page and the pins. */
const strays = (page: Page) => () =>
  page.$$eval('button, [role="button"], [data-zoom-controls], [data-run-cards]', (all) =>
    all
      .filter((el) => !el.closest('[data-phone-head], [data-phone-foot], .world, [data-comment-pin]'))
      .filter((el) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true }))
      .filter((el) => el.getBoundingClientRect().width > 1)
      .map((el) => el.getAttribute('aria-label') ?? el.textContent),
  )
/** What is under 44px in the head and the foot, and what is cut there. */
const unfit = (page: Page) => () =>
  page.evaluate(() => {
    const seen = [...document.querySelectorAll<HTMLElement>('[data-phone-head], [data-phone-foot]')]
      .flatMap((el) => [...el.querySelectorAll<HTMLElement>('*')])
      .filter((el) => el.checkVisibility() && !el.closest('.sr-only'))
    const small = seen
      .filter((el) => el.matches('button, textarea, [role="button"]'))
      .map((el) => ({ el, box: el.getBoundingClientRect() }))
      .filter(({ box }) => box.width < 43.5 || box.height < 43.5)
      .map(({ el, box }) => `${el.getAttribute('aria-label') ?? el.textContent}: ${box.width}x${box.height}`)
    const cut = seen
      .filter((el) => {
        const { left, right } = el.getBoundingClientRect()
        const flow = getComputedStyle(el).overflowX
        const hides = flow !== 'visible' && flow !== 'auto' && el.tagName !== 'TEXTAREA'
        return left < -0.5 || right > innerWidth + 0.5 || (hides && el.scrollWidth > el.clientWidth + 1)
      })
      .map((el) => `${el.tagName} ${el.textContent?.slice(0, 40)}`)
    return { small, cut }
  })
const FIT = { small: [], cut: [] }

/* ---- fingers ---- */
async function finger(page: Page, points: At[]) {
  const [first, ...rest] = points
  const touch = await page.touchscreen.touchStart(first!.x, first!.y)
  for (const { x, y } of rest) await touch.move(x, y)
  await touch.end()
}
const tap = (page: Page, at: At) => finger(page, [at])
const ring = ({ x, y }: At, r = 24): At[] =>
  Array.from({ length: 13 }, (_, i) => ({ x: x + r * Math.cos(i / 1.9), y: y + r * Math.sin(i / 1.9) }))
const keyboard = (page: Page, px: number) => page.evaluate((px) => (window as Any).keyboard(px), px)
async function enter(maker: Page, page: Page, canvas: string) {
  await page.goto(`${WEB}/c/${canvas}`)
  await page.waitForSelector('[data-editor-bar] [data-tool="mark"]')
  await threeAlive(page)
  await still(page)
}
const pen = async (page: Page) => {
  await page.tap('[data-editor-bar] [data-tool="mark"]')
  await page.waitForSelector(HINT)
}

const maya = await person(MAYA)
const one = await board(maya, 'Phone check')
const count = async (id = one.id) => (await comments(maya, id)).length
const last = async (id = one.id) => (await comments(maya, id)).at(-1) ?? {}

/* 1: the head, the foot, and nothing else */
await enter(maya, maya, one.id)
await pen(maya)
await check('1. the head', text(maya, HEAD), 'Mark / Draw with one finger')
await check('1. the foot, with no window', text(maya, HINT), 'Draw on the page. Two fingers move it.')
await check('1. no islands, no bar', async () => [await maya.$('[data-editor-top]'), await shows(maya, '[data-editor-bar]')()], [null, false])
await check('1. nothing else floats', strays(maya), [])
await check('1. all of it 44px and whole', unfit(maya), FIT)

/* 2: one finger, two fingers */
const before = await view(maya)
await finger(maya, ring(await buy(maya, 'One'), 30))
await check('2. one finger: no window yet, another stroke may join', shows(maya, WINDOW), false)
await maya.waitForSelector(FIELD, { visible: true })
await check('2. then the foot holds it, and the keyboard is nowhere', () => maya.$eval(FIELD, (el) => el === document.activeElement), false)
await check('2. saved', async () => [await count(), (await text(maya, WINDOW)())?.includes('Saved')], [1, true])
await check('2. the count of open comments is in the head', text(maya, '[data-head-comments]'), '1')
await maya.tap(`${WINDOW} [data-window-stop="1"]`).catch(() => undefined)
await wait(1700)
await enter(maya, maya, one.id)
await pen(maya)
const at = await buy(maya, 'One')
const first = await maya.touchscreen.touchStart(at.x - 20, at.y)
for (const d of [15, 30]) await first.move(at.x - 20, at.y + d)
const second = await maya.touchscreen.touchStart(at.x + 40, at.y)
const had = await count()
const zoom = (await view(maya)).zoom
for (const d of [10, 30, 60]) {
  await first.move(at.x - 20 - d, at.y + 30)
  await second.move(at.x + 40 + d, at.y)
}
await second.end()
for (const d of [40, 80]) await first.move(at.x - 80, at.y + 30 + d)
await first.end()
await wait(1800)
await check('2. a second finger: the stroke is dropped, the finger left draws nothing', () => count(), had)
await check('2. and the two zoomed', async () => (await view(maya)).zoom > zoom * 1.2, true)
await still(maya)
const moved = await view(maya)
const a = await maya.touchscreen.touchStart(150, 300)
const b = await maya.touchscreen.touchStart(240, 300)
await b.end()
await a.end()
await wait(1800)
await check('2. two fingers that do not move: nothing drawn, nothing clicked', async () => [await count(), await shows(maya, WINDOW)()], [had, false])
await check('2. and the page stayed', async () => (await view(maya)).zoom === moved.zoom, true)

/* 3: a tap */
await enter(maya, maya, one.id)
await pen(maya)
const live = await maya.$eval('[data-frame-surface] iframe', (el) => el.getAttribute('title')!)
await tap(maya, await buy(maya, live))
await maya.waitForSelector(FIELD, { visible: true })
await check('3. a tap: the window at once, without the keyboard', () => maya.$eval(FIELD, (el) => el === document.activeElement), false)
await maya.tap(FIELD)
await maya.keyboard.type('Bigger')
await check('3. with its words, it is on the thing', async () => [(await last()).text, (await last()).elementId], ['Bigger', 'buybt1'])

/* 4: the microphone */
await maya.tap(`${WINDOW} [data-window-mic]`)
await maya.evaluate(() => (window as Any).last.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: 'and blue' }], { isFinal: true })] }))
await check('4. what one says goes after the words', async () => (await last()).text, 'Bigger and blue')
await maya.tap('[data-phone-head-close]')
await check('4. Mark put away: it listens no more', () => maya.evaluate(() => !!(window as Any).listening), false)

/* 5: Mark put away */
await check('5. the islands and the bar are back, the pins stay', async () => [!!(await maya.$('[data-editor-top]')), await shows(maya, '[data-editor-bar]')(), await maya.$$eval('[data-comment-pin]', (all) => all.length)], [true, true, await count()])
const rui = await person(MAYA, { ear: false })
await enter(maya, rui, (await board(maya, 'No ear')).id)
await pen(rui)
await tap(rui, await buy(rui, 'One'))
await rui.waitForSelector(FIELD, { visible: true })
await check('5. a browser that cannot listen has no microphone', () => rui.$$eval('[data-window-mic]', (all) => all.length), 0)
await rui.close()

/* 6: a frame shown as a picture */
const two = await board(maya, 'Pictures')
await enter(maya, maya, two.id)
await pen(maya)
let name = await picture(maya)
await tap(maya, await buy(maya, name))
await maya.waitForSelector(FIELD, { visible: true })
await maya.tap(FIELD)
await maya.keyboard.type('Here')
await check('6. a tap on a picture is named once the frame answers', async () => [(await last(two.id)).elementId, (await last(two.id)).frameId === two.frames[name]], ['buybt1', true])
await enter(maya, maya, two.id)
await pen(maya)
name = await picture(maya)
await finger(maya, ring(await buy(maya, name), 24))
await check('6. a drawing on a picture is saved at once', () => count(two.id), 2)
await check('6. and takes the name of the thing', async () => (await last(two.id)).targets?.[0]?.elementId, 'buybt1')
await enter(maya, maya, two.id)
await pen(maya)
name = await picture(maya)
const where = await buy(maya, name)
await maya.evaluate(() => (window as Any).hold())
await finger(maya, ring({ x: where.x, y: where.y + 20 }, 18))
await check('6. with a frame that does not answer, it is saved all the same', () => count(two.id), 3)
await maya.waitForSelector(FIELD, { visible: true })
await wait(3500)
await maya.evaluate(() => (window as Any).answer())
await wait(800)
await check('6. after 3 s it is "Drawing", and a late answer changes nothing', async () => [(await text(maya, WINDOW)())?.startsWith('Drawing'), (await last(two.id)).targets ?? []], [true, []])

/* 7: the keyboard */
const three = await board(maya, 'Keyboard')
await enter(maya, maya, three.id)
await pen(maya)
/* low on the screen, where the foot will be */
await finger(maya, ring({ x: 195, y: 700 }, 30))
await maya.waitForSelector(FIELD, { visible: true })
await still(maya)
const lifted = await view(maya)
await maya.tap(FIELD)
await keyboard(maya, 300)
await wait(600)
await still(maya)
await check('7. the field is whole over a keyboard of 300px', async () => (await box(maya, FIELD)).bottom <= 544, true)
await check('7. and the pin is between the head and the foot', async () => {
  const [pin, head, foot] = [await box(maya, '[data-comment-pin]'), await box(maya, HEAD), await box(maya, FOOT)]
  return pin.y >= head.bottom && pin.bottom <= foot.y
}, true)
await check('7. the zoom did not change', async () => (await view(maya)).zoom === lifted.zoom, true)
await keyboard(maya, 0)
await check('7. the keyboard goes, the page is back', async () => Math.round((await view(maya)).y), Math.round(lifted.y))

/* 8: pins, a thread and the list */
const four = await board(maya, 'Pins')
for (const [x, words] of [[110, 'Left'], [190, 'Right']] as const)
  await call(maya, 'POST', `/api/frames/${four.frames.One}/comments`, { selector: 'body', snippet: '', x, y: 60, text: words })
await enter(maya, maya, four.id)
const pin = (words: string) => `[data-comment-pin][aria-label*="${words}"]`
const middle = async (words: string) => {
  const { x, y, width, height } = await box(maya, pin(words))
  return { x: x + width / 2, y: y + height / 2 }
}
const [left, right] = [await middle('Left'), await middle('Right')]
await check('8. the two pins are closer than 44px', async () => right.x - left.x < 44, true)
await tap(maya, { x: (left.x + right.x) / 2 + 3, y: right.y })
await check('8. with Mark away, the nearest opens, in the foot', async () => (await text(maya, THREAD)())?.includes('Right'), true)
await check('8. in the place of the bar, on half the screen at most', async () => [await shows(maya, '[data-editor-bar]')(), (await box(maya, FOOT)).height <= 422], [false, true])
await check('8. all of it 44px', unfit(maya), FIT)
await check('8. a pin takes a finger 21px from its middle', () => maya.$eval(pin('Right'), (el) => {
  const { x, y, width, height } = el.getBoundingClientRect()
  return [[-21, 0], [21, 0], [0, -21], [0, 21]].every(([dx, dy]) => document.elementFromPoint(x + width / 2 + dx!, y + height / 2 + dy!) === el)
}), true)
await maya.tap(`${THREAD} [aria-label="Close"]`)
await pen(maya)
await finger(maya, [await middle('Left'), { x: left.x - 40, y: left.y + 40 }, { x: left.x - 60, y: left.y + 70 }])
await check('8. a finger that starts on a pin and moves draws', () => count(four.id), 3)
await check('8. and the pin did not move', async () => Math.round((await middle('Left')).x), Math.round(left.x))
await maya.waitForSelector(FIELD, { visible: true })
await maya.tap('[data-head-comments]')
await maya.waitForSelector('[role="dialog"] [data-comment-row]')
await check('8. the list takes the place of the foot', shows(maya, FOOT), false)
const row = await maya.waitForSelector('[role="dialog"] ::-p-text(Right)')
await row!.tap()
await check('8. a line of it closes the list and opens the thread in the foot', async () => [(await text(maya, THREAD)())?.includes('Right'), await maya.$$eval('[role="dialog"] [data-comment-row]', (all) => all.length)], [true, 0])

/* 9: point at it again */
const five = await board(maya, 'Gone')
await call(maya, 'POST', `/api/frames/${five.frames.One}/comments`, { elementId: 'buybt1', selector: '[data-doop-id="buybt1"]', snippet: '<button data-doop-id="buybt1">Buy</button>', x: 150, y: 150, elementOrigin: { x: 90, y: 120 }, text: 'Quieter' })
await call(maya, 'PATCH', `/api/frames/${five.frames.One}`, { html: `<body style="margin:0;background:#fff"><h1 data-doop-id="title1" ${PLACED}>Hero</h1></body>` })
await enter(maya, maya, five.id)
await pen(maya)
await maya.tap('[data-comment-pin]')
await maya.waitForSelector(`${THREAD} [data-gone-thing] button`)
await maya.tap(`${THREAD} [data-gone-thing] button`)
await check('9. the foot asks for the thing', text(maya, HINT), 'Tap the thing this comment is about.')
await maya.tap('[data-phone-head-close]')
await check('9. the cross leaves it as it is, Mark stays', async () => [await text(maya, HINT)(), (await last(five.id)).elementId], ['Draw on the page. Two fingers move it.', 'buybt1'])

/* 10: who can only comment, and Portuguese at 320 */
const ines = await person({ email: 'ines-phone@fieldnote.example', name: 'Inès Rivera' }, { width: 320 })
const six = await board(maya, 'For Inès')
await enter(maya, ines, six.id)
await pen(ines)
await check('10. who can only comment reads it in the head', text(ines, HEAD), 'Mark / Comment only')
await check('10. and in the foot', text(ines, HINT), 'You can draw and comment.')
await finger(ines, ring(await buy(ines, 'One')))
await ines.waitForSelector(FIELD, { visible: true })
await check('10. draws, at 320px, with nothing small or cut', async () => [await count(six.id), await unfit(ines)()], [1, FIT])
const leo = await person(MAYA, { width: 320, locale: 'pt-BR' })
const seven = await board(maya, 'Em português')
await enter(maya, leo, seven.id)
await pen(leo)
await check('10. the head in Portuguese', text(leo, HEAD), 'Marcar / Desenhe com um dedo')
await check('10. the foot in Portuguese', text(leo, HINT), 'Desenhe na página. Dois dedos a movem.')
await finger(leo, ring(await buy(leo, 'One')))
await leo.waitForSelector(FIELD, { visible: true })
await check('10. nothing small or cut at 320px', unfit(leo), FIT)
await leo.tap(`${WINDOW} [data-window-stop="1"]`)
await leo.waitForSelector('[data-slot="toast"]', { visible: true })
await wait(700)
await check('10. a notice is above the foot', async () => (await box(leo, '[data-slot="toast"]')).bottom <= (await box(leo, FOOT)).y, true)

/* 11: above 900px nothing of it */
const desk = await person(MAYA, { width: 901, height: 800 })
await desk.goto(`${WEB}/c/${seven.id}`)
await desk.waitForSelector('[data-editor-bar] [data-tool="mark"]')
await desk.keyboard.press('m')
await wait(1000)
await check('11. at 901px: no head, no foot, the bar stays', async () => [await desk.$(HEAD), await desk.$(FOOT), await shows(desk, '[data-editor-bar]')()], [null, null, true])

console.log(bad ? `${bad} wrong` : 'all right')
await browser.close()
process.exit(bad ? 1 : 0)
CHECK
node_modules/.bin/tsx .playwright-mcp/DIA-153/check.mts
FIN_DU_MORCEAU
echo "######## 4. Write the script and run it"
demarrer
( time timeout 1200 bash trial/1-write-the-script-and-run-it.sh ) 2>&1 | tee trial-out/1-write-the-script-and-run-it.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-write-the-script-and-run-it.log
arreter
cat > trial/2-make-the-pictures-again.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-153
cat > .playwright-mcp/DIA-153/shots.mts <<'SHOTS'
/* Throwaway. Pictures of Mark on a phone, on the demo canvas, in the states of the approved screens. Demo data only. */
import { fileURLToPath } from 'node:url'
import puppeteer, { type Page } from 'puppeteer-core'

const out = process.argv[2] ?? fileURLToPath(new URL('./', import.meta.url))
const web = `http://localhost:${process.env.DEMO_WEB_PORT}`
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))

const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH!, headless: true, args: ['--no-sandbox'] })
async function open(width: number, height: number, theme: 'light' | 'dark', locale = 'en') {
  const context = await browser.createBrowserContext()
  const page = await context.newPage()
  await page.setViewport({ width, height, hasTouch: true, isMobile: true })
  await page.evaluateOnNewDocument(
    (theme, locale) => {
      localStorage.setItem('doop-theme', theme)
      localStorage.setItem('doop-locale', locale)
    },
    theme,
    locale,
  )
  await page.goto(web)
  await page.evaluate(async () => {
    await fetch('/api/auth/sign-in/email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' }),
    })
  })
  const canvas = await page.evaluate(async () => {
    const listed = await (await fetch('/api/canvases')).json()
    const list = (Array.isArray(listed) ? listed : listed.canvases) as Array<{ id: string; name: string }>
    return list.find((c) => c.name.includes('Web app'))!.id
  })
  await page.goto(`${web}/c/${canvas}`)
  await page.waitForSelector('[data-editor-bar] [data-tool="mark"]')
  await sleep(3_000)
  return page
}
async function finger(page: Page, points: Array<[number, number]>) {
  const [[x, y], ...rest] = points as [[number, number], ...Array<[number, number]>]
  const touch = await page.touchscreen.touchStart(x, y)
  for (const [x, y] of rest) await touch.move(x, y)
  await touch.end()
}
const ring = (x: number, y: number, rx: number, ry: number): Array<[number, number]> =>
  Array.from({ length: 24 }, (_, i) => [x + rx * Math.cos(i / 3.6), y + ry * Math.sin(i / 3.6)])
const shot = (page: Page, name: string) => page.screenshot({ path: `${out.replace(/\/$/, '')}/${name}.png` as `${string}.png` })
const centreOf = (page: Page) =>
  page.evaluate(() => {
    const frames = [...document.querySelectorAll('[data-frame-surface]')].map((el) => el.getBoundingClientRect())
    const f = frames.sort((a, b) => b.width * b.height - a.width * a.height)[0]!
    return { x: f.x + f.width / 2, y: f.y + f.height / 2, w: f.width, h: f.height }
  })

for (const theme of ['light', 'dark'] as const) {
  const page = await open(390, 844, theme)
  await page.tap('[data-editor-bar] [data-tool="mark"]')
  await page.waitForSelector('[data-phone-hint]')
  await sleep(500)
  await shot(page, `390-${theme}-empty`)
  /* two fingers, to bring a frame up close */
  const at = await centreOf(page)
  const a = await page.touchscreen.touchStart(at.x - 20, at.y)
  const b = await page.touchscreen.touchStart(at.x + 20, at.y)
  for (const d of [30, 45, 60, 75]) {
    await a.move(at.x - d, at.y)
    await b.move(at.x + d, at.y)
  }
  await a.end()
  await b.end()
  await sleep(2_000)
  const near = await centreOf(page)
  await finger(page, ring(195, Math.min(500, Math.max(250, near.y)), 90, 24))
  await page.waitForSelector('[data-phone-foot] textarea', { visible: true })
  await page.tap('[data-phone-foot] textarea')
  await page.keyboard.type('Quotes first')
  await page.evaluate(() => (document.activeElement as HTMLElement).blur())
  await sleep(2_000)
  if (theme === 'light') await page.tap('[data-phone-foot] textarea')
  await sleep(500)
  await shot(page, `390-${theme}-stroke`)
  await page.tap('[data-phone-head-close]')
  await sleep(1_000)
  await shot(page, `390-${theme}-put-away`)
  const pin = await page.$('[data-comment-pin][aria-label*="Quotes first"]')
  await pin!.tap()
  await page.waitForSelector('[data-phone-foot] [data-comment-popover]')
  await sleep(800)
  await shot(page, `390-${theme}-thread`)
  /* the drawing is taken away again, for the next theme */
  await page.evaluate(async () => {
    const id = document.querySelector<HTMLElement>('[data-comment-popover]')!.dataset.commentPopover
    await fetch(`/api/comments/${id}/mark`, { method: 'DELETE' })
  })
  await page.close()
}
{
  const page = await open(320, 640, 'light', 'pt-BR')
  await page.tap('[data-editor-bar] [data-tool="mark"]')
  await page.waitForSelector('[data-phone-hint]')
  await sleep(500)
  await shot(page, '320-pt-empty')
  await finger(page, ring(160, 280, 70, 24))
  await page.waitForSelector('[data-phone-foot] textarea', { visible: true })
  await sleep(1_500)
  await shot(page, '320-pt-stroke')
  await page.tap('[data-phone-foot] [data-window-stop="1"]')
  await sleep(800)
  await shot(page, '320-pt-notice')
  await page.close()
}
{
  /* the phone on its side, with and without a keyboard of 200px */
  const page = await open(844, 390, 'light')
  await page.tap('[data-editor-bar] [data-tool="mark"]')
  await page.waitForSelector('[data-phone-hint]')
  await finger(page, ring(420, 200, 60, 20))
  await page.waitForSelector('[data-phone-foot] textarea', { visible: true })
  await sleep(1_500)
  await shot(page, '844x390-stroke')
  await page.tap('[data-phone-foot] [data-window-stop="1"]')
  await page.close()
}
await browser.close()
console.log('pictures written to', out)
SHOTS
node_modules/.bin/tsx .playwright-mcp/DIA-153/shots.mts
FIN_DU_MORCEAU
echo "######## 6. Make the pictures again"
demarrer
( time timeout 1200 bash trial/2-make-the-pictures-again.sh ) 2>&1 | tee trial-out/2-make-the-pictures-again.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/2-make-the-pictures-again.log
arreter
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
