import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentModel, AgentTurnRequest, AgentTurnResult } from '../server/agentModel.ts'
import type { ServerMessage } from '../shared/types.ts'
import type { Run, RunEvent } from '../shared/runs.ts'

/**
 * Runs written by the resident (docs/runs.md) with a scripted model standing
 * in for the provider: a board card and a chat ask each go queued, running,
 * then through their steps, streamed text, touched frames and usage to a
 * settled state, persisted and broadcast in the same order. Stop ends a run
 * `stopped`; a provider that throws ends it `failed` after an error event.
 * A client that joins mid-run reads the run over REST, then follows the room
 * without a gap or a duplicate.
 */

const mocks = vi.hoisted(() => ({ pickModel: vi.fn() }))

/* every write to the canvas tables is out of scope: the run registry has its
   own persistence, captured below */
vi.mock('../server/db/persist.ts', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return Object.fromEntries(
    Object.entries(actual).map(([key, value]) => [key, typeof value === 'function' ? async () => undefined : value]),
  )
})
/* the anti-slop lint gate is out of scope too: with a renderer (CI) it flags
   the bare fixture and asks the model for a turn the script does not have */
vi.mock('../server/lint.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../server/lint.ts')>()),
  lintAndStore: async () => undefined,
}))
vi.mock('../server/agentModel.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../server/agentModel.ts')>()),
  pickModel: mocks.pickModel,
}))

const actions = await import('../server/actions.ts')
const runs = await import('../server/runs.ts')
const { agentRunDeps } = await import('../server/agentRuns.ts')
const { store } = await import('../server/store.ts')
/* loaded for its wiring: it picks up the queued cards and asks */
await import('../server/resident.ts')
const { mergeRunEvents, firstGap } = await import('../shared/runs.ts')
const runLifecycle = await import('../server/runLifecycle.ts')

type Turn = (req: AgentTurnRequest) => Promise<AgentTurnResult> | AgentTurnResult

const USAGE = { model: 'scripted-1', inputTokens: 120, outputTokens: 30, cacheReadTokens: 0, cacheWriteTokens: 0 }

/** The model stand-in: answers each turn from the script, in order. */
function scripted(turns: Turn[]): AgentModel & { run: ReturnType<typeof vi.fn> } {
  let at = 0
  const run = vi.fn(async (req: AgentTurnRequest) => {
    const turn = turns[at++]
    if (!turn) throw new Error(`the script has no turn ${at}`)
    return turn(req)
  })
  /* text-only, so a card does not wait on a screenshot to be verified */
  return { provider: 'anthropic-key', label: 'Claude API (scripted-1)', userId: 'ann', vision: false, run }
}

/** Speak the words through the run's stream, then answer with them. */
function say(req: AgentTurnRequest, ...parts: string[]) {
  for (const part of parts) req.onText?.(part)
  return { type: 'text' as const, text: parts.join('') }
}

let broadcasts: ServerMessage[] = []
let savedRuns: Run[] = []
let savedEvents: RunEvent[] = []
let canvasId = ''
let frameId = ''

const runMessages = () => broadcasts.filter((m) => m.type === 'run' || m.type === 'run:event')
const eventsOf = (runId: string) =>
  broadcasts.flatMap((m) => (m.type === 'run:event' && m.event.runId === runId ? [m.event] : []))
const statesOf = (runId: string) => eventsOf(runId).flatMap((e) => (e.type === 'state' ? [e.payload.to] : []))

beforeEach(() => {
  broadcasts = []
  savedRuns = []
  savedEvents = []
  runs._resetRuns()
  const capture = (_canvasId: string, msg: ServerMessage) => void broadcasts.push(msg)
  actions.wire(capture, () => {})
  runs.wireRuns(capture)
  runs.runDeps.saveRun = async (run) => void savedRuns.push(run)
  runs.runDeps.saveEvent = async (event) => void savedEvents.push(event)
  agentRunDeps.insert = async () => {}
  mocks.pickModel.mockReset()
  canvasId = store.createCanvas('runs', 'ann').id
  const frame = actions.createFrame(
    canvasId,
    { name: 'Hero', html: '<!doctype html><html><body><h1>Hello</h1></body></html>' },
    { name: 'Ann', kind: 'user', color: '#000' },
  )
  frameId = frame!.id
})

afterEach(() => vi.useRealTimers())

async function settled(runId: string, state: Run['state']) {
  await vi.waitFor(() => expect(runs.getRun(runId)?.state).toBe(state), { timeout: 5000 })
  await runs.flushRuns()
}

describe('a board card is a run', () => {
  it('goes queued, running, through its steps and words, to done, written and broadcast in order', async () => {
    const model = scripted([
      (req) => ({
        content: [
          say(req, 'Tightening ', 'the hero.'),
          {
            type: 'tool_use',
            id: 'tu_1',
            name: 'edit_frame_html',
            input: { frame_id: frameId, find: 'Hello', replace: 'Hello there' },
          },
        ],
        stop_reason: 'tool_use',
        usage: USAGE,
      }),
      (req) => ({ content: [say(req, 'Done: the hero ', 'says hello there.')], stop_reason: 'end_turn', usage: USAGE }),
    ])
    mocks.pickModel.mockResolvedValue(model)

    const card = actions.addQueuedCard(canvasId, 'Make the hero friendlier', 'Ann', undefined, [], 'ann')!
    const run = runs.runForTask(card.id)!
    expect(run).toMatchObject({
      kind: 'task',
      state: 'queued',
      title: 'Make the hero friendlier',
      owner: { userId: 'ann', name: 'Ann' },
    })
    await settled(run.id, 'done')

    expect(statesOf(run.id)).toEqual(['queued', 'running', 'done'])
    const events = eventsOf(run.id)
    expect(events.map((e) => e.seq)).toEqual(events.map((_, i) => i + 1))
    expect(events.map((e) => e.type)).toEqual([
      'state', // queued
      'state', // running
      'text', // a turn's words, then what it cost
      'usage',
      'step_start',
      'step_end',
      'frame_touched',
      'text',
      'usage',
      'state', // done
    ])
    const step = events.find((e) => e.type === 'step_start')
    expect(step?.payload).toMatchObject({ tool: 'edit_frame_html', summary: 'Edit Hero', frameId })
    expect(events.find((e) => e.type === 'step_end')?.payload).toMatchObject({ ok: true })
    expect(events.find((e) => e.type === 'frame_touched')?.payload).toEqual({ frameId, name: 'Hero' })
    expect(events.flatMap((e) => (e.type === 'text' ? [e.payload.delta] : [])).join('')).toBe(
      'Tightening the hero.Done: the hero says hello there.',
    )

    /* the row: what ran it, what it cost in tokens, what it touched */
    expect(runs.getRun(run.id)).toMatchObject({
      state: 'done',
      provider: 'anthropic-key',
      model: 'scripted-1',
      tokensIn: 240,
      tokensOut: 60,
      frameIds: [frameId],
    })
    expect(runs.getRun(run.id)?.agentRunId).toBeTypeOf('string')

    /* persisted in the order it was broadcast */
    expect(savedEvents.filter((e) => e.runId === run.id)).toEqual(events)
    const rowsBroadcast = runMessages().flatMap((m) => (m.type === 'run' ? [m.run.state] : []))
    expect(savedRuns.map((r) => r.state)).toEqual(rowsBroadcast)
    expect(savedRuns.at(-1)?.state).toBe('done')
  })

  it('coalesces streamed text into one event per ~100 ms', async () => {
    vi.useFakeTimers()
    const id = runs.openRun({
      canvasId,
      kind: 'task',
      agent: 'Diazo',
      owner: { name: 'Ann' },
      title: 't',
      running: true,
    }).id
    const stream = runs.textStream(() => [id])
    stream.push('a')
    stream.push('b')
    vi.advanceTimersByTime(99)
    expect(eventsOf(id).filter((e) => e.type === 'text')).toHaveLength(0)
    vi.advanceTimersByTime(1)
    stream.push('c')
    stream.flush()
    expect(eventsOf(id).flatMap((e) => (e.type === 'text' ? [e.payload.delta] : []))).toEqual(['ab', 'c'])
  })

  it('ends `stopped` when a person stops it mid-turn, and takes no events after', async () => {
    let started!: () => void
    const running = new Promise<void>((resolve) => (started = resolve))
    const model = scripted([
      (req) =>
        new Promise((_, reject) => {
          req.onText?.('Starting…')
          req.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
          started()
        }),
    ])
    mocks.pickModel.mockResolvedValue(model)
    const card = actions.addQueuedCard(canvasId, 'Redo the pricing table', 'Ann', undefined, [], 'ann')!
    const run = runs.runForTask(card.id)!
    await running
    actions.stopCard(canvasId, card.id, 'Bob')
    await settled(run.id, 'stopped')
    await vi.waitFor(() => expect(model.run.mock.calls[0]?.[0].signal?.aborted).toBe(true))
    const events = eventsOf(run.id)
    expect(statesOf(run.id)).toEqual(['queued', 'running', 'stopped'])
    expect(events.at(-1)).toMatchObject({ type: 'state', payload: { to: 'stopped', by: 'Bob' } })
    expect(runs.getRun(run.id)?.error).toBeUndefined()
    /* the card itself pauses as before, so Retry starts it over */
    expect(actions.getTasks(canvasId).find((t) => t.id === card.id)?.failureReason).toBe('Stopped by Bob.')

    actions.retryCard(canvasId, card.id, 'Bob')
    expect(runs.getRun(run.id)).toMatchObject({ state: 'queued', attempt: 2 })
  })

  it('ends `failed` after an error event when the provider throws', async () => {
    mocks.pickModel.mockResolvedValue(
      scripted([
        () => {
          throw new Error('upstream 500')
        },
      ]),
    )
    const card = actions.addQueuedCard(canvasId, 'Add a footer', 'Ann', undefined, [], 'ann')!
    const run = runs.runForTask(card.id)!
    await settled(run.id, 'failed')
    const events = eventsOf(run.id)
    expect(events.slice(-2).map((e) => e.type)).toEqual(['error', 'state'])
    expect(events.at(-2)?.payload).toMatchObject({ retryable: true })
    expect(runs.getRun(run.id)?.error).toMatch(/hit a snag/)
    expect(savedEvents.filter((e) => e.runId === run.id)).toEqual(events)
  })
})

describe('a chat ask is a run', () => {
  const ask = (text: string) =>
    actions.postChatMessage(canvasId, { from: 'Ann', fromUserId: 'ann', text, askAgent: true })!

  it('goes queued, running, through a read step and streamed words, to done', async () => {
    mocks.pickModel.mockResolvedValue(
      scripted([
        (req) => ({
          content: [say(req, 'Let me look.'), { type: 'tool_use', id: 'tu_c1', name: 'get_canvas', input: {} }],
          stop_reason: 'tool_use',
          usage: USAGE,
        }),
        (req) => ({
          content: [say(req, 'One hero frame, ', 'nothing else yet.')],
          stop_reason: 'end_turn',
          usage: USAGE,
        }),
      ]),
    )
    const message = ask('What is on this canvas?')
    const run = runs.runForChat(message.id)!
    expect(run).toMatchObject({ kind: 'chat', state: 'queued', chatMessageId: message.id })
    await settled(run.id, 'done')
    expect(statesOf(run.id)).toEqual(['queued', 'running', 'done'])
    const types = eventsOf(run.id).map((e) => e.type)
    expect(types).toEqual(['state', 'state', 'text', 'usage', 'step_start', 'step_end', 'text', 'usage', 'state'])
    expect(savedEvents.filter((e) => e.runId === run.id)).toEqual(eventsOf(run.id))
  })

  it('waits on the person after a question, and settles when they answer in the thread', async () => {
    mocks.pickModel.mockResolvedValue(
      scripted([
        () => ({
          content: [{ type: 'tool_use', id: 'tu_q', name: 'ask_in_chat', input: { question: 'Dark or light?' } }],
          stop_reason: 'tool_use',
          usage: USAGE,
        }),
      ]),
    )
    const message = ask('Design a pricing page')
    const run = runs.runForChat(message.id)!
    await settled(run.id, 'needs_input')
    expect(eventsOf(run.id).find((e) => e.type === 'question')?.payload).toEqual({ text: 'Dark or light?' })
    /* the reply is a new ask with its own run; this one gets the answer */
    mocks.pickModel.mockResolvedValue(null)
    actions.postChatMessage(canvasId, {
      from: 'Ann',
      fromUserId: 'ann',
      text: 'Dark',
      threadId: message.id,
      askAgent: true,
    })
    expect(runs.getRun(run.id)?.state).toBe('done')
    expect(eventsOf(run.id).find((e) => e.type === 'answer')?.payload).toMatchObject({ text: 'Dark', by: 'Ann' })
  })

  it('ends `stopped` on Stop, aborting the model call', async () => {
    let started!: () => void
    const running = new Promise<void>((resolve) => (started = resolve))
    const model = scripted([
      (req) =>
        new Promise((_, reject) => {
          req.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
          started()
        }),
    ])
    mocks.pickModel.mockResolvedValue(model)
    const message = ask('Draft an onboarding flow')
    const run = runs.runForChat(message.id)!
    await running
    expect(actions.stopChatAsk(message.id, 'Bob')).toBeDefined()
    await settled(run.id, 'stopped')
    await vi.waitFor(() => expect(model.run.mock.calls[0]?.[0].signal?.aborted).toBe(true))
    expect(statesOf(run.id)).toEqual(['queued', 'running', 'stopped'])
    /* no closing message lands for a stopped ask, and it stays stopped */
    await vi.waitFor(() =>
      expect(actions.getTasks(canvasId).some((t) => t.agentName && !t.queuedBy && !t.endedAt)).toBe(false),
    )
    expect(actions.findChatMessage(message.id)).toMatchObject({ failureReason: 'Stopped by Bob.' })
    expect(actions.getChat(canvasId).filter((m) => m.agent)).toEqual([])
  })

  it('ends `failed` after an error event when the provider throws', async () => {
    mocks.pickModel.mockResolvedValue(
      scripted([
        () => {
          throw new Error('upstream 500')
        },
      ]),
    )
    const message = ask('Summarise the canvas')
    const run = runs.runForChat(message.id)!
    await settled(run.id, 'failed')
    expect(
      eventsOf(run.id)
        .slice(-2)
        .map((e) => e.type),
    ).toEqual(['error', 'state'])
  })
})

describe('a client that joins mid-run', () => {
  it('reads the run so far over REST, then the room, with every seq once', async () => {
    const id = runs.openRun({
      canvasId,
      kind: 'task',
      agent: 'Diazo',
      owner: { name: 'Ann' },
      title: 't',
      running: true,
    }).id
    for (let i = 0; i < 5; i++) runs.emit(id, { type: 'text', payload: { delta: `${i}` } })

    /* the client joins the room: from here on it hears every event */
    const heard: RunEvent[] = []
    runs.wireRuns((_c, msg) => {
      if (msg.type === 'run:event') heard.push(msg.event)
    })
    runs.emit(id, { type: 'text', payload: { delta: 'live-1' } })
    /* its REST read lands after one live event, before the next */
    const page = (await runs.readRun(id, 0))!
    runs.emit(id, { type: 'text', payload: { delta: 'live-2' } })
    runs.moveRun(id, 'done')

    const held = mergeRunEvents(mergeRunEvents([], heard), page.events)
    /* queued, running, five words, two live words, done */
    expect(held.map((e) => e.seq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
    expect(firstGap(held)).toBeUndefined()
    expect(page.nextAfter).toBeUndefined()
  })

  it('pages a long run by seq, from memory and from the database for what memory let go', async () => {
    const id = runs.openRun({
      canvasId,
      kind: 'task',
      agent: 'Diazo',
      owner: { name: 'Ann' },
      title: 't',
      running: true,
    }).id
    for (let i = 0; i < 30; i++) runs.emit(id, { type: 'text', payload: { delta: `${i}` } })
    await runs.flushRuns()
    const first = (await runs.readRun(id, 0, 10))!
    expect(first.events.map((e) => e.seq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
    expect(first.nextAfter).toBe(10)
    const last = (await runs.readRun(id, 25, 10))!
    expect(last.events.map((e) => e.seq)).toEqual([26, 27, 28, 29, 30, 31, 32])
    expect(last.nextAfter).toBeUndefined()

    /* a restart: the process holds the row, the events are in the database */
    const row = { ...runs.getRun(id)! }
    runs.runDeps.loadEvents = async (runId, after, before, limit) =>
      savedEvents.filter((e) => e.runId === runId && e.seq > after && e.seq < before).slice(0, limit)
    runs.runDeps.loadActionable = async () => [{ run: row, seq: 32 }]
    runs._resetRuns()
    await runs.hydrateRuns()
    /* it was running: a restart fails it, after everything it already said */
    const page = (await runs.readRun(id, 0))!
    expect(page.run.state).toBe('failed')
    expect(page.run.error).toBe(runs.INTERRUPTED_REASON)
    expect(page.events.map((e) => e.seq)).toEqual(Array.from({ length: 34 }, (_, i) => i + 1))
    expect(page.events.slice(-2).map((e) => e.type)).toEqual(['error', 'state'])
  })
})

describe('work the last process left mid-flight', () => {
  const base = { kind: 'task' as const, agent: 'Doop', owner: { name: 'Ann' }, title: 'Brief' }

  it('fails the open run of a card or an ask the boot fails, and leaves the rest alone', () => {
    const card = runs.openRun({ ...base, canvasId, taskId: 'card-1' })
    const ask = runs.openRun({ ...base, kind: 'chat', canvasId, chatMessageId: 'ask-1', running: true })
    const done = runs.openRun({ ...base, canvasId, taskId: 'card-2', running: true })
    runs.moveRun(done.id, 'done')

    runLifecycle.interrupted({ taskId: 'card-1' }, runs.INTERRUPTED_REASON)
    runLifecycle.interrupted({ chatMessageId: 'ask-1' }, runs.INTERRUPTED_REASON)
    runLifecycle.interrupted({ taskId: 'card-2' }, runs.INTERRUPTED_REASON)
    runLifecycle.interrupted({ taskId: 'from-before-runs' }, runs.INTERRUPTED_REASON)

    for (const run of [card, ask]) {
      expect(runs.getRun(run.id)).toMatchObject({ state: 'failed', error: runs.INTERRUPTED_REASON })
      expect(
        eventsOf(run.id)
          .slice(-2)
          .map((e) => e.type),
      ).toEqual(['error', 'state'])
    }
    expect(runs.getRun(done.id)?.state).toBe('done')
    expect(runs.runForTask('from-before-runs')).toBeUndefined()
  })
})
