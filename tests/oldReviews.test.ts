import { beforeAll, expect, it, vi } from 'vitest'
import { asc } from 'drizzle-orm'
import type { drizzle as pgliteDrizzle } from 'drizzle-orm/pglite'
import { db } from '../server/db/index.ts'
import * as t from '../server/db/schema.ts'
import { drawingLock } from '../shared/comments.ts'
import { inkNow } from '../shared/commentPlace.ts'
import type { MarkColor, MarkInk, MarkIntent } from '../shared/reviewInk.ts'

/* A database from before a drawing was a comment, opened by the server as it is
   now. It holds a draft of two marks, a review that was sent (one mark solved,
   one an agent had finished with, one open) and a finished one. The rows are
   written by hand, in the shape the server wrote them. */
vi.mock('../server/db/index.ts', async () => {
  const { PGlite } = await import('@electric-sql/pglite')
  const { drizzle } = await import('drizzle-orm/pglite')
  return { db: drizzle(new PGlite(), { schema: await import('../server/db/schema.ts') }) }
})
const woken = vi.hoisted(() => vi.fn())
vi.mock('../server/resident.ts', () => ({ onFeedback: woken }))
vi.mock('../server/distill.ts', () => ({ onDecision: () => {} }))

const persist = await import('../server/db/persist.ts')
const actions = await import('../server/actions.ts')
const events = await import('../server/events.ts')
const { store } = await import('../server/store.ts')
const { chooseComments } = await import('../server/commentChoice.ts')
const { readableReview } = await import('../server/reviewBrief.ts')

const CANVAS = 'c1'
const PAGE = 'p1'
const AT = Date.now() - 24 * 3600_000
const INTENT: Record<MarkColor, MarkIntent> = { red: 'fix', green: 'keep', blue: 'idea' }
const room = vi.fn()
const told = vi.fn()

type Row = typeof t.comments.$inferInsert
const mark = (id: string, reviewId: string, color: MarkColor, extra: Partial<Row> = {}): Row => ({
  id,
  canvasId: CANVAS,
  pageId: PAGE,
  x: 10,
  y: 20,
  snippet: '',
  fromName: 'Ann',
  fromUserId: 'ann',
  text: '',
  at: AT,
  ink: {
    strokes: [{ kind: 'pen', points: [{ x: 10, y: 20 }] }],
    color,
    bbox: { x: 10, y: 20, width: 0, height: 0 },
    frameId: 'f1',
    frameVersion: 1,
    localBbox: { x: 10, y: 20, width: 0, height: 0 },
  },
  intent: INTENT[color],
  targets: [],
  refs: [],
  reviewId,
  ...extra,
})

async function start() {
  const data = await persist.hydrate()
  store.init(data.canvases)
  actions.hydrateLogs(data)
  await actions.backfillElementIds(data.legacyCommentSelectors)
}
const rows = async () => [
  await db.select().from(t.comments).orderBy(asc(t.comments.id)),
  await db.select().from(t.reviews).orderBy(asc(t.reviews.id)),
  await db.select().from(t.frames),
]

beforeAll(async () => {
  const { migrate } = await import('drizzle-orm/pglite/migrator')
  await migrate(db as unknown as ReturnType<typeof pgliteDrizzle>, { migrationsFolder: 'server/db/migrations' })
  const made = { createdAt: 1, updatedAt: 1 }
  await db.insert(t.canvases).values({ id: CANVAS, name: 'Notes', pages: [{ id: PAGE, name: 'Page 1' }], ...made })
  const box = { x: 0, y: 0, width: 400, height: 300, updatedBy: 'Ann', ...made }
  const by = { approvedBy: 'Ann', approvedByUserId: 'ann', approvedAt: AT, approvedFrameUpdatedAt: 1 }
  const asked = { status: 'draft', category: 'draft', statusId: 'changes', ...by } as const
  await db
    .insert(t.frames)
    .values({ id: 'f1', canvasId: CANVAS, pageId: PAGE, name: 'Hero', html: '<h1>Hi</h1>', approval: asked, ...box })
  const review = { canvasId: CANVAS, pageId: PAGE, authorName: 'Ann', authorUserId: 'ann', createdAt: AT }
  await db.insert(t.reviews).values([
    { ...review, id: 'draft', status: 'draft' },
    { ...review, id: 'sent', status: 'sent', sentAt: AT },
    { ...review, id: 'done', status: 'done', sentAt: AT, doneAt: AT },
  ])
  const solved = { resolvedAt: AT, resolvedBy: 'Claude' }
  await db.insert(t.comments).values([
    mark('draft-fix', 'draft', 'red', { text: 'Bigger' }),
    mark('draft-idea', 'draft', 'blue'),
    mark('sent-open', 'sent', 'red', { text: 'Darker', forAgent: true, targetAgent: 'Diazo' }),
    mark('sent-failed', 'sent', 'green', {
      claimedBy: 'Diazo',
      claimedAt: AT,
      failedAt: AT,
      failureReason: 'No key',
    }),
    mark('sent-solved', 'sent', 'red', solved),
    mark('done-solved', 'done', 'red', solved),
  ])
  actions.wire(room, () => {})
  events.onCanvasEvent(told)
}, 60_000)

it('opens with every mark, writes nothing, tells nobody and starts no agent', async () => {
  const before = await rows()
  await start()
  await start()
  expect(await rows()).toEqual(before)
  expect(
    actions
      .getComments(CANVAS)
      .map(({ id }) => id)
      .sort(),
  ).toEqual(['done-solved', 'draft-fix', 'draft-idea', 'sent-failed', 'sent-open', 'sent-solved'])
  await new Promise((done) => setTimeout(done, 20))
  for (const call of [room, told, woken]) expect(call).not.toHaveBeenCalled()
})

it('leaves the marks of the draft to their author, and those of the others as they are', () => {
  const lock = (id: string, user: string) => {
    const comments = actions.getComments(CANVAS)
    const comment = comments.find((c) => c.id === id)!
    const status = actions.getReviews(CANVAS).find((r) => r.id === comment.reviewId)?.status
    expect(actions.lockOf(comment, user)).toBe(drawingLock(comment, comments, status, user))
    return actions.lockOf(comment, user)
  }
  expect(lock('draft-fix', 'ann')).toBeUndefined()
  expect(lock('draft-fix', 'ben')).toBe('author')
  expect(lock('sent-open', 'ann')).toBe('agent')
  expect(lock('done-solved', 'ann')).toBe('agent')
})

it('lets an agent finish the sent review, and asks for nothing from the draft', () => {
  expect(readableReview(CANVAS, 'draft')).toBeUndefined()
  const review = readableReview(CANVAS, 'sent')!
  const agent = { name: 'Claude' }
  const { comments } = chooseComments(store.getCanvas(CANVAS)!, {}, { agent, review })
  expect(comments.map(({ id }) => id)).toEqual(['sent-failed', 'sent-open', 'sent-solved'])
  /* the one that failed is taken again, the solved one is not */
  expect(actions.takeComments(comments, agent).map(({ id }) => id)).toEqual(['sent-failed', 'sent-open'])
  const statusOfReview = () => actions.getReviews(CANVAS).find((r) => r.id === 'sent')?.status
  actions.resolveComment('sent-open', 'Claude')
  expect(statusOfReview()).toBe('sent')
  actions.resolveComment('sent-failed', 'Claude')
  expect(statusOfReview()).toBe('done')
  /* the frame still has the two marks of the draft, open comments like any other */
  const status = () => actions.frameStatusView(store.getFrame('f1')!).status
  expect(status()).toBe('Changes requested')
  actions.resolveComment('draft-fix', 'Ann')
  actions.deleteDrawing(actions.findComment('draft-idea')!)
  expect(status()).toBe('Changes requested')
})

it('lets an old mark follow its frame: the turn is found at the start, and written before it changes', async () => {
  const box = { x: 100, y: 50, width: 400, height: 200, createdAt: 1, updatedAt: 1, updatedBy: 'Ann' }
  await db
    .insert(t.frames)
    .values({ id: 'turned', canvasId: CANVAS, pageId: PAGE, name: 'Turned', html: '<p>Hi</p>', rotation: 90, ...box })
  const points = [
    { x: 180, y: 90 },
    { x: 260, y: 130 },
  ]
  const old = mark('turned-fix', 'draft', 'red')
  await db.insert(t.comments).values({
    ...old,
    ink: {
      ...old.ink!,
      strokes: [{ kind: 'arrow', points }],
      frameId: 'turned',
      local: [points.map((p) => ({ x: p.x - box.x, y: p.y - box.y }))],
    },
  })
  const row = async () => (await rows())[0]!.find((c) => 'ink' in c && c.id === 'turned-fix') as { ink: MarkInk }
  const before = await row()
  await start()
  /* until then a start finds the same again, so nothing is written */
  expect(await row()).toEqual(before)
  const seen = () => {
    const strokes = inkNow(actions.findComment('turned-fix')!.ink!, store.getFrame('turned'))
    return strokes[0]!.points.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) }))
  }
  expect(seen()).toEqual(points)
  await store.load(CANVAS)
  actions.updateFrame('turned', { rotation: 180 }, { name: 'Ann', kind: 'user', color: '#000' })
  /* a quarter turn more round the middle of the frame, (300, 150) */
  const turned = points.map((p) => ({ x: 300 - (p.y - 150), y: 150 + (p.x - 300) }))
  expect(seen()).toEqual(turned)
  await expect.poll(async () => (await row()).ink.turn).toBe(90)
  /* the frame is written a moment later */
  const turnOfRow = async () => (await db.select().from(t.frames)).find((f) => f.id === 'turned')!.rotation
  await expect.poll(turnOfRow, { timeout: 5_000 }).toBe(180)
  await start()
  expect(seen()).toEqual(turned)
})
