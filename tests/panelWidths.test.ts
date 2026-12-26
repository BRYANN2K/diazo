// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest'
import { COLUMN_MIN, COLUMN_W, fitColumn, readColumnWidth, saveColumnWidth } from '../src/lib/panelWidths'

const KEY = 'doop:canvas-panel-widths'

describe('the width somebody chose', () => {
  beforeEach(() => localStorage.clear())

  it.each([
    ['nothing saved', null, COLUMN_W],
    ['the old default, which every browser saved', '{"layers":252,"agents":360}', COLUMN_W],
    ['a width dragged before', '{"layers":310,"agents":360}', 310],
    ['a width under the new minimum', '{"layers":230,"agents":360}', COLUMN_MIN],
    ['a width over the maximum', '{"layers":900}', 480],
    ['something that is not a width', '{"layers":"wide"}', COLUMN_W],
    ['something that is not JSON', 'wide', COLUMN_W],
  ])('reads %s', (_, saved, width) => {
    if (saved !== null) localStorage.setItem(KEY, saved)
    expect(readColumnWidth()).toBe(width)
  })

  it('is read back as it was saved', () => {
    saveColumnWidth(333)
    expect(readColumnWidth()).toBe(333)
  })
})

describe('fitColumn', () => {
  it('leaves a chosen width alone when it fits', () => {
    expect(fitColumn(400, 1600, 320)).toEqual({ width: 400, max: 480 })
  })

  it('stops at 35% of the window', () => {
    expect(fitColumn(480, 1200, 320)).toEqual({ width: 420, max: 420 })
  })

  it('gives way to what the rest needs, and never goes under its minimum', () => {
    expect(fitColumn(400, 1000, 700)).toEqual({ width: 300, max: 300 })
    expect(fitColumn(400, 901, 700)).toEqual({ width: COLUMN_MIN, max: COLUMN_MIN })
  })
})
