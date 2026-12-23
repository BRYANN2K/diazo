import { INSTANCE_ATTR } from '../../shared/components'
import {
  isOpen,
  reviewOutcome,
  type PendingFrames,
  type ReviewDecision,
  type Run,
  type RunEvent,
  type RunFrame,
  type RunOutcome,
} from '../../shared/runs'
import type { Canvas, Frame } from '../../shared/types'

/** Nobody has decided on it, and it is still there to decide on. */
export const isPending = (frame: RunFrame) => frame.decision === 'pending' && frame.exists

export interface SplitFrames {
  /** what was asked for */
  screens: readonly RunFrame[]
  /** the components the run made for it */
  parts: readonly RunFrame[]
}

/** The frames of a run, the components it made on the way apart. One it changed
 *  is on other pages too, and stays with the screens; with nothing but
 *  components, they are what was asked for. */
export function splitFrames(frames: readonly RunFrame[], components: Canvas['components']): SplitFrames {
  const mains = new Set(components?.map(({ mainFrameId }) => mainFrameId))
  const isPart = ({ frameId, change }: RunFrame) => change === 'created' && mains.has(frameId)
  const screens = frames.filter((frame) => !isPart(frame))
  return screens.length ? { screens, parts: frames.filter(isPart) } : { screens: frames, parts: [] }
}

/* ---- what a decision settles ---- */

/** What one decision settles, by frame id. */
export interface Settled {
  keep: string[]
  revert: string[]
}

export interface Decision {
  decision: ReviewDecision
  /** the frames decided on; every one that waits, without */
  chosen?: readonly string[]
  /** they are taken off to be put elsewhere */
  cut?: boolean
}

/**
 * The frames that go with a decision. The components a run made for its
 * screens are not decided on by themselves: they go with the last screen that
 * waits. When it goes, one that a frame left on the canvas uses stays, and all
 * of them do when it was cut.
 */
export function settledWith(
  run: Pick<Run, 'createdAt'>,
  { decision, chosen, cut = false }: Decision,
  frames: readonly RunFrame[],
  canvas: Pick<Canvas, 'components' | 'frames'>,
): Settled {
  const ids = (some: readonly RunFrame[]) => some.filter(isPending).map(({ frameId }) => frameId)
  const split = splitFrames(frames, canvas.components)
  const screens = ids(split.screens)
  const asked = chosen ? ids(frames).filter((id) => chosen.includes(id)) : screens
  const takesParts = !chosen || (asked.some((id) => screens.includes(id)) && screens.every((id) => asked.includes(id)))
  const parts = takesParts ? ids(split.parts).filter((id) => !asked.includes(id)) : []
  if (decision === 'keep') return { keep: [...asked, ...parts], revert: [] }

  const going = new Set(cut ? asked : [...asked, ...parts])
  const inUse = (part: string) => {
    const made = (canvas.components ?? []).filter(({ mainFrameId }) => mainFrameId === part)
    return canvas.frames.some((frame) => !going.has(frame.id) && made.some(({ id }) => uses(frame, id, run.createdAt)))
  }
  /* one that stays may hold another */
  for (let stay = parts; stay.length;) {
    stay = parts.filter((part) => going.has(part) && inUse(part))
    for (const part of stay) going.delete(part)
  }
  return { keep: parts.filter((part) => !going.has(part)), revert: [...asked, ...parts].filter((id) => going.has(id)) }
}

/** Whether a frame may hold a component made since then: one whose markup is
 *  not here yet does, unless it is older. */
function uses(frame: Frame, componentId: string, since: number): boolean {
  if (frame.htmlDeferred) return frame.updatedAt >= since
  return frame.html.includes(`${INSTANCE_ATTR}="${componentId}"`)
}

/* ---- where a review stands ---- */

/** The frames whose revert was undone here, by run id. The server keeps the
 *  decision; the canvas has them back. */
export type UndoneReviews = Readonly<Record<string, readonly string[]>>

/** How a review ended, as the canvas shows it. */
export type RunEnd = RunOutcome | 'discarded'

interface ReviewSource {
  canvas: Canvas | null
  undone: UndoneReviews
  runEvents: Readonly<Record<string, readonly RunEvent[]>>
}

/** Discarded: what was reverted had been made by the run, and is off the
 *  canvas, not back as it was. */
export function runEnd(
  { id, outcome, frameIds }: Pick<Run, 'id' | 'outcome' | 'frameIds'>,
  { canvas, undone, runEvents }: ReviewSource,
): RunEnd | undefined {
  const back = undone[id] ?? []
  const events = runEvents[id] ?? []
  const end = outcome && back.length ? endWith(back, events) : outcome
  if (end !== 'reverted' || !canvas) return end
  const reverted = events.flatMap(({ type, payload }) =>
    type === 'review_decision' && payload.decision === 'revert' ? [payload.frameId] : [],
  )
  /* a page that has just opened holds no event: every frame the run names,
     the ones it was only about too */
  return (reverted.length ? reverted : frameIds).every((frameId) => isMade(frameId, events, canvas)) ? 'discarded' : end
}

/** Whether the run had made a frame that was reverted: its events say so, or
 *  else the frame is gone. */
function isMade(frameId: string, events: readonly RunEvent[], canvas: Canvas): boolean {
  const touches = events.flatMap(({ type, payload }) =>
    type === 'frame_touched' && payload.frameId === frameId ? [payload.created === true] : [],
  )
  return touches.length ? touches.includes(true) : !canvas.frames.some(({ id }) => id === frameId)
}

function endWith(back: readonly string[], events: readonly RunEvent[]): RunOutcome | undefined {
  const decided = new Map(back.map((id) => [id, 'kept' as const]))
  const others = events.flatMap(({ type, payload }) =>
    type === 'review_decision' && !decided.has(payload.frameId)
      ? [payload.decision === 'keep' ? ('kept' as const) : ('reverted' as const)]
      : [],
  )
  return reviewOutcome([...decided.values(), ...others])
}

/** The frames of a run, the ones brought back since as they are. */
export function withUndone(frames: readonly RunFrame[], back: readonly string[] = []): readonly RunFrame[] {
  if (!back.length) return frames
  return frames.map((frame) =>
    frame.decision === 'reverted' && back.includes(frame.frameId) ? { ...frame, decision: 'kept' } : frame,
  )
}

/** A review that goes with a newer one: an ask sent since is at work on every
 *  screen it left, or left them to its own review. What is decided there
 *  settles both (runReview.ts). */
export function isTakenOver(
  run: Run,
  { runs, canvas, pendingFrames }: { runs: readonly Run[]; canvas: Canvas | null; pendingFrames: PendingFrames },
): boolean {
  if (run.state !== 'needs_review' || !canvas) return false
  /* the frames a run names are also the ones it was only about: what it left
     is what the room says still waits */
  const leftBy = ({ id, state, frameIds }: Run) =>
    state === 'needs_review' && pendingFrames[id] ? Object.keys(pendingFrames[id]) : frameIds
  const mains = new Set(canvas.components?.map(({ mainFrameId }) => mainFrameId))
  const left = leftBy(run).filter((id) => canvas.frames.some((frame) => frame.id === id))
  const screens = left.filter((id) => !mains.has(id))
  const since = runs.filter(({ createdAt, state }) => createdAt > run.createdAt && isOpen(state))
  const asked = screens.length ? screens : left
  return asked.length > 0 && asked.every((id) => since.some((newer) => leftBy(newer).includes(id)))
}
