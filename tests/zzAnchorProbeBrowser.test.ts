import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot.ts'
import { ACCOUNT_HEADER } from '../shared/accountHeader.ts'
import type { Canvas, ElementComment, Frame } from '../shared/types.ts'
import { BAR } from './barStackRig.ts'
import { EditorRig, type EditorPerson } from './editorRig.ts'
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

/** The browser's own network, as when one pulls the cable. */
const setNetwork = (page: Page, isOn: boolean) => page.setOfflineMode(!isOn)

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
    const page = await who.open(id, viewport, async (page) => (state = await wire(page, who, net)))
    page.setDefaultTimeout(12_000)
    await page.waitForFunction(() => document.querySelectorAll('[data-frame-surface] iframe').length > 0)
    return Object.assign(page, { wire: state })
  }

  /** Draw or click on a frame with Mark, at a part of its height, and type. The window stays open. */
  async function make(page: Page, kind: 'stroke' | 'click', words: string, at: number, on = 0) {
    const isOn = `${BAR} [data-tool="mark"][aria-pressed="true"]`
    if (!(await page.$(isOn))) await page.keyboard.press('m')
    await page.waitForSelector(isOn)
    const frame = (await (await page.$$('[data-frame-surface]'))[on]!.boundingBox())!
    const [x, y] = [frame.x + frame.width * 0.25, frame.y + frame.height * at]
    await page.mouse.move(x, y)
    await page.mouse.down()
    if (kind === 'stroke') await page.mouse.move(x + 50, y + 3, { steps: 5 })
    await page.mouse.up()
    await page.waitForFunction((el) => document.activeElement === document.querySelector(el), {}, FIELD)
    await page.keyboard.type(words)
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

  it.each(Array.from({ length: 14 }, (_, i) => i))('probe %i', async (round) => {
    const on = await board()
    await ann.client.post(`/api/frames/${on.frames[0].id}/comments`, { x: 40, y: 60, text: 'Already there' })
    let state!: Awaited<ReturnType<typeof wire>>
    const page = await ann.open(on.id, { width: 1400, height: 900 }, async (page) => {
      await page.evaluateOnNewDocument(() => {
        if (window.top !== window) return
        const log: string[] = []
        Object.assign(window, { probeLog: log })
        const say = (what: string) => log.push(`${Math.round(performance.now())} ${what}`)
        for (const type of ['online', 'offline'])
          window.addEventListener(type, () => say(`${type} ${navigator.onLine}`))
        for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'])
          window.addEventListener(
            type,
            (e) => {
              const p = e as PointerEvent
              const at = (p.target as HTMLElement | null)?.closest?.('[data-comment-pin]')
                ? 'pin'
                : (p.target as HTMLElement)?.tagName
              say(`${type} ${p.clientX},${p.clientY} ${at} trusted=${p.isTrusted} buttons=${p.buttons}`)
            },
            true,
          )
        const real = window.fetch
        window.fetch = (...args) => {
          const url = String(args[0] instanceof Request ? args[0].url : args[0])
          if (url.includes('/anchor'))
            say(`FETCH ${url} onLine=${navigator.onLine} ${new Error('x').stack?.split('\n').slice(2, 7).join(' | ')}`)
          return real(...args)
        }
      })
      state = await wire(page, ann)
    })
    page.setDefaultTimeout(20_000)
    await page.waitForFunction(() => document.querySelectorAll('[data-frame-surface] iframe').length > 0)
    const mark = (what: string) =>
      page.evaluate(
        (what) =>
          (window as unknown as { probeLog: string[] }).probeLog.push(
            `${Math.round(performance.now())} --- ${what} onLine=${navigator.onLine}`,
          ),
        what,
      )
    await page.locator(pinOf('Already there')).click()
    await page.waitForSelector(THREAD)
    await mark(`thread open, sent ${state.sent.length}`)
    await setNetwork(page, false)
    await page.type(`${THREAD} textarea`, 'My answer')
    await page.waitForFunction((el) => !!document.querySelector(`${el} button[aria-disabled="true"]`), {}, THREAD)
    await mark(`offline, sent ${state.sent.length}`)
    await page.keyboard.press('Escape')
    await page.waitForSelector(THREAD, { hidden: true })
    const pin = (await (await page.$(PIN))!.boundingBox())!
    await mark(`before the drag, sent ${state.sent.length}`)
    await page.mouse.move(pin.x + 12, pin.y + 12)
    await page.mouse.down()
    await page.mouse.move(pin.x + 80, pin.y + 60, { steps: 6 })
    await page.mouse.up()
    await new Promise((done) => setTimeout(done, 300))
    await mark(`after the drag, sent ${state.sent.length}`)
    const log = await page.evaluate(() => (window as unknown as { probeLog: string[] }).probeLog)
    if (state.sent.length || round === 0)
      console.log(`PROBE ${round} sent=${JSON.stringify(state.sent)}\n${log.join('\n')}`)
    expect(state.sent).toEqual([])
  })
})
