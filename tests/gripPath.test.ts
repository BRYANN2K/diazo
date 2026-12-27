import { describe, expect, it } from 'vitest'
import type { NumberSlider } from '../shared/sliders'
import { pathOf, placeFor, staysWithin, valueNear, valuesToTry, type PathPoint } from '../src/lib/gripPath'
import { labelAt } from '../src/lib/gripPlace'

/* The value of a slider for a place of the hand, without a browser. */

const slider = (more: Partial<NumberSlider> = {}) =>
  ({
    ...{ kind: 'number', name: 'Time', variable: '--time', text: '13', min: 5, max: 21, step: 0.25 },
    ...{ unit: 'time', left: '16', leftBy: null, setBy: null, ...more },
  }) as NumberSlider

/** Thirty places from 0 to 100. */
const along = (place: (part: number) => { x: number; y: number }): PathPoint[] =>
  Array.from({ length: 30 }, (_, at) => ({ value: (at / 29) * 100, ...place(at / 29) }))
const arc = along((part) => ({ x: -300 * Math.cos(part * Math.PI), y: -300 * Math.sin(part * Math.PI) }))
const circle = along((part) => ({ x: 100 * Math.sin(part * 2 * Math.PI), y: -100 * Math.cos(part * 2 * Math.PI) }))
/** Level for the first half, then down. */
const late = along((part) => ({ x: 0, y: part <= 0.5 ? 0 : (part - 0.5) * 400 }))
/** A cross: it comes back over its own middle. */
const eight = along((part) => ({ x: 100 * Math.sin(part * 2 * Math.PI), y: 60 * Math.sin(part * 4 * Math.PI) }))

/** Go with the hand through these places, and give each value on the way. */
function follow(path: readonly PathPoint[], from: number, hand: { x: number; y: number }[]) {
  let now = from
  return hand.map((at) => (now = valueNear(path, at, now, 3)))
}

describe('the values a frame tries', () => {
  it('are thirty at most with the one of now, on the steps, and those that count come first', () => {
    const values = valuesToTry(slider())
    expect(values.slice(0, 3)).toEqual(['16', '5', '21'])
    expect(values.length).toBeLessThanOrEqual(29)
    expect(new Set(values).size).toBe(values.length)
    expect(values.every((one) => Number.isInteger(Number(one) * 4))).toBe(true)
  })

  it('are all of them on a short line', () => {
    const values = valuesToTry(slider({ min: 0, max: 4, step: 1, left: null }))
    expect(values.map(Number).sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4])
  })
})

describe('the value for a place', () => {
  it('goes along an arc, between the places tried and also away from the path', () => {
    for (const wanted of [3, 27.3, 50, 88]) {
      const turn = (wanted / 100) * Math.PI
      for (const far of [1, 1.3])
        expect(valueNear(arc, { x: -300 * far * Math.cos(turn), y: -300 * far * Math.sin(turn) }, 50, 3)).toBeCloseTo(
          wanted,
          0,
        )
    }
    expect(valueNear(arc, { x: -300, y: 500 }, 40, 3)).toBe(0)
  })

  it('goes along a level, and only its own way counts', () => {
    const level = along((part) => ({ x: 40, y: 200 - 200 * part }))
    expect(valueNear(level, { x: 400, y: 150 }, 80, 3)).toBeCloseTo(25)
    expect(valueNear(level, { x: 40, y: -90 }, 80, 3)).toBe(100)
  })

  it('goes round a circle that closes, and leaves the thing under the hand where the two ends meet', () => {
    const at = (part: number) => ({ x: 100 * Math.sin(part * 2 * Math.PI), y: -100 * Math.cos(part * 2 * Math.PI) })
    /* both ends are here, and the one of now wins */
    expect(valueNear(circle, at(0), 96, 3)).toBeGreaterThan(98)
    expect(valueNear(circle, at(0), 5, 3)).toBeLessThan(2)
    const values = follow(circle, 80, [at(0.85), at(0.9), at(0.95), at(0.99), at(1.05), at(1.1)])
    for (const [step, part] of [0.85, 0.9, 0.95, 0.99, 0.05, 0.1].entries())
      expect(placeFor(circle, values[step]!)!.x).toBeCloseTo(at(part).x, -0.5)
  })

  it('stays on its own way where a path crosses itself', () => {
    const at = (part: number) => ({ x: 100 * Math.sin(part * 2 * Math.PI), y: 60 * Math.sin(part * 4 * Math.PI) })
    const parts = Array.from({ length: 41 }, (_, step) => 0.4 + step * 0.005)
    const values = follow(eight, 40, parts.map(at))
    for (const [step, value] of values.entries()) expect(Math.abs(value - parts[step]! * 100)).toBeLessThan(2)
  })

  it('keeps the value of now where the thing does not move, then takes the nearest end of that part', () => {
    expect(valueNear(late, { x: 0, y: 0 }, 20, 3)).toBe(20)
    expect(valueNear(late, { x: 0, y: -80 }, 20, 3)).toBe(20)
    const back = valueNear(late, { x: 0, y: 0 }, 90, 0.01)
    expect(back).toBeGreaterThan(48)
    expect(back).toBeLessThan(52)
    expect(valueNear(late, { x: 0, y: 100 }, 20, 3)).toBeCloseTo(75, 0)
  })

  it('has nothing to say without a path', () => {
    expect(valueNear([], { x: 0, y: 0 }, 12, 3)).toBe(12)
    expect(placeFor([], 12)).toBeNull()
  })
})

it('knows a thing that hardly moves', () => {
  expect(
    staysWithin(
      along((part) => ({ x: 20 * part, y: 0 })),
      24,
    ),
  ).toBe(true)
  expect(
    staysWithin(
      along((part) => ({ x: 20 * part, y: 20 * part })),
      24,
    ),
  ).toBe(false)
  /* the two ends of a circle meet, but it goes far */
  expect(staysWithin(circle, 24)).toBe(false)
  expect(pathOf([{ value: '4', x: 1, y: 1 }, { value: '2', x: 0, y: 0 }, { value: '4', x: 1, y: 1 }]).length).toBe(2) // prettier-ignore
})

describe('the label of a square', () => {
  const room = { left: 292, top: 48, width: 828, height: 700 }
  const size = { width: 90, height: 24 }
  it('is over it, on its middle', () => {
    expect(labelAt({ x: 700, y: 400 }, size, room)).toEqual({ x: 655, y: 362 })
  })
  it('goes under it at the top, and is whole at every side', () => {
    expect(labelAt({ x: 700, y: 70 }, size, room).y).toBe(84)
    expect(labelAt({ x: 295, y: 400 }, size, room).x).toBe(296)
    expect(labelAt({ x: 1119, y: 400 }, size, room).x).toBe(1026)
    expect(labelAt({ x: 700, y: 900 }, size, room).y).toBe(720)
  })
})
