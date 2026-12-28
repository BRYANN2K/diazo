// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { InkGround, InkPoint, InkStroke } from '../shared/reviewInk'

/* What a stroke lies on (src/lib/inkGround.ts), with frames that answer what each
   test says; tests/inkLookBrowser.test.ts asks real ones. */

const paints = vi.hoisted(() => new Map<string, unknown>())
vi.mock('../src/lib/frameBridge', async (original) => ({
  ...(await original<object>()),
  requestFrame: async (id: string) => (paints.has(id) ? { ground: paints.get(id) } : null),
}))
const { strokeBackdrop, strokeGround } = await import('../src/lib/inkGround')

const at = (id: string, x: number) => ({ id, x, y: 0, width: 100, height: 100 })
const FRAMES = [at('one', 0), at('two', 200), at('three', 400)]
const line = (...points: InkPoint[]): InkStroke => ({ kind: points.length > 2 ? 'pen' : 'arrow', points })
const across = (from: number, to: number) => line({ x: from, y: 50 }, { x: to, y: 50 })
const own = (frameId: string, ground?: InkGround) => ({ frameId, ground: Promise.resolve(ground) })

beforeEach(() => paints.clear())

describe('the ground of a whole stroke', () => {
  it('is the one behind its first thing while it stays on its frame', async () => {
    for (const ground of ['light', 'dark', 'page', undefined] as const)
      expect(await strokeGround(across(10, 90), FRAMES, own('one', ground))).toBe(ground)
  })

  it('is the page off every frame, or when it is light and crosses the page', async () => {
    expect(await strokeGround(across(120, 180), FRAMES, null)).toBe('page')
    expect(await strokeGround(across(180, 250), FRAMES, own('two', 'light'))).toBe('page')
    paints.set('two', '#ffffff')
    expect(await strokeGround(across(50, 250), FRAMES, own('one', 'light'))).toBe('page')
  })

  it('is plain as soon as one of the frames it meets is dark or does not answer', async () => {
    paints.set('two', '#101014')
    expect(await strokeGround(across(50, 250), FRAMES, own('one', 'light'))).toBe('dark')
    expect(await strokeGround(across(50, 450), FRAMES, own('one', 'light'))).toBe('dark')
    expect(await strokeGround(across(450, 390), FRAMES, own('three', undefined))).toBeUndefined()
    paints.delete('two')
    expect(await strokeGround(across(50, 250), FRAMES, own('one', 'light'))).toBeUndefined()
  })

  it('takes no other word from a frame than a colour', async () => {
    for (const word of ['light', 'page', 'white', '#fff', 'url(x)', 1, null]) {
      paints.set('two', word)
      expect(await strokeGround(across(50, 250), FRAMES, own('one', 'light')), String(word)).toBeUndefined()
    }
  })
})

describe('what is behind the first thing under a stroke', () => {
  const card = { x: 20, y: 20, width: 60, height: 60 }
  const thing = (tag: string, box = card) => ({
    parent: -1,
    tag,
    text: 'Start',
    selector: tag,
    box,
    ground: '#ffffff',
    backdrop: '#101014',
  })
  const loop = line({ x: 15, y: 15 }, { x: 85, y: 15 }, { x: 85, y: 85 }, { x: 15, y: 85 }, { x: 15, y: 16 })

  it('is the thing itself under a line over its words, and what is behind it under a loop round it', () => {
    expect(
      strokeBackdrop(line({ x: 25, y: 50 }, { x: 50, y: 50 }, { x: 75, y: 50 }), [thing('button')], '#000000'),
    ).toBe('#ffffff')
    expect(strokeBackdrop(loop, [thing('button')], '#000000')).toBe('#101014')
    /* an arrow comes from beside what it points at */
    expect(strokeBackdrop(line({ x: 0, y: 0 }, { x: 24, y: 24 }), [thing('button')], '#000000')).toBe('#101014')
  })

  it('is what the frame paints when nothing is under it, and is not known on a picture', () => {
    expect(strokeBackdrop(loop, [], '#eeeeee')).toBe('#eeeeee')
    const words = line({ x: 25, y: 50 }, { x: 50, y: 50 }, { x: 75, y: 50 })
    expect(
      strokeBackdrop(words, [thing('img', { x: 0, y: 0, width: 100, height: 100 }), thing('h1')], '#ffffff'),
    ).toBeNull()
    expect(strokeBackdrop(loop, [thing('img')], '#ffffff')).toBe('#101014')
  })
})
