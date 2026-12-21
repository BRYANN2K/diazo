import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentTurnRequest } from '../server/agentModel.ts'
import type { AgentTask, ServerMessage } from '../shared/types.ts'
import { parseCardRoute, routeAllows, type CardRouteChoice } from '../shared/cardRoute.ts'

/**
 * Who takes a card (docs/runs.md): a card left for an outside agent is never
 * the resident's, not when it is queued, handed back, retried or reloaded
 * after a restart, and only the agent it names may claim it. Of a route
 * change and a claim that race, one wins and the card is worked once. An
 * outside card spends no resident task; giving it back to anyone does.
 */

const mocks = vi.hoisted(() => ({ pickModel: vi.fn(), consume: vi.fn(), giveBack: vi.fn() }))

vi.mock('../server/db/persist.ts', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return Object.fromEntries(
    Object.entries(actual).map(([key, value]) => [key, typeof value === 'function' ? async () => undefined : value]),
  )
})
/* the lint gate would ask the model for a turn it does not have */
vi.mock('../server/lint.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../server/lint.ts')>()),
  lintAndStore: async () => undefined,
}))
vi.mock('../server/agentModel.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../server/agentModel.ts')>()),
  pickModel: mocks.pickModel,
}))
vi.mock('../server/allowance.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../server/allowance.ts')>()),
  consumeResidentTask: mocks.consume,
  giveBackResidentTask: mocks.giveBack,
}))

const actions = await import('../server/actions.ts')
const runs = await import('../server/runs.ts')
const externalRuns = await import('../server/externalRuns.ts')
const { changeCardRoute } = await import('../server/cardRouting.ts')
const { agentRunDeps } = await import('../server/agentRuns.ts')
const { queueDeps } = await import('../server/runQueue.ts')
const { store } = await import('../server/store.ts')
const { agentRunner } = await import('../server/residentRunner.ts')
await import('../server/resident.ts')
const { DEFAULT_ROLE_ID, roleName } = await import('../shared/agents.ts')

const DIAZO = roleName(DEFAULT_ROLE_ID)
const ANN = { id: 'ann', name: 'Ann' }
const METERED = { ok: true, byoModel: false, used: 1, limit: 3 }
const take = queueDeps.take
let canvasId = ''
let frameId = ''
let worked: string[] = []

beforeEach(() => {
  runs._resetRuns()
  externalRuns._resetExternalRuns()
  const ignore = (_canvasId: string, _msg: ServerMessage) => {}
  actions.wire(ignore, () => {})
  runs.wireRuns(ignore)
  runs.runDeps.saveRun = async () => {}
  runs.runDeps.saveEvent = async () => {}
  agentRunDeps.insert = async () => {}
  queueDeps.take = take
  worked = []
  mocks.consume.mockReset().mockResolvedValue(METERED)
  mocks.giveBack.mockReset().mockResolvedValue(undefined)
  mocks.pickModel.mockReset().mockResolvedValue(designer())
  canvasId = store.createCanvas('routes', 'ann').id
  frameId = actions.createFrame(
    canvasId,
    { name: 'Hero', html: '<!doctype html><html><body><h1>Hello</h1></body></html>' },
    { name: 'Ann', kind: 'user', color: '#000' },
  )!.id
})

const said = (text: string) => ({ content: [{ type: 'text', text }], stop_reason: 'end_turn' })

/** A model that edits one frame and is done. Each brief it starts on is the
 *  resident at work. */
function designer(before: Promise<void> = Promise.resolve()) {
  let turn = 0
  return {
    provider: 'anthropic-key',
    label: 'scripted',
    userId: 'ann',
    vision: false,
    run: async (req: AgentTurnRequest) => {
      await before
      if (turn++ % 2) return { content: [{ type: 'text', text: 'Done.' }], stop_reason: 'end_turn' }
      worked.push(JSON.stringify(req.messages))
      const input = { frame_id: frameId, find: 'Hello', replace: 'Hello there' }
      return { content: [{ type: 'tool_use', id: 'tu_1', name: 'edit_frame_html', input }], stop_reason: 'tool_use' }
    },
  }
}

const queue = (title: string, waiting: { route?: { to: 'outside'; agent?: string }; heldTask?: string } = {}) =>
  actions.addQueuedCard(canvasId, title, 'Ann', undefined, [], 'ann', undefined, undefined, undefined, waiting)!
const stateOf = (card: AgentTask) => runs.runForTask(card.id)?.state
const agent = (name: string) => ({ ...actions.resolveActor({ name, kind: 'agent' as const }), owner: 'Ann' })
const claim = (card: AgentTask, name: string) =>
  actions.claimCard(canvasId, runs.runForTask(card.id)!.id, agent(name), 'ann')
const route = (card: AgentTask, choice: CardRouteChoice) => changeCardRoute(canvasId, card.id, choice, ANN)

/** Everything the resident was asked to do so far has run. */
async function rested() {
  for (let i = 0; i < 3; i++) {
    await new Promise((resolve) => setTimeout(resolve, 5))
    await agentRunner.idle()
  }
}

describe('a route as it is asked for', () => {
  it.each([
    [{ to: 'any' }, { to: 'any' }],
    [{ to: 'outside' }, { to: 'outside' }],
    [
      { to: 'outside', agent: '  Codex ' },
      { to: 'outside', agent: 'Codex' },
    ],
    [{ to: 'outside', agent: '' }, { to: 'outside' }],
    [{ to: 'any', agent: 'Codex' }, undefined],
    [{ to: 'outside', agent: 7 }, undefined],
    [{ to: 'outside', agent: DIAZO }, undefined],
    [{ to: 'outside', agent: 'x'.repeat(81) }, undefined],
    [{ to: 'inside' }, undefined],
    ['outside', undefined],
    [undefined, undefined],
  ])('%j reads as %j', (asked, read) => {
    expect(parseCardRoute(asked)).toEqual(read)
  })

  it('allows the agent it names, whatever its case, and anyone when it names none', () => {
    expect(routeAllows({ to: 'outside', agent: 'Codex' }, 'codex ')).toBe(true)
    expect(routeAllows({ to: 'outside', agent: 'Codex' }, 'Cursor')).toBe(false)
    expect(routeAllows({ to: 'outside' }, 'Cursor')).toBe(true)
    expect(routeAllows(undefined, 'Cursor')).toBe(true)
  })
})

describe('the resident and an outside card', () => {
  it('works the card for anyone and leaves the outside one in the queue', async () => {
    const left = queue('For Codex', { route: { to: 'outside', agent: 'Codex' } })
    const mine = queue('For anyone')
    await rested()
    expect(stateOf(mine)).toBe('needs_review')
    expect(stateOf(left)).toBe('queued')
    expect(runs.runForTask(left.id)?.route).toEqual({ to: 'outside', agent: 'Codex' })
    expect(worked.join()).toContain('For anyone')
    expect(worked.join()).not.toContain('For Codex')
  })

  it('leaves it after a failure and a retry, and after its agent went silent', async () => {
    const card = queue('Pricing page', { route: { to: 'outside' } })
    actions.stopCard(canvasId, card.id, 'Ann')
    actions.retryCard(canvasId, card.id, 'Ann')
    await rested()
    expect(stateOf(card)).toBe('queued')

    expect(claim(card, 'Codex')).not.toHaveProperty('error')
    externalRuns.hydrateClaims([])
    const run = runs.runForTask(card.id)!
    actions.resumeLostRun(run.id, 'The process stopped')
    await rested()
    expect(runs.getRun(run.id)).toMatchObject({ state: 'queued', attempt: 3, route: { to: 'outside' } })
    expect(worked).toEqual([])
  })

  it('leaves it after a restart reloaded the board', async () => {
    const card = queue('Pricing page', { route: { to: 'outside' } })
    const reloaded = structuredClone(card)
    const empty = { activity: new Map(), decisions: new Map(), proposals: new Map() }
    actions.hydrateLogs({
      ...empty,
      tasks: new Map([[canvasId, [reloaded]]]),
      feedback: new Map(),
      comments: new Map(),
    })
    expect(actions.pendingWorkAgents(canvasId)).toEqual([])
    expect(actions.nextWork(canvasId, DIAZO)).toBeUndefined()
    expect(actions.takeQueuedCardsFor(canvasId, DIAZO)).toEqual([])
    const { onFeedback } = await import('../server/resident.ts')
    onFeedback(canvasId)
    await rested()
    expect(worked).toEqual([])
  })
})

describe('outside agents and a named card', () => {
  it('shows it first to the agent it names and refuses it to the others', () => {
    const first = queue('Left for anyone outside', { route: { to: 'outside' } })
    const named = queue('Left for Codex', { route: { to: 'outside', agent: 'Codex' } })
    const titles = (name?: string) => actions.queuedCards(canvasId, name).map(({ card }) => card.status)
    expect(titles('Codex')).toEqual([named.status, first.status])
    expect(titles('Cursor')).toEqual([first.status, named.status])
    expect(titles()).toEqual([first.status, named.status])

    expect(claim(named, 'Cursor')).toEqual({ error: expect.stringContaining('left for Codex') })
    expect(stateOf(named)).toBe('queued')
    expect(claim(named, 'codex')).toMatchObject({ run: { state: 'running', agent: 'codex' } })
    expect(claim(first, 'Cursor')).toMatchObject({ run: { state: 'running' } })
  })

  it('shows no effort while an outside agent works it, and the asked one once it is back', () => {
    const card = actions.addQueuedCard(
      canvasId,
      'Hero',
      'Ann',
      undefined,
      [],
      'ann',
      undefined,
      {
        provider: 'chatgpt',
        effort: 'high',
      },
      undefined,
      { route: { to: 'outside' } },
    )!
    expect(runs.runForTask(card.id)?.effort).toBe('high')
    claim(card, 'Codex')
    expect(runs.runForTask(card.id)?.effort).toBeUndefined()
  })
})

describe('a route change and a claim that race', () => {
  it('the resident lets go of a card routed outside while it took its lease', async () => {
    const card = queue('Pricing page')
    const runId = runs.runForTask(card.id)!.id
    let routed: Awaited<ReturnType<typeof route>> | undefined
    queueDeps.take = async () => {
      routed = await route(card, { to: 'outside' })
      return true
    }
    await rested()
    expect(routed?.status).toBe(200)
    expect(stateOf(card)).toBe('queued')
    expect(worked).toEqual([])
    expect(agentRunner.heldRuns()).not.toContain(runId)
    expect(claim(card, 'Codex')).not.toHaveProperty('error')
  })

  it('tells the person when the resident already took it', async () => {
    const card = queue('Pricing page')
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    mocks.pickModel.mockResolvedValue(designer(held))
    await vi.waitFor(() => expect(stateOf(card)).toBe('running'))
    expect(await route(card, { to: 'outside' })).toEqual({
      status: 409,
      body: { error: `${DIAZO} already took this card.` },
    })
    expect(claim(card, 'Codex')).toHaveProperty('error')
    release()
    await rested()
    expect(stateOf(card)).toBe('needs_review')
  })

  it('an outside claim beats a change to anyone still being metered, and its task is given back', async () => {
    const card = queue('Pricing page', { route: { to: 'outside' } })
    mocks.consume.mockImplementation(async () => {
      expect(claim(card, 'Codex')).not.toHaveProperty('error')
      return METERED
    })
    expect(await route(card, { to: 'any' })).toMatchObject({ status: 409 })
    expect(mocks.giveBack.mock.calls).toEqual([['ann']])
    await rested()
    expect(runs.runForTask(card.id)).toMatchObject({ state: 'running', agent: 'Codex' })
    expect(worked).toEqual([])
  })

  it('two people giving it back at once spend one task, and it is worked once', async () => {
    const card = queue('Pricing page', { route: { to: 'outside' } })
    const answers = await Promise.all([route(card, { to: 'any' }), route(card, { to: 'any' })])
    expect(answers.map((a) => a.status)).toEqual([200, 200])
    expect(mocks.consume).toHaveBeenCalledTimes(2)
    expect(mocks.giveBack).toHaveBeenCalledTimes(1)
    await rested()
    expect(stateOf(card)).toBe('needs_review')
    expect(worked).toHaveLength(1)
  })
})

describe('what a route costs', () => {
  it('gives the waiting card its task back when it is left outside, and spends one on the way in', async () => {
    mocks.pickModel.mockResolvedValue(undefined) /* nothing to run on: the card waits */
    const card = queue('Pricing page', { heldTask: 'ann' })
    expect(await route(card, { to: 'outside' })).toMatchObject({ status: 200, body: { route: { to: 'outside' } } })
    expect(mocks.giveBack.mock.calls).toEqual([['ann']])
    expect(mocks.consume).not.toHaveBeenCalled()
    expect(card.heldTask).toBeUndefined()

    /* another name, and the same route again: nothing to meter */
    expect(await route(card, { to: 'outside', agent: 'Codex' })).toMatchObject({ status: 200 })
    expect(await route(card, { to: 'outside', agent: 'codex' })).toMatchObject({ status: 200 })
    expect(mocks.giveBack).toHaveBeenCalledTimes(1)

    expect(await route(card, { to: 'any' })).toMatchObject({ status: 200 })
    expect(mocks.consume.mock.calls).toEqual([['ann']])
    expect(card).toMatchObject({ heldTask: 'ann' })
    expect(card.route).toBeUndefined()
  })

  it('stays outside when the person has no task left', async () => {
    const card = queue('Pricing page', { route: { to: 'outside' } })
    mocks.consume.mockResolvedValue({ ok: false, byoModel: false, used: 3, limit: 3 })
    expect(await route(card, { to: 'any' })).toEqual({
      status: 403,
      body: { error: 'resident_limit', used: 3, limit: 3 },
    })
    expect(card.route).toEqual({ to: 'outside' })
  })

  it('gives nothing back for a person on their own model, nor once the resident started', async () => {
    mocks.consume.mockResolvedValue({ ...METERED, byoModel: true })
    const card = queue('Pricing page', { route: { to: 'outside' } })
    await route(card, { to: 'any' })
    expect(card.heldTask).toBeUndefined()
    const paid = queue('Hero', { heldTask: 'ann' })
    await rested()
    expect(stateOf(paid)).toBe('needs_review')
    expect(paid.heldTask).toBeUndefined()
    expect(mocks.giveBack).not.toHaveBeenCalled()
  })

  it('an answered card goes on at its effort, on the task it already spent', async () => {
    const effort = 'high'
    const work = designer()
    mocks.pickModel.mockResolvedValue({ ...work, effort, run: async () => said('Which page?') })
    const card = queue('test', { heldTask: 'ann' })
    await rested()
    expect(runs.runForTask(card.id)).toMatchObject({ state: 'needs_input', effort })
    expect(card.heldTask).toBeUndefined()
    expect(await route(card, { to: 'outside' })).toMatchObject({ status: 409 })

    mocks.pickModel.mockResolvedValue({ ...work, effort })
    const { id } = runs.runForTask(card.id)!
    actions.answerRun(id, { text: 'The pricing page' }, { name: 'Ann', userId: 'ann' })
    expect(runs.getRun(id)).toMatchObject({ state: 'queued', effort })
    await rested()
    expect(runs.getRun(id)).toMatchObject({ state: 'needs_review', attempt: 1, effort })
    expect(worked).toHaveLength(1)
    expect(card.heldTask).toBeUndefined()
    expect(mocks.consume).not.toHaveBeenCalled()
    expect(mocks.giveBack).not.toHaveBeenCalled()
  })

  it('refuses a card that is over or not there', async () => {
    const card = queue('Pricing page', { route: { to: 'outside' } })
    actions.stopCard(canvasId, card.id, 'Ann')
    expect(await route(card, { to: 'any' })).toMatchObject({ status: 409 })
    expect(await changeCardRoute(canvasId, 'nope', { to: 'any' }, ANN)).toMatchObject({ status: 404 })
    expect(mocks.consume).not.toHaveBeenCalled()
  })
})
