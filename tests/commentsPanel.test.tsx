// @vitest-environment happy-dom
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MarkTarget } from '../shared/reviewInk'
import type { AgentRun } from '../shared/outsideAgents'
import type { Run } from '../shared/runs'
import type { Canvas, ElementComment, Presence } from '../shared/types'

vi.mock('../src/lib/posthog', () => ({ posthog: { capture: vi.fn() } }))
const session = vi.hoisted(() => ({ data: null as { user: { id: string; name: string } } | null }))
vi.mock('../src/lib/auth', () => ({ authClient: { useSession: () => session } }))
vi.mock('../src/components/TeamAllowance', () => ({
  isResidentLimit: (err: { body?: { error?: string } }) => err.body?.error === 'resident_limit',
  useAllowance: () => ({ allowance: undefined }),
}))

/* how often the words of a comment are cut into names */
const cut = vi.hoisted(() => vi.fn())
/* the pin of a line: how many lines are drawn again */
const drawn = vi.hoisted(() => vi.fn())
vi.mock('../src/components/ui/avatar', async (original) => {
  const real = await original<typeof import('../src/components/ui/avatar')>()
  return { ...real, faceLetters: (...of: Parameters<typeof real.faceLetters>) => (drawn(), real.faceLetters(...of)) }
})
vi.mock('../src/lib/nameTags', async (original) => {
  const real = await original<typeof import('../src/lib/nameTags')>()
  return {
    ...real,
    taggedPieces: (...args: Parameters<typeof real.taggedPieces>) => (cut(args[0]), real.taggedPieces(...args)),
  }
})

const { CommentsPanel } = await import('../src/components/CommentsPanel')
const { CommentPins } = await import('../src/components/CommentPins')
const { ThreadWindow } = await import('../src/components/ThreadWindow')
const { TooltipProvider } = await import('../src/components/ui/tooltip')
const { useOpenThread } = await import('../src/lib/openThread')
const { useDrafts, writeDraft } = await import('../src/lib/threadDrafts')
const { RightListPanel } = await import('../src/components/ask/AskPanel')
const { useAsking } = await import('../src/lib/askAgent')
const { api, ApiError } = await import('../src/lib/api')
const { useStore } = await import('../src/lib/store')
const { setLocale } = await import('../src/lib/i18n')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/** The list with its filter, which the head of the list keeps. */
function Panel() {
  const [filter, setFilter] = useState<'open' | 'resolved'>('open')
  return <CommentsPanel filter={filter} onFilter={setFilter} />
}

let container: HTMLDivElement
let root: Root

/** Open one of the two tabs, as a pointer does. */
const openTab = (state: 'open' | 'resolved') =>
  act(async () => {
    const tab = container.querySelector(`[data-comments-tab="${state}"]`)!
    tab.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))
  })
const tabNames = () => [...container.querySelectorAll('[role="tab"]')].map((el) => el.textContent)
const line = (id: string) => container.querySelector<HTMLElement>(`[data-comment-row="${id}"]`)!
const reply = (id: string) => container.querySelector<HTMLTextAreaElement>(`[data-row-reply="${id}"]`)
const press = (el: HTMLElement, key: string, more: KeyboardEventInit = {}) =>
  act(
    async () => void el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more })),
  )
/** An answer, so that the line has its field. */
const answer = (to: string, canvasId: string): ElementComment => ({
  ...{ id: `${to}-a`, canvasId, frameId: 'f', parentId: to, from: 'Ada', text: 'Done', at: 2, snippet: '' },
})
const typeIn = (el: HTMLTextAreaElement, text: string) =>
  act(() => {
    el.focus()
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(el, text)
    el.setSelectionRange(text.length, text.length)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })

beforeEach(async () => {
  /* the reply field asks who may be @mentioned; no server answers here */
  const { api } = await import('../src/lib/api')
  vi.spyOn(api, 'canvasPeople').mockResolvedValue([])
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

it.each(['frame', 'canvas'])('reads the answers of a solved comment in a %s in chronological order', async (anchor) => {
  const comment: ElementComment = {
    id: 'root',
    canvasId: 'c',
    from: 'Ada',
    text: 'Review the heading',
    at: 1,
    snippet: '',
    resolvedAt: 100,
    resolvedBy: 'Bob',
    ...(anchor === 'frame' ? { frameId: 'f' } : { pageId: 'p', x: 10, y: 20 }),
  }
  useStore.setState({
    canvas: { id: 'c', pages: [{ id: 'p', name: 'Page' }], frames: [{ id: 'f', pageId: 'p', name: 'Hero' }] } as Canvas,
    activePageId: 'p',
    comments: [
      { ...comment, id: 'late', parentId: 'root', from: 'Bob', text: 'Done\nReady to ship', at: 3 },
      comment,
      { ...comment, id: 'early', parentId: 'root', from: 'Ada', text: 'Please make it larger', at: 2 },
    ],
  })
  await act(async () => root.render(<Panel />))
  await openTab('resolved')
  expect(line('root').textContent).toContain('Review the heading')
  expect(line('root').textContent).toContain('2 replies')
  expect(line('root').getAttribute('aria-expanded')).toBe('false')
  act(() => line('root').click())
  expect(line('root').getAttribute('aria-expanded')).toBe('true')
  const replies = [...container.querySelectorAll('ol[aria-label="Replies to Ada"] li')]
  expect(replies.map((el) => el.querySelector('p')?.textContent)).toEqual([
    'Please make it larger',
    'Done\nReady to ship',
  ])
  expect(replies[0]?.textContent).toContain('Ada')
  expect(replies[1]?.textContent).toContain('Bob')
  expect(container.querySelector('textarea')).toBeNull()
})

describe('"Open again", in the line of a solved comment', () => {
  const solved: ElementComment = {
    ...{ id: 'k', canvasId: 'c', frameId: 'f', from: 'Bob', text: 'Too small', at: 1, snippet: '' },
    ...{ resolvedAt: 5, resolvedBy: 'Ada' },
  }
  const show = async (role: 'edit' | 'comment' | 'view') => {
    const frames = [{ id: 'f', pageId: 'p', name: 'Hero' }]
    useStore.setState({
      canvas: { id: 'c', role, pages: [{ id: 'p', name: 'Page' }], frames } as Canvas,
      activePageId: 'p',
      comments: [solved, { ...solved, id: 'open', text: 'Too dark', resolvedAt: undefined }],
      notice: null,
    })
    await act(async () => root.render(<Panel />))
    await openTab('resolved')
    if (line('k').getAttribute('aria-expanded') === 'false') act(() => line('k').click())
    return container.querySelector<HTMLButtonElement>('[data-open-again]')
  }

  it('is for who can comment, and not for who can only look', async () => {
    expect((await show('edit'))?.textContent).toBe('Open again')
    expect((await show('comment'))?.dataset.openAgain).toBe('k')
    expect(await show('view')).toBeNull()
    expect(container.textContent).toContain('Too small')
  })

  it('asks the server, and says why when the comment stays solved', async () => {
    const { api } = await import('../src/lib/api')
    const open = vi.spyOn(api, 'openCommentAgain').mockResolvedValue({ ...solved })
    const button = (await show('comment'))!
    await act(async () => button.click())
    expect(open).toHaveBeenCalledExactlyOnceWith('k')
    expect(useStore.getState().notice).toBeNull()
    for (const [status, gone, words] of [
      [409, 'frame', 'Its frame is deleted, so it stays solved.'],
      [409, 'page', 'Its page is deleted, so it stays solved.'],
      [404, 'comment', 'This comment is not here any more.'],
      [403, undefined, 'You cannot open it again: you can only look at this canvas.'],
      [500, undefined, 'Could not open it again. Try again.'],
      /* a server from before, which has no such route */
      [404, undefined, 'Could not open it again. Try again.'],
    ] as const) {
      open.mockRejectedValueOnce(new ApiError(status, JSON.stringify({ gone })))
      await act(async () => button.click())
      expect(useStore.getState().notice?.text).toBe(words)
    }
  })

  it('is off without a network, says so, and asks nothing', async () => {
    const { api } = await import('../src/lib/api')
    const { setConnection } = await import('../src/lib/connection')
    const open = vi.spyOn(api, 'openCommentAgain').mockClear()
    const button = (await show('edit'))!
    await act(async () => setConnection({ room: false }))
    expect(button.getAttribute('aria-disabled')).toBe('true')
    expect(document.getElementById(button.getAttribute('aria-describedby')!)?.textContent).toBe('No connection')
    await act(async () => button.click())
    expect(open).not.toHaveBeenCalled()
    await act(async () => setConnection({ room: true }))
  })
})

/** Whom the list behind @ offers: ids of people, `agent:` and a name. */
const namesOffered = () =>
  [...document.querySelectorAll('[data-mention-option]')].map((el) => el.getAttribute('data-mention-option'))

it('picks a person to @mention from the reply field and highlights mentions', async () => {
  const { api } = await import('../src/lib/api')
  vi.spyOn(api, 'canvasPeople').mockResolvedValue([
    { id: 'u1', name: 'Ada Lovelace' },
    { id: 'u2', name: 'Bob' },
  ])
  useStore.setState({
    canvas: {
      id: 'c2',
      pages: [{ id: 'p', name: 'Page' }],
      frames: [{ id: 'f', pageId: 'p', name: 'Hero' }],
    } as Canvas,
    activePageId: 'p',
    comments: [
      { id: 'k', canvasId: 'c2', frameId: 'f', from: 'Bob', text: 'Ping @Ada Lovelace', at: 1, snippet: '' },
      answer('k', 'c2'),
    ],
  })
  await act(async () => root.render(<Panel />))
  const mention = [...container.querySelectorAll('[data-mention]')].map((el) => el.textContent)
  expect(mention).toContain('@Ada Lovelace')

  const input = container.querySelector('textarea')!
  const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
  act(() => {
    input.focus()
    setValue.call(input, 'thanks @ad')
    input.setSelectionRange(10, 10)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  const options = namesOffered()
  expect(options).toEqual(['u1'])
  act(() => {
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  })
  expect(input.value).toBe('thanks @Ada Lovelace ')
  expect(document.querySelector('[data-mention-list]')).toBeNull()
})

it('cuts the names of two hundred comments once, and not at each letter one types in a field', async () => {
  const { api } = await import('../src/lib/api')
  vi.spyOn(api, 'canvasPeople').mockResolvedValue([{ id: 'u1', name: 'Ada Lovelace' }])
  const many = Array.from({ length: 200 }, (_, i) => ({
    ...{ id: `n${i}`, canvasId: 'c4', frameId: 'f', from: 'Bob', at: i + 1, snippet: '' },
    text: `Ping @Ada Lovelace ${i}`,
  }))
  useStore.setState({
    canvas: {
      id: 'c4',
      pages: [{ id: 'p', name: 'Page' }],
      frames: [{ id: 'f', pageId: 'p', name: 'Hero' }],
    } as Canvas,
    activePageId: 'p',
    comments: [...many, answer('n0', 'c4')],
  })
  await act(async () => root.render(<Panel />))
  expect(container.querySelectorAll('[data-mention="others"]')).toHaveLength(200)
  const input = container.querySelector('textarea')!
  const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
  cut.mockClear()
  drawn.mockClear()
  for (const value of ['h', 'hi', 'hi @Ada Lovelace'])
    act(() => {
      setValue.call(input, value)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
  /* its own words alone, and those of the 200 comments never */
  expect(cut.mock.calls.filter(([text]) => String(text).startsWith('Ping'))).toEqual([])
  expect(drawn, 'lines drawn again').not.toHaveBeenCalled()
  /* the letters are in the layer behind the field, for the eye alone */
  const layer = container.querySelector('[data-names-behind]')!
  expect([layer.getAttribute('aria-hidden'), layer.textContent]).toEqual(['true', 'hi @Ada Lovelace'])
  expect(layer.querySelector('[data-mention]')?.textContent).toBe('@Ada Lovelace')
})

it('offers a comment-only visitor people, not agents, and closes the list on blur', async () => {
  const { api } = await import('../src/lib/api')
  vi.spyOn(api, 'canvasPeople').mockResolvedValue([{ id: 'u1', name: 'Dora' }])
  useStore.setState({
    canvas: {
      id: 'c3',
      role: 'comment',
      pages: [{ id: 'p', name: 'Page' }],
      frames: [{ id: 'f', pageId: 'p', name: 'Hero' }],
    } as Canvas,
    activePageId: 'p',
    comments: [
      { id: 'k', canvasId: 'c3', frameId: 'f', from: 'Bob', text: 'Hi', at: 1, snippet: '' },
      answer('k', 'c3'),
    ],
  })
  await act(async () => root.render(<Panel />))
  const input = container.querySelector('textarea')!
  const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
  act(() => {
    input.focus()
    setValue.call(input, '@d')
    input.setSelectionRange(2, 2)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  const options = namesOffered()
  expect(options).toEqual(['u1'])
  expect(input.getAttribute('aria-activedescendant')).toBeTruthy()
  act(() => input.blur())
  expect(document.querySelector('[data-mention-list]')).toBeNull()
})

it('sends only the latest pick of a shared name, and forgets picks once the reply is sent', async () => {
  const { api } = await import('../src/lib/api')
  vi.spyOn(api, 'canvasPeople').mockResolvedValue([
    { id: 's1', name: 'Sam' },
    { id: 's2', name: 'Sam' },
  ])
  const send = vi.spyOn(api, 'replyComment').mockResolvedValue(undefined as never)
  useStore.setState({
    canvas: {
      id: 'c4',
      pages: [{ id: 'p', name: 'Page' }],
      frames: [{ id: 'f', pageId: 'p', name: 'Hero' }],
    } as Canvas,
    activePageId: 'p',
    comments: [
      { id: 'k', canvasId: 'c4', frameId: 'f', from: 'Bob', text: 'Hi', at: 1, snippet: '' },
      answer('k', 'c4'),
    ],
  })
  await act(async () => root.render(<Panel />))
  const input = container.querySelector('textarea')!
  const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
  const type = (text: string) =>
    act(() => {
      input.focus()
      setValue.call(input, text)
      input.setSelectionRange(text.length, text.length)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
  const key = (k: string) => act(() => input.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })))
  const settle = () => act(() => new Promise((r) => setTimeout(r, 40)))

  type('@sa')
  key('Enter') // the first Sam
  await settle()
  type('@sa')
  key('ArrowDown')
  key('Enter') // the second Sam, in place of the first
  await settle()
  expect(input.value).toBe('@Sam ')
  key('Enter')
  await settle()
  expect(send).toHaveBeenLastCalledWith('k', expect.any(String), ['s2'])

  type('@Sam again')
  key('Enter')
  await settle()
  expect(send).toHaveBeenLastCalledWith('k', expect.any(String), [])
})

it('says what the ink shows when nobody wrote a word, and at once in another language', async () => {
  const bbox = { x: 0, y: 0, width: 90, height: 18 }
  const target = { kind: 'element' as const, relation: 'crosses' as const, frameId: 'f', elementId: 'gone00', bbox }
  const struck: ElementComment & { targets: MarkTarget[] } = {
    ...{ id: 'k', canvasId: 'c5', from: 'Bob', text: '', at: 1, snippet: '' },
    ink: { strokes: [], bbox, frameId: 'f' },
    targets: [{ ...target, facts: { does: 'strike', thing: { kind: 'smallLine' }, frame: 'Hero' } }],
  }
  useStore.setState({
    canvas: {
      id: 'c5',
      pages: [{ id: 'p', name: 'Page' }],
      frames: [{ id: 'f', pageId: 'p', name: 'Hero', html: '<body></body>' }],
    } as Canvas,
    activePageId: 'p',
    comments: [struck],
  })
  await act(async () => root.render(<Panel />))
  expect(container.textContent).toContain('Small line, goes away')
  await act(async () => setLocale('pt-BR'))
  expect(container.textContent).toContain('Texto pequeno, para remover')
  await act(async () => setLocale('en'))
  expect(container.textContent).toContain('Small line, goes away')
})

/* ---- one clean list (DIA-143) ---- */

describe('the lines of the list', () => {
  const HOUR = 3_600_000
  /* a fixed hour of the day: after midnight, three hours ago is yesterday */
  const NOW = new Date(2026, 11, 27, 15).getTime()
  const at = NOW - 3 * HOUR
  const one = (id: string, over: Partial<ElementComment> = {}): ElementComment => ({
    ...{ id, canvasId: 'l', frameId: 'f', elementId: 'title1', from: 'Maya Chen', text: 'Too loud', at, snippet: '' },
    ...over,
  })
  const said = (to: string, over: Partial<ElementComment> = {}) =>
    one(`${to}-${over.at ?? 'a'}`, { parentId: to, from: 'Noé', text: 'Quieter now', at: at + HOUR, ...over })
  const show = async (comments: ElementComment[], role: 'edit' | 'comment' | 'view' = 'edit') => {
    const html = '<h1 data-doop-id="title1">Plan it</h1>'
    useStore.setState({
      canvas: {
        ...{ id: 'l', role, pages: [{ id: 'p', name: 'Site' }] },
        frames: [{ id: 'f', pageId: 'p', name: 'Landing Hero', html, x: 0, y: 0, width: 400, height: 300 }],
      } as Canvas,
      activePageId: 'p',
      comments,
      notice: null,
      threadRequest: null,
    })
    await act(async () => root.render(<Panel />))
  }
  const change = (id: string, over: Partial<ElementComment>) =>
    act(() => useStore.setState((s) => ({ comments: s.comments.map((c) => (c.id === id ? { ...c, ...over } : c)) })))
  const row = (id: string) => line(id).closest<HTMLElement>('[data-thread-row]')!
  const button = (id: string, words: string) =>
    [...row(id).querySelectorAll<HTMLButtonElement>('button')].find((el) => el.textContent === words)
  const settle = () => act(() => new Promise((done) => setTimeout(done, 30)))
  const menuRows = () =>
    [...document.querySelectorAll('[data-comment-menu] [role="menuitem"]')].map((el) => el.textContent)

  afterEach(() => void vi.useRealTimers())
  beforeEach(async () => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] })
    vi.restoreAllMocks()
    const { api } = await import('../src/lib/api')
    vi.spyOn(api, 'canvasPeople').mockResolvedValue([])
    const { useDrafts } = await import('../src/lib/threadDrafts')
    const { useSolvedHere } = await import('../src/lib/solveComment')
    useDrafts.setState({ of: {} })
    useSolvedHere.setState({ ids: new Set() })
  })

  it('say who, when, the words, then the thing and its frame, which follow a new name', async () => {
    await show([one('a')])
    expect(line('a').textContent).toBe('MMaya Chen3h agoToo loudPlan it, Landing Hero')
    act(() => {
      const canvas = useStore.getState().canvas!
      useStore.setState({ canvas: { ...canvas, frames: [{ ...canvas.frames[0]!, name: 'Home' }] } })
    })
    expect(line('a').querySelector('[data-row-thing]')!.textContent).toBe('Plan it, Home')
    /* nobody answered: a line and no field, no button */
    expect(row('a').querySelectorAll('textarea, button:not([data-comment-row])')).toHaveLength(0)
  })

  it('count in both tabs, and the count follows the page', async () => {
    await show([one('a'), one('b'), one('c', { resolvedAt: at, resolvedBy: 'Noé' })])
    expect(tabNames()).toEqual(['Open 2', 'Solved 1'])
    act(() => useStore.setState({ activePageId: 'other' }))
    expect(tabNames()).toEqual(['Open 0', 'Solved 0'])
  })

  it('open the thread with a click or a key, and tell which', async () => {
    await show([one('a')])
    act(() => void line('a').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })))
    /* never an element in a deep comparison: it walks the whole page, and does not end */
    const asked = () => {
      const { id, byKeyboard, from } = useStore.getState().threadRequest!
      return [id, byKeyboard, from === line('a')]
    }
    expect(asked()).toEqual(['a', false, true])
    /* what a browser does with Enter on a button */
    act(() => line('a').click())
    expect(asked()).toEqual(['a', true, true])
  })

  it('show the last answer, how many, a field and Solve; who can only look has the answer alone', async () => {
    const comments = [one('a'), said('a', { text: 'First', at: at + 1 }), said('a')]
    await show(comments)
    expect(row('a').querySelector('[data-row-answer]')!.textContent).toBe('2 repliesNoé2h agoQuieter now')
    expect(reply('a')!.placeholder).toBe('Reply')
    expect(button('a', 'Solve')?.textContent).toBe('Solve')
    await show(comments, 'view')
    expect(row('a').textContent).toContain('Quieter now')
    expect(row('a').querySelectorAll('textarea, button:not([data-comment-row])')).toHaveLength(0)
    expect(tabNames()).toEqual(['Open 1', 'Solved 0'])
  })

  it('keep the words one typed when the list closes, and send them once', async () => {
    const { api } = await import('../src/lib/api')
    let done = () => {}
    const send = vi
      .spyOn(api, 'replyComment')
      .mockImplementation(() => new Promise((ok) => void (done = () => ok(undefined as never))))
    await show([one('a'), said('a')])
    typeIn(reply('a')!, 'Half a sent')
    act(() => root.render(null))
    await act(async () => root.render(<Panel />))
    expect(reply('a')!.value).toBe('Half a sent')
    await press(reply('a')!, 'Enter', { shiftKey: true })
    expect(send).not.toHaveBeenCalled()
    await press(reply('a')!, 'Enter')
    await press(reply('a')!, 'Enter')
    expect(send.mock.calls).toEqual([['a', 'Half a sent', []]])
    done()
    await settle()
    expect(reply('a')!.value).toBe('')
  })

  it('say that an answer was not sent, keep it, and send it again', async () => {
    const { api } = await import('../src/lib/api')
    const send = vi.spyOn(api, 'replyComment').mockRejectedValueOnce(new ApiError(500, ''))
    await show([one('a'), said('a')])
    typeIn(reply('a')!, 'Here')
    await press(reply('a')!, 'Enter')
    await settle()
    expect(row('a').querySelector('[role="alert"]')!.textContent).toBe('Not sent. It may be solved already.Try again')
    expect(reply('a')!.value).toBe('Here')
    send.mockResolvedValue(undefined as never)
    await act(async () => button('a', 'Try again')!.click())
    await settle()
    expect(send).toHaveBeenCalledTimes(2)
    expect(row('a').querySelector('[role="alert"]')).toBeNull()
  })

  it('stay with the open ones while there are words in the field, when somebody else solves it', async () => {
    await show([one('a'), said('a'), one('b'), said('b')])
    typeIn(reply('a')!, 'Wait')
    change('a', { resolvedAt: Date.now(), resolvedBy: 'Noé' })
    change('b', { resolvedAt: Date.now(), resolvedBy: 'Noé' })
    expect(tabNames()).toEqual(['Open 1', 'Solved 1'])
    expect(row('a').querySelector('[data-row-solved]')!.textContent).toBe('Solved by Noé')
    expect(reply('a')!.value).toBe('Wait')
    expect([button('a', 'Solve')?.textContent, button('a', 'Open again')?.textContent]).toEqual([
      undefined,
      'Open again',
    ])
    typeIn(reply('a')!, '')
    expect(tabNames()).toEqual(['Open 0', 'Solved 2'])
  })

  it('say beside Solve why it did not go through, and solve with the next press, also with words', async () => {
    const { api } = await import('../src/lib/api')
    const solve = vi.spyOn(api, 'resolveComment').mockRejectedValueOnce(new ApiError(500, ''))
    await show([one('a'), said('a')])
    typeIn(reply('a')!, 'Wait')
    await act(async () => button('a', 'Solve')!.click())
    await settle()
    expect(row('a').querySelector('[role="alert"]')!.textContent).toMatch(/again/i)
    expect(useStore.getState().notice).toBeNull()
    solve.mockResolvedValue(undefined as never)
    await act(async () => button('a', 'Solve')!.click())
    await settle()
    expect(solve.mock.calls).toEqual([['a'], ['a']])
    expect(row('a').querySelector('[role="alert"]')).toBeNull()
    /* one solved it oneself: the line goes, and the words wait */
    change('a', { resolvedAt: Date.now(), resolvedBy: 'Maya Chen' })
    expect(tabNames()).toEqual(['Open 0', 'Solved 1'])
  })

  it('have one menu, by a right click, the menu key or Shift F10', async () => {
    const { api } = await import('../src/lib/api')
    const solve = vi.spyOn(api, 'resolveComment').mockResolvedValue(undefined as never)
    await show([one('a')])
    await press(line('a'), 'F10', { shiftKey: true })
    expect(menuRows().map((words) => words!.replace(/↩|↵|Enter/, ''))).toEqual(['Open', 'Copy the link', 'Solve'])
    const items = document.querySelectorAll<HTMLElement>('[data-comment-menu] [role="menuitem"]')
    await act(async () => items[2]!.click())
    expect(solve.mock.calls).toEqual([['a']])
    await settle()

    await show([one('a')], 'view')
    await press(line('a'), 'ContextMenu')
    expect(menuRows().map((words) => words!.replace(/↩|↵|Enter/, ''))).toEqual(['Open', 'Copy the link'])
  })

  it('unfold when solved, with or without answers, and have "Go to it" that opens nothing', async () => {
    const solved = { resolvedAt: NOW - 26 * HOUR, resolvedBy: 'Noé' }
    await show([one('a', solved), one('b', { ...solved, resolvedBy: undefined })])
    await openTab('resolved')
    expect(line('a').querySelector('[data-row-solved]')!.textContent).toBe('Landing Hero, solved by Noé yesterday')
    expect(line('b').querySelector('[data-row-solved]')!.textContent).toBe('Landing Hero, solved yesterday')
    expect(line('a').textContent).not.toContain('repl')
    act(() => line('a').click())
    expect(line('a').getAttribute('aria-expanded')).toBe('true')
    expect(button('a', 'Open again')?.textContent).toBe('Open again')
    act(() => button('a', 'Go to it')!.click())
    expect(useStore.getState().selectedId).toBe('f')
    expect(useStore.getState().threadRequest).toBeNull()

    await show([one('a', solved)], 'view')
    expect(button('a', 'Open again')?.textContent).toBeUndefined()
    expect(button('a', 'Go to it')?.textContent).toBe('Go to it')
  })

  it('say why there is none, in each of the three empty lists', async () => {
    const empty = () => container.querySelector('[data-comments-empty]')?.textContent
    await show([])
    expect(empty()).toBe('No comments yetPress M, then click a thing or draw on it.Add a comment')
    act(() => container.querySelector<HTMLButtonElement>('[data-add-comment]')!.click())
    expect(useStore.getState().tool).toBe('mark')
    act(() => useStore.getState().setTool('select'))
    await openTab('resolved')
    expect(empty()).toBe('Nothing solved yetSolve a comment when it is done. It waits for you here.')
    await openTab('open')
    await show([one('a', { resolvedAt: at })])
    expect(empty()).toBe('Nothing openThe only comment is solved.')
    await show(['a', 'b', 'c', 'd'].map((id) => one(id, { resolvedAt: at })))
    expect(empty()).toBe('Nothing openAll 4 comments are solved.')
    await show([], 'view')
    expect(empty()).toBe('No comments yet')
  })
})

/* ---- who is on a comment (DIA-145) ---- */

describe('who is on a comment', () => {
  const CLAUDE = { forAgent: true, targetAgent: 'Claude Code' }
  const taken = (claimedAt: number) => ({ ...CLAUDE, claimedBy: 'Claude Code', claimedAt })
  const click = (id: string, over: Partial<ElementComment>): ElementComment => ({
    ...{ id, canvasId: 'c6', pageId: 'p', x: 1, y: 1, from: 'Bob', text: id, at: 1, snippet: '' },
    ...over,
  })
  const show = (comments: ElementComment[], role: 'edit' | 'comment' = 'edit') => {
    const canvas = { id: 'c6', role, pages: [{ id: 'p', name: 'Page' }], frames: [] } as unknown as Canvas
    useStore.setState({ canvas, activePageId: 'p', comments })
    return act(async () => root.render(<Panel />))
  }
  /** Each line: its square, what one reads, and what a reader hears. */
  const lines = () =>
    [...container.querySelectorAll<HTMLElement>('[data-agent-line]')].map((el) => {
      const heard = el.cloneNode(true) as HTMLElement
      for (const hidden of heard.querySelectorAll('[aria-hidden]')) hidden.remove()
      const seen = el.cloneNode(true) as HTMLElement
      for (const hidden of seen.querySelectorAll('.sr-only')) hidden.remove()
      const square = el.querySelector<HTMLElement>('[data-agent-square]')!
      const fill = ['bg-white', 'bg-danger', 'bg-life'].filter((name) => square.classList.contains(name))
      return [fill.join(), seen.textContent, heard.textContent]
    })

  it('has a white square for one that waits, cyan for the one it is on, white for each one after', async () => {
    await show([
      click('free', {}),
      click('w', { ...CLAUDE, at: Date.now() }),
      click('a', taken(1)),
      click('b', taken(2)),
      click('c', taken(3)),
    ])
    expect(lines().sort()).toEqual(
      [
        ['bg-life', 'Claude Code is on it', 'Claude Code is on it'],
        ['bg-white', 'Next', 'Next for Claude Code'],
        ['bg-white', 'Next', 'Next for Claude Code'],
        ['bg-white', 'Waiting for Claude CodeGive it to Diazo', 'Waiting for Claude CodeGive it to Diazo'],
      ].sort(),
    )
  })

  const giveButtons = () => [...container.querySelectorAll<HTMLButtonElement>('[data-give-to-diazo]')]

  it('one that waits for an outside agent goes to Diazo with one press, for who can edit', async () => {
    const { api } = await import('../src/lib/api')
    const ask = vi.spyOn(api, 'askAgent').mockResolvedValue({ asked: ['w'], notFree: [] })
    const diazo = { forAgent: true, targetAgent: 'Diazo' }
    await show([click('w', CLAUDE), click('d', diazo), click('a', taken(1)), click('free', {})])
    expect(giveButtons().map((el) => el.textContent)).toEqual(['Give it to Diazo'])
    await act(async () => {
      giveButtons()[0]!.click()
      giveButtons()[0]!.click()
    })
    expect(ask.mock.calls).toEqual([['c6', 'Diazo', ['w'], 'Claude Code']])
    expect(useStore.getState().notice?.text).toBe('1 comment asked.')

    /* who can only comment reads the line alone */
    await show([click('w', CLAUDE)], 'comment')
    expect(giveButtons()).toEqual([])
    expect(lines()[0]![1]).toContain('Waiting for Claude Code')
    ask.mockRestore()
  })

  it('opens the wall when no task is left, and the button stays', async () => {
    const { api, ApiError: Refused } = await import('../src/lib/api')
    const limit = new Refused(403, JSON.stringify({ error: 'resident_limit', used: 25, limit: 25 }))
    const ask = vi.spyOn(api, 'askAgent').mockRejectedValue(limit)
    await show([click('w', CLAUDE)])
    await act(async () => useStore.setState({ notice: null, limitWall: false }))
    await act(async () => giveButtons()[0]!.click())
    expect(giveButtons()).toHaveLength(1)
    expect([useStore.getState().limitWall, useStore.getState().notice]).toEqual([true, null])
    await act(async () => useStore.setState({ limitWall: false }))
    ask.mockRestore()
  })

  it('says after ten minutes that nobody has come, on a list that stays open', async () => {
    vi.useFakeTimers({ now: Date.UTC(2026, 11, 27, 12) })
    try {
      await show([click('w', { ...CLAUDE, at: Date.now() })])
      const seen = () => lines()[0]![1]
      await act(async () => void vi.advanceTimersByTime(9 * 60_000 + 58_000))
      expect(seen()).toBe('Waiting for Claude CodeGive it to Diazo')
      await act(async () => void vi.advanceTimersByTime(3_000))
      expect(seen()).toBe('Waiting for Claude CodeAsked 10 min ago, not picked up yet.Give it to Diazo')
      await act(async () => void vi.advanceTimersByTime(14 * 60_000))
      expect(seen()).toContain('Asked 24 min ago')
    } finally {
      vi.useRealTimers()
    }
  })

  it('has a danger square for one that failed, why, and Retry for who can edit', async () => {
    const { api } = await import('../src/lib/api')
    const retry = vi.spyOn(api, 'retryComment').mockResolvedValue({} as ElementComment)
    const failed = click('f', { ...taken(1), failedAt: 5, failureReason: 'It ran out of turns.' })
    await show([failed])
    expect(lines()).toEqual([
      [
        'bg-danger',
        'Claude Code did not finishIt ran out of turns.Retry',
        'Claude Code did not finishIt ran out of turns.Retry',
      ],
    ])
    const button = [...container.querySelectorAll('button')].find((el) => el.textContent === 'Retry')!
    await act(async () => button.click())
    expect(retry.mock.calls).toEqual([['f']])
    await show([failed], 'comment')
    expect(lines()[0]![1]).toBe('Claude Code did not finishIt ran out of turns.')
  })

  describe('one that it did not do', () => {
    const REASON = 'The photo is not on this canvas.'
    const left = click('n', { claimedBy: 'Claude Code', targetAgent: 'Claude Code', claimedAt: 1, failedAt: 5 })
    const answer = (id: string, over: Partial<ElementComment>) => click(id, { parentId: 'n', at: 5, ...over })
    const thread = [
      left,
      answer('x', { from: 'Claude Code', text: 'Looking for it', at: 3 }),
      answer('r', { from: 'Claude Code', text: REASON }),
      answer('b', { text: 'Take the one of the shop', at: 9 }),
    ]
    /** The list with the pins and the threads, as on the canvas. */
    const everything = () =>
      act(async () =>
        root.render(
          <TooltipProvider>
            <Panel />
            <CommentPins />
            <ThreadWindow stage={{ current: container }} />
          </TooltipProvider>,
        ),
      )
    const press = (label: string) =>
      act(async () => [...document.querySelectorAll('button')].find((el) => el.textContent === label)!.click())
    const popover = () => container.querySelector<HTMLElement>('[data-comment-popover]')!
    const field = () => popover().querySelector('textarea')!
    const type = (text: string) =>
      act(async () => {
        const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
        set.call(field(), text)
        field().setSelectionRange(text.length, text.length)
        field().dispatchEvent(new Event('input', { bubbles: true }))
      })
    const enter = () =>
      act(async () => void field().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))

    afterEach(() => {
      act(() => useOpenThread.setState({ id: null, naming: null }))
      useDrafts.setState({ of: {} })
    })

    it('has a danger square, the words, and the last answer of that agent', async () => {
      await show(thread)
      const words = `Claude Code did not do it${REASON}Say it again`
      expect(lines()).toEqual([['bg-danger', words, words]])
      await show(thread, 'comment')
      expect(lines()[0]![1]).toBe(`Claude Code did not do it${REASON}`)
      await act(async () => setLocale('pt-BR'))
      await show(thread)
      expect(lines()[0]![1]).toBe(`Claude Code não fez isso${REASON}Pedir de novo`)
      await act(async () => setLocale('en'))
    })

    it('has its reason once in the list, also when it is the last answer', async () => {
      await show(thread.slice(0, 3))
      const row = () => container.querySelector('[data-thread-row]')!
      expect(row().textContent!.split(REASON)).toHaveLength(2)
      expect(row().textContent).toContain('2 replies')
      await show([left, thread[2]!])
      expect(row().textContent!.split(REASON)).toHaveLength(2)
      expect(row().querySelector('textarea')).not.toBeNull()
      /* somebody answered since: both are there */
      await show(thread)
      expect(row().textContent!.split(REASON)).toHaveLength(2)
      expect(row().textContent).toContain('Take the one of the shop')
    })

    it('"Say it again" opens its thread with the name, and asks nobody until one sends', async () => {
      const { api } = await import('../src/lib/api')
      const replied = vi.spyOn(api, 'replyComment').mockResolvedValue({} as ElementComment)
      const retried = vi.spyOn(api, 'retryComment')
      retried.mockClear()
      /* a person of the same name is not the one that is meant */
      vi.spyOn(api, 'canvasPeople').mockResolvedValue([{ id: 'u9', name: 'Claude Code' }])
      await show(thread)
      await everything()
      await press('Say it again')
      expect(field().value).toBe('@Claude Code ')
      expect(document.activeElement).toBe(field())
      expect(field().selectionStart).toBe('@Claude Code '.length)
      expect(document.querySelector('[data-mention-list]')).toBeNull()
      expect(popover().textContent!.split(REASON)).toHaveLength(2)
      expect(popover().textContent).toContain('Claude Code did not do it')
      expect(replied).not.toHaveBeenCalled()

      /* pressed again, with words there: the name comes once, and the words stay */
      await type('@Claude Code take the one of the shop')
      await act(async () => popover().querySelector<HTMLButtonElement>('[data-say-again]')!.click())
      expect(field().value).toBe('@Claude Code take the one of the shop')
      await enter()
      expect(replied.mock.calls).toEqual([['n', '@Claude Code take the one of the shop', ['agent:Claude Code']]])
      expect(retried).not.toHaveBeenCalled()
      expect(field().value).toBe('')
    })

    it('the name alone can be sent, and goes before what one had begun to write', async () => {
      const { api } = await import('../src/lib/api')
      const replied = vi.spyOn(api, 'replyComment').mockResolvedValue({} as ElementComment)
      replied.mockClear()
      await show(thread)
      await everything()
      await press('Say it again')
      await enter()
      expect(replied.mock.calls).toEqual([['n', '@Claude Code ', ['agent:Claude Code']]])

      act(() => useOpenThread.setState({ id: null }))
      act(() => writeDraft('n', 'the blue one'))
      await press('Say it again')
      expect(field().value).toBe('@Claude Code the blue one')
    })

    it('names a role of Diazo as the list of names does', async () => {
      await show([{ ...left, claimedBy: 'Diazo', targetAgent: 'Diazo' }])
      await everything()
      expect(lines()[0]![1]).toContain('Diazo did not do itIt did not say why.')
      await press('Say it again')
      expect(field().value).toBe('@diazo ')
    })
  })

  it('says it in the other language, and nothing once it is solved', async () => {
    await act(async () => setLocale('pt-BR'))
    await show([click('a', taken(1)), click('b', taken(2))])
    expect(lines().map(([, seen]) => seen)).toEqual(
      expect.arrayContaining(['Claude Code está cuidando disso', 'A seguir']),
    )
    await act(async () => setLocale('en'))
    await show([click('a', { ...taken(1), resolvedAt: 9, resolvedBy: 'Claude Code' })])
    expect(lines()).toEqual([])
  })
})

/* ---- a question that an agent asked (DIA-173) ---- */

describe('a question that an agent asked about a comment', () => {
  const asked: ElementComment = {
    ...{ id: 'soft', canvasId: 'c7', pageId: 'p', x: 1, y: 1, from: 'Bob', text: 'Make it softer', at: 1 },
    ...{ snippet: '', reviewId: 'ask_1', targetAgent: 'Claude Code', questionId: 'q' },
  }
  const question: ElementComment = {
    ...{ id: 'q', canvasId: 'c7', pageId: 'p', x: 1, y: 1, parentId: 'soft', from: 'Claude Code', at: 2 },
    ...{ text: 'Only this title, or all four?', snippet: '' },
    question: { kind: 'words', choices: ['Only this', 'Both'] },
  }
  const show = (comments: ElementComment[], role: 'edit' | 'comment' | 'view' = 'edit') => {
    const canvas = { id: 'c7', role, pages: [{ id: 'p', name: 'Page' }], frames: [] } as unknown as Canvas
    useStore.setState({ canvas, activePageId: 'p', comments })
    return act(async () =>
      root.render(
        <TooltipProvider>
          <Panel />
          <CommentPins />
          <ThreadWindow stage={{ current: container }} />
        </TooltipProvider>,
      ),
    )
  }
  const inList = () => container.querySelector('[data-comment-question]')
  const choices = (within: ParentNode = container) => [
    ...within.querySelectorAll<HTMLButtonElement>('[data-question-choice]'),
  ]
  const answered = () => container.querySelector('[data-question-answered]')?.textContent

  afterEach(() => act(() => useOpenThread.setState({ id: null, naming: null })))

  it('has the answers as buttons under the question, in the list and in the thread', async () => {
    const { api } = await import('../src/lib/api')
    const answer = vi.spyOn(api, 'answerQuestion').mockResolvedValue({} as ElementComment)
    await show([asked, question])
    expect(inList()!.textContent).toContain('Claude Code')
    expect(inList()!.textContent).toContain('Only this title, or all four?')
    expect(choices(inList()!).map((el) => el.textContent)).toEqual(['Only this', 'Both'])
    /* once in the line, also when it is the last answer */
    expect(container.querySelector('[data-thread-row]')!.textContent!.split('or all four?')).toHaveLength(2)
    /* nobody is on it: no line says that somebody is, or is waited for */
    expect(container.querySelector('[data-agent-line]')).toBeNull()
    /* its pin has no square, and it is not one that "Ask an agent" counts */
    expect(document.querySelector('[data-agent-square]')).toBeNull()
    const { askableComments } = await import('../src/lib/askAgent')
    expect(askableComments(useStore.getState(), 'open')).toEqual([])
    await act(async () => choices(inList()!)[1]!.click())
    expect(answer.mock.calls).toEqual([['soft', 'Both', 'q']])

    await act(async () => useOpenThread.setState({ id: 'soft' }))
    const thread = container.querySelector('[data-comment-popover]')!
    expect(choices(thread).map((el) => el.textContent)).toEqual(['Only this', 'Both'])
    expect(thread.querySelector('textarea')).not.toBeNull()
    await act(async () => choices(thread)[0]!.click())
    expect(answer.mock.calls.at(-1)).toEqual(['soft', 'Only this', 'q'])
    answer.mockRestore()
  })

  it('is read without its buttons by who can only comment or look', async () => {
    for (const role of ['comment', 'view'] as const) {
      await show([asked, question], role)
      expect(inList()!.textContent).toContain('Only this title, or all four?')
      expect(choices()).toEqual([])
    }
  })

  it('takes no second press while one is on its way, and says why when it did not go', async () => {
    const { api } = await import('../src/lib/api')
    let refuse = (_: Error) => {}
    const answer = vi
      .spyOn(api, 'answerQuestion')
      .mockImplementation(() => new Promise((_resolve, reject) => (refuse = reject)))
    await show([asked, question])
    await act(async () => choices()[0]!.click())
    await act(async () => choices()[1]!.click())
    expect(answer).toHaveBeenCalledTimes(1)
    await act(async () => refuse(new ApiError(500, '{}')))
    expect(inList()!.querySelector('[role="alert"]')).not.toBeNull()
    /* somebody answered first: no failure, theirs comes by itself */
    await act(async () => choices()[0]!.click())
    await act(async () => refuse(new ApiError(409, JSON.stringify({ error: 'answered already' }))))
    expect(inList()!.querySelector('[role="alert"]')).toBeNull()
    answer.mockRestore()
  })

  it('is off without a network, and sends nothing', async () => {
    const { api } = await import('../src/lib/api')
    const { setConnection } = await import('../src/lib/connection')
    const answer = vi.spyOn(api, 'answerQuestion').mockClear()
    await show([asked, question])
    await act(async () => setConnection({ room: false }))
    expect(choices().map((el) => el.getAttribute('aria-disabled'))).toEqual(['true', 'true'])
    await act(async () => choices()[0]!.click())
    expect(answer).not.toHaveBeenCalled()
    await act(async () => setConnection({ room: true }))
    answer.mockRestore()
  })

  it('has who answered and what in the place of the buttons, until the agent says more', async () => {
    const done: ElementComment = { ...question, question: { ...question.question!, ended: { answer: 'a' } } }
    const answer: ElementComment = { ...question, id: 'a', from: 'Ada', text: 'Both', at: 3, question: undefined }
    const waiting = { ...asked, questionId: undefined, forAgent: true }
    await show([waiting, done, answer])
    expect(answered()).toBe('Ada answered: Both')
    expect(choices()).toEqual([])
    expect(container.querySelector('[data-row-answer] p')).toBeNull()
    await act(async () => setLocale('pt-BR'))
    await show([waiting, done, answer])
    expect(answered()).toBe('Ada respondeu: Both')
    await act(async () => setLocale('en'))
    await show([waiting, done, answer, { ...question, id: 'after', text: 'Done.', at: 4, question: undefined }])
    expect(inList()).toBeNull()
  })

  it('has no buttons once it is over', async () => {
    const over: ElementComment = { ...question, question: { ...question.question!, ended: {} } }
    await show([{ ...asked, questionId: undefined }, over])
    expect([inList(), choices()]).toEqual([null, []])
  })
})

/* ---- who does the open comments (DIA-74) ---- */

describe('"Ask an agent", at the head of the list', () => {
  const NOW = new Date('2026-12-27T15:00:00').getTime()
  const HOUR = 3_600_000
  const frames = ['hero', 'pricing', 'about'].map((id) => ({ id, pageId: 'p', name: id }))
  const note = (id: string, frameId: string | undefined, patch: Partial<ElementComment> = {}): ElementComment => ({
    ...{ id, canvasId: 'c9', from: 'Noé', fromUserId: 'noe', text: id, at: 1, snippet: '' },
    ...(frameId ? { frameId } : { pageId: 'p', x: 1, y: 1 }),
    ...patch,
  })
  const run = (agent: string, at: number, patch: Partial<Run> = {}): AgentRun => ({
    ...{ kind: 'external', agent, state: 'done', owner: { userId: 'ines', name: 'Inès' }, frameIds: [] },
    ...{ createdAt: at, endedAt: at },
    ...patch,
  })
  const here = (name: string): Presence => ({
    ...{ clientId: `agent:${name}`, name, color: '#000', kind: 'agent', owner: 'Inès' },
  })
  const THREE = [note('a', 'hero', { at: 3 }), note('b', 'hero', { at: 2 }), note('c', undefined)]

  let asked: ReturnType<typeof vi.fn>
  let copied: ReturnType<typeof vi.fn>
  const connect = vi.fn()

  /** The list of an editor, in the column, with what the server knows of the agents. */
  async function show({
    comments = THREE,
    runs = [],
    presences = [],
    ...state
  }: { comments?: ElementComment[]; runs?: AgentRun[]; presences?: Presence[]; [key: string]: unknown } = {}) {
    const { api } = await import('../src/lib/api')
    vi.spyOn(api, 'outsideAgents').mockResolvedValue({ runs })
    useStore.setState({
      ...{ canvas: { id: 'c9', role: 'edit', pages: [{ id: 'p', name: 'Page' }], frames } as unknown as Canvas },
      ...{ activePageId: 'p', comments, unfinishedComments: [], runs: [], notice: null, limitWall: false },
      presences: Object.fromEntries(presences.map((one) => [one.clientId, one])),
      ...state,
    })
    await act(async () =>
      root.render(<RightListPanel list="comments" canvasId="c9" onClose={() => {}} onConnect={connect} />),
    )
  }
  const button = () => container.querySelector<HTMLButtonElement>('[data-ask-an-agent]')
  const key = (el: Element, name: string) =>
    act(async () => void el.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true })))
  const open = () => key(button()!, 'Enter')
  const title = () => document.querySelector('[data-ask-title]')?.textContent
  const row = (name: string) =>
    [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((el) => el.textContent!.startsWith(name))!
  const choose = (name: string) => act(async () => row(name).click())
  /** Each agent: its name, what is under it, when it was here, and whether its square is cyan. */
  const rows = () =>
    [...document.querySelectorAll('[data-ask-agent]')].map((el) => [
      ...[...el.querySelectorAll('[title]')].map((line) => line.textContent),
      el.querySelector('[data-ask-when]')?.textContent ?? '',
      el.querySelector('[data-here]')!.getAttribute('data-here') === 'true' ? 'here' : 'away',
    ])
  /** every notice there was, the one on the screen last */
  let notices: string[]
  let stopReading: () => void
  const told = () => notices

  beforeEach(async () => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] })
    const { api } = await import('../src/lib/api')
    asked = vi.spyOn(api, 'askAgent').mockResolvedValue({ asked: ['a', 'b', 'c'], notFree: [] }) as never
    copied = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined) as never
    notices = []
    stopReading = useStore.subscribe((now, before) => {
      if (now.notice && now.notice !== before.notice) notices.push(now.notice.text)
    })
    useAsking.setState({ agent: null })
    connect.mockClear()
  })
  afterEach(() => {
    stopReading()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('lists who drew the page, Diazo, then the others: those here first, then the last one here', async () => {
    await show({
      runs: [
        run('Claude Code', NOW - 9 * HOUR, { frameIds: ['hero'] }),
        run('Cursor', NOW - 2 * HOUR, { frameIds: ['pricing'] }),
        run('Codex', NOW - 24 * HOUR),
        run('Old one', NOW - 9 * 24 * HOUR),
        /* the newest on that frame, but Diazo's: its roles are never outside agents */
        run('Diazo', NOW - HOUR, { kind: 'chat', frameIds: ['hero'] }),
        run('Accessibility', NOW - HOUR, { frameIds: ['hero'] }),
      ],
      presences: [here('OpenCode')],
    })
    await open()
    expect(title()).toBe('Who does these 3')
    expect(rows()).toEqual([
      ['Claude Code', 'Drew this page', '9h ago', 'away'],
      ['Diazo', 'Starts right away', '', 'here'],
      ['OpenCode', 'Connected by Inès', 'here now', 'here'],
      ['Cursor', 'Connected by Inès', '2h ago', 'away'],
      ['Codex', 'Connected by Inès', 'yesterday', 'away'],
      ['Old one', 'Connected by Inès', 'Dec 18', 'away'],
    ])
    expect(row('Connect an agent').textContent).toBe('Connect an agentMCP')
  })

  it('has no "Drew this page" when no outside agent did, and one line for a name in other capitals', async () => {
    await show({
      runs: [
        run('Claude Code', NOW - HOUR, { frameIds: ['pricing'], owner: { userId: 'u', name: 'Ann' } }),
        run('claude code', NOW - 2 * HOUR),
        run('Codex', NOW - 3 * HOUR, { frameIds: ['about'] }),
      ],
    })
    await open()
    expect(rows().map(([name, hint]) => [name, hint])).toEqual([
      ['Diazo', 'Starts right away'],
      ['Claude Code', 'Connected by Ann, Inès'],
      ['Codex', 'Connected by Inès'],
    ])
  })

  it('has Diazo alone when no agent was ever connected, and says which ones can be', async () => {
    await show()
    await open()
    expect(rows()).toEqual([['Diazo', 'Starts right away', '', 'here']])
    expect(row('Connect an agent').textContent).toBe('Connect an agentClaude Code, Codex, CursorMCP')
    await choose('Connect an agent')
    expect(connect).toHaveBeenCalledOnce()
    expect(asked).not.toHaveBeenCalled()
  })

  it('counts and sends the same comments: free, finished, of this list, or stopped on', async () => {
    await show({
      comments: [
        note('free', 'hero'),
        note('stopped', 'hero', { forAgent: true, failedAt: 5 }),
        note('waiting', 'hero', { forAgent: true, targetAgent: 'Codex' }),
        note('taken', 'hero', { claimedBy: 'Codex', claimedAt: 2 }),
        note('writing', 'hero'),
        note('solved', 'hero', { resolvedAt: 3 }),
        note('called', 'hero'),
        note('answer', 'hero', { parentId: 'called', forAgent: true, targetAgent: 'Diazo' }),
        note('elsewhere', undefined, { pageId: 'other' }),
        note('gone', 'deleted'),
      ],
      unfinishedComments: ['writing'],
    })
    await open()
    expect(title()).toBe('Who does these 2')
    await choose('Diazo')
    expect(asked).toHaveBeenCalledExactlyOnceWith('c9', 'Diazo', ['free', 'stopped'])
  })

  it('follows what happens while it is open, and moves no row', async () => {
    await show({ runs: [run('Claude Code', NOW - HOUR, { frameIds: ['hero'] }), run('Codex', NOW - 2 * HOUR)] })
    await open()
    const before = rows().map(([name]) => name)
    await act(async () => useStore.setState({ presences: { x: here('Codex'), y: here('Aider') } }))
    expect(rows().map(([name]) => name)).toEqual([...before, 'Aider'])
    expect(rows().find(([name]) => name === 'Codex')).toEqual(['Codex', 'Connected by Inès', 'here now', 'here'])
    const change = (comments: ElementComment[]) => act(async () => useStore.setState({ comments }))
    await change([THREE[0]!, note('new', undefined)])
    expect(title()).toBe('Who does these 2')
    await change([THREE[0]!])
    expect(title()).toBe('Who does this one')
    await change([])
    expect(title()).toBe('Every open comment already has an agent')
    expect(row('Diazo').getAttribute('aria-disabled')).toBe('true')
    expect(row('Copy for another agent').getAttribute('aria-disabled')).toBe('true')
    expect(row('Connect an agent').getAttribute('aria-disabled')).toBeNull()
    await change([THREE[2]!])
    await choose('Claude Code')
    expect(asked).toHaveBeenCalledExactlyOnceWith('c9', 'Claude Code', ['c'])
  })

  it.each([
    ['en', ['a', 'b', 'c'], 0, '3 comments asked.'],
    ['en', ['a'], 0, '1 comment asked.'],
    ['en', ['a', 'b'], 1, '2 comments asked. 1 was no longer free.'],
    ['en', ['a'], 2, '1 comment asked. 2 were no longer free.'],
    ['en', [], 1, 'Nobody was asked. It was no longer free.'],
    ['en', [], 3, 'Nobody was asked. None was free any more.'],
    ['pt-BR', ['a', 'b'], 1, '2 comentários pedidos. 1 não estava mais livre.'],
    ['pt-BR', [], 3, 'Nada foi pedido. Nenhum estava mais livre.'],
  ] as const)('says in %s what became of %j, with %i no longer free', async (locale, done, lost, notice) => {
    asked.mockResolvedValue({
      asked: [...done],
      notFree: Array.from({ length: lost }, () => ({ id: 'x', why: 'taken' })),
    })
    await act(async () => setLocale(locale))
    await show()
    await open()
    await choose('Diazo')
    expect(told()).toEqual([notice])
    await act(async () => setLocale('en'))
  })

  it('opens the wall alone when no task is left, and says once that a request failed', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    asked.mockRejectedValueOnce(new ApiError(403, JSON.stringify({ error: 'resident_limit', used: 5, limit: 5 })))
    await show()
    await open()
    await choose('Diazo')
    expect([useStore.getState().limitWall, told()]).toEqual([true, []])
    useStore.setState({ limitWall: false })
    asked.mockRejectedValueOnce(new TypeError('no network'))
    await open()
    await choose('Diazo')
    expect([useStore.getState().limitWall, told()]).toEqual([false, ['The agent could not be asked. Try again.']])
    await open()
    await choose('Diazo')
    expect(told().at(-1)).toBe('3 comments asked.')
  })

  it('makes one request at a time, and says whom it asks meanwhile', async () => {
    let answer!: (value: unknown) => void
    asked.mockReturnValue(new Promise((done) => (answer = done)))
    await show()
    await open()
    const diazo = row('Diazo')
    await act(async () => {
      diazo.click()
      diazo.click()
    })
    expect(asked).toHaveBeenCalledOnce()
    const reason = () => document.getElementById(button()!.getAttribute('aria-describedby')!)?.textContent
    expect([button()!.getAttribute('aria-disabled'), reason()]).toEqual(['true', 'Asking Diazo…'])
    await open()
    expect(title()).toBeUndefined()
    await act(async () => answer({ asked: ['a', 'b', 'c'], notFree: [] }))
    expect(button()!.getAttribute('aria-disabled')).toBeNull()
  })

  it('is off when every comment has an agent, says why, and opens nothing', async () => {
    await show({ comments: [note('taken', 'hero', { claimedBy: 'Codex' })] })
    const reason = () => document.getElementById(button()!.getAttribute('aria-describedby')!)?.textContent
    expect(button()!.disabled).toBe(false)
    expect([button()!.getAttribute('aria-disabled'), reason()]).toEqual([
      'true',
      'Every open comment already has an agent',
    ])
    await open()
    expect(title()).toBeUndefined()
    /* the list shows the solved ones: an open one is free, but it is not in the list */
    await show()
    await openTab('resolved')
    expect(reason()).toBe('Show the open comments to ask an agent')
    /* the canvas keeps the filter */
    await openTab('open')
    expect(button()!.getAttribute('aria-disabled')).toBeNull()
  })

  it('asks nobody without a network, and says so, on its button and in its open menu', async () => {
    const { setConnection } = await import('../src/lib/connection')
    const reason = () => document.getElementById(button()!.getAttribute('aria-describedby')!)?.textContent
    await show()
    await open()
    try {
      await act(async () => setConnection({ browser: false }))
      expect(title()).toBe('No connection')
      await choose('Diazo')
      expect(asked).not.toHaveBeenCalled()
      await key(row('Diazo'), 'Escape')
      expect([button()!.getAttribute('aria-disabled'), reason()]).toEqual(['true', 'No connection'])
      await open()
      expect(title()).toBeUndefined()
    } finally {
      await act(async () => setConnection({ browser: true }))
    }
    await open()
    expect(title()).toBe('Who does these 3')
  })

  it('leaves out a comment until the server has its last words', async () => {
    const { api } = await import('../src/lib/api')
    const { finish, keepComment, writeWords } = await import('../src/lib/keptComments')
    let save!: (comment: ElementComment) => void
    vi.spyOn(api, 'rewordComment').mockReturnValue(new Promise((done) => (save = done)))
    await show()
    const kept = keepComment(THREE[0]!, 'p')
    await act(async () => {
      writeWords(kept, 'Bigger')
      finish(kept)
    })
    await open()
    expect(title()).toBe('Who does these 2')
    await act(async () => save({ ...THREE[0]!, text: 'Bigger' }))
    await expect.poll(title).toBe('Who does these 3')
  })

  it('copies the link, the ids and what to call, for any number of them, and asks nobody', async () => {
    const many = Array.from({ length: 150 }, (_, at) => note(`id${at}`, 'hero', { text: 'secret words', at: 200 - at }))
    await show({ comments: many })
    await open()
    await choose('Copy for another agent')
    const [link, ids, call, ...rest] = (copied.mock.calls[0]![0] as string).split('\n')
    expect(link).toBe(`${location.origin}/c/c9`)
    expect(ids!.split(', ')).toEqual(many.map(({ id }) => id))
    expect(call).toContain('get_review({ canvas_id: "c9", comment_ids: […], claim: true, agent_name: "…" })')
    expect(call).toContain('20 of these ids at a time')
    expect(rest).toEqual([])
    expect(copied.mock.calls[0]![0]).not.toMatch(/secret|Noé|dpk_/)
    expect(asked).not.toHaveBeenCalled()
    /* the menu that closes gives the keyboard back a moment later, which would close a new one */
    await vi.waitFor(() => expect(document.activeElement).toBe(button()))
    copied.mockRejectedValue(new Error('refused'))
    /* a menu that closes gives the keyboard back a moment later: that would close the next one */
    await expect.poll(() => document.activeElement).toBe(button())
    await open()
    await choose('Copy for another agent')
    expect(told()).toEqual(['Copied. Paste it to your agent.', 'Couldn’t copy it. Please try again.'])
  })

  it('is an editor’s, and its menu closes with the right to edit', async () => {
    for (const role of ['comment', 'view'] as const) {
      await show()
      await open()
      expect(title()).toBe('Who does these 3')
      await act(async () => useStore.getState().setRole(role))
      expect([button(), title()], role).toEqual([null, undefined])
    }
  })
})

/* ---- the thing of a comment that left its page ---- */

const GONE = '[data-gone-thing]'
const BUTTON = '<button data-doop-id="door01">Start</button>'
const LONG = 'Start your free trial of every feature today, with no card and no end date at all'

/** One canvas with one comment on a button, and what is in its page now. */
function comment({
  html = '<p>Only words</p>',
  on = {},
  state = {},
  role,
}: {
  html?: string
  on?: Partial<ElementComment>
  state?: object
  role?: 'comment' | 'view'
}) {
  useStore.setState({
    canvas: {
      id: 'gone',
      ...(role ? { role } : {}),
      pages: [{ id: 'p', name: 'Page' }],
      frames: [{ id: 'f', pageId: 'p', name: 'Hero', html, x: 0, y: 0, width: 400, height: 300 }],
    } as Canvas,
    activePageId: 'p',
    streams: {},
    comments: [
      {
        id: 'k',
        canvasId: 'gone',
        frameId: 'f',
        elementId: 'door01',
        from: 'Bob',
        text: 'Quieter',
        at: 1,
        x: 5,
        y: 5,
        snippet: BUTTON,
        ...on,
      },
    ],
    ...state,
  })
}
const setHtml = (html: string, more: object = {}) =>
  act(() => {
    const canvas = useStore.getState().canvas!
    useStore.setState({ canvas: { ...canvas, frames: [{ ...canvas.frames[0]!, html, ...more }] } })
  })
const goneLine = () => container.querySelector<HTMLElement>(GONE)
const target = (over: Partial<MarkTarget>): MarkTarget => ({
  frameId: 'f',
  kind: 'element',
  relation: 'points',
  bbox: { x: 0, y: 0, width: 10, height: 10 },
  ...over,
})

it('says that the thing of a comment left, with its name, and takes it back with the thing', async () => {
  comment({ html: BUTTON })
  await act(async () => root.render(<Panel />))
  expect(goneLine()).toBeNull()
  setHtml('<p>Only words</p>')
  expect(goneLine()!.textContent).toBe('Start, not here any morePoint at it again')
  setHtml(BUTTON)
  expect(goneLine()).toBeNull()
  /* hidden in Layers is not gone, and a style that hides it neither */
  setHtml('<button data-doop-id="door01" data-doop-hidden hidden style="display:none">Start</button>')
  expect(goneLine()).toBeNull()
})

it('has the name that the facts of the comment kept, as before its thing left', async () => {
  const facts = { does: 'point', thing: { kind: 'button' } }
  comment({ on: { targets: [target({ elementId: 'door01', tag: 'button', facts } as never)] } })
  await act(async () => root.render(<Panel />))
  expect(goneLine()!.textContent).toBe('Button, not here any morePoint at it again')
})

it('says nothing while the page is written, not loaded, or the comment is with an agent', async () => {
  comment({})
  await act(async () => root.render(<Panel />))
  expect(goneLine()).not.toBeNull()
  act(() => useStore.setState({ streams: { f: { html: '', agent: 'Diazo' } } as never }))
  expect(goneLine()).toBeNull()
  act(() => useStore.setState({ streams: {} }))
  expect(goneLine()).not.toBeNull()
  setHtml('', { htmlDeferred: true })
  expect(goneLine()).toBeNull()
  setHtml('<p>Only words</p>', { htmlDeferred: undefined })
  expect(goneLine()).not.toBeNull()
  const [k] = useStore.getState().comments
  act(() => useStore.setState({ comments: [{ ...k!, claimedAt: 2, claimedBy: 'Diazo' }] }))
  expect(goneLine()).toBeNull()
  act(() => useStore.setState({ comments: [{ ...k!, claimedAt: 2, claimedBy: 'Diazo', failedAt: 3 }] }))
  expect(goneLine()).not.toBeNull()
})

it('says it of several things when none is left, and never of a whole frame, an image or a sketch', async () => {
  const two = [target({ elementId: 'door01', tag: 'button' }), target({ elementId: 'title1', tag: 'h1' })]
  const ink = { color: 'red', strokes: [], frameId: 'f' } as unknown as ElementComment['ink']
  const drawn = { frameId: undefined, elementId: undefined, ink }
  comment({ html: '<h1 data-doop-id="title1">Hi</h1>', on: { targets: two } })
  await act(async () => root.render(<Panel />))
  expect(goneLine()).toBeNull()
  setHtml('<p>Only words</p>')
  expect(goneLine()).not.toBeNull()
  act(() => comment({ on: { ...drawn, targets: two } }))
  expect(goneLine()).not.toBeNull()
  for (const on of [
    { elementId: undefined, snippet: '' },
    { elementId: undefined, snippet: '', targets: [target({ kind: 'image-region' })] },
    { ...drawn, snippet: '' },
    { frameId: undefined, elementId: undefined, snippet: '', pageId: 'p' },
  ]) {
    act(() => comment({ on }))
    expect(goneLine(), JSON.stringify(on)).toBeNull()
  }
})

it('lets who can comment point at it again, and who can look read the line alone', async () => {
  comment({ role: 'comment' })
  await act(async () => root.render(<Panel />))
  expect(goneLine()!.querySelector('button')!.textContent).toBe('Point at it again')
  act(() => comment({ role: 'view' }))
  expect(goneLine()!.textContent).toBe('Start, not here any more')
  expect(goneLine()!.querySelector('button')).toBeNull()
})

it('says it in Portuguese, whole, whatever the name', async () => {
  comment({ on: { snippet: `<h1>${LONG}</h1>` } })
  act(() => setLocale('pt-BR'))
  try {
    await act(async () => root.render(<Panel />))
    const [name, said] = goneLine()!.querySelector('span')!.children
    expect(name!.textContent!.length).toBeGreaterThan(20)
    expect(said!.textContent).toBe(', não está mais aqui')
    expect(goneLine()!.querySelector('button')!.textContent).toBe('Apontar de novo')
  } finally {
    act(() => setLocale('en'))
  }
})

/* ---- who changed the thing of a comment since ---- */

const NOW = new Date('2026-12-28T00:03:00').getTime()
const changedLine = () => container.querySelector<HTMLElement>('[data-changed-thing]')
const changed = (over: object = {}, on: Partial<MarkTarget> = {}) =>
  target({ elementId: 'door01', was: 'a', changed: { now: 'b', at: NOW - 5 * 60_000, by: 'Inès', ...over }, ...on })
const changedComment = (over: Parameters<typeof comment>[0] = {}, by: object = {}) =>
  comment({ html: BUTTON, ...over, on: { targets: [changed(by)], ...over.on } })

describe('who changed the thing since', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
    vi.setSystemTime(NOW)
  })
  afterEach(() => {
    act(() => setLocale('en'))
    vi.useRealTimers()
  })
  const show = () => act(async () => root.render(<Panel />))

  it('is one line with Solve, whose time moves by itself, over midnight too', async () => {
    changedComment()
    await show()
    expect(changedLine()!.textContent).toBe('Inès changed it 5 min agoSolve')
    act(() => void vi.advanceTimersByTime(60_000))
    expect(changedLine()!.querySelector('span')!.textContent).toBe('Inès changed it 6 min ago')
    for (const [ago, words] of [
      [1_000, 'just now'],
      [59 * 60_000, '59 min ago'],
      [2 * 3_600_000, 'yesterday'],
    ] as const) {
      act(() => changedComment({}, { at: Date.now() - ago }))
      expect(changedLine()!.querySelector('span')!.textContent).toBe(`Inès changed it ${words}`)
    }
  })

  it('goes when the thing is what it was, or is solved, and nobody is named who is not known', async () => {
    changedComment()
    await show()
    expect(changedLine()).not.toBeNull()
    act(() => comment({ html: BUTTON, on: { targets: [target({ elementId: 'door01', was: 'a' })] } }))
    expect(changedLine()).toBeNull()
    act(() => changedComment({}, { by: undefined }))
    expect(changedLine()).toBeNull()
  })

  it('says nothing while an agent has the comment or writes the page, and says it after "not done"', async () => {
    changedComment()
    await show()
    act(() => useStore.setState({ streams: { f: { html: '', agent: 'Diazo' } } as never }))
    expect(changedLine()).toBeNull()
    act(() => useStore.setState({ streams: {} }))
    expect(changedLine()).not.toBeNull()
    const [k] = useStore.getState().comments
    act(() => useStore.setState({ comments: [{ ...k!, claimedAt: 2, claimedBy: 'Diazo' }] }))
    expect(changedLine()).toBeNull()
    act(() => useStore.setState({ comments: [{ ...k!, claimedAt: 2, claimedBy: 'Diazo', failedAt: 3 }] }))
    expect(changedLine()).not.toBeNull()
  })

  it('never stands beside the line of a thing that left, and is about one that is there', async () => {
    changedComment({ html: '<p>Only words</p>' })
    await show()
    expect([goneLine() !== null, changedLine()]).toEqual([true, null])
    const two = [changed({ by: 'Bob' }), changed({ by: 'Codex', at: NOW }, { elementId: 'title1' })]
    act(() => comment({ html: BUTTON, on: { targets: two } }))
    expect(changedLine()!.textContent).toContain('Bob changed it')
    setHtml(`${BUTTON}<h1 data-doop-id="title1">Hi</h1>`)
    expect(changedLine()!.textContent).toContain('Codex changed it')
    expect(goneLine()).toBeNull()
  })

  it('has Solve for who can comment, and the words alone for who can look', async () => {
    const solve = vi.spyOn(api, 'resolveComment').mockResolvedValue({} as never)
    changedComment({ role: 'comment' })
    await show()
    act(() => changedLine()!.querySelector('button')!.click())
    expect(solve.mock.calls).toEqual([['k']])
    act(() => changedComment({ role: 'view' }))
    expect(changedLine()!.textContent).toBe('Inès changed it 5 min ago')
    solve.mockRestore()
  })

  it('says "You" to who did it, by their account and not by their name', async () => {
    session.data = { user: { id: 'ines-id', name: 'Inès' } }
    try {
      changedComment({}, { userId: 'ines-id' })
      await show()
      expect(changedLine()!.querySelector('span')!.textContent).toBe('You changed it 5 min ago')
      for (const by of [{ userId: 'another' }, { by: 'Inès', userId: undefined }]) {
        act(() => changedComment({}, by))
        expect(changedLine()!.querySelector('span')!.textContent).toBe('Inès changed it 5 min ago')
      }
      act(() => setLocale('pt-BR'))
      act(() => changedComment({}, { userId: 'ines-id' }))
      expect(changedLine()!.querySelector('span')!.textContent).toBe('Você mudou isto há 5 min')
    } finally {
      session.data = null
    }
  })

  it('says it in Portuguese, and keeps a name whole under the pointer', async () => {
    changedComment({}, { by: LONG })
    act(() => setLocale('pt-BR'))
    await show()
    const [name, said] = changedLine()!.querySelector('span')!.children
    expect([name!.getAttribute('title'), said!.textContent]).toEqual([LONG, ' mudou isto há 5 min'])
  })
})
