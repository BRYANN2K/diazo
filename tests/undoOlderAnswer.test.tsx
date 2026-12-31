// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ComponentDef } from '../shared/components'
import type { Canvas, Frame } from '../shared/types'

/* An answer that is older than what the page holds adds no undo step: ⌘Z
   would write the older design over somebody else's. */

const api = vi.hoisted(() => ({
  changeInstances: vi.fn(),
  frameVersion: vi.fn(),
  frameVersions: vi.fn(),
  insertInstance: vi.fn(),
  restoreFrameVersion: vi.fn(),
  updateFrame: vi.fn(() => Promise.resolve({})),
}))
vi.mock('../src/lib/posthog', () => ({ posthog: { capture: vi.fn() } }))
vi.mock('../src/lib/auth', () => ({ authClient: { useSession: () => ({ data: null }) } }))
vi.mock('../src/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/api')>()),
  api,
}))
const { useStore } = await import('../src/lib/store')
const { clearHistory, undo } = await import('../src/lib/history')
const { changeInstance, placeComponent } = await import('../src/lib/components')
const { FrameHistoryModal } = await import('../src/components/FrameHistoryModal')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const hero = (html: string, updatedAt: number) =>
  ({ id: 'Hero', canvasId: 'c', name: 'Hero', html, width: 100, height: 100, updatedAt }) as Frame
const before = hero('<p>Agent</p>', 9)
const answer = hero('<p>Answer</p>', 10)
const theirs = hero('<p>Answer</p><p>Ben</p>', 11)

async function restore() {
  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  await act(async () => root.render(<FrameHistoryModal frame={before} onClose={() => {}} />))
  const press = (label: string) =>
    act(async () =>
      [...document.querySelectorAll('button')].find((el) => el.textContent!.trim().startsWith(label))!.click(),
    )
  await press('v1')
  await press('Restore')
  await act(async () => root.unmount())
}

/* each door, and the call whose answer it waits for */
const doors: [string, ReturnType<typeof vi.fn>, () => unknown, () => Promise<unknown>][] = [
  [
    'an instance is changed',
    api.changeInstances,
    () => ({ frame: answer, missing: [] }),
    () => changeInstance(before, { instanceId: 'i' }),
  ],
  [
    'a component is placed',
    api.insertInstance,
    () => ({ frame: answer }),
    () => placeComponent({ id: 'k', name: 'Card' } as ComponentDef),
  ],
  [
    'a version is restored',
    api.restoreFrameVersion,
    () => ({ frame: answer, replaced: { html: before.html, width: 100, height: 100 } }),
    restore,
  ],
]

beforeEach(() => {
  vi.clearAllMocks()
  clearHistory()
  const version = { id: 'v', html: answer.html, width: 100, height: 100, htmlBytes: 1, savedAt: 1, savedBy: 'Ann' }
  api.frameVersions.mockResolvedValue([version])
  api.frameVersion.mockResolvedValue(version)
  const canvas = { id: 'c', name: 'Test', pages: [{ id: 'p', name: 'Page' }], frames: [before] }
  useStore.setState({ canvas: canvas as unknown as Canvas, selectedId: 'Hero', selectedElement: null })
})

describe.each(doors)('when %s', (_, call, reply, open) => {
  it('undo has no step after somebody else changed the frame', async () => {
    call.mockImplementation(async () => {
      useStore.getState().upsertFrame(theirs)
      return reply()
    })
    await open()
    await undo()
    expect(call).toHaveBeenCalledOnce()
    expect(api.updateFrame).not.toHaveBeenCalled()
    expect(useStore.getState().canvas!.frames).toEqual([theirs])
  })

  it('undo has its step when the page took the answer', async () => {
    call.mockImplementation(async () => reply())
    await open()
    await undo()
    expect(api.updateFrame).toHaveBeenCalledWith('Hero', { html: before.html })
  })
})
