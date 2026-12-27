/* Throwaway. The pins, their ink and their thread, read in the running demo with the real
   pointer and keys: each gesture and each door has its own line. It makes a canvas of its own. */
import puppeteer, { type Page } from 'puppeteer-core'

type Any = Record<string, any>
type Point = { x: number; y: number }
const WEB = `http://localhost:${process.env.DEMO_WEB_PORT ?? 4310}`
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH!, headless: true, args: ['--no-sandbox'] })
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
let bad = 0
/* undo is ⌘Z on a Mac */
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control'
function is(what: string, got: unknown, wanted: unknown) {
  const ok = JSON.stringify(got) === JSON.stringify(wanted)
  if (!ok) bad++
  console.log(ok ? `ok  ${what}` : `NO  ${what}\n    got    ${JSON.stringify(got)}\n    wanted ${JSON.stringify(wanted)}`)
}
const PASSWORD = 'fieldnote-demo-only'
async function person(email: string, name?: string) {
  const page = await (await browser.createBrowserContext()).newPage()
  page.setDefaultTimeout(8_000)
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

const canvas = (await api('POST', '/api/canvases', { name: 'Pins' })).body
const url = `/api/canvases/${canvas.id}`
const [first, second] = [canvas.pages[0].id as string, `${canvas.id}:b`]
await api('PUT', `${url}/pages`, { pages: [{ ...canvas.pages[0], name: 'First' }, { id: second, name: 'Second' }], expectedPages: canvas.pages })
await api('PATCH', url, { linkAccess: 'edit' })
const html = '<body style="margin:0;background:#fff"><h1 style="margin:0;height:300px;font:700 30px Arial">Every interview</h1></body>'
const frame = (await api('POST', `${url}/frames`, { name: 'Landing', x: 0, y: 0, width: 400, height: 300, html })).body
const draw = async (points: Point[], note: string, on?: string) => {
  const { body } = await api('POST', `${url}/marks`, { pageId: first, strokes: [{ kind: 'arrow', points }], ...(on ? { frameId: on } : {}) })
  return (await api('PATCH', `/api/comments/${body.id}/mark`, { note })).body
}
const drawn = await draw([{ x: 60, y: 60 }, { x: 200, y: 110 }], 'Too far left', frame.id)
const clicked = (await priya.api('POST', `/api/frames/${frame.id}/comments`, { x: 300, y: 220, text: 'Too small' })).body
await draw([{ x: 60, y: 400 }, { x: 180, y: 440 }], 'More air here')
const loose = (await priya.api('POST', `${url}/comments`, { pageId: first, x: 300, y: 420, text: 'A second hero?' })).body

const pin = (words: string) => `button[aria-label*="${words}"]`
const THREAD = '[role="dialog"][aria-label^="Comment by"]'
const names = (on: Page = page) =>
  on.evaluate(() =>
    [...document.querySelectorAll('.world button[aria-haspopup="dialog"]')].map((el) => el.getAttribute('aria-label')!),
  )
/** What one reads in the thread, or null without one. */
const thread = (on: Page = page) =>
  on.evaluate((sel) => {
    const el = document.querySelector<HTMLElement>(sel)
    return el ? el.innerText.split('\n').map((l) => l.trim()).filter(Boolean) : null
  }, THREAD)
/** How many drawings show their ink, as boxes on the screen. */
const inks = (on: Page = page) =>
  on.$$eval('.world svg[aria-hidden] path:first-child', (all) =>
    all
      .filter((el) => getComputedStyle(el.parentElement!).strokeLinecap === 'round' && !el.closest('button'))
      .map((el) => {
        const { x, y, right, bottom } = el.getBoundingClientRect()
        return { x, y, right, bottom }
      }),
  )
const box = (sel: string, on: Page = page) =>
  on.$eval(sel, (el) => {
    const { x, y, width, height, right, bottom } = el.getBoundingClientRect()
    return { x, y, width, height, right, bottom }
  })
const middle = (b: Awaited<ReturnType<typeof box>>) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 })
const tool = () => page.evaluate(() => document.querySelector<HTMLElement>('[data-editor-bar] [data-tool][aria-pressed="true"]')?.dataset.tool)
const focus = () => page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.tagName)
const count = () => page.$eval('[data-head-comments]', (el) => el.textContent)
/** Waits until something reads as wanted, and gives what it reads then. */
async function once<T>(read: () => Promise<T>, wanted: T): Promise<T> {
  let got = await read()
  for (let i = 0; i < 25 && JSON.stringify(got) !== JSON.stringify(wanted); i++) (await wait(120), (got = await read()))
  return got
}
const inkCount = (n: number) => once(async () => (await inks()).length, n)
async function point(words: string) {
  const at = middle(await box(pin(words)))
  await page.mouse.move(at.x - 40, at.y - 40)
  await page.mouse.move(at.x, at.y, { steps: 4 })
}
const away = () => page.mouse.move(8, 890, { steps: 6 })
async function open(query = '') {
  await page.goto(`${WEB}/c/${canvas.id}${query}`)
  await page.waitForSelector('[data-comment-pin], [data-frame-surface] iframe')
  await wait(900)
}
const move = (patch: object) => priya.api('PATCH', `/api/frames/${frame.id}`, patch)
/** The pin of the drawing is at the top right of its ink. */
async function atCorner() {
  await wait(700)
  await point('Too far left')
  await inkCount(1)
  const [ink] = await inks()
  const at = await box(pin('Too far left'))
  await away()
  await inkCount(0)
  return !!ink && Math.abs(at.x - ink.right) < 2 && Math.abs(at.bottom - ink.y) < 2
}

try {
  console.log('\n1. The pins')
  await open()
  const ALL = ['Priya Raman: A second hero?', 'Maya Chen: More air here', 'Priya Raman: Too small', 'Maya Chen: Too far left']
  is('one for each comment, in the order of the list, with who and the words', (await names()).map((n) => n.replace(/^Maya[^:]*/, 'Maya Chen')), ALL)
  const looks = await page.$$eval('.world button[aria-haspopup="dialog"]', (all) => all.map((el) => [el.textContent, getComputedStyle(el).backgroundColor, Math.round(el.getBoundingClientRect().width)]))
  is('24px, one letter, yellow for you and pink for somebody else', looks, [['P', 'rgb(243, 196, 212)', 24], ['M', 'rgb(255, 255, 45)', 24], ['P', 'rgb(243, 196, 212)', 24], ['M', 'rgb(255, 255, 45)', 24]])
  await page.keyboard.press('m')
  await wait(200)
  await page.keyboard.press('v')
  is('they stay when the pen is put away', (await names()).length, 4)
  const shiftC = async () => (await page.keyboard.down('Shift'), await page.keyboard.press('KeyC'), await page.keyboard.up('Shift'))
  await shiftC()
  is('Shift C hides them', await once(async () => (await names()).length, 0), 0)
  await page.keyboard.press('m')
  is('and Mark shows them all the same', await once(async () => (await names()).length, 4), 4)
  await page.keyboard.press('v')
  await shiftC()
  is('Shift C shows them', await once(async () => (await names()).length, 4), 4)

  console.log('\n2. The ink')
  for (const key of ['v', 'm'] as const) {
    await page.keyboard.press(key)
    await away()
    is(`${key === 'm' ? 'with the pen on' : 'at rest'}: none shows`, await inkCount(0), 0)
    await point('Too far left')
    is('the pointer on its pin: it shows', await inkCount(1), 1)
    await away()
    is('and goes', await inkCount(0), 0)
  }
  await page.keyboard.press('v')
  await page.click('[data-head-comments]')
  await (await page.waitForSelector('[role=button] ::-p-text(Too far left)'))!.hover()
  is('the pointer on its row: it shows', await inkCount(1), 1)
  await page.click('[aria-label="Close Ask"]')
  await away()

  console.log('\n3. The tip')
  await priya.api('POST', `/api/comments/${clicked.id}/replies`, { text: 'How much bigger?' })
  await wait(400)
  const tip = () => page.evaluate(() => document.querySelector<HTMLElement>('[data-slot="tooltip"] > span')?.innerText.split('\n').filter(Boolean) ?? null)
  await point('Too small')
  await page.waitForSelector('[data-slot="tooltip"]')
  is('somebody else: who and when, the words, how many answers', (await tip())!.map((l) => l.replace(/, .*/, '')), ['Priya Raman', 'Too small', '1 reply'])
  await away()
  await page.waitForSelector('[data-slot="tooltip"]', { hidden: true })
  await point('Too far left')
  await page.waitForSelector('[data-slot="tooltip"]')
  is('your own: the words alone', await tip(), ['Too far left'])
  await away()

  console.log('\n4. The thread')
  await page.click(pin('Too small'))
  await page.waitForSelector(THREAD)
  const words = (await thread())!
  is('the thing, Solve, the two messages, Send', ['Solve', 'Too small', 'How much bigger?', 'Send'].map((w) => words.includes(w)), [true, true, true, true])
  is('its field', await page.$eval(`${THREAD} textarea`, (el) => (el as HTMLTextAreaElement).placeholder).catch(() => null), 'Reply, or @ to ask an agent')
  await wait(500)
  const [at, p] = [await box(THREAD), await box(pin('Too small'))]
  is('whole between the columns, beside the pin', at.x >= 292 && at.right <= 1440 && at.y >= 0 && at.bottom <= 900 && (at.x >= p.right || at.right <= p.x || at.y >= p.bottom || at.bottom <= p.y), true)
  await page.click(`${THREAD} textarea`)
  await page.keyboard.type('Twice')
  await page.keyboard.down('Shift')
  await page.keyboard.press('Enter')
  await page.keyboard.up('Shift')
  await page.keyboard.type('as big')
  await page.keyboard.press('Enter')
  is('Enter sends it, with its two lines', await once(async () => (await thread())!.slice(-4, -1).includes('as big') || (await thread())!.includes('as big'), true), true)
  is('and the field is empty', await once(() => page.$eval(`${THREAD} textarea`, (el) => (el as HTMLTextAreaElement).value), ''), '')
  let down = true
  await page.setRequestInterception(true)
  page.on('request', (r) => void (down && r.method() === 'POST' && r.url().endsWith('/replies') ? r.abort('connectionrefused') : r.continue()))
  await page.keyboard.type('Not yet')
  await page.keyboard.press('Enter')
  is('not sent: it says so', await once(async () => (await thread())!.includes('Not sent. It may be solved already.'), true), true)
  is('and the words stay', await page.$eval(`${THREAD} textarea`, (el) => (el as HTMLTextAreaElement).value), 'Not yet')
  down = false
  await (await page.$(`::-p-xpath(//*[@role="dialog"]//button[.="Try again"])`))!.click()
  is('Try again sends it', await once(async () => (await thread())!.includes('Not sent. It may be solved already.'), false), false)
  await page.click(pin('Too far left'))
  is('a click on another pin: one thread at a time', await once(async () => [(await page.$$(THREAD)).length, (await thread())!.includes('Too far left')], [1, true]), [1, true])
  await page.mouse.move(8, 890)
  is('its ink shows while it is open', await inkCount(1), 1)
  await (await page.$('::-p-xpath(//*[@role="dialog"]//button[starts-with(., "Too far left")])'))!.click()
  const window = await page.waitForSelector('[role="dialog"] textarea[aria-label="Your words"]').catch(() => null)
  is('a click on your own words opens the window on them', await window?.evaluate((el) => (el as HTMLTextAreaElement).value), 'Too far left')
  await page.keyboard.press('Escape')
  await wait(300)

  console.log('\n5. The keyboard alone')
  await open()
  const [first] = await names()
  for (let i = 0; i < 90 && (await focus()) !== first; i++) await page.keyboard.press('Tab')
  const walked: string[] = []
  for (let i = 0; i < 4; i++) (walked.push((await focus())!), i < 3 && (await page.keyboard.press('Tab')))
  is('Tab goes from pin to pin, in their order', walked, await names())
  const last = walked[3]
  await page.keyboard.press('Enter')
  await page.waitForSelector(THREAD)
  is('Enter opens one, with the keyboard in its field', await once(focus, 'Your reply'), 'Your reply')
  await page.keyboard.press('Escape')
  is('Esc closes it and gives the focus back', [await thread(), await focus()], [null, last!])

  console.log('\n6. The frame moves')
  await open()
  const before = middle(await box(pin('Too small')))
  const free = await box(pin('A second hero?'))
  await move({ x: 60, y: -20 })
  is('moved by somebody else: the pin and the ink go with it', await atCorner(), true)
  const after = middle(await box(pin('Too small')))
  is('and the pin of the click', [after.x > before.x + 20, after.y < before.y], [true, true])
  await move({ rotation: 90 })
  is('turned', await atCorner(), true)
  is('what is off the frame stays', await box(pin('A second hero?')), free)
  await move({ hidden: true })
  is('hidden: its two pins go', await once(async () => (await names()).length, 2), 2)
  await move({ hidden: false })
  is('shown: they are back', await once(async () => (await names()).length, 4), 4)
  await move({ pageId: second })
  is('on another page: they go, and the count follows', [await once(async () => (await names()).length, 2), await once(count, '2')], [2, '2'])
  await page.click('[title="Second"]')
  is('they are on that page', [await once(async () => (await names()).length, 2), await once(count, '2')], [2, '2'])
  await wait(600)
  is('with the ink', await atCorner(), true)

  console.log('\n7. The frame is deleted')
  /* a click on a page leaves the keyboard to the list of the pages: start again without it */
  await open(`?page=${second}`)
  await page.click('[data-frame-title]')
  await page.keyboard.press('Backspace')
  is('no pin, no count', [await once(async () => (await names()).length, 0), await once(count, '')], [0, ''])
  await page.keyboard.down(MOD)
  await page.keyboard.press('z')
  await page.keyboard.up(MOD)
  is('undone: both are back', [await once(async () => (await names()).length, 2), await once(count, '2')], [2, '2'])
  is('with the ink', await atCorner(), true)

  console.log('\n8. A link')
  await shiftC()
  await open(`?comment=${drawn.id}&page=${first}`)
  is('opens the thread on the page where the frame is now, with the pins hidden', await once(async () => !!(await thread())?.includes('Too far left'), true), true)
  is('and its ink shows', await inkCount(1), 1)
  await page.keyboard.press('Escape')
  await shiftC()

  console.log('\n9. Who can only look')
  await api('PATCH', url, { linkAccess: 'view' })
  await priya.page.goto(`${WEB}/c/${canvas.id}?comment=${loose.id}&page=${first}`)
  await priya.page.waitForSelector(THREAD)
  const maya_ = (await api('GET', '/api/auth/get-session')).body.user.name as string
  is('reads whom to ask', await once(async () => !!(await thread(priya.page))?.includes(`You can read here. To reply, ask ${maya_}.`), true), true)
  is('without Solve, and without a field', [(await thread(priya.page))!.includes('Solve'), !!(await priya.page.$(`${THREAD} textarea`))], [false, false])

  console.log('\n10. Solve')
  await open(`?comment=${loose.id}&page=${first}`)
  await page.waitForSelector(THREAD)
  await (await page.$('::-p-xpath(//*[@role="dialog"]//button[.="Solve"])'))!.click()
  is('the pin and the thread go', [await once(async () => (await names()).length, 1), await thread()], [1, null])

  console.log('\n11. At 900px and under')
  for (const width of [900, 390]) {
    await page.setViewport({ width, height: 844 })
    await open(`?comment=${drawn.id}`)
    await page.waitForSelector(THREAD)
    await wait(700)
    const b = await box(THREAD)
    is(`${width}px: the thread is whole on the screen`, b.x >= 0 && b.right <= width && b.y >= 0 && b.bottom <= 844, true)
    is(`${width}px: the pin beside it`, (await names()).length > 0, true)
  }
  void tool
  console.log(bad ? `\n${bad} NOT right` : '\nall right')
} catch (err) {
  /* what it looked like */
  await page.screenshot({ path: '/tmp/dia136-check.png' })
  bad++
  console.log(`NO  it stopped: ${String(err)}`)
} finally {
  await browser.close()
  process.exitCode = bad ? 1 : 0
}
