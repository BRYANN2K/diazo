import { and, asc, eq, gt, inArray, isNotNull, isNull, lte, notExists, or, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { db } from './db/index.ts'
import { runs as runsTable } from './db/schema.ts'

/**
 * The run queue's leases on the `runs` table (docs/runs.md, The queue).
 *
 * A lease is `lease_owner` + `lease_until`: who executes the run and until
 * when, renewed by a heartbeat while it runs. Every take is a compare-and-set
 * in one UPDATE, so two runners on one database never hold the same run. An
 * outside agent's claim (claim_card) is a lease too: `claimed_by` names the
 * agent, `lease_owner` its user (`mcp:<userId>`), and its tool calls push
 * `lease_until` on. The run registry (server/runs.ts) never writes these
 * columns: its upsert leaves them alone.
 */

/** What the queue reads of a run. */
export interface LeaseRow {
  id: string
  canvasId: string
  kind: string
  agent: string
  state: string
  attempt: number
  createdAt: number
  startedAt: number | null
  leaseUntil: number
  leaseOwner: string | null
  claimedBy: string | null
  taskId: string | null
  chatMessageId: string | null
}

const columns = {
  id: runsTable.id,
  canvasId: runsTable.canvasId,
  kind: runsTable.kind,
  agent: runsTable.agent,
  state: runsTable.state,
  attempt: runsTable.attempt,
  createdAt: runsTable.createdAt,
  startedAt: runsTable.startedAt,
  leaseUntil: runsTable.leaseUntil,
  leaseOwner: runsTable.leaseOwner,
  claimedBy: runsTable.claimedBy,
  taskId: runsTable.taskId,
  chatMessageId: runsTable.chatMessageId,
}

/** A claim's holder as `lease_owner` records it. */
export const claimHolder = (userId: string | undefined) => `mcp:${userId ?? ''}`

/** The user a claim's `lease_owner` names, if any. */
export function claimUser(leaseOwner: string | null): string | undefined {
  if (!leaseOwner?.startsWith('mcp:')) return undefined
  return leaseOwner.slice(4) || undefined
}

/* `db` is unset until initDb() runs: unit tests drive the queue without one,
   and every take then succeeds (one process, nothing to race) */
const hasDb = () => Boolean(db)

export const queueDeps = {
  /** Take one run's lease when it is free, expired or already ours, and no
   *  outside agent holds it. */
  take: async (runId: string, owner: string, until: number, now: number): Promise<boolean> => {
    if (!hasDb()) return true
    const taken = await db
      .update(runsTable)
      .set({ leaseOwner: owner, leaseUntil: until })
      .where(
        and(
          eq(runsTable.id, runId),
          isNull(runsTable.claimedBy),
          or(isNull(runsTable.leaseOwner), eq(runsTable.leaseOwner, owner), lte(runsTable.leaseUntil, now)),
        ),
      )
      .returning({ id: runsTable.id })
    return taken.length > 0
  },

  /** The oldest queued run of these kinds whose lease is free, taken: one
   *  run per call. The row is locked while it is read (SKIP LOCKED), and the
   *  update checks the lease again, so a second runner gets the next run,
   *  never the same one. With `onePerCanvas`, a canvas a runner already works
   *  on is passed over. */
  claimNext: async (
    owner: string,
    until: number,
    now: number,
    kinds: readonly string[],
    options: { onePerCanvas?: boolean } = {},
  ): Promise<LeaseRow | undefined> => {
    if (!hasDb() || kinds.length === 0) return undefined
    const other = alias(runsTable, 'other')
    const canvasFree = options.onePerCanvas
      ? notExists(
          db
            .select({ id: other.id })
            .from(other)
            .where(
              and(
                eq(other.canvasId, runsTable.canvasId),
                isNotNull(other.leaseOwner),
                isNull(other.claimedBy),
                gt(other.leaseUntil, now),
              ),
            ),
        )
      : undefined
    const next = db
      .select({ id: runsTable.id })
      .from(runsTable)
      .where(
        and(
          eq(runsTable.state, 'queued'),
          isNull(runsTable.claimedBy),
          /* a card left for an outside agent is no runner's */
          isNull(runsTable.route),
          lte(runsTable.leaseUntil, now),
          inArray(runsTable.kind, [...kinds]),
          canvasFree,
        ),
      )
      .orderBy(asc(runsTable.createdAt), asc(runsTable.id))
      .limit(1)
      .for('update', { skipLocked: true })
    const [row] = await db
      .update(runsTable)
      .set({ leaseOwner: owner, leaseUntil: until })
      .where(
        and(
          /* `=` keeps the pick a one-row InitPlan: under `IN` the planner may
             run it again per row and lease several runs at once */
          sql`${runsTable.id} = (${next})`,
          eq(runsTable.state, 'queued'),
          isNull(runsTable.claimedBy),
          isNull(runsTable.route),
          lte(runsTable.leaseUntil, now),
        ),
      )
      .returning(columns)
    return row
  },

  /** Push the leases this owner still holds on; returns the ids it still
   *  holds. A run that settled is nobody's to hold: a worker that missed the
   *  Stop of its run hears of it here. */
  renew: async (owner: string, runIds: readonly string[], until: number): Promise<string[]> => {
    if (!hasDb()) return [...runIds]
    if (runIds.length === 0) return []
    const rows = await db
      .update(runsTable)
      .set({ leaseUntil: until })
      .where(
        and(
          inArray(runsTable.id, [...runIds]),
          eq(runsTable.leaseOwner, owner),
          inArray(runsTable.state, ['queued', 'running']),
        ),
      )
      .returning({ id: runsTable.id })
    return rows.map((row) => row.id)
  },

  /** The run settled or left `running`: nobody holds it any more. */
  release: async (runId: string, owner: string): Promise<void> => {
    if (!hasDb()) return
    await db
      .update(runsTable)
      .set({ leaseOwner: null, leaseUntil: 0 })
      .where(and(eq(runsTable.id, runId), eq(runsTable.leaseOwner, owner)))
  },

  /** Give a run up mid-way (shutdown past the grace): the lease ends now, its
   *  owner stays named, and the next runner's sweep resumes it. */
  expire: async (runId: string, owner: string): Promise<void> => {
    if (!hasDb()) return
    await db
      .update(runsTable)
      .set({ leaseUntil: 0 })
      .where(and(eq(runsTable.id, runId), eq(runsTable.leaseOwner, owner)))
  },

  /** A worker is done with a run it holds (docs/runs.md, Modes). One that left
   *  `running` is free from `notBefore` on; one still `running` keeps its owner
   *  with a lease that is over, so the web process's sweep resumes it. */
  handBack: async (runId: string, owner: string, notBefore = 0): Promise<void> => {
    if (!hasDb()) return
    const running = sql`${runsTable.state} = 'running'`
    await db
      .update(runsTable)
      .set({
        leaseOwner: sql`case when ${running} then ${runsTable.leaseOwner} end`,
        leaseUntil: sql`case when ${running} then 0 else ${notBefore}::bigint end`,
      })
      .where(and(eq(runsTable.id, runId), eq(runsTable.leaseOwner, owner)))
  },

  /** The runs of a canvas handed back for later may be taken now. */
  offerAgain: async (canvasId: string): Promise<void> => {
    if (!hasDb()) return
    await db
      .update(runsTable)
      .set({ leaseUntil: 0 })
      .where(
        and(
          eq(runsTable.canvasId, canvasId),
          eq(runsTable.state, 'queued'),
          isNull(runsTable.leaseOwner),
          isNull(runsTable.claimedBy),
          gt(runsTable.leaseUntil, 0),
        ),
      )
  },

  /** A live lease goes from one runner to another. False when `from` lost it. */
  handOver: async (runId: string, from: string, to: string, until: number, now: number): Promise<boolean> => {
    if (!hasDb()) return true
    const moved = await db
      .update(runsTable)
      .set({ leaseOwner: to, leaseUntil: until })
      .where(and(eq(runsTable.id, runId), eq(runsTable.leaseOwner, from), gt(runsTable.leaseUntil, now)))
      .returning({ id: runsTable.id })
    return moved.length > 0
  },

  /**
   * Runs left `running` by a runner that stopped renewing: the lease ran out.
   * With `unleased`, also the ones no runner ever leased (started before the
   * queue existed, or by a process that died before it took the lease): only
   * at a runner's start, so a lease about to be taken is never mistaken for one.
   */
  expired: async (now: number, kinds: readonly string[], unleased: boolean): Promise<LeaseRow[]> => {
    if (!hasDb() || kinds.length === 0) return []
    return db
      .select(columns)
      .from(runsTable)
      .where(
        and(
          eq(runsTable.state, 'running'),
          isNull(runsTable.claimedBy),
          inArray(runsTable.kind, [...kinds]),
          lte(runsTable.leaseUntil, now),
          unleased ? undefined : isNotNull(runsTable.leaseOwner),
        ),
      )
      .orderBy(asc(runsTable.createdAt))
      .limit(100)
  },

  /** Take an expired run to resume it, if no other runner took it first. */
  takeExpired: async (row: LeaseRow, owner: string, until: number): Promise<boolean> => {
    if (!hasDb()) return true
    const taken = await db
      .update(runsTable)
      .set({ leaseOwner: owner, leaseUntil: until })
      .where(
        and(
          eq(runsTable.id, row.id),
          eq(runsTable.leaseUntil, row.leaseUntil),
          row.leaseOwner === null ? isNull(runsTable.leaseOwner) : eq(runsTable.leaseOwner, row.leaseOwner),
          isNull(runsTable.claimedBy),
        ),
      )
      .returning({ id: runsTable.id })
    return taken.length > 0
  },

  /** An outside agent claimed the card: its name, its user and the claim's end. */
  setClaim: async (runId: string, agent: string, holder: string, until: number): Promise<void> => {
    if (!hasDb()) return
    await db
      .update(runsTable)
      .set({ claimedBy: agent, leaseOwner: holder, leaseUntil: until })
      .where(eq(runsTable.id, runId))
  },

  /** The claiming agent called a tool: the claim runs on. */
  renewClaim: async (runId: string, agent: string, until: number): Promise<void> => {
    if (!hasDb()) return
    await db
      .update(runsTable)
      .set({ leaseUntil: until })
      .where(and(eq(runsTable.id, runId), eq(runsTable.claimedBy, agent)))
  },

  /** The claim ended (finished, stopped, released). */
  clearClaim: async (runId: string, agent: string): Promise<void> => {
    if (!hasDb()) return
    await db
      .update(runsTable)
      .set({ claimedBy: null, leaseOwner: null, leaseUntil: 0 })
      .where(and(eq(runsTable.id, runId), eq(runsTable.claimedBy, agent)))
  },

  /** The claims still open at boot. */
  loadClaims: async (): Promise<LeaseRow[]> => {
    if (!hasDb()) return []
    return db
      .select(columns)
      .from(runsTable)
      .where(and(isNotNull(runsTable.claimedBy), eq(runsTable.state, 'running')))
  },
}
