// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { Canvas } from '../shared/types'

const setPageBackground = vi.fn((_canvasId: string, _pageId: string, _color: string | null) => Promise.resolve([]))
vi.mock('../src/lib/api', () => ({
  api: { setPageBackground: (c: string, p: string, color: string | null) => setPageBackground(c, p, color) },
  ApiError: class extends Error {},
  errorMessage: (_err: unknown, fallback: string) => fallback,
}))
vi.mock('../src/lib/posthog', () => ({ posthog: { capture: vi.fn() } }))

const { useStore } = await import('../src/lib/store')
const { clearHistory, redo, undo } = await import('../src/lib/history')
const { PagePanel } = await import('../src/components/PagePanel')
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
        <PagePanel />
      </TooltipProvider>,
    ),
  )
const field = () => host.querySelector<HTMLInputElement>('input[aria-label="Background"]')!
const background = (id: string) => useStore.getState().canvas?.pages?.find((p) => p.id === id)?.background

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
  await act(async () => {
    const input = field()
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    set.call(input, 'ffd166')
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
  })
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
  setPageBackground.mockImplementation(() => new Promise((saved) => setTimeout(() => saved([]), 5)))
  await render()
  for (const color of ['#222222', '#333333', '#444444', '#555555']) await shade(color)
  await landed()
  expect(setPageBackground.mock.lastCall).toEqual(['c1', 'p1', '#555555'])
  expect(setPageBackground.mock.calls.length).toBeLessThan(4)
  await act(async () => void (await undo()))
  expect(background('p1')).toBe('#1e1e1e')
  setPageBackground.mockImplementation(() => Promise.resolve([]))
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
