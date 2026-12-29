// @vitest-environment happy-dom
import { Profiler } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Canvas, Frame } from '../shared/types'
import type { FrameLod } from '../src/lib/frameLod'

/* Settings changed one right after another on one frame. The frame's document
   and the server are small models that answer when the test says so; between
   them are the real FrameView, store, room, saves and history.
   The order that loses a setting is forced: `onceDrawn` runs in React's commit
   of a drawing, before the effects of that drawing. */

vi.mock('../src/lib/posthog', () => ({ posthog: { capture: vi.fn() } }))
vi.mock('../src/lib/auth', () => ({ authClient: { useSession: () => ({ data: null }) } }))

const { useStore } = await import('../src/lib/store')
const { connect, disconnect } = await import('../src/lib/ws')
const { clearHistory, redo, undo } = await import('../src/lib/history')
const { FrameView } = await import('../src/components/FrameView')
const { TooltipProvider } = await import('../src/components/ui/tooltip')

const page = (style: string, text = 'Hi') =>
  `<!doctype html>\n<html><head></head><body><div id="t" style="${style}">${text}</div></body></html>`
const FIRST = page('width: 1px;')

/** The document of the frame: it shows the page it is sent, and sends the one a setting makes. */
const doc = {
  html: '',
  /** the pages it was sent since the frame opened */
  sent: [] as string[],
  /** done once, just before the document shows the next page it is sent */
  before: null as null | (() => void),
  postMessage(message: { type: string; reqId?: number; html?: string }) {
    setImmediate(() => {
      if (message.type === 'doop:html') {
        const before = doc.before
        doc.before = null
        before?.()
        doc.sent.push(message.html!)
        doc.html = message.html!
      }
      if (message.type === 'doop:html' || message.type === 'doop:settle')
        doc.say({ type: `${message.type}-result`, reqId: message.reqId })
    })
  },
  say: (data: object) =>
    window.dispatchEvent(new MessageEvent('message', { data, source: doc as unknown as MessageEventSource })),
  set(setting: string) {
    doc.html = doc.html.replace(/(style="[^"]*)"/, `$1 ${setting}"`)
    doc.say({ type: 'doop:edited', html: doc.html, discrete: true })
  },
}

/** The server: it takes saves in the order they come, and tells the room about each. */
const server = {
  frame: {} as Frame,
  /** what waits: a save on its way there, or a word on its way back */
  held: [] as (() => void)[],
  hold: 'nothing' as 'nothing' | 'saves' | 'room',
  /** the next save is refused */
  refuse: false,
  room: null as null | { onmessage: (event: { data: string }) => void },
  pass(kind: 'saves' | 'room', go: () => void) {
    if (server.hold === kind) server.held.push(go)
    else go()
  },
  tell(message: object) {
    server.room!.onmessage({ data: JSON.stringify(message) })
  },
  write(patch: Partial<Frame>, clientId?: string) {
    const frame = { ...server.frame, ...patch, updatedAt: server.frame.updatedAt + 1 }
    server.frame = frame
    server.pass('room', () =>
      server.tell({ type: 'frame:updated', frame, actor: { name: 'x', kind: 'user', clientId } }),
    )
    return frame
  },
}

const quiet = async () => {
  for (let i = 0; i < 12; i++) await new Promise((done) => setImmediate(done))
}
const pass = async (ms: number) => {
  for (let i = 0; i < ms; i += 10) {
    vi.advanceTimersByTime(10)
    await quiet()
  }
}
let drawn: (() => void) | null = null
/** Do this in the commit of the next drawing. */
const onceDrawn = (what: () => void) => (drawn = what)
const onRender = () => {
  const now = drawn
  drawn = null
  now?.()
}
const styleOf = (html: string) => /style="([^"]*)"/.exec(html)![1]
const everywhere = () => [doc.html, server.frame.html, useStore.getState().canvas!.frames[0]!.html].map(styleOf)
const same = (style: string) => [style, style, style]

let root: Root
/** later in each test, as the clock of the server is */
let version = 0
let lod: FrameLod
let draw: () => void
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
  Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', { configurable: true, get: () => doc })
  vi.stubGlobal(
    'WebSocket',
    class {
      static OPEN = 1
      readyState = 1
      onmessage = () => {}
      constructor() {
        server.room = this
      }
      send() {}
      close() {}
    },
  )
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    if (init?.method !== 'PATCH') return Promise.resolve(Response.json([]))
    if (server.refuse) {
      server.refuse = false
      return Promise.resolve(new Response('no', { status: 500 }))
    }
    const { html, actor } = JSON.parse(String(init.body)) as { html: string; actor: { clientId: string } }
    return new Promise((answer) =>
      server.pass('saves', () => answer(Response.json(server.write({ html }, actor.clientId)))),
    )
  })
  const base = { id: 'f', canvasId: 'c', pageId: 'p', name: 'F', x: 0, y: 0, width: 400, height: 300 }
  server.frame = { ...base, html: FIRST, createdAt: 0, updatedAt: (version += 100), updatedBy: 'x' }
  Object.assign(server, { held: [], hold: 'nothing' })
  Object.assign(doc, { html: '', sent: [], before: null })
  lod = 'live'
  connect('c')
  useStore.getState().setCanvas({
    id: 'c',
    name: 'C',
    role: 'edit',
    pages: [{ id: 'p', name: 'P' }],
    frames: [server.frame],
    createdAt: 0,
    updatedAt: 0,
  } as unknown as Canvas)
  clearHistory()
  function Page({ lod }: { lod: FrameLod }) {
    const frame = useStore((s) => s.canvas?.frames[0])
    return frame ? <FrameView frame={frame} stack={1} layoutZoom={1} lod={lod} /> : null
  }
  root = createRoot(document.body.appendChild(document.createElement('div')))
  draw = () =>
    root.render(
      <Profiler id="page" onRender={onRender}>
        <TooltipProvider>
          <Page lod={lod} />
        </TooltipProvider>
      </Profiler>,
    )
  draw()
  await quiet()
  doc.say({ type: 'doop:frame-ready' })
  await pass(400)
  expect(doc.html).toBe(FIRST)
  doc.sent = []
})
afterEach(async () => {
  root.unmount()
  await quiet()
  disconnect()
  document.body.innerHTML = ''
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const ONE = 'width: 1px; a: 1;'
const TWO = 'width: 1px; a: 1; b: 2;'
const THREE = 'width: 1px; a: 1; b: 2; c: 3;'

/** ⌘Z three times, then ⇧⌘Z three times: one step for each setting. */
async function backAndForth() {
  for (const [step, style] of [
    [undo, TWO],
    [undo, ONE],
    [undo, 'width: 1px;'],
    [redo, ONE],
    [redo, TWO],
    [redo, THREE],
  ] as const) {
    await Promise.all([step(), pass(200)])
    expect(everywhere()).toEqual(same(style))
  }
}

/** Everything that waits goes, the newest first, until nothing does. */
async function letGo() {
  await quiet()
  while (server.held.length) {
    server.held.pop()!()
    await pass(200)
  }
}

describe('three settings within 150 ms', () => {
  it('are all kept when the second is saved between a drawing and its effects', async () => {
    doc.set('a: 1;')
    await quiet()
    onceDrawn(() => doc.set('b: 2;'))
    await pass(20)
    expect(drawn).toBeNull()
    doc.set('c: 3;')
    await pass(400)
    expect(everywhere()).toEqual(same(THREE))
    expect(doc.sent).toEqual([])
    await backAndForth()
  })
  it('are all kept when the server tells the room about each one late', async () => {
    server.hold = 'room'
    doc.set('a: 1;')
    await pass(200)
    doc.set('b: 2;')
    await pass(200)
    server.held.shift()!()
    await pass(200)
    expect(everywhere()).toEqual(same(TWO))
    doc.set('c: 3;')
    await letGo()
    expect(everywhere()).toEqual(same(THREE))
    expect(doc.sent).toEqual([])
    server.hold = 'nothing'
    await backAndForth()
  })

  it('are all kept when the second save would come after the third', async () => {
    server.hold = 'saves'
    for (const setting of ['a: 1;', 'b: 2;', 'c: 3;']) {
      doc.set(setting)
      await pass(50)
    }
    server.held.shift()!()
    await letGo()
    expect(everywhere()).toEqual(same(THREE))
    expect(doc.sent).toEqual([])
    server.hold = 'nothing'
    await backAndForth()
  })

  it('are all kept when the second save is refused', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    doc.set('a: 1;')
    await pass(50)
    server.refuse = true
    doc.set('b: 2;')
    await pass(50)
    doc.set('c: 3;')
    await pass(400)
    expect(everywhere()).toEqual(same(THREE))
    await backAndForth()
  })

  it('are undone by three presses made before the saves are answered', async () => {
    server.hold = 'saves'
    for (const setting of ['a: 1;', 'b: 2;', 'c: 3;']) {
      doc.set(setting)
      await pass(50)
    }
    for (let i = 0; i < 3; i++) void undo()
    await letGo()
    expect(everywhere()).toEqual(same('width: 1px;'))
  })
})

describe('a page from elsewhere', () => {
  const agent = (style: string) => server.write({ html: page(style, 'Agent') })

  it.each([
    ['is still waiting to be sent to the document', (next: () => void) => next()],
    ['is on its way to the document', (next: () => void) => void (doc.before = next)],
  ])('keeps its change, and mine, when I change a setting while it %s', async (_, when) => {
    doc.set('a: 1;')
    await pass(50)
    agent(ONE)
    when(() => doc.set('b: 2;'))
    await pass(600)
    expect(doc.before).toBeNull()
    expect(everywhere()).toEqual(same(TWO))
    expect([doc.html, server.frame.html].map((html) => html.includes('>Agent<'))).toEqual([true, true])
    doc.set('c: 3;')
    await pass(400)
    expect(everywhere()).toEqual(same(THREE))
    expect(server.frame.html).toContain('>Agent<')
  })

  it('is shown also when this document has made the same one before', async () => {
    doc.set('a: 1;')
    await pass(200)
    doc.set('b: 2;')
    await pass(200)
    server.write({ html: page(ONE) })
    await pass(400)
    expect(everywhere()).toEqual(same(ONE))
  })
})

describe('a document that starts again between two settings', () => {
  it.each([
    [
      'goes to a picture and back',
      async () => {
        lod = 'image'
        draw()
        await pass(50)
        lod = 'live'
        draw()
        await pass(50)
      },
    ],
    ['loads again', async () => {}],
  ])('shows the last page, when it %s', async (_, meanwhile) => {
    doc.set('a: 1;')
    await meanwhile()
    doc.html = ''
    doc.say({ type: 'doop:frame-ready' })
    await pass(400)
    expect(styleOf(doc.html || page('nothing'))).toBe(ONE)
    doc.set('b: 2;')
    doc.set('c: 3;')
    await pass(400)
    expect(everywhere()).toEqual(same(THREE))
  })
})
