import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../src/lib/api', () => ({ api: {} }))
vi.mock('../src/lib/posthog', () => ({ posthog: { capture: vi.fn() } }))

const { useStore } = await import('../src/lib/store')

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

/* the settings of the page are asked for, and end with the next pick or with none */
describe('showPageSettings', () => {
  const shown = () => useStore.getState().pagePanelOpen
  beforeEach(() => useStore.setState({ selectedId: 'a', selectedIds: ['a'], selectedElement: null }))

  it('lets go of what is picked', () => {
    useStore.getState().pickElement({ frameId: 'a', selector: '#hero' })
    useStore.getState().showPageSettings()
    expect(useStore.getState()).toMatchObject({ selectedIds: [], selectedElement: null, pagePanelOpen: true })
  })

  it.each([
    ['nothing', () => useStore.getState().select(null)],
    ['a frame', () => useStore.getState().select('b')],
    ['one more frame', () => useStore.getState().toggleSelect('b')],
    ['several frames', () => useStore.getState().selectMany(['a', 'b'])],
  ])('ends when one picks %s, and does not come back', (_what, pick) => {
    useStore.getState().showPageSettings()
    pick()
    expect(shown()).toBe(false)
    useStore.getState().select(null)
    expect(shown()).toBe(false)
  })
})
