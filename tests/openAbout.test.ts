// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import type { MarkTarget } from '../shared/reviewInk.ts'
import type { Frame } from '../shared/types.ts'
import { aboutOf } from '../src/lib/openAbout.ts'

/* Which things of a comment get a line, from what the comment says. Where they are on the
   page, and that the line follows them, is in markWindowBrowser.test.ts. */

const frameOf = (id: string, html = '<body><p>Hi</p></body>') => ({ id, html, width: 400, height: 300 }) as Frame
const FRAMES = [
  frameOf('f1'),
  frameOf('f2'),
  frameOf('photo', '<body data-doop-canvas-element=""><img data-doop-drawing="image" src="/a.png"></body>'),
]
const bbox = { x: 0, y: 0, width: 10, height: 10 }
const target = (more: Partial<MarkTarget> = {}): MarkTarget => ({
  frameId: 'f1',
  kind: 'element',
  relation: 'encloses',
  elementId: 'a1',
  tag: 'p',
  text: 'Hi',
  bbox,
  ...more,
})
const BY_ID = { byId: '[data-doop-id="a1"]', tag: 'p', text: 'Hi' }

describe('what the open comment has a line round', () => {
  it('is each of its things, twelve at most, and says how to know one that has no id', () => {
    const second = target({ elementId: undefined, selector: 'body > p:nth-of-type(2)', text: undefined })
    expect(aboutOf({ targets: [target(), second] }, FRAMES)).toEqual({
      f1: { things: [BY_ID, { path: 'body > p:nth-of-type(2)', tag: 'p', text: '' }] },
    })
    const many = Array.from({ length: 14 }, (_, i) => target({ elementId: `a${i}` }))
    expect(aboutOf({ targets: many }, FRAMES).f1!.things).toHaveLength(12)
  })

  it('is the frame for the whole page, and for an image alone on the canvas', () => {
    const page = target({ elementId: undefined, selector: 'body', tag: 'body' })
    expect(aboutOf({ targets: [page] }, FRAMES)).toEqual({ f1: { whole: true, things: [] } })
    expect(aboutOf({ targets: [target({ frameId: 'photo', kind: 'image-region' })] }, FRAMES)).toEqual({
      photo: { whole: true, things: [] },
    })
    expect(aboutOf({ targets: [page, { ...page, frameId: 'f2' }] }, FRAMES)).toHaveProperty('f2.whole', true)
  })

  it('is the element or the frame of a comment from before it had targets', () => {
    expect(aboutOf({ frameId: 'f1', elementId: 'a1', snippet: '<p>Hi</p>' }, FRAMES)).toEqual({
      f1: { things: [{ byId: '[data-doop-id="a1"]' }] },
    })
    expect(aboutOf({ frameId: 'f1', snippet: '' }, FRAMES)).toEqual({ f1: { whole: true, things: [] } })
  })

  it('is nothing for a comment off every frame, a drawing on nothing, a thing that left or a frame that is gone', () => {
    expect(aboutOf({ snippet: '' }, FRAMES)).toEqual({})
    expect(aboutOf({ ink: { strokes: [], bbox, frameId: 'f1' }, targets: [] }, FRAMES)).toEqual({})
    expect(aboutOf({ frameId: 'f1', snippet: '<p>Hi</p>' }, FRAMES)).toEqual({})
    const lost = target({ elementId: undefined })
    expect(aboutOf({ frameId: 'f1', snippet: '<p>Hi</p>', targets: [lost] }, FRAMES).f1!.things).toEqual([])
    expect(aboutOf({ targets: [target({ frameId: 'gone' })] }, FRAMES)).toEqual({})
  })

  it('says where the first thing goes, and only for a move', () => {
    const goes = { side: 'under', selector: 'body > p:nth-of-type(3)', tag: 'p', text: 'Last', bbox } as const
    const thing = { kind: 'card' } as const
    const move = (facts: MarkTarget['facts']) => aboutOf({ targets: [target({ facts, goes })] }, FRAMES).f1!.goes
    const beside = { side: 'under', path: 'body > p:nth-of-type(3)', tag: 'p', text: 'Last' }
    expect(move({ does: 'move', thing, where: 'below', other: thing })).toEqual(beside)
    expect(move({ does: 'move', thing, where: 'bottom' })).toEqual({ ...beside, end: true })
    expect(move({ does: 'strike', thing })).toBeUndefined()
  })
})
