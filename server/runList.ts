import { and, desc, eq, inArray, lt, lte, notInArray, or, sql, type SQL } from 'drizzle-orm'
import {
  filterOf,
  isRunFilter,
  RUN_FILTERS,
  type ListedRun,
  type RunFilter,
  type RunListPage,
  type RunListQuery,
} from '../shared/runList.ts'
import { isRunKind, type Run } from '../shared/runs.ts'
import { db } from './db/index.ts'
import { runs as runsTable } from './db/schema.ts'
import { withoutCost } from './runCost.ts'
import { allOpenRuns, canvasRuns, fromRow, unsavedRuns } from './runs.ts'

/**
 * A canvas's runs a page at a time (docs/runs.md, The runs list): filters,
 * counts and totals in SQL, merged with the runs whose latest change is not
 * written yet. Those are left out of every query and added from their live
 * copy, so a run is counted and listed once, as it is now.
 *
 * Pages are cut by key, not by offset: newest first by (created_at, id), and
 * the cursor names the last run of the page before. A run that opens while
 * someone pages lands above the cursor, so nothing repeats and nothing is
 * skipped.
 */

export const RUN_LIST_MAX = 200
const RUN_LIST_DEFAULT = 50

/** A list request the caller has to fix (a 400). */
export class RunListError extends Error {}

interface Key {
  createdAt: number
  id: string
}

const encodeCursor = ({ createdAt, id }: Key) => Buffer.from(`${createdAt}.${id}`).toString('base64url')

function decodeCursor(cursor: string): Key {
  const [, at, id] = /^(\d{1,15})\.(.+)$/.exec(Buffer.from(cursor, 'base64url').toString('utf8')) ?? []
  if (!at || !id) throw new RunListError('cursor is not one this list answered')
  return { createdAt: Number(at), id }
}

/** Newest first; ids settle a tie by their bytes, as COLLATE "C" does. */
function newestFirst(a: Key, b: Key): number {
  if (a.createdAt !== b.createdAt) return b.createdAt - a.createdAt
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0
}

/** The list as a request's query string asks for it. */
export function parseRunListQuery(query: Record<string, unknown>): RunListQuery {
  const { filter, agent, kind, thread, cursor, limit, since } = query
  if (filter !== undefined && !isRunFilter(filter))
    throw new RunListError(`filter is one of ${Object.keys(RUN_FILTERS).join(', ')}`)
  if (kind !== undefined && !isRunKind(kind)) throw new RunListError('kind is not a kind of run')
  if (agent !== undefined && typeof agent !== 'string') throw new RunListError('agent is one name')
  if (thread !== undefined && typeof thread !== 'string') throw new RunListError('thread is one id')
  if (cursor !== undefined && typeof cursor !== 'string') throw new RunListError('cursor is one value')
  const from = since === undefined ? undefined : Number(since)
  if (from !== undefined && !(Number.isSafeInteger(from) && from >= 0))
    throw new RunListError('since is a time in milliseconds')
  return {
    ...(filter ? { filter } : {}),
    ...(agent ? { agent } : {}),
    ...(kind ? { kind } : {}),
    ...(thread ? { thread } : {}),
    ...(cursor ? { cursor } : {}),
    ...(from !== undefined ? { since: from } : {}),
    limit: Math.max(1, Math.min(RUN_LIST_MAX, Math.floor(Number(limit)) || RUN_LIST_DEFAULT)),
  }
}

/* `db` is unset until initDb() runs: unit tests list the registry alone */
const hasDb = () => Boolean(db)

/** The runs a stored query covers: this canvas's, but the ones taken live. */
const storedOf = (canvasId: string, live: readonly Run[]): SQL | undefined =>
  and(
    eq(runsTable.canvasId, canvasId),
    live.length
      ? notInArray(
          runsTable.id,
          live.map((run) => run.id),
        )
      : undefined,
  )

/** The runs of the agent, the kind and the thread asked for. */
const narrowedTo = ({ agent, kind, thread }: RunListQuery): SQL | undefined =>
  and(
    agent ? eq(runsTable.agent, agent) : undefined,
    kind ? eq(runsTable.kind, kind) : undefined,
    thread ? eq(runsTable.threadId, thread) : undefined,
  )

const byteOrdered = sql`${runsTable.id} COLLATE "C"`

async function storedPage(
  base: SQL | undefined,
  query: RunListQuery,
  after: Key | undefined,
  size: number,
): Promise<Run[]> {
  if (!hasDb()) return []
  const rows = await db
    .select()
    .from(runsTable)
    .where(
      and(
        base,
        query.filter ? inArray(runsTable.state, [...RUN_FILTERS[query.filter]]) : undefined,
        narrowedTo(query),
        after
          ? and(
              lte(runsTable.createdAt, after.createdAt),
              or(lt(runsTable.createdAt, after.createdAt), sql`${byteOrdered} < ${after.id}`),
            )
          : undefined,
      ),
    )
    .orderBy(desc(runsTable.createdAt), desc(byteOrdered))
    .limit(size)
  return rows.map(fromRow)
}

interface StateTally {
  state: string
  /** runs in this state, for the agent, kind and thread asked for */
  listed: number
  /** runs opened since the caller's time, whatever their agent and kind */
  recent: number
  cost: number | null
}

/** Counts and totals in one pass over the canvas's runs. */
async function storedTallies(base: SQL | undefined, query: RunListQuery): Promise<StateTally[]> {
  if (!hasDb()) return []
  const { since } = query
  const listed = narrowedTo(query)
  const recent = since === undefined ? sql`false` : sql`${runsTable.createdAt} >= ${since}`
  return db
    .select({
      state: runsTable.state,
      listed: sql<number>`(count(*) FILTER (WHERE ${listed ?? sql`true`}))::int`,
      recent: sql<number>`(count(*) FILTER (WHERE ${recent}))::int`,
      cost: sql<number | null>`sum(${runsTable.costUsd}) FILTER (WHERE ${recent})`,
    })
    .from(runsTable)
    .where(base)
    .groupBy(runsTable.state)
}

/**
 * Each queued run's place in line, oldest first. The Diazo Agent works one
 * line for the whole server; the cards left for outside agents are not in it
 * and line up on their own canvas.
 */
function queuePlaces(canvasId: string): Map<string, number> {
  const queued = allOpenRuns()
    .filter((run) => run.state === 'queued')
    .sort((a, b) => newestFirst(b, a))
  const lines = [queued.filter((run) => !run.route), queued.filter((run) => run.route && run.canvasId === canvasId)]
  return new Map(lines.flatMap((line) => line.map((run, i) => [run.id, i + 1] as const)))
}

export async function runList(
  canvasId: string,
  query: RunListQuery,
  { withCost }: { withCost: boolean },
): Promise<RunListPage> {
  const { filter, agent, kind, thread, since, limit = RUN_LIST_DEFAULT } = query
  const after = query.cursor ? decodeCursor(query.cursor) : undefined
  const live = hasDb() ? unsavedRuns(canvasId) : canvasRuns(canvasId, Number.MAX_SAFE_INTEGER)
  const base = storedOf(canvasId, live)
  const [stored, tallies] = await Promise.all([
    /* one more than the page, to know whether another follows */
    storedPage(base, query, after, limit + 1),
    storedTallies(base, query),
  ])

  const asked = (run: Run) =>
    (!agent || run.agent === agent) && (!kind || run.kind === kind) && (!thread || run.threadId === thread)
  const listed = live.filter(
    (run) => asked(run) && (!filter || filterOf(run.state) === filter) && (!after || newestFirst(after, run) < 0),
  )
  const ordered = [...listed, ...stored].sort(newestFirst)
  const page = ordered.slice(0, limit)
  const last = page.at(-1)

  const counts: Record<RunFilter, number> = { needs_me: 0, working: 0, settled: 0 }
  for (const { state, listed: count } of tallies) counts[filterOf(state as Run['state'])] += count
  for (const run of live) if (asked(run)) counts[filterOf(run.state)] += 1

  return {
    runs: placed(canvasId, withCost ? page : page.map(withoutCost)),
    ...(ordered.length > limit && last ? { nextCursor: encodeCursor(last) } : {}),
    counts,
    ...(since === undefined ? {} : { totals: totalsSince(since, tallies, live, withCost) }),
  }
}

function placed(canvasId: string, page: Run[]): ListedRun[] {
  if (!page.some((run) => run.state === 'queued')) return page
  const places = queuePlaces(canvasId)
  return page.map((run) => {
    const place = run.state === 'queued' ? places.get(run.id) : undefined
    return place ? { ...run, queuePosition: place } : run
  })
}

function totalsSince(since: number, tallies: StateTally[], live: Run[], withCost: boolean) {
  const recent = live.filter((run) => run.createdAt >= since)
  const costs = [...tallies.map((tally) => tally.cost), ...recent.map((run) => run.costUsd)]
  const priced = costs.filter((cost): cost is number => typeof cost === 'number')
  return {
    runs: tallies.reduce((sum, tally) => sum + tally.recent, 0) + recent.length,
    ...(withCost && priced.length ? { costUsd: priced.reduce((sum, cost) => sum + cost, 0) } : {}),
  }
}
