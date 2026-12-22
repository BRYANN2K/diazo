import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Client, until, type RoomMessage } from './harness.ts'
import { HandWorker, type Reply, type ToolReply } from './handWorker.ts'
import { createFrame, page, RunBoard, statesOf } from './runRig.ts'
import { StubModel } from './stubModel.ts'
import { SeparateRig } from './workerRig.ts'
import type { Run, RunEvent } from '../shared/runs.ts'

/**
 * The contract between a worker and the web process (docs/runs.md, Modes),
 * spoken here by a worker written for it (./handWorker.ts).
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

const text = (reply: Reply<ToolReply>) => reply.body.result.content.map((part) => part.text).join('\n')
const names = async () => (await board.frames()).map((frame) => frame.name)

async function takeCard(title = 'Draw a pricing page'): Promise<HandWorker> {
  return HandWorker.take(rig, await board.runOf(await board.queueCard(title), 'queued'))
}

describe('a worker written elsewhere', { timeout: 30_000 }, () => {
  it('works a card from the job to its review', async () => {
    const worker = await takeCard()
    const { status, job, model } = await worker.open()
    expect(status).toBe('job')
    expect(job).toMatchObject({ kind: 'design', maxTurns: expect.any(Number) })
    expect(JSON.stringify(job.prompt)).toContain('Draw a pricing page')
    expect(job.tools.map((tool) => tool.name)).toContain('create_frame')
    /* whose connection to run on, and nothing that opens it */
    expect(Object.keys(model)).toEqual(['payerId'])
    expect(JSON.stringify({ job, model })).not.toContain('apiKey')

    const listed = await worker.post<{ result: { tools: { name: string }[] } }>('mcp', {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/list',
    })
    expect(listed.body.result.tools.map((tool) => tool.name)).toEqual(job.tools.map((tool) => tool.name))

    const usage = { model: 'any-1', inputTokens: 7, outputTokens: 3, cacheReadTokens: 0, cacheWriteTokens: 0 }
    const batch = {
      n: 1,
      events: [
        { type: 'text', text: 'Drawing.' },
        { type: 'turn', usage },
      ],
    }
    expect((await worker.post('progress', batch)).status).toBe(200)
    /* the same batch again changes nothing */
    expect((await worker.post('progress', batch)).status).toBe(200)
    expect((await worker.call('1', createFrame('Pricing'))).body.result.isError).toBeFalsy()
    const pause = { id: '2', stopReason: 'end_turn', words: 'The pricing page is ready.' }
    expect((await worker.post('next', pause)).body).toEqual({})
    expect((await worker.finish('The pricing page is ready.')).status).toBe(200)

    const { run, events } = await board.run(worker.run.id)
    expect(run).toMatchObject({ state: 'needs_review', tokensIn: 7, tokensOut: 3 })
    expect(events.flatMap((e) => (e.type === 'text' ? [e.payload.delta] : []))).toEqual(['Drawing.'])
    expect(statesOf(events)).toEqual(['queued', 'running', 'needs_review'])
  })

  it('works a card whose name is cut at an emoji, which is kept whole or left out', async () => {
    const worker = await takeCard(`${'a'.repeat(79)}😀 design a page`)
    expect((await worker.open()).status).toBe('job')
    const kept = JSON.stringify((await worker.row())?.state)
    expect(kept).toContain(`${'a'.repeat(79)}”`)
    expect(kept).not.toContain('\ufffd')
    expect((await worker.call('1', createFrame('Pricing 😀'))).status).toBe(200)
    /* half a character from the model is stored as one that cannot be read */
    const words = { n: 1, events: [{ type: 'text', text: 'Half \ud83d' }, { type: 'turn' }] }
    expect((await worker.post('progress', words)).status).toBe(200)
    expect((await worker.finish('Ready.')).status).toBe(200)
    const { run, events } = await board.run(worker.run.id)
    expect(run.state).toBe('needs_review')
    expect(events.flatMap((e) => (e.type === 'text' ? [e.payload.delta] : []))).toEqual(['Half \ufffd'])
  })

  it('answers what is not a request with a 400, and changes nothing', async () => {
    const worker = await takeCard()
    await worker.open()
    expect((await worker.post('progress', { n: 0, events: [] })).status).toBe(400)
    expect((await worker.post('next', { id: '' })).status).toBe(400)
    expect((await worker.post('settle', { end: 'whenever' })).status).toBe(400)
    expect((await worker.post('mcp', [{ jsonrpc: '2.0', id: 1, method: 'tools/list' }])).status).toBe(400)
    expect((await board.run(worker.run.id)).run.state).toBe('running')
    await worker.finish('Nothing to draw.')
  })
})

describe('an answer that got lost', { timeout: 30_000 }, () => {
  it('is given again, also by a web process that started since, and the call is made once', async () => {
    const worker = await takeCard()
    await worker.open()
    const first = await worker.call('1', createFrame('Pricing'))
    expect(await names()).toEqual(['Pricing'])
    expect((await worker.call('1', createFrame('Pricing'))).body).toEqual(first.body)
    await rig.web.crash()
    await rig.startWeb()
    expect((await worker.call('1', createFrame('Pricing'))).body).toEqual(first.body)
    expect(await names()).toEqual(['Pricing'])

    /* sent twice at once: one call, one answer */
    const [a, b] = await Promise.all([worker.call('2', createFrame('FAQ')), worker.call('2', createFrame('FAQ'))])
    expect(a.body).toEqual(b.body)
    expect(await names()).toEqual(['Pricing', 'FAQ'])
    const { events } = await board.run(worker.run.id)
    expect(events.filter((e) => e.type === 'step_end')).toHaveLength(2)
    await worker.finish('Two pages.')
  }, 60_000)

  it('is said to be unknown when the process died before it could write it, and the call is not made again', async () => {
    const worker = await takeCard()
    await worker.open()
    await worker.call('1', createFrame('Pricing'))
    await rig.web.crash()
    /* what a process killed in the middle of the call leaves behind */
    await rig.pg.query(`update agent_jobs set last_call = '{"id":"2"}' where id = $1`, [worker.jobId])
    await rig.startWeb()
    const cut = await worker.call('2', createFrame('FAQ'))
    expect(cut.body.result.isError).toBe(true)
    expect(text(cut)).toMatch(/restarted while create_frame was running, so it may or may not have been applied/)
    expect(await names()).toEqual(['Pricing'])
    /* a call that only reads is simply made again */
    await rig.pg.query(`update agent_jobs set last_call = '{"id":"3"}' where id = $1`, [worker.jobId])
    await rig.web.crash()
    await rig.startWeb()
    const [frame] = await board.frames()
    const read = await worker.call('3', { name: 'get_frame_html', args: { frame_id: frame!.id } })
    expect(read.body.result.isError).toBeFalsy()
    expect(text(read)).toContain('Pricing')
    await worker.finish('One page.')
    expect((await board.run(worker.run.id)).run.state).toBe('needs_review')
  }, 90_000)

  it('does not settle a run twice', async () => {
    const worker = await takeCard()
    await worker.open()
    await worker.call('1', createFrame('Pricing'))
    expect((await worker.finish('Ready.')).status).toBe(200)
    expect((await worker.finish('Ready.')).status).toBe(410)
    expect(statesOf((await board.run(worker.run.id)).events)).toEqual(['queued', 'running', 'needs_review'])
  })
})

describe('several requests at once', { timeout: 30_000 }, () => {
  it('are taken in turn: one call ends before the next one starts', async () => {
    const worker = await takeCard()
    await worker.open()
    /* a call that waits on the database: another one could start meanwhile */
    const look = { name: 'list_libraries', args: {} }
    await Promise.all(Array.from({ length: 8 }, (_, i) => worker.call(`${i + 1}`, look)))
    const { events } = await board.run(worker.run.id)
    const steps = events.flatMap((e) => (e.type === 'step_start' || e.type === 'step_end' ? [e] : []))
    expect(steps).toHaveLength(16)
    for (let i = 0; i < steps.length; i += 2) {
      expect([steps[i]?.type, steps[i + 1]?.type]).toEqual(['step_start', 'step_end'])
      expect(steps[i]?.payload.stepId).toBe(steps[i + 1]?.payload.stepId)
    }
    await worker.finish('Nothing to reuse.')
  })

  it('do not hold a time limit back, and what the last call wrote is still the run’s', async () => {
    const worker = await takeCard()
    await worker.open()
    const room = await ann.room(board.canvasId)
    const calls = Array.from({ length: 30 }, (_, i) => worker.call(`${i + 1}`, createFrame(`Page ${i + 1}`)))
    const started = (m: RoomMessage) => m.type === 'run:event' && (m.event as RunEvent).type === 'step_start'
    await until(() => room.messages.some(started), 'a call')
    expect((await worker.post('settle', { end: 'timeout', afterMs: 60_000 })).status).toBe(200)
    expect((await board.run(worker.run.id)).run).toMatchObject({ state: 'failed' })
    const statuses = (await Promise.all(calls)).map((reply) => reply.status)
    expect(statuses.at(-1)).toBe(410)
    room.close()
    /* whatever is on the canvas can be put back from the run */
    const drawn = (await names()).sort()
    expect(drawn.length).toBeLessThan(calls.length)
    await until(async () => (await worker.row())?.ended_at, 'the access to be closed')
    expect((await board.review(worker.run.id)).frames.map((frame) => frame.name).sort()).toEqual(drawn)
  })
})

describe('the access of a worker', { timeout: 30_000 }, () => {
  it('opens one run: not with another token, not for another run', async () => {
    const [one, two] = [await takeCard('One'), await HandWorker.take(rig, await cardElsewhere())]
    await one.open()
    await two.open()
    for (const wrong of ['', 'nonsense', two.token]) {
      expect((await one.post('open', {}, wrong)).status).toBe(401)
      expect((await one.post('mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list' }, wrong)).status).toBe(401)
      expect((await one.post('settle', { end: 'finished', turns: 0, summary: '' }, wrong)).status).toBe(401)
    }
    const other = await rig.pg.query<{ id: string }>('select id from frames where canvas_id = $1', [two.run.canvasId])
    const reach = await one.call('1', {
      name: 'set_frame_html',
      args: { frame_id: other[0]!.id, html: page('Taken over') },
    })
    expect(reach.body.result.isError).toBe(true)
    await Promise.all([one.finish('Done.'), two.finish('Done.')])
  })

  async function cardElsewhere(): Promise<Run> {
    const elsewhere = await RunBoard.open(ann, 'Elsewhere')
    await elsewhere.addFrame('Private')
    return elsewhere.runOf(await elsewhere.queueCard('Two'), 'queued')
  }

  it('offers the tools of the job and no other', async () => {
    const worker = await takeCard()
    const { job } = await worker.open()
    expect(job.tools.map((tool) => tool.name)).not.toContain('delete_canvas')
    const answer = await worker.call('1', { name: 'delete_canvas', args: { canvas_id: board.canvasId } })
    expect(answer.body.result.isError).toBe(true)
    expect(text(answer)).toBe('unknown tool delete_canvas')
    await worker.finish('Done.')
  })

  it('ends with the run, with the lease, and with a stop', async () => {
    const lost = await takeCard('Lost')
    await lost.open()
    await rig.pg.query('update runs set lease_until = 1 where id = $1', [lost.run.id])
    expect((await lost.call('1', createFrame('Too late'))).status).toBe(410)

    board = await RunBoard.open(ann)
    const stopped = await takeCard('Stopped')
    await stopped.open()
    expect((await ann.post(`/api/runs/${stopped.run.id}/stop`)).status).toBe(200)
    expect((await stopped.call('1', createFrame('Too late'))).status).toBe(410)
    expect((await stopped.finish('Done anyway.')).status).toBe(410)
    expect((await board.run(stopped.run.id)).run.state).toBe('stopped')
    expect(await names()).toEqual([])
  })

  it('has the rights of the person who asked, as they are now', async () => {
    const bob = await new Client(rig.web).signUp(`bob-${Date.now()}@test.dev`, 'Bob')
    await stub.connect(bob)
    await ann.patch(`/api/canvases/${board.canvasId}`, { linkAccess: 'edit' })
    const run = await board.as(bob).runOf(await board.as(bob).queueCard('Draw for Bob'), 'queued')
    const worker = await HandWorker.take(rig, run)
    expect((await worker.open()).status).toBe('job')
    expect((await worker.call('1', createFrame('For Bob'))).status).toBe(200)
    await ann.patch(`/api/canvases/${board.canvasId}`, { linkAccess: 'view' })
    expect((await worker.call('2', createFrame('Not any more'))).status).toBe(410)
    expect(await names()).toEqual(['For Bob'])
    expect((await board.run(run.id)).run).toMatchObject({
      state: 'failed',
      error: 'Bob no longer has access to this canvas.',
    })
  })

  it.each([
    ['progress', { n: 1, events: [{ type: 'text', text: 'Written too late.' }, { type: 'turn' }] }],
    ['next', { id: '1', stopReason: 'end_turn', words: 'Said too late.' }],
    ['settle', { end: 'finished', turns: 1, summary: 'Said too late.' }],
  ])('reads those rights again on %s', async (verb, body) => {
    const cleo = await new Client(rig.web).signUp(`cleo-${verb}@test.dev`, 'Cleo')
    await stub.connect(cleo)
    await ann.patch(`/api/canvases/${board.canvasId}`, { linkAccess: 'edit' })
    const run = await board.as(cleo).runOf(await board.as(cleo).queueCard('Draw for Cleo'), 'queued')
    const worker = await HandWorker.take(rig, run)
    await worker.open()
    await ann.patch(`/api/canvases/${board.canvasId}`, { linkAccess: 'none' })
    expect((await worker.post(verb, body)).status).toBe(410)
    const { run: ended, events } = await board.run(run.id)
    expect(ended).toMatchObject({ state: 'failed', error: 'Cleo no longer has access to this canvas.' })
    expect(JSON.stringify(events)).not.toContain('too late')
  })

  it('is written nowhere in clear', async () => {
    const worker = await takeCard()
    await worker.open()
    const [row] = await rig.pg.query<Record<string, unknown>>('select * from agent_jobs where id = $1', [worker.jobId])
    expect(JSON.stringify(row)).not.toContain(worker.token)
    expect(JSON.stringify(row)).not.toMatch(/api_?key/i)
    await worker.finish('Done.')
  })
})
