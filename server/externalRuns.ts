import { nanoid } from 'nanoid'
import { roleByAgentName } from '../shared/agents.ts'
import { describeStep, isWorkOver, type Run, type RunOwner } from '../shared/runs.ts'
import type { Actor } from '../shared/types.ts'
import * as runs from './runs.ts'
import * as runFrames from './runFrames.ts'
import { claimHolder, claimUser, queueDeps, type LeaseRow } from './runQueue.ts'

/**
 * Outside agents' work as runs (docs/runs.md, Outside agents).
 *
 * An agent connected over MCP has at most one live run per canvas, and its
 * set_status lines and frame edits feed it:
 * - an `external` run, opened by its first non-empty set_status and ended
 *   `done` by set_status("") or when its presence expires;
 * - or the run of a board card it claimed (claim_card), which only
 *   finish_card, a Stop or a silence longer than CLAIM_IDLE_MS ends. An
 *   agent writing a large page can stay quiet for minutes between tool
 *   calls, so a claim outlives its presence on screen.
 *
 * Each status is a step, closed by the next one; each frame it touches the
 * first time is a frame_touched. A Stop, or a claim lost to a long silence,
 * leaves a note the agent reads in its next tool result. What an agent writes
 * while it holds a claim names the card's run (claimedRunOf), so a review can
 * put its frames back (server/runFrames.ts). The live entries
 * and notes live in this process; a claim is also written on its run's row
 * (`claimed_by`, with a lease the agent's tool calls push on, server/
 * runQueue.ts), so a restart restores it (hydrateClaims) and its silence
 * still counts from the agent's last call. An external run ends with the
 * process that held it (hydrateRuns fails it).
 */

interface LiveRun {
  runId: string
  canvasId: string
  agent: string
  /** the token's user: only they finish a claimed card */
  ownerId?: string
  /** the board card it claimed; absent on an external run */
  taskId?: string
  /** the status the open step narrates */
  step?: { id: string; status: string }
  /** frames already reported, so a burst of edits reads as one touch */
  touched: Set<string>
  /** the agent's last tool call on this canvas */
  lastSeenAt: number
  /** when a claim's lease was last written: renewals are spaced out */
  savedAt: number
}

interface RunNote {
  runId: string
  text: string
}

const live = new Map<string, LiveRun>() // runId -> its live entry
const byAgent = new Map<string, string>() // canvasId + agent -> runId
const notes = new Map<string, RunNote[]>() // canvasId + agent -> notes not read yet

/** Agents whose notes are kept; the oldest go first. */
const NOTES_KEPT = 500

/** How long a claimed card stays with a silent agent before it goes back to
 *  the queue. Presence expires after a minute; a claim waits this long. */
export const CLAIM_IDLE_MS = 10 * 60_000

/** How often an agent's tool calls push its claim's lease on in the
 *  database: a restart may count its silence from up to this much earlier. */
export const CLAIM_SAVE_MS = 30_000

const agentKey = (canvasId: string, agent: string) => `${canvasId}\n${agent}`

/** An outside agent's name: not empty and not a resident role's (the
 *  resident's work has its own runs). */
export function isOutsideName(agent: string): boolean {
  return Boolean(agent.trim()) && !roleByAgentName(agent)
}

export interface AgentRef {
  canvasId: string
  agent: string
  owner: RunOwner
}

/** The account behind an outside agent, carried on the actor of its writes.
 *  A symbol key stays in this process: actors are broadcast as JSON. */
const ACCOUNT = Symbol('account')
type AccountActor = Actor & { [ACCOUNT]?: string }

/** The actor of an outside agent's call, known to act for this account. */
export function actingFor(actor: Actor, ownerId: string | undefined): Actor {
  const acting: AccountActor = { ...actor, ...(ownerId ? { [ACCOUNT]: ownerId } : {}) }
  return acting
}

export const accountOf = (actor: Actor): string | undefined => (actor as AccountActor)[ACCOUNT]

/** The run of the card this agent holds on the canvas, for its writes to
 *  name. Another account's agent of the same name is not the one holding it. */
export function claimedRunOf(canvasId: string, actor: Actor): string | undefined {
  const entry = liveOf(canvasId, actor.name)
  if (!entry?.taskId) return undefined
  const account = accountOf(actor)
  return !entry.ownerId || entry.ownerId === account ? entry.runId : undefined
}

/** The agent's live entry, dropped when its run's work ended behind our back. */
function liveOf(canvasId: string, agent: string): LiveRun | undefined {
  const runId = byAgent.get(agentKey(canvasId, agent))
  const entry = runId ? live.get(runId) : undefined
  if (!entry) return undefined
  const run = runs.getRun(entry.runId)
  if (run && !isWorkOver(run.state)) return entry
  drop(entry)
  return undefined
}

function track(input: Omit<LiveRun, 'lastSeenAt' | 'savedAt'>, lastSeenAt = Date.now()): LiveRun {
  const entry: LiveRun = { ...input, lastSeenAt, savedAt: lastSeenAt }
  live.set(entry.runId, entry)
  byAgent.set(agentKey(entry.canvasId, entry.agent), entry.runId)
  /* the claimed run is its own execution: the writes name it */
  if (entry.taskId) runFrames.openExecution(entry.runId, [entry.runId])
  return entry
}

/** A claim's row write; one that fails is logged, the claim goes on in memory. */
function saveClaim(what: string, write: () => Promise<void>) {
  write().catch((err: unknown) => console.error(`[external-runs] could not ${what} a claim`, err))
}

function drop(entry: LiveRun) {
  live.delete(entry.runId)
  const key = agentKey(entry.canvasId, entry.agent)
  if (byAgent.get(key) === entry.runId) byAgent.delete(key)
  if (!entry.taskId) return
  runFrames.closeExecution(entry.runId)
  saveClaim('clear', () => queueDeps.clearClaim(entry.runId, entry.agent))
}

function openStep(entry: LiveRun, status: string) {
  const id = `status_${nanoid(8)}`
  entry.step = { id, status }
  runs.emit(entry.runId, {
    type: 'step_start',
    payload: { stepId: id, tool: 'set_status', summary: describeStep('set_status', { status }) },
  })
}

function closeStep(entry: LiveRun) {
  if (!entry.step) return
  runs.emit(entry.runId, { type: 'step_end', payload: { stepId: entry.step.id, tool: 'set_status', ok: true } })
  delete entry.step
}

function leaveNote(canvasId: string, agent: string, note: RunNote) {
  const key = agentKey(canvasId, agent)
  const list = notes.get(key) ?? []
  notes.delete(key)
  notes.set(key, [...list.filter((n) => n.runId !== note.runId), note])
  while (notes.size > NOTES_KEPT) notes.delete(notes.keys().next().value!)
}

/** The agent called a tool on this canvas: its claim is still alive. */
export function seen(canvasId: string, agent: string, now = Date.now()) {
  const runId = byAgent.get(agentKey(canvasId, agent))
  const entry = runId ? live.get(runId) : undefined
  if (!entry) return
  entry.lastSeenAt = now
  if (!entry.taskId || now - entry.savedAt < CLAIM_SAVE_MS) return
  entry.savedAt = now
  saveClaim('renew', () => queueDeps.renewClaim(entry.runId, entry.agent, now + CLAIM_IDLE_MS))
}

/** Claimed cards whose agent has been silent for CLAIM_IDLE_MS or more. */
export function idleClaims(now = Date.now()): { canvasId: string; agent: string }[] {
  const out: { canvasId: string; agent: string }[] = []
  for (const entry of live.values())
    if (entry.taskId && now - entry.lastSeenAt >= CLAIM_IDLE_MS)
      out.push({ canvasId: entry.canvasId, agent: entry.agent })
  return out
}

/** The run an agent's status lines and frame edits feed now. */
export function liveRunOf(canvasId: string, agent: string): Run | undefined {
  const entry = liveOf(canvasId, agent)
  return entry ? runs.getRun(entry.runId) : undefined
}

/**
 * An outside agent posted a status. A non-empty one becomes a step of its
 * live run, opening an `external` run when it has none; an empty one closes
 * the step and ends an external run `done` (a claimed card waits for
 * finish_card). Returns the run it fed.
 */
export function agentStatus(ref: AgentRef, status: string): Run | undefined {
  if (!isOutsideName(ref.agent)) return undefined
  const clean = status.trim()
  const current = liveOf(ref.canvasId, ref.agent)
  if (!clean) {
    if (!current) return undefined
    closeStep(current)
    if (!current.taskId) runs.moveRun(current.runId, 'done')
    return runs.getRun(current.runId)
  }
  if (current) {
    if (current.step?.status !== clean) {
      closeStep(current)
      openStep(current, clean)
    }
    return runs.getRun(current.runId)
  }
  /* stopped, and not told yet: this status is still about the stopped work */
  if (notes.has(agentKey(ref.canvasId, ref.agent))) return undefined
  const run = runs.openRun({
    canvasId: ref.canvasId,
    kind: 'external',
    agent: ref.agent,
    owner: ref.owner,
    title: clean,
    running: true,
  })
  const entry = track({
    runId: run.id,
    canvasId: ref.canvasId,
    agent: ref.agent,
    ...(ref.owner.userId ? { ownerId: ref.owner.userId } : {}),
    touched: new Set(),
  })
  openStep(entry, clean)
  return runs.getRun(run.id)
}

/** The agent created or changed a frame: its live run touched it. */
export function frameTouched(
  canvasId: string,
  agent: string,
  frameId: string,
  details: { name?: string; created?: boolean } = {},
) {
  const entry = liveOf(canvasId, agent)
  if (!entry || entry.touched.has(frameId)) return
  entry.touched.add(frameId)
  runs.touchFrame(entry.runId, frameId, details)
}

/** The card run an agent holds on a canvas, if any. */
export function claimOf(canvasId: string, agent: string): Run | undefined {
  const entry = liveOf(canvasId, agent)
  return entry?.taskId ? runs.getRun(entry.runId) : undefined
}

/** Who holds a claimed run, while it is held. */
export function holderOf(runId: string): { agent: string; ownerId?: string } | undefined {
  const entry = live.get(runId)
  if (!entry?.taskId) return undefined
  return { agent: entry.agent, ...(entry.ownerId ? { ownerId: entry.ownerId } : {}) }
}

/**
 * An outside agent is about to take a card: the external run it had open
 * ends `done` (it moved on to the card), and from now on its status lines
 * and frame edits feed the card's run. The caller moves the run to running.
 */
export function claim(ref: AgentRef, runId: string, taskId: string) {
  const current = liveOf(ref.canvasId, ref.agent)
  if (current && !current.taskId) {
    closeStep(current)
    runs.moveRun(current.runId, 'done')
  }
  const entry = track({
    runId,
    canvasId: ref.canvasId,
    agent: ref.agent,
    ...(ref.owner.userId ? { ownerId: ref.owner.userId } : {}),
    taskId,
    touched: new Set(),
  })
  /* after the run's own writes, so the row exists */
  saveClaim('save', async () => {
    await runs.whenWritten(runId)
    await queueDeps.setClaim(runId, ref.agent, claimHolder(ref.owner.userId), entry.lastSeenAt + CLAIM_IDLE_MS)
  })
}

/**
 * Boot: the claims the last process left, read from their rows. Each one is
 * held again by its agent, silent since the lease's last renewal, so it is
 * released CLAIM_IDLE_MS after the agent's last call as before the restart.
 */
export function hydrateClaims(rows: readonly LeaseRow[]) {
  for (const row of rows) {
    const run = runs.getRun(row.id)
    if (!row.claimedBy || run?.state !== 'running' || !run.taskId || live.has(row.id)) continue
    const ownerId = claimUser(row.leaseOwner)
    track(
      {
        runId: row.id,
        canvasId: run.canvasId,
        agent: row.claimedBy,
        ...(ownerId ? { ownerId } : {}),
        taskId: run.taskId,
        touched: new Set(),
      },
      row.leaseUntil - CLAIM_IDLE_MS,
    )
  }
}

/** The claiming agent closes its card: the open step ends, and on success
 *  its summary becomes the run's answer. The caller settles the card. */
export function finishing(runId: string, summary: string) {
  const entry = live.get(runId)
  if (entry) closeStep(entry)
  if (summary) runs.emit(runId, { type: 'text', payload: { delta: summary } })
}

/** A person stops an external run: it ends `stopped`, its work kept. */
export function stopExternal(runId: string, by: string): Run | undefined {
  const run = runs.getRun(runId)
  if (run?.kind !== 'external') return undefined
  return runs.moveRun(runId, 'stopped', { by, reason: `Stopped by ${by}.` })
}

/**
 * The agent's presence expired (it left, or went quiet too long). Its
 * external run ends `done`. A card it claimed stays with it until it has
 * been silent for CLAIM_IDLE_MS; past that the card is returned for the
 * caller to put back in the queue, and a note waits in case it comes back.
 */
export function agentLeft(canvasId: string, agent: string, now = Date.now()): string[] {
  const entry = liveOf(canvasId, agent)
  if (!entry) return []
  /* a claim outlives the presence: the agent is likely writing a large edit */
  if (entry.taskId && now - entry.lastSeenAt < CLAIM_IDLE_MS) return []
  closeStep(entry)
  drop(entry)
  if (!entry.taskId) {
    runs.moveRun(entry.runId, 'done', { reason: `${agent} left the canvas.` })
    return []
  }
  leaveNote(canvasId, agent, {
    runId: entry.runId,
    text:
      `CARD RELEASED: you were silent for over ten minutes, so run ${entry.runId} went back to the queue for another agent. ` +
      `Stop working on it. If it is still queued, you may claim it again with claim_card.`,
  })
  return [entry.taskId]
}

/** The notes waiting for an agent, read once. */
export function takeNotes(canvasId: string, agent: string): string[] {
  const key = agentKey(canvasId, agent)
  const list = notes.get(key)
  if (!list) return []
  notes.delete(key)
  return list.map((note) => note.text)
}

/** Forget the notes about one run (the agent already learned it another way). */
export function dropNotes(canvasId: string, agent: string, runId: string) {
  const key = agentKey(canvasId, agent)
  const list = notes.get(key)?.filter((note) => note.runId !== runId)
  if (list?.length) notes.set(key, list)
  else notes.delete(key)
}

/* A run whose work ends or goes back to the queue stops being fed. A Stop,
   from whichever route, leaves the agent a note for its next tool result. */
runs.onRunMoved((run, _from, options) => {
  const entry = live.get(run.id)
  if (!entry || (run.state !== 'queued' && !isWorkOver(run.state))) return
  drop(entry)
  if (run.state !== 'stopped') return
  const by = options.by ? ` by ${options.by}` : ''
  leaveNote(entry.canvasId, entry.agent, {
    runId: run.id,
    text:
      `RUN STOPPED: run ${run.id} (“${run.title}”) was stopped${by}: stop working on it. ` +
      `The work done so far stays as it is; do not undo it` +
      (entry.taskId ? ', and do not call finish_card for it.' : '.'),
  })
})

/** Forget everything (tests). */
export function _resetExternalRuns() {
  live.clear()
  byAgent.clear()
  notes.clear()
}
