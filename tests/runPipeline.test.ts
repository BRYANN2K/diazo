import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Client, startServer, until, type Room, type Server } from './harness.ts'
import { createFrame, RUN_ENV, RunBoard, statesOf } from './runRig.ts'
import { hang, StubModel, type StubTurn } from './stubModel.ts'
import type { RunEvent } from '../shared/runs.ts'

/**
 * The agent's work end to end on the REAL server (docs/runs.md): a person
 * queues a card or asks in the chat, the queue leases its run, the resident
 * works it on a stub model over HTTP (./stubModel.ts), and the run is read
 * back over the room and over REST. Then the process is killed mid-run and the
 * next one, on the same database, picks the run up and finishes it.
 */

let server: Server
let owner: Client
let stub: StubModel
let board: RunBoard

beforeAll(async () => {
  stub = await StubModel.start()
  server = await startServer(RUN_ENV)
  owner = await new Client(server).signUp('pipeline-owner@test.dev', 'Owner')
  await stub.connect(owner)
}, 70_000)

afterAll(async () => {
  server?.stop()
  await stub?.stop()
})

beforeEach(async () => {
  board = await RunBoard.open(owner)
})

/** The room's events of one run, in the order they came. */
const heard = (room: Room, runId: string) =>
  room.messages.flatMap((m) => (m.type === 'run:event' ? [m.event as RunEvent] : [])).filter((e) => e.runId === runId)

const typesOf = (events: RunEvent[]) => events.map((e) => e.type)

describe('a card, from the queue to its end', () => {
  it('is worked by the model, and the room and REST read the same steps, text and frames', async () => {
    stub.says((turn) =>
      turn.since.length === 0
        ? { text: 'Drawing the pricing page.', calls: [createFrame('Pricing')] }
        : { text: 'The pricing page is ready.' },
    )
    const room = await owner.room(board.canvasId)
    const card = await board.queueCard('Design a pricing page')
    /* it leaves a frame, so it waits for a decision on it (tests/runReviewHttp.test.ts) */
    const run = await board.runOf(card, 'needs_review')

    const [frame] = await board.frames()
    expect(frame?.name).toBe('Pricing')
    expect(run).toMatchObject({ kind: 'task', attempt: 1, frameIds: [frame!.id], tokensIn: 200, tokensOut: 20 })
    expect(run.endedAt).toBeGreaterThan(run.startedAt!)
    expect(run.provider).toMatch(/^custom:/)

    const { events } = await board.run(run.id)
    expect(statesOf(events)).toEqual(['queued', 'running', 'needs_review'])
    expect(events.flatMap((e) => (e.type === 'text' ? [e.payload.delta] : []))).toEqual([
      'Drawing the pricing page.',
      'The pricing page is ready.',
    ])
    expect(events.find((e) => e.type === 'step_start')?.payload).toMatchObject({ tool: 'create_frame' })
    expect(events.find((e) => e.type === 'step_end')?.payload).toMatchObject({ tool: 'create_frame', ok: true })
    expect(events.find((e) => e.type === 'frame_touched')?.payload).toEqual({
      frameId: frame!.id,
      name: 'Pricing',
      created: true,
    })
    /* the room told the same story, event for event */
    await until(() => heard(room, run.id).length >= events.length, 'the room to hear the end')
    expect(heard(room, run.id)).toEqual(events)
    expect(events.map((e) => e.seq)).toEqual(events.map((_, i) => i + 1))
    room.close()
  })

  it('answers an ask in the chat, once', async () => {
    stub.says(() => ({ text: 'The canvas is empty.' }))
    const run = await board.runOf(await board.ask('What is on this canvas?'), 'done')
    expect(typesOf((await board.run(run.id)).events)).toEqual(['state', 'state', 'text', 'usage', 'state'])
    expect((await board.chat()).filter((m) => m.agent).map((m) => m.text)).toEqual(['The canvas is empty.'])
  })
})

describe('a run cut by SIGKILL', () => {
  it('is picked up by the next process as attempt 2, with nothing done twice', async () => {
    /* the first process gets as far as a frame for the card and a status for
       the ask, then dies inside a model turn */
    stub.says((turn) => {
      if (turn.tools.includes('ask_in_chat'))
        return turn.since.length === 0 ? { calls: [{ name: 'set_status', args: { status: 'Thinking' } }] } : hang()
      return turn.since.length === 0 ? { text: 'Drawing the hero.', calls: [createFrame('Hero')] } : hang()
    })
    const cut = await board.runOf(await board.queueCard('Design the hero'), 'running')
    await until(async () => (await board.run(cut.id)).run.frameIds.length > 0, 'the card to draw its frame')
    const [drawn] = await board.frames()

    const askBoard = await RunBoard.open(owner)
    const cutAsk = await askBoard.runOf(await askBoard.ask('Which font fits?'), 'running')
    await until(
      async () => (await askBoard.run(cutAsk.id)).events.some((e) => e.type === 'step_end'),
      'the ask to be mid-run',
    )
    /* both slots are taken: this one is still in the queue when the process dies */
    const waitingBoard = await RunBoard.open(owner)
    const waiting = await waitingBoard.ask('And which colour?')
    await waitingBoard.runOf(waiting, 'queued')
    /* what the process had said by then is in the database, not only in its memory */
    await new Promise((resolve) => setTimeout(resolve, 600))

    await server.crash()
    const resumedTurns: StubTurn[] = []
    stub.says((turn) => {
      if (turn.since.length === 0) resumedTurns.push(turn)
      if (turn.kickoff.includes('And which colour?')) return { text: 'Blue.' }
      if (turn.tools.includes('ask_in_chat')) return { text: 'Geist fits.' }
      return turn.since.length === 0
        ? { calls: [{ name: 'edit_frame_html', args: { frame_id: drawn!.id, find: '40px', replace: '64px' } }] }
        : { text: 'The hero is finished.' }
    })
    server = await startServer(RUN_ENV, server.dataDir)

    const askRun = await askBoard.runWhere((r) => r.id === cutAsk.id && r.state === 'done', 'the ask to be answered')
    expect(askRun.attempt).toBe(2)
    expect((await askBoard.chat()).map((m) => m.text)).toEqual(['Which font fits?', 'Geist fits.'])

    const cardRun = await board.runWhere((r) => r.id === cut.id && r.state === 'needs_review', 'the card to end')
    expect(cardRun).toMatchObject({ attempt: 2, frameIds: [drawn!.id] })
    expect((await board.frames()).map((f) => f.name)).toEqual(['Hero'])
    /* two processes worked on the frame, and it is still one the run created */
    expect((await board.review(cut.id)).frames).toMatchObject([
      { frameId: drawn!.id, change: 'created', decision: 'pending', editedSince: false },
    ])
    const { events } = await board.run(cut.id)
    expect(statesOf(events)).toEqual(['queued', 'running', 'queued', 'running', 'needs_review'])
    expect(events.map((e) => e.seq)).toEqual(events.map((_, i) => i + 1))
    expect(events.filter((e) => e.type === 'state' && e.payload.resumed)).toHaveLength(1)

    /* the ask that was only waiting is answered too, without anyone opening its canvas */
    expect(await waitingBoard.runOf(waiting, 'done')).toMatchObject({ attempt: 1 })

    /* each new attempt was told what the one before it did */
    const kickoffs = resumedTurns.map((turn) => turn.kickoff).filter((text) => !text.includes('And which colour?'))
    expect(kickoffs).toHaveLength(2)
    expect(kickoffs.every((text) => text.includes('Resumed work'))).toBe(true)
    expect(kickoffs.some((text) => text.includes(`“Hero” (${drawn!.id}, created)`))).toBe(true)
  }, 45_000)
})
