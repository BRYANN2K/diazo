import { describe, expect, it } from 'vitest'
import { checksFit, ROW_MARK, TITLE_LEVEL, titleLevel, type TitlePart, type TitleSizes } from '../src/lib/titleFit'

const SHAPE: TitlePart = { full: 12, mark: 12 }
const line = (parts: TitlePart[], more: Partial<TitleSizes> = {}): TitleSizes => ({
  name: 120,
  parts: [...parts, SHAPE],
  checks: 0,
  checksShort: 0,
  ...more,
})

/** The levels a line goes through as its frame gets smaller. */
function levelsOf(sizes: TitleSizes): number[] {
  const levels = Array.from({ length: 600 }, (_, i) => titleLevel(sizes, 600 - i))
  return levels.filter((level, i) => level !== levels[i - 1])
}

describe('the title line of a frame that gets smaller', () => {
  const EVERYTHING = line([
    { full: 11, mark: 11, leaves: TITLE_LEVEL.noLock },
    { full: 150, mark: 12, leaves: TITLE_LEVEL.noSource },
    { full: 130, mark: ROW_MARK },
    { full: 18, mark: 18 },
    { full: 18, mark: 18, leaves: TITLE_LEVEL.noKeep },
    { full: 18, mark: 18, leaves: TITLE_LEVEL.noIdea },
  ])

  it('gives way in the order of the issue: words, source, lock, keep, ideas, then the name', () => {
    expect(levelsOf(EVERYTHING)).toEqual([0, 1, 2, 3, 4, 5, 6])
  })

  it('cuts the name before it folds a word', () => {
    const tagged = line([{ full: 100, mark: ROW_MARK }])
    const whole = 120 + 8 + 100 + 8 + 12
    expect(titleLevel(tagged, whole)).toBe(TITLE_LEVEL.words)
    expect(titleLevel(tagged, whole - 60)).toBe(TITLE_LEVEL.words)
    expect(titleLevel(tagged, whole - 90)).toBe(TITLE_LEVEL.marks)
  })

  it('leaves the words of a short name alone sooner: it has nothing to cut', () => {
    const short = line([{ full: 100, mark: ROW_MARK }], { name: 20 })
    expect(titleLevel(short, 20 + 8 + 100 + 8 + 12)).toBe(TITLE_LEVEL.words)
    expect(titleLevel(short, 20 + 8 + 100 + 8 + 11)).toBe(TITLE_LEVEL.marks)
  })
})

describe('the words of the checks under the pointer', () => {
  const checked = line([], { checks: 200, checksShort: 70 })

  it('have the room the rest of the line leaves, in full, then short, then not at all', () => {
    expect(checksFit(checked, 400)).toBe('full')
    expect(checksFit(checked, 200)).toBe('short')
    expect(checksFit(checked, 100)).toBe('none')
  })

  it('never fold what is on the line already', () => {
    const tagged = line([{ full: 150, mark: ROW_MARK }], { checks: 200, checksShort: 70 })
    expect(titleLevel(tagged, 300)).toBe(TITLE_LEVEL.words)
    expect(checksFit(tagged, 300)).toBe('short')
  })
})
