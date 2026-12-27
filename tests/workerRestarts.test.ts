import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Client, until } from './harness.ts'
import { createFrame, isChatTurn, page, RunBoard, startDesign, statesOf } from './runRig.ts'
import { hang, solvesComments, StubModel } from './stubModel.ts'
import { SeparateRig, type Worker } from './workerRig.ts'

/**
 * What separate mode is for (docs/runs.md, Modes), on real processes: the web
 * process restarts under a run and the run goes on; the worker dies under a
 * run and the run starts again with everything it drew; two workers share the
 * queue and never a run.
 */

let rig: SeparateRig
let stub: StubModel
let ann: Client
let board: RunBoard
let worker: Worker

beforeAll(async () => {
  ;[rig, stub] = await Promise.all([SeparateRig.start(), StubModel.start()])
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

/** A turn the test holds until it says so. */
function gate() {
  let open!: () => void
  const opened = new Promise<void>((resolve) => (open = resolve))
  let reach!: () => void
  const reached = new Promise<void>((resolve) => (reach = resolve))
  return { open, reached, wait: () => (reach(), opened) }
}

const names = async () => (await board.frames()).map((frame) => frame.name).sort()

describe('the web process restarts under a run', () => {
  it('goes on with an ask the model was answering, on a deploy', async () => {
    const held = gate()
    stub.says(async () => {
      await held.wait()
      return { text: 'The hero says hello.' }
    })
    const ask = await board.ask('@diazo what does the hero say?')
    await held.reached
    rig.web.stop({ keepData: true })
    await rig.web.stopped
    held.open()
    await rig.startWeb()
    const run = await board.runOf(ask, 'done')
    expect(run.attempt).toBe(1)
    expect((await board.chat()).filter((line) => line.text === 'The hero says hello.')).toHaveLength(1)
    expect(statesOf((await board.run(run.id)).events)).toEqual(['queued', 'running', 'done'])
  }, 60_000)

  it('goes on with an ask that draws, killed between two of its frames', async () => {
    const held = gate()
    stub.says(async (turn) => {
      if (isChatTurn(turn)) return { calls: [startDesign('Draw a pricing page and a contact page.')] }
      if (turn.since.length === 0) return { calls: [createFrame('Pricing')] }
      if (turn.since.length > 2) return { text: 'Both pages are drawn.' }
      await held.wait()
      return { calls: [createFrame('Contact')] }
    })
    const ask = await board.ask('@diazo draw a pricing page and a contact page')
    await held.reached
    await rig.web.crash()
    held.open()
    await rig.startWeb()
    const run = await board.runOf(ask, 'needs_review')
    expect(run.attempt).toBe(1)
    expect(await names()).toEqual(['Contact', 'Pricing'])
    expect((await board.chat()).at(-1)?.text).toBe('Both pages are drawn.')
  }, 60_000)

  it('goes on with a card, killed between two of its frames', async () => {
    const held = gate()
    stub.says(async (turn) => {
      if (turn.since.length === 0) return { text: 'First the pricing.', calls: [createFrame('Pricing')] }
      if (turn.since.length > 2) return { text: 'Both pages are drawn.' }
      await held.wait()
      return { calls: [createFrame('Contact')] }
    })
    const card = await board.queueCard('Draw a pricing page and a contact page')
    await held.reached
    await rig.web.crash()
    held.open()
    await rig.startWeb()
    const run = await board.runOf(card, 'needs_review')
    expect(run).toMatchObject({ attempt: 1, tokensIn: 300, tokensOut: 30 })
    expect(await names()).toEqual(['Contact', 'Pricing'])
    const { events } = await board.run(run.id)
    expect(events.map((event) => event.seq)).toEqual(events.map((_, i) => i + 1))
    expect(statesOf(events)).toEqual(['queued', 'running', 'needs_review'])
    expect(events.flatMap((event) => (event.type === 'text' ? [event.payload.delta] : []))).toEqual([
      'First the pricing.',
      'Both pages are drawn.',
    ])
    /* both frames are the run's to keep or to put back */
    const review = await board.review(run.id)
    expect(review.frames.map((frame) => [frame.name, frame.change]).sort()).toEqual([
      ['Contact', 'created'],
      ['Pricing', 'created'],
    ])
    expect((await board.decide(run.id, 'revert')).status).toBe(200)
    expect(await names()).toEqual([])
  }, 60_000)

  it('goes on with a frame it was rewriting in several parts', async () => {
    const hero = await board.addFrame('Hero')
    const html = page('Rewritten')
    const held = gate()
    const append = (chunk: string) => ({ name: 'append_frame_rewrite', args: { frame_id: hero.id, chunk } })
    stub.says(async (turn) => {
      if (turn.since.length === 0)
        return { calls: [{ name: 'begin_frame_rewrite', args: { frame_id: hero.id } }, append(html.slice(0, 60))] }
      if (turn.since.length > 3) return { text: 'Rewritten.' }
      await held.wait()
      return { calls: [append(html.slice(60)), { name: 'commit_frame_rewrite', args: { frame_id: hero.id } }] }
    })
    const card = await board.queueCard('Redesign the hero')
    await held.reached
    await rig.web.crash()
    held.open()
    await rig.startWeb()
    expect((await board.runOf(card, 'needs_review')).attempt).toBe(1)
    expect((await board.frame(hero.id))?.html).toBe(html)
  }, 60_000)
})

describe('the database drops every connection under a run', () => {
  it('ends neither process, and the run goes on', async () => {
    const held = gate()
    stub.says(async (turn) => {
      if (turn.since.length === 0) return { calls: [createFrame('Pricing')] }
      await held.wait()
      return { text: 'Drawn.' }
    })
    const card = await board.queueCard('Draw a pricing page')
    await held.reached
    rig.pg.cut()
    held.open()
    expect((await board.runOf(card, 'needs_review')).attempt).toBe(1)
    /* the line that says there is work is open again too */
    await board.runOf(await board.ask('@diazo hello'), 'done')
  }, 60_000)
})

describe('a comment the web process restarts under', () => {
  it('fails with a Retry, as it does inline, and the worker is free again', async () => {
    const held = gate()
    stub.says(async (turn) => {
      if (!turn.kickoff.includes('Shorten the title')) return { text: 'Hello.' }
      await held.wait()
      return { text: 'Shorter.' }
    })
    await board.comment('@diazo Shorten the title')
    await held.reached
    await rig.web.crash()
    await rig.startWeb()
    held.open()
    const run = await board.runWhere((one) => one.kind === 'review', 'the review')
    expect(run).toMatchObject({ state: 'failed', error: expect.stringContaining('Interrupted by a server restart') })
    await board.runOf(await board.ask('@diazo say hello'), 'done')
    await until(
      async () => (await rig.pg.query('select 1 from agent_jobs where ended_at is null')).length === 0,
      'the access to be closed',
    )
  }, 60_000)
})

describe('both processes die under a comment', () => {
  it('leaves no access open: the next start closes it', async () => {
    const held = gate()
    stub.says(() => {
      void held.wait()
      return hang()
    })
    const openAccesses = () => rig.pg.query<{ state: unknown }>('select state from agent_jobs where ended_at is null')
    await board.comment('@diazo Shorten the title')
    await held.reached
    expect(await openAccesses()).toEqual([{ state: expect.anything() }])
    await Promise.all([worker.kill(), rig.web.crash()])
    await rig.startWeb()
    expect(await board.runWhere((one) => one.kind === 'review', 'the review')).toMatchObject({ state: 'failed' })
    await until(async () => (await openAccesses()).length === 0, 'the access to be closed')
    expect(await rig.pg.query('select 1 from agent_jobs where state is not null')).toEqual([])
    worker = await rig.startWorker()
  }, 60_000)
})

describe('a worker dies under a run', () => {
  it('loses no frame, and the run starts again on its own with another worker', async () => {
    const kickoffs: string[] = []
    const held = gate()
    stub.says((turn) => {
      if (turn.since.length === 0) kickoffs.push(turn.kickoff)
      if (kickoffs.length === 1) {
        if (turn.since.length === 0) return { calls: [createFrame('Pricing')] }
        void held.wait()
        return hang()
      }
      return turn.since.length === 0 ? { calls: [createFrame('Contact')] } : { text: 'Both pages are drawn.' }
    })
    const card = await board.queueCard('Draw a pricing page and a contact page')
    await held.reached
    await worker.kill()
    worker = await rig.startWorker()
    const run = await board.runOf(card, 'needs_review')
    expect(run.attempt).toBe(2)
    expect(await names()).toEqual(['Contact', 'Pricing'])
    expect(kickoffs).toHaveLength(2)
    expect(kickoffs[1]).toContain('Pricing')
    expect(statesOf((await board.run(run.id)).events)).toEqual([
      'queued',
      'running',
      'queued',
      'running',
      'needs_review',
    ])
    expect((await board.review(run.id)).frames.map((frame) => frame.name).sort()).toEqual(['Contact', 'Pricing'])
  }, 60_000)

  it('has its card reviewed when all of it was drawn, and nobody asks the next one to draw it again', async () => {
    const held = gate()
    const asked: string[][] = []
    stub.says((turn) => {
      if (turn.since.length === 0 && !turn.kickoff.includes('Resumed work')) return { calls: [createFrame('Pricing')] }
      if (!turn.kickoff.includes('Resumed work')) {
        void held.wait()
        return hang()
      }
      asked.push(turn.since)
      return { text: 'The pricing page is drawn.' }
    })
    const card = await board.queueCard('Draw a pricing page')
    await held.reached
    await worker.kill()
    worker = await rig.startWorker()
    const run = await board.runOf(card, 'needs_review')
    expect(run.attempt).toBe(2)
    expect(asked).toEqual([[]])
    expect(await names()).toEqual(['Pricing'])
    const { events } = await board.run(run.id)
    expect(events.some((event) => event.type === 'question')).toBe(false)
    expect((await board.review(run.id)).frames.map((frame) => [frame.name, frame.change])).toEqual([
      ['Pricing', 'created'],
    ])
  }, 60_000)

  it('fails the comment it was on, and Retry gives it to another worker', async () => {
    const held = gate()
    stub.says(() => {
      void held.wait()
      return hang()
    })
    const comment = await board.comment('@diazo shorten the title')
    await held.reached
    await worker.kill()
    const run = await board.runWhere((one) => one.kind === 'review' && one.state === 'failed', 'the review to fail')
    const failed = await until(async () => {
      const now = await board.commentNow(comment.id)
      return now?.failedAt && now
    }, 'the comment to fail')
    expect(failed.failureReason).toBe(run.error)
    worker = await rig.startWorker()
    stub.says((turn) => solvesComments(turn, { said: 'It is short enough.' }))
    expect((await ann.post(`/api/comments/${comment.id}/retry`)).status).toBe(200)
    await until(async () => (await board.commentNow(comment.id))?.resolvedAt, 'the comment to be worked')
    /* the comment is solved while the run goes on: its end comes after */
    await board.runWhere((one) => one.kind === 'review' && one.state === 'done', 'the second review to end')
    expect((await board.runs()).map((one) => one.state).sort()).toEqual(['done', 'failed'])
  }, 60_000)

  it('hands its run back when it is told to stop', async () => {
    const held = gate()
    let turns = 0
    stub.says(() => {
      if (++turns > 1) return { text: 'Hello.' }
      void held.wait()
      return hang()
    })
    const leaving = worker
    const ask = await board.ask('@diazo say hello')
    await held.reached
    worker = await rig.startWorker()
    await leaving.stop()
    expect((await board.runOf(ask, 'done')).attempt).toBe(2)
    expect((await board.chat()).at(-1)?.text).toBe('Hello.')
  }, 60_000)
})

describe('two workers', () => {
  it('never take the same run', async () => {
    const other = await rig.startWorker()
    const turns: string[] = []
    const all = gate()
    stub.says(async (turn) => {
      const said = /question \d+/.exec(turn.kickoff)?.[0] ?? ''
      turns.push(said)
      /* more at once than one worker has slots for */
      if (turns.length === 4) all.open()
      await all.wait()
      return { text: `Answer to ${said}.` }
    })
    const boards = await Promise.all(Array.from({ length: 10 }, () => RunBoard.open(ann)))
    const asks = await Promise.all(boards.map((on, i) => on.ask(`@diazo question ${i}`)))
    const runs = await Promise.all(boards.map((on, i) => on.runOf(asks[i]!, 'done')))
    expect(runs.map((run) => run.attempt)).toEqual(runs.map(() => 1))
    expect(turns.sort()).toEqual(asks.map((_, i) => `question ${i}`).sort())
    const claimed = [worker, other].map((one) =>
      [...one.log().matchAll(/claim run=(\S+)/g)].map(([, id]) => id).filter((id) => runs.some((run) => run.id === id)),
    )
    expect(claimed.flat().sort()).toEqual(runs.map((run) => run.id).sort())
    expect(claimed.every((ids) => ids.length > 0)).toBe(true)
    await other.stop()
  }, 60_000)

  it('work the asks of one canvas one after the other', async () => {
    const other = await rig.startWorker()
    let at = 0
    let most = 0
    stub.says(async () => {
      most = Math.max(most, ++at)
      await new Promise((resolve) => setTimeout(resolve, 150))
      at--
      return { text: 'Here.' }
    })
    const asks = []
    for (let i = 0; i < 4; i++) asks.push(await board.ask(`@diazo question ${i}`))
    for (const ask of asks) await board.runOf(ask, 'done')
    expect(most).toBe(1)
    const leased = 'select 1 from runs where canvas_id = $1 and lease_owner is not null'
    await until(
      async () => (await rig.pg.query(leased, [board.canvasId])).length === 0,
      'every lease of the canvas to be free',
    )
    await other.stop()
  }, 60_000)
})
