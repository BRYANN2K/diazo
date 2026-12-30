import { describe, expect, it } from 'vitest'
import { WINDOW_AIR, WINDOW_GAP, WINDOW_GROWTH, WINDOW_W, placeWindow } from '../src/lib/windowPlace'

const ROOM = { left: 292, top: 52, width: 860, height: 760 }
const HEIGHT = 116
const box = (x: number, y: number, width: number, height: number) => ({ x, y, width, height })
const put = (thing: ReturnType<typeof box>, more: Partial<Parameters<typeof placeWindow>[0]> = {}) =>
  placeWindow({ thing, room: ROOM, height: HEIGHT, ...more })
const clear = (thing: ReturnType<typeof box>, at: { left: number; top: number }, height = HEIGHT) =>
  at.left >= thing.x + thing.width ||
  at.left + WINDOW_W <= thing.x ||
  at.top >= thing.y + thing.height ||
  at.top + height <= thing.y

describe('where the window stands', () => {
  it('is beside, level with the thing', () => {
    expect(put(box(400, 300, 100, 80))).toEqual({ side: 'right', left: 500 + WINDOW_GAP, top: 300 })
  })

  it('is on the left when the right has no room', () => {
    expect(put(box(900, 300, 100, 80))).toEqual({ side: 'left', left: 900 - WINDOW_GAP - WINDOW_W, top: 300 })
  })

  it('is under a wide thing, and over it when it is low', () => {
    const wide = box(320, 200, 800, 100)
    expect(put(wide)).toEqual({ side: 'below', left: 320, top: 300 + WINDOW_GAP })
    const low = box(320, 640, 800, 100)
    expect(put(low)).toEqual({ side: 'above', left: 320, top: 640 - WINDOW_GAP - HEIGHT })
  })

  it('is whole between the columns and over the bar, and off the thing, wherever that is', () => {
    for (let x = 200; x < 1200; x += 45)
      for (let y = 0; y < 860; y += 45)
        for (const thing of [box(x, y, 26, 26), box(x, y, 240, 120), box(x, y, 60, 400)]) {
          const at = put(thing)
          expect(at.left).toBeGreaterThanOrEqual(ROOM.left + WINDOW_AIR)
          expect(at.left + WINDOW_W).toBeLessThanOrEqual(ROOM.left + ROOM.width - WINDOW_AIR)
          expect(at.top).toBeGreaterThanOrEqual(ROOM.top + WINDOW_AIR)
          expect(at.top + HEIGHT).toBeLessThanOrEqual(ROOM.top + ROOM.height - WINDOW_AIR)
          if (at.side !== 'over') expect([thing, at, clear(thing, at)]).toEqual([thing, at, true])
        }
  })

  it('keeps its side while it grows', () => {
    for (let y = 60; y < 780; y += 20) {
      const thing = box(320, y, 800, 60)
      const first = put(thing)
      if (first.side === 'over') continue
      const grown = put(thing, { height: HEIGHT + WINDOW_GROWTH, before: first.side })
      expect([y, grown.side]).toEqual([y, first.side])
    }
  })

  it('stays on its side for one more stroke, and changes only for want of room', () => {
    expect(put(box(700, 300, 40, 40), { before: 'left' }).side).toBe('left')
    expect(put(box(310, 300, 40, 40), { before: 'left' }).side).toBe('right')
  })

  it('takes the corner that hides the least ink when nothing is free', () => {
    const all = box(ROOM.left, ROOM.top, ROOM.width, ROOM.height)
    const corner = { x: 1100, y: 80 }
    const at = put(all, { ink: [corner] })
    expect(at.side).toBe('over')
    expect(clear(box(corner.x, corner.y, 1, 1), at)).toBe(true)
  })
})
