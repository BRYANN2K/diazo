// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Canvas, Frame } from '../shared/types'

/* ⌘Z on a slow server: presses wait their turn, and a waiting one undoes what
   it was pressed for or nothing. The server answers when the test says so. */

const api = vi.hoisted(() => ({
  createFrame: vi.fn(),
  updateFrame: vi.fn(),
  deleteFrame: vi.fn(),
  frame: vi.fn(),
  setPages: vi.fn(),
}))
vi.mock('../src/lib/api', () => ({ api, ApiError: class extends Error {}, errorMessage: (e: Error) => e.message }))
vi.mock('../src/lib/posthog', () => ({ posthog: { capture: vi.fn() } }))
const settleFrames = vi.hoisted(() => vi.fn())
vi.mock('../src/lib/frameBridge', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/frameBridge')>()),
  settleFrames,
}))
const { useStore } = await import('../src/lib/store')
const {
  clearHistory,
  deleteFramesTracked,
  recordCreate,
  recordCreates,
  recordPageCopy,
  recordUpdate,
  recordUpdates,
  redo,
  trackSave,
  undo,
} = await import('../src/lib/history')
const { dispatchActionKey, setActionHost } = await import('../src/lib/actions/registry')

const frame = (id: string, more: Partial<Frame> = {}) =>
  ({ id, canvasId: 'c', pageId: 'p', name: id, html: `<p>${id}</p>`, x: 0, y: 0, updatedAt: 1, ...more }) as Frame
const open = (frames = ['a', 'b', 'c', 'd'].map((id) => frame(id))) =>
  useStore.getState().setCanvas({ id: 'c', name: 'Test', pages: [{ id: 'p', name: 'Page' }], frames } as Canvas)

let answers: (() => void)[]
let sent: string[]
/** The server answers the oldest request, and the page reads it. */
async function answer() {
  await vi.waitFor(() => expect(answers.length).toBeGreaterThan(0))
  answers.shift()!()
  await quiet()
}
const quiet = () => new Promise((done) => setTimeout(done, 0))
async function answerAll() {
  await quiet()
  while (answers.length) await answer()
}
const slow = <T>(value: T) => new Promise<T>((resolve) => answers.push(() => resolve(value)))

/** A frame dragged to `x`: on the screen at once, one step, its save on the way when `save` is given. */
function move(id: string, x: number, save?: Promise<unknown>) {
  const from = useStore.getState().canvas!.frames.find((f) => f.id === id)!.x
  useStore.getState().patchFrameLocal(id, { x })
  recordUpdate(id, { x: from }, { x }, true)
  trackSave(save ?? Promise.resolve())
}
const at = () => Object.fromEntries(useStore.getState().canvas!.frames.map((f) => [f.id, f.x]))
/** ⌘Z through the canvas's keyboard; `shift` is ⌘⇧Z. */
const key = (repeat = false, shift = false) =>
  dispatchActionKey(
    {
      key: 'z',
      code: 'KeyZ',
      metaKey: true,
      ctrlKey: false,
      altKey: false,
      shiftKey: shift,
      repeat,
      preventDefault() {},
    },
    false,
    true,
  )

beforeEach(async () => {
  answers = []
  sent = []
  vi.clearAllMocks()
  settleFrames.mockResolvedValue([])
  api.updateFrame.mockImplementation((id: string, patch: Partial<Frame>) => {
    sent.push(`${id} ${Object.values(patch).join()}`)
    return slow({})
  })
  api.deleteFrame.mockImplementation((id: string) => {
    sent.push(`delete ${id}`)
    return slow({ ok: true })
  })
  api.createFrame.mockImplementation((_canvas: string, input: Partial<Frame>) => {
    sent.push(`create ${input.name}`)
    /* the hardest case: another frame has the id it asks for, so it comes back under a new one */
    return slow(frame('', { ...input, id: `${input.name}-again` }))
  })
  clearHistory()
  open()
  setActionHost({ canvasId: 'c', presenting: false } as Parameters<typeof setActionHost>[0])
  for (const id of ['a', 'b', 'c']) move(id, 100)
  await quiet()
})

describe('⌘Z pressed while the one before is on its way', () => {
  it('undoes three things for three quick presses, one after the other', async () => {
    key()
    key()
    key()
    await quiet()
    expect(sent).toEqual(['c 0'])
    await answer()
    expect(sent).toEqual(['c 0', 'b 0'])
    await answerAll()
    expect(sent).toEqual(['c 0', 'b 0', 'a 0'])
    expect(at()).toMatchObject({ a: 0, b: 0, c: 0 })
  })

  it('keeps the order of undo and redo mixed, also past the end of the list', async () => {
    key()
    key()
    key(false, true)
    key()
    await answerAll()
    expect(sent).toEqual(['c 0', 'b 0', 'b 100', 'b 0'])
    for (let i = 0; i < 3; i++) key()
    key(false, true)
    await answerAll()
    expect(sent.slice(4)).toEqual(['a 0', 'a 100'])
  })

  it('finds a frame that the press before made again under a new id', async () => {
    move('b', 200)
    deleteFramesTracked([useStore.getState().canvas!.frames.find((f) => f.id === 'b')!])
    useStore.getState().removeFrame('b')
    await answerAll()
    sent = []
    key()
    key()
    await answerAll()
    expect(sent).toEqual(['create b', 'b-again 100'])
  })

  it('drops the repeats of a held key while one is on its way, and stops with the finger', async () => {
    key()
    for (let i = 0; i < 30; i++) key(true)
    await answer()
    expect(sent).toEqual(['c 0'])
    key(true)
    key(true)
    await answerAll()
    expect(sent).toEqual(['c 0', 'b 0'])
  })

  it('undoes steps whose saves are still on their way, once they have landed', async () => {
    clearHistory()
    for (const id of ['a', 'b']) move(id, 300, slow({}))
    key()
    key()
    await quiet()
    expect(sent).toEqual([])
    await answerAll()
    expect(sent).toEqual(['b 100', 'a 100'])
  })

  it('undoes a drawing whose step comes with its answer, then the one before', async () => {
    trackSave(slow({}).then(() => recordCreate(frame('d'))))
    key()
    key()
    await answerAll()
    expect(sent).toEqual(['delete d', 'c 0'])
  })
})

describe('a press that waits goes away', () => {
  it.each([
    ['a frame is moved', () => move('d', 50)],
    ['a frame is deleted', () => deleteFramesTracked([frame('d')])],
    ['a drawing starts its save', () => trackSave(new Promise((done) => setTimeout(done, 5)))],
  ])('when %s meanwhile', async (_, something) => {
    key()
    key()
    key()
    await quiet()
    something()
    await answerAll()
    await new Promise((done) => setTimeout(done, 10))
    await answerAll()
    expect(sent.filter((line) => line !== 'delete d')).toEqual(['c 0'])
  })

  it('when a typed word joins the step it was going to undo', async () => {
    clearHistory()
    recordUpdate('b', { html: '' }, { html: 'Hel' })
    move('c', 200)
    key()
    key()
    await quiet()
    recordUpdate('b', { html: 'Hel' }, { html: 'Hello' })
    await answerAll()
    expect(sent).toEqual(['c 100'])
  })

  it('when a frame is moved while the presses wait for a save', async () => {
    clearHistory()
    for (const id of ['a', 'b']) move(id, 300, slow({}))
    key()
    key()
    await quiet()
    move('d', 50)
    await answerAll()
    expect(sent).toEqual([])
    expect(at()).toMatchObject({ a: 300, b: 300, d: 50 })
  })

  it('when an edit in a frame is still unsaved as its turn comes', async () => {
    key()
    key()
    await quiet()
    settleFrames.mockImplementationOnce(async () => move('d', 50))
    await answerAll()
    expect(sent).toEqual(['c 0'])
  })

  it('and the next press undoes the new thing', async () => {
    key()
    key()
    await quiet()
    move('d', 50)
    key()
    await answerAll()
    expect(sent).toEqual(['c 0', 'd 0'])
  })

  it.each([
    ['the one before fails', 1, 'b 0'],
    ['every frame of the one before fails', 2, 'c 0'],
  ])('when %s', async (_, failing, next) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    if (failing > 1) recordUpdates(['c', 'd'].map((frameId) => ({ frameId, before: { x: 1 }, after: { x: 2 } })))
    const refusal = () => slow(0).then(() => Promise.reject(new Error('gone')))
    for (let i = 0; i < failing; i++) api.updateFrame.mockImplementationOnce(refusal)
    key()
    key()
    await answerAll()
    expect(sent).toEqual([])
    key()
    await answerAll()
    expect(sent).toEqual([next])
  })

  it('when the canvas is left, or loaded again', async () => {
    key()
    key()
    await quiet()
    clearHistory()
    open()
    move('d', 50)
    await answerAll()
    expect(sent).toEqual(['c 0'])
  })

  it('when the person may no longer edit', async () => {
    key()
    key()
    await quiet()
    useStore.setState((s) => ({ canvas: { ...s.canvas!, role: 'view' } }))
    await answerAll()
    expect(sent).toEqual(['c 0'])
  })
})

describe('a frame that undo or redo deletes, then brings back', () => {
  /** What somebody else did to the frame since: its design, its name, its place and its lock. */
  const changed = { html: '<p>Agent</p>', name: 'Hero', x: 40, y: 50, width: 60, height: 70, locked: true, pageId: 'q' }
  const draw = (id: string, more: Partial<Frame> = {}) =>
    useStore.getState().upsertFrame({ ...frame(id), ...changed, updatedAt: 2, ...more })
  const lastBack = () => api.createFrame.mock.calls.at(-1)![1]
  const ids = () => useStore.getState().canvas!.frames.map((f) => f.id)

  beforeEach(() => {
    clearHistory()
    const pages = ['p', 'q'].map((id) => ({ id, name: id }))
    useStore.setState((s) => ({ canvas: { ...s.canvas!, pages }, streams: {} }))
  })

  it('comes back as it left, after ⌘Z then ⇧⌘Z on a frame one created', async () => {
    recordCreate(frame('d'))
    draw('d')
    void undo()
    void redo()
    await answerAll()
    expect(sent).toEqual(['delete d', 'create Hero'])
    expect(lastBack()).toMatchObject(changed)
  })

  it('comes back as it left, when a deletion undone is done again and undone once more', async () => {
    deleteFramesTracked([frame('d')])
    useStore.getState().removeFrame('d')
    void undo()
    await answerAll()
    draw('d-again')
    void redo()
    void undo()
    await answerAll()
    expect(lastBack()).toMatchObject(changed)
  })

  it('brings back each frame of a paste as it left, the one that changed and the other', async () => {
    recordCreates([frame('c'), frame('d')])
    draw('d')
    void undo()
    void redo()
    await answerAll()
    expect(api.createFrame.mock.calls.map(([, input]) => input.html)).toEqual(['<p>c</p>', '<p>Agent</p>'])
    expect(ids()).toEqual(expect.arrayContaining(['c-again', 'Hero-again']))
  })

  it('brings back a duplicated page with what was drawn in its copies', async () => {
    const [p, q] = useStore.getState().canvas!.pages!
    api.setPages.mockImplementation(async (_canvas: string, next: unknown) => next)
    recordPageCopy('c', [p!], [p!, q!], 'p', 'q', [frame('d', { pageId: 'q' })])
    draw('d')
    void undo()
    void redo()
    await answerAll()
    expect(lastBack()).toMatchObject(changed)
  })

  it('reads the whole design from the server while an agent draws in it', async () => {
    recordCreate(frame('d'))
    draw('d', { html: '<p>Ag' })
    useStore.setState({ streams: { d: { name: 'Diazo' } } })
    api.frame.mockResolvedValue({ ...frame('d'), ...changed })
    void undo()
    void redo()
    await answerAll()
    expect(lastBack().html).toBe('<p>Agent</p>')
  })
})
