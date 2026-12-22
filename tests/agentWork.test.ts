import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Run } from '../shared/runs'
import type { AgentTask } from '../shared/types'
import { aPlan, aRun, told } from './askRows'

/* The agents' work as one list: the cards, the asks, and what an agent says it
   is on when nothing else tells it. */

const calls = vi.hoisted(() => ({
  stopChatAsk: vi.fn(() => Promise.resolve({})),
  stopCard: vi.fn(() => Promise.resolve({})),
  retryChatAsk: vi.fn(() => Promise.resolve({})),
  retryCard: vi.fn(() => Promise.resolve({})),
}))
vi.mock('../src/lib/api', () => ({ api: calls }))

const { agentWork, retryWork, stopWork, threadOfRun, waitsOnPlan } = await import('../src/lib/agentWork')

beforeEach(() => vi.clearAllMocks())

const task = (id: string, extra: Partial<AgentTask> = {}): AgentTask => ({
  id,
  agentName: 'Diazo',
  color: '',
  status: id,
  startedAt: 10,
  frameIds: [],
  ...extra,
})
const ids = (tasks: AgentTask[], runs: Run[]) => agentWork(tasks, runs).map((work) => work.task.id)

describe('the list', () => {
  it('has the cards and the asks, the newest first', () => {
    const card = task('card', { queuedBy: 'Ann', startedAt: 20 })
    const asks = [
      aRun('running', { id: 'late', startedAt: 30 }),
      aRun('done', { id: 'early', startedAt: 5, endedAt: 9 }),
    ]
    expect(ids([card], asks)).toEqual(['late', 'card', 'early'])
  })

  it('leaves an ask nobody took, and one that was stopped, to its conversation', () => {
    expect(ids([], [aRun('queued'), aRun('stopped')])).toEqual([])
  })

  it('tells an ask in a task’s words', () => {
    const [work] = agentWork([], [aRun('failed', { error: 'No key', startedAt: 3, frameIds: ['f'] })])
    expect(work!.task).toMatchObject({
      status: 'Tighten the hero',
      owner: 'Ann',
      failureReason: 'No key',
      frameIds: ['f'],
    })
    expect(work!.task.failedAt).toBeDefined()
    expect(work!.task.endedAt).toBeUndefined()
    expect(work!.ask?.id).toBe('run_1')
  })
})

describe('what an agent says it is on', () => {
  const ask = (state: Run['state'], extra: Partial<Run> = {}) => aRun(state, { startedAt: 10, ...extra })

  it('is not told twice while its ask is', () => {
    expect(ids([task('Checking the contrast', { startedAt: 12 })], [ask('running')])).toEqual(['run_1'])
    expect(ids([task('Checking the contrast', { startedAt: 12 })], [ask('done', { endedAt: 20 })])).toEqual(['run_1'])
  })

  it('is its own entry for another agent, and outside the ask', () => {
    const own = { startedAt: 12, agentName: 'Claude Code' }
    expect(ids([task('Porting it', own)], [ask('running')])).toEqual(['Porting it', 'run_1'])
    expect(ids([task('A comment', { startedAt: 25 })], [ask('done', { endedAt: 20 })])).toEqual(['A comment', 'run_1'])
    expect(ids([task('Before', { startedAt: 2 })], [ask('running')])).toEqual(['run_1', 'Before'])
  })

  it('is its own entry too while the ask waits on the person', () => {
    expect(ids([task('A comment', { startedAt: 12 })], [ask('needs_input')])).toContain('A comment')
    expect(ids([task('Reading', { startedAt: 12, endedAt: 13 })], [ask('needs_input')])).toEqual(['run_1'])
  })

  it('goes with an ask that was tried again, from its first try on', () => {
    const again = ask('running', { attempt: 2, createdAt: 1, startedAt: 50 })
    expect(ids([task('First try', { startedAt: 12 })], [again])).toEqual(['run_1'])
  })
})

it('knows the conversation a run belongs to, and a plan from a question', () => {
  const card = { ...aRun('running', { threadId: 'q1', taskId: 't' }), chatMessageId: undefined } as unknown as Run
  expect(threadOfRun(card)).toBe('q1')
  expect(threadOfRun(aRun('running'))).toBe('q1')
  expect(threadOfRun(undefined)).toBeUndefined()

  const waits = aRun('needs_input')
  expect(waitsOnPlan([told('a1', 'A plan', 2, { plan: aPlan() })], waits)).toBe(true)
  expect(waitsOnPlan([told('a1', 'A plan', 2, { plan: aPlan({ status: 'canceled' }) })], waits)).toBe(false)
  /* the last word of the thread decides, the log is newest first */
  expect(waitsOnPlan([told('a2', 'Which font?', 3), told('a1', 'A plan', 2, { plan: aPlan() })], waits)).toBe(false)
})

it('stops and retries an ask in its conversation, a card on the board', async () => {
  const [ask] = agentWork([], [aRun('running')])
  const [card] = agentWork([task('card', { queuedBy: 'Ann' })], [])
  await stopWork(ask!, 'c')
  await retryWork(ask!, 'c')
  expect(calls.stopChatAsk).toHaveBeenCalledWith('q1')
  expect(calls.retryChatAsk).toHaveBeenCalledWith('q1')
  await stopWork(card!, 'c')
  await retryWork(card!, 'c')
  expect(calls.stopCard).toHaveBeenCalledWith('c', 'card')
  expect(calls.retryCard).toHaveBeenCalledWith('c', 'card')
})
