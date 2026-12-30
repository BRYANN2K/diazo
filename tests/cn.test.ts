import { describe, expect, it } from 'vitest'
import { cn } from '../src/lib/utils.ts'

/* The design system's named sizes and shapes must merge as what they are:
   a size beside a colour keeps both, two sizes keep the last. */
describe('cn with the design-system scale', () => {
  it('keeps a colour next to a named text size', () => {
    expect(cn('text-body', 'text-paper')).toBe('text-body text-paper')
    expect(cn('text-paper', 'text-body')).toBe('text-paper text-body')
  })

  it('lets a later named size replace an earlier one, and an arbitrary one', () => {
    expect(cn('text-[13px]', 'text-body')).toBe('text-body')
    expect(cn('text-body', 'md:text-title')).toBe('text-body md:text-title')
    expect(cn('text-sm', 'text-copy')).toBe('text-copy')
  })

  it('treats the named radii as radii', () => {
    expect(cn('rounded-md', 'rounded-control')).toBe('rounded-control')
    expect(cn('rounded-row', 'rounded-full')).toBe('rounded-full')
    expect(cn('rounded-tag', 'rounded-full')).toBe('rounded-full')
    expect(cn('rounded-full', 'rounded-tag')).toBe('rounded-tag')
  })

  /* `bg-*` comes after the glass in the stylesheet, so a base class such as
     Pressable's `bg-transparent` would leave the pill with no fill at all */
  it('lets a material replace the fill and the shadow it is laid over', () => {
    expect(cn('bg-transparent text-ink', 'glass')).toBe('text-ink glass')
    expect(cn('bg-surface shadow-panel', 'glass-strong')).toBe('glass-strong')
    expect(cn('bg-fill-2 shadow-pop', 'action-fill')).toBe('action-fill')
    expect(cn('glass', 'glass-panel')).toBe('glass-panel')
  })

  it('keeps what a caller lays over a material, and its states', () => {
    expect(cn('glass', 'shadow-none')).toBe('glass shadow-none')
    expect(cn('hover:bg-fill-2', 'glass')).toBe('hover:bg-fill-2 glass')
    expect(cn('glass over-fill-2', 'hover:over-fill-3')).toBe('glass over-fill-2 hover:over-fill-3')
  })
})
