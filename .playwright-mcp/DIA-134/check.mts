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
        await page.mouse.click(1200, 120)
        if (kind === 'click') await page.keyboard.press('Escape')
      },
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
