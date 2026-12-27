import { describe, expect, it } from 'vitest'
import { CLICK_GAP, TIP_AIR, TIP_GAP, hiddenInk, placeTip, type DrawnInk } from '../src/lib/tipPlace'

/* The room of a window of 1440 by 900 between its two columns. */
const ROOM = { left: 292, top: 56, width: 828, height: 768 }
const TIP = { width: 160, height: 36 }
const HALF = 3
type Line = [number, number][]
const ink = (...lines: Line[]): DrawnInk => ({ lines: lines.map((l) => l.map(([x, y]) => ({ x, y }))), half: HALF })
/** A loop as a hand draws one, round a box. */
const loop = (x: number, y: number, width: number, height: number): Line =>
  Array.from({ length: 41 }, (_, i) => {
    const turn = (i / 40) * 2 * Math.PI
    return [x + (width / 2) * (1 + Math.cos(turn)), y + (height / 2) * (1 + Math.sin(turn))]
  })
/** The pin of a drawing, off the top right corner of its ink. */
function pinOf({ lines }: DrawnInk) {
  const all = lines.flat()
  return { x: Math.max(...all.map((p) => p.x)), y: Math.min(...all.map((p) => p.y)) - 24, width: 24, height: 24 }
}
const put = (drawn: DrawnInk, more: Partial<Parameters<typeof placeTip>[0]> = {}) =>
  placeTip({ pin: pinOf(drawn), ink: drawn, tip: TIP, room: ROOM, ...more })
const inRoom = ({ x, y }: { x: number; y: number }, tip = TIP) =>
  x >= ROOM.left + TIP_AIR &&
  y >= ROOM.top + TIP_AIR &&
  x + tip.width <= ROOM.left + ROOM.width - TIP_AIR &&
  y + tip.height <= ROOM.top + ROOM.height - TIP_AIR

describe('where the tip of a pin stands', () => {
  it('is under a loop, up to the middle of its pin', () => {
    const drawn = ink(loop(500, 300, 170, 60))
    expect(put(drawn)).toEqual({ side: 'under', x: 682 - TIP.width, y: 360 + HALF + TIP_GAP })
  })

  it('is under the pin of a click, and over it where there is no room under', () => {
    const pin = { x: 600, y: 300, width: 24, height: 24 }
    const at = (y: number) => placeTip({ pin: { ...pin, y }, tip: TIP, room: ROOM })
    expect(at(300)).toEqual({ side: 'under', x: 612 - TIP.width / 2, y: 324 + CLICK_GAP })
    expect(at(790)).toEqual({ side: 'above', x: 612 - TIP.width / 2, y: 790 - CLICK_GAP - TIP.height })
  })

  it('stays with its pin: beside a tall drawing, not far under it', () => {
    const drawn = ink([
      [600, 200],
      [590, 700],
    ])
    expect(put(drawn).side).toBe('right')
  })

  it('hides no ink and no pin, and is whole between the columns, wherever a side is free', () => {
    const shapes: ((x: number, y: number) => Line[])[] = [
      (x, y) => [loop(x, y, 180, 50)],
      (x, y) => [
        [
          [x, y],
          [x + 240, y + 4],
        ],
      ],
      (x, y) => [
        [
          [x, y + 200],
          [x + 200, y],
        ],
      ],
      (x, y) => [
        loop(x, y, 90, 40),
        [
          [x + 40, y + 90],
          [x + 140, y + 60],
        ],
      ],
    ]
    const sides = new Set<string>()
    for (const shape of shapes)
      for (const tip of [TIP, { width: 280, height: 84 }])
        for (let x = 300; x < 1080; x += 60)
          for (let y = 60; y < 800; y += 60) {
            const drawn = ink(...shape(x, y))
            const pin = pinOf(drawn)
            const at = put(drawn, { tip })
            sides.add(at.side)
            const said = JSON.stringify({ x, y, at, tip })
            expect(inRoom(at, tip), said).toBe(true)
            if (at.side === 'over') continue
            expect(hiddenInk(drawn, { ...at, ...tip }), said).toBe(0)
            const isOffPin =
              at.x >= pin.x + 24 || at.x + tip.width <= pin.x || at.y >= pin.y + 24 || at.y + tip.height <= pin.y
            expect(isOffPin, said).toBe(true)
          }
    expect([...sides].sort()).toEqual(expect.arrayContaining(['above', 'left', 'right', 'under']))
  })

  it('takes the place that hides the least when no side is free', () => {
    /* ink over the whole room, thick at the left and thin at the right */
    const lines: Line[] = []
    for (let x = 300; x < 1100; x += x < 700 ? 10 : 60)
      lines.push([
        [x, 40],
        [x, 840],
      ])
    const drawn = ink(...lines, [
      [280, 80],
      [1090, 80],
    ])
    const pin = { x: 1090, y: 60, width: 24, height: 24 }
    const at = put(drawn, { pin })
    expect(at.side).toBe('over')
    expect(inRoom(at)).toBe(true)
    const hides = hiddenInk(drawn, { ...at, ...TIP })
    /* measured against every place of the room, 20px apart */
    let least = Infinity
    for (let x = ROOM.left + TIP_AIR; x + TIP.width <= ROOM.left + ROOM.width - TIP_AIR; x += 20)
      for (let y = ROOM.top + TIP_AIR; y + TIP.height <= ROOM.top + ROOM.height - TIP_AIR; y += 20)
        least = Math.min(least, hiddenInk(drawn, { x, y, ...TIP }))
    expect(hides).toBeGreaterThan(0)
    expect(hides).toBeLessThanOrEqual(least)
  })

  it('hides nothing inside a loop bigger than the window, near its pin', () => {
    const drawn = ink(loop(250, 20, 860, 900))
    const pin = { x: 1080, y: 70, width: 24, height: 24 }
    const at = put(drawn, { pin })
    expect(hiddenInk(drawn, { ...at, ...TIP })).toBe(0)
    expect(inRoom(at)).toBe(true)
  })

  it('keeps its side while the camera moves, as long as it fits there', () => {
    const drawn = ink(loop(500, 300, 170, 60))
    expect(put(drawn, { before: 'right' }).side).toBe('right')
    expect(put(ink(loop(900, 300, 170, 60)), { before: 'right' }).side).toBe('under')
  })
})
