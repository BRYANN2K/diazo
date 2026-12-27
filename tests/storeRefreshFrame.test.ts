import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Canvas, Frame } from '../shared/types'

vi.mock('../src/lib/posthog', () => ({ posthog: { capture: vi.fn() } }))

const { useStore } = await import('../src/lib/store')

const frame = (html: string, updatedAt: number, id = 'f') => ({ id, canvasId: 'c', html, updatedAt }) as Frame
const shown = () => useStore.getState().canvas!.frames.map((f) => f.html)

beforeEach(() => {
  const canvas = { id: 'c', pages: [{ id: 'p', name: 'Page' }], frames: [frame('held', 10)] } as unknown as Canvas
  useStore.setState({ canvas })
})

describe('a frame that a reply brings', () => {
  it.each([
    ['is left out when it is older', 9, 'held'],
    ['goes in at the same version', 10, 'reply'],
    ['goes in when it is newer', 11, 'reply'],
  ])('%s', (_, updatedAt, html) => {
    useStore.getState().refreshFrame(frame('reply', updatedAt))
    expect(shown()).toEqual([html])
  })

  it('stays gone when the page no longer holds it', () => {
    useStore.getState().refreshFrame(frame('reply', 11, 'gone'))
    expect(shown()).toEqual(['held'])
  })
})
