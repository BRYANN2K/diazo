/* Throwaway. The things that sliders move, pulled on the demo: real pages, keys and server. */
import { readFileSync } from 'node:fs'
import { browser, call, draw, isOpen, middle, openTab, person, pull, slider, value, wait, WEB, zoomTo, type Point } from './kit.mts'

let bad = 0
/** Read until it is what it should be, for four seconds at most. */
async function check(what: string, read: () => Promise<unknown>, wanted: unknown) {
  const until = Date.now() + 4000
  let got: unknown
  do {
    got = await read().catch((error) => String(error).split('\n')[0])
    if (JSON.stringify(got) === JSON.stringify(wanted)) break
    await wait(60)
  } while (Date.now() < until)
  const right = JSON.stringify(got) === JSON.stringify(wanted)
  if (!right) bad++
  console.log(`${right ? 'ok ' : 'NO '} ${what}: ${JSON.stringify(got)}${right ? '' : `, not ${JSON.stringify(wanted)}`}`)
}
const PX = 'data-min="0" data-max="120" data-step="1" data-unit="px"'
const THINGS = `<!doctype html><html><head>
${slider('Time', 13, 'data-min="5" data-max="21" data-step="0.25" data-unit="time"')}
${slider('Water', 40, 'data-min="0" data-max="100" data-step="1" data-unit="%"')}
${slider('Corner', 20, PX)}${slider('Space', 20, 'data-min="0" data-max="60" data-step="1" data-unit="px"')}<style>
body{margin:0;height:100vh;position:relative;overflow:hidden;background:#f3ead8}
.sun{--turn:calc((var(--time) - 5) / 16 * 180deg);position:absolute;left:calc(400px - cos(var(--turn)) * 300px);top:calc(340px - sin(var(--turn)) * 280px);width:60px;height:60px;margin:-30px;border-radius:50%;background:#e0a030;transition:left .3s,top .3s}
.lake{position:absolute;left:40px;bottom:20px;width:200px;height:200px}.water{position:absolute;inset:auto 0 0;height:calc(var(--water) * 1%);background:#1f5c43}.water i{position:absolute;top:0;left:50%}
.card{position:absolute;left:300px;bottom:20px;width:240px;height:200px;background:#1f1f24;border-radius:calc(var(--corner) * 1px)}.card i{position:absolute;left:calc(var(--corner) * .293px);top:calc(var(--corner) * .293px)}
.two{position:absolute;left:600px;bottom:60px;width:160px;display:flex;justify-content:center;gap:calc(var(--space) * 1px)}.two b{width:40px;height:80px;background:#c94f3d}.two i{position:absolute;left:50%;top:50%}
</style></head><body><div class="sun" data-doop-grip="--time"></div><div class="lake"><div class="water"><i data-doop-grip="--water"></i></div></div>
<div class="card"><i data-doop-grip="--corner"></i></div><div class="two"><b></b><b></b><i data-doop-grip="--space"></i></div></body></html>`

const page = await person()
const errors: string[] = []
page.on('pageerror', (error) => errors.push(String(error)))
let saves = 0
page.on('request', (request) => void (request.method() === 'PATCH' && saves++))
const frame = await draw(page, 'Things', THINGS)
await page.waitForSelector('[data-grip="--time"]')
const there = (selector: string) => async () => !!(await page.$(selector))
const grips = () => page.$$eval('[data-grip]', (all) => all.length)
const text = (selector: string) => () => page.$eval(selector, (el) => [...el.children].map((one) => one.textContent).join(' | '))
const now = (variable: string) => () => value(page, 'Things', variable)
const saved = async (variable: string) =>
  ((await call(page, 'GET', `/api/frames/${frame.id}`)).html as string).split(`:root{${variable}:`)[1]!.split('}')[0]
const mod = await page.evaluate(() => (/mac/i.test(navigator.platform) ? 'Meta' : 'Control'))
const letGo = () => page.mouse.up()
const inside = async () => (await (await page.$('iframe[title="Things"]'))!.contentFrame())!

console.log('\n1. the squares')
await check('one for each of the four', grips, 4)
await check('11px', () => page.$eval('[data-grip="--time"]', (el) => Math.round(el.getBoundingClientRect().width)), 11)
await check('no Tab stop, hidden from a screen reader', () => page.$$eval('[data-frame-grips]:not([aria-hidden="true"]), [data-frame-grips] :is(button, [tabindex])', (all) => all.length), 0)

console.log('\n11. the line, before the first pull')
await check('it counts the rows', text('[data-tune-says]'), '4 sliders | Pull one, or pull the thing itself on the page.')
await check('said once', () => page.$eval('[data-tune-said]', (el) => el.textContent), '4 sliders. Pull one, or pull the thing itself on the page.')

console.log('\n4, 6, 10. the sun, along its arc')
await zoomTo(page, 1)
const sun = await middle(page, '--time')
await page.mouse.move(sun.x + 11, sun.y)
await check('a label under the pointer', text('[data-grip-label]'), 'Time | 13:00')
/* 17:00 is a quarter of a turn further: 212px right, 82px down */
await pull(page, '--time', { x: 300 * Math.SQRT1_2, y: 280 * (1 - Math.SQRT1_2) })
await check('the thing follows', now('--time'), '17')
await check('the label too', text('[data-grip-label]'), 'Time | 17:00')
await check('the row too', () => page.$eval('[data-tune-row="--time"] [role="slider"]', (el) => el.getAttribute('aria-valuenow')), '17')
await check('dots, and a dashed outline', async () => [await there('[data-grip-path]')(), await there('[data-grip-outline]')()], [true, true])
await check('the line', async () => (await text('[data-tune-says]')()).replace(/(⌘|Ctrl\+)Z/, 'KEY'), 'Time | Let go, it is kept. KEY goes back.')
await check('nothing saved yet', async () => saves, 0)
await letGo()
await check('one save', async () => [await saved('--time'), saves], ['17', 1])
await check('the line goes and does not come back', there('[data-tune-says]'), false)
await page.keyboard.down(mod)
await page.keyboard.press('z')
await page.keyboard.up(mod)
await check('⌘Z goes back', () => saved('--time'), '13')

console.log('\n9. the three zooms')
for (const [zoom, name] of [[0.25, '25%'], [1, '100%'], [2, '200%']] as const) {
  await zoomTo(page, zoom)
  if (zoom === 2) {
    const at = await middle(page, '--water')
    await page.mouse.wheel({ deltaX: at.x - 706, deltaY: at.y - 450 })
    await wait(300)
  }
  await pull(page, '--water', { x: 0, y: -60 * zoom })
  await check(`the water, 30 up at ${name}`, async () => Math.abs(Number(await now('--water')()) - 70) <= Math.max(1, 0.5 / zoom), true)
  await page.keyboard.press('Escape')
  await letGo()
  await check('Esc gives it back', now('--water'), '40')
}

console.log('\n7, 8. what hardly moves, the keys, a press that goes nowhere')
await zoomTo(page, 1)
await wait(200)
const at = await middle(page, '--space')
await page.mouse.wheel({ deltaX: at.x - 706, deltaY: at.y - 450 })
await wait(300)
await pull(page, '--space', { x: 40, y: 0 })
await check('the space, 40px right of 240', now('--space'), '30')
await check('no dots', there('[data-grip-path]'), false)
await page.keyboard.press('Escape')
await letGo()
await page.keyboard.down('Shift')
await pull(page, '--space', { x: 60, y: 0 })
await check('Shift, ten at a time', now('--space'), '40')
await page.keyboard.up('Shift')
await page.keyboard.press('Escape')
await letGo()
await page.keyboard.down('Alt')
await pull(page, '--space', { x: 200, y: 0 })
await check('Alt, ten times slower', now('--space'), '25')
await page.keyboard.press('Escape')
await page.keyboard.up('Alt')
await letGo()
const before = saves
const space = await middle(page, '--space')
await page.mouse.click(space.x, space.y)
await wait(400)
await check('a press alone picks nothing, saves nothing', async () => [await grips(), saves - before], [4, 0])
await page.mouse.click(space.x, space.y, { button: 'right' })
await check('a right click has the menu', there('[role="menu"]'), true)
/* the menu picked the thing under it, as it does without a square: back to the frame */
await page.keyboard.press('Escape')
await page.reload()
await page.waitForSelector('[data-grip="--space"]')
await wait(1200)

console.log('\n2. when there is none')
for (const [style, gone] of [['.sun{display:none}', 'display: none'], ['.sun{visibility:hidden}', 'visibility: hidden'], ['body .card{opacity:0}', 'opacity 0'], ['.sun{left:-60px!important}', 'past the edge']] as const) {
  await (await inside()).evaluate((css) => document.head.insertAdjacentHTML('beforeend', `<style id="t">${css}</style>`), style)
  await check(gone, grips, 3)
  await (await inside()).evaluate(() => document.querySelector('#t')!.remove())
  await check('and back', grips, 4)
}
await page.keyboard.press('h')
await check('the hand', grips, 0)
await page.keyboard.press('v')
await check('Select', grips, 4)
await page.mouse.click((await middle(page, '--space')).x, (await middle(page, '--space')).y, { count: 2 })
await check('an element picked by a double click', grips, 0)
await page.keyboard.press('Escape')

console.log('\n2. a film that plays, on the same page')
const film = '[data-slot="motion-timeline"]'
/* Esc let go of the frame too: the page again, with the frame picked */
const address = `${WEB}/c/${frame.canvasId}?frame=${frame.id}`
await page.goto(address)
await page.waitForSelector('[data-grip="--time"]')
await wait(1200)
await page.locator('[data-canvas-title] [aria-haspopup="menu"]').click()
for (const name of ['View', 'Motion'])
  await page.locator(`::-p-xpath(//*[starts-with(@role,"menuitem")][starts-with(.,"${name}")])`).click()
await page.locator(`${film} ::-p-text(Start a film)`).click()
await page.waitForSelector(`${film} [aria-label="Play"]:enabled`)
await check('its timeline is open', grips, 4)
await page.click(`${film} [aria-label="Play"]`)
await check('it plays', async () => [await there(`${film} [aria-label="Pause"]`)(), await grips()], [true, 0])
await page.click(`${film} [aria-label="Pause"]`)
await check('it stops', grips, 4)
await page.click(`${film} [aria-label="Close the timeline"]`)
await page.waitForSelector(film, { hidden: true })

console.log('\n10. what the hand says, with the line of Ask open, then with Agent open')
type Box = { left: number; top: number; right: number; bottom: number }
const boxOf = (selector: string): Promise<Box> => page.$eval(selector, (el) => el.getBoundingClientRect().toJSON())
const meet = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
/** Whether nothing lies on it: it is what one meets at its corners and in its middle, once it takes the pointer. */
const isClear = (selector: string) =>
  page.$eval(selector, (el) => {
    const all = [el, ...el.querySelectorAll('*')] as HTMLElement[]
    const kept = all.map((one) => one.style.pointerEvents)
    for (const one of all) one.style.pointerEvents = 'auto'
    const { left, top, right, bottom } = el.getBoundingClientRect()
    const places = [[left + 4, top + 4], [right - 4, top + 4], [left + 4, bottom - 4], [right - 4, bottom - 4], [(left + right) / 2, (top + bottom) / 2]] as const
    const clear = places.every(([x, y]) => el.contains(document.elementFromPoint(x, y)))
    all.forEach((one, n) => (one.style.pointerEvents = kept[n]!))
    return clear
  })
const clearBoth = async () => [await isClear('[data-grip-label]'), await isClear('[data-tune-says="pull"]')]
const blackLines = () => page.$$eval('[data-tool-line], [data-tune-says], [data-ask-hint], [data-comment-line]', (all) => all.length)
/** Move the canvas until this square is there on the screen. */
async function bring(variable: string, x: number, y: number) {
  const at = await middle(page, variable)
  await page.mouse.move(706, 450)
  await page.mouse.wheel({ deltaX: at.x - x, deltaY: at.y - y })
  await wait(400)
}
/* the frame is taller than the room: the line of Ask stands on the bar, over the frame, just under the water */
await zoomTo(page, 1.4)
await bring('--water', 706, 660)
await page.click('[data-ask]')
await page.waitForSelector('[data-ask-beside][data-side]')
await wait(500)
const asks = await boxOf('[data-ask-beside]')
const low = await middle(page, '--water')
await page.mouse.move(low.x, low.y)
await check('the line of Ask is open, and the label under the pointer is clear of it', async () => [await there('[data-ask-beside]')(), await isClear('[data-grip-label]')], [true, true])
await pull(page, '--water', { x: 0, y: 130 })
await check('the press closes it, and pulls', async () => [await there('[data-ask-beside]')(), await now('--water')()], [false, '0'])
await check('the label is where it stood', async () => meet(await boxOf('[data-grip-label]'), asks), true)
await check('nothing on the label, nor on the line of the pull', clearBoth, [true, true])
await check('one black line', blackLines, 1)
await page.keyboard.press('/')
await wait(200)
await check('its key opens nothing while one pulls', there('[data-ask-beside]'), false)
await page.keyboard.press('Escape')
await letGo()
await check('Esc gives it back', now('--water'), '40')
await zoomTo(page, 1)
await bring('--space', 1108, 450)
await openTab(page, 'Agent')
await pull(page, '--space', { x: 40, y: 0 })
await check('Agent is open, and stays open', () => isOpen(page, 'Agent'), true)
await check('it pulls', now('--space'), '30')
await check('nothing on the label, nor on the line of the pull', clearBoth, [true, true])
await check('neither reaches the column', async () => {
  const column = await boxOf('[data-right-column]')
  return [meet(await boxOf('[data-grip-label]'), column), meet(await boxOf('[data-tune-says="pull"]'), column)]
}, [false, false])
await page.keyboard.press('Escape')
await letGo()
await check('Esc gives it back', now('--space'), '20')
await page.goto(address)

console.log('\n11. a colour and a word')
const other = await person()
await draw(other, 'Others', `<!doctype html><html><head><style data-doop-slider="Paint" data-kind="colour" data-options="#1f5c43,#c94f3d">:root{--paint:#1f5c43}</style><style data-doop-slider="Sign" data-kind="word">:root{--sign:"Brightside"}</style></head><body><p data-doop-grip="--paint">Paint</p></body></html>`)
await check('counted, with no square', () => other.$$eval('[data-tune-says] > *, [data-grip]', (all) => all.map((el) => el.textContent)), ['2 sliders', 'Pull one at the right.'])
const counted = () => other.$$eval('[data-tune-says] > :first-child', (all) => all.map((el) => el.textContent))
const paint = (at: number) => other.click(`[data-tune-row="--paint"] [aria-posinset="${at}"]`)
await paint(1)
await wait(400)
await check('the colour it has already changes nothing: the sentence stays', counted, ['2 sliders'])
await paint(2)
await check('another colour: it goes', counted, [])
await other.reload()
await openTab(other, 'Settings')
await other.waitForSelector('[data-tune-row="--paint"]')
await wait(1200)
await check('nor is it there at the next visit', counted, [])

console.log('\n8. at 900px')
const small = await person(900)
await small.goto(address)
await small.waitForSelector('iframe[title="Things"]')
await wait(1500)
await check('no square, no line', () => small.$$eval('[data-grip], [data-tune-says]', (all) => all.length), 0)

console.log('\n9. turned by 30 degrees')
await call(page, 'PATCH', `/api/frames/${frame.id}`, { rotation: 30 })
await page.reload()
await page.waitForSelector('[data-grip="--water"]')
await zoomTo(page, 1)
const rad = Math.PI / 6
const up: Point = { x: 60 * Math.sin(rad), y: -60 * Math.cos(rad) }
await pull(page, '--water', up)
await check('the water, 30 up along the turned frame', async () => Math.abs(Number(await now('--water')()) - 70) <= 1, true)
await page.keyboard.press('Escape')
await letGo()

console.log('\nmeasures')
/* 300 KB of HTML, four things */
const rows = Array.from({ length: 2600 }, (_, n) => `<div class="r" style="padding:1px;color:#333333"><span>Row ${n}</span> <b>of a long page with many things</b></div>`).join('')
const big = await person()
const long = await draw(big, 'Things', THINGS.replace('</body>', `<section style="position:absolute;top:600px">${rows}</section></body>`))
await big.waitForSelector('[data-grip="--time"]')
const bigFrame = (await (await big.$('iframe[title="Things"]'))!.contentFrame())!
const look = await bigFrame.evaluate(async () => {
  /* what one look costs: the calls it makes, at the place where the browser makes them */
  const times: number[] = []
  const real = window.requestAnimationFrame
  window.requestAnimationFrame = (done) => real((at) => { const from = performance.now(); done(at); times.push(performance.now() - from) })
  await new Promise((done) => setTimeout(done, 2000))
  window.requestAnimationFrame = real
  times.sort((a, b) => a - b)
  return { looks: times.length, half: times[times.length >> 1], most: times.at(-1) }
})
console.log(`   ${Math.round((long.html as string).length / 1000)} KB: a look takes ${look.half} ms at the middle, ${look.most} ms at most, over ${look.looks} looks`)
const heard = await big.evaluate(async () => {
  let count = 0
  addEventListener('message', (event) => void (event.data?.type === 'doop:grips-moved' && count++))
  await new Promise((done) => setTimeout(done, 1000))
  return count
})
await check('nothing is sent while nothing moves', async () => heard, 0)
/** Press on a thing, and hear how long the frame took to try its values. */
const trial = async (on: typeof big, variable: string) => {
  await on.evaluate(() => {
    addEventListener('message', (event) => {
      if (event.data?.type === 'doop:grip-path-result') Object.assign(window, { path: event.data.path })
    })
  })
  const from = await middle(on, variable)
  await on.mouse.move(from.x, from.y)
  await on.mouse.down()
  const path = (await (await on.waitForFunction(() => (window as any).path)).jsonValue()) as { ms: number; places: unknown[] }
  await on.mouse.up()
  return `${Math.round(path.ms)} ms for ${path.places.length} places`
}
console.log(`   ${Math.round((long.html as string).length / 1000)} KB: a press takes ${await trial(big, '--time')}`)
const doc = readFileSync('docs/sliders.md', 'utf8')
const sky = [...doc.matchAll(/```html\n(<!doctype html>[^]*?)```/g)].map(([, html]) => html!)[1]!
const script = await person()
await draw(script, 'Sky', sky)
await script.waitForSelector('[data-grip="--time"]')
console.log(`   the sky of docs/sliders.md, drawn by a script: a press takes ${await trial(script, '--time')}`)
const slow = await person()
await draw(slow, 'Slow', sky.replace("draw(Number(event.detail.value))", "{ const t = performance.now(); while (performance.now() - t < 30); draw(Number(event.detail.value)) }"))
await slow.waitForSelector('[data-grip="--time"]')
console.log(`   the same with 30 ms of work for each value: a press takes ${await trial(slow, '--time')}`)

await check('no error in the page', async () => errors, [])
await browser.close()
console.log(bad ? `\n${bad} NO` : '\nall right')
process.exitCode = bad ? 1 : 0
