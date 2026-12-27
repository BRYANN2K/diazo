import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Canvas, Frame } from '../shared/types'

vi.mock('../src/lib/api', () => ({ api: {} }))
vi.mock('../src/lib/posthog', () => ({ posthog: { capture: vi.fn() } }))

const { useStore } = await import('../src/lib/store')
const { viewOfPicked } = await import('../src/lib/rightView')

/* the element outlined in a frame is shared between the frame surface and
   the Layers rail — the store is what keeps the two views on one element */
describe('selectedElement', () => {
  beforeEach(() => {
    useStore.setState({
      selectedId: null,
      selectedIds: [],
      selectedElement: null,
      inspectorOpen: false,
    })
  })

  it('is kept while the same frame stays selected', () => {
    useStore.getState().select('a')
    useStore.getState().setSelectedElement({ frameId: 'a', selector: 'body:nth-of-type(1) > div:nth-of-type(1)' })
    useStore.getState().select('a')
    expect(useStore.getState().selectedElement?.selector).toBe('body:nth-of-type(1) > div:nth-of-type(1)')
  })

  it('is dropped when the selection moves to another frame or clears', () => {
    useStore.getState().select('a')
    useStore.getState().setSelectedElement({ frameId: 'a', selector: 'body:nth-of-type(1) > div:nth-of-type(1)' })
    useStore.getState().select('b')
    expect(useStore.getState().selectedElement).toBeNull()

    useStore.getState().setSelectedElement({ frameId: 'b', selector: '#hero' })
    useStore.getState().selectMany(['a', 'c'])
    expect(useStore.getState().selectedElement).toBeNull()

    useStore.getState().setSelectedElement({ frameId: 'c', selector: '#hero' })
    useStore.getState().select(null)
    expect(useStore.getState().selectedElement).toBeNull()
  })

  it('does not produce a new state object for a repeat of the same element', () => {
    const el = { frameId: 'a', selector: '#hero' }
    useStore.getState().setSelectedElement(el)
    const before = useStore.getState().selectedElement
    useStore.getState().setSelectedElement({ ...el })
    expect(useStore.getState().selectedElement).toBe(before)
  })
})

/* a pick is what a click on an element does — on the frame surface and on a
   Layers row alike */
describe('pickElement', () => {
  beforeEach(() => {
    useStore.setState({ selectedId: 'a', selectedIds: ['a'], selectedElement: null })
  })

  it('selects the element', () => {
    useStore.getState().pickElement({ frameId: 'a', selector: '#hero' })
    expect(useStore.getState().selectedElement).toEqual({ frameId: 'a', selector: '#hero' })
  })

  it('picking nothing (a click on empty frame space) clears the selection', () => {
    useStore.getState().pickElement({ frameId: 'a', selector: '#hero' })
    useStore.getState().pickElement(null)
    expect(useStore.getState().selectedElement).toBeNull()
  })

  it('does not produce a new state object for a repeat pick of the same element', () => {
    useStore.getState().pickElement({ frameId: 'a', selector: '#hero' })
    const before = useStore.getState()
    useStore.getState().pickElement({ frameId: 'a', selector: '#hero' })
    expect(useStore.getState()).toBe(before)
    useStore.getState().pickElement(null)
    const cleared = useStore.getState()
    useStore.getState().pickElement(null)
    expect(useStore.getState()).toBe(cleared)
  })
})

/* what is picked says what the column at the right shows */
describe('viewOfPicked', () => {
  const frame = (id: string) => ({ id }) as Frame
  const canvas = { frames: [frame('a'), frame('b')] } as Canvas
  const picks = (state: Partial<Parameters<typeof viewOfPicked>[0]>) =>
    viewOfPicked({ canvas, selectedId: null, selectedIds: [], selectedElement: null, ...state })
  const element = { frameId: 'a', selector: '#hero' }

  it('is the page when nothing is picked, or when the frame is gone', () => {
    expect(picks({})).toEqual({ of: 'page' })
    expect(picks({ selectedId: 'gone', selectedIds: ['gone'] })).toEqual({ of: 'page' })
  })

  it('is the frame, then its element', () => {
    expect(picks({ selectedId: 'a', selectedIds: ['a'] })).toEqual({ of: 'frame', frameId: 'a' })
    expect(picks({ selectedId: 'a', selectedIds: ['a'], selectedElement: element })).toEqual({
      ...{ of: 'element', frameId: 'a', selector: '#hero' },
    })
  })

  it('is how many when several frames are picked', () => {
    expect(picks({ selectedId: 'b', selectedIds: ['a', 'b'] })).toEqual({ of: 'frames', frameIds: ['a', 'b'] })
  })
})
