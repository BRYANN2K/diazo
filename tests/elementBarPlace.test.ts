import { describe, expect, it } from 'vitest'
import { barShift, turnedWidth, type BarBeside } from '../src/lib/elementBarPlace'

/* a window of 1024 by 900: the columns leave 292 to 704, and the heads lie over them */
const view = { left: 292, top: 0, right: 704, bottom: 840 }
const room = { view, heads: [], middle: 498 }
/** A bar of 200 by 40, 8px over a text of 100 by 30 whose corner is at x, y. */
const shift = (x: number, y: number, patch: Partial<BarBeside> = {}, heads = room.heads as (typeof view)[]) =>
  barShift(
    {
      at: { x, y },
      thing: { left: x, top: y, right: x + 100, bottom: y + 30 },
      ...{ drop: 30, gap: 8, turn: 0, width: 200, height: 40 },
      ...patch,
    },
    { ...room, heads },
  )

describe('where the small bar of an element stands', () => {
  it('stays where it is when it fits, up to the last pixel', () => {
    expect(shift(400, 300)).toEqual({ x: 0, y: 0 })
    expect(shift(292, 48)).toEqual({ x: 0, y: 0 })
    expect(shift(504, 300)).toEqual({ x: 0, y: 0 })
  })

  it('comes in from a column, and takes 8px of air little by little', () => {
    expect(shift(505, 300).x).toBe(-2)
    expect(shift(650, 300).x).toBe(-(146 + 8))
    expect(shift(250, 300).x).toBe(42 + 8)
    /* no more air than there is */
    expect(shift(650, 300, { width: 410 }).x).toBe(-(356 + 2))
  })

  it('goes below the thing under the top of the window or a head, else to the top of the view', () => {
    expect(shift(400, 20).y).toBe(30 + 8 + 48)
    const head = { left: 0, top: 0, right: 450, bottom: 48 }
    expect(shift(400, 90, {}, [head]).y).toBe(86)
    expect(shift(500, 90, {}, [head]).y).toBe(0)
    /* a thing as tall as the view: 8px under its top */
    const tall = { left: 400, top: -100, right: 500, bottom: 2000 }
    expect(shift(400, -100, { thing: tall, drop: 2100 }).y).toBe(148 + 8)
  })

  it('goes with a thing that is out of the view', () => {
    expect(shift(100, 300)).toEqual({ x: 0, y: 0 })
    expect(shift(704, 300)).toEqual({ x: 0, y: 0 })
    expect(shift(400, 860)).toEqual({ x: 0, y: 0 })
  })

  it('counts the box of a bar that is turned', () => {
    expect(turnedWidth(200, 40, 0)).toBe(200)
    expect(turnedWidth(200, 40, 90)).toBeCloseTo(40)
    expect(shift(690, 300, { turn: 90 }).x).toBeLessThan(0)
  })
})
