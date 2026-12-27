import { describe, expect, it } from 'vitest'
import {
  BESIDE_AIR,
  BESIDE_SPARE,
  besidePlace,
  besideWidth,
  boxRound,
  listBesideSide,
  listPlace,
  menuSide,
  type BesideRoom,
  type BesideSide,
  type Box,
  type MenuSide,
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
    expect(besideWidth(room.view)).toBe(440)
    expect(besideWidth({ ...room.view, right: 292 + 320 })).toBe(320 - 24)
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
            const line = box(at.left, at.top, besideWidth(where.view), LINE)
            expect(line.left).toBeGreaterThanOrEqual(where.view.left + BESIDE_AIR)
            expect(line.right).toBeLessThanOrEqual(where.view.right - BESIDE_AIR)
            expect(line.top).toBeGreaterThanOrEqual(where.view.top + BESIDE_AIR)
            expect(line.bottom).toBeLessThanOrEqual(where.view.bottom - BESIDE_AIR)
            expect(where.heads.some((head) => hits(line, head))).toBe(false)
            if (at.side !== 'bar') expect(hits(line, thing)).toBe(false)
          }
  })
})

describe('over what stands above the bar', () => {
  /* a card and the chip of a review, on the middle of the bar */
  const stack = [box(560, 730, 290, 48), box(640, 790, 130, 32)]
  const withStack = { ...room, stack }

  it('it goes above the thing, or takes its place on the bar, and never lies on them', () => {
    const low = box(500, 600, 300, 100)
    expect(besidePlace(low, LINE, room).side).toBe('under')
    expect(besidePlace(low, LINE, withStack)).toMatchObject({ side: 'above', top: 508 })
    /* no room above either: they go up over it */
    expect(besidePlace(box(500, 60, 300, 640), LINE, withStack).side).toBe('bar')
    /* above a thing that is lower than they are is no place either */
    expect(besidePlace(box(500, 800, 300, 30), LINE, withStack).side).toBe('bar')
  })

  it('it stays under a thing that is beside them', () => {
    const narrow = { ...room, stack: [box(900, 730, 200, 48)] }
    expect(besidePlace(box(310, 600, 100, 100), LINE, narrow).side).toBe('under')
    /* 12px of air between the two */
    expect(besidePlace(box(310, 600, 100, 100), LINE, { ...room, stack: [box(755, 730, 200, 48)] }).side).toBe('above')
  })
})

describe('the list of the line', () => {
  const under = { side: 'under', left: 400, top: 200 } as const
  const above = { side: 'above', left: 400, top: 600 } as const

  it('is on the side away from the thing', () => {
    expect(listPlace(under, LINE, 288, room)).toEqual({ side: 'below', height: 288 })
    expect(listPlace(above, LINE, 288, room)).toEqual({ side: 'above', height: 288 })
    expect(listPlace({ side: 'bar', left: 486, top: 748 }, LINE, 288, room)).toEqual({ side: 'above', height: 288 })
  })

  it('is on the other when there is no room, and as tall as its rows', () => {
    /* 828 - (600 + 80 + 6) = 142 under it */
    expect(listPlace({ ...under, top: 600 }, LINE, 288, room)).toEqual({ side: 'above', height: 288 })
    expect(listPlace({ ...under, top: 600 }, LINE, 142, room)).toEqual({ side: 'below', height: 142 })
    expect(listPlace({ ...above, top: 200 }, LINE, 288, room)).toEqual({ side: 'below', height: 288 })
  })

  it('has the larger one and scrolls when neither has room, under the heads', () => {
    const short = { ...closed, view: { ...closed.view, bottom: 400 } }
    /* on the left, a head of 48px lies over it: 200 - 6 - 48 - 12 */
    expect(listPlace({ ...under, left: 12 }, LINE, 288, short)).toEqual({ side: 'above', height: 134 })
    expect(listPlace({ ...under, left: 500, top: 150 }, LINE, 288, short)).toEqual({ side: 'below', height: 152 })
  })

  it('keeps its side as its rows go, and leaves it when it does not fit there any more', () => {
    const at = { ...under, top: 600 }
    expect(listPlace(at, LINE, 100, room, 'above').side).toBe('above')
    expect(listPlace(at, LINE, 100, room).side).toBe('below')
    expect(listPlace({ ...at, top: 100 }, LINE, 200, room, 'above').side).toBe('below')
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

describe('the side of its menu', () => {
  it('is away from the thing, else the other, else the roomier one', () => {
    expect(menuSide({ top: 500, bottom: 300 }, 300, 'bottom')).toBe('bottom')
    expect(menuSide({ top: 300, bottom: 299 }, 300, 'bottom')).toBe('top')
    expect(menuSide({ top: 200, bottom: 250 }, 300, 'top')).toBe('bottom')
    expect(menuSide({ top: 250, bottom: 250 }, 300, 'top')).toBe('top')
  })

  it.each([
    ['one side has room', 700, 300],
    ['they have just enough', 599, 300],
    ['neither has', 500, 300],
  ])('changes once as the line crosses the window trembling, when %s', (_, both, wanted) => {
    for (const away of ['top', 'bottom'] as const) {
      let was: MenuSide | null = null
      const seen: MenuSide[] = []
      for (let step = 0; step < both; step++) {
        const top = away === 'top' ? both - step : step
        const shaken = top + (step % 2 ? 5 : -5)
        was = menuSide({ top: shaken, bottom: both - shaken }, wanted, away, was)
        if (seen.at(-1) !== was) seen.push(was)
      }
      expect(seen.length).toBeLessThanOrEqual(2)
    }
  })
})

describe('the side of its list of models', () => {
  it('is the right, else the left, and goes back with room to spare', () => {
    expect(listBesideSide({ left: 900, right: 280 }, 280)).toBe('right')
    expect(listBesideSide({ left: 280, right: 279 }, 280)).toBe('left')
    expect(listBesideSide({ left: 280, right: 280 + BESIDE_SPARE - 1 }, 280, 'left')).toBe('left')
    expect(listBesideSide({ left: 900, right: 280 + BESIDE_SPARE }, 280, 'left')).toBe('right')
    expect(listBesideSide({ left: 279, right: 303 }, 280, 'left')).toBe('right')
    expect(listBesideSide({ left: 200, right: 100 }, 280, 'right')).toBe('left')
  })
})

describe('a side that was chosen', () => {
  it('is chosen again while nothing moves, whatever the room', () => {
    const rooms = Array.from({ length: 41 }, (_, at) => at * 15)
    const unsteady: unknown[] = []
    for (const a of rooms)
      for (const b of rooms) {
        for (const was of ['left', 'right', null] as const) {
          const chosen = listBesideSide({ left: a, right: b }, 280, was)
          if (listBesideSide({ left: a, right: b }, 280, chosen) !== chosen) unsteady.push(['list', a, b, was])
        }
        for (const away of ['top', 'bottom'] as const)
          for (const was of ['top', 'bottom', null] as const) {
            const chosen = menuSide({ top: a, bottom: b }, 300, away, was)
            if (menuSide({ top: a, bottom: b }, 300, away, chosen) !== chosen) unsteady.push(['menu', a, b, away, was])
          }
      }
    expect(unsteady).toEqual([])
  })
})
