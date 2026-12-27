import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Actor, FrameVersion } from '../shared/types.ts'
import { ROOM_REVIEWS_MAX, type Run, type RunKind } from '../shared/runs.ts'

/**
 * Which frames a run answers for, and what a decision on them does
 * (server/runFrames.ts, server/runReview.ts): one execution over several
 * runs, one run over several executions, edits by others in between, and the
 * kinds of run nobody reviews. The versions are kept in memory; the same path
 * over the database is tests/runReviewHttp.test.ts.
 */

const filed: FrameVersion[] = []
vi.mock('../server/db/persist.ts', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return {
    ...Object.fromEntries(
      Object.entries(actual).map(([key, value]) => [key, typeof value === 'function' ? async () => undefined : value]),
    ),
    saveFrameVersion: (version: FrameVersion) => void filed.push(version),
    listFrameVersions: async (frameId: string) => filed.filter((v) => v.frameId === frameId),
    getFrameVersion: async (frameId: string, id: string) => filed.find((v) => v.frameId === frameId && v.id === id),
    listRunActivity: async () => [],
    listRunFrameIds: async (runId: string) => filed.filter((v) => v.runId === runId),
  }
})
vi.mock('../server/resident.ts', () => ({ onFeedback: () => {}, onCardStopped: () => {} }))
vi.mock('../server/distill.ts', () => ({ onDecision: () => {} }))

const actions = await import('../server/actions.ts')
const componentActions = await import('../server/componentActions.ts')
const externalRuns = await import('../server/externalRuns.ts')
const runs = await import('../server/runs.ts')
const runFrames = await import('../server/runFrames.ts')
const runLifecycle = await import('../server/runLifecycle.ts')
const { decide, reviewFrames, rollBackExecution, refusalOf } = await import('../server/runReview.ts')
const { replayDeps } = await import('../server/runReplay.ts')
const { store } = await import('../server/store.ts')

const ann: Actor = { name: 'Ann', kind: 'user', color: '#000' }
const by = { userId: 'ann', name: 'Ann' }
const agent = (runId?: string): Actor => ({ name: 'Diazo', kind: 'agent', color: '#111', ...(runId ? { runId } : {}) })
const page = (title: string) => `<!doctype html><html><body><h1>${title}</h1></body></html>`

let canvasId = ''

beforeEach(() => {
  filed.length = 0
  runs._resetRuns()
  runFrames._resetRunFrames()
  externalRuns._resetExternalRuns()
  vi.spyOn(replayDeps, 'run').mockResolvedValue(undefined)
  canvasId = store.createCanvas('review', 'ann').id
})
afterEach(() => vi.restoreAllMocks())

const addFrame = (name = 'Home', html = page(name)) => actions.createFrame(canvasId, { name, html }, ann)!
const html = (frameId: string) => store.getFrame(frameId)?.html
const stateOf = (run: Run) => runs.getRun(run.id)?.state

let cards = 0

/** A card's run at work. The title is its own: a card queued twice is one card. */
function cardRun(kind: RunKind = 'task') {
  const card = actions.addQueuedCard(canvasId, `Card ${++cards}`, 'Ann', undefined, [], 'ann')!
  const run = runs.runForTask(card.id)!
  runs.updateRun(run.id, { kind })
  runs.moveRun(run.id, 'running')
  return { run, card, finish: () => runLifecycle.cardDone(canvasId, card) }
}

describe('what a run answers for', () => {
  it('files the state before its first write, even a small edit or an empty frame', async () => {
    const home = addFrame()
    const blank = addFrame('Blank', '')
    const { run, finish } = cardRun()
    runFrames.openExecution('e1', [run.id])
    actions.updateFrame(home.id, { html: page('Home!') }, agent('e1'))
    actions.updateFrame(home.id, { html: page('Home!!') }, agent('e1'))
    actions.updateFrame(blank.id, { html: page('Filled') }, agent('e1'))
    finish()
    expect(stateOf(run)).toBe('needs_review')
    expect((await reviewFrames(run.id)).map((f) => [f.name, f.change, f.editedSince])).toEqual([
      ['Home', 'changed', false],
      ['Blank', 'changed', false],
    ])
    await decide(run, { decision: 'revert', by, actor: ann })
    expect([html(home.id), html(blank.id)]).toEqual([page('Home'), ''])
  })

  it('files that state even when its first write follows its own agent’s tweak of a moment ago', async () => {
    const home = addFrame()
    actions.updateFrame(home.id, { html: page('Tweaked') }, agent())
    const { run, finish } = cardRun()
    runFrames.openExecution('e1', [run.id])
    actions.updateFrame(home.id, { html: page('Tweaked again') }, agent('e1'))
    finish()
    await decide(run, { decision: 'revert', by, actor: ann })
    expect(html(home.id)).toBe(page('Tweaked'))
  })

  it('counts a resize, and sees a person’s resize since as an edit', async () => {
    const home = addFrame()
    const { width, height } = home
    const { run, finish } = cardRun()
    runFrames.openExecution('e1', [run.id])
    actions.updateFrame(home.id, { width: 1440, height: 900 }, agent('e1'))
    actions.updateFrame(home.id, { x: 900, name: 'Home page' }, agent('e1'))
    finish()
    actions.updateFrame(home.id, { width: 1200 }, ann)
    const refused = await decide(run, { decision: 'revert', by, actor: ann }).catch(refusalOf)
    expect(refused).toMatchObject({ status: 409, body: { conflicts: [{ frameId: home.id, name: 'Home page' }] } })
    await decide(run, { decision: 'revert', force: true, by, actor: ann })
    /* the design goes back; where it sits and what it is called stay */
    expect(store.getFrame(home.id)).toMatchObject({ width, height, x: 900, name: 'Home page' })
  })

  it('tells the room each frame as it starts and stops waiting, and a client that joins what is left', async () => {
    const told: unknown[] = []
    runFrames.wireRunFrames((room, msg) => {
      if (room === canvasId && msg.type === 'run:frame') told.push([msg.runId, msg.frameId, msg.change])
    })
    const home = addFrame()
    const { run, finish } = cardRun()
    runFrames.openExecution('e1', [run.id])
    actions.updateFrame(home.id, { html: page('Home!') }, agent('e1'))
    actions.updateFrame(home.id, { html: page('Home!!') }, agent('e1'))
    const made = actions.createFrame(canvasId, { name: 'Draft', html: page('Draft') }, agent('e1'))!
    expect(told.splice(0)).toEqual([
      [run.id, home.id, 'changed'],
      [run.id, made.id, 'created'],
    ])
    expect(runFrames.pendingFrames(canvasId)).toEqual({ [run.id]: { [home.id]: 'changed', [made.id]: 'created' } })
    expect(runFrames.pendingFrames('another-canvas')).toEqual({})
    finish()
    await decide(run, { decision: 'keep', frameId: home.id, by, actor: ann })
    expect(told.splice(0)).toEqual([[run.id, home.id, null]])
    expect(runFrames.pendingFrames(canvasId)).toEqual({ [run.id]: { [made.id]: 'created' } })
    await decide(run, { decision: 'revert', by, actor: ann })
    expect(told).toEqual([[run.id, made.id, null]])
    expect(runFrames.pendingFrames(canvasId)).toEqual({})
    runFrames.wireRunFrames(() => {})
  })

  it('moving or renaming a frame leaves nothing to review', () => {
    const home = addFrame()
    const { run, finish } = cardRun()
    runFrames.openExecution('e1', [run.id])
    actions.updateFrame(home.id, { x: 900, name: 'Home page' }, agent('e1'))
    finish()
    expect(stateOf(run)).toBe('done')
  })

  it('a frame it made and deleted itself is not one', () => {
    const { run, finish } = cardRun()
    runFrames.openExecution('e1', [run.id])
    const draft = actions.createFrame(canvasId, { name: 'Draft', html: page('Draft') }, agent('e1'))!
    actions.deleteFrame(draft.id, agent('e1'))
    finish()
    expect(stateOf(run)).toBe('done')
  })

  it('goes back to before its first stage, and names an edit made between two stages', async () => {
    const home = addFrame()
    const { run, finish } = cardRun()
    runFrames.openExecution('e1', [run.id])
    actions.updateFrame(home.id, { html: page('Stage one') }, agent('e1'))
    runFrames.closeExecution('e1')
    runs.moveRun(run.id, 'queued', { reason: 'Handed to UX' })
    actions.updateFrame(home.id, { html: page('By hand') }, ann)
    runs.moveRun(run.id, 'running')
    runFrames.openExecution('e2', [run.id])
    actions.updateFrame(home.id, { html: page('Stage two') }, agent('e2'))
    finish()
    const [frame] = await reviewFrames(run.id)
    expect(frame).toMatchObject({ change: 'changed', editedSince: true })
    await decide(run, { decision: 'revert', force: true, by, actor: ann })
    expect(html(home.id)).toBe(page('Home'))
  })

  it.each(['external', 'review', 'duel', 'automation'] as const)('a %s run ends done as before', async (kind) => {
    const home = addFrame()
    const { run, finish } = cardRun(kind)
    runFrames.openExecution('e1', [run.id])
    actions.updateFrame(home.id, { html: page('Changed') }, agent('e1'))
    finish()
    expect(stateOf(run)).toBe('done')
    expect(await reviewFrames(run.id)).toEqual([])
  })

  it('a component changed in its main frame is reviewed there, not in the frames that use it', async () => {
    const main = addFrame('Main', page('Main').replace('</body>', '<div data-doop-id="card01"><p>Old</p></div></body>'))
    await componentActions.createComponentFromElement(
      canvasId,
      { name: 'Card', frameId: main.id, element: 'card01' },
      ann,
    )
    const user = addFrame('User', page('User').replace('</body>', '<doop-use component="Card"></doop-use></body>'))
    expect(html(user.id)).toContain('Old')
    const { run, finish } = cardRun()
    runFrames.openExecution('e1', [run.id])
    actions.updateFrame(main.id, { html: html(main.id)!.replace('Old', 'New') }, agent('e1'))
    expect(html(user.id)).toContain('New')
    finish()
    expect((await reviewFrames(run.id)).map((f) => f.name)).toEqual(['Main'])
    await decide(run, { decision: 'revert', by, actor: ann })
    expect([html(main.id), html(user.id)].map((text) => text?.includes('Old'))).toEqual([true, true])
  })
})

describe('one execution over several runs', () => {
  it('decides for all of them, except one whose later stage wrote the frame again', async () => {
    const home = addFrame()
    const [a, b, c] = [cardRun(), cardRun(), cardRun()]
    runFrames.openExecution('e1', [a.run.id, b.run.id, c.run.id])
    actions.updateFrame(home.id, { html: page('Shared') }, agent('e1'))
    a.finish()
    b.finish()
    runFrames.openExecution('e2', [c.run.id])
    actions.updateFrame(home.id, { html: page('Shared, then polished') }, agent('e2'))
    c.finish()
    await decide(a.run, { decision: 'keep', by, actor: ann })
    expect([a, b, c].map(({ run }) => stateOf(run))).toEqual(['done', 'done', 'needs_review'])
    expect(runs.getRun(b.run.id)?.outcome).toBe('kept')
  })

  it('asks again about a frame it writes after the decision', async () => {
    const home = addFrame()
    const [a, b] = [cardRun(), cardRun()]
    runFrames.openExecution('e1', [a.run.id, b.run.id])
    actions.updateFrame(home.id, { html: page('First') }, agent('e1'))
    a.finish()
    await decide(a.run, { decision: 'keep', by, actor: ann })
    actions.updateFrame(home.id, { html: page('Second') }, agent('e1'))
    b.finish()
    expect(await reviewFrames(b.run.id)).toMatchObject([{ decision: 'pending' }])
    await decide(b.run, { decision: 'revert', by, actor: ann })
    /* what was kept stays: only what came after it goes */
    expect(html(home.id)).toBe(page('First'))
  })
})

describe('the rollback of a whole execution', () => {
  it('settles the review that waited on its frames', async () => {
    const home = addFrame()
    const { run, finish } = cardRun()
    runFrames.openExecution('e1', [run.id])
    actions.updateFrame(home.id, { html: page('Changed') }, agent('e1'))
    finish()
    const result = await rollBackExecution(canvasId, 'e1', { by, actor: ann })
    expect(result?.restored).toHaveLength(1)
    expect(runs.getRun(run.id)).toMatchObject({ state: 'done', outcome: 'reverted' })
  })
})

describe('an outside agent’s claim', () => {
  it('names its run on what that agent writes, not on what its namesake from another account does', async () => {
    const home = addFrame()
    const about = addFrame('About')
    const card = actions.addQueuedCard(canvasId, 'Redo it', 'Ann', undefined, [], 'ann')!
    const run = runs.runForTask(card.id)!
    const codex = (account: string) =>
      externalRuns.actingFor(actions.resolveActor({ name: 'Codex', kind: 'agent' }), account)
    expect(actions.claimCard(canvasId, run.id, codex('ann'), 'ann')).not.toHaveProperty('error')
    actions.updateFrame(home.id, { html: page('By the claimer') }, codex('ann'))
    actions.updateFrame(about.id, { html: page('By the namesake') }, codex('eve'))
    expect(JSON.stringify(codex('ann'))).not.toContain('ann')
    actions.finishClaimedCard(canvasId, run.id, codex('ann'), 'ann', 'done', 'Done.')
    expect(stateOf(run)).toBe('needs_review')
    expect((await reviewFrames(run.id)).map((f) => f.name)).toEqual(['Home'])
  })
})

describe('what a room is told when it opens', () => {
  it('caps the reviews waiting, after the runs at work', () => {
    const open = (state: 'running' | 'needs_review', title: string) => {
      const run = runs.openRun({ canvasId, kind: 'task', agent: 'Diazo', owner: { name: 'Ann' }, title, running: true })
      if (state === 'needs_review') runs.moveRun(run.id, state)
    }
    open('running', 'the oldest, still at work')
    for (let i = 0; i < 80; i++) open('needs_review', `review ${i}`)
    const told = runs.roomRuns(canvasId)
    expect(told).toHaveLength(1 + ROOM_REVIEWS_MAX)
    expect(told.filter((run) => run.state === 'running')).toHaveLength(1)
    expect(runs.canvasRuns(canvasId, 200)).toHaveLength(81)
  })
})

describe('a run cut off right after it asked', () => {
  it.each(['card', 'ask'])('waits for the answer instead of asking again: a %s', (work) => {
    if (work === 'card') {
      const { run } = cardRun()
      runLifecycle.agentAsked([run.id], { type: 'question', payload: { id: 'q_1', text: 'Dark?' } })
      expect(actions.resumeLostRun(run.id, 'The process stopped.')).toBe(true)
      expect(runs.getRun(run.id)).toMatchObject({ state: 'needs_input', attempt: 1 })
      return
    }
    const ask = actions.postChatMessage(canvasId, { from: 'Ann', fromUserId: 'ann', text: 'Plan it', askAgent: true })!
    actions.takeChatAsksFor(canvasId, 'Diazo')
    const run = runs.runForChat(ask.id)!
    runLifecycle.agentAsked([run.id], { type: 'question', payload: { id: 'q_1', text: 'Dark?' } })
    expect(actions.resumeLostRun(run.id, 'The process stopped.')).toBe(true)
    expect(runs.getRun(run.id)).toMatchObject({ state: 'needs_input', attempt: 1 })
  })
})
