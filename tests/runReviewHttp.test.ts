import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Client, startServer, type Server } from './harness.ts'
import { createFrame, editFrame, page, RUN_ENV, RunBoard, statesOf } from './runRig.ts'
import { hang, StubModel, type StubReply } from './stubModel.ts'
import type { DecisionResult } from '../server/runReview.ts'
import type { Frame } from '../shared/types.ts'
import type { Run } from '../shared/runs.ts'

/**
 * The review of what a run changed, on the REAL server (docs/runs.md,
 * Review): the resident works a card on a stub model, then a person keeps or
 * reverts each frame through the routes, and the frames and their history are
 * read back.
 */

let server: Server
let owner: Client
let stub: StubModel
let board: RunBoard

beforeAll(async () => {
  stub = await StubModel.start()
  /* No browser. The server scores each frame the agent draws in one, and that was nine tenths of a card's time:
     two pages to open, and Chrome itself to start for the first. Nothing listens at this address, so the scores
     come from the static rules, and no test here reads them. */
  server = await startServer({ ...RUN_ENV, REMOTE_BROWSER_URL: 'ws://127.0.0.1:9' })
  owner = await new Client(server).signUp('review-owner@test.dev', 'Owner')
  await stub.connect(owner)
}, 70_000)

afterAll(async () => {
  server?.stop()
  await stub?.stop()
})

beforeEach(async () => {
  board = await RunBoard.open(owner, 'Review')
})

/** The model makes these calls in one turn, then says it is finished. */
const works = (...calls: NonNullable<StubReply['calls']>) =>
  stub.says((turn) => (turn.since.length === 0 ? { calls } : { text: 'Finished.' }))

/** A card that changed the person's frame Home and created Pricing. */
async function reviewed(): Promise<{ run: Run; home: Frame; pricing: Frame }> {
  const home = await board.addFrame('Home')
  works(editFrame(home.id, '<h1>Home</h1>', '<h1>Home, again</h1>'), createFrame('Pricing'))
  const run = await board.runOf(await board.queueCard('Redo the home, add a pricing page'), 'needs_review')
  const pricing = (await board.frames()).find((frame) => frame.name === 'Pricing')!
  return { run, home, pricing }
}

const decided = async (res: Response) => {
  expect(res.status).toBe(200)
  return (await res.json()) as DecisionResult
}

describe('a card that changed frames', () => {
  it('waits for a decision on each one, and ends with how the review went', async () => {
    const { run, home, pricing } = await reviewed()
    expect(run.endedAt).toBeDefined()
    const { frames } = await board.review(run.id)
    expect(frames).toEqual([
      {
        frameId: home.id,
        name: 'Home',
        exists: true,
        change: 'changed',
        decision: 'pending',
        beforeVersionId: expect.any(String),
        editedSince: false,
      },
      {
        frameId: pricing.id,
        name: 'Pricing',
        exists: true,
        change: 'created',
        decision: 'pending',
        editedSince: false,
      },
    ])

    const kept = await decided(await board.decide(run.id, 'keep', { frameId: pricing.id }))
    expect(kept.run.state).toBe('needs_review')
    expect(kept.frames[1]).toMatchObject({ decision: 'kept', decidedBy: 'Owner', decidedAt: expect.any(Number) })

    const last = await decided(await board.decide(run.id, 'revert', { frameId: home.id }))
    expect(last.run).toMatchObject({ state: 'done', outcome: 'mixed', endedAt: run.endedAt })
    expect((await board.frame(home.id))?.html).toBe(home.html)
    expect((await board.frame(pricing.id))?.name).toBe('Pricing')

    const { events } = await board.run(run.id)
    expect(events.flatMap((e) => (e.type === 'review_decision' ? [e.payload] : []))).toEqual([
      { frameId: pricing.id, name: 'Pricing', decision: 'keep', by: 'Owner' },
      { frameId: home.id, name: 'Home', decision: 'revert', by: 'Owner' },
    ])
    expect(statesOf(events)).toEqual(['queued', 'running', 'needs_review', 'done'])
  })

  it('a revert is undone from the version history, for a changed frame and for a removed one', async () => {
    const { run, home, pricing } = await reviewed()
    const result = await decided(await board.decide(run.id, 'revert'))
    expect(result.run).toMatchObject({ state: 'done', outcome: 'reverted' })
    expect(result.restored.map((r) => r.frame.id)).toEqual([home.id])
    expect(result.deleted.map((f) => f.id)).toEqual([pricing.id])
    expect((await board.frames()).map((f) => f.name)).toEqual(['Home'])

    for (const frame of (await board.review(run.id)).frames) {
      const res = await owner.post(`/api/frames/${frame.frameId}/versions/${frame.afterVersionId}/restore`)
      expect(res.status).toBe(200)
    }
    expect((await board.frame(home.id))?.html).toContain('Home, again')
    expect(await board.frame(pricing.id)).toMatchObject({ name: 'Pricing', x: pricing.x, html: pricing.html })
  })

  it('refuses to lose an edit made since, whole or not at all, unless forced', async () => {
    const { run, home, pricing } = await reviewed()
    const mine = page('Home, by hand')
    expect((await owner.patch(`/api/frames/${home.id}`, { html: mine })).status).toBe(200)
    for (const at of [{ frameId: home.id }, {}]) {
      const refused = await board.decide(run.id, 'revert', at)
      expect(refused.status).toBe(409)
      expect(((await refused.json()) as { conflicts: unknown }).conflicts).toEqual([{ frameId: home.id, name: 'Home' }])
    }
    expect((await board.frame(home.id))?.html).toBe(mine)
    expect(await board.frame(pricing.id)).toBeDefined()

    const forced = await decided(await board.decide(run.id, 'revert', { force: true }))
    expect(forced.run).toMatchObject({ state: 'done', outcome: 'reverted' })
    expect((await board.frames()).map((f) => f.html)).toEqual([home.html])
  })

  it('can still go back after more edits than the history keeps', async () => {
    const { run, home } = await reviewed()
    const [{ beforeVersionId } = {}] = (await board.review(run.id)).frames
    for (let i = 0; i < 60; i++) {
      const rewrite = page(`${i}`.repeat(200))
      expect((await owner.patch(`/api/frames/${home.id}`, { html: rewrite })).status).toBe(200)
    }
    const ids = (await board.versions(home.id)).map((version) => version.id)
    expect(ids).toHaveLength(51)
    expect(ids).toContain(beforeVersionId)
    await decided(await board.decide(run.id, 'revert', { frameId: home.id, force: true }))
    expect((await board.frame(home.id))?.html).toBe(home.html)
  })

  it('takes each decision once, and none once it is done', async () => {
    const { run, home, pricing } = await reviewed()
    const both = await Promise.all([
      board.decide(run.id, 'keep', { frameId: home.id }),
      board.decide(run.id, 'revert', { frameId: home.id }),
    ])
    expect(both.map((res) => res.status).sort()).toEqual([200, 409])
    await decided(await board.decide(run.id, 'keep', { frameId: pricing.id }))
    const late = await board.decide(run.id, 'revert')
    expect(late.status).toBe(409)
    expect(await late.json()).toMatchObject({ state: 'done' })
    expect((await board.decide(run.id, 'keep', { frameId: 'nope' })).status).toBe(409)
    expect((await owner.post(`/api/runs/${run.id}/decision`, { decision: 'maybe' })).status).toBe(400)
  })

  it('counts a frame deleted by hand as decided', async () => {
    const { run, home, pricing } = await reviewed()
    expect((await owner.delete(`/api/frames/${pricing.id}`)).status).toBe(200)
    await decided(await board.decide(run.id, 'keep', { frameId: home.id }))
    expect((await board.run(run.id)).run).toMatchObject({ state: 'done', outcome: 'mixed' })
  })

  it('leaves the frame’s own approval alone when it is kept', async () => {
    const { run, home } = await reviewed()
    const before = (await board.frame(home.id))?.approval
    await decided(await board.decide(run.id, 'keep'))
    expect((await board.frame(home.id))?.approval).toEqual(before)
  })
})

describe('a card that changed no frame', () => {
  it('ends done', async () => {
    works({
      name: 'create_tokens',
      args: { tokens: [{ name: 'color-accent', type: 'color', value: '#1f5af0' }] },
    })
    const run = await board.runOf(await board.queueCard('Set the accent colour'), 'done', 'needs_review', 'failed')
    expect(run).toMatchObject({ state: 'done' })
    expect(run.outcome).toBeUndefined()
  })
})

describe('a run cut short', () => {
  it('keeps its work when stopped, which can still be put back without changing its state', async () => {
    const home = await board.addFrame('Home')
    stub.says((turn) =>
      turn.since.length === 0
        ? { calls: [editFrame(home.id, '<h1>Home</h1>', '<h1>Half done</h1>'), createFrame('Draft')] }
        : hang(),
    )
    const card = await board.queueCard('Redo the home')
    const running = await board.runWhere((r) => r.taskId === card.id && r.frameIds.length === 2, 'both frames')
    expect((await owner.post(`/api/runs/${running.id}/stop`)).status).toBe(200)
    expect((await board.frame(home.id))?.html).toContain('Half done')

    const result = await decided(await board.decide(running.id, 'revert'))
    expect(result.run.state).toBe('stopped')
    expect(result.run.outcome).toBeUndefined()
    expect((await board.frames()).map((f) => f.html)).toEqual([home.html])
  })

  it('does the same when it failed', async () => {
    const home = await board.addFrame('Home')
    stub.says((turn) => {
      if (turn.since.length === 0) return { calls: [editFrame(home.id, '<h1>Home</h1>', '<h1>Half done</h1>')] }
      throw new Error('the model is down')
    })
    const failed = await board.runOf(await board.queueCard('Redo the home'), 'failed')
    const { frames } = await board.review(failed.id)
    expect(frames).toMatchObject([{ frameId: home.id, decision: 'pending', change: 'changed' }])
    expect((await decided(await board.decide(failed.id, 'revert', { frameId: home.id }))).run.state).toBe('failed')
    expect((await board.frame(home.id))?.html).toBe(home.html)
  }, 40_000)
})

describe('two cards worked together', () => {
  it('share one decision on the frame they both changed', async () => {
    const home = await board.addFrame('Home')
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    stub.says(async (turn) => {
      if (turn.kickoff.includes('Warm up')) {
        await held
        return turn.since.length === 0 ? { calls: [createFrame('Warm')] } : { text: 'Warm.' }
      }
      return turn.since.length === 0
        ? { calls: [editFrame(home.id, '<h1>Home</h1>', '<h1>Shared</h1>')] }
        : { text: 'Both done.' }
    })
    const first = await board.queueCard('Warm up')
    await board.runOf(first, 'running')
    const [a, b] = [await board.queueCard('Change the title'), await board.queueCard('Change the title too')]
    release()
    const runA = await board.runOf(a, 'needs_review')
    const runB = await board.runOf(b, 'needs_review')
    expect(runA.agentRunId).toBe(runB.agentRunId)

    await decided(await board.decide(runA.id, 'revert'))
    expect((await board.run(runA.id)).run).toMatchObject({ state: 'done', outcome: 'reverted' })
    expect((await board.run(runB.id)).run).toMatchObject({ state: 'done', outcome: 'reverted' })
    expect((await board.frame(home.id))?.html).toBe(home.html)
  })
})

describe('who may read, decide and answer', () => {
  it('lets viewers read, editors act, and tells a stranger nothing', async () => {
    const { run, home } = await reviewed()
    const viewer = await new Client(server).signUp('review-viewer@test.dev', 'Viewer')
    const stranger = await new Client(server).signUp('review-stranger@test.dev', 'Stranger')
    const guest = new Client(server)
    const paths = [`/api/runs/${run.id}/decision`, `/api/runs/${run.id}/frames/${home.id}/decision`]

    /* nobody but the owner sees the canvas yet: the run reads as one that does not exist */
    const unknown = await stranger.get('/api/runs/run_nope/frames')
    const hidden = await stranger.get(`/api/runs/${run.id}/frames`)
    expect([hidden.status, await hidden.text()]).toEqual([unknown.status, await unknown.text()])
    expect(hidden.status).toBe(404)
    for (const path of paths) expect((await stranger.post(path, { decision: 'revert' })).status).toBe(404)
    expect((await stranger.post(`/api/runs/${run.id}/answer`, { text: 'Hi' })).status).toBe(404)

    for (const linkAccess of ['view', 'comment']) {
      expect((await owner.patch(`/api/canvases/${board.canvasId}`, { linkAccess })).status).toBe(200)
      expect((await viewer.get(`/api/runs/${run.id}/frames`)).status).toBe(200)
      for (const path of paths) expect((await viewer.post(path, { decision: 'revert' })).status).toBe(403)
      expect((await viewer.post(`/api/runs/${run.id}/answer`, { text: 'Hi' })).status).toBe(403)
      /* signed out, the link shows the canvas but none of this */
      expect((await guest.get(`/api/runs/${run.id}/frames`)).status).toBe(401)
      for (const path of paths) expect((await guest.post(path, { decision: 'revert' })).status).toBe(401)
    }
    expect((await board.run(run.id)).run.state).toBe('needs_review')
  })
})
