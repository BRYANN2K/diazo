/* Throwaway. A slider that is asked for, on the demo: real pages, keys and server, and an agent of this script. One line
   for each thing. */
import type { Page } from 'puppeteer-core'
process.env.ACCOUNT ??= 'nora'
const { browser, call, connect, does, draw, oneSlider, person, pick, puts, script, settings, StubRefusal, wait, WEB } = await import('./kit.mts')
type Any = Record<string, any>

let bad = 0
/** Read until it is what it should be, for eight seconds at most. */
async function check(what: string, read: () => Promise<unknown>, wanted: unknown, ms = 8000) {
  const until = Date.now() + ms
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
const html = (...names: string[]) =>
  `<!doctype html><html><head>${names.map((one) => oneSlider(one)).join('')}</head><body style="margin:0;background:#f3ead8"><h1>Lake</h1></body></html>`
const one = (name: string, x: number, body: string, more: Any = {}) => ({ name, x, html: body, ...more })
const texts = (page: Page, selector: string) =>
  page.$$eval(selector, (all) => all.map((el) => (el as HTMLElement).innerText.replace(/\s+/g, ' ').trim()))
const has = async (page: Page, selector: string) => !!(await page.$(selector))
const rows = (page: Page) => page.$$eval('[data-tune-row]', (all) => all.map((el) => (el as HTMLElement).dataset.tuneRow))
const asks = (page: Page) => texts(page, '[data-tune-ask]')
const focus = (page: Page, selector: string) => page.evaluate((selector) => !!document.activeElement?.matches(selector), selector)
const off = (page: Page, selector: string) =>
  page.$eval(selector, (el) => [el.getAttribute('aria-disabled'), document.getElementById(el.getAttribute('aria-describedby') ?? '')?.textContent ?? null])
const PLUS = '[data-tune-plus]'
const SOME = '[data-tune-some]'
const FIELD = '[data-tune-field] input'
const LINE = '[data-tune-says="ask"]'
const HOW = 'Diazo makes the slider, and tries it from one end to the other.'
const sent: Any[] = []
const listen = (page: Page) =>
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().endsWith('/chat')) sent.push(JSON.parse(request.postData() ?? '{}'))
  })
const pickOne = async (page: Page, name: string) => {
  await page.keyboard.press('Escape')
  const all = await page.$$('[data-frame-name]')
  for (const el of all) if ((await el.evaluate((el) => el.textContent))?.includes(name)) return void (await el.click())
}
async function ask(page: Page, words: string) {
  await page.click(PLUS)
  await page.waitForSelector(FIELD)
  await page.keyboard.type(words)
  await page.keyboard.press('Enter')
}
const runsOf = async (page: Page, id: string) => (await call(page, 'GET', `/api/canvases/${id}/runs`)) as Any[]

await script(async () => {
const page = await person()
listen(page)
await connect(page)

/* ---- where one can ask ---- */
let canvas = await draw(page, 'Lake', [
  one('Lake', 0, html('Water')),
  one('Empty', 340, html()),
  one('Locked', 680, html('Water')),
])
const [lake, empty, locked] = canvas.frames
await call(page, 'PATCH', `/api/frames/${locked!.id}`, { locked: true })
await pickOne(page, 'Lake')
await check('1. "+" beside "Tune"', () => page.$eval(PLUS, (el) => [el.parentElement!.textContent!.startsWith('Tune'), el.getAttribute('aria-label')]), [true, 'Ask for a slider'])
/* a click on its name does not pick a locked one: its link does */
await page.goto(`${WEB}/c/${canvas.id}?frame=${locked!.id}`)
await settings(page)
await page.waitForSelector('[data-tune-row="--water"]')
await check('1. off in a locked frame', () => off(page, PLUS), ['true', 'This frame is locked'])
/* that link moved the camera */
await page.goto(`${WEB}/c/${canvas.id}`)
await settings(page)
await page.waitForSelector('[data-frame-name]')
await pickOne(page, 'Empty')
await check('3. a frame without a slider', () => texts(page, '[data-tune-none]'), ['No sliders on this page yet. Give me some'])

/* ---- the field ---- */
await pickOne(page, 'Lake')
await page.waitForSelector('[data-tune-row="--water"]')
await page.click(PLUS)
await check('1. the cursor is in the field', () => focus(page, FIELD), true)
await check('1. under it', () => texts(page, '[data-tune-field] p'), ['Say what you want to pull.'])
await check('2. the line above the bar, before a letter', () => texts(page, LINE), [`Enter ${HOW}`])
await page.keyboard.press('Enter')
await check('1. empty, it sends nothing', async () => sent.length, 0)
await page.keyboard.type('x'.repeat(70))
await check('1. sixty letters at most', () => page.$eval(FIELD, (el) => (el as HTMLInputElement).value.length), 60)
await page.keyboard.press('Escape')
await check('1. Esc closes it, and "+" has the focus', async () => [await has(page, FIELD), await focus(page, PLUS)], [false, true])

/* ---- birds, then clouds behind it ---- */
let free = () => {}
const held = new Promise<void>((done) => (free = done))
let answered = false
does({
  birds: { draws: async (since) => (since.length ? { text: 'Done.' } : (await held, puts(lake!.id, 'Flock'))) },
  clouds: {
    draws: (since) => {
      if (since.length) return { text: 'Done.' }
      if (answered) return puts(lake!.id, 'Clouds')
      answered = true
      return { calls: [{ name: 'ask_question', args: { question: 'Which sky?', options: ['Morning', 'Evening'] } }] }
    },
  },
})
const place = () => page.$eval('iframe[title="Lake"]', (el) => JSON.stringify(el.getBoundingClientRect()))
const before = await place()
await page.click(PLUS)
await page.keyboard.type('birds')
await check('2. the line has what one types', () => texts(page, LINE), [`birds Enter ${HOW}`])
await page.keyboard.press('Enter')
await check('6. its row', () => asks(page), ['birds Diazo makes it'])
await check('6. a dashed line without a square', () => page.$eval('[data-tune-ask]', (el) => [!!el.querySelector('[data-tune-dashes]'), !!el.querySelector('[role="slider"]')]), [true, false])
await check('5. what was sent', async () => sent.map(({ text, context, threadId }) => [text, context, threadId ?? null]), [['A slider for birds.', { frames: [lake!.id] }, null]])
await ask(page, 'clouds')
await check('6. two, and whose turn it is', () => asks(page), ['birds Diazo makes it', 'clouds Diazo makes it next'])
await check('6. the cyan square blinks, the white one does not', () => page.$$eval('[data-tune-wait] > :first-child', (all) => all.map((el) => getComputedStyle(el).animationName !== 'none')), [true, false])
await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }])
await check('6. both still, for who asked for less motion', () => page.$$eval('[data-tune-wait] > :first-child', (all) => all.map((el) => getComputedStyle(el).animationName !== 'none')), [false, false])
await page.emulateMediaFeatures([])
await check('5. neither the camera nor the tab moved', async () => [(await place()) === before, await has(page, '[data-ask-thread]')], [true, false])
await pickOne(page, 'Empty')
await check('7. another frame has none of them', () => asks(page), [])
await page.reload()
await settings(page)
await page.waitForSelector('[data-frame-name]')
await pickOne(page, 'Lake')
await check('7. after a reload they are there', () => asks(page), ['birds Diazo makes it', 'clouds Diazo makes it next'])
const also = await person(1440)
await also.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('doop:slider-ask:')).forEach((key) => localStorage.removeItem(key)))
await also.goto(`${WEB}/c/${canvas.id}?frame=${lake!.id}`)
await settings(also)
await also.waitForSelector('[data-tune-row="--water"]')
await check('7. another browser has none', () => asks(also), [])
free()
await check('8. the slider comes', () => rows(page), ['--water', '--flock'])
await check('8. with a cyan square', () => page.$eval('[data-tune-row="--flock"] [role="slider"]', (el) => (el as HTMLElement).dataset.tuneSquare), 'agent')
await check('9. its row went, the other asks', () => asks(page), ['No slider for clouds Which sky? Morning Evening'])
await page.click('[data-tune-ask] [data-run-option="Evening"]')
await check('9. one press answers, and the slider comes', () => rows(page), ['--water', '--flock', '--clouds'])
await check('8. no row is left', () => asks(page), [])
await check('two requests, two runs', async () => [sent.length, (await runsOf(page, canvas.id)).length], [2, 2])

/* ---- a question without a choice, a plan, none, a failure ---- */
does({ wind: { chats: { calls: [{ name: 'ask_in_chat', args: { question: 'From where does it blow?' } }] } } })
await ask(page, 'wind')
await check('9. a question without a choice', () => asks(page), ['No slider for wind From where does it blow? Answer in Agent'])
await page.click('[data-tune-thread]')
await check('9. one press opens it in Agent', () => has(page, '[data-ask-thread]'), true)
await settings(page)
does({ snow: { chats: { calls: [{ name: 'propose_plan', args: { summary: 'Snow', screens: [{ name: 'Snow', width: 800, height: 600, outline: 'Snow' }] } }] } } })
await ask(page, 'snow')
await check('9. a plan waits in Agent', async () => (await asks(page)).at(-1), 'snow A plan waits in Agent. Open it in Agent')
does({ trees: { chats: { text: 'There is no tree on this page, <b>so</b> there is nothing to move.' } } })
await ask(page, 'trees')
await check('10. it ends without one', async () => (await asks(page)).at(-1), 'No slider for trees There is no tree on this page, <b>so</b> there is nothing to move.')
does({ boats: { draws: (since) => (since.length ? { text: 'Done.' } : { calls: [{ name: 'edit_frame_html', args: { frame_id: lake!.id, find: '</head>', replace: `${oneSlider('Boats', 'many')}</head>` } }] }) } })
await ask(page, 'boats')
await check('10. one that nobody can pull is none', async () => (await asks(page)).at(-1), 'No slider for boats Diazo made one that nobody can pull. Ask again in other words.', 20_000)
does({ stars: { draws: () => { throw new StubRefusal(400) } } })
await ask(page, 'stars')
await check('10. a failure says what went wrong', async () => /^No slider for stars .{8}/.test((await asks(page)).at(-1) ?? ''), true, 30_000)
const count = (await asks(page)).length
await page.click('[data-tune-ask]:last-child button')
await check('10. the cross puts it away', async () => [(await asks(page)).length, await focus(page, PLUS)], [count - 1, true])

/* ---- it cannot be sent ---- */
await page.setOfflineMode(true)
await ask(page, 'fog')
await check('5. it stays with its words, and says why', async () => [await page.$eval(FIELD, (el) => (el as HTMLInputElement).value), (await texts(page, '[data-tune-field] p'))[0]!.length > 10], ['fog', true])
await page.setOfflineMode(false)
await page.keyboard.press('Escape')

/* ---- "Give me some" ---- */
let more = () => {}
const later = new Promise<void>((done) => (more = done))
does({ 'Give me some': { draws: async (since) => {
  const made = since.filter((said) => said.startsWith('edit_frame_html(')).length
  if (made === 0) return puts(empty!.id, 'Water')
  if (made === 1) return (await later, puts(empty!.id, 'Mist'))
  return { text: 'Done.' }
} } })
sent.length = 0
await pickOne(page, 'Empty')
await page.click(SOME)
await check('6. the first one shows, and the work goes on', async () => [await rows(page), await asks(page)], [['--water'], ['Diazo makes them']], 20_000)
more()
await check('8. each as it comes, then the line goes', async () => [await rows(page), await asks(page)], [['--water', '--mist'], []], 20_000)
await check('5. what was sent', async () => sent.map(({ text }) => text), ['Give me some sliders.'])

/* ---- a value that a hand has set, in the same group (DIA-163) ---- */
canvas = await draw(page, 'Both', [one('Both', 0, html())])
const both = canvas.frames[0]!.id as string
let goOn = () => {}
const pulled = new Promise<void>((done) => (goOn = done))
let end = () => {}
const looked = new Promise<void>((done) => (end = done))
does({ 'Give me some': { draws: async (since) => {
  const made = since.filter((said) => /^(edit|set)_frame_html\(/.test(said)).length
  if (made === 0) return puts(both, 'Water')
  if (made > 1) return (await looked, { text: 'Done.' })
  await pulled
  const asked = oneSlider('Water', 20).replace(' data-min', ' data-why="Low tide shows more of the pier." data-min')
  return { calls: [{ name: 'set_frame_html', args: { frame_id: both, html: html('Mist').replace('</head>', `${asked}</head>`) } }] }
} } })
await pickOne(page, 'Both')
await page.click(SOME)
await page.waitForSelector('[data-tune-row="--water"]')
await check('14. the frame is free between two writes', () => page.$eval('[data-tune-row="--water"] [role="slider"]', (el) => el.getAttribute('aria-disabled')), null)
await page.focus('[data-tune-row="--water"] [role="slider"]')
await page.keyboard.press('ArrowRight')
await check('14. a hand has set it', async () => ((await call(page, 'GET', `/api/canvases/${canvas.id}`)).frames[0].html as string).includes('data-set-by'), true)
goOn()
const inOrder = () => page.$$eval('[data-tune-row], [data-tune-question], [data-tune-ask]', (all) => all.map((el) => el.getAttribute('data-tune-row') ?? (el.hasAttribute('data-tune-question') ? 'question' : 'request')))
await check('14. the new one, the old one with its question, then the request', inOrder, ['--mist', '--water', 'question', 'request'], 20_000)
await check('14. the value stays, and is yours', () => page.$eval('[data-tune-row="--water"] [role="slider"]', (el) => [el.getAttribute('aria-valuenow'), (el as HTMLElement).dataset.tuneSquare]), ['41', 'you'])
await check('14. each is heard in its own region', async () => [(await page.$eval('[data-question-said]', (el) => el.textContent)), (await page.$eval('[data-tune-ask-said]', (el) => el.textContent))], ['Diazo asks you about Water. Low tide shows more of the pier.', 'Diazo makes them'])
if (process.env.LOOK) for (const width of [1440, 901]) {
  await page.setViewport({ width, height: 900 })
  await wait(700)
  await page.screenshot({ path: `${process.env.LOOK}/both-${width}.png` })
}
await page.setViewport({ width: 1440, height: 900 })
const [run] = await runsOf(page, canvas.id)
const { events } = (await call(page, 'GET', `/api/runs/${run!.id}`)) as Any
await check('14. the run was told of what is new, and not of the one that stayed', async () => events.filter((event: Any) => event.type === 'sliders').map((event: Any) => event.payload.added), [['--water'], ['--mist']])
end()
await check('14. the request goes, the question stands', inOrder, ['--mist', '--water', 'question'], 20_000)
await page.click('[data-tune-question] button')
await check('14. "Move it" gives the value', async () => [await inOrder(), await page.$eval('[data-tune-row="--water"] [role="slider"]', (el) => el.getAttribute('aria-valuenow'))], [['--mist', '--water'], '20'])

/* ---- several frames, and the page ---- */
canvas = await draw(page, 'App', ['One', 'Two', 'Three'].map((name, at) => one(name, at * 340, html())))
await check('4. nothing picked, nothing shared', () => texts(page, '[data-tune-none]'), ['No sliders on this page yet. Give me some'])
await pick(page, 2)
await check('4. several picked that share nothing: no group', () => has(page, PLUS), false)
await page.keyboard.press('Escape')
let made = 0
does({ corners: { draws: (since) => {
  made = since.filter((said) => said.startsWith('edit_frame_html(')).length
  return made < 3 ? puts(canvas.frames[made]!.id, 'Corners') : { text: 'Done.' }
} } })
sent.length = 0
await ask(page, 'corners')
await check('4. it comes once all of them have it', async () => [await rows(page), await asks(page)], [['--corners'], []], 20_000)
await check('5. what was sent', async () => sent.map(({ text, context }) => [text, Object.keys(context)]), [['A slider for corners, the same on each of them.', ['pages']]])
await pick(page, 2)
await check('4. several picked that share one: "+"', () => has(page, PLUS), true)
canvas = await draw(page, 'Many', Array.from({ length: 13 }, (_, at) => one(`P${at}`, at * 340, html())))
await check('4. thirteen frames', () => off(page, SOME), ['true', 'One request takes 12 frames at most'])

/* ---- 900px ---- */
await page.setViewport({ width: 900, height: 900 })
await page.goto(`${WEB}/c/${canvas.id}?frame=${canvas.frames[0]!.id}`)
await page.waitForSelector('[data-frame-name]')
await wait(1500)
await check('12. nothing of it at 900px', async () => [await has(page, PLUS), await has(page, '[data-tune-none]')], [false, false])

console.log(bad ? `${bad} NO` : 'all ok')
return !bad
})
