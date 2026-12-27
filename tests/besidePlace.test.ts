import { describe, expect, it } from 'vitest'
import {
  BESIDE_AIR,
  BESIDE_SPARE,
  besidePlace,
  besideWidth,
  boxRound,
  type BesideRoom,
  type BesideSide,
  type Box,
} from '../src/lib/besidePlace'

/* Where the line beside what is picked stands, one rule at a time. In the real page:
   tests/askBesideBrowser.test.ts. */

const LINE = 80
/* both columns open at 1440 by 900, the heads over them */
const room: BesideRoom = {
  view: { left: 292, top: 0, right: 1120, bottom: 840 },
  heads: [
    { left: 0, top: 0, right: 292, bottom: 48 },
    { left: 1120, top: 0, right: 1440, bottom: 48 },
  ],
  middle: 706,
}
/* the same with both closed: the heads lie on the canvas */
const closed: BesideRoom = { ...room, view: { ...room.view, left: 0, right: 1440 }, middle: 720 }
const box = (left: number, top: number, width: number, height: number): Box => ({
  left,
  top,
  right: left + width,
  bottom: top + height,
})
const side = (thing: Box, was: BesideSide | null = null) => besidePlace(thing, LINE, room, was).side

describe('its width', () => {
  it('is 440px, or the room between the columns with 12px of air on each side', () => {
    expect(besideWidth(room)).toBe(440)
    expect(besideWidth({ ...room, view: { ...room.view, right: 292 + 320 } })).toBe(320 - 24)
  })
})

describe('its side', () => {
  it('is under the thing, on its left edge', () => {
    expect(besidePlace(box(400, 200, 100, 100), LINE, room)).toEqual({ side: 'under', left: 400, top: 312 })
  })

  it('is above when there is no room under', () => {
    /* 840 - 12 - 80 - 12: the lowest edge that leaves room */
    expect(side(box(400, 600, 100, 136))).toBe('under')
    expect(besidePlace(box(400, 600, 100, 137), LINE, room)).toEqual({ side: 'above', left: 400, top: 508 })
  })

  it.each([
    ['nothing is picked', null],
    ['there is room for neither', box(400, 60, 100, 760)],
    ['the thing is larger than the view', box(-500, -500, 4000, 4000)],
    ['the thing is out of view under it', box(400, 900, 100, 100)],
    ['the thing is behind a column', box(20, 300, 200, 100)],
    ['the thing is off to the side', box(1500, 300, 200, 100)],
  ])('is just above the bar, in its middle, when %s', (_, thing) => {
    expect(besidePlace(thing, LINE, room)).toEqual({ side: 'bar', left: 706 - 220, top: 840 - 12 - LINE })
  })

  it('stays between the columns', () => {
    expect(besidePlace(box(200, 200, 200, 50), LINE, room).left).toBe(292 + BESIDE_AIR)
    expect(besidePlace(box(1000, 200, 100, 50), LINE, room).left).toBe(1120 - BESIDE_AIR - 440)
  })

  it('goes under a head that lies on the canvas, and beside it where there is none', () => {
    const low = (left: number) => box(left, 130, 300, 640)
    /* 130 - 12 - 80 = 38: in the way of a head, and free in the middle */
    expect(besidePlace(low(10), LINE, closed).side).toBe('bar')
    expect(besidePlace(low(400), LINE, closed)).toMatchObject({ side: 'above', top: 38 })
  })

  it('stands beside a thing with no thickness', () => {
    expect(besidePlace(box(400, 200, 100, 0), LINE, room)).toMatchObject({ side: 'under', top: 212 })
  })
})

describe('at a limit', () => {
  it('keeps its side while it fits, and goes back to a better one with room to spare', () => {
    const limit = 840 - 12 - LINE - 12
    const at = (bottom: number, was: BesideSide) => side(box(400, bottom - 100, 100, 100), was)
    expect(at(limit, 'under')).toBe('under')
    expect(at(limit + 1, 'under')).toBe('above')
    expect(at(limit, 'above')).toBe('above')
    expect(at(limit - BESIDE_SPARE + 1, 'above')).toBe('above')
    expect(at(limit - BESIDE_SPARE, 'above')).toBe('under')
  })

  it('changes side once when a thing is moved over it pixel by pixel, and trembles', () => {
    let was: BesideSide | null = null
    const seen: BesideSide[] = []
    for (let step = 0; step < 200; step++) {
      const shake = step % 2 ? 3 : -3
      was = side(box(400, 560 + step + shake, 100, 100), was)
      if (seen.at(-1) !== was) seen.push(was)
    }
    expect(seen).toEqual(['under', 'above'])
  })

  it('leaves the bar once enough of the thing is in view', () => {
    const showing = (px: number) => box(400, px - 100, 100, 100)
    expect(side(showing(10), 'bar')).toBe('bar')
    expect(side(showing(10), 'under')).toBe('under')
    expect(side(showing(BESIDE_SPARE), 'bar')).toBe('under')
  })
})

describe('wherever the thing is', () => {
  it('is whole, between the columns, and covers neither the thing nor a head, but at the bar', () => {
    const hits = (a: Box, b: Box) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
    for (const where of [room, closed])
      for (let left = -300; left < 1500; left += 90)
        for (let top = -300; top < 900; top += 70)
          for (const size of [10, 120, 420, 900]) {
            const thing = box(left, top, size, size)
            const at = besidePlace(thing, LINE, where)
            const line = box(at.left, at.top, besideWidth(where), LINE)
            expect(line.left).toBeGreaterThanOrEqual(where.view.left + BESIDE_AIR)
            expect(line.right).toBeLessThanOrEqual(where.view.right - BESIDE_AIR)
            expect(line.top).toBeGreaterThanOrEqual(where.view.top + BESIDE_AIR)
            expect(line.bottom).toBeLessThanOrEqual(where.view.bottom - BESIDE_AIR)
            expect(where.heads.some((head) => hits(line, head))).toBe(false)
            if (at.side !== 'bar') expect(hits(line, thing)).toBe(false)
          }
  })
})

it('takes the upright box round every corner', () => {
  expect(boxRound([])).toBeNull()
  expect(
    boxRound([
      { x: 5, y: 9 },
      { x: -2, y: 4 },
      { x: 3, y: 12 },
    ]),
  ).toEqual({ left: -2, top: 4, right: 5, bottom: 12 })
})
