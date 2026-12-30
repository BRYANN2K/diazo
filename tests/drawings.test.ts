// @vitest-environment happy-dom
import { beforeEach, expect, it, vi } from 'vitest'
import type { InkStroke, MarkTarget } from '../shared/reviewInk'

/* What is under the ink is read from the frame at each stroke; a frame may not
   answer the last time (src/lib/drawings.ts). */

const answers = vi.hoisted(() => [] as Array<(reply: Record<string, unknown> | null) => void>)
vi.mock('../src/lib/frameBridge', async (original) => ({
  ...(await original<object>()),
  /* both frames have their document */
  hasFrameWindow: () => true,
  requestFrame: () => new Promise((resolve) => answers.push(resolve)),
}))
const { drawingOf } = await import('../src/lib/drawings')
type Drawing = ReturnType<typeof drawingOf>

const frame = (id: string, x: number) => ({ id, name: id, x, y: 0, width: 400, height: 300, updatedAt: 1 })
const page = { canvasId: 'c', pageId: 'p', frames: [frame('left', 0), frame('right', 1000)] }
const line = (x: number): InkStroke => ({
  kind: 'pen',
  points: [
    { x, y: 40 },
    { x: x + 100, y: 40 },
  ],
})
const box = { x: 0, y: 40, width: 100, height: 0 }
const drawn = (strokes: InkStroke[], before: Drawing | null) => drawingOf({ page, strokes, bbox: box, zoom: 1 }, before)
const title = {
  elements: [
    { tag: 'h1', text: 'Notes', selector: 'body > h1', box: { x: 0, y: 0, width: 300, height: 80 }, snippet: '<h1>' },
  ],
}

beforeEach(() => void answers.splice(0))

it('keeps what the stroke before found when the frame does not answer the last one', async () => {
  const first = drawn([line(10)], null)
  const both = drawn([line(10), line(20)], first)
  answers[1]!(null)
  answers[0]!(title)
  await both.read
  expect(both.about).toMatchObject({ frame: { id: 'left' }, snippet: '<h1>' })
  /* the facts of the first stroke do not know of the second */
  const [{ facts, ...target }] = first.about.targets as [MarkTarget]
  expect(facts).toEqual({ does: 'mark', thing: { kind: 'title', text: 'Notes' }, frame: 'left' })
  expect(both.about.targets).toEqual([target])
})

it('does not take what was found on another frame', async () => {
  const first = drawn([line(10)], null)
  const moved = drawn([line(1010)], first)
  answers[1]!(null)
  answers[0]!(title)
  await moved.read
  expect(moved.about).toEqual({ frame: page.frames[1], targets: [] })
})
