import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Client, startServer, type Server } from './harness.ts'
import { createFrame, RUN_ENV, RunBoard, statesOf } from './runRig.ts'
import { StubModel, type StubReply, type StubTurn } from './stubModel.ts'
import type { Run, RunAnswerPayload, RunQuestionPayload } from '../shared/runs.ts'
import type { AgentTask, ChatMessage } from '../shared/types.ts'

/**
 * A run that waits for the person, on the REAL server (docs/runs.md,
 * Questions and plans): the agent asks or proposes a plan on a stub model,
 * the person answers through the route or in the thread, and the same run
 * carries on with the answer.
 */

/* a task allowance, so what each request costs can be read back */
const env = { ...RUN_ENV, RESIDENT_TASK_LIMIT: '25' }

let server: Server
let owner: Client
let stub: StubModel
let board: RunBoard

beforeAll(async () => {
  stub = await StubModel.start()
  server = await startServer(env)
  owner = await new Client(server).signUp('answers-owner@test.dev', 'Owner')
  await stub.connect(owner)
}, 70_000)

afterAll(async () => {
  server?.stop()
  await stub?.stop()
})

beforeEach(async () => {
  board = await RunBoard.open(owner, 'Answers')
})

const QUESTION = { question: 'Which theme?', options: ['Dark', 'Light'], suggested: 'Dark', why: 'It fits the brand.' }
const PLAN = {
  summary: 'Two screens for pricing',
  screens: [
    { name: 'Pricing', width: 1440, height: 900, outline: 'Three tiers' },
    { name: 'FAQ', width: 1440, height: 900, outline: 'Six questions' },
  ],
}

const ANSWERED = 'Answers you were waiting for'
/** Ends the first turn on this call; once answered, replies and remembers the kickoff. */
function endsOn(call: NonNullable<StubReply['calls']>[number], then: StubReply = { text: 'Carrying on.' }): StubTurn[] {
  const resumed: StubTurn[] = []
  stub.says((turn) => {
    if (!turn.kickoff.includes(ANSWERED)) return { calls: [call] }
    resumed.push(turn)
    return then
  })
  return resumed
}
const asks = () => endsOn({ name: 'ask_in_chat', args: QUESTION })
const proposes = (then?: StubReply) => endsOn({ name: 'propose_plan', args: PLAN }, then)

const answer = (runId: string, body: { option?: string; text?: string }, as = owner) =>
  as.post(`/api/runs/${runId}/answer`, body)

const answersOf = async (run: Run) =>
  (await board.run(run.id)).events.flatMap((e): RunAnswerPayload[] => (e.type === 'answer' ? [e.payload] : []))

describe('a question', () => {
  it.each([
    ['an option through the route', (run: Run) => answer(run.id, { option: 'Light' }), 'Light', 'picked'],
    ['a text through the route', (run: Run) => answer(run.id, { text: 'Sepia, please' }), 'Sepia, please', 'answered'],
    ['a reply in the thread', (_: Run, thread: string) => board.say('Dark', thread), 'Dark', 'answered'],
  ])('is answered by %s, and the same run carries on with it', async (_, reply, words, verb) => {
    const resumed = asks()
    const message = await board.ask('Design a pricing page')
    const waiting = await board.runOf(message, 'needs_input')
    const { events } = await board.run(waiting.id)
    const question = events.find((e) => e.type === 'question')?.payload as RunQuestionPayload
    const line = (await board.chat()).at(-1)!
    expect(question).toEqual({
      id: expect.any(String),
      text: 'Which theme?',
      options: ['Dark', 'Light'],
      suggested: 'Dark',
      why: 'It fits the brand.',
      messageId: line.id,
    })
    expect((await reply(waiting, message.id)).status).toBe(200)
    const done = await board.runOf(message, 'done')
    expect(done).toMatchObject({ id: waiting.id, attempt: 1 })
    expect(await board.runs()).toHaveLength(1)
    expect(statesOf((await board.run(done.id)).events)).toEqual([
      'queued',
      'running',
      'needs_input',
      'queued',
      'running',
      'done',
    ])
    expect(await answersOf(done)).toEqual([
      {
        text: words,
        questionId: question.id,
        ...(verb === 'picked' ? { option: words } : {}),
        by: 'Owner',
        messageId: expect.any(String),
      },
    ])
    /* in the thread as that person, and in the agent's next turn */
    expect((await board.chat()).map((m) => [m.from, m.text])).toEqual([
      ['Owner', 'Design a pricing page'],
      [line.from, 'Which theme?'],
      ['Owner', words],
      [line.from, 'Carrying on.'],
    ])
    expect(resumed).toHaveLength(1)
    expect(resumed[0]!.kickoff).toContain(`Owner ${verb}: "${words}"`)
  })

  it('takes one answer: of two at once one wins, and a late one reads the state', async () => {
    asks()
    const run = await board.runOf(await board.ask('Design a pricing page'), 'needs_input')
    expect((await answer(run.id, { option: 'Sepia' })).status).toBe(400)
    expect((await answer(run.id, {})).status).toBe(400)
    const both = await Promise.all([answer(run.id, { option: 'Dark' }), answer(run.id, { option: 'Light' })])
    expect(both.map((res) => res.status).sort()).toEqual([200, 409])
    await board.runWhere((r) => r.id === run.id && r.state === 'done', 'the run to end')
    const late = await answer(run.id, { option: 'Dark' })
    expect(late.status).toBe(409)
    expect(await late.json()).toMatchObject({ state: 'done' })
    expect(await answersOf(run)).toHaveLength(1)
  })

  it('costs whoever answers nothing, and carries on for the person who asked', async () => {
    /* an editor with no model of their own: what they ask is metered */
    const editor = await new Client(server).signUp('answers-editor@test.dev', 'Editor')
    await owner.patch(`/api/canvases/${board.canvasId}`, { linkAccess: 'edit' })
    const used = async () => ((await (await editor.get('/api/agent-allowance')).json()) as { used: number }).used
    asks()
    const message = await board.ask('Design a pricing page')
    const run = await board.runOf(message, 'needs_input')
    expect((await board.as(editor).say('Dark', message.id)).status).toBe(200)
    expect(await board.runOf(message, 'done')).toMatchObject({ id: run.id, owner: { name: 'Owner' } })
    expect(await answersOf(run)).toMatchObject([{ text: 'Dark', by: 'Editor' }])
    expect(await used()).toBe(0)
  })

  it('is still answered after a restart', async () => {
    asks()
    const message = await board.ask('Design a pricing page')
    const run = await board.runOf(message, 'needs_input')
    await new Promise((resolve) => setTimeout(resolve, 300))
    await server.crash()
    const resumed = asks()
    server = await startServer(env, server.dataDir)
    expect((await answer(run.id, { option: 'Light' })).status).toBe(200)
    expect(await board.runOf(message, 'done')).toMatchObject({ id: run.id, attempt: 1 })
    expect(resumed[0]!.kickoff).toContain('Owner picked: "Light"')
  }, 40_000)
})

describe('a plan', () => {
  const planned = async () => {
    const message = await board.ask('Design pricing')
    const run = await board.runOf(message, 'needs_input')
    const card = (await board.chat()).find((m) => m.plan)!
    expect((await board.run(run.id)).events.find((e) => e.type === 'plan')?.payload).toEqual({
      summary: PLAN.summary,
      screens: ['Pricing', 'FAQ'],
      messageId: card.id,
    })
    return { message, run, card }
  }

  it('waits, and Go design ends it while its cards run on their own', async () => {
    proposes()
    const { message, run, card } = await planned()
    stub.says((turn) =>
      turn.since.length === 0 ? { calls: [createFrame('Screen')] } : { text: 'Designed the screen.' },
    )
    const res = await owner.post(`/api/chat/${card.id}/launch`)
    expect(res.status).toBe(200)
    const { cards } = (await res.json()) as { message: ChatMessage; cards: AgentTask[] }
    expect(await board.runOf(message, 'done')).toMatchObject({ id: run.id })
    expect(cards).toHaveLength(2)
    for (const queued of cards) expect((await board.runOf(queued, 'needs_review')).id).not.toBe(run.id)
  })

  it('ends stopped when it is canceled', async () => {
    proposes()
    const { message, run, card } = await planned()
    expect((await owner.post(`/api/chat/${card.id}/cancel`)).status).toBe(200)
    expect(await board.runOf(message, 'stopped')).toMatchObject({ id: run.id })
    expect((await answer(run.id, { text: 'One more screen' })).status).toBe(409)
  })

  it('takes a change asked for in the thread as an answer, and proposes again in the same run', async () => {
    const shorter = { ...PLAN, summary: 'One screen for pricing', screens: PLAN.screens.slice(0, 1) }
    const resumed = proposes({ calls: [{ name: 'propose_plan', args: shorter }] })
    const { message, run } = await planned()
    expect((await board.say('Drop the FAQ', message.id)).status).toBe(200)
    await board.runWhere((r) => r.id === run.id && r.state === 'needs_input' && r.tokensIn >= 200, 'the second plan')
    expect(await board.runs()).toHaveLength(1)
    expect(resumed[0]!.kickoff).toContain('Owner replied: "Drop the FAQ"')
    const plans = (await board.chat()).flatMap((m) => (m.plan ? [m.plan] : []))
    expect(plans.map((plan) => [plan.summary, plan.status])).toEqual([
      ['Two screens for pricing', 'revised'],
      ['One screen for pricing', 'proposed'],
    ])
  })
})
