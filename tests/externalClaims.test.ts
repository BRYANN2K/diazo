import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Review } from '../shared/reviewInk.ts'
import type { ElementComment, ServerMessage } from '../shared/types.ts'
import type { LeaseRow } from '../server/runQueue.ts'

/**
 * An outside agent's claim on a card (docs/runs.md, Outside agents) is kept on
 * its run's row: claimed_by, the agent's user and a lease its tool calls push
 * on. After a restart it is read back, so the card stays with the agent, and
 * it is still released CLAIM_IDLE_MS after the agent's last call.
 */

const mocks = vi.hoisted(() => ({ pickModel: vi.fn() }))

vi.mock('../server/db/persist.ts', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return Object.fromEntries(
    Object.entries(actual).map(([key, value]) => [key, typeof value === 'function' ? async () => undefined : value]),
  )
})
vi.mock('../server/agentModel.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../server/agentModel.ts')>()),
  pickModel: mocks.pickModel,
}))

const actions = await import('../server/actions.ts')
const runs = await import('../server/runs.ts')
const externalRuns = await import('../server/externalRuns.ts')
const runFrames = await import('../server/runFrames.ts')
const { queueDeps, claimHolder } = await import('../server/runQueue.ts')
const { store } = await import('../server/store.ts')
const { agentRunner } = await import('../server/residentRunner.ts')

const { canBeAsked, newAskId } = await import('../shared/asks.ts')
const { askNote } = await import('../server/askNotes.ts')
const { onCanvasEvent } = await import('../server/events.ts')

const AGENT = 'Claude Code'
const T0 = Date.UTC(2026, 11, 21, 9, 0, 0)

/** The claim columns of the rows, as the database would hold them. */
let rows = new Map<string, LeaseRow>()
let canvasId = ''

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(T0)
  runs._resetRuns()
  externalRuns._resetExternalRuns()
  const ignore = (_canvasId: string, _msg: ServerMessage) => {}
  actions.wire(ignore, () => {})
  runs.wireRuns(ignore)
  runs.runDeps.saveRun = async () => {}
  runs.runDeps.saveEvent = async () => {}
  mocks.pickModel.mockResolvedValue(undefined) /* the resident never takes the card */
  rows = new Map()
  queueDeps.setClaim = async (runId, agent, holder, until) => {
    const run = runs.getRun(runId)!
    rows.set(runId, {
      id: runId,
      canvasId: run.canvasId,
      kind: run.kind,
      agent: run.agent,
      state: 'running',
      attempt: run.attempt,
      createdAt: run.createdAt,
      startedAt: run.startedAt ?? null,
      leaseUntil: until,
      leaseOwner: holder,
      claimedBy: agent,
      taskId: run.taskId ?? null,
      chatMessageId: null,
    })
  }
  queueDeps.renewClaim = async (runId, agent, until) => {
    const row = rows.get(runId)
    if (row?.claimedBy === agent) row.leaseUntil = until
  }
  queueDeps.clearClaim = async (runId, agent) => {
    if (rows.get(runId)?.claimedBy === agent) rows.delete(runId)
  }
  canvasId = store.createCanvas('claims', 'ann').id
})

afterEach(async () => {
  vi.useRealTimers()
  await agentRunner.idle()
})

const flush = async () => {
  await runs.flushRuns()
  await new Promise((resolve) => setImmediate(resolve))
}

describe('a claimed card across a restart (AC-7)', () => {
  it('is written on its row, read back at boot, and still released after CLAIM_IDLE_MS of silence', async () => {
    const card = actions.addQueuedCard(canvasId, 'Design a pricing page', 'Ann', undefined, [], 'ann')!
    await agentRunner.idle()
    const actor = { ...actions.resolveActor({ name: AGENT, kind: 'agent' }), owner: 'Ann' }
    const claimed = actions.claimCard(canvasId, runs.runForTask(card.id)!.id, actor, 'ann')
    if ('error' in claimed) throw new Error(claimed.error)
    const runId = claimed.run.id
    await flush()
    expect(rows.get(runId)).toMatchObject({
      claimedBy: AGENT,
      leaseOwner: claimHolder('ann'),
      leaseUntil: T0 + externalRuns.CLAIM_IDLE_MS,
    })

    /* its calls push the lease on, spaced out */
    vi.setSystemTime(T0 + 10_000)
    externalRuns.seen(canvasId, AGENT)
    await flush()
    expect(rows.get(runId)?.leaseUntil).toBe(T0 + externalRuns.CLAIM_IDLE_MS)
    const lastCall = T0 + externalRuns.CLAIM_SAVE_MS + 15_000
    vi.setSystemTime(lastCall)
    externalRuns.seen(canvasId, AGENT)
    await flush()
    expect(rows.get(runId)?.leaseUntil).toBe(lastCall + externalRuns.CLAIM_IDLE_MS)

    /* a restart: the registry and the live claims are gone; boot reads the
       runs, then the claims, back */
    const saved = { ...runs.getRun(runId)! }
    runs._resetRuns()
    externalRuns._resetExternalRuns()
    runs.runDeps.loadActionable = async () => [{ run: saved, seq: 3 }]
    await runs.hydrateRuns()
    expect(runs.getRun(runId)?.state).toBe('running') /* not failed as interrupted */
    externalRuns.hydrateClaims([...rows.values()])
    expect(externalRuns.claimOf(canvasId, AGENT)?.id).toBe(runId)
    expect(externalRuns.holderOf(runId)).toEqual({ agent: AGENT, ownerId: 'ann' })

    /* the grace still counts from the agent's last call before the restart */
    expect(externalRuns.idleClaims(lastCall + externalRuns.CLAIM_IDLE_MS - 1)).toEqual([])
    expect(externalRuns.idleClaims(lastCall + externalRuns.CLAIM_IDLE_MS)).toEqual([{ canvasId, agent: AGENT }])
    vi.setSystemTime(lastCall + externalRuns.CLAIM_IDLE_MS)
    actions.endAgentTasks(canvasId, AGENT)
    expect(runs.getRun(runId)).toMatchObject({ state: 'queued', attempt: 2 })
    await flush()
    expect(rows.has(runId)).toBe(false)
    expect(externalRuns.takeNotes(canvasId, AGENT).join('\n')).toContain('CARD RELEASED')
  })

  it('an agent that comes back after the restart keeps its card and finishes it', async () => {
    const card = actions.addQueuedCard(canvasId, 'Add a footer', 'Ann', undefined, [], 'ann')!
    await agentRunner.idle()
    const actor = { ...actions.resolveActor({ name: AGENT, kind: 'agent' }), owner: 'Ann' }
    const claimed = actions.claimCard(canvasId, runs.runForTask(card.id)!.id, actor, 'ann')
    if ('error' in claimed) throw new Error(claimed.error)
    await flush()
    externalRuns._resetExternalRuns()
    externalRuns.hydrateClaims([...rows.values()])

    vi.setSystemTime(T0 + externalRuns.CLAIM_IDLE_MS - 1_000)
    externalRuns.seen(canvasId, AGENT) /* back just in time */
    expect(externalRuns.idleClaims(T0 + externalRuns.CLAIM_IDLE_MS + 1_000)).toEqual([])
    const done = actions.finishClaimedCard(canvasId, claimed.run.id, actor, 'ann', 'done', 'Footer added.')
    expect('error' in done).toBe(false)
    expect(runs.getRun(claimed.run.id)?.state).toBe('done')
    await flush()
    expect(rows.has(claimed.run.id)).toBe(false)
  })
})

describe('an ask on comments is one run', () => {
  const ANN = { id: 'ann', name: 'Ann' }
  const NOE = { id: 'noe', name: 'Noé' }
  const HERS = { name: AGENT, account: 'ann' }
  const MINUTE = 60_000
  let frameId = ''
  let asks = 0

  const by = (name: string) => actions.resolveActor({ name, kind: 'user' })
  /** What her agent does over MCP carries her account. */
  const asAgent = (account = 'ann') =>
    externalRuns.actingFor(actions.resolveActor({ name: AGENT, kind: 'agent' }), account)
  const now = (comment: ElementComment) => actions.findComment(comment.id)!
  const standing = (runId: string) => runs.getRun(runId)!.asked!.comments.map(({ label, is }) => `${label}: ${is}`)

  async function leave(...texts: string[]): Promise<ElementComment[]> {
    const made: ElementComment[] = []
    for (const text of texts) {
      vi.setSystemTime(Date.now() + 1)
      made.push((await actions.addElementComment(frameId, { x: 20, y: 20, text }, ANN.name, ANN.id))!)
    }
    return made
  }

  /** A person asks the agent, as POST /asks does once the database has the ask. */
  function ask(
    comments: readonly ElementComment[],
    who = ANN,
    agent = AGENT,
    { how, insteadOf }: { how?: 'name'; insteadOf?: string } = {},
  ) {
    const at = actions.nextMoment(canvasId)
    const made: Review = {
      id: newAskId(`t${(asks += 1)}`),
      canvasId,
      pageId: 'page-1',
      status: 'sent',
      authorName: who.name,
      authorUserId: who.id,
      createdAt: at,
      sentAt: at,
    }
    actions.placeAsk(
      made,
      agent,
      comments.map((c) => c.id),
      { ...(how ? { how } : {}), ...(insteadOf ? { insteadOf } : {}) },
    )
    return { ask: made, runId: runs.runOfAsk(made.id)?.id ?? '' }
  }

  const take = (comments: readonly ElementComment[], agent = HERS, person = 'Ann') =>
    actions.takeInHand(canvasId, comments, agent, person)
  const solve = (comment: ElementComment) => {
    vi.setSystemTime(Date.now() + 1)
    return actions.resolveComment(comment.id, AGENT, { user: ANN, agent: asAgent() })
  }

  beforeEach(() => {
    const frame = { name: 'Home', html: '<h1>Home</h1>', x: 0, y: 0, width: 400, height: 300 }
    frameId = actions.createFrame(canvasId, frame, by(ANN.name))!.id
  })

  it('three comments are taken and solved one by one, and the last one ends the run', async () => {
    const comments = await leave('A softer title', 'More air', 'Round corners')
    const { runId } = ask(comments)
    expect(runs.getRun(runId)).toMatchObject({ state: 'queued', owner: { userId: 'ann' }, title: '3 comments' })
    take(comments)
    expect(standing(runId)).toEqual(['A softer title: on', 'More air: next', 'Round corners: next'])
    expect(runs.getRun(runId)!.progress).toEqual({ index: 1, total: 3, label: 'A softer title' })
    solve(comments[0]!)
    expect(standing(runId)).toEqual(['A softer title: done', 'More air: on', 'Round corners: next'])
    solve(comments[1]!)
    expect(runs.getRun(runId)).toMatchObject({ state: 'running', progress: { index: 3, total: 3 } })
    solve(comments[2]!)
    expect(runs.getRun(runId)).toMatchObject({ state: 'done' })
    expect(externalRuns.claimOf(canvasId, AGENT, 'ann')).toBeUndefined()
    expect(externalRuns.takeNotes(canvasId, AGENT)).toEqual([])
  })

  const cannot = (comment: ElementComment, reason = 'The photo is not on this canvas.', agent = HERS) =>
    actions.leaveNotDone(comment.id, agent, { reason })

  it('three comments, one of them not done: it leaves the ask, and the last one ends the run', async () => {
    const [title, air, corners] = await leave('A softer title', 'More air', 'Round corners')
    const { ask: made, runId } = ask([title!, air!, corners!])
    take([title!, air!, corners!])
    solve(title!)
    expect(cannot(air!)).toMatchObject({ answer: { from: AGENT, fromUserId: 'ann', parentId: air!.id } })
    expect(now(air!)).toMatchObject({ claimedBy: AGENT, targetAgent: AGENT, failedAt: expect.any(Number) })
    for (const gone of ['reviewId', 'forAgent', 'failureReason', 'resolvedAt'] as const)
      expect(now(air!)[gone], gone).toBeUndefined()
    expect(standing(runId)).toEqual(['A softer title: done', 'Round corners: on'])
    expect(runs.getRun(runId)).toMatchObject({
      state: 'running',
      title: '2 comments',
      progress: { index: 2, total: 2 },
    })
    /* a new ask counts it, and it wakes nobody */
    expect(canBeAsked(actions.standingOf(now(air!)).is)).toBe(true)
    expect(actions.asksWaitingFor(canvasId, AGENT)).toEqual([])
    solve(corners!)
    expect(runs.getRun(runId)!.state).toBe('done')
    expect(actions.findReview(made.id)!.status).toBe('done')
    expect(externalRuns.claimOf(canvasId, AGENT, 'ann')).toBeUndefined()
  })

  it.each([1, 2])('%i comments, and none of them done: the run is done, and says what it was about', async (n) => {
    const comments = await leave(...['One', 'Two'].slice(0, n))
    const { ask: made, runId } = ask(comments)
    take(comments)
    for (const comment of comments) cannot(comment)
    expect(runs.getRun(runId)).toMatchObject({ state: 'done', title: '1 comment' })
    expect(standing(runId)).toEqual([`${['One', 'Two'][n - 1]}: failed`])
    expect(actions.findReview(made.id)!.status).toBe('done')
    expect(externalRuns.claimOf(canvasId, AGENT, 'ann')).toBeUndefined()
  })

  it('it says so once, and a Stop or a Solve that crosses it ends the comment once', async () => {
    const [one, two, three] = await leave('One', 'Two', 'Three')
    const { runId } = ask([one!, two!, three!])
    take([one!, two!, three!])
    cannot(one!)
    expect(cannot(one!, 'Said again')).not.toHaveProperty('answer')
    expect(actions.commentThread(now(one!)).map((c) => c.text)).toEqual(['One', 'The photo is not on this canvas.'])
    /* solved first */
    actions.resolveComment(two!.id, 'Noé')
    expect(cannot(two!)).toEqual({ stays: 'solved' })
    /* stopped first: the one it left before the Stop keeps its words */
    await actions.stopAsk(runId, NOE.name)
    expect(cannot(three!)).toEqual({ stays: 'free' })
    expect(now(one!).failedAt).toBeDefined()
    /* solved after: nothing is left of it */
    actions.resolveComment(one!.id, 'Noé')
    expect(actions.standingOf(now(one!))).toEqual({ is: 'solved', agent: 'Noé' })
  })

  it('only the agent that has it ends it, and the name alone does not make it that agent', async () => {
    const [comment] = await leave('One')
    expect(cannot(comment!)).toEqual({ stays: 'free' })
    ask([comment!])
    expect(cannot(comment!)).toEqual({ stays: 'free' })
    take([comment!])
    expect(cannot(comment!, 'No', { name: 'Codex', account: 'ann' })).toEqual({ stays: { with: AGENT } })
    expect(cannot(comment!, 'No', { name: AGENT, account: 'noe' })).toEqual({ stays: { with: AGENT } })
    expect(now(comment!).failedAt).toBeUndefined()
    expect(cannot(comment!, 'No', { name: 'claude code ', account: 'ann' })).toHaveProperty('answer')

    const [diazos] = await leave('Two')
    const { ask: made } = ask([diazos!], ANN, 'Diazo')
    actions.takeAgentCommentsFor(canvasId, 'Diazo', 'ann', undefined, made.id)
    expect(cannot(diazos!, 'No', { name: 'Diazo', account: 'ann' })).toEqual({ stays: { with: 'Diazo' } })
  })

  it('asked again after it, the comment is as any one that waits, and its answer stays', async () => {
    const [comment] = await leave('One')
    ask([comment!])
    take([comment!])
    cannot(comment!)
    const { runId } = ask([comment!], NOE, AGENT, { how: 'name' })
    expect(now(comment!)).toMatchObject({ forAgent: true, targetAgent: AGENT })
    for (const gone of ['claimedBy', 'failedAt'] as const) expect(now(comment!)[gone], gone).toBeUndefined()
    expect(runs.getRun(runId)!.state).toBe('queued')
    expect(actions.asksWaitingFor(canvasId, AGENT)).toHaveLength(1)
    expect(actions.commentThread(now(comment!))).toHaveLength(2)
  })

  it('what the agent says and writes goes in the run it has in hand', async () => {
    const comments = await leave('A softer title')
    const { runId } = ask(comments)
    take(comments)
    externalRuns.agentStatus({ canvasId, agent: AGENT, owner: { userId: 'ann', name: 'Ann' } }, 'Softening it')
    actions.updateFrame(frameId, { html: '<h1>Softer</h1>' }, asAgent())
    expect(runs.canvasRuns(canvasId).map((run) => run.id)).toEqual([runId])
    expect(runs.getRun(runId)!.frameIds).toEqual([frameId])
    expect(externalRuns.claimedRunOf(canvasId, asAgent())).toBe(runId)
    /* nobody is asked to review them */
    expect(runFrames.pendingFrames(canvasId)).toEqual({})
  })

  it.each([
    ['nothing', false],
    ['the frame', true],
  ])('Stop after the first one, when it wrote %s', async (_what, isWritten) => {
    const [title, air, corners] = await leave('A softer title', 'More air', 'Round corners')
    const { ask: made, runId } = ask([title!, air!, corners!])
    take([title!, air!, corners!])
    if (isWritten) actions.updateFrame(frameId, { html: '<h1>Softer</h1>' }, asAgent())
    solve(title!)
    await actions.stopAsk(runId, NOE.name)
    expect(runs.getRun(runId)).toMatchObject({
      state: 'stopped',
      asked: { stopped: { by: 'Noé', changed: isWritten } },
    })
    expect(standing(runId)).toEqual(['A softer title: done', 'More air: on', 'Round corners: next'])
    expect(now(title!).resolvedBy).toBe(AGENT)
    for (const free of [air!, corners!]) expect(actions.standingOf(now(free))).toEqual({ is: 'free' })
    expect(actions.asksWaitingFor(canvasId, AGENT)).toEqual([])
    /* the next tool says it once, and a late resolve_comment names who stopped it */
    expect(actions.stoppedOn(now(air!), HERS)?.asked?.stopped?.by).toBe('Noé')
    expect(externalRuns.takeNotes(canvasId, AGENT, 'ann').join()).toContain('Noé')
    expect(externalRuns.takeNotes(canvasId, AGENT, 'ann')).toEqual([])
    /* asked once more, it may close it again */
    const again = ask([air!])
    expect(again.ask.id).not.toBe(made.id)
    expect(actions.stoppedOn(now(air!), HERS)).toBeUndefined()
  })

  it('Stop before the agent comes: nobody is asked, and it hears of it only when it had read the ask', async () => {
    const [one, two] = await leave('One', 'Two')
    await actions.stopAsk(ask([one!]).runId, NOE.name)
    expect(actions.standingOf(now(one!))).toEqual({ is: 'free' })
    expect(askNote(canvasId, HERS)).toBeUndefined()
    expect(externalRuns.takeNotes(canvasId, AGENT, 'ann')).toEqual([])

    const { runId } = ask([two!])
    expect(askNote(canvasId, HERS)).toContain('ASKED OF YOU')
    await actions.stopAsk(runId, NOE.name)
    expect(externalRuns.takeNotes(canvasId, AGENT, 'ann')).toHaveLength(1)
  })

  it('after ten minutes of silence it waits for the agent again, with a new time, once', async () => {
    const comments = await leave('One', 'Two')
    const { ask: made, runId } = ask(comments)
    expect(askNote(canvasId, HERS)).toContain('ASKED OF YOU')
    take(comments)
    solve(comments[0]!)
    const lastCall = Date.now()
    externalRuns.seen(canvasId, undefined, 'ann') /* a tool that is told no name */
    actions.releaseIdleClaims(lastCall + 10 * MINUTE - 1)
    expect(runs.getRun(runId)!.state).toBe('running')

    const { sentAt } = made
    const events: string[] = []
    const stop = onCanvasEvent((_, e) => void events.push(e.type))
    vi.setSystemTime(lastCall + 10 * MINUTE)
    actions.releaseIdleClaims()
    stop()
    /* the ask is not a new one: no email and no webhook a second time */
    expect(events).toEqual([])
    expect(runs.getRun(runId)).toMatchObject({ state: 'queued', attempt: 2 })
    expect(standing(runId)).toEqual(['One: done', 'Two: next'])
    expect(now(comments[1]!)).toMatchObject({ targetAgent: AGENT, reviewId: made.id })
    expect(now(comments[1]!).claimedBy).toBeUndefined()
    const [waiting] = actions.asksWaitingFor(canvasId, AGENT)
    expect(waiting!.ask.sentAt).toBeGreaterThan(sentAt!)
    /* nothing moves the time a second time */
    const { sentAt: once } = waiting!.ask
    vi.setSystemTime(lastCall + 30 * MINUTE)
    actions.releaseIdleClaims()
    expect(actions.asksWaitingFor(canvasId, AGENT)[0]!.ask.sentAt).toBe(once)

    expect(externalRuns.takeNotes(canvasId, AGENT, 'ann').join()).toContain('COMMENTS RELEASED')
    expect(askNote(canvasId, HERS)).toContain('ASKED OF YOU')
    take([comments[1]!])
    expect(runs.getRun(runId)!.state).toBe('running')
  })

  it('stays with its agent across a restart, and the ten minutes count from its last call', async () => {
    const comments = await leave('One', 'Two')
    const { runId } = ask(comments)
    take(comments)
    await flush()
    const lastCall = Date.now()
    const saved = runs.getRun(runId)!
    runs._resetRuns()
    externalRuns._resetExternalRuns()
    runs.runDeps.loadActionable = async () => [{ run: saved, seq: 3 }]
    await runs.hydrateRuns()
    externalRuns.hydrateClaims([...rows.values()])
    expect(runs.getRun(runId)!.state).toBe('running')
    expect(externalRuns.holderOf(runId)).toEqual({ agent: AGENT, ownerId: 'ann' })
    expect(externalRuns.idleClaims(lastCall + 10 * MINUTE - 1)).toEqual([])
    expect(externalRuns.idleClaims(lastCall + 10 * MINUTE)).toEqual([{ canvasId, agent: AGENT }])
    solve(comments[0]!)
    expect(standing(runId)).toEqual(['One: done', 'Two: on'])
  })

  it('an agent has one thing in hand: a card first, then the ask', async () => {
    const card = actions.addQueuedCard(canvasId, 'A pricing page', 'Ann', undefined, [], 'ann')!
    const cardRun = runs.runForTask(card.id)!.id
    actions.claimCard(canvasId, cardRun, asAgent(), 'ann')
    const comments = await leave('One')
    const { runId } = ask(comments)
    expect(take(comments)).toMatchObject({ busy: { id: cardRun }, left: [{ id: comments[0]!.id }] })
    expect(runs.getRun(runId)!.state).toBe('queued')
    const before = externalRuns.claimOf(canvasId, AGENT, 'ann')
    expect(askNote(canvasId, HERS)).toContain('one thing in hand')
    actions.finishClaimedCard(canvasId, cardRun, asAgent(), 'ann', 'done', 'Done.')
    expect(askNote(canvasId, HERS, before)).toContain('ASKED OF YOU')

    take(comments)
    const other = actions.addQueuedCard(canvasId, 'A footer', 'Ann', undefined, [], 'ann')!
    const refused = actions.claimCard(canvasId, runs.runForTask(other.id)!.id, asAgent(), 'ann')
    expect(refused).toMatchObject({ error: expect.stringContaining('resolve_comment') })
  })

  it('a card forgotten for an hour locks nobody out', async () => {
    const card = actions.addQueuedCard(canvasId, 'A pricing page', 'Ann', undefined, [], 'ann')!
    actions.claimCard(canvasId, runs.runForTask(card.id)!.id, asAgent(), 'ann')
    vi.setSystemTime(Date.now() + 60 * MINUTE)
    actions.releaseIdleClaims()
    const comments = await leave('One')
    expect(take(comments)).toEqual({ left: [] })
    expect(now(comments[0]!).claimedBy).toBe(AGENT)
  })

  it('told in its own window, the run starts as it takes, for the person of its account, and nobody sent it', async () => {
    const comments = await leave('One', 'Two')
    /* what emails and webhooks listen to: nothing leaves for it */
    const events: string[] = []
    const stop = onCanvasEvent((_, e) => void events.push(e.type))
    take(comments, { name: AGENT, account: 'noe' }, NOE.name)
    stop()
    expect(events).toEqual([])
    const [run] = runs.canvasRuns(canvasId)
    expect(run).toMatchObject({ state: 'running', agent: AGENT, owner: { userId: 'noe', name: 'Noé' } })
    const written = actions.findReview(run!.asked!.id)!
    expect(written).toMatchObject({ status: 'sent', authorName: 'Noé', authorUserId: 'noe' })
    expect(written.sentAt).toBeUndefined()
    expect(now(comments[1]!)).toMatchObject({ reviewId: written.id, targetAgent: AGENT, claimedBy: AGENT })
  })

  it('two people at the same moment are two runs, done one after the other', async () => {
    const [one, two] = await leave('One', 'Two')
    const hers = ask([one!])
    const his = ask([two!], NOE)
    expect(runs.getRun(his.runId)!.owner.name).toBe('Noé')
    expect(take([one!, two!]).left.map((c) => c.id)).toEqual([two!.id])
    expect([hers, his].map(({ runId }) => runs.getRun(runId)!.state)).toEqual(['running', 'queued'])
  })

  describe('two agents of one name, that work for two people', () => {
    const HIS = { name: AGENT, account: 'ben' }
    const TOOK_NONE = { left: [] }

    it('the run is of the one that takes first: the other gets nothing of it, and Stop is told to one', async () => {
      const comments = await leave('One', 'Two', 'Three', 'Four')
      const { runId } = ask(comments, NOE)
      take(comments.slice(0, 2))
      expect(askNote(canvasId, HIS)).toBeUndefined()
      expect(take(comments, HIS, 'Ben')).toEqual(TOOK_NONE)
      expect(externalRuns.claimOf(canvasId, AGENT, 'ben')).toBeUndefined()
      expect(comments.map((c) => actions.isWithNamesake(now(c), HIS))).toEqual([true, true, true, true])

      /* what each says goes in its own run */
      const says = (id: string, name: string, words: string) =>
        externalRuns.agentStatus({ canvasId, agent: AGENT, owner: { userId: id, name } }, words)!.id
      expect(says('ann', 'Ann', 'Hers')).toBe(runId)
      expect(says('ben', 'Ben', 'His')).not.toBe(runId)

      const events: string[] = []
      actions.wire(
        (_, message) => void (message.type === 'comment' && events.push(message.comment.id)),
        () => {},
      )
      await actions.stopAsk(runId, NOE.name)
      expect(events.sort()).toEqual(comments.map((c) => c.id).sort())
      expect(externalRuns.takeNotes(canvasId, AGENT, 'ben')).toEqual([])
      expect(externalRuns.takeNotes(canvasId, AGENT, 'ann')).toHaveLength(1)
    })

    it('a run ends with its last comment, and the agent hears once of the part it did not take', async () => {
      const comments = await leave('One', 'Two', 'Three', 'Four')
      const { runId } = ask(comments, NOE)
      expect(askNote(canvasId, HERS)).toContain('ASKED OF YOU')
      take(comments.slice(0, 2))
      solve(comments[0]!)
      expect(askNote(canvasId, HERS)).toBeUndefined()
      solve(comments[1]!)
      expect(runs.getRun(runId)!.state).toBe('running')
      expect(askNote(canvasId, HERS)).toContain('STILL ASKED OF YOU: 2 comments')
      expect(askNote(canvasId, HERS)).toBeUndefined()
      take(comments)
      solve(comments[2]!)
      solve(comments[3]!)
      expect(runs.getRun(runId)!.state).toBe('done')
    })

    it('after ten minutes without a call from the one, the other can take what is left', async () => {
      const comments = await leave('One', 'Two')
      const [mine] = await leave('Of Ben')
      const { runId } = ask(comments, NOE)
      take(comments)
      take([mine!], HIS, 'Ben')
      const his = externalRuns.claimOf(canvasId, AGENT, 'ben')!.id
      vi.setSystemTime(Date.now() + 10 * MINUTE)
      externalRuns.seen(canvasId, AGENT, 'ben')
      actions.releaseIdleClaims()
      expect([runId, his].map((id) => runs.getRun(id)!.state)).toEqual(['queued', 'running'])
      actions.resolveComment(mine!.id, AGENT, { user: ANN, agent: asAgent('ben') })
      take(comments, HIS, 'Ben')
      expect(externalRuns.holderOf(runId)).toEqual({ agent: AGENT, ownerId: 'ben' })
    })
  })

  it('a comment that is deleted, or given to another agent, leaves the run', async () => {
    const [one, two, three] = await leave('One', 'Two', 'Three')
    const { runId } = ask([one!, two!, three!])
    take([one!, two!, three!])
    solve(one!)
    actions.deleteDrawing(now(two!))
    expect(runs.getRun(runId)!.progress).toEqual({ index: 2, total: 2, label: 'Three' })
    ask([three!], ANN, 'Codex', { how: 'name' })
    expect(runs.getRun(runId)).toMatchObject({ state: 'done', title: '1 comment' })
    expect(externalRuns.claimOf(canvasId, AGENT, 'ann')).toBeUndefined()
  })

  const giveToDiazo = (comments: readonly ElementComment[], who = NOE) =>
    ask(comments, who, 'Diazo', { insteadOf: 'claude code' })
  const HERS_CONNECTION = externalRuns.oauthConnection('ann', 'client-1')
  const reason = async (runId: string) => {
    const [last] = await runs.readEventsOfTypes(runId, ['state'], { last: 1 })
    return last?.type === 'state' ? last.payload.reason : undefined
  }

  it('that nobody took waits from the moment it was made, and nothing moves it', async () => {
    const { ask: made, runId } = ask(await leave('One'))
    const { sentAt } = made
    vi.setSystemTime(Date.now() + 24 * MINUTE)
    actions.releaseIdleClaims()
    expect(runs.getRun(runId)).toMatchObject({ state: 'queued', attempt: 1 })
    expect(runs.getRun(runId)!.asked!.disconnected).toBeUndefined()
    expect(actions.sentAtOf(actions.findReview(made.id)!)).toBe(sentAt)
    /* a connection that took nothing says nothing of it */
    actions.connectionTakenAway(HERS_CONNECTION)
    expect(runs.getRun(runId)!.asked!.disconnected).toBeUndefined()
  })

  it('one of three goes to Diazo while the agent is away: it goes on with the two others', async () => {
    const [one, two, three] = await leave('One', 'Two', 'Three')
    const { runId } = ask([one!, two!, three!])
    take([one!, two!, three!])
    actions.updateFrame(frameId, { html: '<h1>Softer</h1>' }, asAgent())
    vi.setSystemTime(Date.now() + 10 * MINUTE)
    actions.releaseIdleClaims()
    const given = giveToDiazo([two!])
    expect(standing(runId)).toEqual(['One: next', 'Three: next'])
    expect(runs.getRun(runId)).toMatchObject({ state: 'queued', title: '2 comments' })
    expect(runs.getRun(given.runId)).toMatchObject({ agent: 'Diazo', owner: { userId: 'noe' }, title: '1 comment' })
    /* what the agent wrote stays */
    expect(store.getFrame(frameId)!.html).toContain('Softer')

    /* it comes back, and reads who has it, once. Another person's agent does not read it */
    expect(askNote(canvasId, { name: AGENT, account: 'ben' })).not.toContain('NOT YOURS')
    const note = askNote(canvasId, HERS)!
    expect(note).toContain('NOT YOURS ANY MORE')
    expect(note).toMatch(/Noé.+gave comment .+Diazo/)
    expect(askNote(canvasId, HERS) ?? '').not.toContain('NOT YOURS')
    expect(take([one!, two!, three!]).left).toEqual([])
    expect(standing(runId)).toEqual(['One: on', 'Three: next'])
    expect(now(two!)).toMatchObject({ targetAgent: 'Diazo', reviewId: given.ask.id })
    expect(now(two!).claimedBy).toBeUndefined()
    solve(one!)
    solve(three!)
    expect(runs.getRun(runId)).toMatchObject({ state: 'done', title: '2 comments' })
  })

  it('all of them go to Diazo: the run ends and says who has them, and the agent is not told to take them', async () => {
    const comments = await leave('One', 'Two')
    const { runId } = ask(comments)
    take(comments)
    vi.setSystemTime(Date.now() + 10 * MINUTE)
    actions.releaseIdleClaims()
    giveToDiazo(comments)
    expect(runs.getRun(runId)).toMatchObject({ state: 'stopped', asked: { given: { by: 'Noé', to: 'Diazo' } } })
    expect(await reason(runId)).toBe('Noé gave its comments to Diazo.')
    expect(externalRuns.takeNotes(canvasId, AGENT, 'ann')).toEqual([])
    expect(askNote(canvasId, HERS)).toContain('What you changed stays')
  })

  it('one that nobody had begun: the agent that comes reads who has it, and has nothing to stop', async () => {
    const comments = await leave('One')
    ask(comments)
    giveToDiazo(comments)
    const note = askNote(canvasId, HERS)!
    expect(note).toContain('NOT YOURS ANY MORE')
    expect(note).not.toContain('Stop working')
    expect(note).not.toContain('ASKED OF YOU')
  })

  it('one it never took, beside one it had begun: only that one is to be stopped', async () => {
    const [one, two] = await leave('One', 'Two')
    ask([one!, two!])
    take([one!])
    vi.setSystemTime(Date.now() + 10 * MINUTE)
    actions.releaseIdleClaims()
    giveToDiazo([one!, two!])
    const lines = askNote(canvasId, HERS)!.split('\n')
    expect(lines.find((line) => line.includes(one!.id))).toContain('Stop working on it')
    expect(lines.find((line) => line.includes(two!.id))).toContain('Leave it: neither answer')
  })

  it('another agent named instead: the first is told of the one it had begun, and of no other', async () => {
    const [one, two] = await leave('One', 'Two')
    ask([one!, two!])
    take([one!])
    vi.setSystemTime(Date.now() + 10 * MINUTE)
    actions.releaseIdleClaims()
    ask([one!, two!], ANN, 'Gemini', { how: 'name' })
    const note = askNote(canvasId, HERS)!
    expect(note).toContain(`gave comment ${one!.id}`)
    expect(note).not.toContain(two!.id)
  })

  it('an agent that took it in time keeps it, and one that Diazo has is not taken again', async () => {
    const [one, two] = await leave('One', 'Two')
    ask([one!, two!])
    take([one!])
    const given = giveToDiazo([one!, two!])
    expect(now(one!).claimedBy).toBe(AGENT)
    expect(standing(given.runId)).toEqual(['Two: next'])
    expect(giveToDiazo([two!], ANN).runId).toBe('')
    expect(now(two!).reviewId).toBe(given.ask.id)
  })

  it('its connection is taken away: they wait at once, the run says why, until that agent calls again', async () => {
    const comments = await leave('One', 'Two', 'Three')
    const { runId } = ask(comments)
    take(comments)
    externalRuns.seen(canvasId, AGENT, 'ann', HERS_CONNECTION)
    solve(comments[0]!)
    const { sentAt } = actions.findReview(runs.getRun(runId)!.asked!.id)!

    /* another person's, and another one of hers */
    actions.connectionTakenAway(externalRuns.oauthConnection('noe', 'client-1'))
    actions.connectionTakenAway(externalRuns.oauthConnection('ann', 'client-2'))
    expect(runs.getRun(runId)!.state).toBe('running')

    vi.setSystemTime(Date.now() + 1)
    actions.connectionTakenAway(HERS_CONNECTION)
    expect(runs.getRun(runId)).toMatchObject({ state: 'queued', asked: { disconnected: true, account: 'ann' } })
    expect(standing(runId)).toEqual(['One: done', 'Two: next', 'Three: next'])
    expect(now(comments[1]!)).toMatchObject({ targetAgent: AGENT })
    expect(now(comments[1]!).claimedBy).toBeUndefined()
    expect(actions.findReview(runs.getRun(runId)!.asked!.id)!.sentAt).toBeGreaterThan(sentAt!)

    askNote(canvasId, { name: AGENT, account: 'noe' })
    expect(runs.getRun(runId)!.asked!.disconnected).toBe(true)
    expect(externalRuns.takeNotes(canvasId, AGENT, 'ann').join()).toContain('your connection was taken away')
    askNote(canvasId, HERS)
    expect(runs.getRun(runId)!.asked!.disconnected).toBeUndefined()
    take(comments)
    expect(runs.getRun(runId)!.state).toBe('running')
  })

  it('two people with an agent of one name: the one that is disconnected lets go of its own alone', async () => {
    const [hers, his] = await leave('Hers', 'His')
    const first = ask([hers!])
    const second = ask([his!], NOE)
    take([hers!])
    take([his!], { name: AGENT, account: 'noe' }, NOE.name)
    externalRuns.seen(canvasId, AGENT, 'ann', HERS_CONNECTION)
    externalRuns.seen(canvasId, AGENT, 'noe', externalRuns.keyConnection('k1'))
    /* a call that names nobody does not say which agent this connection is */
    externalRuns.seen(canvasId, undefined, 'noe', externalRuns.keyConnection('k2'))
    actions.connectionTakenAway(externalRuns.keyConnection('k2'))
    expect(runs.getRun(second.runId)!.state).toBe('running')
    actions.connectionTakenAway(externalRuns.keyConnection('k1'))
    expect([first, second].map(({ runId }) => runs.getRun(runId)!.state)).toEqual(['running', 'queued'])
  })

  it('a card stays with an agent that is disconnected, until its ten minutes', async () => {
    const card = actions.addQueuedCard(canvasId, 'A pricing page', 'Ann', undefined, [], 'ann')!
    const { id: runId } = runs.runForTask(card.id)!
    actions.claimCard(canvasId, runId, asAgent(), 'ann')
    externalRuns.seen(canvasId, AGENT, 'ann', HERS_CONNECTION)
    actions.connectionTakenAway(HERS_CONNECTION)
    expect(runs.getRun(runId)!.state).toBe('running')
  })

  it('when its frame is deleted, the agent is free again', async () => {
    const comments = await leave('One')
    const { runId } = ask(comments)
    take(comments)
    actions.deleteFrame(frameId, by(ANN.name))
    expect(runs.getRun(runId)!.state).toBe('stopped')
    expect(externalRuns.claimOf(canvasId, AGENT, 'ann')).toBeUndefined()
  })
})
