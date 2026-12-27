import { describe, expect, it } from 'vitest'
import { editorShell, HEAD_H, SETTINGS_W, type ShellState } from '../src/lib/editorShell'

const DOCKED: ShellState = {
  ...{ viewport: 1440, docked: true, leftOpen: true, leftWidth: 292, rightOpen: false },
  ...{ rulers: false, bottom: 0, barWidth: 514 },
}
const shell = (state: Partial<ShellState> = {}) => editorShell({ ...DOCKED, ...state })

describe('the column', () => {
  it('goes from edge to edge when docked, and has 12px of air when it floats', () => {
    expect(shell().column).toMatchObject({ left: 0, top: 0, bottom: 0, width: 292 })
    expect(shell({ docked: false }).column).toMatchObject({ left: 12, top: 12, bottom: 12, width: 292 })
  })

  it('steps in past the rulers only when it floats', () => {
    expect(shell({ rulers: true }).column).toMatchObject({ left: 0, top: 0 })
    expect(shell({ docked: false, rulers: true }).column).toMatchObject({ left: 32, top: 32 })
  })

  it('holds its place while it is closed', () => {
    for (const docked of [true, false])
      expect(shell({ docked, leftOpen: false }).column).toEqual(shell({ docked }).column)
  })
})

describe('the head at the right', () => {
  const OPEN = [true, false].flatMap((leftOpen) => [true, false].map((rightOpen) => ({ leftOpen, rightOpen })))

  it('is at the top right corner, whatever is open', () => {
    for (const open of OPEN)
      for (const viewport of [901, 1024, 1440]) {
        expect(shell({ ...open, viewport }).head).toEqual({ top: 0, right: 0 })
        expect(shell({ ...open, viewport, docked: false }).head).toEqual({ top: 12, right: 12 })
      }
  })

  it('steps in past the ruler at the top only when it floats', () => {
    expect(shell({ rulers: true }).head).toEqual({ top: 0, right: 0 })
    expect(shell({ docked: false, rulers: true }).head).toEqual({ top: 32, right: 12 })
  })

  it('covers the top of the canvas, with some air under it', () => {
    for (const docked of [true, false])
      for (const rulers of [true, false]) {
        const { head, column, insets } = shell({ docked, rulers })
        expect(insets.top).toBe(head.top + HEAD_H + 4)
        expect(head.top).toBe(column.top)
      }
  })
})

describe('the room left', () => {
  it('starts beside the column, and past the ruler that lies there', () => {
    expect(shell().insets.left).toBe(292)
    expect(shell({ rulers: true }).insets).toMatchObject({ left: 312, top: 52 })
    expect(shell({ rightOpen: true }).insets.right).toBe(SETTINGS_W)
    expect(shell({ docked: false }).insets.left).toBe(12 + 292 + 12)
    expect(shell({ docked: false, rulers: true }).insets).toMatchObject({ left: 20 + 12 + 292 + 12, top: 84 })
  })

  it('gives the timeline its height', () => {
    expect(shell({ bottom: 200 }).insets.bottom).toBe(shell().insets.bottom + 200)
  })
})

describe('the canvas between the columns', () => {
  it('keeps 320px while the left one can give way', () => {
    for (const docked of [true, false]) {
      const { insets, column } = shell({ docked, viewport: 1000, leftWidth: 480, rightOpen: true })
      expect(1000 - insets.left - insets.right).toBeGreaterThanOrEqual(320)
      expect(column.width).toBeGreaterThan(264)
    }
  })
})

describe('the bar', () => {
  const OPEN = [true, false].flatMap((leftOpen) => [true, false].map((rightOpen) => ({ leftOpen, rightOpen })))
  const spans = (state: Partial<ShellState>) => {
    const { bar, sides } = shell(state)
    const width = Math.min(state.barWidth ?? DOCKED.barWidth, bar.room)
    return {
      from: bar.middle - width / 2 - sides.left,
      to: (state.viewport ?? 1440) - sides.right - bar.middle - width / 2,
    }
  }

  it('holds still whichever column is open, where it fits between the two', () => {
    for (const docked of [true, false])
      expect(new Set(OPEN.map((open) => shell({ ...open, docked }).bar.middle)).size).toBe(1)
    expect(shell().bar.middle).toBe((292 + 1440 - SETTINGS_W) / 2)
  })

  it('stands in the middle of the room there is where it does not', () => {
    expect(shell({ viewport: 1024 }).bar.middle).toBe((292 + 1024) / 2)
    expect(shell({ viewport: 1024, leftOpen: false }).bar.middle).toBe(512)
  })

  it('never goes over a column, from 901px up', () => {
    for (let viewport = 901; viewport <= 2000; viewport += 7)
      for (const docked of [true, false])
        for (const rulers of [true, false])
          for (const open of OPEN) {
            const { from, to } = spans({ viewport, docked, rulers, ...open })
            expect(Math.min(from, to)).toBeGreaterThanOrEqual(8)
          }
  })

  it('says when a line is short, and leaves it the 12px of a floating column then', () => {
    const both = (docked: boolean, viewport: number) => {
      const { line, sides } = shell({ docked, viewport, rightOpen: true })
      return { ...line, over: viewport - sides.left - sides.right - line.room }
    }
    expect(both(true, 901)).toMatchObject({ over: 16, short: true })
    expect(both(false, 901)).toMatchObject({ over: 0, short: true })
    for (const docked of [true, false]) expect(both(docked, 1024)).toMatchObject({ over: 16, short: false })
  })
})
