import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { agentWork } from '../shared/agentWork.ts'
import type { Canvas, ElementComment, Frame } from '../shared/types.ts'

/* Replies are persisted and broadcast like any comment; these tests only
   care about what lands in the thread, so both sides are stubbed. */
vi.mock('../server/db/persist.ts', () => ({
  saveFrame: () => {},
  saveFrameNow: async () => {},
  saveCanvas: () => {},
  saveTask: () => {},
  saveFeedback: () => {},
  saveComment: () => {},
  saveCommentNow: async () => {},
  saveActivity: () => {},
  saveDecision: () => {},
  saveProposal: () => {},
  /* a question of an agent writes the ask that it waits in */
  saveReview: () => {},
}))

const actions = await import('../server/actions.ts')
const runs = await import('../server/runs.ts')
const { onCanvasEvent } = await import('../server/events.ts')
const { store } = await import('../server/store.ts')
const { leftOpenNote, replyInThread, settleComments } = await import('../server/resident.ts')
const { diazoCalls, diazoRun } = await import('./diazoSolves.ts')
const { DEFAULT_ROLE_ID, roleName } = await import('../shared/agents.ts')
const { waitsForAnswer } = await import('../shared/questions.ts')

const AGENT = roleName(DEFAULT_ROLE_ID)
const CANVAS = 'canvas-1'
const FRAME: Frame = {
  id: 'f1',
  canvasId: CANVAS,
  name: 'Hero',
  html: '<h1>Hi</h1><p/>',
  x: 0,
  y: 0,
  width: 10,
  height: 10,
  createdAt: 0,
  updatedAt: 0,
  updatedBy: 'alice',
}

beforeEach(() => {
  runs.runDeps.saveRun = async () => {}
  runs.runDeps.saveEvent = async () => {}
  actions.wire(
    () => {},
    () => {},
  )
  actions.hydrateLogs({
    tasks: new Map(),
    feedback: new Map(),
    comments: new Map([[CANVAS, []]]),
    activity: new Map(),
    decisions: new Map(),
    proposals: new Map(),
  })
  vi.spyOn(store, 'getFrame').mockImplementation((id) => (id === FRAME.id ? FRAME : undefined))
  vi.spyOn(store, 'getCanvas').mockImplementation((id) =>
    id === CANVAS ? ({ id, name: 'Site', frames: [FRAME], pages: [] } as unknown as Canvas) : undefined,
  )
  vi.spyOn(store, 'updateFrame').mockImplementation((id, patch) => {
    const f = store.getFrame(id)
    return f ? Object.assign(f, patch) : undefined
  })
})

const actor = () => actions.resolveActor({ name: AGENT, kind: 'agent' })
const run = () => ({ repliedThreads: new Set<string>() })

/** A human asks the resident agent for a change, and the run claims it. */
async function ask(text = `@${DEFAULT_ROLE_ID} make it bigger`) {
  const spot = { selector: 'h1', snippet: '<h1>Hi</h1>', text }
  const root = (await actions.addElementComment(FRAME.id, spot, 'alice', 'alice'))!
  return actions.takeAgentCommentsFor(CANVAS, AGENT, 'alice')[0] ?? root
}

/** What the emails and the webhooks follow, once each: the type of an event and its comment. */
function heard(): string[] {
  const seen: string[] = []
  onTestFinished(
    onCanvasEvent((_canvas, event) => {
      if ('comment' in event) seen.push(`${event.type} ${event.comment.parentId ?? event.comment.id}`)
    }),
  )
  return seen
}

const texts = (id: string) => actions.commentThread(actions.findComment(id)!).map((c) => `${c.from}: ${c.text}`)

describe('the resident agent replying in a thread', () => {
  it('posts the reply under the root as the agent and remembers the thread', async () => {
    const c = await ask()
    const state = run()
    const posted = replyInThread(CANVAS, c.id, 'Which size did you have in mind?', actor(), state)
    expect(posted.ok).toBe(true)
    expect(texts(c.id)).toEqual([
      `alice: @${DEFAULT_ROLE_ID} make it bigger`,
      `${AGENT}: Which size did you have in mind?`,
    ])
    expect(state.repliedThreads.has(c.id)).toBe(true)
    expect(actions.findComment(c.id)?.resolvedAt).toBeUndefined()
  })

  it('never queues work from its own words: a quoted @mention becomes a plain name', async () => {
    const c = await ask()
    const posted = replyInThread(CANVAS, c.id, `You asked "@${DEFAULT_ROLE_ID} make it bigger" — done.`, actor(), run())
    expect(posted.ok).toBe(true)
    expect(texts(c.id)[1]).toBe(`${AGENT}: You asked "${DEFAULT_ROLE_ID} make it bigger" — done.`)
    expect(actions.takeAgentCommentsFor(CANVAS, AGENT, 'alice')).toEqual([])
  })

  it('strips a stacked @@mention too, so a quote cannot slip through as a request', async () => {
    const c = await ask()
    const posted = replyInThread(CANVAS, c.id, `Seen "@@${DEFAULT_ROLE_ID} now" — on it.`, actor(), run())
    expect(posted.ok).toBe(true)
    expect(texts(c.id)[1]).toBe(`${AGENT}: Seen "${DEFAULT_ROLE_ID} now" — on it.`)
    expect(actions.takeAgentCommentsFor(CANVAS, AGENT, 'alice')).toEqual([])
  })

  it("keeps a person's mention whose name starts like an agent's, and queues no agent work", async () => {
    const c = await ask()
    const fan = { id: 'u-fan', name: `${DEFAULT_ROLE_ID} Fan` }
    const posted = replyInThread(CANVAS, c.id, `Done. @${fan.name}, take a look`, actor(), run(), [fan])
    expect(posted.ok).toBe(true)
    expect(texts(c.id)[1]).toBe(`${AGENT}: Done. @${fan.name}, take a look`)
    expect(posted.ok && posted.reply.forAgent).toBeFalsy()
    expect(actions.takeAgentCommentsFor(CANVAS, AGENT, 'alice')).toEqual([])
  })

  it('stays on its own canvas', async () => {
    const c = await ask()
    const posted = replyInThread('canvas-2', c.id, 'Done', actor(), run())
    expect(posted.ok).toBe(false)
    expect(texts(c.id)).toHaveLength(1)
  })

  it('refuses an empty reply or a closed thread', async () => {
    const c = await ask()
    expect(replyInThread(CANVAS, c.id, '  ', actor(), run()).ok).toBe(false)
    actions.resolveComment(c.id, 'alice')
    expect(replyInThread(CANVAS, c.id, 'Done', actor(), run()).ok).toBe(false)
    expect(replyInThread(CANVAS, 'missing', 'Done', actor(), run()).ok).toBe(false)
  })
})

/** Three comments of one person, written in this order whatever their ids. */
async function askThree() {
  const roots: ElementComment[] = []
  for (const [i, text] of ['bigger', 'darker', 'rounder'].entries()) {
    const spot = { selector: 'h1', snippet: '<h1>Hi</h1>', text: `@${DEFAULT_ROLE_ID} ${text}` }
    const root = (await actions.addElementComment(FRAME.id, spot, 'alice', 'alice'))!
    root.at = 1000 + i
    roots.push(root)
  }
  return roots as [ElementComment, ElementComment, ElementComment]
}

const inHand = () => actions.commentInHand(CANVAS, { name: AGENT })?.id
const states = (...comments: ElementComment[]) => {
  const work = agentWork(actions.getComments(CANVAS))
  return comments.map((c) => (c.resolvedAt ? 'solved' : work.get(c.id)?.is))
}

describe('three comments, one after the other', () => {
  it('are taken the oldest first, and solved one by one, each with its own words', async () => {
    const [one, two, three] = await askThree()
    expect(inHand()).toBeUndefined()
    const events = heard()
    const taken = actions.takeAgentCommentsFor(CANVAS, AGENT, 'alice')
    expect(taken.map((c) => c.id)).toEqual([one.id, two.id, three.id])
    const as = { canvasId: CANVAS, by: actor(), run: diazoRun() }
    expect(states(one, two, three)).toEqual(['on', 'next', 'next'])
    expect(inHand()).toBe(one.id)

    await diazoCalls('reply_to_comment', { comment_id: one.id, text: 'The title is 48px.' }, as)
    expect(await diazoCalls('resolve_comment', { comment_id: one.id }, as)).toBe('resolved')
    expect(states(one, two, three)).toEqual(['solved', 'on', 'next'])
    expect(inHand()).toBe(two.id)

    await diazoCalls('reply_to_comment', { comment_id: two.id, text: 'The title is black.' }, as)
    await diazoCalls('resolve_comment', { comment_id: two.id }, as)
    expect(states(one, two, three)).toEqual(['solved', 'solved', 'on'])
    await diazoCalls('reply_to_comment', { comment_id: three.id, text: 'The corners are 12px.' }, as)
    await diazoCalls('resolve_comment', { comment_id: three.id }, as)
    expect(inHand()).toBeUndefined()

    settleComments(CANVAS, taken, as.by, { ok: true, summary: 'All three are done.' }, as.run)
    expect([one, two, three].map((c) => texts(c.id).slice(1))).toEqual([
      [`${AGENT}: The title is 48px.`],
      [`${AGENT}: The title is black.`],
      [`${AGENT}: The corners are 12px.`],
    ])
    expect(events).toEqual([one, two, three].flatMap(({ id }) => [`comment.replied ${id}`, `comment.resolved ${id}`]))
  })

  it('two of the same millisecond have one order, whichever way they came', async () => {
    const [one, two, three] = await askThree()
    for (const c of [one, two, three]) c.at = 1000
    const ids = actions.takeAgentCommentsFor(CANVAS, AGENT, 'alice').map((c) => c.id)
    expect(ids).toEqual([one.id, two.id, three.id].sort())
    expect(inHand()).toBe(ids[0])
  })

  it('a run that ends before the last one leaves that one open, not finished, and says why', async () => {
    const [one, two, three] = await askThree()
    const taken = actions.takeAgentCommentsFor(CANVAS, AGENT, 'alice')
    const as = { canvasId: CANVAS, by: actor(), run: diazoRun() }
    for (const { id } of [one, two]) {
      await diazoCalls('reply_to_comment', { comment_id: id, text: 'Done here.' }, as)
      await diazoCalls('resolve_comment', { comment_id: id }, as)
    }
    const events = heard()
    settleComments(CANVAS, taken, as.by, { ok: false, reason: `${AGENT} ran out of turns.` }, as.run)
    expect(states(one, two, three)).toEqual(['solved', 'solved', 'failed'])
    expect(events).toEqual([`comment.replied ${three.id}`])
    expect(three.failureReason).toBe(`${AGENT} ran out of turns.`)
    expect([one, two, three].map((c) => texts(c.id).at(-1))).toEqual([
      `${AGENT}: Done here.`,
      `${AGENT}: Done here.`,
      `${AGENT}: ${AGENT} ran out of turns.`,
    ])
    expect(one.failedAt).toBeUndefined()
  })

  it('is not closed before its thread says what changed', async () => {
    const c = await ask()
    const as = { canvasId: CANVAS, by: actor(), run: diazoRun() }
    expect(await diazoCalls('resolve_comment', { comment_id: c.id }, as)).toContain('Say what you changed')
    expect(actions.findComment(c.id)?.resolvedAt).toBeUndefined()
  })

  it('a question leaves its comment waiting at once, and the next one is in hand', async () => {
    const [one, two, three] = await askThree()
    const taken = actions.takeAgentCommentsFor(CANVAS, AGENT, 'alice')
    const as = { canvasId: CANVAS, by: actor(), run: diazoRun() }
    await diazoCalls('reply_to_comment', { comment_id: one.id, text: 'How big?', choices: [] }, as)
    expect(states(one, two, three)).toEqual([undefined, 'on', 'next'])
    settleComments(CANVAS, taken, as.by, { ok: false, reason: 'It stopped.' }, as.run)
    expect(states(one, two, three)).toEqual([undefined, 'failed', 'failed'])
    expect(texts(one.id)).toHaveLength(2)
  })

  it('one it says it did not do is over for it: a reason, once, and the next one is in hand', async () => {
    const [one, two, three] = await askThree()
    const taken = actions.takeAgentCommentsFor(CANVAS, AGENT, 'alice')
    const as = { canvasId: CANVAS, by: actor(), run: diazoRun() }
    const events = heard()
    for (const not_done of ['', '  ', '...']) {
      expect(await diazoCalls('resolve_comment', { comment_id: one.id, not_done }, as)).toContain(
        'not_done is the reason',
      )
      expect(states(one, two, three)).toEqual(['on', 'next', 'next'])
    }
    expect(events).toEqual([])
    const reason = `The photo is not on this canvas. @${DEFAULT_ROLE_ID} cannot find it.`
    expect(await diazoCalls('resolve_comment', { comment_id: one.id, not_done: reason }, as)).toContain('stays open')
    expect(events).toEqual([`comment.replied ${one.id}`])
    expect(states(one, two, three)[1]).toBe('on')
    expect(one).toMatchObject({ claimedBy: AGENT, targetAgent: AGENT, failedAt: expect.any(Number) })
    expect([one.forAgent, one.failureReason, one.resolvedAt]).toEqual([undefined, undefined, undefined])
    /* its own name in its own words asks nobody */
    expect(texts(one.id).slice(1)).toEqual([
      `${AGENT}: The photo is not on this canvas. ${DEFAULT_ROLE_ID} cannot find it.`,
    ])
    expect(actions.takeAgentCommentsFor(CANVAS, AGENT, 'alice')).toEqual([])

    /* what is left is named without it, and the end of the run adds nothing to it */
    const note = leftOpenNote(taken)!
    expect(note).toContain(two.id)
    expect(note).not.toContain(one.id)
    settleComments(CANVAS, taken, as.by, { ok: false, reason: 'It stopped.' }, as.run)
    expect([one, two, three].map((c) => c.failureReason)).toEqual([undefined, 'It stopped.', 'It stopped.'])
    expect(texts(one.id)).toHaveLength(2)
  })

  it('names to the agent what it left open, and not what it asked about', async () => {
    const [one, two, three] = await askThree()
    const taken = actions.takeAgentCommentsFor(CANVAS, AGENT, 'alice')
    const run = diazoRun()
    actions.resolveComment(one.id, AGENT)
    await diazoCalls(
      'reply_to_comment',
      { comment_id: two.id, text: 'How big?', choices: [] },
      {
        canvasId: CANVAS,
        by: actor(),
        run,
      },
    )
    const note = leftOpenNote(taken)
    expect(note).toContain(three.id)
    for (const { id } of [one, two]) expect(note).not.toContain(id)
    actions.resolveComment(three.id, AGENT)
    expect(leftOpenNote(taken)).toBeUndefined()
  })
})

describe('settling the comments a run was about', () => {
  it('never closes one the agent left open, though its run ended well: it is not finished, and says so once', async () => {
    const c = await ask()
    settleComments(CANVAS, [c], actor(), { ok: true, summary: 'Raised the heading to 48px.' }, run())
    const root = actions.findComment(c.id)!
    expect(root.resolvedAt).toBeUndefined()
    expect(root.failedAt).toBeDefined()
    expect(root.failureReason).toContain('without closing this comment')
    expect(texts(c.id).slice(1)).toEqual([`${AGENT}: ${root.failureReason}`])
  })

  it('leaves the reason in the thread and marks the comment failed when the run did not', async () => {
    const c = await ask()
    settleComments(CANVAS, [c], actor(), { ok: false, reason: `${AGENT} hit a snag before finishing.` }, run())
    expect(texts(c.id)[1]).toBe(`${AGENT}: ${AGENT} hit a snag before finishing.`)
    const root = actions.findComment(c.id)!
    expect(root.resolvedAt).toBeUndefined()
    expect(root.failedAt).toBeDefined()
    expect(root.failureReason).toContain('hit a snag')
    /* the thread stays open, so a retry can answer in it again */
    expect(actions.openThread(c.id)?.root.id).toBe(c.id)
  })

  it('adds no words to a thread the agent answered and forgot to close', async () => {
    const c = await ask()
    const state = run()
    replyInThread(CANVAS, c.id, 'Set it to 48px; shout if you wanted larger.', actor(), state)
    settleComments(CANVAS, [c], actor(), { ok: true, summary: 'Raised the heading to 48px.' }, state)
    expect(texts(c.id)).toHaveLength(2)
    expect(actions.findComment(c.id)?.failedAt).toBeDefined()
  })

  it('tells a thread once when several of its comments were claimed together', async () => {
    const c = await ask()
    /* an answer that waits by itself is from before DIA-144 */
    const answer = actions.replyToComment(c.id, `@${DEFAULT_ROLE_ID} and bolder`, 'alice', 'alice')!
    Object.assign(answer, { forAgent: true, targetAgent: AGENT })
    const claimed = [c, ...actions.takeAgentCommentsFor(CANVAS, AGENT, 'alice')]
    expect(claimed).toHaveLength(2)
    settleComments(CANVAS, claimed, actor(), { ok: false, reason: 'hit a snag' }, run())
    expect(texts(c.id).filter((line) => line.endsWith('hit a snag'))).toHaveLength(1)
    for (const item of claimed) expect(actions.findComment(item.id)?.failedAt).toBeDefined()
  })

  it('leaves a question waiting when the agent asked and stopped', async () => {
    const c = await ask()
    const state = diazoRun()
    const text = 'Bigger how — the heading, or the whole hero?'
    await diazoCalls(
      'reply_to_comment',
      { comment_id: c.id, text, choices: [] },
      {
        canvasId: CANVAS,
        by: actor(),
        run: state,
      },
    )
    settleComments(CANVAS, [c], actor(), { ok: true, summary: 'Asked which part to enlarge.' }, state)
    const root = actions.findComment(c.id)!
    expect(texts(c.id)).toHaveLength(2)
    expect(root.resolvedAt).toBeUndefined()
    expect(root.claimedBy).toBeUndefined()
    expect(root.forAgent).toBeUndefined()
    expect(root.failedAt).toBeUndefined()
    expect(waitsForAnswer(root)).toBe(true)
    expect(actions.takeAgentCommentsFor(CANVAS, AGENT, 'alice')).toEqual([])
    /* the thread takes their answer. A name in it asks again: tests/commentReplies.test.ts */
    expect(actions.openThread(c.id)?.root.id).toBe(c.id)
  })

  it('leaves a thread the agent closed itself as it is', async () => {
    const c = await ask()
    actions.resolveComment(c.id, AGENT)
    settleComments(CANVAS, [c], actor(), { ok: true, summary: 'Answered above.' }, run())
    expect(texts(c.id)).toHaveLength(1)
    expect(actions.findComment(c.id)?.resolvedBy).toBe(AGENT)
  })
})
