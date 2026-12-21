import { store } from './store.ts'
import * as actions from './actions.ts'
import * as runs from './runs.ts'
import * as runFrames from './runFrames.ts'
import * as runLifecycle from './runLifecycle.ts'
import { RollbackConflictError, replayDeps, revertChanges, rollbackRun, seenDesigns } from './runReplay.ts'
import type { RunFrameRecord } from './runFrames.ts'
import type { Actor } from '../shared/types.ts'
import { frameChange, type RollbackResult, type RunFrameChange } from '../shared/runReplay.ts'
import { isDecidable, type ReviewDecision, type Run, type RunFrame, type RunFrames } from '../shared/runs.ts'

/**
 * A person's review of what a run changed, frame by frame (docs/runs.md,
 * Review). Keeping records the decision and leaves the frame alone; reverting
 * puts it back as it was before the run, or removes it when the run created
 * it, through the same code as the rollback of a whole run (server/
 * runReplay.ts).
 */

/** The run does not take decisions in the state it is in. */
export class NotDecidableError extends Error {
  constructor(readonly run: Run) {
    super(`the run is ${run.state}`)
  }
}

/** The run left no such frame on the canvas. */
export class FrameNotTouchedError extends Error {}

/** Somebody decided on the frame already. */
export class AlreadyDecidedError extends Error {
  constructor(readonly record: RunFrameRecord) {
    super(`the frame was ${record.decision} by ${record.decidedBy?.name ?? 'someone'}`)
  }
}

/** The version a revert needs is gone. */
export class LostStateError extends Error {
  constructor(readonly frames: RunFrameChange[]) {
    super('the state before the run is gone')
  }
}

/** What a route answers when a decision is refused; undefined for an error
 *  that is no refusal. */
export function refusalOf(err: unknown): { status: number; body: Record<string, unknown> } | undefined {
  if (err instanceof FrameNotTouchedError) return { status: 404, body: { error: err.message } }
  if (err instanceof NotDecidableError)
    return { status: 409, body: { error: err.message, state: err.run.state, run: err.run } }
  if (err instanceof AlreadyDecidedError) {
    const { decision, decidedBy, decidedAt } = err.record
    return { status: 409, body: { error: err.message, decision, decidedBy: decidedBy?.name, decidedAt } }
  }
  const named = (frames: readonly RunFrameChange[]) => frames.map(({ frameId, name }) => ({ frameId, name }))
  if (err instanceof LostStateError) return { status: 409, body: { error: err.message, lost: named(err.frames) } }
  if (err instanceof RollbackConflictError)
    return {
      status: 409,
      body: { error: 'Some frames were edited since this run', conflicts: named(err.frames) },
    }
  return undefined
}

export interface DecisionInput {
  decision: ReviewDecision
  /** one frame, or every frame still pending */
  frameId?: string
  force?: boolean
  by: { userId: string; name: string }
  actor: Actor
}

/** What a decision answers: the run and its frames as they are now, and what
 *  a revert put back or removed, for the client's undo. */
export type DecisionResult = RunFrames & RollbackResult

/** The frames a run touched, first touched first, as a person reviews them. */
export async function reviewFrames(runId: string): Promise<RunFrame[]> {
  const records = await runFrames.runFrameRecords(runId)
  return Promise.all(
    records.map(async (record): Promise<RunFrame> => {
      const change = await changeOf(record)
      return {
        frameId: record.frameId,
        name: change.name,
        exists: change.exists,
        change: record.created ? 'created' : 'changed',
        decision: record.decision,
        ...(change.beforeVersionId ? { beforeVersionId: change.beforeVersionId } : {}),
        ...(change.afterVersionId ? { afterVersionId: change.afterVersionId } : {}),
        editedSince: change.editedSince,
        ...(record.decidedBy ? { decidedBy: record.decidedBy.name } : {}),
        ...(record.decidedAt !== undefined ? { decidedAt: record.decidedAt } : {}),
      }
    }),
  )
}

async function changeOf(record: RunFrameRecord): Promise<RunFrameChange> {
  const live = store.getFrame(record.frameId)
  const noted = {
    /* a claimed run's writes and the reverts of its frames carry the run's own id */
    ids: [record.runId, ...record.executions],
    created: record.created,
    ...(record.beforeVersionId ? { beforeVersionId: record.beforeVersionId } : {}),
    ...(record.afterVersionId ? { afterVersionId: record.afterVersionId } : {}),
  }
  const frame = { id: record.frameId, name: live?.name ?? record.name, exists: Boolean(live) }
  return frameChange(noted, frame, await replayDeps.versions(record.frameId))
}

/* decisions on one canvas happen one after the other: two people pressing at
   once must not both revert the same frame */
const turns = new Map<string, Promise<unknown>>()

function inTurn<T>(canvasId: string, work: () => Promise<T>): Promise<T> {
  const turn = (turns.get(canvasId) ?? Promise.resolve()).then(work, work)
  turns.set(canvasId, turn)
  const done = () => {
    if (turns.get(canvasId) === turn) turns.delete(canvasId)
  }
  turn.then(done, done)
  return turn
}

/** Decide on one frame of the run, or on all of those still pending. The last
 *  one ends a run that waited for its review. */
export function decide(run: Run, input: DecisionInput): Promise<DecisionResult> {
  return inTurn(run.canvasId, () => decideNow(run.id, input))
}

async function decideNow(runId: string, input: DecisionInput): Promise<DecisionResult> {
  const requireDecidable = (): Run => {
    const run = runs.getRun(runId)
    if (!run) throw new FrameNotTouchedError('no such run')
    if (!isDecidable(run.state)) throw new NotDecidableError(run)
    return run
  }
  await runs.holdRun(runId)
  const { canvasId } = requireDecidable()
  const seen = seenDesigns(canvasId)
  const chosen = choose(await runFrames.runFrameRecords(runId), input.frameId)
  const shared = await sharedRecords(chosen)
  let result: RollbackResult = { restored: [], deleted: [] }
  const removed = new Map<string, runFrames.RemovedFrame>()
  if (input.decision === 'revert') {
    const changes = await Promise.all(chosen.map(changeOf))
    const lost = changes.filter((change) => change.exists && !change.created && !change.beforeVersionId)
    if (lost.length) throw new LostStateError(lost)
    /* a write the revert sets off elsewhere (a component's main put back) is
       this run's, not somebody's edit of the frames it left */
    const actor = { ...input.actor, runId }
    result = await revertChanges(changes, seen, actor, {
      force: input.force ?? false,
      check: () => void requireDecidable(),
      remove: (frameId) => {
        const taken = actions.removeCreatedFrame(frameId, actor)
        if (taken) removed.set(frameId, taken.removed)
        return taken?.frame
      },
    })
  } else requireDecidable()

  const replaced = new Map(result.restored.map((r) => [r.frame.id, r.replacedVersionId]))
  const affected = new Set([runId])
  for (const record of [...chosen, ...shared]) {
    /* the frame left the canvas meanwhile: whoever deleted it decided */
    const gone = removed.get(record.frameId)
    if (!gone && !store.getFrame(record.frameId)) continue
    const afterVersionId = gone?.versionId ?? replaced.get(record.frameId)
    note(record, input.decision, input.by, {
      ...(afterVersionId ? { afterVersionId } : {}),
      ...(gone ? { removed: gone } : {}),
    })
    affected.add(record.runId)
  }
  for (const id of affected) await runLifecycle.settleReview(id, input.by.name)
  return { run: runs.getRun(runId)!, frames: await reviewFrames(runId), ...result }
}

function choose(records: RunFrameRecord[], frameId: string | undefined): RunFrameRecord[] {
  if (frameId === undefined) return records.filter(runFrames.isUndecided)
  const record = records.find((r) => r.frameId === frameId)
  if (!record) throw new FrameNotTouchedError('the run did not touch this frame')
  if (record.decision !== 'pending') throw new AlreadyDecidedError(record)
  if (!store.getFrame(frameId)) throw new FrameNotTouchedError('the frame is no longer on the canvas')
  return [record]
}

/** The same frames under the other runs the same executions served: one
 *  decision counts for all of them. A run whose later stage wrote the frame
 *  again keeps its own decision to make. */
async function sharedRecords(chosen: readonly RunFrameRecord[]): Promise<RunFrameRecord[]> {
  const shared: RunFrameRecord[] = []
  for (const record of chosen) {
    for (const other of await runFrames.recordsOnFrame(record.frameId)) {
      if (other.runId === record.runId || other.decision !== 'pending' || !other.executions.length) continue
      if (!other.executions.every((id) => record.executions.includes(id))) continue
      if (!(await runs.holdRun(other.runId))) continue
      shared.push(other)
    }
  }
  return shared
}

function note(
  record: RunFrameRecord,
  decision: ReviewDecision,
  by: { userId?: string; name: string },
  revert: Pick<RunFrameRecord, 'afterVersionId' | 'removed'> = {},
) {
  runFrames.recordDecision(record, { decision: decision === 'keep' ? 'kept' : 'reverted', by, ...revert })
  runs.recordDecision(record.runId, { frameId: record.frameId, name: record.name, decision, by: by.name })
}

/** The rollback of one resident execution, from its replay. The frames it put
 *  back are decided: a review waiting on them must not ask again. */
export function rollBackExecution(
  canvasId: string,
  executionId: string,
  { by, actor, force }: Pick<DecisionInput, 'by' | 'actor' | 'force'>,
): Promise<RollbackResult | undefined> {
  return inTurn(canvasId, async () => {
    const result = await rollbackRun(canvasId, executionId, actor, { force: force ?? false })
    for (const { frame, replacedVersionId } of result?.restored ?? []) {
      for (const record of await runFrames.recordsOnFrame(frame.id)) {
        const whole = record.executions.length > 0 && record.executions.every((id) => id === executionId)
        if (record.decision !== 'pending' || !whole || !(await runs.holdRun(record.runId))) continue
        note(record, 'revert', by, replacedVersionId ? { afterVersionId: replacedVersionId } : {})
        await runLifecycle.settleReview(record.runId, by.name)
      }
    }
    return result
  })
}
