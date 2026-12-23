import { describe, expect, it } from 'vitest'
import { fitLarge, fitPair } from '../src/lib/framePair'

const BOX = { width: 180, height: 180 }

describe('two small pictures of one frame', () => {
  it('draws a wide screen as wide as its place', () => {
    const { scale, boxes } = fitPair([{ width: 1280, height: 800 }], BOX)
    expect(scale).toBeCloseTo(180 / 1280)
    expect(boxes).toEqual([{ width: 180, height: 112.5 }])
  })

  it('shows the top of a page that goes on, and the whole of a phone', () => {
    const [page] = fitPair([{ width: 1280, height: 6400 }], BOX).boxes
    expect(page!.width).toBeCloseTo(180)
    expect(page!.height).toBeCloseTo((1100 * 180) / 1280)
    const [phone] = fitPair([{ width: 390, height: 844 }], BOX).boxes
    expect(phone!.height).toBeCloseTo(180)
    expect(phone!.width).toBeCloseTo((390 * 180) / 844)
  })

  it('keeps one scale for both, so that a frame that grew is seen to', () => {
    const { scale, boxes } = fitPair(
      [
        { width: 640, height: 400 },
        { width: 1280, height: 800 },
      ],
      BOX,
    )
    expect(scale).toBeCloseTo(180 / 1280)
    expect(boxes[0]).toEqual({ width: 90, height: 56.25 })
    expect(boxes[1]).toEqual({ width: 180, height: 112.5 })
  })

  it('never draws a small frame larger than it is', () => {
    expect(fitPair([{ width: 120, height: 40 }], BOX)).toEqual({ scale: 1, boxes: [{ width: 120, height: 40 }] })
  })

  it('stands a frame without a size', () => {
    const { scale, boxes } = fitPair([{ width: 0, height: 0 }], BOX)
    expect(Number.isFinite(scale)).toBe(true)
    expect(boxes).toEqual([{ width: 0, height: 0 }])
  })
})

describe('the same two, large', () => {
  const desktop = { width: 1280, height: 800 }
  const phone = { width: 390, height: 844 }
  const GAPS = { beside: 16, above: 40 }

  it('sets them side by side in a wide room, and one above the other in a narrow one', () => {
    const wide = fitLarge([desktop, desktop], { width: 1352, height: 700 }, GAPS)
    expect(wide.stacked).toBe(false)
    expect(wide.boxes[0]!.width).toBeCloseTo((1352 - 16) / 2)
    const narrow = fitLarge([desktop, desktop], { width: 340, height: 600 }, GAPS)
    expect(narrow.stacked).toBe(true)
    expect(narrow.boxes[0]!.width).toBeCloseTo(340)
  })

  it('keeps two phones side by side where a page would not fit', () => {
    const { stacked, boxes } = fitLarge([phone, phone], { width: 700, height: 640 }, GAPS)
    expect(stacked).toBe(false)
    expect(boxes[0]!.height).toBeLessThanOrEqual(640)
  })

  it('leaves the rest of a long page to be scrolled', () => {
    const room = { width: 1352, height: 700 }
    const { scale, boxes } = fitLarge([desktop, { width: 1280, height: 6400 }], room, GAPS)
    expect(boxes[0]!.height).toBeCloseTo(800 * scale)
    expect(boxes[1]!.height).toBeCloseTo(700)
    expect(6400 * scale).toBeGreaterThan(boxes[1]!.height)
  })

  it('never draws one larger than it is, nor out of its room', () => {
    expect(fitLarge([{ width: 200, height: 120 }], { width: 1352, height: 700 }, GAPS)).toEqual({
      scale: 1,
      stacked: false,
      boxes: [{ width: 200, height: 120 }],
    })
    const { stacked, boxes } = fitLarge([desktop, desktop], { width: 340, height: 600 }, GAPS)
    expect(stacked).toBe(true)
    expect(boxes[0]!.height + boxes[1]!.height + GAPS.above).toBeLessThanOrEqual(600)
  })
})
