import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { asc, sql } from 'drizzle-orm'
import type { drizzle as pgliteDrizzle } from 'drizzle-orm/pglite'
import { db } from '../server/db/index.ts'
import * as t from '../server/db/schema.ts'
import { COMMENT_WINDOW, UNTAKEN_REASON } from '../shared/comments.ts'

/* What the server keeps of a canvas's comments, over a database of its own:
   while it runs, and when it starts again. An open thread stays whole however
   many came after it, and an old request that comes back this way starts
   nobody and tells nobody. */
vi.mock('../server/db/index.ts', async () => {
  const { PGlite } = await import('@electric-sql/pglite')
  const { drizzle } = await import('drizzle-orm/pglite')
  const schema = await import('../server/db/schema.ts')
  return { db: drizzle(new PGlite(), { schema }) }
})
const woken = vi.hoisted(() => vi.fn())
vi.mock('../server/resident.ts', () => ({ onFeedback: woken }))
vi.mock('../server/distill.ts', () => ({ onDecision: () => {} }))

const persist = await import('../server/db/persist.ts')
const actions = await import('../server/actions.ts')
const events = await import('../server/events.ts')
const { store } = await import('../server/store.ts')
const { DEFAULT_ROLE_ID, roleName } = await import('../shared/agents.ts')

const AGENT = roleName(DEFAULT_ROLE_ID)
const CANVAS = 'c1'
const PAGE = 'p1'
const WEEK = 7 * 24 * 3600_000
/* a request to an agent, ten weeks ago */
const LONG_AGO = Date.now() - 10 * WEEK
const LATER = 120

const room = vi.fn()
const told = vi.fn()

type Row = typeof t.comments.$inferInsert
const row = (id: string, at: number, extra: Partial<Row> = {}): Row => ({
  id,
  canvasId: CANVAS,
  pageId: PAGE,
  x: 10,
  y: 20,
  snippet: '',
  fromName: 'Ann',
  fromUserId: 'ann',
  text: id,
  at,
  ...extra,
})
/** A comment and its two answers, ten weeks ago. */
const thread = (id: string, extra: Partial<Row> = {}, answers: Partial<Row> = extra): Row[] => [
  row(id, LONG_AGO, extra),
  row(`${id}-1`, LONG_AGO + 1, { ...answers, parentId: id }),
  row(`${id}-2`, LONG_AGO + 2, { ...answers, parentId: id }),
]
const whole = (id: string) => [`${id}-2`, `${id}-1`, id]
const request: Partial<Row> = { forAgent: true, targetAgent: AGENT }
const later = Array.from({ length: LATER }, (_, i) => row(`later-${i}`, Date.now() - WEEK + i))
/* the ids of the newest hundred of `later`, newest first */
const newest = later
  .slice(-COMMENT_WINDOW)
  .map(({ id }) => id)
  .reverse()

const insert = (...rows: Row[]) => db.insert(t.comments).values(rows)
const rows = () => db.select().from(t.comments).orderBy(asc(t.comments.id))
const kept = () => actions.getComments(CANVAS).map(({ id }) => id)

/** What the server does with the database when it starts. */
async function start() {
  const data = await persist.hydrate()
  store.init(data.canvases)
  actions.hydrateLogs({ ...data, comments: data.comments.size ? data.comments : new Map([[CANVAS, []]]) })
  return data
}

/** Every row of every table, as text. PGlite runs one query at a time: what
 *  was asked before this is in. */
async function database(): Promise<Record<string, string[]>> {
  const tables = await db.execute<{ name: string }>(
    sql`SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY 1`,
  )
  const all: Record<string, string[]> = {}
  for (const { name } of tables.rows) {
    const found = await db.execute<{ line: string }>(
      sql`SELECT to_jsonb(r)::text AS line FROM ${sql.identifier(name)} r ORDER BY 1`,
    )
    all[name] = found.rows.map(({ line }) => line)
  }
  return all
}

beforeAll(async () => {
  const { migrate } = await import('drizzle-orm/pglite/migrator')
  await migrate(db as unknown as ReturnType<typeof pgliteDrizzle>, { migrationsFolder: 'server/db/migrations' })
}, 60_000)

let quiet = () => {}

beforeEach(async () => {
  /* the writes of one comment wait for each other: the last test's may still be out */
  await persist.flush(() => undefined)
  await db.delete(t.comments)
  await db.delete(t.reviews)
  await db.delete(t.frames)
  await db.delete(t.canvases)
  const made = { createdAt: 1, updatedAt: 1 }
  await db.insert(t.canvases).values({ id: CANVAS, name: 'Notes', pages: [{ id: PAGE, name: 'Page 1' }], ...made })
  actions.wire(room, () => {})
  quiet = events.onCanvasEvent(told)
  await start()
  vi.clearAllMocks()
})
afterEach(() => quiet())

const say = async (text: string) =>
  (await actions.addCanvasComment(CANVAS, { pageId: PAGE, x: 1, y: 2, text }, 'Ann', 'ann'))!
async function sayLater() {
  const ids: string[] = []
  for (let i = 0; i < LATER; i++) ids.push((await say(`Later ${i}`)).id)
  return ids
}

describe('while the server runs', () => {
  it('keeps an open comment and its two answers, a hundred and twenty comments later', async () => {
    const root = await say('Too small')
    const answers = ['Agreed', 'Me too'].map((text) => actions.replyToComment(root.id, text, 'Ben', 'ben')!.id)
    const after = await sayLater()
    expect(kept()).toEqual([...after.reverse(), ...answers.reverse(), root.id])
    /* and it still takes an answer, and an end */
    expect(actions.replyToComment(root.id, 'Done', 'Ann', 'ann')?.parentId).toBe(root.id)
    expect(actions.resolveComment(root.id, 'Ann')?.resolvedAt).toBeTruthy()
  })

  it('lets a solved one go whole, and never cuts one whose answer is among the newest', async () => {
    const solved = await say('Too small')
    actions.replyToComment(solved.id, 'Agreed', 'Ben', 'ben')
    actions.replyToComment(solved.id, 'Me too', 'Ben', 'ben')
    const straddles = await say('Too big')
    for (let i = 0; i < 60; i++) await say(`Between ${i}`)
    const answer = actions.replyToComment(straddles.id, 'No', 'Ben', 'ben')!
    actions.resolveComment(solved.id, 'Ann')
    actions.resolveComment(straddles.id, 'Ann')
    for (let i = 0; i < 60; i++) await say(`Then ${i}`)
    expect(actions.commentThread(solved)).toEqual([])
    expect(kept()).not.toContain(solved.id)
    expect(actions.commentThread(straddles).map(({ id }) => id)).toEqual([straddles.id, answer.id])
    /* forty more push the answer past the newest hundred: both go */
    for (let i = 0; i < 40; i++) await say(`Last ${i}`)
    expect(actions.commentThread(straddles)).toEqual([])
  })

  it('leaves a request waiting its turn, and gives it to the agent', async () => {
    const asked = await say(`@${DEFAULT_ROLE_ID} make it bigger`)
    await sayLater()
    expect(actions.nextWork(CANVAS, AGENT)).toMatchObject({ payer: 'ann' })
    expect(actions.takeAgentCommentsFor(CANVAS, AGENT, 'ann').map(({ id }) => id)).toEqual([asked.id])
  })
})

describe('when the server starts again', () => {
  it('finds an open thread whole past a hundred and twenty comments, solved here and there or not', async () => {
    await insert(
      ...thread('open', {}, { resolvedAt: 5, resolvedBy: 'Ben' }),
      ...later.map((c) => ({ ...c, resolvedAt: 9 })),
    )
    await start()
    expect(kept()).toEqual([...newest, ...whole('open')])
  })

  it('lets a solved thread go whole, and an answer whose comment is gone', async () => {
    const orphans = [row('orphan', Date.now(), { parentId: 'gone' }), row('old-orphan', LONG_AGO, { parentId: 'gone' })]
    await insert(...thread('solved', { resolvedAt: 5 }), ...later.map((c) => ({ ...c, resolvedAt: 9 })), ...orphans)
    await start()
    expect(kept()).toEqual(newest)
  })

  it('keeps the root of a solved thread whose answer is among the newest', async () => {
    const [root, first, second] = thread('solved', { resolvedAt: 5 })
    const solvedLater = later.map((c) => ({ ...c, resolvedAt: 9 }))
    await insert(root!, first!, { ...second!, at: Date.now() }, ...solvedLater)
    await start()
    expect(kept()).toEqual(['solved-2', ...newest.slice(0, -1), 'solved-1', 'solved'])
  })

  it('keeps the marks of a review that is not done, and lets the others go', async () => {
    const review = { canvasId: CANVAS, pageId: PAGE, authorName: 'Ann', createdAt: LONG_AGO }
    await db.insert(t.reviews).values([
      { ...review, id: 'sent', status: 'sent' },
      { ...review, id: 'done', status: 'done' },
    ])
    const solved = later.map((c) => ({ ...c, resolvedAt: 9 }))
    const mark = (reviewId: string) => row(reviewId, LONG_AGO, { reviewId, resolvedAt: 5 })
    await insert(mark('sent'), mark('done'), ...solved)
    await start()
    expect(kept()).toEqual([...newest, 'sent'])
  })
})

describe('a request of ten weeks ago that nobody took', () => {
  const nobody = () => {
    expect(actions.pendingWorkAgents(CANVAS)).toEqual([])
    expect(actions.reviewers(CANVAS, AGENT)).toEqual([])
    expect(actions.nextWork(CANVAS, AGENT)).toBeUndefined()
    expect(actions.nextReview(CANVAS, AGENT, 'ann')).toBeUndefined()
    expect(actions.takeAgentCommentsFor(CANVAS, AGENT)).toEqual([])
  }

  it('comes back stopped, on a comment and on an answer: nobody starts, nobody is told, nothing is written', async () => {
    await insert(...thread('asked', request, {}), ...thread('talk', {}, request), ...later)
    const before = await database()
    await start()
    for (const id of ['asked', 'talk-1', 'talk-2']) {
      expect(actions.findComment(id)).toMatchObject({ failureReason: UNTAKEN_REASON, failedAt: expect.any(Number) })
    }
    expect(actions.findComment('talk')?.failedAt).toBeUndefined()
    nobody()
    for (const call of [room, told, woken]) expect(call).not.toHaveBeenCalled()
    expect(await database()).toEqual(before)
    /* the next start finds the same */
    await start()
    nobody()
    expect(await database()).toEqual(before)
  })

  it('is an ordinary request again with Retry', async () => {
    await insert(...thread('asked', request, {}), ...later)
    await start()
    actions.retryComment('asked', 'Ann')
    await vi.waitFor(() => expect(woken).toHaveBeenCalledExactlyOnceWith(CANVAS))
    expect(actions.nextWork(CANVAS, AGENT)).toMatchObject({ payer: 'ann' })
    expect(actions.takeAgentCommentsFor(CANVAS, AGENT, 'ann').map(({ id }) => id)).toEqual(['asked'])
  })

  it('stays a request nobody took in its row, when somebody moves it', async () => {
    await insert(...thread('asked', request, {}), ...later)
    await start()
    await actions.moveComment('asked', { pageId: PAGE, x: 500, y: 600 }, 'Ann')
    expect((await rows()).find(({ id }) => id === 'asked')).toMatchObject({
      x: 500,
      failedAt: null,
      failureReason: null,
    })
    expect(actions.findComment('asked')?.failureReason).toBe(UNTAKEN_REASON)
  })

  it('still starts by itself among the newest hundred, or in a review that is not done', async () => {
    await insert(...later, row('waits', Date.now(), request))
    await start()
    expect(actions.nextWork(CANVAS, AGENT)).toMatchObject({ payer: 'ann' })
    await db.delete(t.comments)
    const review = { canvasId: CANVAS, pageId: PAGE, authorName: 'Ann', createdAt: LONG_AGO }
    await db.insert(t.reviews).values({ ...review, id: 'sent', status: 'sent' })
    await insert(...later, row('mark', LONG_AGO, { ...request, reviewId: 'sent' }))
    await start()
    expect(actions.takeAgentCommentsFor(CANVAS, AGENT).map(({ id }) => id)).toEqual(['mark'])
  })

  it('has its place among the newest hundred without the answers whose comment is gone', async () => {
    const orphan = row('orphan', Date.now(), { parentId: 'gone' })
    const last = row('place-99', LONG_AGO + 1, request)
    const past = row('place-100', LONG_AGO, request)
    await insert(orphan, ...later.slice(-(COMMENT_WINDOW - 1)), last, past)
    await start()
    expect(kept()).toEqual([...newest.slice(0, -1), 'place-99', 'place-100'])
    expect(actions.findComment('place-99')?.failedAt).toBeUndefined()
    expect(actions.findComment('place-100')?.failureReason).toBe(UNTAKEN_REASON)
    expect(actions.takeAgentCommentsFor(CANVAS, AGENT).map(({ id }) => id)).toEqual(['place-99'])
  })
})

it('marks as failed, and writes, what an agent had taken when the server stopped, and nothing else', async () => {
  await insert(...thread('taken', { ...request, claimedBy: AGENT, claimedAt: LONG_AGO }, {}), ...later)
  const before = await rows()
  await start()
  const reason = 'The agent stopped before finishing. Retry when you are ready.'
  expect(actions.findComment('taken')?.failureReason).toBe(reason)
  const after = await rows()
  expect(after.filter((now, i) => JSON.stringify(now) !== JSON.stringify(before[i]))).toEqual([
    { ...before.find(({ id }) => id === 'taken'), failedAt: expect.any(Number), failureReason: reason },
  ])
})

it('gives its element an id once to a very old comment that comes back, and writes no failure with it', async () => {
  const frame = { id: 'f1', canvasId: CANVAS, pageId: PAGE, name: 'Hero', html: '<h1>Hi</h1><p>One</p>' }
  const box = { x: 0, y: 0, width: 100, height: 100, createdAt: 1, updatedAt: 1, updatedBy: 'Ann' }
  await db.insert(t.frames).values({ ...frame, ...box })
  const anchor = { frameId: 'f1', pageId: null, x: null, y: null, selector: 'body > h1:nth-of-type(1)' }
  await insert(...thread('asked', { ...request, ...anchor }, anchor), ...later)
  const first = await start()
  expect([...first.legacyCommentSelectors.keys()].sort()).toEqual(['asked', 'asked-1', 'asked-2'])
  expect(await actions.backfillElementIds(first.legacyCommentSelectors)).toEqual({ stamped: 3, lost: 0, failed: 0 })
  const asked = (await rows()).find(({ id }) => id === 'asked')!
  expect(asked).toMatchObject({ elementId: expect.stringMatching(/^\w{6}$/), selector: null, failedAt: null })
  expect(actions.findComment('asked')?.failureReason).toBe(UNTAKEN_REASON)
  /* the second start writes nothing */
  const before = await database()
  expect((await start()).legacyCommentSelectors.size).toBe(0)
  expect(await database()).toEqual(before)
})
