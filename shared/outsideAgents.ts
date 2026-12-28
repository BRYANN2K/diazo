import { isResident, isSameAgent } from './asks.ts'
import { outsideAgent, type Run, type RunOwner } from './runs.ts'
import type { Presence } from './types.ts'

/**
 * The outside agents of a canvas, read from their runs and from who is here now. An agent
 * is its name, whatever its capitals: two people who each connected one of the same name
 * have one line. The one place that lists them, for every menu that offers an agent.
 */

/** What is read of a run: what `GET /api/canvases/:id/outside-agents` answers. */
export type AgentRun = Pick<Run, 'kind' | 'agent' | 'state' | 'owner' | 'frameIds' | 'createdAt'> &
  Partial<Pick<Run, 'startedAt' | 'endedAt'>>

export interface OutsideAgent {
  /** as it writes itself now, or did the last time */
  name: string
  isHere: boolean
  /** when it was last at work here; absent for one that is here and has no run */
  lastAt?: number
  /** who connected it, the last one first */
  owners: RunOwner[]
  /** it is the last outside agent that worked on the frame asked about */
  drewFrame: boolean
}

type HereNow = Pick<Presence, 'kind' | 'name' | 'owner'>

/** The name of the outside agent at work in a run. Never a role of Diazo, however it is written. */
function nameIn(run: AgentRun): string | undefined {
  const name = outsideAgent(run)?.trim()
  return name && !isResident(name) ? name : undefined
}

const lastMoment = ({ endedAt, startedAt, createdAt }: AgentRun) => endedAt ?? startedAt ?? createdAt

const newestFirst = (runs: readonly AgentRun[]) => [...runs].sort((a, b) => b.createdAt - a.createdAt)

const isSameOwner = (a: RunOwner, b: RunOwner) => (a.userId && b.userId ? a.userId === b.userId : a.name === b.name)

/** Those who are here first, then the last at work first. */
export function outsideAgents(
  runs: readonly AgentRun[],
  { presences = [], frameId }: { presences?: readonly HereNow[]; frameId?: string } = {},
): OutsideAgent[] {
  const agents = new Map<string, OutsideAgent>()
  let drewIt: OutsideAgent | undefined

  function meet(name: string, owner: RunOwner | undefined, isHere: boolean): OutsideAgent {
    const key = name.toLowerCase()
    const agent = agents.get(key) ?? { name, isHere, owners: [], drewFrame: false }
    agents.set(key, agent)
    if (owner?.name && !agent.owners.some((known) => isSameOwner(known, owner))) agent.owners.push(owner)
    return agent
  }

  const here = presences.flatMap((p) => (p.kind === 'agent' && p.name.trim() && !isResident(p.name.trim()) ? [p] : []))
  for (const { name } of here) meet(name.trim(), undefined, true)
  for (const run of newestFirst(runs)) {
    const name = nameIn(run)
    if (!name) continue
    const agent = meet(name, run.owner, false)
    agent.lastAt = Math.max(agent.lastAt ?? 0, lastMoment(run))
    if (frameId !== undefined && run.frameIds.includes(frameId)) drewIt ??= agent
  }
  /* a presence has the name of the account alone: a run, which has its id, says it first */
  for (const { name, owner } of here)
    if (owner && !meet(name.trim(), undefined, true).owners.some((known) => known.name === owner))
      meet(name.trim(), { name: owner }, true)
  if (drewIt) drewIt.drewFrame = true

  return [...agents.values()].sort(
    (a, b) => Number(b.isHere) - Number(a.isHere) || (b.lastAt ?? 0) - (a.lastAt ?? 0) || a.name.localeCompare(b.name),
  )
}

/** The fewest runs that say the same as all of them: the newest of each agent and of each
 *  person who connected it, and the newest on each of these frames. */
export function runsThatTell(runs: readonly AgentRun[], frameIds: ReadonlySet<string>): AgentRun[] {
  const met: { name: string; owner: RunOwner }[] = []
  const drawn = new Set<string>()
  return newestFirst(runs).flatMap((run) => {
    const name = nameIn(run)
    if (!name) return []
    const isMet = met.some((one) => isSameAgent(one.name, name) && isSameOwner(one.owner, run.owner))
    if (!isMet) met.push({ name, owner: run.owner })
    const last = run.frameIds.filter((id) => frameIds.has(id) && !drawn.has(id))
    for (const id of last) drawn.add(id)
    if (isMet && !last.length) return []
    const { kind, agent, state, owner, createdAt, startedAt, endedAt } = run
    return [
      {
        ...{ kind, agent, state, owner, frameIds: last, createdAt },
        ...(startedAt === undefined ? {} : { startedAt }),
        ...(endedAt === undefined ? {} : { endedAt }),
      },
    ]
  })
}
