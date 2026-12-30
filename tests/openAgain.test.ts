import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import type { drizzle as pgliteDrizzle } from 'drizzle-orm/pglite'
import { db } from '../server/db/index.ts'
import * as authSchema from '../server/db/auth-schema.ts'
import * as t from '../server/db/schema.ts'
import type { CanvasEvent } from '../server/events.ts'
import { SOLVED_TOGETHER_MS } from '../shared/comments.ts'
import { requireSharedTool } from '../server/tools/registry.ts'
import type { ToolContext } from '../server/tools/types.ts'
import type { Canvas, ElementComment, ServerMessage } from '../shared/types.ts'

/* A solved comment that opens again, on a database of its own and by the real writes: what
   an earlier ask left on it goes, nobody is asked or told, and a start of the server finds
   the same. With people, an agent and a webhook: tests/comments.test.ts. */
vi.mock('../server/db/index.ts', async () => {
  const { PGlite } = await import('@electric-sql/pglite')
  const { drizzle } = await import('drizzle-orm/pglite')
  return { db: drizzle(new PGlite(), { schema: await import('../server/db/schema.ts') }) }
})
const meter = vi.hoisted(() => ({ spent: 0, back: 0 }))
vi.mock('../server/allowance.ts', () => ({
  RESIDENT_TASK_LIMIT: 25,
  consumeResidentTask: async () => {
    meter.spent += 1
    return { ok: true, used: 1, limit: 25 }
  },
  heldTask: (_gate: unknown, userId: string) => userId,
  giveBackResidentTask: async () => {
    meter.back += 1
  },
}))
vi.mock('../server/distill.ts', () => ({ onDecision: () => {} }))

const persist = await import('../server/db/persist.ts')
const actions = await import('../server/actions.ts')
const { onCanvasEvent } = await import('../server/events.ts')
const { settleComments } = await import('../server/resident.ts')
const { store } = await import('../server/store.ts')
const { askAgent } = await import('../server/commentAsks.ts')
const { askOnceMore } = await import('../server/commentAgain.ts')
const { answer, finishWords } = await import('../server/commentWords.ts')

const ANN = { id: 'ann', name: 'Ann' }
const BEN = { id: 'ben', name: 'Ben' }
const person = actions.resolveActor({ name: ANN.name, kind: 'user' })
const diazo = actions.resolveActor({ name: 'Diazo', kind: 'agent' })
/** All that an ask leaves on a comment, and all that solving does. */
const LEFT = ['reviewId', 'forAgent', 'targetAgent', 'claimedBy', 'claimedAt', 'failedAt', 'failureReason'] as const
const SOLVED = ['resolvedAt', 'resolvedBy'] as const

let canvas: Canvas
let frameId: string
const heard: CanvasEvent[] = []
const sent: ServerMessage[] = []
let woken = 0
let quiet = () => {}

beforeAll(async () => {
  const { migrate } = await import('drizzle-orm/pglite/migrator')
  await migrate(db as unknown as ReturnType<typeof pgliteDrizzle>, { migrationsFolder: 'server/db/migrations' })
  const at = new Date(0)
  await db.insert(authSchema.user).values(
    [ANN, BEN].map((user) => ({
      ...user,
      ...{ email: `${user.id}@test.dev`, emailVerified: true, createdAt: at, updatedAt: at },
    })),
  )
}, 60_000)

beforeEach(async () => {
  actions.wire(
    (_canvasId, msg) => void sent.push(structuredClone(msg)),
    () => (woken += 1),
  )
  canvas = store.createCanvas('Again', ANN.id)
  Object.assign(canvas, { memberIds: [BEN.id] })
  const shape = { name: 'Home', html: '<h1>Home</h1>', x: 0, y: 0, width: 400, height: 300 }
  frameId = actions.createFrame(canvas.id, shape, person)!.id
  await expect.poll(async () => (await db.select().from(t.frames)).some((f) => f.id === frameId)).toBe(true)
  quiet = onCanvasEvent((_id, event) => heard.push(event))
  listen()
})
afterEach(() => {
  quiet()
  vi.restoreAllMocks()
})

/** Count from here. */
function listen() {
  heard.length = sent.length = woken = 0
  Object.assign(meter, { spent: 0, back: 0 })
}
const left = () => ({ events: heard.map((e) => e.type), woken, ...meter })
const NOTHING = { events: [], woken: 0, spent: 0, back: 0 }

async function click(text: string, by = ANN): Promise<ElementComment> {
  const input = { x: 20, y: 20, text, unfinished: { picked: [] } }
  return (await actions.addElementComment(frameId, input, by.name, by.id))!
}
async function say(text: string, by = ANN): Promise<ElementComment> {
  const comment = await click(text, by)
  await finishWords(comment.id)
  return comment
}
const reply = async (to: ElementComment, text: string, by = BEN) =>
  (await answer({ canvas, to, text, by })).reply as ElementComment
const now = (c: ElementComment) => actions.findComment(c.id)!
const isOpen = (c: ElementComment) => !now(c).resolvedAt
const rowsOf = async (c: ElementComment) =>
  (await db.select().from(t.comments).where(eq(t.comments.canvasId, canvas.id))).filter(
    (row) => row.id === c.id || row.parentId === c.id,
  )
const written = async (...comments: ElementComment[]) => {
  for (const c of comments) await persist.commentStored(now(c))
}
/** The server starts again: what it reads is what its memory has. */
async function restart() {
  for (const c of actions.getComments(canvas.id)) await persist.commentStored(c)
  actions.hydrateLogs(await persist.hydrate())
}
const decisions = () => actions.getDecisions(canvas.id).map((d) => d.text)

describe('a solved comment, opened again', () => {
  it('comes back with the answers that closed with it, and one solved before stays solved', async () => {
    const root = await say('Too small')
    const [early, late] = [await reply(root, 'Which one?'), await reply(root, 'The title')]
    /* one after the other, by the same person, with no time between */
    actions.resolveComment(early.id, ANN.name)
    actions.resolveComment(root.id, ANN.name)
    expect(now(late).resolvedAt).toBe(now(root).resolvedAt)
    listen()

    expect(actions.openAgain(root.id, BEN.name)).toBe(now(root))
    expect([root, early, late].map(isOpen)).toEqual([true, false, true])
    for (const c of [root, late]) for (const field of [...SOLVED, ...LEFT]) expect(now(c)).not.toHaveProperty(field)
    expect(left()).toEqual(NOTHING)
    /* everybody hears of the comment before its answer, then who did it, and nothing else */
    const ids = sent.map((m) => (m.type === 'comment' ? m.comment.id : m.type))
    expect(ids).toEqual([root.id, late.id, 'activity'])
    expect(actions.getActivity(canvas.id)[0]).toMatchObject({
      actorName: BEN.name,
      message: 'opened a comment again',
      frameId,
    })
    await restart()
    expect([root, early, late].map(isOpen)).toEqual([true, false, true])
  })

  it('changes nothing when it is open, or opened twice', async () => {
    const root = await say('@Diazo make it bigger')
    listen()
    const asked = { ...now(root) }
    expect(actions.openAgain(root.id, BEN.name)).toEqual(asked)
    expect([sent, left()]).toEqual([[], NOTHING])

    actions.resolveComment(root.id, ANN.name)
    actions.openAgain(root.id, BEN.name)
    listen()
    expect(actions.openAgain(root.id, ANN.name)).toBe(now(root))
    expect([sent, left()]).toEqual([[], NOTHING])
  })

  it('opens the thread by one of its answers', async () => {
    const root = await say('Too small')
    const said = await reply(root, 'Yes')
    actions.resolveComment(root.id, ANN.name)
    expect(actions.openAgain(said.id, BEN.name)?.id).toBe(root.id)
    expect([root, said].map(isOpen)).toEqual([true, true])
  })

  it('leaves the status of its frame alone', async () => {
    const root = await say('Too small')
    await askAgent({ canvas, agent: 'Codex', commentIds: [root.id], by: ANN })
    const status = () => store.getFrame(frameId)!.approval?.status
    actions.resolveComment(root.id, 'Codex')
    const ready = status()
    actions.openAgain(root.id, ANN.name)
    expect(status()).toBe(ready)
  })
})

describe('the ask of before', () => {
  it.each(['Diazo', 'Codex'])('made with the button for %s is over, now and after a start', async (agent) => {
    const root = await say('Too small')
    await askAgent({ canvas, agent, commentIds: [root.id], by: ANN })
    if (agent === 'Codex') actions.takeComments([root], { name: agent, account: ANN.id })
    else actions.takeAgentCommentsFor(canvas.id, agent, ANN.id, undefined, now(root).reviewId)
    expect(now(root)).toMatchObject({ claimedBy: agent, reviewId: expect.any(String) })
    actions.resolveComment(root.id, agent)
    listen()
    actions.openAgain(root.id, BEN.name)
    const asksNobody = () => {
      for (const field of LEFT) expect(now(root)).not.toHaveProperty(field)
      expect(actions.pendingWorkAgents(canvas.id)).toEqual([])
      expect(actions.hasQueuedWork(canvas.id)).toBe(false)
      expect(actions.asksWaitingFor(canvas.id, agent)).toEqual([])
      expect(actions.standingOf(now(root)).is).toBe('free')
    }
    asksNobody()
    expect(left()).toEqual(NOTHING)
    await restart()
    asksNobody()
  })

  it('that nobody had begun starts nobody, nor does one that had stopped', async () => {
    const [waits, stopped] = [await say('@Diazo bigger'), await say('@Diazo darker')]
    actions.failComment(stopped.id, 'No key')
    for (const c of [waits, stopped]) actions.resolveComment(c.id, ANN.name)
    listen()
    for (const c of [waits, stopped]) actions.openAgain(c.id, ANN.name)
    await written(waits, stopped)
    for (const c of [waits, stopped]) {
      for (const field of LEFT) expect(now(c)).not.toHaveProperty(field)
      const [row] = await rowsOf(c)
      expect(row).toMatchObject({ forAgent: false, targetAgent: null, failedAt: null, resolvedAt: null })
    }
    expect([actions.pendingWorkAgents(canvas.id), left()]).toEqual([[], NOTHING])
  })

  it('goes from an answer too, which asked for the comment', async () => {
    const root = await say('Too small')
    const said = await reply(root, '@Diazo make it bigger')
    expect(now(said).targetAgent).toBe('Diazo')
    actions.resolveComment(root.id, ANN.name)
    actions.openAgain(root.id, ANN.name)
    expect(now(said)).not.toHaveProperty('targetAgent')
    /* so solving that answer closes it alone, as for any other */
    actions.resolveComment(said.id, ANN.name)
    expect([root, said].map(isOpen)).toEqual([true, false])
  })

  it('goes when it was a review from before drawings were comments', async () => {
    const root = await say('Too small')
    await written(root)
    const review = { id: 'before', canvasId: canvas.id, pageId: canvas.pages![0]!.id, status: 'sent' as const }
    await db.insert(t.reviews).values({ ...review, authorName: ANN.name, createdAt: 1 })
    await db.update(t.comments).set({ reviewId: review.id }).where(eq(t.comments.id, root.id))
    await restart()
    expect(now(root).reviewId).toBe(review.id)
    actions.resolveComment(root.id, ANN.name)
    actions.openAgain(root.id, ANN.name)
    expect(now(root)).not.toHaveProperty('reviewId')
    expect(now(root)).not.toHaveProperty('resolvedAt')
  })

  it('leaves the other comments of the same ask with their agent', async () => {
    const [one, two] = [await say('Too small'), await say('Too dark')]
    await askAgent({ canvas, agent: 'Codex', commentIds: [one.id, two.id], by: ANN })
    actions.resolveComment(one.id, 'Codex')
    actions.openAgain(one.id, ANN.name)
    expect(actions.asksWaitingFor(canvas.id, 'Codex').flatMap((a) => a.comments.map((c) => c.id))).toEqual([two.id])
  })

  it('does not come back to a run that still ends: it says nothing there and solves nothing', async () => {
    const root = await say('@Diazo make it bigger')
    const taken = actions.takeAgentCommentsFor(canvas.id, 'Diazo', ANN.id)
    expect(taken).toHaveLength(1)
    actions.resolveComment(root.id, ANN.name)
    actions.openAgain(root.id, ANN.name)
    const threads = { repliedThreads: new Set<string>() }
    settleComments(canvas.id, taken, diazo, { ok: true, summary: 'Done.' }, threads)
    settleComments(canvas.id, taken, diazo, { ok: false, reason: 'Stopped.' }, threads)
    expect(isOpen(root)).toBe(true)
    expect(now(root)).not.toHaveProperty('failedAt')
    expect(actions.commentThread(now(root))).toHaveLength(1)
  })

  it('is what a run that is still at work hears when it solves it', async () => {
    const root = await say('@Diazo make it bigger')
    const [taken] = actions.takeAgentCommentsFor(canvas.id, 'Diazo', ANN.id)
    actions.resolveComment(root.id, ANN.name)
    actions.openAgain(root.id, ANN.name)
    /* what the tool reads of its run (server/resident.ts) */
    const threads = { repliedThreads: new Set<string>() }
    const run = { hasLost: () => !actions.stillHas(taken!), threads }
    const ctx = { surface: 'resident', run, canvas: () => canvas, actor: () => diazo } as unknown as ToolContext
    const input = { canvas_id: canvas.id, comment_id: root.id }
    const said = await requireSharedTool('resolve_comment').handler(ctx, input)
    expect(JSON.stringify(said)).toContain('a person opened it again. Nobody is asked to do it. Leave it.')
    expect(isOpen(root)).toBe(true)
  })
})

describe('the words of a comment that is open again', () => {
  const rewrite = async (c: ElementComment, text: string) => {
    actions.writeWords(now(c), text)
    await finishWords(c.id)
  }
  const told = () => heard.flatMap((e) => ('mentions' in e && e.mentions ? e.mentions : []))

  it('tell only a new name, and ask only another agent', async () => {
    const root = await say('@Diazo ask @Ben')
    actions.resolveComment(root.id, ANN.name)
    actions.openAgain(root.id, ANN.name)
    listen()
    await rewrite(root, '@Diazo ask @Ben again')
    expect([told(), left()]).toEqual([[], NOTHING])
    await rewrite(root, '@Brand ask @Ben again')
    expect([told(), meter.spent, now(root).targetAgent]).toEqual([[], 1, 'Brand Compliance'])
  })

  it('ask nobody when it was solved before they were finished, and opened while their names are read', async () => {
    const root = await click('@Diazo ask @Ben')
    actions.resolveComment(root.id, ANN.name)
    actions.openAgain(root.id, ANN.name)
    await finishWords(root.id)
    /* who is named hears of it once, as for any comment that is solved early */
    expect(told()).toEqual([BEN.id])
    expect(now(root)).not.toHaveProperty('forAgent')
    expect(actions.pendingWorkAgents(canvas.id)).toEqual([])
    expect(meter.spent).toBe(meter.back)
  })
})

describe('what Memory keeps', () => {
  it('is what was decided, once, whoever solves it again', async () => {
    const root = await say('Titles are 32px')
    const doIt = async () => {
      await askAgent({ canvas, agent: 'Codex', commentIds: [root.id], by: ANN })
      actions.takeComments([root], { name: 'Codex', account: ANN.id })
      actions.resolveComment(root.id, 'Codex')
    }
    await doIt()
    expect(decisions()).toEqual(['Titles are 32px'])
    actions.openAgain(root.id, ANN.name)
    expect(decisions()).toEqual(['Titles are 32px'])
    actions.resolveComment(root.id, ANN.name)
    expect(decisions()).toEqual(['Titles are 32px'])
    actions.openAgain(root.id, ANN.name)
    await doIt()
    expect(decisions()).toEqual(['Titles are 32px'])
  })

  it('is one decision for a comment asked for once more, also after a restart and from before', async () => {
    const root = await say('Titles are 32px')
    const solve = () => {
      actions.takeComments([now(root)], { name: 'Codex', account: ANN.id })
      actions.resolveComment(root.id, 'Codex')
    }
    const more = async (text: string) => {
      expect(await askOnceMore({ canvas, commentId: root.id, text, by: ANN })).toHaveProperty('reply')
      await restart()
      expect(now(root)).toMatchObject({ forAgent: true, targetAgent: 'Codex' })
      expect(isOpen(root)).toBe(true)
      expect(actions.findReview(now(root).reviewId!)).toMatchObject({ status: 'sent', authorUserId: ANN.id })
      solve()
    }
    await askAgent({ canvas, agent: 'Codex', commentIds: [root.id], by: ANN })
    solve()
    await more('And bold')
    expect(decisions()).toEqual(['Titles are 32px\nAnd bold'])
    await expect
      .poll(async () => (await db.select().from(t.decisions)).filter((d) => d.canvasId === canvas.id))
      .toMatchObject([{ id: root.id, text: 'Titles are 32px\nAnd bold' }])
    /* a decision had an id of its own before */
    await db.update(t.decisions).set({ id: 'from-before' }).where(eq(t.decisions.id, root.id))
    await restart()
    await more('And blue')
    expect(decisions()).toEqual(['Titles are 32px\nAnd bold\nAnd blue'])
    expect(actions.getDecisions(canvas.id)[0]!.id).toBe('from-before')
  })

  it('still has one for each of two comments that say the same', async () => {
    const both = [await say('Make it bigger'), await say('Make it bigger')]
    await askAgent({ canvas, agent: 'Codex', commentIds: both.map((c) => c.id), by: ANN })
    for (const c of both) actions.resolveComment(c.id, 'Codex')
    expect(decisions()).toEqual(['Make it bigger', 'Make it bigger'])
  })
})

describe('a comment solved before this version', () => {
  /** What the rows of before look like: each one had read the clock for itself. */
  const solvedAt = async (at: number, ...rows: [ElementComment, number, string?][]) => {
    await written(...rows.map(([c]) => c))
    for (const [c, after, by = ANN.name] of rows)
      await db
        .update(t.comments)
        .set({ resolvedAt: at + after, resolvedBy: by })
        .where(eq(t.comments.id, c.id))
    actions.hydrateLogs(await persist.hydrate())
  }

  it('opens with the answers closed in the same moment by the same person, and no other', async () => {
    const root = await say('Too small')
    const [same, dayBefore, other, edge] = [
      await reply(root, 'With it'),
      await reply(root, 'The day before'),
      await reply(root, 'By somebody else'),
      await reply(root, 'Just too early'),
    ]
    const at = Date.now()
    await solvedAt(
      at,
      [root, 0],
      [same, -7],
      [dayBefore, -24 * 3600_000],
      [other, -7, BEN.name],
      [edge, -SOLVED_TOGETHER_MS - 1],
    )
    actions.openAgain(root.id, ANN.name)
    expect([root, same, dayBefore, other, edge].map(isOpen)).toEqual([true, true, false, false, false])
  })
})

describe('a comment that cannot open again', () => {
  it('stays solved while its frame is deleted, and opens once the frame is back', async () => {
    const root = await say('Too small')
    actions.resolveComment(root.id, ANN.name)
    const frame = store.getFrame(frameId)!
    actions.deleteFrame(frameId, person)
    expect(actions.whyStaysSolved(root.id)).toBe('frame')
    expect(actions.commentStanding(canvas.id, root.id)).toBe('gone')
    listen()
    expect(actions.openAgain(root.id, ANN.name)?.resolvedAt).toBeTruthy()
    expect([sent, left()]).toEqual([[], NOTHING])
    vi.spyOn(store, 'getFrame').mockImplementation((id) => (id === frameId ? frame : undefined))
    expect(actions.whyStaysSolved(root.id)).toBeUndefined()
    expect(actions.openAgain(root.id, ANN.name)?.resolvedAt).toBeUndefined()
  })

  it('stays solved when its page is gone, and says so when nobody has it', async () => {
    const pageId = canvas.pages?.[0]?.id ?? canvas.id
    const root = (await actions.addCanvasComment(canvas.id, { pageId, x: 1, y: 1, text: 'Here' }, ANN.name, ANN.id))!
    actions.resolveComment(root.id, ANN.name)
    now(root).pageId = 'deleted'
    expect(actions.whyStaysSolved(root.id)).toBe('page')
    expect(actions.openAgain(root.id, ANN.name)?.resolvedAt).toBeTruthy()
    expect(actions.whyStaysSolved('never-there')).toBe('comment')
    expect(actions.openAgain('never-there', ANN.name)).toBeUndefined()
  })
})

it('says one word of a comment, to whoever asks for it on its own canvas', async () => {
  const root = await say('Too small')
  const said = await reply(root, 'Yes')
  const word = (id: string, on = canvas.id) => actions.commentStanding(on, id)
  expect([word(root.id), word(said.id), word('never-there')]).toEqual(['open', 'open', 'gone'])
  actions.resolveComment(root.id, ANN.name)
  expect([word(root.id), word(said.id), word(root.id, 'another')]).toEqual(['solved', 'solved', 'gone'])
})
