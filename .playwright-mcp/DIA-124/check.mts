/* Throwaway. The four lines of "Automations", on the running demo: real pages, real
   keys, the real server. The desktop app is a false one here. Demo data only. */
import { existsSync } from 'node:fs'
import puppeteer, { type Page } from 'puppeteer-core'

const CHROME = process.env.CHROME_PATH
if (!CHROME || !existsSync(CHROME)) throw new Error('set CHROME_PATH to a Chrome or Chromium binary')
const WEB = `http://localhost:${process.env.DEMO_WEB_PORT || 4310}`
type Any = Record<string, any>
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
let bad = 0
async function check(what: string, read: () => unknown, wanted: unknown) {
  const until = Date.now() + 2500
  let got: unknown
  do {
    got = await Promise.resolve().then(read).catch((error) => String(error).split('\n')[0])
    if (JSON.stringify(got) === JSON.stringify(wanted)) break
    await wait(100)
  } while (Date.now() < until)
  const right = JSON.stringify(got) === JSON.stringify(wanted)
  if (!right) bad++
  console.log(`${right ? 'ok ' : 'NO '} ${what}: ${JSON.stringify(got)}${right ? '' : `, not ${JSON.stringify(wanted)}`}`)
}

/** One part: when it stops, the next ones still run. */
async function part(run: () => Promise<unknown>) {
  try {
    await run()
  } catch (error) {
    bad++
    console.log('NO  stopped:', String(error).split('\n')[0])
  }
}

/* a page that never answers ends in a red line: 10 seconds for one order, 3 minutes for all */
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'], protocolTimeout: 10_000 })
setTimeout(() => {
  console.log('NO  stopped: more than 3 minutes')
  browser.process()?.kill()
  process.exit(1)
}, 180_000).unref()
const call = (page: Page, method: string, url: string, data?: object): Promise<Any> =>
  page.evaluate(
    async (m, u, d) => {
      const body = d ? { body: JSON.stringify(d) } : {}
      const res = await fetch(u, { method: m, headers: { 'content-type': 'application/json' }, ...body })
      if (!res.ok) throw new Error(`${m} ${u}: ${res.status} ${await res.text()}`)
      return res.json()
    }, method, url, data)
const QUESTION = '[role="dialog"]'
const PROMPT = '[data-pan-node] textarea'
const NAME = 'header input'

try {
  const maya = await browser.newPage()
  maya.setDefaultTimeout(4000)
  /* tsx names functions with a helper that a page does not have */
  await maya.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await maya.setViewport({ width: 1440, height: 900 })
  await maya.goto(WEB, { timeout: 60_000 })
  await call(maya, 'POST', '/api/auth/sign-in/email', { email: 'maya@fieldnote.example', password: 'fieldnote-demo-only' })
  await maya.evaluate(() => {
    localStorage.setItem('doop-locale', 'en')
    localStorage.setItem('doop:onboarding', '{"dismissed":true}')
  })
  const canvasId = (await call(maya, 'POST', '/api/canvases', { name: 'Automations to try' })).id
  const make = (name: string, schedule: object = { kind: 'daily', hour: 9, minute: 0, tz: 'UTC' }) =>
    call(maya, 'POST', '/api/automations', {
      name, schedule, steps: [{ id: 's1', type: 'agent', title: 'Review', prompt: 'Look', roles: ['doop'], canvasId }],
    })
  /** What the server has. */
  const stored = async (id: string) => call(maya, 'GET', `/api/automations/${id}`)
  const prompts = async (id: string) => (await stored(id)).steps.map((s: Any) => s.prompt)
  const press = async (page: Page, words: string, within = '') => {
    /* a press aimed too early is one that a person would make again */
    const button = await page.waitForSelector(`${within} button::-p-text(${words})`)
    await button!.click()
  }
  const type = async (page: Page, words: string, field = PROMPT) => {
    await page.click(field)
    await page.keyboard.press('End')
    await page.keyboard.type(words)
  }
  const value = (page: Page, field = PROMPT) => page.$eval(field, (el) => (el as HTMLInputElement).value)
  const questions = (page: Page) => page.$$eval(QUESTION, (l) => l.length)
  const saveLit = (page: Page) =>
    page.$$eval('header button', (l) => l.some((b) => b.textContent === 'Save' && !(b as HTMLButtonElement).disabled))
  const open = async (page: Page, id: string) => {
    await page.goto(`${WEB}/automations/${id}`)
    await page.waitForSelector(PROMPT)
  }

  /* ---- 1. the desktop app, a false one: it notes what the page tells it ---- */
  const app = await browser.newPage()
  app.on('dialog', (dialog) => void dialog.accept())
  maya.on('dialog', (dialog) => void dialog.accept())
  app.setDefaultTimeout(4000)
  await app.evaluateOnNewDocument('globalThis.__name = (f) => f')
  await app.setViewport({ width: 1440, height: 900 })
  await app.evaluateOnNewDocument(() => {
    const w = window as Any
    w.handlers = {}
    w.told = []
    Object.assign(w, { __DOOP_DESKTOP__: '0.17.0', __DOOP_DESKTOP_PLATFORM__: 'windows', __DIAZO_PAGE_HOLD__: true, __DOOP_UPDATE_CARD__: true })
    w.__TAURI__ = {
      core: { invoke: async (command: string, args?: Any) => { if (/^(page_|update_restart)/.test(command)) w.told.push([command, ...Object.values(args ?? {})].join(' ')); return null } },
      event: { listen: async (name: string, handler: unknown) => { w.handlers[name] = handler; return () => {} } },
      window: { getCurrentWindow: () => ({ close: async () => { w.told.push('close') } }) },
    }
  })
  const told = () => app.evaluate(() => (window as Any).told.splice(0))
  const did = (what: string) => async () => (await app.evaluate(() => (window as Any).told)).includes(what)
  const shell = (name: string, payload: unknown) => app.evaluate((n, p) => (window as Any).handlers[n]?.({ payload: p }), name, payload)
  const desk = (await make('From the app')).id
  await part(async () => {
  await open(app, desk)
  await check('1. nothing changed: the app is told nothing', told, [])
  await type(app, ' twice')
  await check('1. something is not saved: the app is told so', did('page_hold true'), true)
  for (const [way, what] of [['quit', 'quitting'], ['close', 'the red button']] as const) {
    await told()
    await shell('page-leave', way)
    await check(`1. ${what}: one question`, () => questions(app), 1)
    await shell('page-leave', way === 'quit' ? 'close' : 'quit')
    await check(`1. ${what}: a second way out opens no second question`, () => questions(app), 1)
    await app.keyboard.press('Escape')
    await check(`1. ${what}: Esc stays`, async () => [await questions(app), (await told()).filter((c: string) => c.startsWith('page_leave'))], [0, []])
    await shell('page-leave', way)
    await app.waitForSelector(QUESTION)
    await press(app, 'Leave without', QUESTION)
    await check(`1. ${what}: Leave without does it`, did(`page_leave ${way}`), true)
    await check(`1. ${what}: and saves nothing`, () => prompts(desk), ['Look'])
    await open(app, desk)
    await type(app, ' twice')
  }
  })
  await part(async () => {
  await shell('page-leave', 'quit')
  await app.waitForSelector(QUESTION)
  await press(app, 'Save and leave', QUESTION)
  await check('1. quitting: Save and leave does it', did('page_leave quit'), true)
  await check('1. quitting: once it is saved', () => prompts(desk), ['Look twice'])
  })
  await part(async () => {
  await call(maya, 'PATCH', `/api/automations/${desk}`, { steps: [{ id: 's1', type: 'agent', title: 'Review', prompt: 'Look twice', roles: ['doop'], canvasId }] })
  await open(app, desk)
  await type(app, ' again')
  await shell('update-ready', { version: '9.0.0', current: '0.17.0' })
  await told()
  await press(app, 'Restart to update')
  await check('1. Restart to update: one question', () => questions(app), 1)
  await check('1. Restart to update: not started yet', told, [])
  await press(app, 'Save and leave', QUESTION)
  await check('1. Restart to update: Save and leave restarts', did('update_restart'), true)
  await check('1. Restart to update: once it is saved', () => prompts(desk), ['Look twice again'])
  })
  await app.close()

  /* ---- 2. what one does while a save is on its way ---- */
  await maya.bringToFront()
  /** The next save reaches the server, and its answer waits until the returned function is called. */
  let held: (() => void) | undefined
  let hold = false
  const cdp = await maya.createCDPSession()
  await cdp.send('Fetch.enable', { patterns: [{ urlPattern: '*/api/automations/*', requestStage: 'Response' }] })
  cdp.on('Fetch.requestPaused', ({ requestId, request }) => {
    const go = () => void cdp.send('Fetch.continueRequest', { requestId }).catch(() => {})
    if (!hold || request.method !== 'PATCH') return go()
    hold = false
    held = go
  })
  const saving = async (start: () => Promise<unknown>) => {
    held = undefined
    hold = true
    await start()
    for (let i = 0; !held; i++) {
      if (i > 150) throw new Error('nothing was sent')
      await wait(20)
    }
    return held
  }
  const control = async () => {
    await maya.keyboard.down('Control')
    await maya.keyboard.press('s')
    await maya.keyboard.up('Control')
  }
  const doors: [string, () => Promise<unknown>][] = [
    ['Save', () => press(maya, 'Save', 'header')],
    ['Ctrl+S', control],
    ['Run now', () => press(maya, 'Run now', 'header')],
    ['Save and leave, then Esc', async () => { await press(maya, 'Automations', 'header'); await press(maya, 'Save and leave', QUESTION) }],
  ]
  for (const [door, start] of doors) await part(async () => {
    const { id } = await make(`Typed after ${door}`)
    await open(maya, id)
    await type(maya, ' twice')
    const answer = await saving(start)
    if (door.includes('Esc')) {
      await maya.keyboard.press('Escape')
      await maya.waitForSelector(QUESTION, { hidden: true })
    }
    await type(maya, ', then write')
    answer()
    await check(`2. ${door}: the server has the first words`, () => prompts(id), ['Look twice'])
    await wait(500)
    await check(`2. ${door}: what one typed since stays`, () => value(maya), 'Look twice, then write')
    await check(`2. ${door}: Save is lit again`, () => saveLit(maya), true)
    await press(maya, 'Automations', 'header')
    await check(`2. ${door}: and leaving asks`, () => questions(maya), 1)
    await press(maya, 'Save and leave', QUESTION)
    await check(`2. ${door}: Save and leave saves the rest`, () => prompts(id), ['Look twice, then write'])
  })
  await part(async () => {
    const { id } = await make('Steps')
    await open(maya, id)
    await type(maya, ' twice')
    let answer = await saving(() => press(maya, 'Save', 'header'))
    await press(maya, '+ Add step')
    await press(maya, 'Agent task')
    answer()
    await wait(500)
    await check('2. a step added meanwhile stays', () => maya.$$eval('[data-pan-node] textarea', (l) => l.length), 2)
    await check('2. a step added: Save is lit again', () => saveLit(maya), true)
    answer = await saving(() => press(maya, 'Save', 'header'))
    await maya.click('[aria-label="Remove step"]')
    answer()
    await wait(500)
    await check('2. a step taken out meanwhile stays out', () => maya.$$eval('[data-pan-node] textarea', (l) => l.map((e) => (e as HTMLTextAreaElement).value)), [''])
    await press(maya, 'Save', 'header')
    await check('2. and on the server once saved', () => prompts(id), [''])
  })
  await part(async () => {
    const { id } = await make('Switch')
    await open(maya, id)
    await type(maya, ' twice')
    const answer = await saving(() => press(maya, 'Save', 'header'))
    await maya.click('header [role="switch"]')
    await maya.click(NAME, { count: 3 })
    await maya.keyboard.type('Renamed')
    await maya.keyboard.press('Enter')
    await check('2. the switch and the name saved by themselves', async () => { const a = await stored(id); return [a.enabled, a.name] }, [false, 'Renamed'])
    answer()
    await wait(500)
    await check('2. the page still shows both', async () => [await maya.$eval('header [role="switch"]', (e) => e.getAttribute('aria-checked')), await value(maya, NAME)], ['false', 'Renamed'])
    await check('2. the words are saved', () => prompts(id), ['Look twice'])
  })
  await part(async () => {
    const { id } = await make('Refused')
    await open(maya, id)
    await type(maya, ' twice')
    await maya.setOfflineMode(true)
    await press(maya, 'Save', 'header')
    await wait(500)
    await maya.setOfflineMode(false)
    await check('2. a save that fails loses nothing', async () => [await value(maya), await saveLit(maya), await prompts(id)], ['Look twice', true, ['Look']])
    await press(maya, 'Save', 'header')
    await check('2. and works the next time', () => prompts(id), ['Look twice'])
  })

  /* ---- 3. the name ---- */
  await part(async () => {
    const { id } = await make('Name')
    await open(maya, id)
    const eighty = (letter: string) => letter.repeat(80)
    await maya.click(NAME, { count: 3 })
    await maya.keyboard.type('n'.repeat(90))
    await check('3. typed: the field stops at 80', () => value(maya, NAME), eighty('n'))
    await maya.keyboard.press('Enter')
    await check('3. typed: the server has the same', async () => (await stored(id)).name, eighty('n'))
    await maya.click(NAME, { count: 3 })
    if (process.platform === 'linux') {
      await browser.defaultBrowserContext().overridePermissions(WEB, ['clipboard-read', 'clipboard-write'])
      await maya.evaluate(() => navigator.clipboard.writeText('p'.repeat(90)))
      await maya.keyboard.down('Control')
      await maya.keyboard.press('v', { commands: ['Paste'] })
      await maya.keyboard.up('Control')
    } else {
      /* a Mac has one clipboard, its owner's: the text goes in at once, as a paste does */
      await maya.evaluate(() => document.execCommand('insertText', false, 'p'.repeat(90)))
    }
    await check('3. pasted: the field stops at 80', () => value(maya, NAME), eighty('p'))
    await maya.keyboard.press('Enter')
    await check('3. pasted: the server has the same', async () => (await stored(id)).name, eighty('p'))
  })

  /* ---- 4. the clock: 23:00 on Monday in Los Angeles is Tuesday in Tokyo ---- */
  const monday = { kind: 'weekly', weekday: 1, hour: 23, minute: 0 }
  const there = (await make('Los Angeles review', { ...monday, tz: 'America/Los_Angeles' })).id
  await make('Tokyo review', { ...monday, tz: 'Asia/Tokyo' })
  await cdp.send('Fetch.disable')
  await maya.emulateTimezone('Asia/Tokyo')
  const plain = (words: string) => words.replace(/[\u202f\u00a0]/g, ' ')
  const row = async (name: string) =>
    plain(await maya.$eval(`[role="switch"][aria-label*="${name}"]`, (el) => el.parentElement!.innerText))
  const list = async (locale: string) => {
    await maya.evaluate((l) => localStorage.setItem('doop-locale', l), locale)
    await maya.goto(`${WEB}/automations`)
    await maya.waitForSelector('::-p-text(Tokyo review)')
  }
  const says = async (words: Promise<string>, ...wanted: (string | RegExp)[]) => { const all = await words; return wanted.map((w) => (typeof w === 'string' ? all.includes(w) : w.test(all))) }
  await list('en')
  await check('4. the list: the schedule, with its zone', () => says(row('Los Angeles review'), 'Every Monday 11:00 PM (Pacific Time)'), [true])
  await check('4. the list: the next run on the same clock and day, no Tuesday', () => says(row('Los Angeles review'), /Mon, \w+ \d+ · 11:00 PM/, 'Tue'), [true, false])
  await check('4. the list: nothing changes in one\'s own zone', () => says(row('Tokyo review'), '· every Monday 11:00 PM', /Mon, \w+ \d+ · 11:00 PM/, 'Time)'), [true, true, false])
  await list('pt-BR')
  await check('4. the list in Portuguese', () => says(row('Los Angeles review'), 'segunda-feira, 23:00 (Horário do Pacífico)', /seg\..* · 23:00/), [true, true])
  await maya.setViewport({ width: 375, height: 800 })
  await check('4. the list on a phone: the zone, whole and in the window', () =>
    maya.evaluate(() => {
      const line = [...document.querySelectorAll<HTMLElement>('span')].find((e) => /^\S.*\(Horário do Pacífico\)$/.test(e.innerText) && !e.children.length)!
      const r = document.createRange()
      r.selectNodeContents(line)
      const box = line.parentElement!.getBoundingClientRect()
      return [...r.getClientRects()].every((b) => b.right <= box.right + 1 && b.bottom <= box.bottom + 1 && b.right <= innerWidth)
    }), true)
  await maya.setViewport({ width: 1440, height: 900 })
  await maya.evaluate(() => localStorage.setItem('doop-locale', 'en'))
  await open(maya, there)
  const words = async () => plain(await maya.evaluate(() => document.body.innerText))
  await check('4. the editor: the zone beside the schedule and beside the next run', async () => (await words()).split('Pacific Time').length - 1, 2)
  await check('4. the editor: the next run on the clock of the schedule', () => says(words(), /Mon, \w+ \d+ · 11:00 PM/), [true])
  await press(maya, 'Run now', 'header')
  const now = async () => new Date((await stored(there)).lastRun.startedAt).toLocaleString('en', { timeZone: 'Asia/Tokyo', hour: 'numeric', minute: '2-digit' })
  await check('4. the editor: a run that started is on the reader\'s clock', async () => says(words(), `· ${plain(await now())}`), [true])
} catch (error) {
  bad++
  console.log('NO  stopped:', error)
  await (await browser.pages()).at(-1)?.screenshot({ path: '/tmp/dia124-stopped.png' })
} finally {
  await browser.close()
}
console.log(bad ? `${bad} wrong` : 'all right')
process.exit(bad ? 1 : 0)
