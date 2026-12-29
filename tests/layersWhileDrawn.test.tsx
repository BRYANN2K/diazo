// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { Canvas, Frame } from '../shared/types'

const updateFrame = vi.fn((_id: string, _patch: { html?: string }) => Promise.resolve())
vi.mock('../src/lib/api', () => ({
  api: { updateFrame: (id: string, patch: { html?: string }) => updateFrame(id, patch) },
  errorMessage: (_err: unknown, fallback: string) => fallback,
}))
vi.mock('../src/lib/posthog', () => ({ posthog: { capture: vi.fn() } }))
vi.mock('../src/lib/auth', () => ({ authClient: { useSession: () => ({ data: null }) } }))
/* each row of a layer draws its menu: what the menus were given says which rows were drawn */
const menus = vi.fn((_menu: { frame: Frame; selector: string | null }) => null)
vi.mock('../src/components/ElementContextMenu', () => ({ ElementContextMenu: menus }))

const { useStore } = await import('../src/lib/store')
const { LayersPanel } = await import('../src/components/LayersPanel')
const { TooltipProvider } = await import('../src/components/ui/tooltip')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const page = (words: string[]) =>
  `<!doctype html>\n<html><head></head><body>${words.map((word) => `<p>${word}</p>`).join('')}</body></html>`
const WORDS = Array.from({ length: 40 }, (_, i) => `Word ${i + 1}`)
const nth = (n: number) => `body:nth-of-type(1) > p:nth-of-type(${n})`

let container: HTMLDivElement
let root: Root
const row = (n: number) => container.querySelector<HTMLElement>(`[data-row-key="f1|${nth(n)}"]`)!
/** What an agent does: the same frame, with other HTML. */
const draw = (words: string[], more: Partial<Frame> = {}) =>
  act(() => useStore.getState().patchFrameLocal('f1', { html: page(words), ...more }))
/** The rows drawn since the last look, by their place in the frame. */
function drawnRows(): number[] {
  const drawn = menus.mock.calls.map(([menu]) => Number(/(\d+)\)$/.exec(menu.selector!)![1]))
  menus.mockClear()
  return [...new Set(drawn)].sort((a, b) => a - b)
}
const press = (n: number, name: string) =>
  act(() => row(n).querySelector<HTMLElement>(`button[aria-label="${name}"]`)!.click())
const savedHtml = () => updateFrame.mock.calls.at(-1)?.[1].html

describe('Layers while an agent draws a frame that is open', () => {
  beforeEach(() => {
    updateFrame.mockClear()
    const frame: Frame = {
      id: 'f1',
      canvasId: 'c1',
      name: 'Report',
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      html: page(WORDS),
      createdAt: 0,
      updatedAt: 0,
      updatedBy: 'me',
    }
    useStore.getState().setCanvas({ id: 'c1', name: 'Canvas', frames: [frame] } as Canvas)
    useStore.setState({ selectedId: 'f1', selectedIds: ['f1'], selectedElement: null, presences: {} })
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
    menus.mockClear()
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  it('draws the new rows and none of those that did not change', () => {
    draw([...WORDS, 'New'])
    expect(drawnRows()).toEqual([41])
    expect(row(41).textContent).toContain('New')
  })

  it('draws no row when somebody comes, or goes to another frame', () => {
    const robin = { clientId: 'agent:Robin', name: 'Robin', color: '#10cbff', kind: 'agent' as const }
    act(() => useStore.setState({ presences: { 'agent:Robin': { ...robin, activeFrameId: 'f1' } } }))
    expect(drawnRows()).toEqual([])
  })

  it('draws a row again when what it shows changed', () => {
    draw(WORDS.map((word, i) => (i === 4 ? 'Other' : word)))
    expect(drawnRows()).toEqual([5])
    expect(row(5).textContent).toContain('Other')
    act(() => useStore.getState().pickElement({ frameId: 'f1', selector: nth(3) }))
    expect(drawnRows()).toEqual([3])
    expect(row(3).getAttribute('aria-selected')).toBe('true')
    /* the lock of the frame says whether a layer can be renamed */
    draw(WORDS, { locked: true })
    expect(drawnRows()).toHaveLength(40)
  })

  it.each(['Hide', 'Lock'])('%s, from a row that was not drawn again, keeps what was drawn since', (name) => {
    draw([...WORDS, 'New'])
    press(2, name)
    expect(savedHtml()).toContain('New')
    expect(savedHtml()).toMatch(name === 'Hide' ? /data-doop-hidden/ : /data-doop-locked/)
  })

  it('drops a layer that was not drawn again without losing what was drawn since', () => {
    draw([...WORDS, 'New'])
    const target = row(4)
    document.elementFromPoint = () => target
    target.getBoundingClientRect = () => ({ top: 0, height: 28 }) as DOMRect
    act(() => {
      row(1).dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: 0, clientY: 0 }))
    })
    act(() => {
      window.dispatchEvent(new PointerEvent('pointermove', { clientX: 10, clientY: 26 }))
      window.dispatchEvent(new PointerEvent('pointerup', { clientX: 10, clientY: 26 }))
    })
    expect(savedHtml()).toContain('New')
    expect(savedHtml()!.indexOf('Word 4<')).toBeLessThan(savedHtml()!.indexOf('Word 1<'))
  })

  it('gives the menu of such a row the frame as it is now', () => {
    draw([...WORDS, 'New'])
    menus.mockClear()
    act(() => {
      row(2).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 }))
    })
    const given = () => menus.mock.calls.filter(([menu]) => menu.selector === nth(2)).at(-1)![0].frame.html
    expect(given()).toContain('New')
    draw([...WORDS, 'New', 'Newer'])
    expect(given()).toContain('Newer')
  })
})
