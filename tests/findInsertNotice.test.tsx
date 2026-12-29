// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { LibraryItemSummary, LibrarySearchResult } from '../shared/library'
import type { Canvas } from '../shared/types'
import type { LibrarySnapshot } from '../src/lib/findPreviewRuntime'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/* What ⌘F says once a library item is on the page: the whole way from ↩ to the
   notice, with the answer of the sheet's iframe alone made up. */

const snapshotLibraryItem = vi.fn<() => Promise<LibrarySnapshot>>()
const searchLibraries = vi.fn<() => Promise<LibrarySearchResult>>()
vi.mock('../src/lib/posthog', () => ({ posthog: { capture: vi.fn() } }))
vi.mock('../src/lib/findSnapshot', () => ({ snapshotLibraryItem: () => snapshotLibraryItem() }))
vi.mock('../src/lib/api', () => ({
  api: {
    searchLibraries: () => searchLibraries(),
    listLibraries: async () => ({ libraries: [] }),
    updateFrame: async () => ({}),
    libraryItemUsed: async () => ({}),
  },
}))
vi.mock('../src/components/FindPreview', () => ({ FindPreview: () => null }))

const { useStore } = await import('../src/lib/store')
const { MOD_KEY } = await import('../src/lib/keys')
const { FindBar } = await import('../src/components/FindBar')
const { OTP_RESULT, summary } = await import('./libraryFindFixtures')

let root: Root
let host: HTMLDivElement

beforeEach(() => {
  const page = { id: 'p1', name: 'Page' }
  const html = '<html><body><p>x</p></body></html>'
  const frame = { id: 'login', canvasId: 'c1', pageId: 'p1', name: 'Login', html, x: 0, y: 0, width: 400, height: 300 }
  const library = { description: '', visibility: 'private', items: 1, variants: 0, index: null, rulesVersion: 1 }
  useStore.setState({
    canvas: { id: 'c1', name: 'Kit', frames: [frame], pages: [page], library } as unknown as Canvas,
    activePageId: 'p1',
    selectedId: 'login',
    selectedIds: ['login'],
    notice: null,
  })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
})

const settle = (ms: number) => act(() => new Promise<void>((done) => setTimeout(done, ms)))

/** Search, press ↩ on the first row, and read the notice. */
async function insert(item: LibraryItemSummary, found: boolean, variants: LibraryItemSummary[] = []) {
  searchLibraries.mockResolvedValue({
    ...OTP_RESULT,
    hits: [{ ...OTP_RESULT.hits[0]!, item, variants, variantCount: variants.length }],
    total: 1,
  })
  snapshotLibraryItem.mockResolvedValue({
    html: '<div><h1>Sign in</h1></div>',
    ancestors: [],
    rootClasses: [],
    rootAttrs: [],
    rules: [],
    keyframes: [],
    fontFaces: [],
    vars: [],
    inherited: [],
    found,
    scripted: false,
  })
  await act(async () => root.render(<FindBar mode="find" step={null} onClose={() => {}} />))
  const field = host.querySelector<HTMLInputElement>('input[aria-label="Find"]')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, 'login')
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await settle(200)
  await act(async () => {
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  })
  await settle(0)
  expect(useStore.getState().canvas!.frames[0]!.html).toContain(`data-doop-ref="${item.id}"`)
  return useStore.getState().notice?.text
}

/* the sheet's iframe never finds a whole frame: there is no element to look for.
   With variants it looks for the first one that matches, which may be lost */
it.each([
  ['alone', []],
  ['with a variant that is lost', [summary('tpl.login-dark', { locator: { anchor: 'tpl.login-dark' } })]],
])('says that a template that is a whole frame is on the page, %s', async (_with, variants) => {
  expect(await insert(summary('tpl.login', { locator: { whole: true } }), false, variants)).toBe(
    `Inserted tpl.login into “Login” · ${MOD_KEY}Z to undo`,
  )
})

it.each([
  ['an anchor', { anchor: 'cp.lost' }],
  ['an element', { elementId: 'lost01' }],
])('still says that the whole sheet was copied for an item lost in it, by %s', async (_by, locator) => {
  expect(await insert(summary('cp.lost', { locator }), false)).toBe(
    'cp.lost was not found in its sheet: the whole sheet was copied',
  )
})

it('says as before that an item found in its sheet is on the page', async () => {
  expect(await insert(summary('cp.here', { locator: { anchor: 'cp.here' } }), true)).toBe(
    `Inserted cp.here into “Login” · ${MOD_KEY}Z to undo`,
  )
})
