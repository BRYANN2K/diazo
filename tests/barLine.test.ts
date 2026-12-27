import { describe, expect, it } from 'vitest'
import { barLine } from '../src/lib/barLine'

describe('the one line above the bar', () => {
  const all = { tool: 'select', isPulling: true, hasSliders: true, hasHint: true, isCommenter: true } as const
  it('is the tool in hand, then the pull, then the sliders to pull, then the key that asks, then what a commenter may do', () => {
    expect(barLine({ ...all, tool: 'text' })).toBe('tool')
    expect(barLine(all)).toBe('pull')
    expect(barLine({ ...all, isPulling: false })).toBe('sliders')
    expect(barLine({ ...all, isPulling: false, hasSliders: false })).toBe('hint')
    const quiet = { ...all, isPulling: false, hasSliders: false, hasHint: false }
    expect(barLine(quiet)).toBe('comment')
    expect(barLine({ ...quiet, isCommenter: false })).toBeNull()
  })
  it('leaves its place to the hint of Mark', () => {
    expect(barLine({ ...all, tool: 'mark' })).toBeNull()
  })
})
