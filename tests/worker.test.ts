import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Client, until } from './harness.ts'
import { createFrame, page, RunBoard, statesOf } from './runRig.ts'
import {
  hang,
  solvesComments,
  StubModel,
  StubRefusal,
  type StubReply,
  type StubScript,
  type StubTurn,
} from './stubModel.ts'
import { SeparateRig, type Worker } from './workerRig.ts'

/**
 * Separate mode, start to end, on real processes (docs/runs.md, Modes): the
 * web process, `bun run worker` and one database between them. The model is a
 * script (./stubModel.ts), on the account of the person who asks. The worker
 * has one slot, so a run that did not let go of it would block the next test.
 */

let rig: SeparateRig
let stub: StubModel
let ann: Client
let board: RunBoard
let worker: Worker

beforeAll(async () => {
  ;[rig, stub] = await Promise.all([SeparateRig.start({ DOOP_RUNNER_CONCURRENCY: '1' }), StubModel.start()])
  ann = await new Client(rig.web).signUp('ann@test.dev', 'Ann')
  await stub.connect(ann)
  worker = await rig.startWorker()
}, 120_000)

afterAll(async () => {
  await stub?.stop()
  await rig?.stop()
})

beforeEach(async () => {
  board = await RunBoard.open(ann)
})

interface Duel {
  entries: { frameId: string; cardId: string }[]
}

const leases = () => rig.pg.query<{ id: string }>('select id from runs where lease_owner is not null')
const openJobs = () => rig.pg.query<{ id: string }>('select id from agent_jobs where ended_at is null')

describe('a worker executes the agent’s work', { timeout: 30_000 }, () => {
  it('answers an ask in words', async () => {
    stub.says(() => ({ text: 'The hero says hello.' }))
    const ask = await board.ask('@diazo what does the hero say?')
    const run = await board.runOf(ask, 'done')
    const { events } = await board.run(run.id)
    expect(statesOf(events)).toEqual(['queued', 'running', 'done'])
    expect((await board.chat()).at(-1)?.text).toBe('The hero says hello.')
    expect(run).toMatchObject({ model: 'stub-1', tokensIn: 100, tokensOut: 10, attempt: 1 })
  })

  it('draws a card with the canvas tools, and says its steps to the room as it goes', async () => {
    stub.says((turn) =>
      turn.since.length === 0
        ? { text: 'Drawing the pricing page.', calls: [createFrame('Pricing')] }
        : { text: 'The pricing page is ready.' },
    )
    const room = await ann.room(board.canvasId)
    const card = await board.queueCard('Design a pricing page')
    const run = await board.runOf(card, 'needs_review')
    const { events } = await board.run(run.id)
    expect(events.find((e) => e.type === 'step_end')?.payload).toMatchObject({ tool: 'create_frame', ok: true })
    const heard = () => room.messages.flatMap((m) => (m.type === 'run:event' ? [m.event] : []))
    await until(() => heard().length >= events.length, 'the room to hear the end')
    expect(heard()).toEqual(events)
    expect((await board.review(run.id)).frames).toMatchObject([{ name: 'Pricing', change: 'created' }])
    room.close()
  })

  it('leaves nothing usable behind: no lease, no open access, no token in clear', async () => {
    stub.says(() => ({ text: 'Hello.' }))
    await board.runOf(await board.ask('@diazo hello'), 'done')
    await until(async () => (await leases()).length === 0 && (await openJobs()).length === 0, 'the run to be let go')
    const rows = await rig.pg.query<Record<string, unknown>>('select * from agent_jobs')
    expect(rows.length).toBeGreaterThan(0)
    for (const row of rows) {
      expect(row).toMatchObject({ state: null, last_call: null })
      expect(row.token_hash).toMatch(/^[0-9a-f]{64}$/)
    }
  })
})

describe('the other kinds of work', { timeout: 30_000 }, () => {
  it('plays a duel: each pick on its own model and its own frame', async () => {
    const other = await StubModel.start()
    try {
      await other.connect(ann, { name: 'Other model' })
      let started!: (duel: Duel) => void
      const duel = new Promise<Duel>((resolve) => (started = resolve))
      const draws = (title: string, side: number) => async (turn: StubTurn) => {
        if (turn.since.length > 0) return { text: 'Drawn.' }
        const { entries } = await duel
        return { calls: [{ name: 'set_frame_html', args: { frame_id: entries[side]?.frameId, html: page(title) } }] }
      }
      stub.says(draws('From the first', 0))
      other.says(draws('From the second', 1))
      const { runners } = (await (await ann.get('/api/agent-runners')).json()) as {
        runners: { provider: string; name: string }[]
      }
      const picks = ['Stub model', 'Other model'].map((name) => ({
        provider: runners.find((runner) => runner.name === name)?.provider,
        model: 'stub-1',
      }))
      const res = await ann.post(`/api/canvases/${board.canvasId}/duels`, { brief: 'A pricing page', picks })
      started((await res.json()) as Duel)
      const { entries } = await duel
      const runs = await Promise.all(entries.map((entry) => board.runOf({ id: entry.cardId }, 'done')))
      expect(runs.map((run) => run.kind)).toEqual(['duel', 'duel'])
      expect(runs.map((run) => run.provider)).toEqual(picks.map((pick) => pick.provider))
      expect((await board.frame(entries[0]!.frameId))?.html).toContain('From the first')
      expect((await board.frame(entries[1]!.frameId))?.html).toContain('From the second')
    } finally {
      await other.stop()
    }
  })

  it('works the card of an automation, and the automation hears its end', async () => {
    stub.says((turn) => (turn.since.length === 0 ? { calls: [createFrame('Weekly')] } : { text: 'Reviewed.' }))
    const automation = (await (
      await ann.post('/api/automations', {
        name: 'Friday review',
        steps: [{ type: 'agent', prompt: 'Review the week', roles: ['doop'], canvasId: board.canvasId }],
      })
    ).json()) as { id: string }
    await ann.post(`/api/automations/${automation.id}/run`)
    const run = await board.runWhere((one) => one.kind === 'automation' && one.state === 'done', 'its card')
    expect(run.frameIds).toHaveLength(1)
    await until(async () => {
      const runs = (await (await ann.get(`/api/automations/${automation.id}/runs`)).json()) as { status: string }[]
      return runs[0]?.status === 'ok'
    }, 'the automation to end')
  })

  it('answers a comment and closes its thread', async () => {
    const hero = await board.addFrame('Hero')
    let thread = ''
    stub.says((turn) =>
      turn.since.length === 0
        ? {
            calls: [
              { name: 'edit_frame_html', args: { frame_id: hero.id, find: '<h1>Hero</h1>', replace: '<h1>Hi</h1>' } },
              { name: 'reply_to_comment', args: { comment_id: thread, text: 'Done.' } },
              { name: 'resolve_comment', args: { comment_id: thread } },
            ],
          }
        : { text: 'The title is shorter.' },
    )
    thread = (await board.comment('@diazo shorten the title')).id
    const run = await board.runWhere((one) => one.kind === 'review' && one.endedAt !== undefined, 'the review to end')
    expect(run.error).toBeUndefined()
    expect((await board.frame(hero.id))?.html).toContain('<h1>Hi</h1>')
    expect((await board.commentNow(thread))?.resolvedBy).toBe('Diazo')
  })
})

describe('comments that wait together', { timeout: 30_000 }, () => {
  it('are each worked for the person who wrote them', async () => {
    const bob = await new Client(rig.web).signUp('bob@test.dev', 'Bob')
    await stub.connect(bob)
    await ann.patch(`/api/canvases/${board.canvasId}`, { linkAccess: 'edit' })
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    stub.says(async (turn) => {
      if (turn.kickoff.includes('keep busy')) await held
      return { text: 'Done.' }
    })
    await board.runOf(await board.ask('@diazo keep busy'), 'running')
    for (const person of [ann, bob]) await board.as(person).comment('@diazo look at this')
    release()
    const ended = await until(async () => {
      const reviews = (await board.runs()).filter((run) => run.kind === 'review' && run.endedAt !== undefined)
      return reviews.length === 2 && reviews
    }, 'both comments to be worked')
    expect(ended.map((run) => run.owner.name).sort()).toEqual(['Ann', 'Bob'])
  })
})

describe('how a run ended, as the usage panel tells it', { timeout: 30_000 }, () => {
  /** Of the canvas's runs, once `count` ended (docs/runs.md, Modes: the same as inline). */
  const outcomes = (count: number) =>
    until(async () => {
      const rows = await rig.pg.query<{ outcome: string }>(
        `select outcome from agent_runs where canvas_id = $1 and kind = 'design'`,
        [board.canvasId],
      )
      return rows.length === count && rows.map((row) => row.outcome)
    }, 'the run to be counted')

  const refuse = (status: number) => (): StubReply => {
    throw new StubRefusal(status)
  }

  it.each<[string, StubScript, RegExp]>([
    ['the model broke', refuse(500), /hit a snag/],
    ['the account was refused', refuse(401), /Reconnect it/],
    ['it ran out of turns', () => ({ calls: [{ name: 'get_canvas', args: {} }] }), /ran out of turns/],
  ])('is failed when %s', async (_why, script, reason) => {
    stub.says(script)
    const run = await board.runOf(await board.queueCard('Draw'), 'failed')
    expect(run.error).toMatch(reason)
    expect(await outcomes(1)).toEqual(['failed'])
  })

  it('is stopped only when a person stopped it', async () => {
    stub.says(() => hang())
    const before = stub.turns.length
    const run = await board.runOf(await board.queueCard('Draw'), 'running')
    await until(() => stub.turns.length > before, 'the model to be asked')
    await ann.post(`/api/runs/${run.id}/stop`)
    expect(await outcomes(1)).toEqual(['stopped'])
  })
})

describe('a run ends before its work does', { timeout: 30_000 }, () => {
  it('stops at once when a person stops it, and the worker takes the next one', async () => {
    stub.says((turn) => (turn.kickoff.includes('never ends') ? hang() : { text: 'Here.' }))
    const ask = await board.ask('@diazo something that never ends')
    const run = await board.runOf(ask, 'running')
    await until(() => stub.turns.some((turn) => turn.kickoff.includes('never ends')), 'the model to be asked')
    expect(await (await ann.post(`/api/runs/${run.id}/stop`)).json()).toMatchObject({ state: 'stopped' })
    const next = await board.ask('@diazo something short')
    await board.runOf(next, 'done')
    const { events } = await board.run(run.id)
    expect(statesOf(events)).toEqual(['queued', 'running', 'stopped'])
    expect(events.at(-1)?.payload).toMatchObject({ to: 'stopped', by: 'Ann' })
  })

  it('fails past its time limit, and says so', async () => {
    stub.says((turn) => (turn.kickoff.includes('never ends') ? hang() : { text: 'Here.' }))
    await worker.stop()
    worker = await rig.startWorker({ DOOP_RUN_TIMEOUT_MS: '3000' })
    const card = await board.queueCard('A card that never ends')
    const run = await board.runOf(card, 'failed')
    expect(run.error).toContain('Stopped after 3 seconds')
    await board.runOf(await board.ask('@diazo something short'), 'done')
  })

  it('fails the comment it was on past its time limit, and Retry works', async () => {
    /* the worker of the test before, with its three seconds */
    stub.says(() => hang())
    const comment = await board.comment('@diazo shorten the title')
    const run = await board.runWhere((one) => one.kind === 'review' && one.state === 'failed', 'the review to fail')
    expect(await board.commentNow(comment.id)).toMatchObject({ failureReason: run.error })
    stub.says((turn) => solvesComments(turn, { said: 'It is short enough.' }))
    expect((await ann.post(`/api/comments/${comment.id}/retry`)).status).toBe(200)
    await until(async () => (await board.commentNow(comment.id))?.resolvedAt, 'the comment to be worked')
  })
})
