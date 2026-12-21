import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentModel, AgentTurnRequest, AgentTurnResult } from '../server/agentModel.ts'
import type { ServerMessage } from '../shared/types.ts'
import type { RunEvent } from '../shared/runs.ts'

/**
 * The resident under the runner (docs/runs.md, The queue and Resume), with a
 * scripted model standing in for the provider: a card whose last attempt died
 * with its process goes back to the queue and the next attempt's first turn
 * is told what the dead one did; a run past its wall-clock budget ends failed
 * with the reason, its model call dropped.
 */

/* a short budget, read when the runner is built (server/residentRunner.ts) */
vi.hoisted(() => {
  process.env.DOOP_RUN_TIMEOUT_MS = '1500'
})

const mocks = vi.hoisted(() => ({ pickModel: vi.fn() }))

vi.mock('../server/db/persist.ts', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return Object.fromEntries(
    Object.entries(actual).map(([key, value]) => [key, typeof value === 'function' ? async () => undefined : value]),
  )
})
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
await import('../server/resident.ts')
const { residentExecutor, agentRunner } = await import('../server/residentRunner.ts')
const { RESUME_REASON, timeoutReason } = await import('../server/runner.ts')

type Turn = (req: AgentTurnRequest) => Promise<AgentTurnResult> | AgentTurnResult

const USAGE = { model: 'scripted-1', inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 }

function scripted(turns: Turn[]): AgentModel & { run: ReturnType<typeof vi.fn> } {
  let at = 0
  const run = vi.fn(async (req: AgentTurnRequest) => {
    const turn = turns[at++]
    if (!turn) throw new Error(`the script has no turn ${at}`)
    return turn(req)
  })
  return { provider: 'anthropic-key', label: 'Claude API (scripted-1)', userId: 'ann', vision: false, run }
}

let broadcasts: ServerMessage[] = []
let canvasId = ''
let frameId = ''

const eventsOf = (runId: string) =>
  broadcasts.flatMap((m) => (m.type === 'run:event' && m.event.runId === runId ? [m.event] : []))
const firstPrompt = (model: { run: ReturnType<typeof vi.fn> }) => {
  const req = model.run.mock.calls[0]?.[0] as AgentTurnRequest | undefined
  const first = req?.messages[0]?.content
  return typeof first === 'string' ? first : JSON.stringify(first)
}

beforeEach(() => {
  broadcasts = []
  runs._resetRuns()
  const capture = (_canvasId: string, msg: ServerMessage) => void broadcasts.push(msg)
  actions.wire(capture, () => {})
  runs.wireRuns(capture)
  runs.runDeps.saveRun = async () => {}
  runs.runDeps.saveEvent = async () => {}
  agentRunDeps.insert = async () => {}
  mocks.pickModel.mockReset()
  canvasId = store.createCanvas('resume', 'ann').id
  frameId = actions.createFrame(
    canvasId,
    { name: 'Hero', html: '<!doctype html><html><body><h1>Hello</h1></body></html>' },
    { name: 'Ann', kind: 'user', color: '#000' },
  )!.id
})

afterEach(async () => {
  await agentRunner.idle()
})

describe('a card cut off by a restart', () => {
  it('goes back to the queue as attempt 2, and its first turn is told what attempt 1 did', async () => {
    /* no model yet: the card waits, as it would while the process is down */
    mocks.pickModel.mockResolvedValue(undefined)
    const card = actions.addQueuedCard(canvasId, 'Make the hero friendlier', 'Ann', undefined, [], 'ann')!
    const run = runs.runForTask(card.id)!
    await agentRunner.idle()
    expect(runs.getRun(run.id)?.state).toBe('queued')

    /* attempt 1, in the process that died: it took the card, edited the hero
       and said a few words, then nothing more */
    expect(actions.takeQueuedCardsFor(canvasId, 'Diazo')).toHaveLength(1)
    runs.emit(run.id, { type: 'step_start', payload: { stepId: 's1', tool: 'edit_frame_html', summary: 'Edit Hero' } })
    runs.emit(run.id, { type: 'step_end', payload: { stepId: 's1', tool: 'edit_frame_html', ok: true } })
    runs.touchFrame(run.id, frameId, { name: 'Hero' })
    runs.emit(run.id, { type: 'text', payload: { delta: 'Tightening the hero copy.' } })
    runs.emit(run.id, {
      type: 'step_start',
      payload: { stepId: 's2', tool: 'screenshot_frame', summary: 'Look at Hero' },
    })
    expect(runs.getRun(run.id)).toMatchObject({ state: 'running', attempt: 1 })

    /* its lease ran out: the runner resumes it, and the resident takes it */
    const model = scripted([
      () => ({
        content: [{ type: 'text', text: 'Checked: the hero is done.' }],
        stop_reason: 'end_turn',
        usage: USAGE,
      }),
    ])
    mocks.pickModel.mockResolvedValue(model)
    expect(residentExecutor.resume(run.id, RESUME_REASON)).toBe(true)
    await vi.waitFor(() => expect(model.run).toHaveBeenCalled(), { timeout: 5_000 })

    const prompt = firstPrompt(model)
    expect(prompt).toContain('Resumed work — started before and cut off')
    expect(prompt).toContain('the card “Make the hero friendlier”')
    expect(prompt).toContain(`Frames it touched: “Hero” (${frameId})`)
    expect(prompt).toContain('Its last steps: Edit Hero (done); Look at Hero (did not finish)')
    expect(prompt).toContain('Its last words: “Tightening the hero copy.”')

    await vi.waitFor(() => expect(runs.getRun(run.id)?.state).not.toBe('running'), { timeout: 5_000 })
    expect(runs.getRun(run.id)?.attempt).toBe(2)
    const resumed = eventsOf(run.id).find(
      (e): e is Extract<RunEvent, { type: 'state' }> => e.type === 'state' && e.payload.resumed === true,
    )
    expect(resumed?.payload).toMatchObject({ from: 'running', to: 'queued', reason: RESUME_REASON })
    /* the runner let it go once it settled */
    expect(agentRunner.heldRuns()).not.toContain(run.id)
  })

  it('a first attempt is told nothing', async () => {
    const model = scripted([
      () => ({ content: [{ type: 'text', text: 'Nothing to do.' }], stop_reason: 'end_turn', usage: USAGE }),
    ])
    mocks.pickModel.mockResolvedValue(model)
    actions.addQueuedCard(canvasId, 'Look at the hero', 'Ann', undefined, [], 'ann')
    await vi.waitFor(() => expect(model.run).toHaveBeenCalled(), { timeout: 5_000 })
    expect(firstPrompt(model)).not.toContain('Resumed work')
  })
})

describe('a run past its wall-clock budget', () => {
  it('ends failed with the reason, and its model call is dropped', async () => {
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
    const card = actions.addQueuedCard(canvasId, 'Redo the pricing table', 'Ann', undefined, [], 'ann')!
    const run = runs.runForTask(card.id)!
    await running
    expect(agentRunner.heldRuns()).toContain(run.id)
    await vi.waitFor(() => expect(runs.getRun(run.id)?.state).toBe('failed'), { timeout: 5_000 })
    const reason = timeoutReason(1500)
    expect(reason).toBe('Stopped after 2 seconds: a run may take at most that long. Retry when you are ready.')
    expect(runs.getRun(run.id)?.error).toBe(reason)
    expect(eventsOf(run.id).filter((e) => e.type === 'error')).toEqual([
      expect.objectContaining({ payload: { reason, retryable: true } }),
    ])
    await vi.waitFor(() => expect(model.run.mock.calls[0]?.[0].signal?.aborted).toBe(true))
    expect(actions.getTasks(canvasId).find((t) => t.id === card.id)?.failureReason).toBe(reason)
    await agentRunner.idle()
    expect(agentRunner.heldRuns()).not.toContain(run.id)
  })
})
