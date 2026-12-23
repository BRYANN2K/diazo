import {
  isDecidable,
  type ReviewDecision,
  type Run,
  type RunFrame,
  type RunFrames as ReadFrames,
} from '../../shared/runs'
import type { RollbackResult } from '../../shared/runReplay'
import type { Canvas, Frame } from '../../shared/types'
import { ApiError, api } from './api'
import { deleteFramesTracked, historyEpoch, recordServerChange, trackSave, type ReviewStep } from './history'
import { t } from './i18n'
import { isPending, settledWith, splitFrames, type Decision, type Settled } from './runFrames'
import { useStore } from './store'

/**
 * Decisions on what a run left (docs/runs.md, Review), the same wherever one
 * is taken: in Ask, on the run's page, or by deleting a frame an agent made
 * and nobody had looked at. What a revert takes back is one undo step.
 */

/** A revert would lose what was written over these since the run. */
export class EditedSinceError extends Error {
  constructor(readonly names: readonly string[]) {
    super('frames were edited since the run')
  }
}

const refusal = (err: unknown) => (err instanceof ApiError && err.status === 409 ? err.body : undefined)

/** The server would not take a decision as things are now. */
export const isRefused = (err: unknown) => refusal(err) !== undefined

/** Why a decision did not go through, in words: the server's own are for who
 *  reads its log. */
export function decisionProblem(err: unknown): string {
  const why = refusal(err)
  if (!why) return t('panels.runDecisionFailed')
  return t(why.lost ? 'panels.runDecisionLost' : 'panels.runDecisionLate')
}

/* ---- the frames ---- */

/** How long an answer about a run may take before one goes on without it. */
const READ_MS = 10_000

function within<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: number | undefined
  const late = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => reject(new Error('It took too long.')), ms)
  })
  return Promise.race([work, late]).finally(() => window.clearTimeout(timer))
}

/** The frames a run left. One that another run changed and somebody put back
 *  since is as this run left it: nobody edited it. */
export async function readRunFrames(runId: string): Promise<RunFrame[]> {
  const { frames } = await within(api.getRunFrames(runId), READ_MS)
  return Promise.all(frames.map(async (frame) => ((await isAsLeft(frame)) ? { ...frame, editedSince: false } : frame)))
}

async function isAsLeft(frame: RunFrame): Promise<boolean> {
  const { frameId, afterVersionId, editedSince } = frame
  if (!editedSince || !afterVersionId || !isPending(frame)) return false
  const live = useStore.getState().canvas?.frames.find(({ id }) => id === frameId)
  if (!live) return false
  try {
    const [left, { html }] = await Promise.all([
      api.frameVersion(frameId, afterVersionId),
      live.htmlDeferred ? api.frame(frameId) : live,
    ])
    return left.html === html && left.width === live.width && left.height === live.height
  } catch {
    return false
  }
}

/** The canvas with the markup of every frame that may hold a component the
 *  run made: the pages nobody opened come without theirs. */
async function withMarkup(run: Run): Promise<Canvas | null> {
  const { canvas } = useStore.getState()
  if (!canvas) return null
  const frames = canvas.frames.map((frame) =>
    frame.htmlDeferred && frame.updatedAt >= run.createdAt ? api.frame(frame.id).catch(() => frame) : frame,
  )
  return { ...canvas, frames: await Promise.all(frames) }
}

/* ---- a decision ---- */

export interface Decided {
  run: Run
  frames: RunFrame[]
  restored: RollbackResult['restored']
  deleted: Frame[]
}

/** Decide on the frames of a run, with what goes with them (settledWith).
 *  Nothing when none of them waits. `recordDecided` makes it one undo step. */
export async function decideFrames(
  run: Run,
  frames: readonly RunFrame[],
  /** `force`: over what was edited since */
  { force = false, ...asked }: Decision & { force?: boolean },
): Promise<Decided | undefined> {
  const { decision } = asked
  const canvas = decision === 'revert' ? await withMarkup(run) : useStore.getState().canvas
  if (!canvas) return undefined
  const { keep, revert } = settledWith(run, asked, frames, canvas)
  const edited = frames.filter(({ frameId, editedSince }) => editedSince && revert.includes(frameId))
  if (edited.length && !force) throw new EditedSinceError(edited.map(({ name }) => name))

  /* the same work can answer several asks (the cards of one plan): kept for an
     earlier one, it is for this one too */
  const settled = decision === 'keep' && (await keepEarlier(run, new Set(keep)))
  const since = settled ? await within(api.getRunFrames(run.id), READ_MS).catch(() => undefined) : undefined
  let decided: Decided | undefined = since && { ...since, restored: [], deleted: [] }
  for (const call of callsFor({ keep, revert }, since?.frames ?? frames)) {
    const { restored, deleted, ...now } = await decideOnce(run.id, { ...call, force })
    decided = {
      ...now,
      restored: [...(decided?.restored ?? []), ...restored],
      deleted: [...(decided?.deleted ?? []), ...deleted],
    }
  }
  if (!decided) return undefined
  /* undo shows the last one: the page, not a component made for it */
  const parts = new Set(splitFrames(frames, canvas.components).parts.map(({ frameId }) => frameId))
  decided.deleted.sort((a, b) => Number(parts.has(b.id)) - Number(parts.has(a.id)))
  const s = useStore.getState()
  /* another canvas is open by now */
  if (s.canvas?.id !== canvas.id) return decided
  for (const { frame } of decided.restored) s.upsertFrame(frame)
  for (const { id } of decided.deleted) s.removeFrame(id)
  s.upsertRun(decided.run)
  if (decided.deleted.length) void endEmptied(run.id, new Set(decided.deleted.map(({ id }) => id)))
  return decided
}

type Call = Parameters<typeof api.decideRunFrames>[1]

/** The requests a decision takes: one for each frame, the last one for all that
 *  is left when it is about all of them. */
function callsFor({ keep, revert }: Settled, frames: readonly RunFrame[]): Call[] {
  const kept = new Set(frames.flatMap(({ frameId, decision }) => (decision === 'kept' ? [frameId] : [])))
  const waits = new Set(frames.filter(isPending).map(({ frameId }) => frameId))
  const each = (decision: ReviewDecision, ids: readonly string[]): Call[] => {
    const isRest = ids.length > 0 && ids.length === waits.size && ids.every((id) => waits.has(id))
    for (const id of ids) waits.delete(id)
    return isRest ? [{ decision }] : ids.map((frameId) => ({ decision, frameId }))
  }
  const toKeep = keep.filter((id) => !kept.has(id))
  return [...each('keep', toKeep), ...each('revert', revert)]
}

/** The server takes a version put back since the run for an edit: it is asked
 *  again when there is none. */
async function decideOnce(runId: string, call: Call): Promise<ReadFrames & RollbackResult> {
  try {
    return await api.decideRunFrames(runId, call)
  } catch (err) {
    if (!refusal(err)?.conflicts) throw err
    const waits = (await readRunFrames(runId)).filter(isPending)
    const edited = waits.filter(
      ({ frameId, editedSince }) => editedSince && (!call.frameId || frameId === call.frameId),
    )
    if (edited.length) throw new EditedSinceError(edited.map(({ name }) => name))
    return api.decideRunFrames(runId, { ...call, force: true })
  }
}

/**
 * A frame is kept as it is now, with what earlier runs had made of it: nobody
 * has to go back and say so for each of them. A run whose screens are all kept
 * that way is kept whole, the components it made for them too. One somebody
 * decided on meanwhile stays as they left it. They are settled first, so that
 * none comes up to be decided on as the last one goes. False when there was none.
 */
async function keepEarlier(run: Run, kept: ReadonlySet<string>): Promise<boolean> {
  const { runs, canvas } = useStore.getState()
  const waiting = runs.filter(
    ({ id, state, createdAt, frameIds }) =>
      id !== run.id && state === 'needs_review' && createdAt <= run.createdAt && frameIds.some((one) => kept.has(one)),
  )
  if (!waiting.length) return false
  const keep = async ({ id }: Run) => {
    const { frames } = await within(api.getRunFrames(id), READ_MS)
    const left = splitFrames(frames, canvas?.components)
      .screens.filter(isPending)
      .map(({ frameId }) => frameId)
    if (left.every((frameId) => kept.has(frameId))) return api.decideRunFrames(id, { decision: 'keep' })
    for (const frameId of left.filter((one) => kept.has(one)))
      await api.decideRunFrames(id, { decision: 'keep', frameId })
  }
  await Promise.allSettled(waiting.map(keep))
  return true
}

/**
 * A page that goes takes the review of every ask that had worked on it with
 * it, and the server only ends the one it was asked about. An ask with nothing
 * left to decide on is over; with something left, it goes on waiting.
 */
async function endEmptied(runId: string, gone: ReadonlySet<string>): Promise<void> {
  const others = useStore
    .getState()
    .runs.filter(
      ({ id, state, frameIds }) => id !== runId && state === 'needs_review' && frameIds.some((one) => gone.has(one)),
    )
  const end = async ({ id }: Run) => {
    const { run, frames } = await within(api.getRunFrames(id), READ_MS)
    /* nothing is kept by this, since nothing is left: it ends the review */
    if (run.state === 'needs_review' && !frames.some(isPending)) await api.decideRunFrames(id, { decision: 'keep' })
  }
  await Promise.allSettled(others.map(end))
}

/* ---- in the history ---- */

/** An undo pressed meanwhile is about this decision: it waits for it, though
 *  not for an answer that never comes. */
export function holdUndo(work: Promise<unknown>) {
  trackSave(within(work, READ_MS))
}

/** What was taken back, as one undo step, with the frames deleted beside it;
 *  a notice says it and offers it back. */
export function recordDecided(
  all: readonly Decided[],
  {
    since,
    alsoDeleted = [],
    quiet = false,
  }: {
    /** the history when it was asked (historyEpoch): on another canvas since,
     *  it is not a step of that one */
    since: number
    alsoDeleted?: readonly Frame[]
    quiet?: boolean
  },
) {
  if (historyEpoch() !== since) return
  const restored = all.flatMap((one) => one.restored)
  const deleted = [...alsoDeleted, ...all.flatMap((one) => one.deleted)]
  const versions = new Map(
    all.flatMap(({ frames }) =>
      frames.flatMap(({ frameId, afterVersionId }) => (afterVersionId ? [[frameId, afterVersionId] as const] : [])),
    ),
  )
  const reviews = all.map((one): ReviewStep => ({
    runId: one.run.id,
    frameIds: [...one.restored.map(({ frame }) => frame.id), ...one.deleted.map(({ id }) => id)],
  }))
  if (!recordServerChange(restored, deleted, { versions, reviews }) || quiet) return
  const what = restored.length ? 'panels.runFrameReverted' : 'panels.runFrameDiscarded'
  useStore.getState().pushNotice(t(what), { undo: true })
}

/* ---- deleting a frame by hand ---- */

/** The frames on their way out: another press before they are gone is about
 *  the same deletion. */
const leaving = new Set<string>()

/**
 * Delete frames, whatever asked for it: a key, a menu, Layers, the properties.
 * One an agent made that still waits to be decided on is discarded, as in its
 * review: the components made for it go too (they stay when it is `cut`, to be
 * put elsewhere), and undo brings it all back. The lot is one undo step.
 */
export function deleteFrames(asked: readonly Frame[], { cut = false }: { cut?: boolean } = {}) {
  const frames = asked.filter(({ id }) => !leaving.has(id))
  const waiting = new Map<Run, Frame[]>()
  const plain: Frame[] = []
  for (const frame of frames) {
    const run = reviewOf(frame.id)
    if (run) waiting.set(run, [...(waiting.get(run) ?? []), frame])
    else plain.push(frame)
  }
  if (!waiting.size) return deleteFramesTracked(plain)
  for (const { id } of frames) leaving.add(id)
  const work = within(discard(waiting, plain, cut), READ_MS)
  trackSave(work)
  void work.catch(console.error).then(() => frames.forEach(({ id }) => leaving.delete(id)))
}

/** The run that made a frame nobody has decided on. */
function reviewOf(frameId: string): Run | undefined {
  const { runs, pendingFrames } = useStore.getState()
  return runs.find(({ id, state }) => isDecidable(state) && pendingFrames[id]?.[frameId] === 'created')
}

async function discard(waiting: ReadonlyMap<Run, readonly Frame[]>, plain: readonly Frame[], cut: boolean) {
  const since = historyEpoch()
  const alsoDeleted: Frame[] = []
  const remove = (frame: Frame) => {
    alsoDeleted.push(frame)
    api.deleteFrame(frame.id).catch(console.error)
  }
  plain.forEach(remove)
  const all = await Promise.all(
    [...waiting].map(async ([run, frames]) => {
      const chosen = frames.map(({ id }) => id)
      const decided = await readRunFrames(run.id)
        .then((left) => decideFrames(run, left, { decision: 'revert', chosen, cut, force: true }))
        .catch((err: unknown) => console.error(err))
      /* what its review did not take goes all the same */
      const gone = new Set(decided?.deleted.map(({ id }) => id))
      frames.filter(({ id }) => !gone.has(id)).forEach(remove)
      return decided ?? []
    }),
  )
  const decided = all.flat()
  recordDecided(decided, { since, alsoDeleted, quiet: cut || !decided.length })
}
