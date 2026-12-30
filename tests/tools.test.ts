import { describe, expect, it } from 'vitest'
import { TOOLS, markPress, resolvePointerAction, toolForKey, type PointerContext } from '../src/lib/tools'

/**
 * The bottom toolbar's tools decide what a pointer-down means. Select is the
 * canvas as it always was; Hand pans wherever the press lands; Mark has every
 * press, and how far it goes says whether it was a click, a stroke or a dot.
 * The space bar is a temporary Hand in every tool.
 */

const mouse = (over: Partial<PointerContext>): PointerContext => ({
  tool: 'select',
  target: 'background',
  button: 0,
  pointerType: 'mouse',
  spaceHeld: false,
  ...over,
})

describe('resolvePointerAction', () => {
  it('Select: marquee on the background, drag on a frame', () => {
    expect(resolvePointerAction(mouse({ target: 'background' }))).toBe('marquee')
    expect(resolvePointerAction(mouse({ target: 'frame' }))).toBe('frame-drag')
  })

  it('Hand: pans wherever the press lands, frames included', () => {
    expect(resolvePointerAction(mouse({ tool: 'hand', target: 'background' }))).toBe('pan')
    expect(resolvePointerAction(mouse({ tool: 'hand', target: 'frame' }))).toBe('pan')
  })

  it('Zoom: zooms wherever the press lands, frames included', () => {
    expect(resolvePointerAction(mouse({ tool: 'zoom', target: 'background' }))).toBe('zoom')
    expect(resolvePointerAction(mouse({ tool: 'zoom', target: 'frame' }))).toBe('zoom')
    expect(resolvePointerAction(mouse({ tool: 'zoom', target: 'background', pointerType: 'touch' }))).toBe('zoom')
  })

  it('Mark: has the press wherever it lands, of a mouse, a pen and a finger', () => {
    for (const target of ['frame', 'background'] as const)
      for (const pointerType of ['mouse', 'pen', 'touch'])
        expect(resolvePointerAction(mouse({ tool: 'mark', target, pointerType }))).toBe('mark')
  })

  it('space held is a temporary Hand in every tool', () => {
    for (const { id: tool } of TOOLS) {
      expect(resolvePointerAction(mouse({ tool, target: 'frame', spaceHeld: true }))).toBe('pan')
      expect(resolvePointerAction(mouse({ tool, target: 'background', spaceHeld: true }))).toBe('pan')
    }
  })

  it('the middle button pans in every tool; other buttons are not ours', () => {
    for (const { id: tool } of TOOLS) {
      expect(resolvePointerAction(mouse({ tool, target: 'frame', button: 1 }))).toBe('pan')
      expect(resolvePointerAction(mouse({ tool, target: 'frame', button: 2 }))).toBe('none')
    }
  })

  it('a finger on the background pans (phones have no space bar), on a frame it drags', () => {
    expect(resolvePointerAction(mouse({ pointerType: 'touch', target: 'background' }))).toBe('pan')
    expect(resolvePointerAction(mouse({ pointerType: 'touch', target: 'frame' }))).toBe('frame-drag')
  })

  it('drawing tools draw on both frames and background, including touch and pen', () => {
    for (const tool of ['rectangle', 'circle', 'path', 'text', 'frame'] as const) {
      for (const pointerType of ['mouse', 'touch', 'pen']) {
        expect(resolvePointerAction(mouse({ tool, pointerType, target: 'background' }))).toBe('draw')
        expect(resolvePointerAction(mouse({ tool, pointerType, target: 'frame' }))).toBe('draw')
      }
    }
  })
})

describe('markPress', () => {
  const press = (reach: number, pointerType = 'mouse', joins = false) => markPress({ reach, pointerType, joins })

  it('is a click under 4px, and a stroke from there, for a mouse and a pen', () => {
    for (const pointerType of ['mouse', 'pen'])
      expect([0, 3.9, 4, 200].map((reach) => press(reach, pointerType))).toEqual(['click', 'click', 'stroke', 'stroke'])
  })

  it('gives a finger 8px', () => {
    expect([0, 4, 7.9, 8].map((reach) => press(reach, 'touch'))).toEqual(['click', 'click', 'click', 'stroke'])
  })

  it('is a dot of the drawing that a stroke would join there', () => {
    expect([0, 3.9, 4].map((reach) => press(reach, 'mouse', true))).toEqual(['dot', 'dot', 'stroke'])
    expect([7.9, 8].map((reach) => press(reach, 'touch', true))).toEqual(['dot', 'stroke'])
  })

  it('is a dot of a sketch just after a stroke, then nothing in its box and a click beside it', () => {
    const on = (reach: number, isJustDrawn: boolean, isInBox: boolean) =>
      markPress({ reach, pointerType: 'mouse', joins: true, sketch: { isJustDrawn, isInBox } })
    expect([on(0, true, true), on(3.9, true, false)]).toEqual(['dot', 'dot'])
    expect([on(3.9, false, true), on(3.9, false, false)]).toEqual(['nothing', 'click'])
    expect([on(4, false, true), on(4, false, false)]).toEqual(['stroke', 'stroke'])
  })
})

describe('toolForKey', () => {
  it('maps V / H / Z to their tools, either case, and M and C both to Mark', () => {
    expect(toolForKey('v')).toBe('select')
    expect(toolForKey('H')).toBe('hand')
    expect(['m', 'M', 'c', 'C'].map(toolForKey)).toEqual(['mark', 'mark', 'mark', 'mark'])
    expect(toolForKey('z')).toBe('zoom')
  })

  it('knows nothing about other keys', () => {
    expect(toolForKey('q')).toBeNull()
    expect(toolForKey('Escape')).toBeNull()
  })

  it('maps the drawing shortcuts without conflicts', () => {
    expect(['f', 'R', 'o', 'P', 't'].map(toolForKey)).toEqual(['frame', 'rectangle', 'circle', 'path', 'text'])
    const keys = TOOLS.flatMap((t) => t.keys)
    expect(new Set(keys).size).toBe(keys.length)
  })
})
