// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Canvas, ElementComment, Frame } from '../shared/types'

/*
 * Undo and redo of frames against a false server that is as strict as the real
 * one: it takes the id it is asked for only when no frame has it, and says no to
 * a change of a frame that is gone. The real one is in tests/comments.test.ts.
 */

const server = vi.hoisted(() => ({
  frames: new Map<string, Frame>(),
  /** what the browser asked, in order */
  asked: [] as string[],
  made: 0,
  clock: 1_000,
  /** what the next request does before it is worked: wait, or fail */
  before: undefined as ((what: string) => Promise<void> | void) | undefined,
}))

vi.mock('../src/lib/posthog', () => ({ posthog: { capture: vi.fn() } }))
vi.mock('../src/lib/api', () => {
  const ask = async (what: string) => {
    server.asked.push(what)
    await server.before?.(what)
  }
  const found = (id: string) => {
    const frame = server.frames.get(id)
    if (!frame) throw new Error(`no frame ${id}`)
    return frame
  }
  return {
    api: {
      async createFrame(canvasId: string, input: Partial<Frame>) {
        await ask(`create ${input.id}`)
        const free = input.id !== undefined && !server.frames.has(input.id)
        const id = free ? input.id! : `new-${++server.made}`
        const at = ++server.clock
        const frame = { ...input, id, canvasId, createdAt: at, updatedAt: at, updatedBy: 'me' } as Frame
        server.frames.set(id, frame)
        return { ...frame }
      },
      async deleteFrame(id: string, expected?: number) {
        await ask(`delete ${id}`)
        if (expected !== undefined && found(id).updatedAt !== expected) throw new Error('changed meanwhile')
        found(id)
        server.frames.delete(id)
      },
      async updateFrame(id: string, patch: Partial<Frame>) {
        await ask(`update ${id}`)
        server.frames.set(id, { ...found(id), ...patch, updatedAt: ++server.clock })
        return { ...found(id) }
      },
      async restackFrames(_canvasId: string, writes: { id: string; z: number }[]) {
        await ask(`stack ${writes.map((w) => w.id).join(' ')}`)
        writes.forEach((w) => found(w.id))
        for (const { id, z } of writes) server.frames.set(id, { ...found(id), z })
      },
      async setPages(_canvasId: string, pages: { id: string; name: string }[]) {
        await ask('pages')
        return pages
      },
    },
  }
})

const history = await import('../src/lib/history')
const { openThreadCount, pageThreads } = await import('../src/lib/comments')
const { useStore } = await import('../src/lib/store')

const PAGES = [{ id: 'p1', name: 'Page 1' }]
const frame = (id: string, extra: Partial<Frame> = {}): Frame => ({
  id,
  canvasId: 'c1',
  pageId: 'p1',
  name: id,
  x: 0,
  y: 0,
  width: 100,
  height: 100,
  html: `<p>${id}</p>`,
  createdAt: 1,
  updatedAt: 1,
  updatedBy: 'me',
  z: 1,
  ...extra,
})
const comment = (id: string, frameId: string, at: number, extra: Partial<ElementComment> = {}): ElementComment => ({
  id,
  canvasId: 'c1',
  frameId,
  snippet: '',
  from: 'Ada',
  text: id,
  at,
  ...extra,
})

const shown = () =>
  useStore
    .getState()
    .canvas!.frames.map((f) => f.id)
    .sort()
const stored = () => [...server.frames.keys()].sort()
const threads = () => {
  const { comments, canvas } = useStore.getState()
  return pageThreads(comments, canvas, 'p1').map(({ root, replies }) => [root.id, ...replies.map((r) => r.id)])
}
const open = () => openThreadCount(useStore.getState().comments, useStore.getState().canvas, 'p1')
const live = (id: string) => useStore.getState().canvas!.frames.find((f) => f.id === id)!

/** What the browser does when frames are deleted: gone here, asked there. */
function remove(...ids: string[]) {
  history.deleteFramesTracked(ids.map(live))
  for (const id of ids) useStore.getState().removeFrame(id)
}
/** A change by somebody else, as the room tells it. */
function changedByAnother(id: string, patch: Partial<Frame>) {
  const next = { ...server.frames.get(id)!, ...patch, updatedAt: ++server.clock }
  server.frames.set(id, next)
  useStore.getState().upsertFrame({ ...next })
}

beforeEach(() => {
  history.clearHistory()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const frames = ['hero', 'price', 'about'].map((id) => frame(id))
  Object.assign(server, { frames: new Map(frames.map((f) => [f.id, { ...f }])), asked: [], made: 0, before: undefined })
  const canvas = { id: 'c1', name: 'c', pages: PAGES, frames } as unknown as Canvas
  const comments = [
    comment('solved', 'about', 5, { resolvedAt: 6 }),
    comment('drawing', 'price', 4, {
      frameId: undefined,
      pageId: 'p1',
      x: 1,
      y: 1,
      ink: { frameId: 'price' } as never,
    }),
    comment('answer', 'hero', 3, { parentId: 'open' }),
    comment('open', 'hero', 2),
  ]
  useStore.setState({ canvas, comments, activePageId: 'p1', selectedIds: [], selectedId: null })
})

describe('a deleted frame', () => {
  it('comes back with the id it had, and its comments with it', async () => {
    remove('hero')
    expect(threads()).toEqual([['solved'], ['drawing']])
    expect(open()).toBe(1)
    await history.undo()
    expect(shown()).toEqual(['about', 'hero', 'price'])
    expect(threads()).toEqual([['solved'], ['drawing'], ['open', 'answer']])
    expect(open()).toBe(2)
    expect(server.asked).toEqual(['delete hero', 'create hero'])
  })

  it('comes back with two others deleted at once', async () => {
    remove('hero', 'price', 'about')
    expect([threads(), open()]).toEqual([[], 0])
    await history.undo()
    expect([shown(), stored()]).toEqual([
      ['about', 'hero', 'price'],
      ['about', 'hero', 'price'],
    ])
    expect(threads()).toEqual([['solved'], ['drawing'], ['open', 'answer']])
  })

  it('keeps its id through undo, redo and undo again', async () => {
    remove('hero', 'price')
    await history.undo()
    await history.redo()
    expect([shown(), threads()]).toEqual([['about'], [['solved']]])
    await history.undo()
    expect([shown(), stored()]).toEqual([
      ['about', 'hero', 'price'],
      ['about', 'hero', 'price'],
    ])
    expect(threads()).toHaveLength(3)
  })

  it('waits for its deletion, however late the server is', async () => {
    let letGo = () => {}
    server.before = (what) => (what === 'delete hero' ? new Promise((done) => (letGo = done)) : undefined)
    remove('hero')
    const undone = history.undo()
    await new Promise((done) => setTimeout(done, 20))
    expect(server.asked).toEqual(['delete hero'])
    letGo()
    await undone
    expect(stored()).toEqual(['about', 'hero', 'price'])
  })

  it('comes back once when undo is pressed three times quickly', async () => {
    remove('hero')
    await Promise.all([history.undo(), history.undo(), history.undo()])
    expect(server.asked).toEqual(['delete hero', 'create hero'])
    expect(shown()).toEqual(['about', 'hero', 'price'])
  })

  it('takes a new id when another frame has the old one, and the other steps follow it', async () => {
    history.recordUpdate('hero', { x: 0 }, { x: 40 })
    changedByAnother('hero', { x: 40 })
    remove('hero')
    await new Promise((done) => setTimeout(done))
    server.frames.set('hero', frame('hero', { canvasId: 'elsewhere' }))
    await history.undo()
    expect(shown()).toEqual(['about', 'new-1', 'price'])
    /* its comments speak of the old one: they are not on the canvas */
    expect(threads()).toEqual([['solved'], ['drawing']])
    await history.undo()
    expect(server.asked.at(-1)).toBe('update new-1')
    expect(live('new-1').x).toBe(0)
  })

  it('names the new id in the rest of the step being undone', async () => {
    const [source, copy] = [live('hero'), frame('copy')]
    server.frames.set('copy', copy)
    useStore.getState().upsertFrame(copy)
    const stack = { before: [{ id: 'hero', z: 1 }], after: [{ id: 'hero', z: 2 }] }
    history.recordDrawingTransfer({ before: null, after: copy }, { before: source, after: null }, stack)
    useStore.getState().removeFrame('hero')
    server.frames.set('hero', frame('hero', { canvasId: 'elsewhere' }))
    await history.undo()
    expect(server.asked).toEqual(['create hero', 'delete copy', 'stack new-1'])
  })
})

describe('a frame just made', () => {
  it('comes back on redo as it was when it went, with what somebody wrote on it', async () => {
    const made = frame('made')
    server.frames.set('made', made)
    useStore.getState().upsertFrame(made)
    history.recordCreate(made)
    const stamped = '<p data-doop-id="abc123">made</p>'
    changedByAnother('made', { html: stamped })
    useStore.getState().upsertComment(comment('said', 'made', 9, { elementId: 'abc123' }))
    await history.undo()
    expect(threads().flat()).not.toContain('said')
    await history.redo()
    expect(server.frames.get('made')?.html).toBe(stamped)
    expect(threads()[0]).toEqual(['said'])
  })

  it('keeps its older copy when its page was not read yet', async () => {
    const made = frame('made')
    server.frames.set('made', made)
    history.recordCreate(made)
    useStore.getState().upsertFrame({ ...made, html: '', htmlDeferred: true })
    await history.undo()
    await history.redo()
    expect(server.frames.get('made')?.html).toBe('<p>made</p>')
  })
})

describe('the other ways to take a frame away', () => {
  it('a paste to replace brings the target back under its id, then takes the copy away', async () => {
    const copy = frame('copy')
    server.frames.set('copy', copy)
    useStore.getState().upsertFrame(copy)
    history.replaceFramesTracked([{ target: live('hero'), created: [copy] }])
    useStore.getState().removeFrame('hero')
    await history.undo()
    expect(server.asked).toEqual(['delete hero', 'create hero', 'delete copy'])
    expect(threads()).toHaveLength(3)
  })

  it('a paste to replace that the server refused leaves the target alone', async () => {
    const copy = frame('copy')
    server.frames.set('copy', copy)
    useStore.getState().upsertFrame(copy)
    server.frames.set('hero', frame('hero', { updatedAt: 99 }))
    history.replaceFramesTracked([{ target: live('hero'), created: [copy] }])
    await history.undo()
    expect(server.asked).toEqual(['delete hero', 'delete copy'])
  })

  it('a duplicated page keeps the ids of its frames, after the page', async () => {
    const pages = [...PAGES, { id: 'p2', name: 'Copy' }]
    const copies = ['one', 'two'].map((id) => frame(id, { pageId: 'p2' }))
    for (const f of copies) server.frames.set(f.id, f)
    useStore.setState((s) => ({ canvas: { ...s.canvas!, pages, frames: [...s.canvas!.frames, ...copies] } }))
    history.recordPageCopy('c1', PAGES, pages, 'p1', 'p2', copies)
    await history.undo()
    await history.redo()
    expect(server.asked).toEqual(['delete one', 'delete two', 'pages', 'pages', 'create one', 'create two'])
    expect(live('one').pageId).toBe('p2')
  })

  it('the frame a run lost to a revert comes back under its id', async () => {
    const gone = live('hero')
    server.frames.delete('hero')
    useStore.getState().removeFrame('hero')
    history.recordServerChange([], [gone])
    await history.undo()
    expect(server.asked).toEqual(['create hero'])
    expect(threads()).toHaveLength(3)
  })
})

describe('the comments of the room', () => {
  it('take the place their time gives them when they come after the others', () => {
    useStore.setState({ comments: [] })
    for (const c of [comment('new', 'hero', 9), comment('old', 'hero', 2), comment('between', 'hero', 5)])
      useStore.getState().upsertComment(c)
    expect(useStore.getState().comments.map((c) => c.id)).toEqual(['new', 'between', 'old'])
  })
})
