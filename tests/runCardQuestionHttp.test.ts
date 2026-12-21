import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest'
import { Client, startServer, type Server } from './harness.ts'
import { createFrame, RUN_ENV, RunBoard, statesOf } from './runRig.ts'
import { StubModel } from './stubModel.ts'

/**
 * A board card that asks, on the REAL server (docs/runs.md, Questions and
 * plans). The first case replays a real one: a card whose whole text was
 * "test" got words and no change back, and ended failed on what was a
 * question. The run now waits with those words, and the answer carries it on.
 */

const WORDS = 'I cannot tell what you want from “test”. What should I build?'

let server: Server
let owner: Client
let stub: StubModel
let board: RunBoard

beforeAll(async () => {
  stub = await StubModel.start()
  server = await startServer(RUN_ENV)
  owner = await new Client(server).signUp('card-questions@test.dev', 'Owner')
  await stub.connect(owner)
}, 70_000)

afterAll(async () => {
  server?.stop()
  await stub?.stop()
})

beforeEach(async () => {
  board = await RunBoard.open(owner, 'Card questions')
})

const answer = (runId: string, body: { option?: string; text?: string }, as = owner) =>
  as.post(`/api/runs/${runId}/answer`, body)
const questionOf = async (runId: string) =>
  (await board.run(runId)).events.flatMap((e) => (e.type === 'question' ? [e.payload] : []))

it('waits with the words it ended on, and the same run builds what the answer says', async () => {
  const kickoffs: string[] = []
  stub.says((turn) => {
    if (!turn.kickoff.includes('make it a pricing page')) return { text: WORDS }
    kickoffs.push(turn.kickoff)
    return turn.since.length === 0 ? { calls: [createFrame('Pricing')] } : { text: 'The pricing page is ready.' }
  })
  const card = await board.queueCard('test')
  const waiting = await board.runOf(card, 'needs_input')
  expect(waiting.error).toBeUndefined()
  expect(await questionOf(waiting.id)).toEqual([{ id: expect.any(String), text: WORDS }])
  /* nothing went to the chat: a card's question is on its run */
  expect(await board.chat()).toEqual([])

  const res = await answer(waiting.id, { text: 'Right, make it a pricing page.' })
  expect(res.status).toBe(200)
  expect(await res.json()).toEqual({ run: expect.objectContaining({ id: waiting.id, attempt: 1 }) })
  const done = await board.runOf(card, 'needs_review')
  expect(done).toMatchObject({ id: waiting.id, attempt: 1 })
  expect(await board.runs()).toHaveLength(1)
  expect((await board.review(done.id)).frames).toMatchObject([{ name: 'Pricing', change: 'created' }])
  const { events } = await board.run(done.id)
  expect(statesOf(events)).toEqual(['queued', 'running', 'needs_input', 'queued', 'running', 'needs_review'])
  expect(events.some((e) => e.type === 'error')).toBe(false)
  expect(events.find((e) => e.type === 'answer')?.payload).toEqual({
    text: 'Right, make it a pricing page.',
    questionId: (await questionOf(done.id))[0]?.id,
    by: 'Owner',
  })
  expect(kickoffs[0]).toContain(`You asked: "${WORDS}"`)
  expect(kickoffs[0]).toContain('Owner answered: "Right, make it a pricing page."')
  expect((await answer(done.id, { text: 'Too late' })).status).toBe(409)
})

it('asks with options, keeps its question through a restart, and takes one of them from an editor only', async () => {
  const asks = { question: 'Which page?', options: ['Home', 'Pricing'], suggested: 'Pricing', why: 'It sells.' }
  stub.says((turn) => {
    if (!turn.kickoff.includes('Owner picked: "Home"')) return { calls: [{ name: 'ask_question', args: asks }] }
    return turn.since.length === 0 ? { calls: [createFrame('Home')] } : { text: 'Done.' }
  })
  const viewer = await new Client(server).signUp('card-questions-viewer@test.dev', 'Viewer')
  await owner.patch(`/api/canvases/${board.canvasId}`, { linkAccess: 'view' })
  const card = await board.queueCard('Design a page')
  const run = await board.runOf(card, 'needs_input')
  expect(await questionOf(run.id)).toEqual([
    {
      id: expect.any(String),
      text: 'Which page?',
      options: ['Home', 'Pricing'],
      suggested: 'Pricing',
      why: 'It sells.',
    },
  ])
  expect((await answer(run.id, { option: 'Home' }, viewer)).status).toBe(403)
  await new Promise((resolve) => setTimeout(resolve, 300))
  await server.crash()
  server = await startServer(RUN_ENV, server.dataDir)
  expect(await board.runOf(card, 'needs_input')).toMatchObject({ id: run.id, attempt: 1 })
  expect((await answer(run.id, { option: 'About' })).status).toBe(400)
  expect((await answer(run.id, { option: 'Home' })).status).toBe(200)
  expect(await board.runOf(card, 'needs_review')).toMatchObject({ id: run.id, attempt: 1 })
  expect((await board.frames()).map((frame) => frame.name)).toEqual(['Home'])
}, 40_000)
