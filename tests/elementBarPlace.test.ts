import { describe, expect, it } from 'vitest'
import { rotateVector } from '../shared/frameRotation'
import { boxRound } from '../src/lib/besidePlace'
import { barShift, type BarBeside } from '../src/lib/elementBarPlace'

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
    expect(shift(690, 300, { turn: 90 }).x).toBeLessThan(0)
  })

  /** The same text and bar on a frame that is turned: how far the bar goes, how much air there is
   *  between the two (none: it lies on the text), and whether it is between the columns. */
  const turned = (x: number, y: number, turn: number, [width, height] = [100, 30]) => {
    const box = (left: number, top: number, w: number, h: number) =>
      boxRound([left, left + w].flatMap((dx) => [top, top + h].map((dy) => rotateVector({ x: dx, y: dy }, turn))))!
    const text = box(0, 0, width, height)
    const thing = { left: x + text.left, right: x + text.right, top: y + text.top, bottom: y + text.bottom }
    const went = shift(x, y, { turn, thing, drop: height })
    const bar = box(0, -48, 200, 40)
    /* along the sides of the text, where the two are upright boxes */
    const along = rotateVector(went, -turn)
    return {
      went,
      air: Math.max(-(along.y - 8), along.y - 48 - height, along.x - width, -(along.x + 200)),
      isBetween: x + bar.left + went.x >= view.left && x + bar.right + went.x <= view.right,
    }
  }

  it.each([
    ['30°, by the right column', 640, 30],
    ['-30°, by the left column', 250, -30],
    ['30°, by the left column', 250, 30],
    ['-30°, by the right column', 640, -30],
    ['90°, by the right column', 690, 90],
    ['-90°, by the left column', 300, -90],
  ])('does not lie on the thing when it is pushed, at %s', (_, x, turn) => {
    const { went, air, isBetween } = turned(x, 400, turn)
    expect(went.x).not.toBe(0)
    expect(isBetween).toBe(true)
    expect(air).toBeGreaterThanOrEqual(8 - 1e-6)
  })

  it('goes along the thing little by little while one pans', () => {
    for (const [turn, from, step] of [
      [30, 480, 1],
      [-30, 340, -1],
    ] as const) {
      let last = turned(from, 400, turn)
      expect(last.went, 'at first nothing pushes it').toEqual({ x: 0, y: 0 })
      for (let x = from; x !== from + 140 * step; x += step) {
        const now = turned(x, 400, turn)
        expect(Math.abs(now.went.x - last.went.x), `${turn}°, ${x}`).toBeLessThanOrEqual(2 + 1e-6)
        expect(Math.abs(now.went.y - last.went.y), `${turn}°, ${x}`).toBeLessThanOrEqual(2)
        expect(now.air, `${turn}°, ${x}`).toBeGreaterThanOrEqual(8 - 1e-6)
        last = now
      }
      expect(last.went.y).toBeLessThan(-40)
    }
  })

  it('goes across a frame that is not turned, and stays where nothing pushes it on one that is', () => {
    for (const x of [250, 505, 650]) expect(shift(x, 300).y).toBe(0)
    for (const turn of [30, -30, 90]) expect(turned(450, 400, turn).went, `${turn}°`).toEqual({ x: 0, y: 0 })
  })
})
