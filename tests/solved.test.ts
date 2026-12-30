// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Review } from '../shared/reviewInk.ts'
import type { Run } from '../shared/runs.ts'
import { cutDone, solveTime, UNSEEN_FOR_MS } from '../shared/solved.ts'
import type { ElementComment } from '../shared/types.ts'
import { askEnded, askNotice, hasJustEnded, isSaidByNotice } from '../src/lib/askNotice.ts'
import { translateIn, type Translate } from '../src/lib/i18n'
import { forgetSeen, markSeen, readSeen, unseenSolved } from '../src/lib/solvedPins.ts'

/* What an agent did with a comment: whose pin turns black, for how long, what one has seen, and
   the words of the notice. In the page: tests/solvedPinBrowser.test.ts. */

const NOW = Date.UTC(2026, 11, 28)
const ASK = 'ask_one'
const AGENT = 'Claude Code'

/** A comment that was asked of the agent, which took it and solved it `took` ms later. */
const solved = (id: string, over: Partial<ElementComment> = {}, took = 23_400): ElementComment => ({
  id,
  canvasId: 'c',
  snippet: '',
  from: 'Ben',
  fromUserId: 'ben',
  text: `words of ${id}`,
  at: 1,
  reviewId: ASK,
  targetAgent: AGENT,
  claimedBy: AGENT,
  claimedAt: NOW - took,
  resolvedBy: AGENT,
  resolvedAt: NOW,
  ...over,
})
const open = (id: string): ElementComment => {
  const { resolvedBy: _by, resolvedAt: _at, ...left } = solved(id)
  return left
}
const ASKS: Review[] = [
  { id: ASK, canvasId: 'c', pageId: 'p', status: 'done', authorName: 'Ann', authorUserId: 'ann', createdAt: 1 },
]

/** The two ideas under a comment, one of them on the page because this account took it. */
const taken = (root: string, byId: string): ElementComment => ({
  ...{ id: `ideas-${root}`, canvasId: 'c', parentId: root, snippet: '', from: AGENT, text: 'Loud, or quiet.', at: 2 },
  question: {
    ...{ kind: 'ideas', choices: [], ideas: [{ html: '<p>A</p>' }, { html: '<p>B</p>' }], place: 'x', was: 'y' },
    ended: { took: 'A', by: 'Somebody', byId },
  },
})

describe('whose pin is black', () => {
  const black = (comments: ElementComment[], account: string, seen = {}, now = NOW) => [
    ...unseenSolved(comments, { account, reviews: ASKS, seen, now }),
  ]

  it('its author and whoever asked see it, and nobody else', () => {
    const comments = [solved('a')]
    expect([black(comments, 'ben'), black(comments, 'ann'), black(comments, 'cat')]).toEqual([['a'], ['a'], []])
  })

  it('who took one of two ideas has none, and the other one has', () => {
    const comments = [solved('a'), taken('a', 'ann')]
    expect([black(comments, 'ann'), black(comments, 'ben')]).toEqual([[], ['a']])
  })

  it.each([
    ['a person solved it', { resolvedBy: 'Ann' }],
    ['no agent was asked', { targetAgent: undefined }],
    ['it is in no ask', { reviewId: 'review_old' }],
    ['it is open', { resolvedAt: undefined, resolvedBy: undefined }],
  ])('has none when %s', (_why, over) => {
    expect(black([solved('a', over)], 'ben')).toEqual([])
  })

  it('goes after seven days, once seen, and with the newest hundred', () => {
    const one = solved('a')
    expect(black([one], 'ben', {}, NOW + UNSEEN_FOR_MS - 1)).toEqual(['a'])
    expect(black([one], 'ben', {}, NOW + UNSEEN_FOR_MS)).toEqual([])
    expect(black([one], 'ben', { a: NOW })).toEqual([])
    /* solved again since it was seen: it is new */
    expect(black([one], 'ben', { a: NOW - 5 })).toEqual(['a'])
    const newer = Array.from({ length: 100 }, (_, i) => ({ ...open(`n${i}`), at: 2 }))
    expect(black([...newer.slice(1), one], 'ben')).toEqual(['a'])
    expect(black([...newer, one], 'ben')).toEqual([])
  })
})

describe('what one has seen', () => {
  beforeEach(() => localStorage.clear())

  it('is kept for each account and each canvas, and forgotten with its account', () => {
    markSeen('ben', 'c', 'a', NOW, NOW)
    expect(readSeen('ben', 'c')).toEqual({ a: NOW })
    expect([readSeen('ann', 'c'), readSeen('ben', 'other')]).toEqual([{}, {}])
    markSeen('ann', 'c', 'a', NOW, NOW)
    forgetSeen('ben')
    expect([readSeen('ben', 'c'), readSeen('ann', 'c')]).toEqual([{}, { a: NOW }])
  })

  it('keeps nothing when the storage is full, with no error', () => {
    const full = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    expect(() => markSeen('ben', 'c', 'a', NOW, NOW)).not.toThrow()
    expect(full).toHaveBeenCalled()
    expect(readSeen('ben', 'c')).toEqual({})
    full.mockRestore()
  })
})

describe('the time of a solve', () => {
  it('goes from the take to the solve, and is left out when a question came in between', () => {
    expect(solveTime(solved('a'))).toBe(23_400)
    expect(solveTime(solved('a'), [NOW - 30_000])).toBe(23_400)
    expect(solveTime(solved('a'), [NOW - 1000])).toBeUndefined()
    /* taken to be solved */
    expect(solveTime(solved('a', {}, 4))).toBeUndefined()
    expect(solveTime(solved('a', { claimedAt: undefined }))).toBeUndefined()
  })

  it('the sentence of an agent is trimmed, and nothing without a letter', () => {
    expect([cutDone('  Done it. '), cutDone(' ... '), cutDone(undefined)]).toEqual(['Done it.', undefined, undefined])
  })
})

describe('the notice of an ask', () => {
  const run = (ids: string[], over: Partial<NonNullable<Run['asked']>> = {}, state: Run['state'] = 'done') =>
    ({
      id: 'r',
      agent: AGENT,
      state,
      asked: { id: ASK, comments: ids.map((id) => ({ id, label: id, is: 'done' })), ...over },
    }) as Run
  const en: Translate = (key, ...vars) => translateIn('en', key, vars[0])
  const pt: Translate = (key, ...vars) => translateIn('pt-BR', key, vars[0])
  const said = (of: Run, comments: ElementComment[], me = 'ann', t = en, told = new Set<string>()) => {
    const ended = askEnded(of, comments, { me, reviews: ASKS, told })
    return ended && askNotice(ended, t)
  }

  it('says how long one took, and whose it was', () => {
    expect(said(run(['a']), [solved('a')])).toBe(`${AGENT} solved 1 comment in 23 seconds`)
    expect(said(run(['a']), [solved('a', { fromUserId: 'ann' })])).toBe(`${AGENT} solved your comment in 23 seconds`)
    expect(said(run(['a']), [solved('a', {}, 1500)])).toBe(`${AGENT} solved 1 comment in 1 second`)
    expect(said(run(['a']), [solved('a', {}, 4 * 60_000 + 20_000)])).toBe(`${AGENT} solved 1 comment in 4 minutes`)
    expect(said(run(['a']), [solved('a', {}, 10)])).toBe(`${AGENT} solved 1 comment`)
  })

  it('says that one’s own sketch was done, and no other comment', () => {
    const ink = { sketch: { parts: [] } } as unknown as ElementComment['ink']
    const mine = { fromUserId: 'ann', ink }
    expect(said(run(['a']), [solved('a', mine)])).toBe(`${AGENT} did your sketch in 23 seconds`)
    expect(said(run(['a']), [solved('a', mine, 10)])).toBe(`${AGENT} did your sketch`)
    expect(said(run(['a']), [solved('a', mine)], 'ann', pt)).toBe(`${AGENT} fez seu esboço em 23 segundos`)
    expect(said(run(['a']), [solved('a', { ink })])).toBe(`${AGENT} solved 1 comment in 23 seconds`)
    expect(said(run(['a', 'b']), [solved('a', mine), solved('b')])).toBe(`${AGENT} solved 2 comments`)
  })

  it('counts several, and those still open, also one that left the ask', () => {
    const three = [solved('a'), solved('b'), solved('c')]
    expect(said(run(['a', 'b', 'c']), three)).toBe(`${AGENT} solved 3 comments`)
    const notDone = { ...open('c'), reviewId: undefined }
    expect(said(run(['a', 'b'], { left: ['c'] }), [solved('a'), solved('b'), notDone])).toBe(
      `${AGENT} solved 2 comments. 1 is still open.`,
    )
    /* given to somebody else: it is in their ask now */
    const given = { ...open('c'), reviewId: 'ask_two' }
    expect(said(run(['a'], { left: ['c'] }), [solved('a'), given])).toBe(`${AGENT} solved 1 comment in 23 seconds`)
  })

  it('is in Portuguese too', () => {
    expect(said(run(['a', 'b']), [solved('a'), solved('b')], 'ann', pt)).toBe(`${AGENT} resolveu 2 comentários`)
    expect(said(run(['a', 'b', 'c']), [solved('a'), open('b'), open('c')], 'ann', pt)).toBe(
      `${AGENT} resolveu 1 comentário. 2 ainda estão abertos.`,
    )
  })

  it('is for who asked, once, and there is none when nothing was solved', () => {
    expect(said(run(['a']), [solved('a')], 'ben')).toBeUndefined()
    expect(said(run(['a']), [open('a')])).toBeUndefined()
    expect(said(run(['a']), [solved('a')], 'ann', en, new Set([`a:${NOW}`]))).toBeUndefined()
  })

  it('is not for who ended it with an idea: that has a notice of its own', () => {
    const later = solved('b', { resolvedAt: NOW + 5 })
    expect(said(run(['a', 'b']), [solved('a'), later, taken('b', 'ann')])).toBeUndefined()
    expect(said(run(['a', 'b']), [solved('a'), later, taken('b', 'ben')])).toBe(`${AGENT} solved 2 comments`)
  })

  it('comes when the run ends while one is here', () => {
    const [working, done] = [run(['a'], {}, 'running'), run(['a'])]
    expect(hasJustEnded(done, working)).toBe(true)
    expect(hasJustEnded(done, done)).toBe(false)
    expect(hasJustEnded(done, undefined)).toBe(false)
  })

  it('keeps "Saved to Memory" quiet for its own comments, and for no other', () => {
    const decision = { id: 'old', source: 'comment' as const, from: 'Ben', text: 'words of a' }
    const at = (comments: ElementComment[], me = 'ann') => isSaidByNotice(decision, comments, { me, reviews: ASKS })
    expect(at([solved('a')])).toBe(true)
    expect(at([solved('a')], 'ben')).toBe(false)
    expect(at([solved('a', { resolvedBy: 'Ann' })])).toBe(false)
    expect(at([solved('b')])).toBe(false)
  })

  it('keeps it quiet for a comment solved again, whose decision has more words than it has', () => {
    const more = { id: 'a', source: 'comment' as const, from: 'Ben', text: 'words of a\nand bigger' }
    const at = (comments: ElementComment[]) => isSaidByNotice(more, comments, { me: 'ann', reviews: ASKS })
    expect(at([solved('a')])).toBe(true)
    expect(at([solved('b')])).toBe(false)
  })
})
