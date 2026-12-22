import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Client, until } from './harness.ts'
import { HandWorker } from './handWorker.ts'
import { createFrame, page, RunBoard, statesOf } from './runRig.ts'
import { StubModel } from './stubModel.ts'
import { SeparateRig } from './workerRig.ts'

/**
 * An answer to a worker says that its work is in the database (docs/runs.md,
 * Modes). Here the database refuses a part of it, or the web process dies
 * before it wrote everything: nothing is lost, and nothing is told twice.
 */

let rig: SeparateRig
let stub: StubModel
let ann: Client
let board: RunBoard

beforeAll(async () => {
  ;[rig, stub] = await Promise.all([SeparateRig.start({ DOOP_RUNNER_LEASE_MS: '60000' }), StubModel.start()])
  ann = await new Client(rig.web).signUp('ann@test.dev', 'Ann')
  await stub.connect(ann)
}, 120_000)

afterAll(async () => {
  await stub?.stop()
  await rig?.stop()
})

beforeEach(async () => {
  board = await RunBoard.open(ann)
})

const names = async () => (await board.frames()).map((frame) => frame.name)

async function takeCard(title = 'Draw a pricing page'): Promise<HandWorker> {
  return HandWorker.take(rig, await board.runOf(await board.queueCard(title), 'queued'))
}

describe('a write the database refuses', { timeout: 30_000 }, () => {
  it('is not answered as stored: the same call, sent again, stores it and is made once', async () => {
    const worker = await takeCard()
    await worker.open()
    const accept = await rig.refuseWrites('frames')
    expect((await worker.call('1', createFrame('Pricing'))).status).toBe(503)
    expect((await worker.call('1', createFrame('Pricing'))).status).toBe(503)
    await accept()
    const answer = await worker.call('1', createFrame('Pricing'))
    expect(answer.status).toBe(200)
    expect(answer.body.result.isError).toBeFalsy()
    const stored = await rig.pg.query<{ html: string }>('select html from frames where canvas_id = $1', [
      board.canvasId,
    ])
    expect(stored.map((frame) => frame.html)).toEqual([page('Pricing')])
    /* a web process that knows nothing but the database has all of it */
    await rig.web.crash()
    await rig.startWeb()
    expect(await names()).toEqual(['Pricing'])
    const { events } = await board.run(worker.run.id)
    expect(events.filter((e) => e.type === 'step_end')).toHaveLength(1)
    expect((await board.review(worker.run.id)).frames).toMatchObject([{ name: 'Pricing', change: 'created' }])
    await worker.finish('Ready.')
  }, 60_000)

  it('keeps the words of a turn until they are stored, once', async () => {
    const worker = await takeCard()
    await worker.open()
    const accept = await rig.refuseWrites('run_events')
    const batch = { n: 1, events: [{ type: 'text', text: 'Drawing.' }, { type: 'turn' }] }
    expect((await worker.post('progress', batch)).status).toBe(503)
    await accept()
    expect((await worker.post('progress', batch)).status).toBe(200)
    const stored = await rig.pg.query(`select 1 from run_events where run_id = $1 and type = 'text'`, [worker.run.id])
    expect(stored).toHaveLength(1)
    await worker.finish('Ready.')
  })

  it('has the last word of a run said once, however often it is sent', async () => {
    const ask = await board.ask('@diazo what does the hero say?')
    const worker = await HandWorker.take(rig, await board.runOf(ask, 'queued'))
    await worker.open()
    const accept = await rig.refuseWrites('chat_messages')
    expect((await worker.finish('Hello.')).status).toBe(503)
    expect((await worker.finish('Hello.')).status).toBe(503)
    await accept()
    expect((await worker.finish('Hello.')).status).toBe(200)
    expect((await worker.finish('Hello.')).status).toBe(410)
    expect((await board.chat()).filter((line) => line.text === 'Hello.')).toHaveLength(1)
    const said = await rig.pg.query('select 1 from chat_messages where canvas_id = $1 and text = $2', [
      board.canvasId,
      'Hello.',
    ])
    expect(said).toHaveLength(1)
    expect(statesOf((await board.run(worker.run.id)).events)).toEqual(['queued', 'running', 'done'])
  })

  it.each(['ask', 'card'] as const)(
    'does not have the end of one %s told again by the process that takes over in the middle of it',
    async (kind) => {
      const work = kind === 'ask' ? await board.ask('@diazo hello?') : await board.queueCard('Draw')
      const worker = await HandWorker.take(rig, await board.runOf(work, 'queued'))
      await worker.open()
      if (kind === 'card') await worker.call('1', createFrame('Pricing'))
      const accept = await rig.refuseWrites('runs')
      expect((await worker.finish('Ready.')).status).toBe(503)
      /* all of it was written but the run, which still says that it is at work */
      await rig.web.crash()
      await accept()
      await rig.startWeb()
      expect([200, 410]).toContain((await worker.finish('Ready.')).status)
      const { run, events } = await board.run(worker.run.id)
      expect(run.state).toBe(kind === 'ask' ? 'done' : 'needs_review')
      expect(statesOf(events)).toEqual(['queued', 'running', run.state])
      const said = (await board.chat()).filter((line) => line.text === 'Ready.')
      expect(said).toHaveLength(kind === 'ask' ? 1 : 0)
      await until(async () => (await worker.row())?.ended_at, 'the access to be closed')
    },
    60_000,
  )

  /** A process that died while it settled the run: neither its last event, its
   *  row nor its access was written. */
  async function dieSettling(worker: HandWorker, summary: string) {
    const atWork = (await worker.row())?.state
    expect((await worker.finish(summary)).status).toBe(200)
    await rig.web.crash()
    await rig.pg.query(
      `delete from run_events where run_id = $1 and type = 'state' and payload ->> 'from' = 'running'`,
      [worker.run.id],
    )
    await rig.pg.query(
      `update runs set state = 'running', ended_at = null, lease_owner = $1, lease_until = $2 where id = $3`,
      [HandWorker.owner, Date.now() + 60_000, worker.run.id],
    )
    await rig.pg.query('update agent_jobs set ended_at = null, state = $1 where id = $2', [atWork, worker.jobId])
  }

  it('leaves no run at work whose card ended just before the process died', async () => {
    const worker = await takeCard()
    await worker.open()
    await worker.call('1', createFrame('Pricing'))
    await dieSettling(worker, 'Ready.')
    await rig.startWeb()
    expect((await worker.finish('Ready.')).status).toBe(410)
    const { run, events } = await board.run(worker.run.id)
    expect(run.state).toBe('needs_review')
    expect(statesOf(events)).toEqual(['queued', 'running', 'needs_review'])
  }, 60_000)

  it('does not say the last word of an ask again when only that was written', async () => {
    const ask = await board.ask('@diazo hello?')
    const worker = await HandWorker.take(rig, await board.runOf(ask, 'queued'))
    await worker.open()
    await dieSettling(worker, 'Hello.')
    await rig.pg.query('update chat_messages set answered_at = null where id = $1', [ask.id])
    await rig.startWeb()
    expect((await worker.finish('Hello.')).status).toBe(200)
    expect((await board.run(worker.run.id)).run.state).toBe('done')
    expect((await board.chat()).filter((line) => line.text === 'Hello.')).toHaveLength(1)
  }, 60_000)

  it('is made again when the run is over, even if its worker does not come back', async () => {
    const worker = await takeCard()
    await worker.open()
    const accept = await rig.refuseWrites('runs')
    expect((await worker.finish('Nothing to draw.')).status).toBe(503)
    await accept()
    expect(await worker.row()).toMatchObject({ ended_at: null })
    await until(async () => (await worker.row())?.ended_at, 'the access to be closed')
    const [run] = await rig.pg.query<{ state: string }>('select state from runs where id = $1', [worker.run.id])
    expect(run?.state).toBe((await board.run(worker.run.id)).run.state)
    expect(run?.state).not.toBe('running')
  })
})
