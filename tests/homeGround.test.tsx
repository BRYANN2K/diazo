// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { setPromptBoxHidden } from '../src/lib/homePreferences'
import { Home } from '../src/pages/Home'

/**
 * Home's jellyfish field lies under the whole top of the page. The controls of
 * the header and of the list are bare text, so the box that holds each of them
 * hides the field (docs/design/interface.md, rule 1).
 */

vi.mock('../src/App', () => ({ navigate: vi.fn() }))
vi.mock('../src/components/AppRail', () => ({ AppRail: () => null, LIVE_WINDOW: 0, railLayout: () => ({}) }))
vi.mock('../src/components/HomeHero', () => ({ HomeHero: () => <p>Composer</p> }))
vi.mock('../src/components/abyss/AsciiJellyfish', () => ({ AsciiJellyfish: () => <i data-field="" /> }))
vi.mock('../src/hooks/use-user-events', () => ({ useUserEvents: vi.fn() }))
vi.mock('../src/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/lib/api')>()
  return {
    ...actual,
    api: {
      ...actual.api,
      listCanvases: () => Promise.resolve([]),
      listWorkspaces: () => Promise.resolve({ workspaces: [] }),
    },
  }
})

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLDivElement
let root: Root

beforeEach(async () => {
  setPromptBoxHidden(false)
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => root.render(<Home />))
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
})

it('paints the header and the list over the jellyfish field', () => {
  const main = container.querySelector('[data-slot=dash-main]')!
  expect(main.querySelector('[data-field]')).not.toBeNull()
  const holders = [...main.querySelectorAll('button')].map((button) => {
    let box: Element = button
    while (box.parentElement && box.parentElement !== main) box = box.parentElement
    return box
  })
  const boxes = [...new Set(holders)]
  expect(boxes).toHaveLength(2)
  for (const box of boxes) expect(box.classList).toContain('bg-ground')
})
