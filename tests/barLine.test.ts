import { describe, expect, it } from 'vitest'
import { barLine } from '../src/lib/barLine'

describe('the one line above the bar', () => {
  const all = {
    tool: 'select',
    isMovingPin: false,
    isComparing: false,
    isGuiding: true,
    isPulling: true,
    isAsking: true,
    hasSliders: true,
    hasHint: true,
    isCommenter: true,
  } as const
  it('is the tool in hand, then the guide one drags, then the pull, then what one asks for, then the sliders to pull, then the key that asks, then what a commenter may do', () => {
    expect(barLine({ ...all, tool: 'text' })).toBe('tool')
    expect(barLine(all)).toBe('guide')
    expect(barLine({ ...all, isGuiding: false })).toBe('pull')
    const still = { ...all, isGuiding: false, isPulling: false }
    expect(barLine(still)).toBe('ask')
    expect(barLine({ ...still, isAsking: false })).toBe('sliders')
    expect(barLine({ ...still, isAsking: false, hasSliders: false })).toBe('hint')
    const quiet = { ...still, isAsking: false, hasSliders: false, hasHint: false }
    expect(barLine(quiet)).toBe('comment')
    expect(barLine({ ...quiet, isCommenter: false })).toBeNull()
  })
  it('is the pin in the hand before all, and the tool again once it is let go', () => {
    expect(barLine({ ...all, tool: 'mark', isMovingPin: true })).toBe('pin')
    expect(barLine({ ...all, tool: 'mark' })).toBe('tool')
  })
  it('is the one of Mark too, over a pull and the field that asks for a slider', () => {
    expect(barLine({ ...all, tool: 'mark' })).toBe('tool')
  })
})
