// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Canvas } from '../shared/types'
import { EditorBar } from '../src/components/editor/EditorBar'
import { useStore } from '../src/lib/store'
import { toolForKey } from '../src/lib/tools'

/* Who has Mark in the bar, on a computer and on a phone, and whose keys take it. With the
   real pointer and server: tests/onePenBrowser.test.ts. */

vi.mock('../src/lib/posthog', () => ({ posthog: { capture: vi.fn() } }))
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const noop = () => {}
let container: HTMLElement

beforeEach(() => {
  container = document.body.appendChild(document.createElement('div'))
})
afterEach(() => {
  container.remove()
  useStore.setState({ canvas: null, tool: 'select' })
  vi.unstubAllGlobals()
})

async function toolsOf(role: Canvas['role'], guest: boolean, width: number) {
  vi.stubGlobal('innerWidth', width)
  vi.stubGlobal('matchMedia', () => ({ matches: width <= 900, addEventListener: noop, removeEventListener: noop }))
  const canvas = { id: 'c', name: 'C', frames: [], role, createdAt: 0, updatedAt: 0 } as unknown as Canvas
  useStore.setState({ canvas, tool: 'select' })
  const root = createRoot(container)
  const menu = { onOpenView: noop, onCopyId: noop, onCopyLink: noop }
  await act(async () => root.render(<EditorBar canvasId="c" guest={guest} onAsk={noop} menu={menu} />))
  const tools = [...container.querySelectorAll<HTMLElement>('[data-tool]')].map((el) => el.dataset.tool)
  await act(async () => root.unmount())
  return tools
}

it.each([
  ['an editor', 'edit', false, true],
  ['a commenter', 'comment', false, true],
  ['a viewer', 'view', false, false],
  ['a guest', 'view', true, false],
] as const)('is right for %s: in the bar at both widths, and with M and C', async (_who, role, guest, hasMark) => {
  for (const width of [1440, 390]) {
    const tools = await toolsOf(role, guest, width)
    expect(tools).toContain('select')
    expect(tools.includes('mark'), `${width}px`).toBe(hasMark)
    expect(tools).not.toContain('comment')
    for (const key of ['m', 'c']) {
      useStore.setState({ tool: 'select' })
      useStore.getState().setTool(toolForKey(key)!)
      expect(useStore.getState().tool, key).toBe(hasMark ? 'mark' : 'select')
    }
  }
})
