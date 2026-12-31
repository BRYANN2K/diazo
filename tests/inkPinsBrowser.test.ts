import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { findBrowserPath } from '../server/screenshot.ts'
import { frameWorldPoint } from '../shared/frameRotation.ts'
import type { InkPoint } from '../shared/reviewInk.ts'
import type { Canvas, ElementComment, Frame } from '../shared/types.ts'
import { EditorRig, type EditorPerson } from './editorRig.ts'
import {
  apart,
  centre,
  focusName,
  inkBoxes,
  onScreen,
  pinNames,
  pinOf,
  pinPoint,
  pointAt,
  stillBox,
  THREAD,
  THREAD_FIELD,
  TIP,
  waitForInk,
  type Box,
} from './pinRig.ts'
import { COMMENTS } from './rightHeadRig.ts'

/* A pin for each comment, the ink one sees when one looks at it, and the thread it
   opens: in the editor, over the real server, with the pointer and the keyboard. */

const FRAME = { name: 'Hero', x: 0, y: 0, width: 400, height: 300 }
const HTML = '<body style="margin:0;background:#fff"><h1 style="margin:0;height:300px">Hero</h1></body>'
/* what is drawn, in points of the canvas: over the frame, and off any frame */
const OVER: InkPoint[] = [
  { x: 60, y: 60 },
  { x: 200, y: 110 },
]
const OFF: InkPoint[] = [
  { x: 60, y: 400 },
  { x: 180, y: 440 },
]
const CLICK = { x: 300, y: 220 }
const SAID = { drawn: 'Too far left', clicked: 'Too small', off: 'More air here', page: 'A second hero?' }

describe.skipIf(!findBrowserPath())('pins and ink', { timeout: 60_000 }, () => {
  let rig: EditorRig
  let ann: EditorPerson
  let ben: EditorPerson

  beforeAll(async () => {
    rig = await EditorRig.start({ env: { REQUIRE_EMAIL_VERIFICATION: 'false' } })
    ann = await rig.signUp('pins-ann@test.dev', 'Ann')
    ben = await rig.signUp('pins-ben@test.dev', 'Ben')
  }, 120_000)
  afterEach(() => rig.closePages())
  afterAll(() => rig?.stop())

  /** A canvas of two pages with a frame, and a comment of each kind: Ann drew one over
   *  the frame and one off it, Ben clicked once in the frame and once on the page. */
  async function board(frame: Partial<Frame> = {}) {
    const send = async <T>(path: string, body: object, by = ann) => {
      const res = await by.client.post(path, body)
      expect(res.status, path).toBeLessThan(300)
      return (await res.json()) as T
    }
    const { id, pages } = await send<Canvas>('/api/canvases', { name: 'Pins' })
    const url = `/api/canvases/${id}`
    const first = pages![0]!.id
    const second = `${id}:second`
    await ann.client.put(`${url}/pages`, {
      pages: [
        { id: first, name: 'First' },
        { id: second, name: 'Second' },
      ],
      expectedPages: pages,
    })
    await ann.client.patch(url, { linkAccess: 'edit' })
    const made = await send<Frame>(`${url}/frames`, { ...FRAME, html: HTML })
    const change = async (patch: object) => {
      expect((await ann.client.patch(`/api/frames/${made.id}`, patch)).status).toBe(200)
    }
    if (Object.keys(frame).length) await change(frame)
    const now = { ...FRAME, ...frame }
    /** Drawn, then given its words, as the window does it. */
    const draw = async (points: InkPoint[], note: string, on?: string) => {
      const { id: markId } = await send<ElementComment>(`${url}/marks`, {
        pageId: first,
        strokes: [{ kind: 'arrow', points }],
        ...(on ? { frameId: on, frame: { ...now, updatedAt: made.updatedAt } } : {}),
      })
      const res = await ann.client.patch(`/api/comments/${markId}/mark`, { note })
      expect(res.status).toBe(200)
      return (await res.json()) as ElementComment
    }
    const drawn = await draw(OVER, SAID.drawn, made.id)
    const clicked = await send<ElementComment>(`/api/frames/${made.id}/comments`, { ...CLICK, text: SAID.clicked }, ben)
    const off = await draw(OFF, SAID.off)
    const page = await send<ElementComment>(`${url}/comments`, { pageId: first, x: 300, y: 420, text: SAID.page }, ben)
    return { id, url, first, second, frame: made, change, drawn, clicked, off, page }
  }

  async function open(who: EditorPerson, id: string) {
    const page = await who.open(id)
    /* a page that opens may need longer than what one does on it */
    await page.waitForSelector('[data-comment-pin]')
    page.setDefaultTimeout(8_000)
    return page
  }
  const press = async (page: Page, ...keys: string[]) => {
    for (const key of keys) await page.keyboard.press(key as 'Enter')
  }
  const counted = (page: Page, n: string) =>
    page.waitForFunction((el, n) => document.querySelector(el)?.textContent === n, {}, COMMENTS, n)

  const near = (got: InkPoint, wanted: InkPoint, by = 1.5) => {
    expect(Math.abs(got.x - wanted.x), `x ${got.x} for ${wanted.x}`).toBeLessThanOrEqual(by)
    expect(Math.abs(got.y - wanted.y), `y ${got.y} for ${wanted.y}`).toBeLessThanOrEqual(by)
  }
  /** The two comments of a frame are where that frame takes them: the click on its point,
   *  the ink on its points and its pin at the top right of them. */
  async function follows(page: Page, frame: typeof FRAME & Partial<Frame>, drawnOn: InkPoint[] = OVER) {
    near(await pinPoint(page, SAID.clicked, 'click'), await onScreen(page, frameWorldPoint(CLICK, frame)))
    const [a, b] = await Promise.all(
      drawnOn.map((p) => onScreen(page, frameWorldPoint({ x: p.x - FRAME.x, y: p.y - FRAME.y }, frame))),
    )
    near(await pinPoint(page, SAID.drawn, 'ink'), { x: Math.max(a!.x, b!.x), y: Math.min(a!.y, b!.y) })
    await pointAt(page, pinOf(SAID.drawn))
    await waitForInk(page, 1)
    const [ink] = await inkBoxes(page)
    near(ink!, { x: Math.min(a!.x, b!.x), y: Math.min(a!.y, b!.y) })
    near({ x: ink!.x + ink!.width, y: ink!.y + ink!.height }, { x: Math.max(a!.x, b!.x), y: Math.max(a!.y, b!.y) })
    await page.mouse.move(5, 895)
    await waitForInk(page, 0)
  }

  it('shows ink while one looks at it or draws, and at no other time', async () => {
    const on = await board()
    const page = await open(ann, on.id)
    const looks = async (what: string) => {
      await waitForInk(page, 1).catch(() => {
        throw new Error(`no ink with ${what}`)
      })
      const corner = await pinPoint(page, SAID.drawn, 'ink')
      const [ink] = await inkBoxes(page)
      near(corner, { x: ink!.x + ink!.width, y: ink!.y })
    }
    const away = async () => {
      await page.mouse.move(5, 895)
      await waitForInk(page, 0)
    }
    for (const tool of ['v', 'm', 'c']) {
      await press(page, tool)
      await waitForInk(page, 0)
      expect(await pinNames(page)).toHaveLength(4)
      await pointAt(page, pinOf(SAID.drawn))
      await looks(`the pointer on its pin, tool ${tool}`)
      await away()
      /* a click has no ink */
      await pointAt(page, pinOf(SAID.clicked))
      await page.waitForSelector(TIP)
      await waitForInk(page, 0)
      await away()
    }
    await press(page, 'v')

    /* its row in the list, under the pointer and with the keyboard */
    await page.click(COMMENTS)
    const row = await page.waitForSelector(`[data-comment-row] ::-p-text(${SAID.drawn})`)
    await row!.hover()
    await looks('the pointer on its row')
    await away()
    await press(page, 'Tab')
    for (let i = 0; i < 40 && !(await focusName(page))?.includes(SAID.drawn); i++) await press(page, 'Tab')
    expect(await focusName(page)).toContain(SAID.drawn)
    await looks('the keyboard on its row')
    await page.click('[data-column-close]')
    await waitForInk(page, 0)

    /* its thread is open */
    await page.click(pinOf(SAID.drawn))
    await page.waitForSelector(THREAD)
    await page.mouse.move(5, 895)
    await looks('its thread open')
    await press(page, 'Escape')
    await page.waitForSelector(THREAD, { hidden: true })
    /* the focus came back to the pin with a key: its ink shows until it leaves */
    await looks('the keyboard on its pin')
    await page.evaluate(() => (document.activeElement as HTMLElement).blur())
    await waitForInk(page, 0)

    /* while one draws, and while its window is open */
    await press(page, 'm')
    const at = await onScreen(page, { x: 100, y: 180 })
    await page.mouse.move(at.x, at.y)
    await page.mouse.down()
    await page.mouse.move(at.x + 80, at.y + 10, { steps: 5 })
    await waitForInk(page, 1)
    await page.mouse.up()
    await page.waitForSelector('[data-mark-window]')
    await waitForInk(page, 1)
    await press(page, 'Enter')
    await page.waitForSelector('[data-mark-window]', { hidden: true })
    await away()
    /* its own pin, once the server has it */
    await expect.poll(() => pinNames(page)).toHaveLength(5)
  })

  it('follows its frame, moved, turned and sent to another page, for everybody', async () => {
    const on = await board()
    const page = await open(ben, on.id)
    await follows(page, FRAME)
    for (const patch of [{ x: 120, y: 40 }, { rotation: 90 }, { width: 500 }, { rotation: -30 }]) {
      await on.change(patch)
      const { frames } = (await (await ann.client.get(on.url)).json()) as Canvas
      const frame = { ...FRAME, ...frames[0]! }
      await page.waitForFunction(
        (want) => {
          const el = document.querySelector('[data-frame-surface]')!
          return Math.abs((el as HTMLElement).offsetWidth - want) < 1
        },
        {},
        frame.width,
      )
      await new Promise((done) => setTimeout(done, 150))
      await follows(page, frame)
    }
    /* what was drawn off any frame has not moved */
    near(await pinPoint(page, SAID.off, 'ink'), await onScreen(page, { x: OFF[1]!.x, y: OFF[0]!.y }))
    near(await pinPoint(page, SAID.page, 'click'), await onScreen(page, { x: 300, y: 420 }))

    await on.change({ hidden: true })
    await page.waitForSelector(pinOf(SAID.drawn), { hidden: true })
    expect(await pinNames(page)).toEqual([expect.stringContaining(SAID.page), expect.stringContaining(SAID.off)])
    await on.change({ hidden: false })
    await page.waitForSelector(pinOf(SAID.drawn))

    await on.change({ pageId: on.second })
    await page.waitForSelector(pinOf(SAID.drawn), { hidden: true })
    expect(await pinNames(page)).toHaveLength(2)
    /* the list and the count are those of the page */
    await counted(page, '2')
    await page.click('[data-page-id] ::-p-text(Second)').catch(() => page.click('::-p-text(Second)'))
    await page.waitForSelector(pinOf(SAID.drawn))
    expect(await pinNames(page)).toHaveLength(2)
    await counted(page, '2')
    const { frames } = (await (await ann.client.get(on.url)).json()) as Canvas
    await follows(page, { ...FRAME, ...frames[0]! })
  })

  it('goes with a frame under the pointer that drags it', async () => {
    const on = await board({ rotation: 90 })
    const page = await open(ann, on.id)
    /* on a frame that was turned already, the ink is where one drew */
    const [start, end] = await Promise.all(OVER.map((p) => onScreen(page, p)))
    near(await pinPoint(page, SAID.drawn, 'ink'), { x: end!.x, y: start!.y })
    const pins = [pinOf(SAID.drawn), pinOf(SAID.clicked)]
    const before = await Promise.all(pins.map((pin) => stillBox(page, pin)))
    const grip = centre((await (await page.$('[data-frame-title]'))!.boundingBox())!)
    await page.mouse.move(grip.x, grip.y)
    await page.mouse.down()
    for (const [dx, dy] of [
      [40, 30],
      [90, 70],
      [130, 40],
    ]) {
      await page.mouse.move(grip.x + dx!, grip.y + dy!, { steps: 3 })
      /* in the same picture as the frame, not one behind it */
      const read = await page.evaluate(
        (selectors) =>
          new Promise<{ x: number; y: number }[]>((done) =>
            requestAnimationFrame(() =>
              requestAnimationFrame(() =>
                done(
                  selectors.map((s) => {
                    const { x, y } = document.querySelector(s)!.getBoundingClientRect()
                    return { x, y }
                  }),
                ),
              ),
            ),
          ),
        ['[data-frame-surface]', ...pins],
      )
      const [surface, drawn, clicked] = read
      expect(surface).toBeDefined()
      near(drawn!, { x: before[0]!.x + dx!, y: before[0]!.y + dy! }, 12)
      expect(drawn!.x - before[0]!.x).toBeCloseTo(clicked!.x - before[1]!.x, 0)
    }
    await page.mouse.up()
  })

  it('goes with its frame when it is deleted, and comes back after undo', async () => {
    const on = await board()
    const page = await open(ann, on.id)
    await counted(page, '4')
    await page.click('[data-frame-title]')
    await press(page, 'Backspace')
    await page.waitForSelector(pinOf(SAID.drawn), { hidden: true })
    await page.waitForSelector(pinOf(SAID.clicked), { hidden: true })
    await counted(page, '2')
    expect(await pinNames(page)).toEqual([expect.stringContaining(SAID.page), expect.stringContaining(SAID.off)])
    await page.keyboard.down('Control')
    await press(page, 'z')
    await page.keyboard.up('Control')
    await page.waitForSelector(pinOf(SAID.clicked))
    await counted(page, '4')
    expect(await pinNames(page)).toHaveLength(4)
    await follows(page, FRAME)
  })

  it('is reached, read, answered and closed with the keyboard alone', async () => {
    const on = await board()
    const page = await open(ben, on.id)
    const names = await pinNames(page)
    /* the order of the list: the newest first */
    expect(names.map((name) => name?.replace(/^(Ann|Ben): /, ''))).toEqual([
      SAID.page,
      SAID.off,
      SAID.clicked,
      SAID.drawn,
    ])
    for (let i = 0; i < 80 && (await focusName(page)) !== names[0]; i++) await press(page, 'Tab')
    const walked: (string | null)[] = []
    for (let i = 0; i < 4; i++) {
      walked.push(await focusName(page))
      if (i < 3) await press(page, 'Tab')
    }
    expect(walked).toEqual(names)
    await waitForInk(page, 1)
    await press(page, 'Enter')
    await page.waitForSelector(THREAD)
    await page.waitForFunction((el) => document.activeElement === document.querySelector(el), {}, THREAD_FIELD)
    await page.keyboard.type('Like this?')
    await press(page, 'Enter')
    await page.waitForFunction((el) => document.querySelector<HTMLTextAreaElement>(el)?.value === '', {}, THREAD_FIELD)
    await page.waitForSelector(`${THREAD} li:nth-child(2)`)
    await press(page, 'Escape')
    await page.waitForSelector(THREAD, { hidden: true })
    expect(await focusName(page)).toBe(`Ann: ${SAID.drawn}. 1 reply`)
  })

  it('opens the thread of a link, on a frame that went to another page, with the pins hidden', async () => {
    const on = await board()
    await on.change({ pageId: on.second, rotation: 90 })
    const size = { width: 1400, height: 900 }
    const showPins = async (comments: boolean) => {
      const home = await ann.visit('/', size, 'en')
      const saved = JSON.stringify({ comments })
      await home.evaluate((value) => localStorage.setItem('doop:view-options', value), saved)
    }
    await showPins(false)
    for (const [comment, words] of [
      [on.drawn, SAID.drawn],
      [on.clicked, SAID.clicked],
      [on.off, SAID.off],
    ] as const) {
      const page = await ann.visit(`/c/${on.id}?page=${on.first}&comment=${comment.id}`, size, 'en')
      await page.waitForSelector(THREAD)
      expect(await page.$eval(THREAD, (el) => (el as HTMLElement).innerText)).toContain(words)
      const pin = await stillBox(page, pinOf(words))
      const thread = await stillBox(page, THREAD)
      const { x, y } = centre(pin)
      expect([x > 292, x < 1400, y > 48, y < 900], words).toEqual([true, true, true, true])
      expect(apart(pin, thread), words).toBe(true)
      /* it closes, and the pins are hidden as before */
      await press(page, 'Escape')
      await page.waitForSelector(pinOf(words), { hidden: true })
      await page.close()
    }
    /* the browser is as it was for the next test */
    await showPins(true)
  })

  describe('the thread', () => {
    it('says who, what and where in a tip, then opens beside the pin and never over it', async () => {
      const on = await board()
      await ann.client.post(`/api/comments/${on.clicked.id}/replies`, { text: 'How much bigger?' })
      const page = await open(ann, on.id)
      const tip = async (words: string) => {
        await pointAt(page, pinOf(words))
        await page.waitForSelector(TIP)
        return page.$eval(TIP, (el) => (el as HTMLElement).innerText.split('\n').filter(Boolean))
      }
      const [who, words, answers] = await tip(SAID.clicked)
      expect(who).toMatch(/^Ben\b.+/)
      expect([words, answers]).toEqual([SAID.clicked, '1 reply'])
      await page.mouse.move(5, 895, { steps: 5 })
      await page.waitForSelector(TIP, { hidden: true })
      expect(await tip(SAID.drawn)).toEqual([SAID.drawn])

      const room: Box = { x: 292, y: 0, width: 1400 - 292, height: 900 }
      let isOpen: Box | null = null
      let direct = 0
      for (const said of Object.values(SAID)) {
        /* a thread may lie over the next pin: Escape, or a press beside it, uncovers it */
        const pin = await stillBox(page, pinOf(said))
        if (isOpen && !apart(isOpen, pin)) await press(page, 'Escape')
        else if (isOpen) direct++
        await page.click(pinOf(said))
        await page.waitForFunction(
          (el, said) => document.querySelector<HTMLElement>(el)?.innerText.includes(said),
          {},
          THREAD,
          said,
        )
        expect(await page.$$(THREAD)).toHaveLength(1)
        const box = await stillBox(page, THREAD)
        isOpen = box
        expect(apart(box, await stillBox(page, pinOf(said))), said).toBe(true)
        expect(box.x >= room.x && box.x + box.width <= room.x + room.width, said).toBe(true)
        expect(box.y >= 0 && box.y + box.height <= 900, said).toBe(true)
      }
      /* one of them was opened straight from another */
      expect(direct).toBeGreaterThan(0)
      const head = await page.$eval(THREAD, (el) => (el as HTMLElement).innerText.split('\n').filter(Boolean))
      expect(head).toEqual(expect.arrayContaining(['Solve']))
      await page.click(pinOf(SAID.page))
      await page.waitForSelector(THREAD, { hidden: true })
    })

    it('sends once, keeps the words that did not go, and says it', async () => {
      const on = await board()
      const page = await open(ann, on.id)
      let isDown = true
      const sent: string[] = []
      await page.setRequestInterception(true)
      page.on('request', (request) => {
        if (request.method() !== 'POST' || !request.url().endsWith('/replies')) return void request.continue()
        sent.push(JSON.parse(request.postData()!).text)
        if (isDown) return void request.abort('connectionrefused')
        void request.continue()
      })
      await page.click(pinOf(SAID.clicked))
      await page.click(THREAD_FIELD)
      await page.keyboard.type('One')
      await page.keyboard.down('Shift')
      await press(page, 'Enter')
      await page.keyboard.up('Shift')
      await page.keyboard.type('two')
      await press(page, 'Enter')
      await page.waitForFunction(
        (el) => document.querySelector<HTMLElement>(el)?.innerText.includes('Not sent. It may be solved already.'),
        {},
        THREAD,
      )
      const typed = () => page.$eval(THREAD_FIELD, (el) => (el as HTMLTextAreaElement).value)
      expect(await typed()).toBe('One\ntwo')
      /* the words wait in the thread, closed and opened again */
      await press(page, 'Escape')
      await page.click(pinOf(SAID.drawn))
      expect(await typed()).toBe('')
      await page.click(pinOf(SAID.clicked))
      expect(await typed()).toBe('One\ntwo')
      isDown = false
      await page.click(`${THREAD} button ::-p-text(Try again)`)
      await page.waitForSelector(`${THREAD} li:nth-child(2)`)
      expect(await typed()).toBe('')
      await page.keyboard.type('Three')
      await page.keyboard.down('Control')
      await press(page, 'Enter')
      await page.keyboard.up('Control')
      await page.waitForSelector(`${THREAD} li:nth-child(3)`)
      expect(sent).toEqual(['One\ntwo', 'One\ntwo', 'Three'])
    })

    it('opens the window on one’s own words until somebody answers, and is solved for everybody', async () => {
      const on = await board()
      const page = await open(ann, on.id)
      await page.click(pinOf(SAID.drawn))
      await page.click('[data-own-words]')
      await page.waitForSelector('[data-mark-window] textarea')
      await page.waitForSelector(THREAD, { hidden: true })
      expect(await page.$eval('[data-mark-window] textarea', (el) => (el as HTMLTextAreaElement).value)).toBe(
        SAID.drawn,
      )
      await press(page, 'Enter')
      await page.waitForSelector('[data-mark-window]', { hidden: true })
      await page.click(pinOf(SAID.drawn))
      await page.waitForSelector('[data-own-words]')
      await ben.client.post(`/api/comments/${on.drawn.id}/replies`, { text: 'On it' })
      await page.waitForSelector('[data-own-words]', { hidden: true })
      /* Ben's words are not Ann's to change */
      await press(page, 'Escape')
      await page.click(pinOf(SAID.clicked))
      await page.waitForSelector(`[data-comment-popover="${on.clicked.id}"]`)
      expect(await page.$('[data-own-words]')).toBeNull()
      await page.click(`${THREAD} button ::-p-text(Solve)`)
      await page.waitForSelector(pinOf(SAID.clicked), { hidden: true })
      await counted(page, '3')
    })

    it('is read by who can only look, who learns whom to ask', async () => {
      const on = await board()
      await ann.client.patch(on.url, { linkAccess: 'view' })
      const page = await open(ben, on.id)
      await page.click(pinOf(SAID.drawn))
      const read = () => page.$eval(THREAD, (el) => (el as HTMLElement).innerText)
      await expect.poll(read).toContain('You can read here. To reply, ask Ann.')
      expect(await read()).not.toContain('Solve')
      expect(await page.$(THREAD_FIELD)).toBeNull()
    })
  })
})
