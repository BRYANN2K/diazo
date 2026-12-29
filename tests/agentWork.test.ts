import { describe, expect, it } from 'vitest'
import { agentWork, askedAt, commentInHand, neverBegan } from '../shared/agentWork'
import { UNTAKEN_REASON } from '../shared/comments'
import type { ElementComment } from '../shared/types'

/* Which comment an agent is on (shared/agentWork.ts): the pins, the list, the thread, the ink and
   the server all read it there. */
const comment = (id: string, over: Partial<ElementComment> = {}): ElementComment => ({
  ...{ id, canvasId: 'c', pageId: 'p', x: 0, y: 0, snippet: '', from: 'Maya', text: id, at: 1 },
  ...over,
})
const asked = { forAgent: true, targetAgent: 'Claude Code' }
const taken = (claimedAt: number, claimedBy = 'Claude Code') => ({ ...asked, claimedBy, claimedAt })
const says = (list: ElementComment[]) =>
  Object.fromEntries([...agentWork(list)].map(([id, { is, agent }]) => [id, `${agent} ${is}`]))

describe('where each comment stands with its agent', () => {
  it('is on the first one it took, whatever the order of the list, and the others are next', () => {
    const list = [comment('c', taken(30)), comment('a', taken(10)), comment('b', taken(20)), comment('free')]
    expect(says(list)).toEqual({ a: 'Claude Code on', b: 'Claude Code next', c: 'Claude Code next' })
    expect(says([...list].reverse())).toEqual(says(list))
    expect(commentInHand(list, 'claude code')?.id).toBe('a')
  })

  it('goes to the next one when the first is solved or failed, and to none after the last', () => {
    const list = [comment('a', taken(10)), comment('b', taken(20)), comment('c', taken(30))]
    list[0]!.resolvedAt = 40
    list[1]!.failedAt = 41
    expect(says(list)).toEqual({ b: 'Claude Code failed', c: 'Claude Code on' })
    list[2]!.resolvedAt = 42
    expect(commentInHand(list, 'Claude Code')).toBeUndefined()
  })

  it('each agent has its own, and one that waits is on none', () => {
    const list = [comment('a', taken(10)), comment('b', taken(5, 'Diazo')), comment('w', asked)]
    expect(says(list)).toEqual({ a: 'Claude Code on', b: 'Diazo on', w: 'Claude Code waiting' })
  })

  it('two taken at the same moment have one order for everybody', () => {
    const list = [comment('b', taken(10)), comment('a', taken(10))]
    expect(commentInHand(list, 'Claude Code')?.id).toBe('a')
    expect(commentInHand([...list].reverse(), 'Claude Code')?.id).toBe('a')
  })

  it('an answer changes nothing, and one that failed by itself is its comment that failed', () => {
    const root = comment('a', taken(10))
    expect(says([root, comment('r', { parentId: 'a', at: 50 })])).toEqual({ a: 'Claude Code on' })
    const old = comment('r', { parentId: 'a', ...taken(10, 'Diazo'), failedAt: 60 })
    const work = agentWork([comment('a'), old]).get('a')
    expect(work).toMatchObject({ is: 'failed', agent: 'Diazo', request: { id: 'r' } })
  })

  it('one that its agent did not do says so, with the last words of that agent and of nobody else', () => {
    const { forAgent: _, ...left } = { ...taken(10), failedAt: 20 }
    const answer = (id: string, from: string, at: number) => comment(id, { parentId: 'a', from, at })
    const answers = [answer('late', 'claude code', 21), answer('early', 'Claude Code', 12), answer('noe', 'Noé', 30)]
    const list = [comment('a', left), ...answers, comment('b', taken(20))]
    expect(agentWork(list).get('a')).toMatchObject({ is: 'not-done', agent: 'Claude Code', answer: { id: 'late' } })
    /* the agent is on the next one */
    expect(commentInHand(list, 'Claude Code')?.id).toBe('b')
    /* a run that ended by itself gives its reason, and a new ask starts again */
    expect(says([comment('a', { ...left, failureReason: 'It stopped.' })])).toEqual({ a: 'Claude Code failed' })
    expect(says([comment('a', asked), ...answers])).toEqual({ a: 'Claude Code waiting' })
    expect(says([comment('a', { ...left, resolvedAt: 40 })])).toEqual({})
  })

  it('counts from the ask, else from the words, and knows what nobody began', () => {
    const waits = agentWork([comment('a', { ...asked, reviewId: 'ask-1', at: 5 })]).get('a')!
    expect(askedAt(waits, [])).toBe(5)
    const gone = agentWork([comment('a', { ...asked, failedAt: 9, failureReason: UNTAKEN_REASON })]).get('a')!
    expect([gone.is, neverBegan(gone)]).toEqual(['failed', true])
  })
})
