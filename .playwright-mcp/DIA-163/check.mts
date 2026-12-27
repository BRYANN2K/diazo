/* Throwaway. A slider set by hand, and an agent that would like another value, on the demo: real pages, keys, MCP. */
import type { Page } from 'puppeteer-core'
import { readSliders } from '../../shared/sliders.ts'
import { me, read, setByHand, tool, wish } from './ask.mts'
import { browser, call, draw, middle, person, settings, slider, wait, WEB, type Any } from './kit.mts'

let bad = 0
/** Read until it is what it should be, for four seconds at most. */
async function check(what: string, get: () => unknown, wanted: unknown) {
  const until = Date.now() + 4000
  let got: unknown
  do {
    got = await Promise.resolve().then(get).catch((error) => String(error).split('\n')[0])
    if (JSON.stringify(got) === JSON.stringify(wanted)) break
    await wait(60)
  } while (Date.now() < until)
  const right = JSON.stringify(got) === JSON.stringify(wanted)
  if (!right) bad++
  console.log(`${right ? 'ok ' : 'NO '} ${what}: ${JSON.stringify(got)}${right ? '' : `, not ${JSON.stringify(wanted)}`}`)
}
const has = (words: string, ...parts: string[]) => parts.filter((part) => !words.includes(part))

const HEAD = slider('Time', 13, 'data-min="5" data-max="21" data-step="0.25" data-unit="time"')
const SEASON = '<style data-doop-slider="Season" data-kind="choice" data-options="Summer,Winter" data-by="Claude Code">:root{--season:summer}</style>'
const page_ = (head: string, more = '') => `<!doctype html><html><head>${head}<style>
body{margin:0;height:100vh;position:relative;background:#f3ead8;--of:var(--season)}
.sun{--turn:calc((var(--time) - 5) / 16 * 180deg);position:absolute;left:calc(400px - cos(var(--turn)) * 300px);top:calc(340px - sin(var(--turn)) * 280px);width:60px;height:60px;margin:-30px;border-radius:50%;background:#e0a030}
</style></head><body><div class="sun" data-doop-grip="--time"></div>${more}</body></html>`
const WHY = 'Winter light looks better at 16:00.'
const Q = '[data-tune-question="--time"]'

const page = await person()
const errors: string[] = []
page.on('pageerror', (error) => errors.push(String(error)))
const frame = await draw(page, 'Sun', page_(HEAD + SEASON))
await page.waitForSelector('[data-grip="--time"]')
const mod = await page.evaluate(() => (/mac/i.test(navigator.platform) ? 'Meta' : 'Control'))
const undo = async (on = page) => {
  await on.bringToFront()
  await on.keyboard.down(mod)
  await on.keyboard.press('z')
  await on.keyboard.up(mod)
}
const time = async (of: Any = frame, variable = '--time') => {
  const one = readSliders((await read(page, of)).html).sliders.find((it) => it.variable === variable)
  if (!one) return null
  const whose = one.setBy === null ? 'agent' : one.setBy === (await me(page)).id ? 'me' : 'other'
  return [one.text, whose, one.left, one.by, one.ask?.text ?? null]
}
const HAND = ['18.75', 'me', '13', 'Claude Code']
const text = (selector: string, on = page) => () => on.$eval(selector, (el) => el.textContent)
const count = (selector: string, on = page) => async () => (await on.$$(selector)).length
const click = async (words: string, on: Page = page) => {
  await on.bringToFront()
  await (await on.waitForSelector(`${Q} ::-p-xpath(.//button[.="${words}"])`))!.click()
}

console.log('\n1. what an agent writes')
/* the hand: a real one, on the row */
const row = (await (await page.$('[data-tune-row="--time"] [data-tune-line]'))!.boundingBox())!
const own = (await (await page.$('[data-tune-row="--time"] [role="slider"]'))!.boundingBox())!
await page.mouse.move(own.x + 5, own.y + 5)
await page.mouse.down()
await page.mouse.move(own.x + 5 + (row.width * 5.75) / 16, own.y + 5, { steps: 6 })
await page.mouse.up()
await check('my hand sets 18:45', () => time(), [...HAND, null])
const none = await wish(page, frame, '--time', '16')
await check('without a reason: the value stays, no question', () => time(), [...HAND, null])
await check('the answer says how to ask', () => has(none, 'Time stays at 18:45, set by', 'data-why'), [])
const { html: hand } = await read(page, frame)
const whole = (html: string) => tool(page, 'set_frame_html', { frame_id: frame.id, html })
await whole(page_(SEASON, '<p>Boats</p>'))
await check('left out and still read: it is back', () => time(), [...HAND, null])
await check('after the last <style>, with the rest of the change', async () => {
  const { html } = await read(page, frame)
  return [html.lastIndexOf('<style') === html.indexOf('<style data-doop-slider="Time"'), html.includes('<p>Boats</p>')]
}, [true, true])
await whole(page_(HEAD.replaceAll('--time', '--hour') + SEASON).replaceAll('var(--time)', 'var(--hour)'))
await check('the same name with another variable takes the value', () => time(frame, '--hour'), [...HAND, null])
await whole(page_(HEAD + SEASON))
await tool(page, 'edit_frame_html', { frame_id: frame.id, find: '--time:18.75', replace: '--time:9' })
await check('edit_frame_html', () => time(), [...HAND, null])
const drawn = page_(HEAD + SEASON, '<p>In pieces</p>')
await tool(page, 'append_frame_html', { frame_id: frame.id, html_chunk: drawn.slice(0, 700), start: true })
await tool(page, 'append_frame_html', { frame_id: frame.id, html_chunk: drawn.slice(700), done: true })
await check('append_frame_html, in two pieces', () => time(), [...HAND, null])
await whole(page_(SEASON).replaceAll('var(--time)', '18.75'))
await check('left out and written where it was read: it is gone', () => time(), null)
await call(page, 'PATCH', `/api/frames/${frame.id}`, { html: hand })
await tool(page, 'set_frame_html', { frame_id: frame.id, html: page_(HEAD.replace(':13}', ':9}') + SEASON) }, 'Diazo CLI')
await check('the command line is the hand of the person', () => time(), ['9', 'me', '13', 'Claude Code', null])
await setByHand(page, frame, '--time', '18.75')

console.log('\n2. the question, as the person asked reads it')
const answered = await wish(page, frame, '--time', '16', WHY)
await check('the answer of the tool', () => has(answered, 'Time stays at 18:45, set by', 'Your 16:00 waits for an answer.'), [])
await check('the words', text(`${Q} [data-tune-why]`), `You set Time to 18:45. ${WHY}`)
await check('"asks you", black on yellow', () => page.$eval(`${Q} [data-tune-asks="you"]`, (el) => [el.textContent, getComputedStyle(el).backgroundColor, getComputedStyle(el).color]), ['asks you', 'rgb(255, 255, 45)', 'rgb(11, 11, 12)'])
await check('two answers', () => page.$$eval(`${Q} button`, (all) => all.map((el) => el.textContent)), ['Move it', 'Keep mine'])
await check('a cyan square on the line, at 16:00', () => page.$eval('[data-tune-row="--time"] [data-tune-wish]', (el) => {
  const line = el.closest('[data-tune-row]')!.querySelector('[data-tune-line]')!.getBoundingClientRect()
  const at = el.getBoundingClientRect()
  const off = at.x + at.width / 2 - (line.x + 5.5 + (line.width - 11) * (11 / 16))
  return [getComputedStyle(el).backgroundColor, Math.abs(off) < 1]
}), ['rgb(16, 203, 255)', true])
await check('and on the canvas, with its name', async () => [await count('[data-grip-wish="--time"]')(), await page.$$eval('[data-grip-label]', (all) => all.map((el) => el.textContent))], [1, ['Time16:00 ?']])
await check('mine is still where it was', () => page.$eval('[data-tune-row="--time"] [role="slider"]', (el) => el.getAttribute('aria-valuenow')), '18.75')
for (const [where, mark] of [['on the canvas', '[data-title-asks]'], ['in Layers', '[data-row-asks]']] as const)
  await check(`a yellow square beside the name ${where}`, () => page.$eval(mark, (el) => [el.getAttribute('aria-label'), Math.round(el.getBoundingClientRect().width)]), ['Claude Code asks you about Time', 10])
await check('said once to a screen reader', text('[data-question-said]'), `Claude Code asks you about Time. ${WHY}`)
const later = await tool(page, 'get_frame', { frame_id: frame.id }, 'Codex')
await check('get_frame, for another agent', () => has(later, 'ask before you move it', 'Claude Code asks for 16:00'), [])
await check('and it has nobody\'s account', async () => later.includes((await me(page)).id), false)

console.log('\n3. the answers')
await click('Move it')
await check('"Move it": the value is the agent\'s', () => time(), ['16', 'agent', '16', 'Claude Code', null])
await check('white, with no tick', async () => [await page.$eval('[data-tune-row="--time"] [role="slider"]', (el) => (el as HTMLElement).dataset.tuneSquare), await count('[data-tune-tick]')()], ['left', 0])
await undo()
await check('undo brings all of it back', () => time(), [...HAND, '16'])
const now = await read(page, frame)
await call(page, 'PUT', `/api/frames/${frame.id}/approval`, { status: 'ready_for_dev', expectedUpdatedAt: now.updatedAt })
await click('Keep mine')
await check('"Keep mine" keeps the value and the approval', async () => [await time(), (await read(page, frame)).approval?.status], [[...HAND, null], 'ready_for_dev'])
const again = await wish(page, frame, '--time', '16', WHY)
await check('the same value is not asked for again', async () => [(await time())![4], again.includes('waits for an answer')], [null, false])
await wish(page, frame, '--time', '17', 'Five is warmer.', 'Codex')
await wish(page, frame, '--time', '17.5', 'Half past five, then.', 'Codex')
await check('the newest question is the one that waits', () => time(), [...HAND, '17.5'])
await page.waitForSelector('[data-grip-wish]')
const grip = await middle(page, '--time')
await page.mouse.move(grip.x, grip.y)
await page.mouse.down()
await page.mouse.move(grip.x - 40, grip.y - 40, { steps: 6 })
await page.mouse.up()
await check('pulling the thing answers too', async () => (await time())!.slice(4), [null])
await undo()
await check('and undo brings the question back', () => time(), [...HAND, '17.5'])

console.log('\n4. two people, and what is shut')
const other = await (await browser.createBrowserContext()).newPage()
other.setDefaultTimeout(8000)
await other.evaluateOnNewDocument('globalThis.__name = (f) => f')
await other.setViewport({ width: 1440, height: 900 })
await other.goto(WEB)
const email = `noe-${Date.now()}@fieldnote.example`
await call(other, 'POST', '/api/auth/sign-up/email', { email, password: 'fieldnote-demo-only', name: 'Noé Blanc' })
await call(page, 'POST', `/api/canvases/${frame.canvasId}/members`, { email })
await other.evaluate(() => Object.entries({ 'doop-locale': 'en', 'doop:onboarding': '{"dismissed":true}', 'doop:right-column': 'open' }).forEach(([key, value]) => localStorage.setItem(key, value)))
await other.goto(`${WEB}/c/${frame.canvasId}?frame=${frame.id}`)
await settings(other)
await other.waitForSelector(Q)
const maya = (await call(page, 'GET', '/api/auth/get-session')).user.name
await check('the other reads whom it asks, without yellow', async () => [await text(`${Q} [data-tune-asks="others"]`, other)(), await count('[data-title-asks], [data-row-asks]', other)()], [`asks ${maya}`, 0])
const held: { continue: () => Promise<void> }[] = []
await other.setRequestInterception(true)
other.on('request', (request) => (request.url().endsWith('/sliders/answer') ? void held.push(request) : void request.continue()))
await click('Move it', other)
await check('the answer of the other is on its way', () => held.length, 1)
await click('Keep mine')
await check('mine arrives first', async () => (await time())![4], null)
await held[0]!.continue()
await check('and the other reads it', async () => !!(await other.waitForSelector(`::-p-text(${maya} has already kept “Time” at 18:45.)`)), true)
await check('nothing more was changed', () => time(), [...HAND, null])
await wish(page, frame, '--time', '15', 'Three is brighter.')
await call(page, 'PATCH', `/api/frames/${frame.id}`, { locked: true })
const off = () => page.$$eval(`${Q} button`, (all) => all.map((el) => el.disabled))
await check('a locked frame: the two are off', off, [true, true])
await call(page, 'PATCH', `/api/frames/${frame.id}`, { locked: false })
await check('and on again', off, [false, false])

console.log('\n5. with several frames, the red and another hand')
await page.setViewport({ width: 1440, height: 900 })
const TITLE = slider('Title', 48, 'data-min="24" data-max="96" data-step="1" data-unit="px"')
const card = (value: number) => `<!doctype html><html><head>${TITLE.replace(':48}', `:${value}}`)}${slider('Mist', 40, 'data-min="0" data-max="100" data-step="1" data-unit="%"')}<style>
body{margin:0;background:#f3ead8;font-family:sans-serif}h1{margin:24px;font-size:calc(var(--title)*1px);white-space:nowrap;overflow:hidden;opacity:calc(1 - var(--mist)/200)}</style></head><body><h1>Boats at ten</h1></body></html>`
const first = await draw(page, 'Card', card(48), { width: 760, height: 300 })
const more = [await call(page, 'POST', `/api/canvases/${first.canvasId}/frames`, { name: 'Card 2', x: 900, y: 0, width: 760, height: 300, html: card(30) })]
more.push(await call(page, 'POST', `/api/canvases/${first.canvasId}/frames`, { name: 'Card 3', x: 0, y: 400, width: 760, height: 300, html: card(40) }))
await setByHand(page, first, '--title', '88')
await wish(page, first, '--title', '56', 'The title is easier to read beside the boats when it is a little smaller.')
const T = '[data-tune-row="--title"]'
const RED = `${T} [data-tune-break="past"]`
const QT = '[data-tune-question="--title"]'
const LOOK = process.env.LOOK
const look = async (on: Page, name: string) => { if (LOOK) await (await on.$('[data-right-column]'))!.screenshot({ path: `${LOOK}/${name}.png` as `${string}.png` }) }
/** The sentence, the question, the two buttons: one under the other, inside the column and not cut. */
const stacked = () => page.evaluate((row, question) => {
  const box = (el: Element) => el.getBoundingClientRect()
  const said = document.querySelector(`${row} [role="status"] p`)!
  const asked = document.querySelector(question)!
  const column = box(document.querySelector('[data-right-column]')!)
  const parts = [said, asked, ...asked.querySelectorAll('button')]
  return {
    column: Math.round(column.width),
    under: box(asked).top >= box(said).bottom && box(document.querySelector('[data-tune-row="--mist"]')!).top >= box(asked).bottom,
    inside: parts.every((el) => box(el).left >= column.left && box(el).right <= column.right && el.scrollWidth <= el.clientWidth + 1),
  }
}, T, QT)
for (const locale of ['en', 'pt-BR']) {
  await page.setViewport({ width: 901, height: 900 })
  /* the narrowest column there is: floating, with the rulers */
  await page.evaluate((locale) => Object.entries({ 'doop-locale': locale, 'doop:panel-layout': 'floating', 'doop:rulers': '1' }).forEach(([key, value]) => localStorage.setItem(key, value)), locale)
  await page.goto(`${WEB}/c/${first.canvasId}?frame=${first.id}`)
  await settings(page)
  await page.waitForSelector(RED, { timeout: 30_000 })
  await page.waitForSelector(QT)
  await check(`${locale}: the sentence in danger, then the question, both whole`, stacked, { column: 268, under: true, inside: true })
  await look(page, `red-${locale}`)
}
await page.evaluate(() => { localStorage.setItem('doop-locale', 'en'); localStorage.removeItem('doop:panel-layout'); localStorage.removeItem('doop:rulers') })
await page.setViewport({ width: 1440, height: 900 })
await page.goto(`${WEB}/c/${first.canvasId}?frame=${first.id}`)
await settings(page)
await page.waitForSelector(RED, { timeout: 30_000 })
const trial = async () => (await read(page, first)).checks?.sliders?.triedAt
const triedAt = await trial()
const press = async (words: string) => (await page.waitForSelector(`${QT} ::-p-xpath(.//button[.="${words}"])`))!.click()
await press('Keep mine')
await check('the question goes, the red stays', async () => [await count(QT)(), await count(RED)()], [0, 1])
await undo()
await check('it comes back, the red stays', async () => [await count(QT)(), await count(RED)()], [1, 1])
await wait(9000)
await check('nine seconds later, it was not tried again', async () => (await trial()) === triedAt, true)

await call(page, 'POST', `/api/canvases/${first.canvasId}/members`, { email })
other.removeAllListeners('request')
await other.setRequestInterception(false)
await other.goto(`${WEB}/c/${first.canvasId}?frame=${first.id}`)
await settings(other)
await other.waitForSelector(QT)
const at = (await (await other.$(`${T} [role="slider"]`))!.boundingBox())!
await other.bringToFront()
await other.mouse.move(at.x + 5, at.y + 5)
await other.mouse.down()
await other.mouse.move(at.x - 150, at.y + 5, { steps: 5 })
const areOff = () => page.$$eval(`${QT} button`, (all) => all.map((el) => el.disabled))
await check('another hand on it: its name, the cyan square, and the two answers are off', async () => [await text(`${T} [data-tune-hand]`)(), await count(`${T} [data-tune-wish]`)(), await areOff()], ['Noé Blanc', 1, [true, true]])
await look(page, 'hand')
await other.mouse.move(at.x + 20, at.y + 5, { steps: 5 })
await wait(400)
await look(page, 'hand-right')
await other.keyboard.press('Escape')
await other.mouse.up()
await check('given back: the two answers are there again', areOff, [false, false])

const titles = async () => Promise.all([first, ...more].map((one) => time(one, '--title')))
const before = await titles()
await page.goto(`${WEB}/c/${first.canvasId}`)
await settings(page)
await page.waitForSelector(`[data-tune="shared"] ${T}`)
await page.waitForSelector('[data-title-asks]')
await check('the row of three frames has no question and no cyan square, the name has its yellow one', async () => [await count('[data-tune-question], [data-tune-wish]')(), await count('[data-title-asks]')()], [0, 1])
await look(page, 'shared')
const all = (await (await page.$(`${T} [role="slider"]`))!.boundingBox())!
await page.mouse.move(all.x + 5, all.y + 5)
await page.mouse.down()
await page.mouse.move(all.x - 100, all.y + 5, { steps: 5 })
await page.mouse.up()
await check('one pull: one value in the three, and no question', async () => { const now = await titles(); return [new Set(now.map((one) => one![0])).size, now.map((one) => one![4])] }, [1, [null, null, null]])
await undo()
await check('one undo: each has all it had', titles, before)

console.log('\n6. the other places')
await page.goto(`${WEB}/c/${frame.canvasId}?frame=${frame.id}`)
const copy = await call(page, 'POST', `/api/canvases/${frame.canvasId}/frames`, { name: 'Copy', width: 800, height: 600, html: (await read(page, frame)).html })
await check('a copy has the value and no question', () => time(copy), [...HAND, null])
const code = await tool(page, 'export_frame_code', { frame_id: frame.id })
await check('nothing of it in what leaves Diazo', () => ['data-ask', 'data-refused', 'data-set-by'].filter((one) => code.includes(one)), [])
for (const width of [900, 390]) {
  await page.setViewport({ width, height: 900 })
  await page.reload()
  await page.waitForSelector('iframe[title="Sun"]')
  await wait(500)
  await check(`${width}px: none of it`, count('[data-tune-question], [data-title-asks], [data-row-asks], [data-grip-wish]'), 0)
}
await check('no error in the page', () => errors, [])
await browser.close()
console.log(bad ? `\n${bad} wrong` : '\nall right')
process.exitCode = bad ? 1 : 0
