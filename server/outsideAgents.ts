import { and, eq, notInArray, sql } from 'drizzle-orm'
import { AGENT_ROLES } from '../shared/agents.ts'
import { outsideAgents, runsThatTell, type AgentRun } from '../shared/outsideAgents.ts'
import { isRunKind, type RunState } from '../shared/runs.ts'
import type { Presence } from '../shared/types.ts'
import { db } from './db/index.ts'
import { runs as runsTable } from './db/schema.ts'
import { canvasRuns, unsavedRuns } from './runs.ts'

/**
 * The outside agents that have worked on a canvas, for the menus that offer one. The room
 * sends the latest runs in memory alone: an agent of last week is only in the database.
 */

const DIAZO = AGENT_ROLES.flatMap(({ name, legacyNames = [] }) => [name, ...legacyNames]).map((name) =>
  name.toLowerCase(),
)

/* `db` is unset until initDb() runs: unit tests list the registry alone */
const hasDb = () => Boolean(db)

async function storedRuns(canvasId: string): Promise<(AgentRun & { id: string })[]> {
  const { id, kind, agent, ownerId, ownerName, state, frameIds, createdAt, startedAt, endedAt } = runsTable
  const rows = await db
    .select({ id, kind, agent, ownerId, ownerName, state, frameIds, createdAt, startedAt, endedAt })
    .from(runsTable)
    .where(and(eq(runsTable.canvasId, canvasId), notInArray(sql`lower(${agent})`, ['', ...DIAZO])))
  return rows.map((row) => ({
    id: row.id,
    kind: isRunKind(row.kind) ? row.kind : 'task',
    agent: row.agent,
    owner: { ...(row.ownerId ? { userId: row.ownerId } : {}), name: row.ownerName },
    state: row.state as RunState,
    frameIds: row.frameIds,
    createdAt: row.createdAt,
    ...(row.startedAt === null ? {} : { startedAt: row.startedAt }),
    ...(row.endedAt === null ? {} : { endedAt: row.endedAt }),
  }))
}

/** The few runs that say who has worked here, when, for whom and on which of these frames. */
export async function outsideAgentRuns(canvasId: string, frameIds: ReadonlySet<string>): Promise<AgentRun[]> {
  if (!hasDb()) return runsThatTell(canvasRuns(canvasId, Number.MAX_SAFE_INTEGER), frameIds)
  const stored = await storedRuns(canvasId)
  /* read after: a run whose write ended meanwhile is in the rows or here, or in both */
  const live = unsavedRuns(canvasId)
  const newer = new Set(live.map((run) => run.id))
  return runsThatTell([...live, ...stored.filter((run) => !newer.has(run.id))], frameIds)
}

let agentsHere: (canvasId: string) => readonly Presence[] = () => []

/** The room says which agents are on a canvas now (server/index.ts). */
export function wireAgentsHere(read: typeof agentsHere) {
  agentsHere = read
}

/** The names that ask an outside agent on this canvas: those that the menus offer. */
export async function outsideAgentNames(canvasId: string): Promise<string[]> {
  const runs = await outsideAgentRuns(canvasId, new Set())
  return outsideAgents(runs, { presences: agentsHere(canvasId) }).map(({ name }) => name)
}
