import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot.ts'
import { frameWorldPoint, type TurnedRect } from '../shared/frameRotation.ts'
import { GROUP_WINDOW_MS, boxOf as boundsOf, type InkPoint } from '../shared/reviewInk.ts'
import type { Canvas, ElementComment, Frame } from '../shared/types.ts'
import { BAR } from './barStackRig.ts'
import { EditorRig, type EditorPerson } from './editorRig.ts'
import { centre, onScreen, pinOf, THREAD } from './pinRig.ts'
import { openPost, type Post } from './post.ts'
import { screenPixels } from './screenPixels.ts'

/* The window for two words, with the real pointer and keys, over the real server:
   what opens it and closes it, what is saved of the words and when it says so, who is
   told, and what one can do when the server does not take them. */

const WINDOW = '[data-mark-window]'
const FIELD = `${WINDOW} textarea`
const BIN = `${WINDOW} [data-window-stop="1"]`
const SAID = `${WINDOW} [role="status"]`
const WRONG = `${WINDOW} [role="alert"]`
const TOAST = '[data-slot="toast"]'
const PAGES = ['First', 'Second']
/* how long the server lets finished-looking words rest before it tells them by itself: well
   over the second a page waits to save, or a slow one has not said yet that a name is erased */
const SERVER_REST = 4_000

type Kind = 'stroke' | 'click'
interface Box {
  x: number
  y: number
  width: number
  height: number
}

/** What the server or the page comes to: a busy machine can take over a second for one answer. */
const soon = <T>(read: () => T, message?: string) => expect.poll(read, { timeout: 8_000, message })
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms))
const boxOf = async (page: Page, selector: string): Promise<Box> => (await (await page.$(selector))!.boundingBox())!
const apart = (a: Box, b: Box) =>
  a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y
const text = (page: Page, selector: string) =>
  page.$eval(selector, (el) => (el as HTMLElement).innerText.trim()).catch(() => null)
const toolOn = (page: Page) =>
  page.$eval(`${BAR} [data-tool][aria-pressed="true"]`, (el) => (el as HTMLElement).dataset.tool)
const focused = (page: Page) =>
  page.evaluate(() => {
    const el = document.activeElement!
    return (el.getAttribute('aria-label') ?? el.textContent ?? '').slice(0, 40) + ` ${el.tagName}`
  })
const isClosed = (page: Page) => page.waitForSelector(WINDOW, { hidden: true })
const isSaved = (page: Page) =>
  page.waitForFunction((el) => document.querySelector<HTMLElement>(el)?.innerText.trim() === 'Saved', {}, SAID)

/** A browser whose room is full: it keeps no comment, so the window has to. */
const refuseToKeep = (page: Page) =>
  page.evaluate(() => {
    const { setItem } = Storage.prototype
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith('doop:comment:')) throw new DOMException('full', 'QuotaExceededError')
      setItem.call(this, key, value)
    }
  })

async function stroke(page: Page, from: { x: number; y: number }, { width = 60, lift = true } = {}) {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  for (let i = 1; i <= 6; i++) await page.mouse.move(from.x + (width * i) / 6, from.y + 8 * Math.sin(i))
  if (lift) await page.mouse.up()
}

/** Hold the time in which one more stroke joins, and give back what lets it go on:
 *  a slow machine takes longer than that between two strokes. */
async function holdJoining(page: Page): Promise<() => Promise<void>> {
  await page.evaluate((joining) => {
    const { setTimeout: later, clearTimeout: forget } = window
    const now = Date.now
    const at = now()
    const held = new Map<number, () => void>()
    let last = 0
    Date.now = () => at
    window.setTimeout = ((run: () => void, ms?: number, ...more: unknown[]) => {
      if (ms !== joining) return later(run, ms, ...more)
      held.set(--last, run)
      return last
    }) as typeof window.setTimeout
    window.clearTimeout = (id) => (held.delete(id as number) ? undefined : forget(id))
    const release = () => {
      Object.assign(window, { setTimeout: later, clearTimeout: forget })
      Date.now = now
      held.forEach((run) => run())
    }
    Object.assign(window, { release })
  }, GROUP_WINDOW_MS)
  return () => page.evaluate(() => (window as unknown as { release: () => void }).release())
}

/** Fail or refuse the saves of a page for as long as `state.answer` says so. */
async function server(page: Page) {
  const state: { answer: 'real' | 'none' | { status: number; body: object }; saves: string[] } = {
    answer: 'real',
    saves: [],
  }
  await page.setRequestInterception(true)
  page.on('request', (request) => {
    const isSave =
      request.method() !== 'GET' && /\/(comments|marks|mark|restore)$/.test(new URL(request.url()).pathname)
    if (isSave) state.saves.push(request.method())
    if (!isSave || state.answer === 'real') return void request.continue()
    if (state.answer === 'none') return void request.abort('connectionrefused')
    const { status, body } = state.answer
    void request.respond({ status, contentType: 'application/json', body: JSON.stringify(body) })
  })
  return state
}

/* ---- the line round what a comment is about ---- */

const ROUND = '[data-about-line="thing"]'
const ROUND_PAGE = '[data-about-line="frame"]'
const GOES = '[data-about-goes] line'
const LANDING: TurnedRect = { x: 0, y: 0, width: 480, height: 640 }
const cards = ['Onboarding call, Priya', 'Churn interview, Marco', 'Discovery, Lena']
const landing = ({ more = '', buttons = ['Start free', 'Watch a tour', 'Sign in'] } = {}) =>
  `<body style="margin:0;background:#f7f4ec;font:14px/18px Arial"><main style="padding:20px 24px 0;height:510px;box-sizing:border-box">${more}
<p id="small" style="margin:0;width:max-content">New: AI tags for every interview</p>
<h1 id="title" style="margin:12px 0;width:380px;font-size:34px;line-height:42px">Every customer interview, searchable by Monday.</h1>
<div id="doors" style="display:flex;gap:10px">${buttons.map((b) => `<button style="height:36px;padding:0 16px;border:0;background:#1f5c43;color:#fff">${b}</button>`).join('')}</div>
<div id="board" style="margin-top:20px;width:400px;background:#ece7da;padding:12px;display:flex;flex-direction:column;gap:12px">
${cards.map((c, i) => `<div id="card${i}" style="background:#fff;border-radius:8px;padding:12px;height:70px;box-sizing:border-box"><p style="margin:0 0 6px;font-weight:700">${c}</p><p style="margin:0">Said on the phone.</p></div>`).join('')}
</div></main><footer style="height:130px;box-sizing:border-box;padding:40px 24px;background:#101418;color:#fff"><p id="dark" style="margin:0;width:300px;height:40px">Fieldnote, 2026</p></footer></body>`

/** Where things of the page are on the screen, as the upright box round each. `at` is where
 *  its frame is on the canvas, turned or not. */
async function thingsOnScreen(page: Page, selectors: string[], at = LANDING): Promise<Box[]> {
  const doc = (await (await page.$('[data-frame-surface] iframe'))!.contentFrame())!
  const own = await doc.evaluate(
    (all) =>
      all.map((one) => {
        const { x, y, width, height } = document.querySelector(one)!.getBoundingClientRect()
        return { x, y, width, height }
      }),
    selectors,
  )
  return Promise.all(
    own.map(async ({ x, y, width, height }) => {
      const corners: InkPoint[] = [
        { x, y },
        { x: x + width, y },
        { x: x + width, y: y + height },
        { x, y: y + height },
      ]
      return boundsOf(await Promise.all(corners.map((p) => onScreen(page, frameWorldPoint(p, at)))))
    }),
  )
}
const boxesOf = (page: Page, selector: string): Promise<Box[]> =>
  page.$$eval(selector, (all) =>
    all.map((el) => {
      const { x, y, width, height } = el.getBoundingClientRect()
      return { x, y, width, height }
    }),
  )
const isNear = (a: Box, b: Box) =>
  [a.x - b.x, a.y - b.y, a.width - b.width, a.height - b.height].every((off) => Math.abs(off) < 0.75)

/** One line round each of these things, and no other. */
const linesRound = (page: Page, selectors: string[], at = LANDING) =>
  soon(async () => {
    const [lines, things] = [await boxesOf(page, ROUND), await thingsOnScreen(page, selectors, at)]
    const right = lines.length === things.length && things.every((thing, i) => isNear(lines[i]!, thing))
    return right || { lines, things }
  }, selectors.join(', ')).toBe(true)

/** How thick the line under a thing is, and how dark: what it adds to the colour above and below
 *  it, read near a corner that our own window does not cover. */
async function lineUnder(page: Page, { x, y, width, height }: Box) {
  const free = await page.evaluate(
    (xs, bottom) => xs.find((at) => !document.elementFromPoint(at, bottom)?.closest('[data-mark-window]')),
    [x + 8, x + width - 8],
    y + height,
  )
  const clip = { x: Math.round(free!), y: Math.round(y + height) - 6, width: 1, height: 12 }
  const rows = (await screenPixels(page, clip)).map(([colour]) => parseInt(colour!.slice(1, 3), 16))
  const ground = rows[0]!
  const ink = ground > 128 ? 11 : 255
  return { isDark: ink === 11, px: rows.reduce((sum, row) => sum + (row - ground) / (ink - ground), 0) }
}

describe.skipIf(!findBrowserPath())('the window for two words', { timeout: 60_000 }, () => {
  let rig: EditorRig
  let post: Post
  let ann: EditorPerson
  let ben: EditorPerson

  beforeAll(async () => {
    post = await openPost()
    rig = await EditorRig.start({
      env: {
        ...post.env,
        DOOP_COMMENT_REST_MS: String(SERVER_REST),
        REQUIRE_EMAIL_VERIFICATION: 'false',
        RESIDENT_TASK_LIMIT: '25',
      },
    })
    ann = await rig.signUp('window-ann@test.dev', 'Ann')
    ben = await rig.signUp('window-ben@test.dev', 'Ben')
    expect((await ann.client.post('/api/webhooks', { url: post.hook, events: post.kinds })).status).toBe(200)
  }, 120_000)
  afterEach(() => rig.closePages())
  afterAll(async () => {
    await rig?.stop()
    await post?.close()
  })

  /** A canvas of two pages, a frame on the first, with Ben in it. */
  async function board() {
    const send = async <T>(path: string, body: object) => (await (await ann.client.post(path, body)).json()) as T
    const { id, pages: first } = await send<Canvas>('/api/canvases', { name: 'Words' })
    const url = `/api/canvases/${id}`
    await ann.client.put(`${url}/pages`, {
      pages: [
        { ...first![0]!, name: PAGES[0]! },
        { id: `${id}:second`, name: PAGES[1]! },
      ],
      expectedPages: first,
    })
    const html =
      '<body style="margin:0"><h1 style="margin:0;height:150px;font-size:40px">Notes that write themselves</h1><p style="margin:0;height:150px">Below</p></body>'
    const frame = await send<Frame>(`${url}/frames`, { name: 'Hero', x: 0, y: 0, width: 600, height: 300, html })
    await ann.client.patch(url, { linkAccess: 'comment' })
    await ann.client.post(`${url}/members`, { email: 'window-ben@test.dev' })
    const comments = async () => {
      const room = await ann.client.room(id)
      room.close()
      return room.messages.find((m) => m.type === 'init')!.comments as ElementComment[]
    }
    return { id, url, frame, comments }
  }
  type Board = Awaited<ReturnType<typeof board>>

  async function open(who: EditorPerson, { id }: Board, viewport?: { width: number; height: number }) {
    const page = await who.open(id, viewport)
    page.setDefaultTimeout(8_000)
    await page.waitForSelector('[data-frame-surface] iframe')
    const frame = (await (await page.waitForSelector('[data-frame-surface]'))!.boundingBox())!
    return { page, frame }
  }
  async function pick(page: Page, kind: Kind) {
    const tool = kind === 'stroke' ? 'mark' : 'comment'
    if ((await toolOn(page)) !== tool) await page.keyboard.press(kind === 'stroke' ? 'm' : 'c')
    await page.waitForFunction((t) => document.querySelector(`[data-tool="${t}"][aria-pressed="true"]`), {}, tool)
  }
  /** Draw or click at a part of the frame, and wait for the window with the keyboard in it. */
  async function begin(page: Page, frame: Box, kind: Kind, at = 0.25) {
    await pick(page, kind)
    const spot = { x: frame.x + frame.width * 0.3, y: frame.y + frame.height * at }
    if (kind === 'stroke') await stroke(page, spot)
    else await page.mouse.click(spot.x, spot.y)
    await page.waitForFunction((el) => document.activeElement === document.querySelector(el), {}, FIELD)
    return spot
  }
  const texts = async (on: Board) => (await on.comments()).map((c) => c.text)
  /** What the webhook heard of this canvas: the test before may still have news of its own. */
  const eventsOf = ({ id }: Board) => post.events.filter((event) => event.canvas.id === id)
  const kinds: Kind[] = ['stroke', 'click']

  it.each(kinds)('closes in each way after a %s, with words or without, and the tool stays', async (kind) => {
    const on = await board()
    const { page, frame } = await open(ann, on)
    const elsewhere = { x: frame.x + frame.width * 0.5, y: frame.y - 90 }
    const ways: Record<string, () => Promise<unknown>> = {
      Enter: () => page.keyboard.press('Enter'),
      Escape: () => page.keyboard.press('Escape'),
      'Ctrl+Enter': async () => {
        await page.keyboard.down('Control')
        await page.keyboard.press('Enter')
        await page.keyboard.up('Control')
      },
      'a click elsewhere': () => page.mouse.click(elsewhere.x, elsewhere.y),
    }
    let kept = 0
    /* each a little lower: off the pins of those before */
    let at = 0.02
    for (const [way, close] of Object.entries(ways))
      for (const words of ['', `Too small, by ${way}`]) {
        at += 0.11
        const spot = await begin(page, frame, kind, at)
        const room = { x: 292, y: 0, width: 1400 - 292 - 268, height: 900 }
        const box = await boxOf(page, WINDOW)
        expect(apart(box, { x: spot.x - 4, y: spot.y - 8, width: kind === 'stroke' ? 64 : 8, height: 16 }), way).toBe(
          true,
        )
        expect(box.x >= room.x && box.x + box.width <= room.x + room.width && box.y >= 0).toBe(true)
        if (words) await page.keyboard.type(words)
        await close()
        /* a click elsewhere with the Comment tool opens its own window, on the page */
        if (way === 'a click elsewhere' && kind === 'click') await page.keyboard.press('Escape')
        await isClosed(page)
        if (kind === 'stroke' || words) kept++
        await soon(async () => (await on.comments()).length, `${way} "${words}"`).toBe(kept)
        if (words) await soon(() => texts(on)).toContain(words)
        expect(await toolOn(page), way).toBe(kind === 'stroke' ? 'mark' : 'comment')
        expect(await focused(page), way).toMatch(/ BODY$/)
      }
    /* and once more, it leaves the tool */
    await page.keyboard.press('Escape')
    expect(await toolOn(page)).toBe('select')
  })

  it.each(kinds)('the bin takes a %s away for everybody, and Undo brings the same one back', async (kind) => {
    const on = await board()
    const { page, frame } = await open(ann, on)
    const { page: other } = await open(ben, on)
    await begin(page, frame, kind)
    await page.keyboard.type('Too small')
    await isSaved(page)
    const [before] = await on.comments()
    const seen = (there: boolean) =>
      other.waitForFunction(
        (want) => (document.querySelector('[data-head-comments]')?.textContent === '1') === want,
        {},
        there,
      )
    await seen(true)
    await page.click(BIN)
    await isClosed(page)
    await seen(false)
    expect(await on.comments()).toHaveLength(0)
    expect(await text(page, TOAST)).toMatch(/deleted\.\s*Undo/)
    /* the notice waits while the keyboard is on its word */
    await page.keyboard.press('Tab')
    expect(await focused(page)).toBe('Undo BUTTON')
    await page.keyboard.press('Enter')
    await soon(on.comments).toHaveLength(1)
    expect((await on.comments())[0]).toEqual(before)
    await seen(true)
    expect(await page.$(WINDOW)).toBeNull()
  })

  it('a click where nothing was said keeps nothing, and neither do a name alone or words erased', async () => {
    const on = await board()
    const { page, frame } = await open(ann, on)
    await begin(page, frame, 'click')
    await page.keyboard.type('@Ben ')
    await pause(1_200)
    await page.keyboard.press('Escape')
    expect(await on.comments()).toHaveLength(0)

    await begin(page, frame, 'click', 0.7)
    await page.keyboard.type('Oops')
    await isSaved(page)
    expect(await texts(on)).toEqual(['Oops'])
    for (let i = 0; i < 4; i++) await page.keyboard.press('Backspace')
    await page.keyboard.press('Enter')
    await soon(on.comments).toHaveLength(0)
    await pause(SERVER_REST + 300)
    expect(eventsOf(on)).toHaveLength(0)
  })

  it('works by the keyboard alone, and says "Saved" once for each stop', async () => {
    const on = await board()
    const { page, frame } = await open(ann, on)
    await begin(page, frame, 'click')
    await page.evaluate((el) => {
      const said: string[] = []
      Object.assign(window, { said })
      const region = document.querySelector<HTMLElement>(el)!
      new MutationObserver(() => {
        const now = region.innerText.trim()
        if (now) said.push(now)
      }).observe(region, { childList: true, subtree: true, characterData: true })
    }, SAID)
    const said = () => page.evaluate(() => (window as unknown as { said: string[] }).said)
    /* the letters of the tools are letters, and ⌫ deletes none of the page */
    await page.keyboard.type('vmht too smalll')
    await page.keyboard.press('Backspace')
    expect(await text(page, SAID)).toBe('')
    await isSaved(page)
    expect(await said()).toEqual(['Saved'])
    await page.keyboard.down('Shift')
    await page.keyboard.press('Enter')
    await page.keyboard.up('Shift')
    await page.keyboard.type('really')
    expect(await text(page, SAID)).toBe('')
    await isSaved(page)
    expect(await said()).toEqual(['Saved', 'Saved'])
    expect(await texts(on)).toEqual(['vmht too small\nreally'])
    expect(await toolOn(page)).toBe('comment')
    await page.keyboard.press('Tab')
    expect(await focused(page)).toBe('Delete this comment BUTTON')
    await page.keyboard.press('Tab')
    expect(await focused(page)).toBe('Your words TEXTAREA')
    /* Escape closes the list of names first */
    await page.keyboard.type(' @')
    await page.waitForSelector(`${WINDOW} [role="listbox"]`)
    await page.keyboard.press('Escape')
    await page.waitForSelector(`${WINDOW} [role="listbox"]`, { hidden: true })
    expect(await page.$(WINDOW)).not.toBeNull()
    await page.keyboard.press('Escape')
    await isClosed(page)
    expect(await focused(page)).toMatch(/ BODY$/)
  })

  it('keeps the letters in order when one types right after a name is picked, however late the page paints', async () => {
    const on = await board()
    const { page, frame } = await open(ann, on)
    await begin(page, frame, 'click')
    await page.keyboard.type('@Be')
    await page.waitForSelector(`${WINDOW} [role="option"]`)
    await page.evaluate(() => {
      window.requestAnimationFrame = (paint) => window.setTimeout(() => paint(performance.now()), 300)
    })
    await page.keyboard.press('Enter')
    for (const letter of 'look') {
      await page.keyboard.press(letter as 'l')
      await pause(100)
    }
    expect(await page.$eval(FIELD, (el) => [el.value, el.selectionStart])).toEqual(['@Ben look', 9])
  })

  it('a stroke that joins keeps the window and its words, and the next one opens its own', async () => {
    const on = await board()
    const { page, frame } = await open(ann, on)
    const letGo = await holdJoining(page)
    const spot = await begin(page, frame, 'stroke')
    const id = await page.$eval(WINDOW, (el) => el.getAttribute('data-mark-window'))
    await page.keyboard.type('Bo')
    /* it starts on the window, beside its name, and draws */
    const box = await boxOf(page, WINDOW)
    await stroke(page, { x: box.x + 6, y: box.y + box.height - 6 }, { width: -40 })
    expect(await page.$$eval('[data-ink] path', (all) => all.length)).toBe(2)
    await page.keyboard.type('th')
    expect(await page.$eval(FIELD, (el) => el.value)).toBe('Both')
    expect(await page.$eval(WINDOW, (el) => el.getAttribute('data-mark-window'))).toBe(id)
    await letGo()
    await soon(async () => (await on.comments()).map((c) => [c.id, c.ink!.strokes.length, c.text])).toEqual([
      [id, 2, 'Both'],
    ])

    await stroke(page, { x: spot.x, y: frame.y + frame.height * 0.85 })
    await page.waitForFunction(
      (el, last) => document.querySelector(el)?.getAttribute('data-mark-window') !== last,
      {},
      WINDOW,
      id,
    )
    expect(await page.$eval(FIELD, (el) => el.value)).toBe('')
    await page.keyboard.press('Enter')
    await soon(async () => (await texts(on)).sort()).toEqual(['', 'Both'])
  })

  it('with no room in the browser, says that it is not saved, draws nothing meanwhile, and saves once it can', async () => {
    const on = await board()
    const { page, frame } = await open(ann, on)
    await refuseToKeep(page)
    const net = await server(page)
    await begin(page, frame, 'stroke')
    net.answer = 'none'
    await page.keyboard.type('Too small')
    await page.waitForFunction(
      (el) => document.querySelector<HTMLElement>(el)?.innerText.includes('Not saved'),
      {},
      WRONG,
    )
    expect(await page.$eval(FIELD, (el) => el.getAttribute('aria-invalid'))).toBe('true')
    expect(await text(page, SAID)).not.toBe('Saved')
    await page.keyboard.press('Escape')
    expect(await page.$eval(FIELD, (el) => el.value)).toBe('Too small')
    await stroke(page, { x: frame.x + 40, y: frame.y + frame.height * 0.9 })
    expect(await page.$$eval('[data-ink] path', (all) => all.length)).toBe(1)
    expect(await focused(page)).toBe('Your words TEXTAREA')
    /* Home asks first */
    await page.click('[data-canvas-title] [aria-haspopup="menu"]')
    await (await page.waitForSelector('::-p-xpath(//*[@role="menuitem"][contains(., "Go to files")])'))!.click()
    await (await page.waitForSelector('::-p-xpath(//*[@role="alertdialog"]//button[.="Stay"])'))!.click()
    await page.waitForSelector('[role="alertdialog"]', { hidden: true })
    /* it also tries again by itself: the server is back as the hand comes down, so the hand is first */
    await page.exposeFunction('serverIsBack', () => void (net.answer = 'real'))
    await page.evaluate(() => {
      const { serverIsBack } = window as unknown as { serverIsBack: () => void }
      document.addEventListener('pointerdown', serverIsBack, { capture: true, once: true })
    })
    await page.locator(`${WINDOW} [data-window-stop="2"]`).click()
    await isSaved(page)
    /* and one goes on typing */
    await page.keyboard.type('!')
    await page.keyboard.press('Escape')
    await isClosed(page)
    await soon(() => texts(on)).toEqual(['Too small!'])
    expect((await on.comments())[0]!.ink!.strokes).toHaveLength(1)
  })

  it('with no room in the browser, gives up what is not saved: a click goes, and other words come back', async () => {
    const on = await board()
    const { page, frame } = await open(ann, on)
    await refuseToKeep(page)
    const net = await server(page)
    net.answer = 'none'
    await begin(page, frame, 'click')
    await page.keyboard.type('Never')
    const wrong = () =>
      page.waitForFunction((el) => document.querySelector<HTMLElement>(el)?.innerText.includes('Not saved'), {}, WRONG)
    await wrong()
    await page.click(BIN)
    await isClosed(page)
    net.answer = 'real'
    await begin(page, frame, 'click', 0.7)
    await page.keyboard.type('Once')
    await isSaved(page)
    net.answer = 'none'
    await page.keyboard.type(' more')
    await wrong()
    await page.click(BIN)
    await isClosed(page)
    net.answer = 'real'
    /* the tries of the first are over by then, with nothing to show */
    await pause(3_500)
    expect(await texts(on)).toEqual(['Once'])
  })

  it('with no room in the browser, says why when its frame goes while one types, and asks before the tab closes', async () => {
    const on = await board()
    const { page, frame } = await open(ann, on)
    await refuseToKeep(page)
    await begin(page, frame, 'click')
    await page.keyboard.type('Too small')
    await isSaved(page)
    await ann.client.delete(`/api/frames/${on.frame.id}`)
    await page.waitForSelector('[data-frame-surface]', { hidden: true })
    await page.keyboard.type(' here')
    await page.waitForFunction(
      (el) => document.querySelector<HTMLElement>(el)?.innerText.includes('Its frame is gone.'),
      {},
      WRONG,
    )
    expect(await page.$eval(FIELD, (el) => el.value)).toBe('Too small here')
    const asks: string[] = []
    page.on('dialog', (dialog) => {
      asks.push(dialog.type())
      void dialog.dismiss()
    })
    await page.close({ runBeforeUnload: true })
    await soon(() => asks).toEqual(['beforeunload'])
    /* never once it is given up */
    await page.click(BIN)
    await isClosed(page)
    await page.close({ runBeforeUnload: true })
    await soon(() => page.isClosed()).toBe(true)
    expect(asks).toHaveLength(1)
  })

  it('starts with the agent’s name from Ask AI, which alone is no word, and says who picks it up', async () => {
    const on = await board()
    const { page, frame } = await open(ann, on)
    const pickHeading = async () => {
      await page.mouse.click(frame.x + 60, frame.y + 30)
      await page.mouse.click(frame.x + 60, frame.y + 30)
      await page.waitForSelector('::-p-xpath(//*[@data-comment-ui]//button[contains(., "Ask AI")])')
    }
    await pickHeading()
    await (await page.waitForSelector('::-p-xpath(//*[@data-comment-ui]//button[contains(., "Ask AI")])'))!.click()
    await page.waitForFunction((el) => document.activeElement === document.querySelector(el), {}, FIELD)
    const caret = await page.$eval(FIELD, (el) => [el.value, el.selectionStart])
    expect(caret).toEqual(['@Diazo ', 7])
    expect(await text(page, '#mark-window-foot')).toBe('Diazo will pick this up')
    await pause(1_200)
    await page.keyboard.press('Escape')
    await isClosed(page)
    expect(await on.comments()).toHaveLength(0)

    /* no task is left when the words are finished: they are saved, and nobody was asked */
    await page.setRequestInterception(true)
    page.on('request', (request) => {
      const isEnd = request.method() === 'PATCH' && request.postData()?.includes('"done":true')
      if (!isEnd) return void request.continue()
      void on.comments().then(([comment]) =>
        request.respond({
          status: 403,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'resident_limit', used: 25, limit: 25, comment }),
        }),
      )
    })
    if (!(await page.$('::-p-xpath(//*[@data-comment-ui]//button[contains(., "Ask AI")])'))) await pickHeading()
    await (await page.waitForSelector('::-p-xpath(//*[@data-comment-ui]//button[contains(., "Ask AI")])'))!.click()
    await page.waitForFunction((el) => document.activeElement === document.querySelector(el), {}, FIELD)
    await page.keyboard.type('make it bolder')
    await isSaved(page)
    await page.keyboard.press('Enter')
    await isClosed(page)
    await page.waitForFunction((el) => document.querySelector(el)?.textContent?.includes('nobody was asked'), {}, TOAST)
    expect(await page.$(WINDOW)).toBeNull()
    expect(await texts(on)).toEqual(['@Diazo make it bolder'])
  })

  it('says why when somebody answers while one types, and keeps the words to copy', async () => {
    const on = await board()
    const { page, frame } = await open(ann, on)
    await begin(page, frame, 'stroke')
    await page.keyboard.type('Too small')
    await isSaved(page)
    await page.keyboard.type(' and')
    const [comment] = await on.comments()
    await ben.client.post(`/api/comments/${comment!.id}/replies`, { text: 'Agreed' })
    await page.waitForFunction(
      (el) => document.querySelector<HTMLElement>(el)?.innerText.includes('Somebody has answered'),
      {},
      WRONG,
    )
    expect(await page.$eval(FIELD, (el) => [el.value, el.readOnly])).toEqual(['Too small and', true])
    await page.waitForFunction(
      (el) => document.querySelector<HTMLElement>(el)?.innerText.includes('Not saved'),
      {},
      WRONG,
    )
    await page.click(BIN)
    await isClosed(page)
    expect((await on.comments()).find((c) => c.id === comment!.id)?.text).toBe('Too small')
  })

  it('tells a person once, or never: a name erased, a window opened twice, a name picked after a stroke', async () => {
    const on = await board()
    const { page, frame } = await open(ann, on)
    const mentions = () => post.mails.filter((m) => /mentioned[ _]you/.test(m.subject) && m.text.includes(on.id))
    const pickBen = async () => {
      await page.keyboard.type('@Be')
      await page.waitForSelector(`${WINDOW} [role="option"]`)
      await page.keyboard.press('Enter')
    }
    /* erased */
    await begin(page, frame, 'stroke')
    await pickBen()
    await isSaved(page)
    for (let i = 0; i < 5; i++) await page.keyboard.press('Backspace')
    await page.keyboard.type('Bare')
    await isSaved(page)
    await page.keyboard.press('Enter')
    await soon(() => eventsOf(on).length).toBe(1)
    await pause(300)
    expect(mentions()).toHaveLength(0)

    /* opened twice, on the same words */
    await begin(page, frame, 'click', 0.7)
    await pickBen()
    await page.keyboard.type('look')
    await page.keyboard.press('Escape')
    await soon(mentions).toHaveLength(1)
    await page.keyboard.press('v')
    /* Ben has his email before this page has the answer, and its pin */
    await (await page.waitForSelector('[data-comment-pin][aria-label^="Ann: @Ben look"]'))!.click()
    await (await page.waitForSelector('[data-own-words]'))!.click()
    await page.waitForSelector(FIELD)
    expect(await page.$eval(FIELD, (el) => el.value)).toBe('@Ben look')
    await page.keyboard.type(' again')
    await isSaved(page)
    await page.keyboard.press('Escape')
    await soon(() => texts(on)).toContain('@Ben look again')

    /* picked after a stroke */
    await begin(page, frame, 'stroke', 0.9)
    await pickBen()
    await page.keyboard.press('Escape')
    await soon(mentions).toHaveLength(2)
    await pause(SERVER_REST + 300)
    expect(mentions()).toHaveLength(2)
    expect(mentions().every((m) => m.to === 'window-ben@test.dev')).toBe(true)
    expect(eventsOf(on)).toHaveLength(3)
  })

  it.each(kinds)('opens again on one’s own words from a %s, until somebody answers', async (kind) => {
    const on = await board()
    const { page, frame } = await open(ann, on)
    await begin(page, frame, kind)
    await page.keyboard.type('First')
    await page.keyboard.press('Enter')
    await soon(() => texts(on)).toEqual(['First'])
    /* a page that did not write it */
    await page.reload()
    await page.waitForSelector('[data-frame-surface] iframe')
    const [comment] = await on.comments()
    const pin = '[data-comment-pin][aria-label^="Ann: First"]'
    await (await page.waitForSelector(pin))!.click()
    await (await page.waitForSelector('[data-own-words]'))!.click()
    await page.waitForSelector(FIELD)
    await page.keyboard.type(' then')
    await page.keyboard.press('Enter')
    await soon(() => texts(on)).toEqual(['First then'])
    await ben.client.post(`/api/comments/${comment!.id}/replies`, { text: 'Agreed' })
    await (await page.waitForSelector('[data-comment-pin][aria-label^="Ann: First then"]'))!.click()
    await page.waitForFunction(() => document.body.innerText.includes('Agreed'))
    expect(await page.$('[data-own-words]')).toBeNull()
  })

  const ways: [string, (page: Page, away: string) => Promise<unknown>][] = [
    ['another page', (page) => page.click(`[title="${PAGES[1]}"]`)],
    [
      'Home',
      async (page) => {
        await page.click('[data-canvas-title] [aria-haspopup="menu"]')
        await (await page.waitForSelector('::-p-xpath(//*[@role="menuitem"][contains(., "Go to files")])'))!.click()
      },
    ],
    ['Back', (page) => page.evaluate(() => history.back())],
    ['another canvas', (page, away) => page.goto(new URL(`/c/${away}`, page.url()).href)],
    ['a reload', (page) => page.reload()],
    ['a tab that closes', (page) => page.close({ runBeforeUnload: true })],
  ]
  it('loses no letter typed just before one leaves, in any way', async () => {
    const away = await board()
    const on = await board()
    for (const kind of kinds)
      for (const [i, [name, leave]] of ways.entries()) {
        const { page: first } = await open(ann, away)
        await first.goto(new URL(`/c/${on.id}`, first.url()).href)
        await first.waitForSelector('[data-frame-surface] iframe')
        const frame = await boxOf(first, '[data-frame-surface]')
        /* each on a spot of its own: a click on the pin of the one before opens that one */
        await begin(first, frame, kind, 0.1 + 0.14 * i)
        const words = `${kind}, ${name}`
        await first.keyboard.type(words)
        await pause(200)
        await leave(first, away.id)
        await soon(() => texts(on), words).toContain(words)
        await rig.closePages()
      }
    expect((await texts(on)).length).toBe(kinds.length * ways.length)
  }, 120_000)

  it('gives somebody who can only comment other words, and no role', async () => {
    const on = await board()
    const guest = await rig.signUp('window-cat@test.dev', 'Cat')
    const { page, frame } = await open(guest, on)
    await begin(page, frame, 'click')
    expect(await page.$eval(FIELD, (el) => el.placeholder)).toBe('Two words, or @ to name somebody')
    await page.keyboard.type('@')
    await page.waitForSelector(`${WINDOW} [role="option"]`)
    expect(await text(page, `${WINDOW} [role="listbox"]`)).not.toMatch(/Diazo|UX/)
    const { page: own, frame: at } = await open(ann, on)
    await begin(own, at, 'click')
    expect(await own.$eval(FIELD, (el) => el.placeholder)).toBe('Two words, or @ to ask an agent')
    await own.keyboard.type('@')
    await own.waitForSelector(`${WINDOW} [role="option"]`)
    expect(await text(own, `${WINDOW} [role="listbox"]`)).toMatch(/Diazo/)
  })

  /** A page with something of each kind on it. */
  async function landingPage() {
    const on = await board()
    await ann.client.patch(`/api/frames/${on.frame.id}`, { ...LANDING, html: landing() })
    const page = await ann.open(on.id, { width: 1440, height: 900 })
    page.setDefaultTimeout(8_000)
    const doc = (await (await page.waitForSelector('[data-frame-surface] iframe'))!.contentFrame())!
    await doc.waitForSelector('#dark')
    const at = async (selector: string) => (await thingsOnScreen(page, [selector]))[0]!
    const draw = async (...[first, ...rest]: InkPoint[]) => {
      await page.mouse.move(first!.x, first!.y)
      await page.mouse.down()
      for (const { x, y } of rest) await page.mouse.move(x, y, { steps: 4 })
      await page.mouse.up()
    }
    const loopRound = async (...selectors: string[]) => {
      const { x, y, width, height } = boundsOf(
        (await thingsOnScreen(page, selectors)).flatMap((b) => [b, { x: b.x + b.width, y: b.y + b.height }]),
      )
      const turn = (i: number) => (i / 24) * Math.PI * 2
      await draw(
        ...Array.from({ length: 25 }, (_, i) => ({
          x: x + width / 2 + (width / 2 + 14) * Math.cos(turn(i)),
          y: y + height / 2 + (height / 2 + 10) * Math.sin(turn(i)),
        })),
      )
    }
    const close = async () => {
      await page.keyboard.press('Escape')
      await isClosed(page)
      expect(await page.$$(`${ROUND}, ${ROUND_PAGE}, ${GOES}`)).toHaveLength(0)
    }
    return { on, page, at, draw, loopRound, close }
  }
  const part = ({ x, y, width, height }: Box, across: number, down: number) => ({
    x: x + width * across,
    y: y + height * down,
  })

  it('has a thin line round what it is about, and a dashed one where a thing goes', async () => {
    const { page, at, draw, loopRound, close } = await landingPage()
    const [small, title, first, second, last, holder, dark] = await Promise.all(
      ['#small', '#title', '#card0', '#card1', '#card2', '#board', '#dark'].map(at),
    )
    await page.keyboard.press('m')
    await draw(part(small!, -0.02, 0.5), part(small!, 1.02, 0.5))
    await linesRound(page, ['#small'])
    /* the same once it is saved, when the thing has its id */
    await isSaved(page)
    await linesRound(page, ['#small'])
    expect(await page.$(GOES)).toBeNull()
    await close()

    await loopRound('#doors button:nth-child(1)', '#doors button:nth-child(2)')
    await linesRound(page, ['#doors button:nth-child(1)', '#doors button:nth-child(2)'])
    await close()

    /* to the top: between the first card and the edge of what holds them */
    const goesTo = (y: number, beside: Box) =>
      soon(async () => {
        const [line, ...more] = await boxesOf(page, GOES)
        const wanted = { x: beside.x, y, width: beside.width, height: 0 }
        return (!!line && !more.length && isNear(line, wanted)) || { line, wanted }
      }).toBe(true)
    await draw(part(last!, 0.7, 0.5), part(first!, 0.8, 0.2))
    await linesRound(page, ['#card2'])
    await goesTo((holder!.y + first!.y) / 2, first!)
    /* 4 on and 3 off, read at its right end: the window lies over the other one */
    const [line] = await boxesOf(page, GOES)
    const end = { x: Math.round(line!.x + line!.width) - 42, y: Math.floor(line!.y) - 1, width: 42, height: 3 }
    const dashes = (await screenPixels(page, end))
      .map((row) => row.map((colour) => parseInt(colour.slice(1, 3), 16) < 190))
      .reduce((all, row) => all.map((on, i) => on || row[i]!))
    const starts = dashes.flatMap((on, i) => (on && i && !dashes[i - 1] ? [i] : []))
    expect(starts.length).toBeGreaterThanOrEqual(5)
    expect(starts.slice(1).every((x, i) => x - starts[i]! === 7)).toBe(true)
    await close()

    /* between two things, once */
    await draw(part(first!, 0.7, 0.5), part(second!, 0.8, 0.8))
    await linesRound(page, ['#card0'])
    await goesTo((second!.y + second!.height + last!.y) / 2, second!)
    await close()

    /* a click: one line, whatever part of the thing was clicked, black on light and white on dark */
    await page.keyboard.press('c')
    const click = async (point: InkPoint) => {
      await page.mouse.click(point.x, point.y)
      await page.waitForSelector(WINDOW)
    }
    await click(part(title!, 0.3, 0.3))
    await linesRound(page, ['#title'])
    /* with the pointer on another thing, that one has the same line, and its name */
    const other = part(small!, 0.5, 0.5)
    await page.mouse.move(other.x - 20, other.y)
    await pause(80) // the frame is asked every 40 ms at most
    await page.mouse.move(other.x, other.y)
    await soon(async () => (await boxesOf(page, '[data-hover-outline]')).some((b) => isNear(b, small!))).toBe(true)
    await linesRound(page, ['#title'])
    await page.mouse.move(5, 895)
    const black = await lineUnder(page, title!)
    expect(black.isDark).toBe(true)
    expect(black.px).toBeGreaterThan(0.6)
    expect(black.px).toBeLessThan(1.4)
    await close()
    await click(part(dark!, 0.1, 0.3))
    await linesRound(page, ['#dark'])
    await page.mouse.move(5, 895)
    const white = await lineUnder(page, dark!)
    expect(white.isDark).toBe(false)
    expect(white.px).toBeGreaterThan(0.6)
    expect(white.px).toBeLessThan(1.4)
    await close()

    /* beside everything it is the page, and off every frame there is no line */
    await click(part(title!, 1.1, 0.5))
    await page.waitForSelector(ROUND_PAGE)
    const [whole] = await boxesOf(page, ROUND_PAGE)
    expect(isNear(whole!, await boxOf(page, '[data-frame-surface]'))).toBe(true)
    expect(await page.$(ROUND)).toBeNull()
    await close()
    const surface = await boxOf(page, '[data-frame-surface]')
    await click({ x: surface.x - 60, y: surface.y + 200 })
    await page.keyboard.type('Off the page')
    await isSaved(page)
    expect(await page.$$(`${ROUND}, ${ROUND_PAGE}`)).toHaveLength(0)
  })

  it('keeps its line on the thing while the page is edited, moved, turned and seen from afar', async () => {
    const { on, page, loopRound, close } = await landingPage()
    const buttons = ['#doors button:nth-child(1)', '#doors button:nth-child(2)']
    await page.keyboard.press('m')
    await loopRound(...buttons)
    await linesRound(page, buttons)
    await page.keyboard.type('Bigger')
    await isSaved(page)
    await close()
    await page.keyboard.press('v')
    const openPin = async () => {
      await (await page.waitForSelector(pinOf('Bigger')))!.click()
      await page.waitForSelector(THREAD)
    }
    await openPin()
    await linesRound(page, buttons)
    /* nothing moves, so the frame says nothing */
    const messages = await page.evaluate(async () => {
      let count = 0
      const hear = (e: MessageEvent) => (e.data?.type === 'doop:about-at' ? count++ : 0)
      window.addEventListener('message', hear)
      await new Promise((done) => setTimeout(done, 600))
      window.removeEventListener('message', hear)
      return count
    })
    expect(messages).toBe(0)

    /* so far that a frame is a picture: this one keeps its page */
    const wheel = async (deltaY: number, times: number) => {
      const middle = centre(await boxOf(page, '[data-frame-surface]'))
      await page.mouse.move(middle.x, middle.y)
      await page.keyboard.down('Control')
      for (let i = 0; i < times; i++) await page.mouse.wheel({ deltaY })
      await page.keyboard.up('Control')
    }
    await wheel(100, 8)
    await soon(async () => (await boxOf(page, '[data-frame-surface]')).width).toBeLessThan(96)
    await pause(600)
    await linesRound(page, buttons)
    await wheel(-100, 8)
    await soon(async () => (await boxOf(page, '[data-frame-surface]')).width).toBeGreaterThan(300)
    await linesRound(page, buttons)

    const edit = (patch: object) => ann.client.patch(`/api/frames/${on.frame.id}`, patch)
    const inFrame = async (selector: string) => {
      const doc = (await (await page.$('[data-frame-surface] iframe'))!.contentFrame())!
      await doc.waitForSelector(selector)
    }
    /* what is saved has the id of the first one, which an edit keeps */
    const saved = async () => {
      const room = await ann.client.room(on.id)
      room.close()
      return (room.messages.find((m) => m.type === 'init') as unknown as { canvas: Canvas }).canvas.frames[0]!.html
    }
    const more = '<p id="more" style="margin:0 0 14px">A line above everything</p>'
    const html = (await saved()).replace('<p id="small"', `${more}<p id="small"`)
    await edit({ html: html.replace('Watch a tour', 'Watch a short tour') })
    await inFrame('#more')
    await linesRound(page, buttons)
    const turned = { x: 60, y: -30, width: 460, height: 640, rotation: 14 }
    await edit(turned)
    await linesRound(page, buttons, turned)

    /* the second one leaves, and the next takes its place in the page: it is not the same */
    const without = html.replace(/<button[^>]*>Watch a tour<\/button>/, '')
    expect(without).not.toBe(html)
    await edit({ html: without })
    await linesRound(page, [buttons[0]!], turned)

    const [comment] = await on.comments()
    /* a link opens it too. The line takes no click: what is under it is picked, and the thread closes */
    await edit({ ...LANDING, rotation: 0 })
    await page.goto(new URL(`/c/${on.id}?frame=${on.frame.id}&comment=${comment!.id}`, page.url()).href)
    await page.waitForSelector(THREAD)
    await inFrame('#doors button')
    await linesRound(page, [buttons[0]!])
    const [round] = await boxesOf(page, ROUND)
    await page.mouse.click(round!.x + round!.width / 2, round!.y - 0.5)
    await page.waitForSelector(THREAD, { hidden: true })
    await page.waitForSelector('[data-element-outline]')
    expect(await page.$(ROUND)).toBeNull()

    await page.keyboard.press('Escape')
    await openPin()
    /* somebody solves it: the thread stays to say so, with its line, and both go */
    await ben.client.post(`/api/comments/${comment!.id}/resolve`, {})
    await page.waitForSelector(`${THREAD} [role="status"]`)
    await linesRound(page, [buttons[0]!])
    await page.keyboard.press('Escape')
    await page.waitForSelector(THREAD, { hidden: true })
    expect(await page.$(ROUND)).toBeNull()
  })

  it.each([900, 390])('opens in the same place of the page at %ipx, whole on the screen', async (width) => {
    const on = await board()
    const { page, frame } = await open(ann, on, { width, height: 844 })
    for (const kind of kinds) {
      await begin(page, frame, kind)
      const box = await boxOf(page, WINDOW)
      expect(box.x >= 0 && box.x + box.width <= width && box.y >= 0 && box.y + box.height <= 844).toBe(true)
      await page.keyboard.type(kind)
      await page.keyboard.press('Enter')
      await isClosed(page)
    }
    await soon(async () => (await texts(on)).sort()).toEqual(['click', 'stroke'])
  })
})
