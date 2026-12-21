import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ServerMessage } from '../shared/types.ts'
import type { LeaseRow } from '../server/runQueue.ts'

/**
 * An outside agent's claim on a card (docs/runs.md, Outside agents) is kept on
 * its run's row: claimed_by, the agent's user and a lease its tool calls push
 * on. After a restart it is read back, so the card stays with the agent, and
 * it is still released CLAIM_IDLE_MS after the agent's last call.
 */

const mocks = vi.hoisted(() => ({ pickModel: vi.fn() }))

vi.mock('../server/db/persist.ts', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return Object.fromEntries(
    Object.entries(actual).map(([key, value]) => [key, typeof value === 'function' ? async () => undefined : value]),
  )
})
vi.mock('../server/agentModel.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../server/agentModel.ts')>()),
  pickModel: mocks.pickModel,
}))

const actions = await import('../server/actions.ts')
const runs = await import('../server/runs.ts')
const externalRuns = await import('../server/externalRuns.ts')
const { queueDeps, claimHolder } = await import('../server/runQueue.ts')
const { store } = await import('../server/store.ts')
const { agentRunner } = await import('../server/residentRunner.ts')

const AGENT = 'Claude Code'
const T0 = Date.UTC(2026, 11, 21, 9, 0, 0)

/** The claim columns of the rows, as the database would hold them. */
let rows = new Map<string, LeaseRow>()
let canvasId = ''

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(T0)
  runs._resetRuns()
  externalRuns._resetExternalRuns()
  const ignore = (_canvasId: string, _msg: ServerMessage) => {}
  actions.wire(ignore, () => {})
  runs.wireRuns(ignore)
  runs.runDeps.saveRun = async () => {}
  runs.runDeps.saveEvent = async () => {}
  mocks.pickModel.mockResolvedValue(undefined) /* the resident never takes the card */
  rows = new Map()
  queueDeps.setClaim = async (runId, agent, holder, until) => {
    const run = runs.getRun(runId)!
    rows.set(runId, {
      id: runId,
      canvasId: run.canvasId,
      kind: run.kind,
      agent: run.agent,
      state: 'running',
      attempt: run.attempt,
      createdAt: run.createdAt,
      startedAt: run.startedAt ?? null,
      leaseUntil: until,
      leaseOwner: holder,
      claimedBy: agent,
      taskId: run.taskId ?? null,
      chatMessageId: null,
    })
  }
  queueDeps.renewClaim = async (runId, agent, until) => {
    const row = rows.get(runId)
    if (row?.claimedBy === agent) row.leaseUntil = until
  }
  queueDeps.clearClaim = async (runId, agent) => {
    if (rows.get(runId)?.claimedBy === agent) rows.delete(runId)
  }
  canvasId = store.createCanvas('claims', 'ann').id
})

afterEach(async () => {
  vi.useRealTimers()
  await agentRunner.idle()
})

const flush = async () => {
  await runs.flushRuns()
  await new Promise((resolve) => setImmediate(resolve))
}

describe('a claimed card across a restart (AC-7)', () => {
  it('is written on its row, read back at boot, and still released after CLAIM_IDLE_MS of silence', async () => {
    const card = actions.addQueuedCard(canvasId, 'Design a pricing page', 'Ann', undefined, [], 'ann')!
    await agentRunner.idle()
    const actor = { ...actions.resolveActor({ name: AGENT, kind: 'agent' }), owner: 'Ann' }
    const claimed = actions.claimCard(canvasId, runs.runForTask(card.id)!.id, actor, 'ann')
    if ('error' in claimed) throw new Error(claimed.error)
    const runId = claimed.run.id
    await flush()
    expect(rows.get(runId)).toMatchObject({
      claimedBy: AGENT,
      leaseOwner: claimHolder('ann'),
      leaseUntil: T0 + externalRuns.CLAIM_IDLE_MS,
    })

    /* its calls push the lease on, spaced out */
    vi.setSystemTime(T0 + 10_000)
    externalRuns.seen(canvasId, AGENT)
    await flush()
    expect(rows.get(runId)?.leaseUntil).toBe(T0 + externalRuns.CLAIM_IDLE_MS)
    const lastCall = T0 + externalRuns.CLAIM_SAVE_MS + 15_000
    vi.setSystemTime(lastCall)
    externalRuns.seen(canvasId, AGENT)
    await flush()
    expect(rows.get(runId)?.leaseUntil).toBe(lastCall + externalRuns.CLAIM_IDLE_MS)

    /* a restart: the registry and the live claims are gone; boot reads the
       runs, then the claims, back */
    const saved = { ...runs.getRun(runId)! }
    runs._resetRuns()
    externalRuns._resetExternalRuns()
    runs.runDeps.loadActionable = async () => [{ run: saved, seq: 3 }]
    await runs.hydrateRuns()
    expect(runs.getRun(runId)?.state).toBe('running') /* not failed as interrupted */
    externalRuns.hydrateClaims([...rows.values()])
    expect(externalRuns.claimOf(canvasId, AGENT)?.id).toBe(runId)
    expect(externalRuns.holderOf(runId)).toEqual({ agent: AGENT, ownerId: 'ann' })

    /* the grace still counts from the agent's last call before the restart */
    expect(externalRuns.idleClaims(lastCall + externalRuns.CLAIM_IDLE_MS - 1)).toEqual([])
    expect(externalRuns.idleClaims(lastCall + externalRuns.CLAIM_IDLE_MS)).toEqual([{ canvasId, agent: AGENT }])
    vi.setSystemTime(lastCall + externalRuns.CLAIM_IDLE_MS)
    actions.endAgentTasks(canvasId, AGENT)
    expect(runs.getRun(runId)).toMatchObject({ state: 'queued', attempt: 2 })
    await flush()
    expect(rows.has(runId)).toBe(false)
    expect(externalRuns.takeNotes(canvasId, AGENT).join('\n')).toContain('CARD RELEASED')
  })

  it('an agent that comes back after the restart keeps its card and finishes it', async () => {
    const card = actions.addQueuedCard(canvasId, 'Add a footer', 'Ann', undefined, [], 'ann')!
    await agentRunner.idle()
    const actor = { ...actions.resolveActor({ name: AGENT, kind: 'agent' }), owner: 'Ann' }
    const claimed = actions.claimCard(canvasId, runs.runForTask(card.id)!.id, actor, 'ann')
    if ('error' in claimed) throw new Error(claimed.error)
    await flush()
    externalRuns._resetExternalRuns()
    externalRuns.hydrateClaims([...rows.values()])

    vi.setSystemTime(T0 + externalRuns.CLAIM_IDLE_MS - 1_000)
    externalRuns.seen(canvasId, AGENT) /* back just in time */
    expect(externalRuns.idleClaims(T0 + externalRuns.CLAIM_IDLE_MS + 1_000)).toEqual([])
    const done = actions.finishClaimedCard(canvasId, claimed.run.id, actor, 'ann', 'done', 'Footer added.')
    expect('error' in done).toBe(false)
    expect(runs.getRun(claimed.run.id)?.state).toBe('done')
    await flush()
    expect(rows.has(claimed.run.id)).toBe(false)
  })
})
