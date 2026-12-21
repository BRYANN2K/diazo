import { describe, expect, it } from 'vitest'
import {
  RUN_KINDS,
  RUN_STATES,
  RUN_TRANSITIONS,
  canTransition,
  cleanRunSteps,
  describeStep,
  firstGap,
  fromRunEffort,
  isDecidable,
  isReviewed,
  isWorkOver,
  mergeRunEvents,
  openAsk,
  outsideAgent,
  progressOf,
  questionChoices,
  reviewOutcome,
  runSteps,
  runText,
  toRunEffort,
  transition,
  type Run,
  type RunEvent,
  type RunState,
} from '../shared/runs.ts'
import {
  EVENTS_KEPT,
  RUNS_KEPT,
  addRunEvents,
  missingAfter,
  setRuns,
  upsertRun,
  type RunSlice,
} from '../src/lib/runs.ts'

/* The run model's pure half (shared/runs.ts), shared by the server and the
   client: the state machine, the effort notches, steps in words, and the
   seq merge a reconnecting client relies on. */

function run(state: RunState, extra: Partial<Run> = {}): Run {
  return {
    id: 'run_1',
    canvasId: 'c1',
    kind: 'task',
    agent: 'Diazo',
    owner: { userId: 'u1', name: 'Ann' },
    state,
    title: 'Fix the hero',
    frameIds: [],
    attempt: 1,
    tokensIn: 0,
    tokensOut: 0,
    createdAt: 1,
    ...extra,
  }
}

function text(seq: number, delta = `t${seq}`): RunEvent {
  return { runId: 'run_1', seq, at: seq, type: 'text', payload: { delta } }
}

describe('the state machine', () => {
  it('settles done, failed and stopped, and only failed and stopped come back', () => {
    expect(RUN_TRANSITIONS.done).toEqual([])
    expect(canTransition('failed', 'queued')).toBe(true)
    expect(canTransition('stopped', 'queued')).toBe(true)
    expect(canTransition('done', 'queued')).toBe(false)
    expect(canTransition('stopped', 'failed')).toBe(false)
  })

  it('names a target for every state, and no state goes to itself', () => {
    for (const state of RUN_STATES) {
      expect(RUN_TRANSITIONS[state]).not.toContain(state)
      for (const to of RUN_TRANSITIONS[state]) expect(RUN_STATES).toContain(to)
    }
  })

  it('stamps the start on the first run and the end on settling', () => {
    const started = transition(run('queued'), 'running', 100)!
    expect(started.run).toMatchObject({ state: 'running', startedAt: 100 })
    expect(started.event).toEqual({ type: 'state', payload: { from: 'queued', to: 'running' } })
    const done = transition(started.run, 'done', 250)!
    expect(done.run).toMatchObject({ state: 'done', startedAt: 100, endedAt: 250 })
  })

  it('refuses a move the machine does not allow, and a move to the same state', () => {
    expect(transition(run('done'), 'running', 1)).toBeNull()
    expect(transition(run('running'), 'running', 1)).toBeNull()
  })

  it('keeps the attempt across a pipeline hand-off and counts a retry as a new one', () => {
    const handedOff = transition(run('running', { startedAt: 10 }), 'queued', 20, { reason: 'Handed to UX' })!
    expect(handedOff.run).toMatchObject({ attempt: 1, startedAt: 10 })
    const failed = transition(run('running', { startedAt: 10 }), 'failed', 30, { error: 'Model down' })!
    expect(failed.run).toMatchObject({ state: 'failed', error: 'Model down', endedAt: 30 })
    expect(failed.event.payload).toMatchObject({ reason: 'Model down' })
    const retried = transition(failed.run, 'queued', 40, { by: 'Ann' })!
    expect(retried.run).toMatchObject({ state: 'queued', attempt: 2 })
    expect(retried.run.error).toBeUndefined()
    expect(retried.run.startedAt).toBeUndefined()
    expect(retried.run.endedAt).toBeUndefined()
    expect(retried.event.payload).toEqual({ from: 'failed', to: 'queued', by: 'Ann' })
  })

  it('counts a run an outside agent left as a new attempt, back in the queue', () => {
    const left = transition(run('running', { startedAt: 10, agent: 'Claude Code' }), 'queued', 20, {
      reason: 'Claude Code left before finishing. Back in the queue.',
      newAttempt: true,
    })!
    expect(left.run).toMatchObject({ state: 'queued', attempt: 2 })
    expect(left.run.startedAt).toBeUndefined()
    expect(left.event.payload).toEqual({
      from: 'running',
      to: 'queued',
      reason: 'Claude Code left before finishing. Back in the queue.',
    })
  })

  it('names the outside agent of an external run or a claimed card, never a resident role', () => {
    expect(outsideAgent(run('running', { kind: 'external', agent: 'Codex' }))).toBe('Codex')
    expect(outsideAgent(run('running', { agent: 'Claude Code' }))).toBe('Claude Code')
    expect(outsideAgent(run('stopped', { agent: 'Claude Code' }))).toBe('Claude Code')
    expect(outsideAgent(run('running', { agent: 'Diazo' }))).toBeUndefined()
    expect(outsideAgent(run('running', { agent: 'UX Lead' }))).toBeUndefined()
    /* a queued card waits for its stage's role, whatever it says */
    expect(outsideAgent(run('queued', { agent: 'Claude Code' }))).toBeUndefined()
  })

  it('records who stopped a run', () => {
    const stopped = transition(run('running'), 'stopped', 5, { by: 'Bob', reason: 'Stopped by Bob.' })!
    expect(stopped.run).toMatchObject({ state: 'stopped', endedAt: 5 })
    expect(stopped.run.error).toBeUndefined()
    expect(stopped.event.payload).toEqual({ from: 'running', to: 'stopped', by: 'Bob', reason: 'Stopped by Bob.' })
  })
})

describe('a run waiting for its review', () => {
  it('counts as ended when it starts to wait, and the decisions do not move that', () => {
    const waiting = transition(run('running', { startedAt: 2 }), 'needs_review', 5)!.run
    expect(waiting).toMatchObject({ state: 'needs_review', endedAt: 5 })
    const settled = transition(waiting, 'done', 900, { by: 'Ann', outcome: 'mixed' })!
    expect(settled.run).toMatchObject({ state: 'done', endedAt: 5, outcome: 'mixed' })
    expect(settled.event.payload).toMatchObject({ from: 'needs_review', to: 'done', by: 'Ann' })
  })

  it('names the kinds that wait, the states that decide and the ones whose work is over', () => {
    expect(RUN_KINDS.filter(isReviewed)).toEqual(['chat', 'task'])
    expect(RUN_STATES.filter(isDecidable)).toEqual(['needs_review', 'failed', 'stopped'])
    expect(RUN_STATES.filter(isWorkOver)).toEqual(['needs_review', 'done', 'failed', 'stopped'])
  })

  it('sums the decisions up', () => {
    expect(reviewOutcome(['kept', 'kept'])).toBe('kept')
    expect(reviewOutcome(['reverted'])).toBe('reverted')
    expect(reviewOutcome(['kept', 'reverted'])).toBe('mixed')
    expect(reviewOutcome([])).toBeUndefined()
  })
})

describe('what a run asks', () => {
  it('keeps 2 to 4 distinct options, and a suggestion only when it is one of them', () => {
    expect(
      questionChoices({ options: ['Light', ' Dark ', 'Dark'], suggested: 'Dark', why: ' It  suits\nthe brand. ' }),
    ).toEqual({
      options: ['Light', 'Dark'],
      suggested: 'Dark',
      why: 'It suits the brand.',
    })
    expect(questionChoices({ options: ['1', '2', '3', '4', '5'], suggested: '5' })).toEqual({
      options: ['1', '2', '3', '4'],
    })
    expect(questionChoices({ options: ['Only one'], suggested: 'Only one' })).toEqual({})
    expect(questionChoices({ options: 'Light or dark', why: 3 })).toEqual({})
  })

  it('leaves the last question or plan open until an answer follows it', () => {
    const at = (seq: number) => ({ runId: 'run_1', seq, at: seq })
    const question: RunEvent = { ...at(1), type: 'question', payload: { id: 'q_1', text: 'Light or dark?' } }
    const answer: RunEvent = { ...at(2), type: 'answer', payload: { text: 'Dark', questionId: 'q_1' } }
    const plan: RunEvent = { ...at(3), type: 'plan', payload: { summary: 'Three screens', screens: ['Home'] } }
    expect(openAsk([])).toBeUndefined()
    expect(openAsk([question])).toEqual({ type: 'question', payload: question.payload })
    expect(openAsk([question, answer])).toBeUndefined()
    expect(openAsk([question, answer, plan])).toMatchObject({ type: 'plan' })
  })
})

describe('the steps an agent says', () => {
  it('are two to six short, different labels', () => {
    expect(cleanRunSteps([' Header ', 'Pricing\n table'])).toEqual(['Header', 'Pricing table'])
    expect(cleanRunSteps(['A step'.repeat(20), 'B'])?.[0]?.length).toBe(48)
    for (const wrong of [undefined, 'Header', ['Header'], ['A', 'A'], ['A', ''], ['A', 3], [...'ABCDEFG']])
      expect(cleanRunSteps(wrong), JSON.stringify(wrong)).toBeUndefined()
  })

  it('put the run on the row by its number, its total and its label', () => {
    expect(progressOf({ steps: ['Header', 'Footer'], current: 2 })).toEqual({ index: 2, total: 2, label: 'Footer' })
    expect(progressOf({ steps: ['Header', 'Footer'], current: 3 })).toBeUndefined()
  })

  it('stay through a question and a restart, and go when the work starts over', () => {
    const progress = { index: 1, total: 2, label: 'Header' }
    const after = (from: RunState, to: RunState, options = {}) =>
      transition(run(from, { progress }), to, 2, options)!.run.progress
    expect(after('running', 'needs_review')).toEqual(progress)
    expect(after('needs_input', 'queued')).toEqual(progress)
    expect(after('running', 'queued', { resumed: true })).toEqual(progress)
    expect(after('running', 'queued')).toBeUndefined()
    expect(after('stopped', 'queued')).toBeUndefined()
  })
})

describe('effort on four notches', () => {
  it('reads the provider levels as Low, Medium, High and Max, today’s top level as Max', () => {
    expect(['none', 'minimal', 'low'].map(toRunEffort)).toEqual(['low', 'low', 'low'])
    expect(toRunEffort('medium')).toBe('medium')
    expect(toRunEffort('high')).toBe('high')
    expect(toRunEffort('xhigh')).toBe('max')
    expect(toRunEffort('max')).toBe('max')
    expect(toRunEffort(undefined)).toBeUndefined()
    expect(toRunEffort('turbo')).toBeUndefined()
  })

  it('maps a notch onto the levels a connection offers', () => {
    const codex = ['low', 'medium', 'high', 'xhigh']
    expect(fromRunEffort('max', codex)).toBe('xhigh')
    expect(fromRunEffort('high', codex)).toBe('high')
    expect(fromRunEffort('low', ['minimal', 'low', 'medium', 'high'])).toBe('low')
    expect(fromRunEffort('low', ['minimal', 'medium'])).toBe('minimal')
    /* a notch the connection lacks falls to the closest one below */
    expect(fromRunEffort('high', ['low', 'medium'])).toBe('medium')
    expect(fromRunEffort('low', ['high'])).toBe('high')
    expect(fromRunEffort('max', ['low', 'medium', 'high', 'max'])).toBe('max')
    expect(fromRunEffort('medium', [])).toBeUndefined()
  })
})

describe('steps in words', () => {
  it('names the frame a call acts on', () => {
    expect(describeStep('edit_frame_html', { frame_id: 'f1' }, 'Hero')).toBe('Edit Hero')
    expect(describeStep('screenshot_frame', { frame_id: 'f1' }, 'Hero')).toBe('Look at Hero')
    expect(describeStep('create_frame', { name: 'Pricing' })).toBe('Create Pricing')
    expect(describeStep('import_webpage', { url: 'https://acme.com' })).toBe('Import https://acme.com')
  })

  it('reads a status as itself and an unknown tool as its name', () => {
    expect(describeStep('set_status', { status: 'Fixing the hero' })).toBe('Fixing the hero')
    expect(describeStep('animate_storyboard', {})).toBe('Animate storyboard')
    expect(describeStep('search_images', { query: 'mountains' })).toBe('Search images: mountains')
  })

  it('clips a long summary', () => {
    expect(describeStep('set_status', { status: 'x'.repeat(200) })).toHaveLength(80)
  })
})

describe('merging events by seq', () => {
  it('drops duplicates and restores order, whatever arrives first', () => {
    const live = [text(4), text(5)]
    const page = [text(1), text(2), text(3), text(4)]
    const merged = mergeRunEvents(live, page)
    expect(merged.map((e) => e.seq)).toEqual([1, 2, 3, 4, 5])
    expect(mergeRunEvents(page, live).map((e) => e.seq)).toEqual([1, 2, 3, 4, 5])
  })

  it('returns the same array when nothing is new', () => {
    const held = [text(1), text(2)]
    expect(mergeRunEvents(held, [text(2)])).toBe(held)
  })

  it('finds the first missing seq', () => {
    expect(firstGap([text(1), text(2), text(3)])).toBeUndefined()
    expect(firstGap([text(1), text(3)])).toBe(2)
    expect(firstGap([text(5)])).toBe(1)
    expect(firstGap([text(5), text(6)], 5)).toBeUndefined()
  })

  it('joins the streamed text and pairs the steps', () => {
    const events: RunEvent[] = [
      {
        runId: 'r',
        seq: 1,
        at: 1,
        type: 'step_start',
        payload: { stepId: 's1', tool: 'get_frame', summary: 'Read Hero' },
      },
      text(2, 'Hello '),
      { runId: 'r', seq: 3, at: 3, type: 'step_end', payload: { stepId: 's1', tool: 'get_frame', ok: true } },
      {
        runId: 'r',
        seq: 4,
        at: 4,
        type: 'step_start',
        payload: { stepId: 's2', tool: 'edit_frame_html', summary: 'Edit Hero' },
      },
      text(5, 'world'),
    ]
    /* a step between them: two turns, two paragraphs */
    expect(runText(events)).toBe('Hello\n\nworld')
    /* the deltas of one turn join as they came */
    expect(runText([text(1, 'Hel'), text(2, 'lo '), text(3, 'world')])).toBe('Hello world')
    expect(runSteps(events).map((s) => [s.summary, s.status])).toEqual([
      ['Read Hero', 'done'],
      ['Edit Hero', 'live'],
    ])
    /* a step a stop cut off reads as failed once the run settled */
    expect(runSteps(events, 'stopped').at(-1)?.status).toBe('failed')
    expect(runSteps(events, 'done').at(-1)?.status).toBe('done')
  })
})

describe('the client slice', () => {
  const empty: RunSlice = { runs: [], runEvents: {}, runEventsFloor: {} }

  it('keeps every open run and the newest settled ones', () => {
    const many = Array.from({ length: RUNS_KEPT + 10 }, (_, i) =>
      run(i < 5 ? 'running' : 'done', { id: `r${i}`, createdAt: i < 5 ? i : 1000 + i }),
    )
    const slice = setRuns(empty, many)
    expect(slice.runs).toHaveLength(RUNS_KEPT)
    /* the five oldest are open: they stay although they are the oldest */
    expect(slice.runs.filter((r) => r.state === 'running')).toHaveLength(5)
  })

  it('reports a run with no events as missing everything, and a gap as what follows the last contiguous seq', () => {
    let slice = upsertRun(empty, run('running'))
    expect(missingAfter(slice, 'run_1')).toBe(0)
    slice = addRunEvents(slice, 'run_1', [text(1), text(2), text(5)])
    expect(missingAfter(slice, 'run_1')).toBe(2)
    slice = addRunEvents(slice, 'run_1', [text(3), text(4)])
    expect(missingAfter(slice, 'run_1')).toBeUndefined()
  })

  it('caps a run’s events without reading the cut as a gap', () => {
    const events = Array.from({ length: EVENTS_KEPT + 50 }, (_, i) => text(i + 1))
    const slice = addRunEvents(upsertRun(empty, run('running')), 'run_1', events)
    expect(slice.runEvents.run_1).toHaveLength(EVENTS_KEPT)
    expect(slice.runEvents.run_1![0]!.seq).toBe(51)
    expect(missingAfter(slice, 'run_1')).toBeUndefined()
  })

  it('drops the events of a run it no longer keeps', () => {
    const slice = addRunEvents(upsertRun(empty, run('done', { id: 'old' })), 'old', [text(1)])
    expect(setRuns(slice, [run('running', { id: 'new' })]).runEvents).toEqual({})
  })
})
