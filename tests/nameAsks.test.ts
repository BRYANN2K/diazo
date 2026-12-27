import { beforeAll, beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import type { drizzle as pgliteDrizzle } from 'drizzle-orm/pglite'
import { db } from '../server/db/index.ts'
import * as authSchema from '../server/db/auth-schema.ts'
import * as t from '../server/db/schema.ts'
import { AGENT_PICK } from '../shared/personMentions.ts'
import type { CanvasEvent } from '../server/events.ts'
import type { Canvas, ElementComment } from '../shared/types.ts'

/* The name of an agent asks it, on a database of its own and by the real writes: once,
   whichever way the words come, for whoever wrote them, and whatever happens while the
   database writes. Only the meter and the agent's loop are stubbed. With a real server and
   real agents: tests/commentReplies.test.ts. */
vi.mock('../server/db/index.ts', async () => {
  const { PGlite } = await import('@electric-sql/pglite')
  const { drizzle } = await import('drizzle-orm/pglite')
  return { db: drizzle(new PGlite(), { schema: await import('../server/db/schema.ts') }) }
})
const meter = vi.hoisted(() => ({ left: 25, spent: [] as string[], back: [] as string[] }))
vi.mock('../server/allowance.ts', () => ({
  RESIDENT_TASK_LIMIT: 25,
  consumeResidentTask: async (userId: string) => {
    if (!meter.left) return { ok: false, used: 25, limit: 25 }
    meter.left -= 1
    meter.spent.push(userId)
    return { ok: true, used: 1, limit: 25 }
  },
  heldTask: (gate: { ok: boolean }, userId: string) => (gate.ok ? userId : undefined),
  giveBackResidentTask: async (userId: string) => {
    meter.left += 1
    meter.back.push(userId)
  },
}))
vi.mock('../server/distill.ts', () => ({ onDecision: () => {} }))

const persist = await import('../server/db/persist.ts')
const actions = await import('../server/actions.ts')
const { onCanvasEvent } = await import('../server/events.ts')
const { settleComments, replyInThread } = await import('../server/resident.ts')
const { store } = await import('../server/store.ts')
const { askAgent } = await import('../server/commentAsks.ts')
const { askNote } = await import('../server/askNotes.ts')
const { answer, finishWords, unaskedAnswer } = await import('../server/commentWords.ts')
const { wireAgentsHere } = await import('../server/outsideAgents.ts')

const DIAZO = 'Diazo'
const CLAUDE = 'Claude Code'
const ANN = { id: 'ann', name: 'Ann' }
const BEN = { id: 'ben', name: 'Ben' }
/** She can only comment. */
const CAT = { id: 'cat', name: 'Cat' }
const person = actions.resolveActor({ name: ANN.name, kind: 'user' })
const diazo = actions.resolveActor({ name: DIAZO, kind: 'agent' })

let canvas: Canvas
let frameId: string
let heard: CanvasEvent[] = []
let quiet = () => {}

beforeAll(async () => {
  const { migrate } = await import('drizzle-orm/pglite/migrator')
  await migrate(db as unknown as ReturnType<typeof pgliteDrizzle>, { migrationsFolder: 'server/db/migrations' })
  const at = new Date(0)
  await db.insert(authSchema.user).values(
    [ANN, BEN, CAT, { id: 'codex', name: 'Codex' }].map((user) => ({
      ...user,
      ...{ email: `${user.id}@test.dev`, emailVerified: true, createdAt: at, updatedAt: at },
    })),
  )
  wireAgentsHere((canvasId) =>
    [CLAUDE, 'Codex', 'Gemini'].map((name) => ({ clientId: name, name, kind: 'agent', color: '', canvasId })),
  )
}, 60_000)

beforeEach(async () => {
  Object.assign(meter, { left: 25, spent: [], back: [] })
  canvas = store.createCanvas('Names', ANN.id)
  Object.assign(canvas, { memberIds: [BEN.id, 'codex'], linkAccess: 'comment' })
  const shape = { name: 'Home', html: '<h1>Home</h1>', x: 0, y: 0, width: 400, height: 300 }
  frameId = actions.createFrame(canvas.id, shape, person)!.id
  await expect
    .poll(async () => (await db.select({ id: t.frames.id }).from(t.frames)).some((f) => f.id === frameId))
    .toBe(true)
  heard = []
  quiet = onCanvasEvent((_id, event) => heard.push(event))
})
afterEach(() => {
  quiet()
  vi.restoreAllMocks()
})

/** A comment whose words are not finished, as a click posts it. */
async function click(text: string, by = ANN, picked: string[] = []): Promise<ElementComment> {
  const input = { x: 20, y: 20, text, unfinished: { picked } }
  return (await actions.addElementComment(frameId, input, by.name, by.id))!
}
async function say(text: string, by = ANN, picked: string[] = []): Promise<ElementComment> {
  const comment = await click(text, by, picked)
  await finishWords(comment.id)
  return comment
}
const rewrite = async (comment: ElementComment, text: string, picked?: string[]) => {
  actions.writeWords(comment, text, picked)
  await finishWords(comment.id)
}
const reply = (to: ElementComment, text: string, by: { id: string; name: string } = ANN, picked: string[] = []) =>
  answer({ canvas, to, text, by, picked })
const asks = () => actions.getReviews(canvas.id)
const askRows = async () => (await db.select().from(t.reviews)).filter((r) => r.canvasId === canvas.id)
const events = () => heard.filter((e) => /^(comment\.(created|replied)|review\.sent)$/.test(e.type)).map((e) => e.type)
const waitsFor = (agent: string) =>
  actions.asksWaitingFor(canvas.id, agent).flatMap(({ comments }) => comments.map((c) => c.id))
const takesIt = (agent: string, comment: ElementComment, account?: string) =>
  actions.takeComments([comment], { name: agent, account })
const threads = () => ({ repliedThreads: new Set<string>(), awaitingThreads: new Set<string>() })
/** A run of Diazo to its end: it answers and closes what it still has. At once, with nothing awaited. */
function ends(taken: ElementComment[], said = 'Bigger now.') {
  const run = threads()
  for (const c of taken.filter(actions.stillHas)) {
    replyInThread(canvas.id, c.id, said, diazo, run)
    actions.resolveComment(c.id, DIAZO)
  }
  settleComments(canvas.id, taken, diazo, { ok: true, summary: said }, run)
}
const texts = (c: ElementComment) => actions.commentThread(actions.findComment(c.id)!).map((one) => one.text)

/** Something happens while the database writes the next ask: before it has the rows, or once it
 *  has them and the server does not know yet. */
function whileItWrites(when: 'before' | 'after', happens: () => void) {
  const write = db.transaction.bind(db)
  vi.spyOn(db, 'transaction').mockImplementationOnce((async (rows: Parameters<typeof write>[0]) => {
    if (when === 'before') happens()
    const written = await write(rows)
    if (when === 'after') happens()
    return written
  }) as typeof db.transaction)
}

describe('the name of an outside agent in a comment', () => {
  it('asks it once the words are finished, for no task, and moves no frame', async () => {
    const comment = await click('@claude code bigger')
    expect([asks(), events()]).toEqual([[], []])
    await finishWords(comment.id)
    await finishWords(comment.id)
    expect(comment).toMatchObject({ forAgent: true, targetAgent: CLAUDE, reviewId: asks()[0]!.id })
    expect(asks()).toHaveLength(1)
    expect(await askRows()).toMatchObject([{ id: asks()[0]!.id, authorUserId: 'ann', status: 'sent' }])
    expect(events()).toEqual(['comment.created'])
    expect(waitsFor(CLAUDE)).toEqual([comment.id])
    expect(meter.spent).toEqual([])
    expect(store.getFrame(frameId)!.approval?.statusId ?? 'draft').toBe('draft')
  })

  it('goes to the first one named, and to a person of that name unless the agent was picked', async () => {
    expect(await say('@Gemini or @Claude Code, bigger')).toMatchObject({ targetAgent: 'Gemini' })
    expect(await say('@Codex bigger')).not.toHaveProperty('forAgent')
    expect(await say('@Codex bigger', ANN, [`${AGENT_PICK}Codex`])).toMatchObject({ targetAgent: 'Codex' })
    expect(await say('@Claude bigger')).not.toHaveProperty('forAgent')
    expect(asks()).toHaveLength(2)
  })

  it('stays the same request while the words change, and goes with the name', async () => {
    const comment = await say('@Claude Code bigger')
    const [ask] = asks()
    await rewrite(comment, '@Claude Code much bigger')
    expect(asks()).toEqual([ask])
    await rewrite(comment, 'much bigger')
    for (const key of ['forAgent', 'targetAgent']) expect(actions.findComment(comment.id)).not.toHaveProperty(key)
    expect(waitsFor(CLAUDE)).toEqual([])
    await rewrite(comment, '@Gemini much bigger')
    expect(waitsFor('Gemini')).toEqual([comment.id])
    expect(events()).toEqual(['comment.created'])
  })

  it('erased before the words are finished asks nobody', async () => {
    const comment = await click('@Claude Code bigger')
    await rewrite(comment, 'bigger')
    expect([asks(), await askRows()]).toEqual([[], []])
    expect(events()).toEqual(['comment.created'])
  })

  it('asks nobody from somebody who can only comment', async () => {
    expect(await say('@Claude Code bigger, @Diazo too', CAT)).not.toHaveProperty('forAgent')
    const { reply: said } = await reply(await say('Closer'), '@Claude Code do it', CAT)
    expect(said).not.toHaveProperty('targetAgent')
    expect([asks(), meter.spent]).toEqual([[], []])
  })

  it('written while the first agent has it does not take it away, and written once it is free does', async () => {
    const comment = await say('@Claude Code bigger')
    takesIt(CLAUDE, comment)
    await rewrite(comment, '@Gemini bigger')
    expect(comment).toMatchObject({ claimedBy: CLAUDE, targetAgent: CLAUDE })
    actions.failComment(comment.id, 'It stopped')
    await rewrite(comment, '@Gemini bigger now')
    expect(comment).toMatchObject({ targetAgent: 'Gemini' })
    expect(waitsFor('Gemini')).toEqual([comment.id])
  })
})

describe('a name in an answer', () => {
  it('asks for the comment itself, for whoever answers, and says it once', async () => {
    const root = await say('Too small')
    heard = []
    const { reply: said } = await reply(root, '@Claude Code can you?', BEN)
    expect(said).toMatchObject({ parentId: root.id, targetAgent: CLAUDE })
    expect(said).not.toHaveProperty('forAgent')
    expect(root).toMatchObject({ forAgent: true, targetAgent: CLAUDE })
    expect(asks()).toMatchObject([{ authorUserId: 'ben', authorName: 'Ben' }])
    expect(events()).toEqual(['comment.replied'])
    /* solved, the whole thread is, and what asked is remembered */
    takesIt(CLAUDE, root)
    actions.resolveComment(root.id, CLAUDE)
    expect(actions.commentThread(root).every((c) => c.resolvedAt)).toBe(true)
    expect(actions.getDecisions(canvas.id).map((d) => d.text)).toContain('@Claude Code can you?')
  })

  it('spends one task of whoever answers for Diazo, which then works for them on the comment', async () => {
    const root = await say('Too small')
    const { reply: said } = await reply(root, '@Diazo please', BEN)
    expect(meter.spent).toEqual(['ben'])
    expect(actions.requesterOf(root)).toMatchObject({ userId: 'ben' })
    expect(actions.takeAgentCommentsFor(canvas.id, DIAZO, 'ben', '', root.reviewId)).toMatchObject([{ id: root.id }])
    ends([{ ...root }])
    expect(root.resolvedBy).toBe(DIAZO)
    expect(actions.findComment(said!.id)!.resolvedAt).toBeDefined()
    expect(texts(root)).toEqual(['Too small', '@Diazo please', 'Bigger now.'])
    expect(meter.back).toEqual([])
  })

  it('named again by the same person while it waits asks nothing more', async () => {
    const root = await say('Too small')
    await reply(root, '@Diazo please')
    const [ask] = asks()
    await reply(root, '@Diazo, and closer')
    expect([asks(), meter.spent]).toEqual([[ask], ['ann']])
    /* somebody else who asks pays, and it works for them */
    await reply(root, '@Diazo now', BEN)
    expect([meter.spent, meter.back]).toEqual([['ann', 'ben'], ['ann']])
    expect(actions.requesterOf(root)).toMatchObject({ userId: 'ben' })
  })

  it('is saved with nobody asked when no task is left, and asks when it is sent again', async () => {
    const root = await say('Too small')
    meter.left = 0
    const { reply: said, limit } = await reply(root, '@Diazo please')
    expect(limit).toEqual({ used: 25, limit: 25 })
    expect(root).not.toHaveProperty('forAgent')
    expect(unaskedAnswer(root.id, 'ann', '@Diazo please')).toBe(said)
    meter.left = 1
    expect(await finishWords(said!.id)).toBeUndefined()
    expect(root).toMatchObject({ forAgent: true, targetAgent: DIAZO })
    expect(meter.spent).toEqual(['ann'])
    expect(unaskedAnswer(root.id, 'ann', '@Diazo please')).toBeUndefined()
    expect(events()).toEqual(['comment.created', 'comment.replied'])
  })

  it('is only a word from an agent for an outside one, and asks a role as before', async () => {
    const root = await say('Too small')
    const by = { id: 'ann', name: 'Gemini' }
    await answer({ canvas, to: root, text: '@Claude Code has it', by, kind: 'agent' })
    expect(root).not.toHaveProperty('forAgent')
    await answer({ canvas, to: root, text: '@Claude Code or @Diazo', by, kind: 'agent' })
    expect(root).toMatchObject({ forAgent: true, targetAgent: DIAZO })
    expect(meter.spent).toEqual(['ann'])
  })
})

describe('a comment that goes from one agent to another', () => {
  /** Diazo took it, asked by Ann, and is at work on it. */
  async function atWork() {
    const root = await say('Too small')
    await reply(root, '@Diazo please')
    const taken = actions.takeAgentCommentsFor(canvas.id, DIAZO, 'ann', '', root.reviewId)
    expect(taken).toHaveLength(1)
    return { root, taken }
  }

  it('is told to the outside agent that had it, once, and not to one that had not begun', async () => {
    const root = await say('@Claude Code bigger')
    await reply(root, '@Gemini rather', BEN)
    expect(askNote(canvas.id, { name: CLAUDE, account: 'ann' })).toBeUndefined()
    takesIt('Gemini', root, 'ann')
    await reply(root, '@Diazo rather', BEN)
    /* the same name for another account is another agent */
    expect(askNote(canvas.id, { name: 'Gemini', account: 'ben' })).toBeUndefined()
    const note = askNote(canvas.id, { name: 'gemini', account: 'ann' })
    expect(note).toContain(`NOT YOURS ANY MORE: “Ben” gave comment ${root.id} on “Home” to “Diazo”`)
    expect(askNote(canvas.id, { name: 'Gemini', account: 'ann' })).toBeUndefined()
  })

  it('before the run ends: the run says nothing, solves nothing, and its task stays spent', async () => {
    const { root, taken } = await atWork()
    await reply(root, '@Claude Code take it')
    expect(actions.stillHas(taken[0]!)).toBe(false)
    ends(taken)
    settleComments(canvas.id, taken, diazo, { ok: false, reason: 'It stopped.' }, threads())
    expect(texts(root)).toEqual(['Too small', '@Diazo please', '@Claude Code take it'])
    expect(root).toMatchObject({ forAgent: true, targetAgent: CLAUDE })
    for (const key of ['resolvedAt', 'failedAt', 'claimedBy']) expect(root).not.toHaveProperty(key)
    expect([meter.spent, meter.back]).toEqual([['ann'], []])
    expect(waitsFor(CLAUDE)).toEqual([root.id])
  })

  it('back to Diazo while its first run still ends: only the second one has it', async () => {
    const { root, taken } = await atWork()
    await reply(root, '@Claude Code take it')
    await reply(root, '@Diazo after all')
    const again = actions.takeAgentCommentsFor(canvas.id, DIAZO, 'ann', '', root.reviewId)
    ends(taken)
    expect(root.resolvedAt).toBeUndefined()
    ends(again)
    expect(root.resolvedBy).toBe(DIAZO)
  })

  it('just after the run ended: the comment is solved, and nobody is asked', async () => {
    const { root, taken } = await atWork()
    ends(taken)
    heard = []
    expect(await reply(root, '@Claude Code take it')).toEqual({})
    expect([waitsFor(CLAUDE), events()]).toEqual([[], []])
    expect(await askRows()).toHaveLength(1)
  })

  it.each(['before', 'after'] as const)(
    'at the same moment, as the run ends %s the database has the ask: nobody is asked, and nothing is left',
    async (when) => {
      const { root, taken } = await atWork()
      heard = []
      whileItWrites(when, () => ends(taken))
      expect(await reply(root, '@Claude Code take it')).toEqual({})
      expect(root.resolvedBy).toBe(DIAZO)
      expect(texts(root)).toEqual(['Too small', '@Diazo please', 'Bigger now.'])
      expect(events()).toEqual(['comment.replied'])
      expect(waitsFor(CLAUDE)).toEqual([])
      await expect.poll(askRows).toHaveLength(1)
      const row = async () => (await db.select().from(t.comments)).find((c) => c.id === root.id)
      await expect.poll(row).toMatchObject({ resolvedBy: DIAZO, targetAgent: DIAZO })
    },
  )

  it('words that change while the database writes ask by what they say then', async () => {
    const comment = await click('@Claude Code bigger')
    whileItWrites('after', () => actions.writeWords(comment, 'bigger'))
    await finishWords(comment.id)
    expect([asks(), comment.forAgent]).toEqual([[], undefined])
    await finishWords(comment.id)
    expect(events()).toEqual(['comment.created'])
    await expect.poll(askRows).toHaveLength(0)
  })

  it('two people who name two agents at once: one ask after the other, and the last one has it', async () => {
    const root = await say('Too small')
    await Promise.all([reply(root, '@Claude Code yours', ANN), reply(root, '@Gemini yours', BEN)])
    expect(waitsFor(CLAUDE)).toEqual([])
    expect(waitsFor('Gemini')).toEqual([root.id])
    expect(actions.commentThread(root)).toHaveLength(3)
  })

  it('a name after the button moves it, and the button cannot take what waits', async () => {
    const root = await say('Too small')
    await askAgent({ canvas, agent: CLAUDE, commentIds: [root.id], by: ANN })
    await reply(root, '@Gemini rather')
    expect(waitsFor('Gemini')).toEqual([root.id])
    const refused = await askAgent({ canvas, agent: CLAUDE, commentIds: [root.id], by: ANN })
    expect(refused).toMatchObject({ asked: [], notFree: [{ id: root.id }] })
  })

  it('Diazo that names an outside agent in its words asks nobody', async () => {
    const { root } = await atWork()
    const said = replyInThread(canvas.id, root.id, 'On it, @Claude Code', diazo, threads())
    expect(said).toMatchObject({ ok: true, reply: { text: 'On it, @Claude Code' } })
    expect(root.targetAgent).toBe(DIAZO)
  })
})

describe('after a restart', () => {
  async function restart() {
    await persist.flush((id) => store.getFrame(id))
    const data = await persist.hydrate()
    store.init(data.canvases)
    actions.hydrateLogs(data)
  }

  it('a request by name waits still, and the same words do not make a second one', async () => {
    const { id } = await say('@Claude Code bigger')
    await restart()
    expect(waitsFor(CLAUDE)).toEqual([id])
    await rewrite(actions.findComment(id)!, '@Claude Code bigger still')
    expect(asks()).toHaveLength(1)
    await rewrite(actions.findComment(id)!, 'bigger still')
    expect(waitsFor(CLAUDE)).toEqual([])
  })

  it('an answer that waited by itself before the update starts Diazo, and a name takes its place', async () => {
    const [first, second] = [await say('Too small'), await say('Too dark')]
    const old = async (to: ElementComment) => {
      const { reply: said } = await reply(to, 'go on')
      Object.assign(said!, { forAgent: true, targetAgent: DIAZO })
      await persist.saveCommentNow(said!)
      return said!.id
    }
    const ids = [await old(first), await old(second)]
    await restart()
    expect(actions.hasQueuedWork(canvas.id)).toBe(true)
    await reply(actions.findComment(second.id)!, '@Claude Code rather')
    expect(actions.findComment(ids[1]!)).not.toHaveProperty('forAgent')
    const taken = actions.takeAgentCommentsFor(canvas.id, DIAZO, 'ann', '')
    expect(taken.map((c) => c.id)).toEqual([ids[0]])
    ends(taken, 'Done.')
    expect(actions.findComment(ids[0]!)?.resolvedAt).toBeDefined()
    expect(actions.hasQueuedWork(canvas.id)).toBe(false)
  })
})
