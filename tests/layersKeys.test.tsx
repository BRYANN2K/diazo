// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { Canvas, Frame } from '../shared/types'

const updateFrame = vi.fn(() => Promise.resolve())
const deleteFrame = vi.fn((_id: string) => Promise.resolve())
const createFrame = vi.fn((rest: Partial<Frame>) =>
  Promise.resolve({ ...frame, ...rest, id: `${rest.name}-back` } as Frame),
)
vi.mock('../src/lib/api', () => ({
  api: {
    updateFrame: () => updateFrame(),
    deleteFrame: (id: string) => deleteFrame(id),
    createFrame: (_canvasId: string, rest: Partial<Frame>) => createFrame(rest),
  },
  ApiError: class extends Error {},
}))
vi.mock('../src/lib/posthog', () => ({ posthog: { capture: vi.fn() } }))
vi.mock('../src/lib/auth', () => ({ authClient: { useSession: () => ({ data: null }) } }))

const { pickedSelectors, useStore } = await import('../src/lib/store')
const { clearHistory, undo } = await import('../src/lib/history')
const { LayersPanel } = await import('../src/components/LayersPanel')
const { TooltipProvider } = await import('../src/components/ui/tooltip')

const frame: Frame = {
  id: 'f1',
  canvasId: 'c1',
  name: 'Frame',
  x: 0,
  y: 0,
  width: 100,
  height: 100,
  html: '<!doctype html><html><head></head><body><div><p>A</p></div></body></html>',
  createdAt: 0,
  updatedAt: 0,
  updatedBy: 'me',
}
const DIV = 'body:nth-of-type(1) > div:nth-of-type(1)'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLDivElement
let root: Root
/* stands in for the canvas page's window-level ⌫ shortcut, which deletes the
   selected frames when a keydown reaches it */
const reachedWindow = vi.fn()

function pressDelete() {
  const tree = container.querySelector<HTMLElement>('[role="tree"]')
  if (!tree) throw new Error('layers tree not rendered')
  act(() => {
    tree.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true }))
  })
}

describe('LayersPanel ⌫', () => {
  beforeEach(() => {
    updateFrame.mockClear()
    deleteFrame.mockClear()
    createFrame.mockClear()
    reachedWindow.mockClear()
    window.addEventListener('keydown', reachedWindow)
    const canvas: Canvas = { id: 'c1', name: 'Canvas', frames: [frame] } as Canvas
    /* setCanvas also picks the active page; the panel lists that page's frames */
    useStore.getState().setCanvas(canvas)
    useStore.setState({ selectedId: 'f1', selectedIds: ['f1'], selectedElement: null })
    clearHistory()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    act(() =>
      root.render(
        <TooltipProvider>
          <LayersPanel onAddFrame={() => {}} />
        </TooltipProvider>,
      ),
    )
  })

  afterEach(() => {
    window.removeEventListener('keydown', reachedWindow)
    act(() => root.unmount())
    container.remove()
  })

  it('deletes only the selected element, never the frame it lives in', () => {
    act(() => useStore.getState().pickElement({ frameId: 'f1', selector: DIV }))
    pressDelete()
    expect(useStore.getState().canvas?.frames[0]?.html).not.toContain('<div>')
    expect(updateFrame).toHaveBeenCalledTimes(1)
    expect(deleteFrame).not.toHaveBeenCalled()
    expect(reachedWindow).not.toHaveBeenCalled()
  })

  it('deletes a selected frame once, without handing the key to the canvas shortcut', () => {
    pressDelete()
    expect(deleteFrame).toHaveBeenCalledTimes(1)
    expect(reachedWindow).not.toHaveBeenCalled()
  })

  /** Four frames, the third one locked, all picked. The current row is the last one clicked. */
  function pickFour(role: 'edit' | 'view' = 'edit') {
    const frames = ['f1', 'f2', 'f3', 'f4'].map((id) => ({ ...frame, id, name: id, locked: id === 'f3' }))
    act(() => {
      useStore.getState().setCanvas({ id: 'c1', name: 'Canvas', frames, role } as Canvas)
      useStore.setState({ selectedId: 'f1', selectedIds: ['f1', 'f2', 'f3', 'f4'], selectedElement: null })
    })
  }
  /** The frames the server was asked to delete: the room takes them away. */
  const deleted = () => deleteFrame.mock.calls.map(([id]) => id)

  it('deletes every frame that is picked but a locked one, as on the canvas, in one step to undo', async () => {
    pickFour()
    pressDelete()
    expect(deleted()).toEqual(['f1', 'f2', 'f4'])
    expect(reachedWindow).not.toHaveBeenCalled()
    await act(() => undo())
    expect(createFrame.mock.calls.map(([made]) => made.name).sort()).toEqual(['f1', 'f2', 'f4'])
  })

  it('deletes what is picked when the current row is not part of it', () => {
    pickFour()
    act(() => useStore.setState({ selectedId: 'f1', selectedIds: ['f2', 'f4'] }))
    pressDelete()
    expect(deleted()).toEqual(['f2', 'f4'])
  })

  it('leaves a locked frame that is picked alone, and still keeps the key', () => {
    pickFour()
    act(() => useStore.setState({ selectedId: 'f3', selectedIds: ['f3'] }))
    pressDelete()
    expect(deleted()).toEqual([])
    expect(reachedWindow).not.toHaveBeenCalled()
  })

  it('deletes nothing for somebody who can only look, nor while the key is held', () => {
    pickFour('view')
    pressDelete()
    pickFour()
    act(() => {
      container
        .querySelector('[role="tree"]')!
        .dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', repeat: true, bubbles: true }))
    })
    expect(deleted()).toEqual([])
  })

  it('is a letter in a name that is being typed', () => {
    pickFour()
    const row = container.querySelector<HTMLElement>('[data-row-key="f1"]')!
    act(() => row.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })))
    act(() => {
      row
        .querySelector('input')!
        .dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true }))
    })
    expect(deleted()).toEqual([])
  })

  it('leaves ↵ on a focused lock button to the button, not to the tree', () => {
    const lock = container.querySelector<HTMLButtonElement>('button[aria-label="Lock"]')
    if (!lock) throw new Error('lock button not rendered')
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
    act(() => {
      lock.dispatchEvent(enter)
    })
    /* the tree's ↵ flies to the frame and prevents the default — which would
       have been the button's click */
    expect(enter.defaultPrevented).toBe(false)
    expect(useStore.getState().flyTo).toBeNull()
    act(() => lock.click())
    expect(updateFrame).toHaveBeenCalledTimes(1)
    expect(useStore.getState().canvas?.frames[0]?.locked).toBe(true)
  })

  it('highlights every picked row, toggles with ⇧, and narrows to the row on a plain click', () => {
    const P = `${DIV} > p:nth-of-type(1)`
    const row = (selector: string) => container.querySelector<HTMLElement>(`[data-row-key="f1|${selector}"]`)!
    const picked = () => pickedSelectors(useStore.getState())
    /* picking the paragraph opens its parent's row */
    act(() => useStore.getState().pickElement({ frameId: 'f1', selector: P }))
    act(() => row(DIV).dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true })))
    expect(picked()).toEqual([P, DIV])
    expect(row(DIV).getAttribute('aria-selected')).toBe('true')
    expect(row(P).getAttribute('aria-selected')).toBe('true')
    /* a plain click on the primary row narrows too, not just one on another row */
    act(() => row(DIV).click())
    expect(picked()).toEqual([DIV])
    expect(row(P).getAttribute('aria-selected')).toBe('false')
  })
})
