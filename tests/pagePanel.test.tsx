// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { Canvas, CanvasPageInfo } from '../shared/types'

const setPageBackground = vi.fn((_canvasId: string, _pageId: string, _color: string | null) => Promise.resolve([]))
vi.mock('../src/lib/api', () => ({
  api: { setPageBackground: (c: string, p: string, color: string | null) => setPageBackground(c, p, color) },
  ApiError: class extends Error {},
  errorMessage: (_err: unknown, fallback: string) => fallback,
}))
vi.mock('../src/lib/posthog', () => ({ posthog: { capture: vi.fn() } }))

const { useStore } = await import('../src/lib/store')
const { clearHistory, redo, undo } = await import('../src/lib/history')
const { connect, disconnect } = await import('../src/lib/ws')
const { PagePanel } = await import('../src/components/PagePanel')
const { useGettingStarted, watchGettingStarted } = await import('../src/lib/gettingStarted')
const { TooltipProvider } = await import('../src/components/ui/tooltip')

const canvas: Canvas = {
  id: 'c1',
  name: 'Design',
  pages: [
    { id: 'p1', name: 'Home', background: '#1e1e1e' },
    { id: 'p2', name: 'Flows' },
  ],
  frames: [],
  createdAt: 0,
  updatedAt: 0,
}

let root: Root
let host: HTMLDivElement
beforeEach(() => {
  vi.clearAllMocks()
  setPageBackground.mockImplementation(() => Promise.resolve([]))
  clearHistory()
  useStore.getState().setCanvas(structuredClone(canvas))
  useStore.getState().setActivePage('p1')
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

const render = () =>
  act(() =>
    root.render(
      <TooltipProvider>
        <PagePanel onConnect={() => {}} />
      </TooltipProvider>,
    ),
  )
const field = () => host.querySelector<HTMLInputElement>('input[aria-label="Background"]')!
const background = (id: string) => useStore.getState().canvas?.pages?.find((p) => p.id === id)?.background
const types = (text: string) =>
  act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    set.call(field(), text)
    field().dispatchEvent(new Event('input', { bubbles: true }))
    field().dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
  })

it('shows the active page, how many frames it has and its colour, and follows the page in view', async () => {
  await render()
  expect(host.textContent).toContain('Home')
  expect(host.querySelector('[data-page-frames]')!.textContent).toBe('Page, no frames')
  expect(field().value).toBe('#1e1e1e')
  await act(async () => useStore.getState().setActivePage('p2'))
  expect(host.textContent).toContain('Flows')
  expect(field().value).toBe('')
})

it('paints the page from a typed hex, clears it from an empty field, and undoes', async () => {
  await render()
  await act(async () => useStore.getState().setActivePage('p2'))
  await types('ffd166')
  await vi.waitFor(() => expect(setPageBackground).toHaveBeenCalledWith('c1', 'p2', '#ffd166'))
  expect(background('p2')).toBe('#ffd166')
  await act(async () => {
    await undo()
  })
  expect(setPageBackground).toHaveBeenLastCalledWith('c1', 'p2', null)
  expect(background('p2')).toBeUndefined()
})

/* a picker: a click on the swatch gives it the focus, and it speaks at each shade */
const swatch = () => host.querySelector<HTMLInputElement>('input[type="color"]')!
const shade = (color: string) =>
  act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    set.call(swatch(), color)
    swatch().dispatchEvent(new Event('input', { bubbles: true }))
  })
const pickerCloses = () => act(async () => void swatch().dispatchEvent(new Event('change', { bubbles: true })))
const landed = () => act(() => new Promise((done) => setTimeout(done, 20)))

it('takes back a drag in the picker in one step, and gives it back in one', async () => {
  await render()
  for (const color of ['#222222', '#333333', '#444444']) {
    await shade(color)
    await landed()
  }
  await pickerCloses()
  await act(async () => void (await undo()))
  expect(background('p1')).toBe('#1e1e1e')
  await act(async () => void (await redo()))
  expect(background('p1')).toBe('#444444')
})

it('saves the last shade of a fast drag, not each one that waited', async () => {
  /* the first save is on its way for the whole drag, however slow the machine */
  let land = () => {}
  setPageBackground.mockImplementationOnce(() => new Promise((saved) => (land = () => saved([]))))
  await render()
  for (const color of ['#222222', '#333333', '#444444', '#555555']) await shade(color)
  land()
  await landed()
  expect(setPageBackground.mock.calls.map(([, , color]) => color)).toEqual(['#222222', '#555555'])
  await act(async () => void (await undo()))
  expect(background('p1')).toBe('#1e1e1e')
})

it('keeps two colours apart when the picker closed in between', async () => {
  await render()
  await shade('#222222')
  await pickerCloses()
  await act(() => new Promise((done) => setTimeout(done, 550)))
  await shade('#333333')
  await landed()
  await act(async () => void (await undo()))
  expect(background('p1')).toBe('#222222')
})

describe('with the room, which tells everybody of a save before it answers the one who made it', () => {
  let answers: (() => void)[]
  let tell: (pages: CanvasPageInfo[]) => Promise<void>
  beforeEach(() => {
    answers = []
    setPageBackground.mockImplementation(() => new Promise((saved) => answers.push(() => saved([]))))
    class Room {
      onmessage: ((ev: { data: string }) => void) | null = null
      constructor() {
        tell = (pages) =>
          act(async () => this.onmessage!({ data: JSON.stringify({ type: 'canvas:pages', pages, actor: {} }) }))
      }
      close() {}
    }
    vi.stubGlobal('WebSocket', Room)
    connect('c1')
  })
  afterEach(() => {
    disconnect()
    vi.unstubAllGlobals()
    /* a test that fails half way leaves nothing waiting for the next one */
    setPageBackground.mockImplementation(() => Promise.resolve([]))
    for (const late of answers) late()
  })
  const answer = async () => {
    await vi.waitFor(() => expect(answers).toHaveLength(1))
    await act(async () => answers.shift()!())
  }
  const pages = (background: string, second = 'Flows') => [
    { id: 'p1', name: 'Home', background },
    { id: 'p2', name: second },
  ]
  const takeBack = async () => {
    const undone = undo()
    await answer()
    await act(() => undone)
  }

  it('takes back a whole drag in one step, and never shows an older shade again', async () => {
    await render()
    await shade('#222222')
    await shade('#333333')
    await tell(pages('#222222'))
    expect(background('p1')).toBe('#333333')
    await shade('#444444')
    await answer()
    await tell(pages('#444444'))
    await shade('#555555')
    /* somebody else renames a page: the list holds the shade that was saved last */
    await tell(pages('#444444', 'Paths'))
    expect(useStore.getState().canvas!.pages).toEqual(pages('#555555', 'Paths'))
    await answer()
    await tell(pages('#555555'))
    await answer()
    await pickerCloses()
    expect(setPageBackground.mock.calls.map(([, , color]) => color)).toEqual(['#222222', '#444444', '#555555'])
    await takeBack()
    expect(background('p1')).toBe('#1e1e1e')
  })

  it('shows the colour that somebody else gives the page meanwhile, and goes back to it', async () => {
    await render()
    await shade('#222222')
    await tell(pages('#abcdef'))
    expect(background('p1')).toBe('#abcdef')
    await shade('#333333')
    await answer()
    await answer()
    await takeBack()
    expect(background('p1')).toBe('#abcdef')
  })

  it('stays cleared when the room repeats the colour that was there a moment before', async () => {
    await render()
    await shade('#222222')
    await types('')
    await tell(pages('#222222'))
    expect(background('p1')).toBeUndefined()
  })
})

describe('"Getting started"', () => {
  const outsider = { clientId: 'x', name: 'Claude Code', color: '', kind: 'agent' as const }
  const stored = () => JSON.parse(localStorage.getItem('doop:onboarding') ?? '{}') as object
  let stop: () => void
  beforeEach(() => {
    localStorage.clear()
    useStore.setState({ tasks: [], presences: {} })
    stop = watchGettingStarted()
  })
  afterEach(() => stop())

  it('takes an agent of one’s own for a step, never Diazo and its specialists', () => {
    useStore.setState({ presences: { d: { ...outsider, name: 'Diazo' }, me: { ...outsider, kind: 'user' } } })
    expect(stored()).toEqual({})
    useStore.setState({ presences: { x: outsider } })
    expect(stored()).toEqual({ connected: true, tasked: false })
    /* a step that was done stays done */
    useStore.setState({ presences: {} })
    expect(stored()).toEqual({ connected: true, tasked: false })
  })

  it('takes up what this browser knew, and stops with the canvas', () => {
    stop()
    localStorage.setItem('doop:onboarding', '{"connected":true}')
    stop = watchGettingStarted()
    expect(useGettingStarted.getState()).toEqual({ connected: true })
    stop()
    useStore.setState({
      tasks: [{ id: 't', agentName: 'Claude Code', color: '', status: '', startedAt: 1 }],
    })
    expect(stored()).toEqual({ connected: true })
  })
})
