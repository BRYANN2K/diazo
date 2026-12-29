import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { drizzle as pgliteDrizzle } from 'drizzle-orm/pglite'
import type { Run } from '../shared/runs.ts'
import type { ElementComment } from '../shared/types.ts'
import { db } from '../server/db/index.ts'
import { Client, startServer, type Server } from './harness.ts'
import { StubModel, type StubTurn } from './stubModel.ts'

/* A comment with a question that waits must still wait across a restart: the database rows,
   not just memory, say that nobody is on it and what was asked. */
vi.mock('../server/db/index.ts', async () => {
  const { PGlite } = await import('@electric-sql/pglite')
  const { drizzle } = await import('drizzle-orm/pglite')
  const schema = await import('../server/db/schema.ts')
  return { db: drizzle(new PGlite(), { schema }) }
})

const persist = await import('../server/db/persist.ts')
const actions = await import('../server/actions.ts')
const { store } = await import('../server/store.ts')
const { DEFAULT_ROLE_ID, roleName } = await import('../shared/agents.ts')

const AGENT = roleName(DEFAULT_ROLE_ID)

beforeAll(async () => {
  const { migrate } = await import('drizzle-orm/pglite/migrator')
  await migrate(db as unknown as ReturnType<typeof pgliteDrizzle>, { migrationsFolder: 'server/db/migrations' })
  actions.wire(
    () => {},
    () => {},
  )
})

it('keeps a comment with a question out of the agent queue after a reload', async () => {
  /* a comment on a page: the canvas has to be there for its thread to take words */
  const canvas = store.createCanvas('Hand back', 'alice')
  const CANVAS = canvas.id
  const request: ElementComment = {
    id: 'q1',
    canvasId: CANVAS,
    pageId: canvas.pages![0]!.id,
    x: 10,
    y: 10,
    snippet: '',
    from: 'alice',
    fromUserId: 'alice',
    text: `@${DEFAULT_ROLE_ID} make it pop`,
    /* asked just now: a request that has waited for long reads as one that nobody took */
    at: Date.now(),
    forAgent: true,
    targetAgent: AGENT,
  }
  await persist.saveCommentNow(request)
  actions.hydrateLogs({
    tasks: new Map(),
    feedback: new Map(),
    comments: new Map([[CANVAS, [request]]]),
    activity: new Map(),
    decisions: new Map(),
    proposals: new Map(),
  })
  expect(actions.takeAgentCommentsFor(CANVAS, AGENT, 'alice')).toHaveLength(1)
  const choices = ['The title', 'All four']
  const asked = actions.askQuestion('q1', { name: AGENT, isDiazo: true }, { text: 'Which one?', choices })
  if ('stays' in asked) throw new Error(`not asked: ${JSON.stringify(asked.stays)}`)
  expect(asked.comment.forAgent).toBeUndefined()
  await persist.saveCommentNow(asked.question)
  await persist.saveCommentNow(asked.comment)

  const { comments } = await persist.hydrate()
  const reloaded = comments.get(CANVAS)?.find((c) => c.id === 'q1')
  expect(reloaded?.forAgent).toBeUndefined()
  expect(reloaded?.claimedBy).toBeUndefined()
  expect(reloaded?.questionId).toBe(asked.question.id)
  expect(comments.get(CANVAS)?.find((c) => c.id === asked.question.id)?.question).toEqual({ kind: 'words', choices })
  actions.hydrateLogs({
    tasks: new Map(),
    feedback: new Map(),
    comments,
    activity: new Map(),
    decisions: new Map(),
    proposals: new Map(),
  })
  expect(actions.takeAgentCommentsFor(CANVAS, AGENT, 'alice')).toEqual([])
})

/* The same with the whole server and a scripted model: what Diazo does with the answer, and that
   no run and no task is added for it. */
describe('a question that Diazo asks, on a server', () => {
  let stub: StubModel
  let server: Server
  let ada: Client
  let canvasId: string
  let frameId: string
  let made = 0

  const WORDS = 'Only this title, or all four?'
  const json = async <T>(res: Promise<Response>) => (await (await res).json()) as T
  const spent = async () => (await json<{ used: number }>(ada.get('/api/agent-allowance'))).used
  const runs = () => json<Run[]>(ada.get(`/api/canvases/${canvasId}/runs`))
  const comments = async () => {
    const room = await ada.room(canvasId)
    room.close()
    return room.messages.find((m) => m.type === 'init')!.comments as ElementComment[]
  }
  const kept = async (id: string) => (await comments()).find((c) => c.id === id)!
  async function comment(text: string) {
    const id = `softer-${String(++made).padStart(3, '0')}`
    await ada.post(`/api/frames/${frameId}/comments`, { id, selector: 'h1', x: 5, y: 5, text })
    return id
  }
  const call = (name: string, args: Record<string, unknown>) => ({ name, args })
  const asks = (id: string) =>
    call('reply_to_comment', { comment_id: id, text: WORDS, choices: ['Only this', 'All four'] })
  const does = (id: string) => [
    call('reply_to_comment', { comment_id: id, text: 'It is softer now.' }),
    call('resolve_comment', { comment_id: id }),
  ]
  const hasSolved = ({ since }: StubTurn, id: string) =>
    since.join('\n').includes(`resolve_comment({"comment_id":"${id}"`)
  const solved = (...ids: string[]) =>
    expect
      .poll(
        async () => {
          const now = await comments()
          return ids.filter((id) => now.some((c) => c.id === id && c.resolvedAt)).length
        },
        { timeout: 30_000 },
      )
      .toBe(ids.length)

  beforeAll(async () => {
    stub = await StubModel.start()
    server = await startServer({ ...stub.tierEnv(), RESIDENT_TASK_LIMIT: '25' })
    ada = await new Client(server).signUp('ada@softer.test', 'Ada')
    const canvas = await json<{ id: string }>(ada.post('/api/canvases', { name: 'Softer' }))
    canvasId = canvas.id
    const frame = { name: 'Hero', html: '<h1>Loud</h1>', x: 0, y: 0, width: 400, height: 300 }
    frameId = (await json<{ id: string }>(ada.post(`/api/canvases/${canvasId}/frames`, frame))).id
  }, 70_000)

  afterAll(async () => {
    server?.stop()
    await stub?.stop()
  })

  it('goes on in the same run, after the comment it is on, at no task more', async () => {
    const [asked, other] = [await comment('Make the title softer'), await comment('Less air above it')]
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    stub.says(async (turn) => {
      if (!turn.since.length) return { calls: [asks(asked)] }
      if (!hasSolved(turn, other)) {
        await held
        return { calls: does(other) }
      }
      const isAnswered = turn.since.join('\n').includes('The person answered your question')
      return isAnswered && !hasSolved(turn, asked) ? { calls: does(asked) } : { text: 'Done.' }
    })
    const { ask } = await json<{ ask: { id: string } }>(
      ada.post(`/api/canvases/${canvasId}/asks`, { agent: 'Diazo', commentIds: [asked, other] }),
    )
    await expect.poll(async () => (await kept(asked)).questionId, { timeout: 30_000 }).toBeDefined()
    const [tasks, runsBefore] = [await spent(), (await runs()).length]
    const question = (await kept(asked)).questionId!
    expect((await ada.post(`/api/comments/${asked}/replies`, { text: 'All four', question })).status).toBe(200)
    /* it waits for the run that is on the other one */
    expect(await kept(asked)).toMatchObject({ forAgent: true, targetAgent: 'Diazo', reviewId: ask.id })
    release()
    await solved(asked, other)
    await expect.poll(async () => (await runs()).find((r) => r.asked?.id === ask.id)!.state).toBe('done')
    expect([await spent(), (await runs()).length]).toEqual([tasks, runsBefore])
  }, 90_000)

  it('starts again on words that name it, once its run has ended, in the run of the question', async () => {
    const id = 'softer-title'
    stub.says((turn) => {
      if (turn.since.length) return { text: 'Done.' }
      return { calls: turn.kickoff.includes('@Diazo Both of them') ? does(id) : [asks(id)] }
    })
    await ada.post(`/api/frames/${frameId}/comments`, { id, selector: 'h1', x: 5, y: 5, text: '@Diazo softer title' })
    const waiting = async () => (await runs()).filter((r) => r.asked?.comments.some((c) => c.id === id))
    await expect.poll(async () => (await waiting())[0]?.state, { timeout: 30_000 }).toBe('needs_input')
    const [tasks, runsBefore] = [await spent(), (await runs()).length]
    expect((await ada.post(`/api/comments/${id}/replies`, { text: '@Diazo Both of them' })).status).toBe(200)
    await solved(id)
    await expect.poll(async () => (await waiting()).map((r) => r.state)).toEqual(['done'])
    expect([await spent(), (await runs()).length]).toEqual([tasks, runsBefore])
  }, 90_000)
})
