import { describe, expect, it } from 'vitest'
import { hear, moveCaret, type Heard } from '../src/lib/heardWords'

/* Where what one says goes, in a draft that one may be typing in meanwhile. */

/** Says each line in turn: the whole of what was heard so far, as a browser gives it. */
const say = (draft: string, ...lines: string[]) =>
  lines.reduce<Heard | null>((last, said) => hear(last, last?.draft ?? draft, said), null)!

describe('what is heard', () => {
  it('goes after what is there, which stays letter for letter', () => {
    expect(say('', 'make it').draft).toBe('make it')
    expect(say('Please', 'make it').draft).toBe('Please make it')
    expect(say('Please ', 'make it').draft).toBe('Please make it')
    expect(say('First line\n', 'make it').draft).toBe('First line\nmake it')
    expect(say('  two  spaces', 'make it').draft).toBe('  two  spaces make it')
  })

  it('is written over in its place when the browser changes its mind', () => {
    expect(say('Please', 'make a', 'make it blue', 'make it').draft).toBe('Please make it')
  })

  it('keeps what is typed after it or before it, once', () => {
    const first = say('Please', 'make it')
    expect(hear(first, 'Please make it now', 'make it blue').draft).toBe('Please make it blue now')
    const second = hear(first, 'Rui: Please make it', 'make it blue')
    expect(second.draft).toBe('Rui: Please make it blue')
    expect(hear(second, `${second.draft}!`, 'make it blue again').draft).toBe('Rui: Please make it blue again!')
  })

  it('leaves the words that somebody corrected, and goes on after them', () => {
    const first = say('Please', 'make it blue')
    const second = hear(first, 'Please make it red', 'make it blue and wide')
    expect(second.draft).toBe('Please make it red and wide')
    expect(hear(second, second.draft, 'make it blue and wider still').draft).toBe('Please make it red and wider still')
  })

  it('does not bring back what somebody took out', () => {
    expect(hear(say('', 'make it blue'), '', 'make it blue and wide').draft).toBe('and wide')
    expect(hear(say('', 'make it blue'), '', 'make it blue').draft).toBe('')
  })
})

it('moves a caret with what it stood after, and leaves one that was before', () => {
  const before = say('Please', 'make it')
  const draft = `${before.draft} now`
  const after = hear(before, draft, 'make it blue')
  expect(moveCaret(draft.length, before, after)).toBe(after.draft.length)
  expect(moveCaret(3, before, after)).toBe(3)
  expect(moveCaret(before.draft.length, before, after)).toBe('Please make it blue'.length)
})
