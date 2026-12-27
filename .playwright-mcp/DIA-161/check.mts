/* Throwaway. One slider of several frames, pulled on the demo: real pages, keys and server. One line for each thing. */
import type { Page } from 'puppeteer-core'
import { browser, call, chord, COLOURS, draw, person, pick, pull, row, saved, settings, square, three, wait, type Any } from './kit.mts'

let bad = 0
/** Read until it is what it should be, for five seconds at most. */
async function check(what: string, read: () => Promise<unknown>, wanted: unknown) {
  const until = Date.now() + 5000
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
const other = (name: string, kind: string, value: string, options = '') =>
  `<style data-doop-slider="${name}" data-kind="${kind}" ${options && `data-options="${options}"`} data-by="Claude Code">:root{--${name.toLowerCase()}:${value}}</style>`
const html = (corners: number, more = '', colour = COLOURS[0]) =>
  `<!doctype html><html><head>${three(corners, 18, colour)}${more}<style>body{margin:0;background:#f3ead8}.c{margin:40px;height:120px;background:var(--colour);border-radius:calc(var(--corners)*1px)}</style></head><body><div class="c"></div></body></html>`
const line = (count: number, make: (at: number) => string) =>
  Array.from({ length: count }, (_, at) => ({ name: `Page ${at + 1}`, x: at * 340, html: make(at) }))
const text = (page: Page, selector: string) => page.$eval(selector, (el) => el.textContent)
const number = (page: Page) => text(page, `${row()} [data-tune-number]`)
const heads = (page: Page) => page.$$eval('[data-right-column] [id$="-content-settings"] h3', (all) => all.map((el) => el.textContent))
const said = (page: Page) => text(page, '[data-tune-says="pull"] [data-tune-how]')
const now = (page: Page) => page.$eval(square(), (el) => el.getAttribute('aria-valuenow'))
const drawn = async (page: Page, name: string) =>
  (await (await page.$(`iframe[title="${name}"]`))!.contentFrame())!.$eval('.c', (el) => getComputedStyle(el).borderTopLeftRadius)
const patches = (page: Page) => {
  const all: string[] = []
  page.on('request', (one) => {
    if (one.method() === 'PATCH') all.push(one.url().split('/').pop()!)
  })
  return all
}

const page = await person()
const sent = patches(page)

/* ---- 1 to 3, 5 to 12: four frames, three of them picked ---- */
let canvas = await draw(page, 'Four', line(4, (at) => html([12, 20, 12, 10][at]!)))
await check('3. nothing picked, the group of the page', () => heads(page), ['Background', 'Tune the whole app'])
await check('3. it speaks of the four', () => number(page), '10 to 20px')
await pick(page, 3)
await check('2. three picked: how many, then "Tune"', () => text(page, '[data-right-column]').then((all) => /3 frames[\s\S]*Tune/.test(all!)), true)
await check('5. the two values', () => number(page), '12 to 20px')
await check('5. the square is on the highest', () => now(page), '20')
await page.hover(square())
await check('7. under the pointer', () => page.$$eval('[data-slot="tooltip"]', (all) => all.map((el) => el.firstChild?.textContent)), ['20px, as Claude Code left it'])
sent.length = 0
await pull(page, 0.25)
const pulled = (await now(page))!
await check('10. the hand starts from the highest', async () => Number(pulled) > 25, true)
await check('9. frame 1 follows', () => drawn(page, 'Page 1'), `${pulled}px`)
await check('9. frame 3 follows', () => drawn(page, 'Page 3'), `${pulled}px`)
await check('9. frame 4, not picked, does not', () => drawn(page, 'Page 4'), '10px')
await check('11. the line above the bar', () => said(page), 'The 3 frames follow while you pull.')
await check('9. nothing is sent while one pulls', async () => sent.length, 0)
await page.mouse.up()
await check('9. all three are saved, and only they', () => saved(page, canvas.id), [pulled, pulled, pulled, '10'])
await check('9. one save for each', async () => [sent.length, new Set(sent).size], [3, 3])
await check('7. the square is yours', () => page.$eval(square(), (el) => (el as HTMLElement).dataset.tuneSquare), 'you')
await chord(page, 'z')
await check('12. ⌘Z: each its own', () => saved(page, canvas.id), ['12', '20', '12', '10'])
await chord(page, 'z', true)
await check('12. ⇧⌘Z: all again', () => saved(page, canvas.id), [pulled, pulled, pulled, '10'])
await chord(page, 'z')
await check('12. ⌘Z again', () => saved(page, canvas.id), ['12', '20', '12', '10'])
await page.focus(square())
await page.keyboard.press('ArrowRight')
await check('10. an arrow goes on from the highest', () => saved(page, canvas.id), ['21', '21', '21', '10'])
await chord(page, 'z')
await check('12. back', () => saved(page, canvas.id), ['12', '20', '12', '10'])
await page.click(`${row()} [data-tune-number]`)
await check('10. a click on the two values opens an empty field', () => page.$eval(`${row()} input`, (el) => (el as HTMLInputElement).value), '')
await page.keyboard.type('30')
sent.length = 0
await page.keyboard.press('Enter')
await check('10. what is typed goes to all', () => saved(page, canvas.id), ['30', '30', '30', '10'])
await page.keyboard.press('Escape')
await page.mouse.click(700, 80)

/* ---- 8: the tick ---- */
canvas = await draw(page, 'Tick', line(3, () => html(12)))
await page.waitForSelector(square())
await check('8. no tick while nothing has changed', () => page.$(`${row()} [data-tune-tick]`).then(Boolean), false)
await pull(page, 0.25)
await page.mouse.up()
await check('8. a tick once one has', () => page.waitForSelector(`${row()} [data-tune-tick]`).then(Boolean), true)
const tick = (await (await page.$(`${row()} [data-tune-tick]`))!.boundingBox())!
await page.mouse.click(tick.x + tick.width / 2, tick.y + tick.height / 2)
await check('8. a click on it brings all back', () => saved(page, canvas.id), ['12', '12', '12'])

/* ---- 5, 8, 10: the four other kinds, when they do not agree ---- */
const kinds = (season: string, birds: string, sign: string) =>
  other('Season', 'choice', season, 'Summer,Winter') + other('Birds', 'switch', birds) + other('Sign', 'word', `"${sign}"`)
canvas = await draw(page, 'Kinds', line(2, (at) => html(12, at ? kinds('winter', 'on', 'Two') : kinds('summer', 'off', 'One'), COLOURS[at])))
await page.waitForSelector(row('birds'))
const chosen = (name: string) => page.$$eval(`${row(name)} [aria-checked="true"]`, (all) => all.length)
await check('5. no colour is chosen', () => chosen('colour'), 0)
await check('5. no option is chosen', () => chosen('season'), 0)
await check('5. the switch says mixed', () => text(page, row('birds')).then((all) => all!.includes('mixed')), true)
await check('5. the word is an empty field that says mixed', () => page.$eval(`${row('sign')} input`, (el) => [(el as HTMLInputElement).value, (el as HTMLInputElement).placeholder]), ['', 'mixed'])
await page.click(`${row('birds')} [role="switch"]`)
await check('10. the first press turns all on', () => saved(page, canvas.id, 'birds'), ['on', 'on'])
await page.click(`${row('colour')} [role="radio"]:nth-of-type(3)`)
await check('9. a colour goes to both', () => saved(page, canvas.id, 'colour').then((all) => new Set(all).size), 1)
await check('8. its 8px square, now that they agree', () => page.$(`${row('colour')} [data-tune-setter]`).then(Boolean), true)
await page.click(`${row('sign')} input`)
await page.keyboard.type('Three')
await page.keyboard.press('Enter')
await check('9. a word goes to both', () => saved(page, canvas.id, 'sign'), ['"Three"', '"Three"'])

/* ---- 1, 6: what is shared, and what is not ---- */
const ends = (low: number, high: number, step: number, unit: string, value: number) =>
  `<!doctype html><html><head><style data-doop-slider="Size" data-min="${low}" data-max="${high}" data-step="${step}" data-unit="${unit}">:root{--size:${value}}</style></head><body></body></html>`
await draw(page, 'Ends', [
  { name: 'A', x: 0, html: ends(0, 40, 1, 'px', 20) },
  { name: 'B', x: 340, html: ends(10, 60, 5, 'px', 30) },
])
await page.waitForSelector(row('size'))
await check('6. the ends that suit both', () => page.$eval(square('size'), (el) => [el.getAttribute('aria-valuemin'), el.getAttribute('aria-valuemax')]), ['10', '40'])
await draw(page, 'Units', [
  { name: 'A', x: 0, html: ends(0, 40, 1, 'px', 20) },
  { name: 'B', x: 340, html: ends(0, 40, 1, '%', 30) },
])
await wait(1500)
await check('3. nothing shared, no group', () => heads(page), ['Background'])
await pick(page, 2)
await check('2. nothing shared, only how many', () => page.$('[data-tune]').then(Boolean), false)

/* ---- 4, 11, 13: five on a page, one hidden, one locked, one approved, one that the server refuses ---- */
canvas = await draw(page, 'Five', line(5, () => html(12)))
const [first, second, third, , fifth] = canvas.frames as Any[]
await call(page, 'PATCH', `/api/frames/${fifth!.id}`, { hidden: true })
await call(page, 'PATCH', `/api/frames/${first!.id}`, { locked: true })
await call(page, 'PUT', `/api/frames/${second!.id}/approval`, { status: 'ready_for_dev', expectedUpdatedAt: second!.updatedAt })
await page.reload()
await settings(page)
await page.waitForSelector(square())
let refuse = true
await page.setRequestInterception(true)
page.on('request', (one) =>
  refuse && one.method() === 'PATCH' && one.url().endsWith(third!.id)
    ? void one.respond({ status: 403, contentType: 'application/json', body: '{"error":"no"}' })
    : void one.continue(),
)
await pull(page, 0.25)
const five = (await now(page))!
await check('4, 11. the hidden one counts, the locked one does not', () => said(page), 'The 4 frames follow while you pull. 1 of them is approved, and goes back to review.')
await page.mouse.up()
await check('13. the others keep the new value', () => saved(page, canvas.id), ['12', five, '12', five, five])
await check('13. one notice names it', () => page.$eval('body', (el) => el.innerText.includes('“Corners” could not be changed in Page 3.')), true)
await check('11. the approved one goes back to review', () => call(page, 'GET', `/api/frames/${second!.id}`).then((one) => one.approval?.status), 'needs_review')
refuse = false

/* ---- a frame taken from under the hand ---- */
await pull(page, 0.1)
const kept = (await now(page))!
await call(page, 'PATCH', `/api/frames/${second!.id}`, { locked: true })
await check('4. locked under the hand, it leaves the row', () => said(page), 'The 3 frames follow while you pull.')
await page.mouse.up()
await check('4. and is not written', () => saved(page, canvas.id), ['12', five, kept, kept, kept])

/* ---- one that has the value is not written ---- */
canvas = await draw(page, 'Same', line(3, (at) => html(at === 1 ? 30 : 12)))
const same = canvas.frames[1]!
await call(page, 'PUT', `/api/frames/${same.id}/approval`, { status: 'ready_for_dev', expectedUpdatedAt: same.updatedAt })
await page.waitForSelector(square())
sent.length = 0
await page.click(`${row()} [data-tune-number]`)
await page.keyboard.type('30')
await page.keyboard.press('Enter')
await check('9. all have 30', () => saved(page, canvas.id), ['30', '30', '30'])
await check('9. two saves: one had it already', async () => sent.length, 2)
await check('9. and that one stays approved', () => call(page, 'GET', `/api/frames/${same.id}`).then((one) => one.approval?.status), 'ready_for_dev')

/* ---- 15: a phone ---- */
for (const width of [900, 390]) {
  const small = await person(width)
  await small.goto(page.url())
  await small.waitForSelector('[data-frame-name]')
  await wait(1200)
  await check(`15. no row for several at ${width}px`, () => small.$('[data-tune]').then(Boolean), false)
}
console.log(bad ? `${bad} NO` : 'all right')
await browser.close()
process.exitCode = bad ? 1 : 0
