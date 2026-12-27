import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { playsOneThing, playsSilence, playsStop, type AskRunRig } from './askRunScenario.ts'
import { Client, until } from './harness.ts'
import { RunBoard } from './runRig.ts'
import { StubModel, solvesComments } from './stubModel.ts'
import { SeparateRig } from './workerRig.ts'

/**
 * Comments that wait for a worker (docs/runs.md, Modes): what is in the queue
 * for them while no worker runs, and what becomes of it when the web process
 * goes back to working inline.
 */

let rig: SeparateRig
let stub: StubModel
let ann: Client
let board: RunBoard

beforeAll(async () => {
  ;[rig, stub] = await Promise.all([SeparateRig.start(), StubModel.start()])
  ann = await new Client(rig.web).signUp('ann@test.dev', 'Ann')
  await stub.connect(ann)
  stub.says((turn) => solvesComments(turn, { said: 'It is short enough.' }))
}, 120_000)

afterAll(async () => {
  await stub?.stop()
  await rig?.stop()
})

beforeEach(async () => {
  board = await RunBoard.open(ann)
})

/** The runs opened for comments: a drift card's is a review too. */
const commentRuns = async () => (await board.runs()).filter((run) => run.kind === 'review' && !run.taskId)

describe('back to inline', () => {
  it('resumes the comments a worker left, in the run they had, and forgets every access', async () => {
    const comment = await board.comment('@diazo shorten the title')
    const waiting = await board.runWhere((run) => run.kind === 'review', 'the comment to have its run')
    expect(waiting.state).toBe('queued')
    await rig.pg.query(
      `insert into agent_jobs (id, run_id, owner, token_hash, created_at) values ('left', $1, 'runner:gone', '', $2)`,
      [waiting.id, Date.now()],
    )
    await rig.web.crash()
    await rig.startWeb({ DOOP_AGENT_RUNNER: 'inline' })
    try {
      /* nobody opened the canvas: the boot is what picks it up, five seconds in */
      await until(async () => {
        const rows = await rig.pg.query<{ state: string }>('select state from runs where id = $1', [waiting.id])
        return rows[0]?.state === 'done'
      }, 'the run to be worked')
      expect((await commentRuns()).map((run) => run.id)).toEqual([waiting.id])
      expect((await board.commentNow(comment.id))?.resolvedAt).toBeTruthy()
      expect(await rig.pg.query('select 1 from agent_jobs')).toEqual([])
    } finally {
      await rig.web.crash()
      await rig.startWeb()
    }
  }, 60_000)
})

describe('comments waiting for a worker', { timeout: 30_000 }, () => {
  it('have their run while a drift card waits on the same canvas', async () => {
    const bob = await new Client(rig.web).signUp('bob@test.dev', 'Bob')
    await stub.connect(bob)
    await ann.patch(`/api/canvases/${board.canvasId}`, { linkAccess: 'edit' })
    const frame = await board.addFrame('Hero')
    await rig.pg.query(
      `insert into drift_comparisons (id, canvas_id, frame_id, url, via, source, requested_by, created_at)
       values ('drift-1', $1, $2, 'https://example.com', 'browser', 'manual', 'Bob', $3)`,
      [board.canvasId, frame.id, Date.now()],
    )
    expect((await bob.post(`/api/frames/${frame.id}/drift/drift-1/analyze`)).status).toBe(201)
    await board.runWhere((run) => run.kind === 'review' && Boolean(run.taskId), 'the drift card to wait')
    await board.comment('@diazo shorten the title')
    const [run] = await until(async () => {
      const found = await commentRuns()
      return found.length > 0 && found
    }, 'the comment to have its run')
    expect(run).toMatchObject({ state: 'queued', owner: { name: 'Ann' } })
  })

  it('an ask has a run of its own, for the person who asked and not for the author', async () => {
    const eve = await new Client(rig.web).signUp('eve@test.dev', 'Eve')
    await stub.connect(eve)
    await ann.patch(`/api/canvases/${board.canvasId}`, { linkAccess: 'edit' })
    const plain = await board.comment('Round the corners')
    const named = await board.comment('@diazo shorten the title')
    const asked = await eve.post(`/api/canvases/${board.canvasId}/asks`, { agent: 'Diazo', commentIds: [plain.id] })
    expect(asked.status).toBe(200)
    const owners = async () => (await commentRuns()).map((run) => `${run.owner.name} ${run.state}`).sort()
    await until(async () => (await commentRuns()).length === 2, 'both to have their run')
    expect(await owners()).toEqual(['Ann queued', 'Eve queued'])
    const worker = await rig.startWorker()
    try {
      const solver = async (id: string) => (await board.commentNow(id))?.resolvedBy
      await until(async () => (await solver(plain.id)) && (await solver(named.id)), 'both to be worked')
      expect(await owners()).toEqual(['Ann done', 'Eve done'])
    } finally {
      await worker.kill()
    }
  })
})

describe('an ask on comments that an outside agent does, with workers apart', () => {
  const askRig = (): AskRunRig => ({
    owner: ann,
    name: 'Ann',
    base: () => rig.web.base,
    async restart(between) {
      await rig.web.crash()
      if (between) await rig.pg.query(between)
      await rig.startWeb()
    },
  })

  it('is one run, that no worker takes and a person stops', async () => {
    const worker = await rig.startWorker()
    try {
      await playsStop(askRig())
    } finally {
      await worker.kill()
    }
  }, 60_000)

  it('waits while the agent has a card in hand', () => playsOneThing(askRig()), 60_000)

  it('outlives a restart, and waits again after ten minutes of silence', () => playsSilence(askRig()), 120_000)
})
