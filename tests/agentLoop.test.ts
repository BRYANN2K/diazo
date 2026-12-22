import type Anthropic from '@anthropic-ai/sdk'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentTurnResult } from '../server/agentModel.ts'
import { runLoop, type CallAnswer, type LoopHost, type LoopJob, type LoopOutcome } from '../server/agentLoop.ts'

/**
 * The model loop on its own (docs/runs.md, Modes), between a scripted model
 * and a host that only writes down what it is asked: how a batch of tool calls
 * ends, and how the last turn a run may take is told.
 */

const JOB: LoopJob = {
  kind: 'design',
  canvasId: 'c1',
  system: [{ text: 'Draw.' }],
  tools: [],
  prompt: 'A pricing page',
  maxTurns: 3,
  maxTokens: 1_000,
}

type Calls = { name: string }[]

/** One model turn: these calls, or the end when there is none. */
const turn = (calls: Calls): AgentTurnResult => ({
  content: calls.length
    ? calls.map(({ name }, i) => ({ type: 'tool_use' as const, id: `${name}_${i}`, name, input: {} }))
    : [{ type: 'text' as const, text: 'Ready.' }],
  stop_reason: calls.length ? 'tool_use' : 'end_turn',
})

class Recorder implements LoopHost {
  readonly calls: string[] = []
  readonly outcomes: LoopOutcome[] = []
  private readonly abort = new AbortController()
  readonly signal = this.abort.signal

  /** `answer`: what a call gives beside its result. */
  constructor(private readonly answer: (name: string, stop: () => void) => Omit<CallAnswer, 'result'> = () => ({})) {}

  over = () => this.signal.aborted
  text() {}
  interrupted() {}
  turn() {}
  async call({ id, name }: Anthropic.ToolUseBlockParam): Promise<CallAnswer> {
    this.calls.push(name)
    return {
      result: { type: 'tool_result', tool_use_id: id, content: 'ok' },
      ...this.answer(name, () => this.abort.abort()),
    }
  }
  async next() {
    return undefined
  }
  async settle(outcome: LoopOutcome) {
    this.outcomes.push(outcome)
  }
}

/** Run the loop on these turns; how many the model was asked for. */
async function run(host: LoopHost, turns: Calls[]): Promise<number> {
  const model = vi.fn(async () => turn(turns[model.mock.calls.length - 1] ?? []))
  await runLoop(JOB, { run: model }, host)
  return model.mock.calls.length
}

beforeEach(() => void vi.spyOn(console, 'log').mockImplementation(() => {}))
afterEach(() => void vi.restoreAllMocks())

describe('a batch of tool calls', () => {
  it('ends with the run: what was not made yet is not made, and nothing more is asked or said', async () => {
    const host = new Recorder((name, stop) => {
      if (name === 'second') stop()
      return {}
    })
    const asked = await run(host, [[{ name: 'first' }, { name: 'second' }, { name: 'third' }, { name: 'fourth' }]])
    expect(host.calls).toEqual(['first', 'second'])
    expect(asked).toBe(1)
    expect(host.outcomes).toEqual([])
  })

  it('stops at the call after which the host takes no other', async () => {
    const host = new Recorder((name) => (name === 'first' ? { halt: 'The site is closed.' } : {}))
    await run(host, [[{ name: 'first' }, { name: 'second' }]])
    expect(host.calls).toEqual(['first'])
  })
})

describe('a run that has what it came for', () => {
  const asks = () => new Recorder((name) => (name === 'ask_question' ? { done: true } : {}))

  it('is finished without another model turn', async () => {
    const host = asks()
    expect(await run(host, [[{ name: 'look' }], [{ name: 'ask_question' }]])).toBe(2)
    expect(host.outcomes).toMatchObject([{ end: 'finished', turns: 2 }])
  })

  it('is out of turns when it got it on the last one it had', async () => {
    const host = asks()
    expect(await run(host, [[{ name: 'look' }], [{ name: 'look' }], [{ name: 'ask_question' }]])).toBe(JOB.maxTurns)
    expect(host.outcomes).toMatchObject([{ end: 'exhausted', turns: 3 }])
  })
})
