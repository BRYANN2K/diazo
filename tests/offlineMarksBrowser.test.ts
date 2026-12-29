import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot.ts'
import { ACCOUNT_HEADER } from '../shared/accountHeader.ts'
import type { Canvas, ElementComment, Frame } from '../shared/types.ts'
import { BAR } from './barStackRig.ts'
import { EditorRig, frameDrawn, type EditorPerson } from './editorRig.ts'
import { pinOf, THREAD } from './pinRig.ts'
import { openPost, type Post } from './post.ts'

/* What one draws and writes without a network, with the real pointer and keys over the real
   server: where it is kept, what the window, the list and the pins say, and when it leaves.
   A page is killed here, never closed: a page that closes may still save something. */

const FIELD = '[data-mark-window] textarea'
const FOOT = '[data-mark-window] [role="status"]'
const BIN = '[data-mark-window] [data-window-stop="1"]'
const ROW = '[data-unsent-row]'
const LATE = '[data-unsent="late"]'
const REFUSED = '[data-unsent="refused"]'
const PIN = '[data-comment-pin]'
const HERE = 'Saved on this computer'
const ACCOUNT_MENU = '[aria-label="Account"]'
const HTML = '<body style="margin:0;height:300px;background:#fff"><h1 style="margin:0;font-size:40px">Notes</h1></body>'

/** What becomes of a request that writes a comment. `cut`: it does not leave. `deaf`: the
 *  server gets it, and its answer is lost. */
type Net = 'real' | 'cut' | 'deaf'

const soon = <T>(read: () => T, message?: string) => expect.poll(read, { timeout: 12_000, message })
const button = (words: string) => `::-p-xpath(//button[normalize-space(.)="${words}"])`
const count = (page: Page, selector: string) => page.$$eval(selector, (all) => all.length)
const says = (page: Page, selector: string, words: string) =>
  page.waitForFunction(
    (el, words) => document.querySelector<HTMLElement>(el)?.innerText.includes(words),
    {},
    selector,
    words,
  )

type Cable = Window & { isCut?: boolean }

/** Chromium keeps "no network" by process: when another page of the same one closes, even one
 *  of the test before, this page hears "online" while its requests still fail. No real network
 *  does that, so the page does not hear it as long as its cable is cut. */
const holdCable = (page: Page) =>
  page.evaluateOnNewDocument(() => {
    const own = window as Cable
    own.addEventListener('online', (e) => own.isCut && e.stopImmediatePropagation(), true)
  })

/** The browser's own network, as when one pulls the cable. */
async function setNetwork(page: Page, isOn: boolean) {
  const wasTold = await page.evaluate((isOn) => {
    ;(window as Cable).isCut = !isOn
    return navigator.onLine
  }, isOn)
  await page.setOfflineMode(!isOn)
  /* it heard "online" too early, and the browser does not say it twice */
  if (isOn && wasTold) await page.evaluate(() => void window.dispatchEvent(new Event('online')))
}

/** Every request of a page that writes a comment, and what becomes of it: `pass` go first. */
async function wire(page: Page, who: EditorPerson, net: Net = 'real') {
  const state = { net, pass: 0, sent: [] as string[] }
  await page.setRequestInterception(true)
  page.on('request', (request) => {
    const { pathname } = new URL(request.url())
    const method = request.method()
    if (method === 'GET' || !/\/(comments|marks)(\/|$)/.test(pathname)) return void request.continue()
    state.sent.push(`${method} ${pathname}`)
    if (state.net === 'real' || state.pass-- > 0) return void request.continue()
    if (state.net === 'cut') return void request.abort('connectionrefused')
    const body: unknown = JSON.parse(request.postData() ?? 'null')
    const answered = method === 'DELETE' ? who.client.delete(pathname) : who.client.post(pathname, body)
    void answered.finally(() => request.abort('connectionreset'))
  })
  return state
}

/** The process of the page dies: nothing it had to say on its way out is said. Not with
 *  `Page.crash`: on Linux the browser never tells that such a page is dead. */
async function kill(page: Page) {
  let isDead = false
  page.once('error', () => (isDead = true))
  /* it goes nowhere, so the browser says that the visit was refused */
  await page.goto('chrome://kill').catch(() => {})
  await soon(() => isDead, 'the page is dead').toBe(true)
  await page.close()
}

/** How many comments this browser keeps. */
const entries = (page: Page) =>
  page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('doop:comment:')).length)

describe.skipIf(!findBrowserPath())('without a network', { timeout: 60_000 }, () => {
  let rig: EditorRig
  let post: Post
  let ann: EditorPerson
  let ben: EditorPerson

  beforeAll(async () => {
    post = await openPost()
    rig = await EditorRig.start({
      env: { ...post.env, DOOP_COMMENT_REST_MS: '1000', REQUIRE_EMAIL_VERIFICATION: 'false' },
    })
    ann = await rig.signUp('offline-ann@test.dev', 'Ann')
    ben = await rig.signUp('offline-ben@test.dev', 'Ben')
    expect((await ann.client.post('/api/webhooks', { url: post.hook, events: post.kinds })).status).toBe(200)
  }, 120_000)
  afterEach(async () => {
    await rig.closePages()
    /* a test that failed leaves nothing for the next one to send */
    for (const who of [ann, ben]) {
      const page = await who.visit('/favicon.svg', { width: 400, height: 300 }, 'en')
      await page.evaluate(() => localStorage.clear())
      await page.close()
    }
  })
  afterAll(async () => {
    await rig?.stop()
    await post?.close()
  })

  async function board() {
    const send = async <T>(path: string, body: object) => (await (await ann.client.post(path, body)).json()) as T
    const { id } = await send<Canvas>('/api/canvases', { name: 'Plane' })
    const url = `/api/canvases/${id}`
    const frame = (name: string, x: number) =>
      send<Frame>(`${url}/frames`, { name, x, y: 0, width: 400, height: 300, html: HTML })
    const frames = [await frame('Hero', 0), await frame('Price', 460)] as const
    await ann.client.post(`${url}/members`, { email: 'offline-ben@test.dev' })
    const comments = async () => {
      const room = await ann.client.room(id)
      room.close()
      return room.messages.find((m) => m.type === 'init')!.comments as ElementComment[]
    }
    /* the server gives the newest first */
    const texts = async () => (await comments()).sort((a, b) => a.at - b.at).map((c) => c.text)
    const told = () => post.events.filter((event) => event.canvas.id === id).map((event) => event.comment?.text)
    return { id, url, frames, comments, texts, told }
  }
  type Board = Awaited<ReturnType<typeof board>>

  async function open(who: EditorPerson, { id }: Board, net?: Net, viewport = { width: 1400, height: 900 }) {
    let state!: Awaited<ReturnType<typeof wire>>
    const page = await who.open(id, viewport, async (page) => {
      await holdCable(page)
      state = await wire(page, who, net)
    })
    await frameDrawn(page)
    page.setDefaultTimeout(12_000)
    return Object.assign(page, { wire: state })
  }

  /** Draw or click with Mark at a point of the screen, and type. The window stays open. */
  async function makeAt(page: Page, kind: 'stroke' | 'click', words: string, { x, y }: { x: number; y: number }) {
    const isOn = `${BAR} [data-tool="mark"][aria-pressed="true"]`
    if (!(await page.$(isOn))) await page.keyboard.press('m')
    await page.waitForSelector(isOn)
    const isOnPage = await page.evaluate((x, y) => !!document.elementFromPoint(x, y)?.closest('.stage'), x, y)
    expect(isOnPage, `the page is under ${Math.round(x)}, ${Math.round(y)}`).toBe(true)
    await page.mouse.move(x, y)
    await page.mouse.down()
    if (kind === 'stroke') await page.mouse.move(x + 50, y + 3, { steps: 5 })
    await page.mouse.up()
    await page.waitForFunction((el) => document.activeElement === document.querySelector(el), {}, FIELD)
    await page.keyboard.type(words)
  }
  /** The same on a frame, at a part of its height. */
  async function make(page: Page, kind: 'stroke' | 'click', words: string, at: number, on = 0) {
    const frame = (await (await page.$$('[data-frame-surface]'))[on]!.boundingBox())!
    await makeAt(page, kind, words, { x: frame.x + frame.width * 0.25, y: frame.y + frame.height * at })
  }
  async function close(page: Page) {
    await page.keyboard.press('Enter')
    await page.waitForSelector('[data-mark-window]', { hidden: true })
  }
  const showList = (page: Page) => page.click('[data-head-comments]')
  const shows = (page: Page, selector: string, many: number) =>
    page.waitForFunction((el, many) => document.querySelectorAll(el).length === many, {}, selector, many)
  async function toHome(page: Page) {
    await page.click('[data-canvas-title] [aria-haspopup="menu"]')
    await page.locator('::-p-xpath(//*[@role="menuitem"][contains(., "Go to files")])').click()
    await page.waitForSelector(ACCOUNT_MENU)
  }
  async function askToLogOut(page: Page) {
    await page.click(ACCOUNT_MENU)
    await page.locator('::-p-xpath(//*[@role="menuitem"][contains(., "Log out")])').click()
  }

  it('keeps three comments through a killed page, and sends each once, in order, when it is back', async () => {
    const on = await board()
    const page = await open(ann, on)
    await setNetwork(page, false)
    for (const [i, words] of ['One', '@Ben two', 'Three'].entries()) {
      await make(page, i === 1 ? 'click' : 'stroke', words, 0.3 + i * 0.25)
      await says(page, FOOT, HERE)
      await close(page)
    }
    await showList(page)
    await shows(page, ROW, 3)
    const rows = await page.$$eval(ROW, (all) => all.map((el) => (el as HTMLElement).innerText))
    expect(rows.every((row) => row.includes(HERE))).toBe(true)
    expect(await count(page, LATE)).toBe(3)
    expect(await entries(page)).toBe(3)
    await kill(page)

    /* the canvas opens, and what writes a comment has no answer: they are on the page alone */
    const back = await open(ann, on, 'cut')
    await shows(back, LATE, 3)
    expect(await on.texts()).toEqual([])
    expect(on.told()).toEqual([])
    back.wire.net = 'real'
    await soon(on.texts).toEqual(['One', '@Ben two', 'Three'])
    await shows(back, LATE, 0)
    await shows(back, PIN, 3)
    await soon(() => entries(back)).toBe(0)
    await soon(on.told).toEqual(['One', '@Ben two', 'Three'])
    const mails = () => post.mails.filter(({ to, text }) => to === 'offline-ben@test.dev' && text.includes('two'))
    await soon(() => mails().length).toBe(1)
    /* a second look at the canvas sends nothing more */
    const { length } = back.wire.sent
    await back.reload()
    await shows(back, PIN, 3)
    expect(back.wire.sent).toHaveLength(length)
    expect(on.told()).toHaveLength(3)
    expect(mails()).toHaveLength(1)
  })

  it('has one tab send what two tabs show, and the other one when the first dies', async () => {
    const on = await board()
    const page = await open(ann, on)
    await setNetwork(page, false)
    await make(page, 'stroke', 'One', 0.3)
    await close(page)
    await make(page, 'stroke', 'Two', 0.6)
    await close(page)
    /* the most pins that this tab ever shows */
    const other = await open(ann, on)
    await other.evaluate((pin) => {
      const own = window as unknown as { most: number }
      own.most = 0
      const look = () => {
        own.most = Math.max(own.most, document.querySelectorAll(pin).length)
        requestAnimationFrame(look)
      }
      look()
    }, PIN)
    await shows(other, LATE, 2)
    /* the first still lives: it is the one that sends */
    await new Promise((done) => setTimeout(done, 1_500))
    expect(other.wire.sent).toEqual([])
    await setNetwork(page, true)
    await soon(on.texts).toEqual(['One', 'Two'])
    await shows(other, LATE, 0)
    await shows(other, PIN, 2)
    expect(other.wire.sent).toEqual([])

    await setNetwork(page, false)
    await make(page, 'stroke', 'Three', 0.9)
    await says(page, FOOT, HERE)
    await shows(other, LATE, 1)
    await kill(page)
    await expect.poll(on.texts, { timeout: 25_000 }).toEqual(['One', 'Two', 'Three'])
    await shows(other, LATE, 0)
    await shows(other, PIN, 3)
    expect(await other.evaluate(() => (window as unknown as { most: number }).most)).toBe(3)
    await soon(on.told).toHaveLength(3)
  })

  it('goes on after a network that falls in the middle, with no comment twice', async () => {
    const on = await board()
    const page = await open(ann, on, 'cut')
    for (const [i, words] of ['One', 'Two', 'Three'].entries()) {
      await make(page, 'stroke', words, 0.3 + i * 0.25)
      await close(page)
    }
    /* the server has the second one, and this page never hears so */
    Object.assign(page.wire, { pass: 1, net: 'deaf' satisfies Net })
    await soon(on.texts).toContain('Two')
    page.wire.net = 'cut'
    await page.waitForFunction((late) => document.querySelectorAll(late).length > 0, {}, LATE)
    page.wire.net = 'real'
    await soon(on.texts).toEqual(['One', 'Two', 'Three'])
    await shows(page, LATE, 0)
    await shows(page, PIN, 3)
    await soon(on.told).toEqual(['One', 'Two', 'Three'])
  })

  it('follows a frame that moved, and keeps what was on one that was deleted until it is back', async () => {
    const on = await board()
    const page = await open(ann, on)
    await setNetwork(page, false)
    await make(page, 'stroke', 'On the hero', 0.4)
    await close(page)
    await make(page, 'click', 'On the price', 0.4, 1)
    await close(page)
    await make(page, 'stroke', 'Drawn on the price', 0.75, 1)
    await close(page)
    await kill(page)
    const [hero, price] = on.frames
    await ann.client.patch(`/api/frames/${hero.id}`, { x: -300, rotation: 90 })
    await ann.client.delete(`/api/frames/${price.id}`)

    const back = await open(ann, on)
    await soon(on.texts).toEqual(['On the hero'])
    const [comment] = await on.comments()
    const { ink } = comment!
    expect(ink!.frameId).toBe(hero.id)
    /* where it is in its frame, and not where the frame was */
    expect(ink!.local![0]![0]!.x).toBeCloseTo(100, -1)
    expect(ink!.turn).toBe(90)
    /* the others are where they were made on the page, in red */
    await shows(back, REFUSED, 2)
    await showList(back)
    await says(back, ROW, 'Its frame is gone.')
    expect(await back.$eval(REFUSED, (el) => el.textContent)).toBe('!')
    await back.keyboard.press('Escape')
    const row = (words: string) => `::-p-xpath(//*[@data-unsent-row][contains(., "${words}")])`
    await back.locator(row('On the price')).click()
    await says(back, '[data-mark-window] [role="alert"]', 'Its frame is gone.')
    expect(await back.$eval(FIELD, (el) => (el as HTMLTextAreaElement).value)).toBe('On the price')
    /* a refusal holds nobody back: one draws on. The row took the view to its pin, and the
       hero may be out of the window by now, so this one is near the middle of the page */
    await close(back)
    await makeAt(back, 'stroke', 'After it', { x: 500, y: 620 })
    await close(back)
    await soon(on.texts).toEqual(['On the hero', 'After it'])

    const { name, x, y, width, height } = price
    await ann.client.post(`${on.url}/frames`, { id: price.id, name, x, y, width, height, html: HTML })
    await back.waitForFunction(() => document.querySelectorAll('[data-frame-surface]').length === 2)
    for (const [left, words] of [
      [1, 'On the price'],
      [0, 'Drawn on the price'],
    ] as const) {
      await back.locator(row(words)).click()
      await back.locator(button('Try again')).click()
      await shows(back, REFUSED, left)
      await back.keyboard.press('Escape')
    }
    await soon(async () => (await on.texts()).sort()).toEqual([
      'After it',
      'Drawn on the price',
      'On the hero',
      'On the price',
    ])
  })

  /* the word is under the stroke of `make` */
  const plan = (name: string, id: string) =>
    `<p data-doop-id="${id}" style="margin:0;padding-left:90px;background:#eee;font-size:40px;line-height:150px">${name}</p>`
  const design = (...plans: string[]) => HTML.replace(/<h1.*<\/h1>/, plans.join(''))

  it('says that the id of what one drew on was shared, once the thing is gone', async () => {
    const on = await board()
    const [hero, price] = on.frames
    for (const [frame, id] of [
      [hero, 'button'],
      [price, 'card'],
    ] as const)
      await ann.client.patch(`/api/frames/${frame.id}`, { html: design(plan('Free', id), plan('Pro', id)) })
    const page = await open(ann, on)
    await setNetwork(page, false)
    await make(page, 'stroke', 'On the hero', 0.75)
    await close(page)
    await make(page, 'stroke', 'On the price', 0.75, 1)
    await close(page)
    await ann.client.patch(`/api/frames/${hero.id}`, { html: design(plan('Free', 'button')) })
    await ann.client.patch(`/api/frames/${price.id}`, { html: design(plan('Free', 'card')) })
    const [sent] = await Promise.all([
      page.waitForRequest((request) => request.url().endsWith('/marks')),
      setNetwork(page, true),
    ])
    /* the tab says it too, for a server that started again meanwhile */
    expect(JSON.parse(sent.postData()!).targets[0]).toMatchObject({ text: 'Pro', idWas: 'shared' })
    await soon(on.texts).toEqual(['On the hero', 'On the price'])
    const about = (await on.comments()).map(({ targets }) => targets![0])
    expect(about).toHaveLength(2)
    for (const target of about) expect(target).toMatchObject({ text: 'Pro', idWas: 'shared' })
  })

  it('says it of a copy that a script made, and of an id with spaces around it', async () => {
    const on = await board()
    const [hero, price] = on.frames
    const copies = (place: 'before' | 'after', words: string) =>
      `<script>{const one = document.querySelector('p'), copy = one.cloneNode(true); copy.textContent = '${words}'; one.${place}(copy)}</script>`
    await ann.client.patch(`/api/frames/${hero.id}`, {
      html: design(plan('Free', 'plan-card'), copies('after', 'Pro')),
    })
    await ann.client.patch(`/api/frames/${price.id}`, { html: design(plan('Buy', 'button'), copies('before', 'Buy')) })
    const page = await open(ann, on)
    const firstOf = async (words: string) =>
      (await on.comments()).find(({ text }) => text === words)?.targets?.[0] ?? {}
    await make(page, 'stroke', 'The copy', 0.75)
    await close(page)
    await soon(() => firstOf('The copy')).toMatchObject({ elementId: 'plan-card', text: 'Pro', idWas: 'shared' })
    await make(page, 'stroke', 'The same words', 0.25, 1)
    await close(page)
    await soon(() => firstOf('The same words')).toMatchObject({ elementId: 'button', text: 'Buy', idWas: 'shared' })
    await make(page, 'stroke', 'The first', 0.25)
    await close(page)
    await soon(() => firstOf('The first')).toMatchObject({ elementId: 'plan-card', text: 'Free' })
    expect(await firstOf('The first')).not.toHaveProperty('idWas')

    await ann.client.patch(`/api/frames/${hero.id}`, { html: design(plan('Free', 'button'), plan('Pro', ' button ')) })
    const spaced = await open(ann, on)
    const [sent] = await Promise.all([
      spaced.waitForRequest((request) => request.url().endsWith('/marks')),
      make(spaced, 'stroke', 'Spaces', 0.75),
    ])
    expect(JSON.parse(sent.postData()!).targets[0]).toMatchObject({ text: 'Pro', idWas: 'shared' })
  })

  it('tells the server of the bin when the answer to the comment never came', async () => {
    const on = await board()
    const page = await open(ann, on, 'deaf')
    await make(page, 'stroke', 'Never mind', 0.4)
    await soon(async () => (await on.comments()).length).toBe(1)
    await says(page, FOOT, HERE)
    page.wire.net = 'cut'
    await page.click(BIN)
    await shows(page, PIN, 0)
    page.wire.net = 'real'
    await soon(async () => (await on.comments()).length).toBe(0)
    await soon(() => entries(page)).toBe(0)
    /* and Undo sends it again */
    await page.locator(button('Undo')).click()
    await soon(async () => (await on.comments()).length).toBe(1)
    await shows(page, PIN, 1)
  })

  it('leaves from Home, where "Log out" asks first and "Stay" keeps all', async () => {
    const on = await board()
    const page = await open(ann, on, 'cut')
    await make(page, 'stroke', 'From Home', 0.4)
    await says(page, FOOT, HERE)
    await toHome(page)
    expect(await count(page, '[role="alertdialog"]')).toBe(0)
    await askToLogOut(page)
    await says(page, '[role="alertdialog"]', '1 comment is only on this computer. Logging out deletes it.')
    expect(await page.evaluate(() => document.activeElement?.textContent)).toBe('Stay')
    await page.keyboard.press('Enter')
    await page.waitForSelector('[role="alertdialog"]', { hidden: true })
    expect(await entries(page)).toBe(1)
    page.wire.net = 'real'
    await soon(on.texts).toEqual(['From Home'])
    await soon(() => entries(page)).toBe(0)
  })

  it('leaves nothing of the account after "Log out", and never sends it', async () => {
    const on = await board()
    const cat = await rig.signUp('offline-cat@test.dev', 'Cat')
    await ann.client.post(`${on.url}/members`, { email: 'offline-cat@test.dev' })
    const page = await open(cat, on, 'cut')
    await make(page, 'stroke', 'A private word', 0.4)
    await says(page, FOOT, HERE)
    await toHome(page)
    await askToLogOut(page)
    await Promise.all([
      page.waitForNavigation(),
      page.locator('::-p-xpath(//*[@role="alertdialog"]//button[.="Log out"])').click(),
    ])
    page.wire.net = 'real'
    const left = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]))
    expect(left).not.toContain('A private word')
    expect(left).not.toContain('doop:comment:')
    expect(left).not.toContain('Cat')
    expect(await on.texts()).toEqual([])
  })

  it('says once on Home what was written on a canvas that is closed since, with the words', async () => {
    const on = await board()
    const page = await open(ben, on, 'cut')
    await make(page, 'stroke', 'Too late', 0.4)
    await close(page)
    await toHome(page)
    const { id } = (await (await ben.client.get('/api/auth/get-session')).json()).user as { id: string }
    expect((await ann.client.delete(`${on.url}/members/${id}`)).ok).toBe(true)
    page.wire.net = 'real'
    await says(page, '[data-closed-canvas]', 'Too late')
    await page.locator('::-p-xpath(//*[@data-closed-canvas]//button[normalize-space(.)="Close"])').click()
    await page.waitForSelector('[data-closed-canvas]', { hidden: true })
    await page.reload()
    await page.waitForSelector(ACCOUNT_MENU)
    await new Promise((done) => setTimeout(done, 1_000))
    expect(await count(page, '[data-closed-canvas]')).toBe(0)
    expect(await entries(page)).toBe(1)
    expect(await on.texts()).toEqual([])
  })

  it('has no way to solve, to answer or to move a pin, and keeps the words of an answer', async () => {
    const on = await board()
    await ann.client.post(`/api/frames/${on.frames[0].id}/comments`, { x: 40, y: 60, text: 'Already there' })
    const page = await open(ann, on)
    await page.locator(pinOf('Already there')).click()
    await page.waitForSelector(THREAD)
    await setNetwork(page, false)
    await page.type(`${THREAD} textarea`, 'My answer')
    const off = (name: string) =>
      `${THREAD} ::-p-xpath(.//button[contains(., "${name}") or contains(@aria-label, "${name}")])`
    await page.waitForFunction((el) => !!document.querySelector(`${el} button[aria-disabled="true"]`), {}, THREAD)
    const solve = (await page.$(off('Solve')))!
    expect(await solve.evaluate((el) => el.getAttribute('aria-disabled'))).toBe('true')
    await solve.focus()
    await says(page, '[data-slot="tooltip"]', 'No connection')
    expect(
      await solve.evaluate((el) => document.getElementById(el.getAttribute('aria-describedby') ?? '')?.textContent),
    ).toContain('No connection')
    await solve.click()
    await page.focus(`${THREAD} textarea`)
    await page.keyboard.press('Enter')
    expect(await page.$eval(`${THREAD} textarea`, (el) => (el as HTMLTextAreaElement).value)).toBe('My answer')
    /* its pin does not follow the hand */
    await page.keyboard.press('Escape')
    await page.waitForSelector(THREAD, { hidden: true })
    const place = () => page.$eval(PIN, (el) => JSON.stringify(el.getBoundingClientRect()))
    const before = await place()
    const pin = (await (await page.$(PIN))!.boundingBox())!
    await page.mouse.move(pin.x + 12, pin.y + 12)
    await page.mouse.down()
    await page.mouse.move(pin.x + 80, pin.y + 60, { steps: 6 })
    await page.mouse.up()
    expect(await place()).toBe(before)
    expect(page.wire.sent).toEqual([])
    await setNetwork(page, true)
    if (!(await page.$(THREAD))) await page.locator(PIN).click()
    await page.waitForSelector(THREAD)
    await page.waitForFunction((el) => !document.querySelector(`${el} button[aria-disabled="true"]`), {}, THREAD)
    await page.focus(`${THREAD} textarea`)
    await page.keyboard.press('Enter')
    await soon(on.texts).toEqual(['Already there', 'My answer'])
    /* the answer alone has left, once: the hand on the pin sent nothing, late or not */
    expect(page.wire.sent.map((one) => one.split(' ')[0])).toEqual(['POST'])
  })

  it('changes what the server has, and its words are kept and sent the same way', async () => {
    const on = await board()
    const page = await open(ann, on)
    await make(page, 'stroke', 'First words', 0.4)
    await close(page)
    await soon(on.texts).toEqual(['First words'])
    page.wire.net = 'cut'
    await page.locator(pinOf('First words')).click()
    await page.locator('::-p-xpath(//*[@data-comment-popover]//button[@title="Change your words"])').click()
    await page.waitForFunction((el) => document.activeElement === document.querySelector(el), {}, FIELD)
    await page.keyboard.type(', and more')
    await says(page, FOOT, HERE)
    await kill(page)
    expect(await on.texts()).toEqual(['First words'])
    await open(ann, on)
    await soon(on.texts).toEqual(['First words, and more'])
  })

  it('says "on this phone" at 390px', async () => {
    const on = await board()
    const page = await open(ann, on, 'cut', { width: 390, height: 844 })
    const more = await page.$(`${BAR} [data-tool="mark"]`)
    await more!.click()
    const frame = (await (await page.$('[data-frame-surface]'))!.boundingBox())!
    const x = Math.max(frame.x, 0) + 40
    const y = frame.y + frame.height * 0.5
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + 50, y + 3, { steps: 5 })
    await page.mouse.up()
    await says(page, FOOT, 'Saved on this phone')
    page.wire.net = 'real'
    await soon(async () => (await on.comments()).length).toBe(1)
  })

  it('takes nothing under the name of somebody else', async () => {
    const on = await board()
    const path = `/api/frames/${on.frames[0].id}/comments`
    const send = (account?: string) =>
      ann.client.req(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(account ? { [ACCOUNT_HEADER]: account } : {}) },
        body: JSON.stringify({ x: 4, y: 4, text: 'Whose' }),
      })
    expect((await send('somebody-else')).status).toBe(401)
    expect(await on.texts()).toEqual([])
    /* a page from before the update names nobody */
    expect((await send()).ok).toBe(true)
  })
})
