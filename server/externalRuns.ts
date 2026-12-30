import { nanoid } from 'nanoid'
import { roleByAgentName } from '../shared/agents.ts'
import { isSameAgent } from '../shared/asks.ts'
import { describeStep, isOutsideAsk, isWorkOver, type Run, type RunOwner } from '../shared/runs.ts'
import type { Actor } from '../shared/types.ts'
import * as runs from './runs.ts'
import * as runFrames from './runFrames.ts'
import { claimHolder, claimUser, queueDeps, type LeaseRow } from './runQueue.ts'

/**
 * Outside agents' work as runs (docs/runs.md, Outside agents).
 *
 * An agent connected over MCP has at most one live run per canvas, and its
 * set_status lines and frame edits feed it. An agent is its name and the
 * account it works for: two people may each have one of the same name.
 * - an `external` run, opened by its first non-empty set_status and ended
 *   `done` by set_status("") or when its presence expires;
 * - or the run it claimed, one at a time: a board card (claim_card), which
 *   only finish_card ends, or an ask on comments (get_review), which ends with
 *   its last comment. A Stop or a silence longer than CLAIM_IDLE_MS ends both.
 *   An agent writing a large page can stay quiet for minutes between tool
 *   calls, so a claim outlives its presence on screen.
 *
 * Each status is a step, closed by the next one; each frame it touches the
 * first time is a frame_touched. A Stop, or a claim lost to a long silence,
 * leaves a note the agent reads in its next tool result. What an agent writes
 * while it holds a claim names that run (claimedRunOf), so a review can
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
  /** the token's user: only they finish what it claimed */
  ownerId?: string
  /** it claimed this run, a card or an ask; absent on an external run */
  isClaim?: true
  /** the status the open step narrates */
  step?: { id: string; status: string }
  /** frames already reported, so a burst of edits reads as one touch */
  touched: Set<string>
  /** the agent's last tool call on this canvas */
  lastSeenAt: number
  /** the connection of its last call by that name (`oauthConnection`, `keyConnection`). In
   *  memory: after a restart it is known again from the agent's next call */
  connection?: string
  /** when a claim's lease was last written: renewals are spaced out */
  savedAt: number
}

interface RunNote {
  canvasId: string
  agent: string
  /** absent: whoever calls by that name reads it */
  ownerId?: string
  runId: string
  text: string
}

/** How an agent is connected, as the settings of its account list it and take it away. */
export const oauthConnection = (userId: string, clientId: string): string => `oauth:${userId}:${clientId}`
export const keyConnection = (keyId: string): string => `key:${keyId}`

const live = new Map<string, LiveRun>() // runId -> its live entry
/** the notes not read yet, oldest first */
let notes: RunNote[] = []

/** The notes that are kept; the oldest go first. */
const NOTES_KEPT = 500

/** How long a claim stays with a silent agent before it goes back to the
 *  queue. Presence expires after a minute; a claim waits this long. */
export const CLAIM_IDLE_MS = 10 * 60_000

/** How often an agent's tool calls push its claim's lease on in the
 *  database: a restart may count its silence from up to this much earlier. */
export const CLAIM_SAVE_MS = 30_000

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

/** Whether something of `one` is this agent's. An account that nobody knows, on either side, is
 *  any of them. */
const isOf = (
  one: Pick<RunNote, 'canvasId' | 'agent' | 'ownerId'>,
  canvasId: string,
  agent: string,
  account?: string,
) =>
  one.canvasId === canvasId &&
  isSameAgent(one.agent, agent) &&
  (one.ownerId === undefined || account === undefined || one.ownerId === account)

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

/** The run this agent claimed on the canvas, for its writes to name. Another
 *  account's agent of the same name is not the one holding it. */
export function claimedRunOf(canvasId: string, actor: Actor): string | undefined {
  const account = accountOf(actor)
  const entry = liveOf(canvasId, actor.name, account)
  if (!entry?.isClaim) return undefined
  return !entry.ownerId || entry.ownerId === account ? entry.runId : undefined
}

/** The agent's live entry, dropped when its run's work ended behind our back. */
function liveOf(canvasId: string, agent: string, account?: string): LiveRun | undefined {
  const entry = [...live.values()].find((one) => isOf(one, canvasId, agent, account))
  if (!entry) return undefined
  const run = runs.getRun(entry.runId)
  if (run && !isWorkOver(run.state)) return entry
  drop(entry)
  return undefined
}

function track(input: Omit<LiveRun, 'lastSeenAt' | 'savedAt'>, lastSeenAt = Date.now()): LiveRun {
  const entry: LiveRun = { ...input, lastSeenAt, savedAt: lastSeenAt }
  live.set(entry.runId, entry)
  /* the run of a card is its own execution: the writes name it, and a person reviews its frames.
     Nobody reviews those of an ask, whose comments are solved one by one */
  if (entry.isClaim && runs.getRun(entry.runId)?.taskId) runFrames.openExecution(entry.runId, [entry.runId])
  return entry
}

/** A claim's row write; one that fails is logged, the claim goes on in memory. */
function saveClaim(what: string, write: () => Promise<void>) {
  write().catch((err: unknown) => console.error(`[external-runs] could not ${what} a claim`, err))
}

function drop(entry: LiveRun) {
  live.delete(entry.runId)
  if (!entry.isClaim) return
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

export function leaveNote(note: RunNote) {
  notes = [...notes.filter((n) => n.runId !== note.runId), note].slice(-NOTES_KEPT)
}

/** The agent called a tool on this canvas: its claim is still alive. A tool that is not told
 *  the name of its caller speaks for every agent of the account, and says nothing of the
 *  `connection` of one of them. */
export function seen(canvasId: string, agent: string | undefined, account?: string, connection?: string) {
  if (agent === undefined && account === undefined) return
  for (const entry of live.values()) {
    const isHis =
      agent === undefined
        ? entry.canvasId === canvasId && entry.ownerId === account
        : isOf(entry, canvasId, agent, account)
    if (!isHis) continue
    if (agent !== undefined && connection !== undefined) entry.connection = connection
    stayAlive(entry, Date.now())
  }
}

function stayAlive(entry: LiveRun, now: number) {
  entry.lastSeenAt = now
  if (!entry.isClaim || now - entry.savedAt < CLAIM_SAVE_MS) return
  entry.savedAt = now
  saveClaim('renew', () => queueDeps.renewClaim(entry.runId, entry.agent, now + CLAIM_IDLE_MS))
}

const isIdle = (entry: LiveRun, now: number) => entry.isClaim === true && now - entry.lastSeenAt >= CLAIM_IDLE_MS

/** The claims whose agent has been silent for CLAIM_IDLE_MS or more. */
export function idleClaims(now = Date.now()): { canvasId: string; agent: string }[] {
  return [...live.values()].filter((entry) => isIdle(entry, now)).map(({ canvasId, agent }) => ({ canvasId, agent }))
}

/** Let these agents go, silent for too long unless `why` says otherwise. The caller puts what they
 *  held, by the ids of the runs, back in the queue; a note waits for each in case it comes back. */
function letGo(entries: readonly LiveRun[], why = 'you were silent for over ten minutes'): string[] {
  for (const entry of entries) {
    const { runId, canvasId, agent, ownerId } = entry
    const isCard = runs.getRun(runId)?.taskId !== undefined
    closeStep(entry)
    drop(entry)
    leaveNote({
      canvasId,
      agent,
      ...(ownerId ? { ownerId } : {}),
      runId,
      text: isCard
        ? `CARD RELEASED: ${why}, so run ${runId} went back to the queue for another agent. ` +
          `Stop working on it. If it is still queued, you may claim it again with claim_card.`
        : `COMMENTS RELEASED: ${why}, so the comments of run ${runId} wait for you again. ` +
          `Take them again with get_review before you go on.`,
    })
  }
  return entries.map(({ runId }) => runId)
}

/** Let every agent go that has been silent for too long: the runs that they held. */
export const releaseIdle = (now = Date.now()): string[] =>
  letGo([...live.values()].filter((entry) => isIdle(entry, now)))

/** A connection was taken away: its agent lets go of the comments it had, and the runs are
 *  returned. A card stays with it until it has been silent for CLAIM_IDLE_MS. */
export const releaseConnection = (connection: string): string[] =>
  letGo(
    [...live.values()].filter((entry) => entry.connection === connection && runs.getRun(entry.runId)?.asked),
    'your connection was taken away',
  )

/** The run an agent's status lines and frame edits feed now. */
export function liveRunOf(canvasId: string, agent: string, account?: string): Run | undefined {
  const entry = liveOf(canvasId, agent, account)
  return entry ? runs.getRun(entry.runId) : undefined
}

/**
 * An outside agent posted a status. A non-empty one becomes a step of its
 * live run, opening an `external` run when it has none; an empty one closes
 * the step and ends an external run `done` (what it claimed goes on).
 * Returns the run it fed.
 */
export function agentStatus(ref: AgentRef, status: string): Run | undefined {
  if (!isOutsideName(ref.agent)) return undefined
  const clean = status.trim()
  const { userId } = ref.owner
  const current = liveOf(ref.canvasId, ref.agent, userId)
  if (!clean) {
    if (!current) return undefined
    closeStep(current)
    if (!current.isClaim) runs.moveRun(current.runId, 'done')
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
  if (notes.some((note) => isOf(note, ref.canvasId, ref.agent, userId))) return undefined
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
    ...(userId ? { ownerId: userId } : {}),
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
  { account, ...details }: { name?: string; created?: boolean; account?: string } = {},
) {
  const entry = liveOf(canvasId, agent, account)
  if (!entry || entry.touched.has(frameId)) return
  entry.touched.add(frameId)
  runs.touchFrame(entry.runId, frameId, details)
}

/** The run an agent claimed on a canvas and still holds, if any: the one thing it has in hand. */
export function claimOf(canvasId: string, agent: string, account?: string): Run | undefined {
  const entry = liveOf(canvasId, agent, account)
  return entry?.isClaim ? runs.getRun(entry.runId) : undefined
}

/** What an agent has to do before it can take anything else. */
export const howToEnd = (inHand: Run): string =>
  inHand.taskId ? 'Call finish_card for it first.' : 'Close each of its comments with resolve_comment first.'

/** Who holds a claimed run, while it is held. */
export function holderOf(runId: string): { agent: string; ownerId?: string } | undefined {
  const entry = live.get(runId)
  if (!entry?.isClaim) return undefined
  return { agent: entry.agent, ...(entry.ownerId ? { ownerId: entry.ownerId } : {}) }
}

/**
 * An outside agent is about to take a card or an ask: the external run it had
 * open ends `done` (it moved on), and from now on its status lines and frame
 * edits feed the run it takes. The caller moves that run to running.
 */
export function claim(ref: AgentRef, runId: string) {
  const current = liveOf(ref.canvasId, ref.agent, ref.owner.userId)
  if (current && !current.isClaim) {
    closeStep(current)
    runs.moveRun(current.runId, 'done')
  }
  const entry = track({
    runId,
    canvasId: ref.canvasId,
    agent: ref.agent,
    ...(ref.owner.userId ? { ownerId: ref.owner.userId } : {}),
    isClaim: true,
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
 * An ask whose claim was not written yet counts from when it was taken.
 */
export function hydrateClaims(rows: readonly LeaseRow[]) {
  for (const row of rows) {
    const run = runs.getRun(row.id)
    if (!row.claimedBy || run?.state !== 'running' || !(run.taskId || isOutsideAsk(run)) || live.has(row.id)) continue
    const ownerId = claimUser(row.leaseOwner)
    track(
      {
        runId: row.id,
        canvasId: run.canvasId,
        agent: row.claimedBy,
        ...(ownerId ? { ownerId } : {}),
        isClaim: true,
        touched: new Set(),
      },
      row.leaseUntil - CLAIM_IDLE_MS,
    )
  }
  for (const run of runs.allOpenRuns()) {
    if (run.state !== 'running' || !isOutsideAsk(run) || live.has(run.id)) continue
    const { id: runId, canvasId, agent, asked, startedAt } = run
    const ownerId = asked?.account
    track({ runId, canvasId, agent, ...(ownerId ? { ownerId } : {}), isClaim: true, touched: new Set() }, startedAt)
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
 * external run ends `done`. What it claimed stays with it until it has been
 * silent for CLAIM_IDLE_MS, since it is likely writing a large edit; past that
 * the runs it held are returned, for the caller to put back in the queue.
 */
export function agentLeft(canvasId: string, agent: string, now = Date.now()): string[] {
  const his = [...live.values()].filter((entry) => entry.canvasId === canvasId && entry.agent === agent)
  for (const entry of his) {
    if (entry.isClaim) continue
    closeStep(entry)
    drop(entry)
    runs.moveRun(entry.runId, 'done', { reason: `${agent} left the canvas.` })
  }
  return letGo(his.filter((entry) => isIdle(entry, now)))
}

/** The notes waiting for an agent, read once. */
export function takeNotes(canvasId: string, agent: string, account?: string): string[] {
  const his = notes.filter((note) => isOf(note, canvasId, agent, account))
  if (his.length) notes = notes.filter((note) => !his.includes(note))
  return his.map((note) => note.text)
}

/** Forget the notes about one run (the agent already learned it another way). */
export function dropNotes(runId: string) {
  notes = notes.filter((note) => note.runId !== runId)
}

/** What an agent reads once a person stopped its run. */
export function stopNote(run: Run, by: string | undefined): string {
  const after = run.taskId
    ? ', and do not call finish_card for it.'
    : run.asked
      ? '. Its comments that are not solved stay open: do not resolve them.'
      : '.'
  return (
    `RUN STOPPED: run ${run.id} (“${run.title}”) was stopped${by ? ` by ${by}` : ''}: stop working on it. ` +
    `The work done so far stays as it is; do not undo it${after}`
  )
}

/* A run whose work ends or goes back to the queue stops being fed. A Stop,
   from whichever route, leaves the agent a note for its next tool result. */
runs.onRunMoved((run, _from, options) => {
  /* an ask that is over does not wait for the agent that let it go */
  if (run.asked && isWorkOver(run.state)) dropNotes(run.id)
  const entry = live.get(run.id)
  /* an ask that waits for a person's answer is in nobody's hand: its agent may take something else */
  const isWaiting = run.asked !== undefined && run.state === 'needs_input'
  if (!entry || (run.state !== 'queued' && !isWaiting && !isWorkOver(run.state))) return
  drop(entry)
  /* an ask that has nothing left to do is over, and nobody stopped it */
  if (run.state !== 'stopped' || (run.asked && !options.by)) return
  const { canvasId, agent, ownerId } = entry
  const text = stopNote(run, options.by)
  leaveNote({ canvasId, agent, ...(ownerId ? { ownerId } : {}), runId: run.id, text })
})

/** Forget everything (tests). */
export function _resetExternalRuns() {
  live.clear()
  notes = []
}
