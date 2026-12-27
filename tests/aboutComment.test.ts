// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import type { Canvas, ElementComment, Frame } from '../shared/types'
import { saidByColour, wordsOf } from '../src/lib/aboutComment'
import { translateIn, type Translate } from '../src/lib/i18n'

/* What one reads for a comment, in its pin, its tip and the list (src/lib/aboutComment.ts). */

const t: Translate = (key, ...vars) => translateIn('en', key, vars[0])
const frame = {
  ...{ id: 'f', canvasId: 'c', name: 'Hero', x: 0, y: 0, width: 400, height: 300, createdAt: 0, updatedAt: 0 },
  updatedBy: 'Ann',
  html: '<h1 data-doop-id="title">Notes that write themselves</h1>',
} satisfies Frame
const canvas: Canvas = {
  id: 'c',
  name: 'C',
  frames: [frame],
  pages: [{ id: 'p', name: 'First' }],
  createdAt: 0,
  updatedAt: 0,
}
const box = { x: 0, y: 0, width: 9, height: 9 }
const comment = (more: Partial<ElementComment>): ElementComment => ({
  ...{ id: 'a', canvasId: 'c', from: 'Ann', text: '', snippet: '', at: 1 },
  ...more,
})

describe('the words of a comment', () => {
  it('are its own when it has some, else the thing it is about', () => {
    const ink = { strokes: [], bbox: box, frameId: 'f' }
    const targets = [
      {
        kind: 'element' as const,
        elementId: 'title',
        relation: 'crosses' as const,
        tag: 'h1',
        frameId: 'f',
        bbox: box,
      },
    ]
    expect(wordsOf(canvas, comment({ text: 'Too long', ink, targets }), t)).toBe('Too long')
    expect(wordsOf(canvas, comment({ ink, targets }), t)).toBe('Notes that write themselves')
    expect(wordsOf(canvas, comment({ pageId: 'p', ink: { strokes: [], bbox: box } }), t)).toBe('Drawing')
  })

  it('start with what the colour of an old mark said, when it was not to fix', () => {
    const mark = (intent: 'fix' | 'keep' | 'idea') =>
      saidByColour(comment({ reviewId: 'r', intent, ink: { strokes: [], bbox: box, color: 'red' } }), t)
    expect([mark('fix'), mark('keep'), mark('idea')]).toEqual([undefined, 'Keep', 'Idea'])
    expect(saidByColour(comment({ ink: { strokes: [], bbox: box } }), t)).toBeUndefined()
  })
})
