// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { InkStroke } from '../shared/reviewInk'
import type { Canvas, ElementComment } from '../shared/types'
import type { Drawing } from '../src/lib/drawings'
import type { Kept } from '../src/lib/keptComments'

/* What this browser keeps of comments that the server does not have: whose they are, how
   long they stay, and what is said when they cannot be kept. A page is a fresh load of the
   modules; killing it lets go of its locks, its timers and its listeners, and says nothing. */

const ANN = 'account-ann'
const BEN = 'account-ben'
const PREFIX = 'doop:comment:'

vi.mock('../src/lib/posthog', () => ({ posthog: { capture: () => {}, reset: () => {} } }))

type Request = { method: string; path: string; body: Record<string, unknown>; account: string | null }
let asked: Request[] = []
let server: (request: Request) => Response | Promise<Response>
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
const offline = () => Promise.reject(new TypeError('Failed to fetch'))

const locks = new Map<string, symbol>()
const listeners: [string, EventListenerOrEventListenerObject][] = []
let page = Symbol('page')

/** The locks of a browser: each goes with the page that holds it. */
const fakeLocks = {
  async request(name: string, _options: unknown, run: (lock: object | null) => unknown) {
    const mine = page
    if (locks.has(name)) return run(null)
    locks.set(name, mine)
    const done = await run({ name })
    if (locks.get(name) === mine) locks.delete(name)
    return done
  },
}

const canvasOf = (id: string): Canvas =>
  ({
    id,
    name: `Canvas ${id}`,
    frames: [],
    pages: [{ id: 'p1', name: 'Page 1' }],
    components: [],
  }) as unknown as Canvas

async function openPage(account: string | null, canvasId = 'c1') {
  kill()
  vi.resetModules()
  const comments = await import('../src/lib/keptComments')
  const { useStore } = await import('../src/lib/store')
  const { setWordsOwner, purgeWords } = await import('../src/lib/parkedWords')
  useStore.setState({ canvas: canvasOf(canvasId), activePageId: 'p1', comments: [] })
  setWordsOwner(account)
  comments.setKeptOwner(account)
  await settle()
  const write = async (words: string, on = canvasId): Promise<Kept> => {
    const kept = comments.keepClick(on, { pageId: 'p1', x: 10, y: 20 })
    comments.writeWords(kept, words)
    await vi.advanceTimersByTimeAsync(1_000)
    comments.finish(kept)
    await settle()
    return kept
  }
  const shown = () => comments.useKept.getState().list.map(({ kept }) => kept.queue.view().text)
  return { ...comments, useStore, setWordsOwner, purgeWords, write, shown }
}

/** The tab goes, with nothing said to it. */
function kill() {
  vi.clearAllTimers()
  for (const [name, holder] of locks) if (holder === page) locks.delete(name)
  for (const [type, run] of listeners.splice(0)) window.removeEventListener(type, run)
  page = Symbol('page')
}

/* how many entries fit. Put in place before anything touches the storage, which keeps the
   function it had then */
let room = Infinity
const { setItem } = Storage.prototype
Storage.prototype.setItem = function (this: Storage, key: string, value: string) {
  if (key.startsWith(PREFIX) && this.getItem(key) === null && keys().length >= room)
    throw new DOMException('full', 'QuotaExceededError')
  setItem.call(this, key, value)
}

const settle = () => vi.advanceTimersByTimeAsync(0)
const keys = () => Object.keys(localStorage).filter((key) => key.startsWith(PREFIX))
const entries = () => keys().map((key) => JSON.parse(localStorage.getItem(key)!) as Record<string, never>)
const made = () => asked.filter(({ method, path }) => method === 'POST' && path.endsWith('/comments'))

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  room = Infinity
  asked = []
  server = offline
  Object.defineProperty(navigator, 'locks', { value: fakeLocks, configurable: true })
  const listen = window.addEventListener.bind(window)
  vi.spyOn(window, 'addEventListener').mockImplementation(((type: string, run: EventListener, how?: boolean) => {
    listeners.push([type, run])
    listen(type, run, how)
  }) as typeof window.addEventListener)
  vi.stubGlobal('fetch', (path: string, init: RequestInit) => {
    const headers = new Headers(init.headers)
    const body = init.body ? (JSON.parse(init.body as string) as Record<string, unknown>) : {}
    const request = { method: init.method ?? 'GET', path, body, account: headers.get('x-doop-account') }
    asked.push(request)
    return Promise.resolve(server(request))
  })
})
afterEach(() => {
  kill()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

/** A server that takes everything, and has a comment once for each id. */
function working() {
  const has = new Map<string, ElementComment>()
  server = ({ method, path, body }) => {
    if (method === 'DELETE') return json(200, { ok: has.delete(path.split('/')[3]!) })
    const id = (body.id as string | undefined) ?? path.split('/')[3]!
    const canvasId = path.split('/')[3]!
    const before = has.get(id)
    const text = method === 'PATCH' ? ((body.note as string | undefined) ?? before?.text) : (before?.text ?? body.text)
    const comment = {
      ...before,
      id,
      canvasId: before?.canvasId ?? canvasId,
      text,
      from: 'Ann',
      at: 1,
    } as ElementComment
    has.set(id, comment)
    return json(200, comment)
  }
  return has
}

describe('what is kept', () => {
  it('is on the page again after the tab was killed, and leaves in the order it was made', async () => {
    const before = await openPage(ANN)
    for (const words of ['one', 'two', 'three']) await before.write(words)
    expect(keys()).toHaveLength(3)

    const has = working()
    const after = await openPage(ANN)
    expect(after.shown()).toEqual(['one', 'two', 'three'])
    await settle()
    expect([...has.values()].map((c) => c.text)).toEqual(['one', 'two', 'three'])
    expect(keys()).toEqual([])
  })

  it('goes by the order one wrote, whatever the clock says', async () => {
    const before = await openPage(ANN)
    await before.write('first')
    vi.setSystemTime(Date.now() - 3_600_000)
    await before.write('second')
    working()
    await openPage(ANN)
    await settle()
    expect(
      made()
        .map(({ body }) => body.text)
        .slice(-2),
    ).toEqual(['first', 'second'])
  })

  it('has the words a second after the last key, and those of the last second when the page closes', async () => {
    const one = await openPage(ANN)
    const kept = one.keepClick('c1', { pageId: 'p1', x: 1, y: 2 })
    one.writeWords(kept, 'Too')
    expect(keys()).toEqual([])
    await vi.advanceTimersByTimeAsync(1_000)
    expect(entries()).toMatchObject([{ state: { want: { text: 'Too' } } }])
    one.writeWords(kept, 'Too small')
    window.dispatchEvent(new Event('pagehide'))
    expect(entries()).toMatchObject([{ tab: '', state: { want: { text: 'Too small' } } }])
  })

  it('is each account’s own: unseen, uncounted and unsent for the other, on two canvases', async () => {
    const ann = await openPage(ANN)
    await ann.write('of Ann, here')
    await ann.write('of Ann, there', 'c2')
    asked = []

    working()
    const ben = await openPage(BEN)
    expect(ben.shown()).toEqual([])
    expect(ben.unsentCount()).toBe(0)
    server = offline
    await ben.write('of Ben')
    await vi.advanceTimersByTimeAsync(60_000)
    expect(new Set(asked.map(({ account }) => account))).toEqual(new Set([BEN]))
    expect(JSON.stringify(asked)).not.toContain('of Ann')
    expect(keys()).toHaveLength(3)

    const back = await openPage(ANN, 'c2')
    expect(back.shown()).toEqual(['of Ann, here', 'of Ann, there'])
    expect(back.toldRows(back.useKept.getState().list, 'c2').map(({ text }) => text)).toEqual(['of Ann, there'])
  })

  it('waits for its account when a session ends on its own, or an admin looks as somebody else', async () => {
    const ann = await openPage(ANN)
    await ann.write('kept')
    /* what App says of both: nobody writes here */
    ann.setWordsOwner(null)
    ann.setKeptOwner(null)
    expect(ann.shown()).toEqual([])
    expect(keys()).toHaveLength(1)
    asked = []
    working()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(asked).toEqual([])
    ann.setKeptOwner(ANN)
    expect(ann.shown()).toEqual(['kept'])
    await settle()
    expect(made()).toHaveLength(1)
    expect(keys()).toEqual([])
  })

  it('stays whatever its age and its number', async () => {
    const ann = await openPage(ANN)
    for (let i = 0; i < 60; i++) await ann.write(`words ${i}`, `canvas${i}`)
    vi.setSystemTime(Date.now() + 400 * 24 * 60 * 60 * 1000)
    const later = await openPage(ANN)
    expect(later.unsentCount()).toBe(60)
  })
})

describe('an entry of another build', () => {
  /* written by hand: this is what the first version leaves, and every later one has to send */
  const first = {
    v: 1,
    order: 4,
    tab: 'gone',
    id: 'by-hand-0001',
    canvasId: 'c1',
    canvasName: 'Canvas c1',
    pageId: 'p1',
    drawn: false,
    at: 1766836800000,
    make: { path: '/api/canvases/c1/comments', body: { pageId: 'p1', x: 5, y: 6 }, words: 'text' },
    spot: { x: 5, y: 6 },
    state: {
      want: { text: 'from before', done: false, gone: false },
      has: { there: 'maybe', text: '', done: false, sure: true, removed: 'no' },
    },
  }

  it('is sent by this one, when it is older', async () => {
    localStorage.setItem(`${PREFIX}${ANN}:c1:k1`, JSON.stringify(first))
    const has = working()
    await openPage(ANN)
    await settle()
    expect([...has.values()]).toMatchObject([{ id: 'by-hand-0001', text: 'from before' }])
    expect(made()[0]!.body).toMatchObject({ pageId: 'p1', x: 5, y: 6, done: false })
  })

  it('that cannot be read is shown with its words, and goes only by hand', async () => {
    localStorage.setItem(`${PREFIX}${ANN}:c1:k2`, JSON.stringify({ ...first, v: 9 }))
    localStorage.setItem(`${PREFIX}${ANN}:c1:k3`, '{"state":{"want":{"text":"cut \\"here\\"","do')
    const ann = await openPage(ANN)
    const { unread } = ann.useKept.getState()
    expect(unread.map(({ words }) => words).sort()).toEqual(['cut "here"', 'from before'])
    expect(ann.unsentCount()).toBe(2)
    expect(asked).toEqual([])
    ann.forgetUnread(unread[0]!)
    expect(keys()).toHaveLength(1)
  })
})

describe('a browser that cannot keep it', () => {
  it('says "Not saved" and holds the window, from the first one', async () => {
    room = 0
    const ann = await openPage(ANN)
    const kept = await ann.write('nowhere')
    expect(ann.keptView(kept)).toMatchObject({ failure: { kind: 'silent' }, holds: true, here: false })
    expect(ann.unsavedComments()).toEqual([kept])
    const leaving = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(leaving)
    expect(leaving.defaultPrevented).toBe(true)
  })

  it('lets go of the window once one gives it up, or deletes it, with no answer from the server', async () => {
    room = 0
    const ann = await openPage(ANN)
    ann.giveUp(await ann.write('given up'))
    expect(ann.unsavedComments()).toEqual([])
    ann.binComment(await ann.write('deleted'))
    expect(ann.unsavedComments()).toEqual([])
    await vi.advanceTimersByTimeAsync(30_000)
    expect(ann.unsavedComments()).toEqual([])
  })

  it('says it of the tenth alone, and nobody is held by the nine others', async () => {
    room = 9
    const ann = await openPage(ANN)
    for (let i = 1; i <= 9; i++) await ann.write(`words ${i}`)
    expect(ann.unsavedComments()).toEqual([])
    const tenth = await ann.write('words 10')
    expect(ann.unsavedComments()).toEqual([tenth])
    expect(keys()).toHaveLength(9)
  })
})

describe('what is said', () => {
  it('is "saved here" at once without an answer, and nothing before two seconds with one that is late', async () => {
    const ann = await openPage(ANN)
    const kept = await ann.write('far')
    expect(ann.keptView(kept)).toMatchObject({ failure: null, here: true, saved: false })

    server = () => new Promise(() => {})
    const slow = await openPage(ANN)
    slow.useStore.setState({ comments: [] })
    server = working() && server
    await vi.advanceTimersByTimeAsync(20_000)
    server = () => new Promise(() => {})
    const late = slow.keepClick('c1', { pageId: 'p1', x: 1, y: 1 })
    slow.writeWords(late, 'slow')
    await vi.advanceTimersByTimeAsync(1_000 + 1_900)
    expect(slow.keptView(late).here).toBe(false)
    await vi.advanceTimersByTimeAsync(200)
    expect(slow.keptView(late).here).toBe(true)
    expect(slow.isNotSent(slow.keptView(late).id)).toBe(true)
  })

  it('is why the server refuses, also after a reload, and nobody is held', async () => {
    server = () => json(403, { error: 'no' })
    const ann = await openPage(ANN)
    await ann.write('refused')
    const again = await openPage(ANN)
    const [row] = again.useKept.getState().list
    expect(row).toMatchObject({ failure: { kind: 'refused', why: 'access' }, holds: false, text: 'refused' })
    asked = []
    await vi.advanceTimersByTimeAsync(60_000)
    expect(asked).toEqual([])
    working()
    again.retry(row!.kept)
    await settle()
    expect(keys()).toEqual([])
  })

  it('has no word of the comment in what is logged', async () => {
    const said = ['log', 'warn', 'error', 'info', 'debug'].map((how) =>
      vi.spyOn(console, how as 'log').mockImplementation(() => {}),
    )
    const ann = await openPage(ANN)
    await ann.write('a private word')
    await vi.advanceTimersByTimeAsync(30_000)
    expect(JSON.stringify(said.flatMap((spy) => spy.mock.calls))).not.toContain('private')
    expect(asked.map(({ path }) => path).join()).not.toContain('private')
  })
})

describe('new words and the bin of a comment the server has', () => {
  const saved = {
    id: 'saved-000001',
    canvasId: 'c1',
    pageId: 'p1',
    from: 'Ann',
    text: 'old',
    at: 1,
    x: 1,
    y: 1,
    snippet: '',
  }

  it('are kept, shown over what the room says, and sent after a reload', async () => {
    const ann = await openPage(ANN)
    ann.useStore.getState().setComments([saved])
    const kept = ann.keepComment(saved, 'p1')
    ann.writeWords(kept, 'new')
    await vi.advanceTimersByTimeAsync(1_000)
    expect(entries()).toMatchObject([{ id: saved.id, state: { want: { text: 'new' }, has: { text: 'old' } } }])

    const again = await openPage(ANN)
    /* the room says everything again when its connection comes back */
    again.useStore.getState().setComments([saved])
    expect(again.useStore.getState().comments[0]!.text).toBe('new')
    working()
    again.retry(again.useKept.getState().list[0]!.kept)
    await settle()
    expect(asked.at(-1)).toMatchObject({ method: 'PATCH', body: { note: 'new' } })
    expect(keys()).toEqual([])
    expect(again.useStore.getState().comments[0]!.text).toBe('new')
  })

  it('and a bin: the comment does not come back with the room, and the server is told later', async () => {
    const ann = await openPage(ANN)
    ann.useStore.getState().setComments([saved])
    ann.binComment(ann.keepComment(saved, 'p1'))
    await settle()
    const again = await openPage(ANN)
    again.useStore.getState().setComments([saved])
    expect(again.useStore.getState().comments).toEqual([])
    working()
    await vi.advanceTimersByTimeAsync(20_000)
    expect(asked.at(-1)).toMatchObject({ method: 'DELETE', path: `/api/comments/${saved.id}/mark` })
    expect(keys()).toEqual([])
  })
})

describe('Log out', () => {
  it('leaves nothing of that account, and everything of the other', async () => {
    const ben = await openPage(BEN)
    await ben.write('of Ben')
    const ann = await openPage(ANN)
    await ann.write('one')
    await ann.write('two')
    expect(ann.unsentCount()).toBe(2)
    asked = []
    ann.forgetAccount(ANN)
    await vi.advanceTimersByTimeAsync(60_000)
    window.dispatchEvent(new Event('pagehide'))
    expect(asked).toEqual([])
    expect(keys()).toHaveLength(1)
    expect(Object.keys(localStorage).some((key) => key.includes(ANN))).toBe(false)
  })

  it('in one tab empties the other tabs too', async () => {
    const ann = await openPage(ANN)
    await ann.write('one')
    const [key] = keys()
    localStorage.clear()
    window.dispatchEvent(new StorageEvent('storage', { key: key!, newValue: null, storageArea: localStorage }))
    ann.setKeptOwner(null)
    expect(keys()).toEqual([])
    expect(ann.shown()).toEqual([])
  })
})

describe('a sketch', () => {
  const FRAME = { id: 'f1', name: 'Pricing', x: 0, y: 0, width: 800, height: 600, updatedAt: 1 }
  const line = (y: number): InkStroke => ({
    kind: 'pen',
    points: [
      { x: 120, y },
      { x: 300, y },
    ],
  })
  const BOX: InkStroke = {
    kind: 'pen',
    points: [
      { x: 100, y: 100 },
      { x: 400, y: 100 },
      { x: 400, y: 300 },
      { x: 100, y: 300 },
      { x: 100, y: 102 },
    ],
  }
  const drawing = (...strokes: InkStroke[]): Drawing => ({
    id: 'sketch-0001',
    page: { canvasId: 'c1', pageId: 'p1', frames: [FRAME] },
    strokes,
    bbox: { x: 100, y: 100, width: 300, height: 200 },
    zoom: 1,
    endedAt: Date.now(),
    about: { frame: FRAME, targets: [], sketch: { parts: [] } },
    read: Promise.resolve(),
  })

  /** A server that keeps the strokes, and refuses more of them once `lock` says why. */
  function drawingServer() {
    const has = new Map<string, ElementComment>()
    const says: { lock?: string } = {}
    server = ({ method, path, body }) => {
      const id = (body.id as string | undefined) ?? path.split('/')[3]!
      const { strokes, sketch, frameId = 'f1' } = (method === 'PATCH' ? body.ink : body) as Record<string, unknown>
      if (method === 'PATCH' && says.lock) return json(409, { error: 'no', lock: says.lock })
      const local = (strokes as InkStroke[]).map((s) => s.points)
      const ink = { strokes, bbox: BOX, frameId, local, turn: 0, ...(sketch ? { sketch } : {}) }
      const before = has.get(id)
      const comment = { id, canvasId: 'c1', pageId: 'p1', from: 'Ann', fromUserId: ANN, at: 1, text: '', snippet: '' }
      const next = { ...comment, ...before, ink } as unknown as ElementComment
      if (method === 'PATCH' || !before) has.set(id, next)
      return json(200, has.get(id))
    }
    return { has, says, count: () => [...has.values()].map((c) => c.ink!.strokes.length) }
  }

  async function opened() {
    const page = await openPage(ANN)
    page.useStore.setState({
      canvas: { ...canvasOf('c1'), frames: [{ ...FRAME, canvasId: 'c1', html: '' }] } as unknown as Canvas,
    })
    const { openWindow, useMarkWindow } = await import('../src/lib/markWindow')
    return { ...page, openWindow, open: () => useMarkWindow.getState().open }
  }

  it('saves each stroke as it comes, and shows it over what the room says until then', async () => {
    const { has, count } = drawingServer()
    const page = await opened()
    const kept = page.keepDrawing(drawing(BOX))
    await settle()
    expect(count()).toEqual([1])
    server = offline
    page.drawOn(kept, drawing(BOX, line(150)))
    await settle()
    page.useStore.getState().setComments([...has.values()])
    expect(page.useStore.getState().comments[0]!.ink!.strokes).toHaveLength(2)
    expect(entries()).toMatchObject([{ v: 3, state: { want: { strokes: 2 }, has: { strokes: 1 } } }])
  })

  it('sends a stroke that no answer came for after a reload, once, and in its order', async () => {
    const first = drawingServer()
    const page = await opened()
    const kept = page.keepDrawing(drawing(BOX))
    await settle()
    const working = server
    server = offline
    page.drawOn(kept, drawing(BOX, line(150)))
    page.drawOn(kept, drawing(BOX, line(150), line(200)))
    await settle()
    await opened()
    server = working
    await vi.advanceTimersByTimeAsync(20_000)
    expect(first.count()).toEqual([3])
    expect([...first.has.values()][0]!.ink!.local!.map(([p]) => p!.y)).toEqual([100, 150, 200])
    expect(keys()).toEqual([])
  })

  it('begins another comment with the stroke that is refused, and nothing else', async () => {
    const { says, count, has } = drawingServer()
    const page = await opened()
    const kept = page.keepDrawing(drawing(BOX))
    page.openWindow(kept)
    await settle()
    says.lock = 'answered'
    page.drawOn(kept, drawing(BOX, line(150)))
    await settle()
    expect(count()).toEqual([1, 1])
    const [, other] = [...has.values()]
    expect(other!.ink!.strokes[0]!.points[0]).toEqual({ x: 120, y: 150 })
    /* its window goes with the stroke, and the first comment is as it was saved */
    expect(page.open()!.queue.view().id).toBe(other!.id)
    expect(page.inkOf(kept)!.strokes).toHaveLength(1)
    expect(keys()).toEqual([])
    await vi.advanceTimersByTimeAsync(60_000)
    expect(count()).toEqual([1, 1])
  })

  it('takes more strokes when its window is opened again, where its frame is now', async () => {
    const { has } = drawingServer()
    const page = await opened()
    page.keepDrawing(drawing(BOX))
    await settle()
    const again = await opened()
    again.useStore.getState().setComments([...has.values()])
    const kept = again.keepComment([...has.values()][0]!, 'p1')
    const moved = { canvasId: 'c1', pageId: 'p1', frames: [{ ...FRAME, x: 1_000 }] }
    const open = again.openSketch(kept, moved)!
    expect(open.strokes[0]!.points[0]).toEqual({ x: 1_100, y: 100 })
    expect(again.boxOfSketch(open)).toEqual({ x: 100, y: 100, width: 300, height: 200 })
    expect(again.openSketch(kept, { ...moved, frames: [] })).toBeNull()

    /* put on a thing since, it is a comment there, and no stroke joins it */
    const elsewhere = { ...[...has.values()][0]!, id: 'elsewhere-01', frameId: 'f1', x: 1, y: 1 }
    again.useStore.getState().setComments([...has.values(), elsewhere])
    const put = again.keepComment(elsewhere, 'p1')
    expect([kept, put].map(again.isKeptSketch)).toEqual([true, false])
    expect(again.openSketch(put, moved)).toBeNull()

    /* forty strokes are what one comment takes: the next one is for another */
    const many = (count: number) => drawing(BOX, ...Array.from({ length: count - 1 }, (_, i) => line(110 + i)))
    const full = page.keepDrawing(many(39))
    expect(page.openSketch(full, many(39).page)!.strokes).toHaveLength(39)
    page.drawOn(full, many(40))
    expect(page.openSketch(full, many(40).page)).toBeNull()
    /* nothing is on its way when the test ends */
    await vi.advanceTimersByTimeAsync(5_000)
  })
})

describe('a comment that somebody put on a thing of another frame', () => {
  it('is about that frame, at the point of the click, in its window too', async () => {
    const page = await openPage(ANN)
    const frame = (id: string, x: number) => ({ id, name: id, x, y: 0, width: 100, height: 100, html: '<p>Hi</p>' })
    const canvas = { ...canvasOf('c1'), frames: [frame('f1', 0), frame('f2', 500)] } as unknown as Canvas
    const bbox = { x: 1, y: 1, width: 9, height: 9 }
    const ink = { strokes: [], bbox, frameId: 'f1' }
    const drawn = {
      id: 'd1',
      canvasId: 'c1',
      pageId: 'p1',
      from: 'Ann',
      at: 1,
      text: 'Hi',
      snippet: '',
      x: 1,
      y: 1,
      ink,
    }
    page.useStore.setState({ canvas, comments: [drawn as ElementComment] })
    const kept = page.keepComment(drawn as ElementComment, 'p1')
    expect(page.frameOf(kept)).toBe('f1')
    /* somebody else points at a thing of the other frame while the window is open */
    const moved = { ...drawn, pageId: undefined, frameId: 'f2', x: 20, y: 30 } as ElementComment
    page.useStore.setState({ comments: [moved] })
    expect(page.frameOf(kept)).toBe('f2')
    expect(page.placeOfKept(kept)).toMatchObject({ point: { x: 520, y: 30 } })
    expect(page.frameOf(page.keepComment(moved, 'p1'))).toBe('f2')
  })
})
