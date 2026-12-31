import { createHash } from 'node:crypto'
import * as actions from './actions.ts'
import { loggable } from './db/failure.ts'
import * as persist from './db/persist.ts'
import * as runFrames from './runFrames.ts'
import * as runs from './runs.ts'
import { store } from './store.ts'
import { agentWork } from '../shared/agentWork.ts'
import { isSameAgent } from '../shared/asks.ts'
import type { PutBackFacts, PutBackRefusal } from '../shared/putBack.ts'
import { commentFrameId } from '../shared/reviewInk.ts'
import type { RollbackResult } from '../shared/runReplay.ts'
import type { Actor, ElementComment, Frame, FrameVersion, FrameVersionInfo } from '../shared/types.ts'

/**
 * Put back the page as it was before a comment that an agent did (docs/runs.md, The page before a
 * comment). All the frames of the comment go back together and the comment is open again, or
 * nothing moves. What this takes away with it is read first and told: the comments done since on
 * the same frames, who changed a frame since, and the comments of a frame that goes away.
 *
 * The database is read first. Then everything is checked and written without waiting for anything,
 * so nothing gets in between.
 */

export class PutBackRefused extends Error {
  constructor(readonly refusal: PutBackRefusal) {
    super(refusal.error)
  }
}

export interface Presser {
  userId: string
  name: string
  actor: Actor
}

type Before = persist.CommentBefore

interface Plan {
  asked: ElementComment[]
  /** every comment that goes back, the ones asked for first */
  comments: ElementComment[]
  /** each frame with the earliest "before" of those comments on it */
  frames: Map<string, Before>
}

interface Page {
  history: FrameVersionInfo[]
  /** what the frame goes back to; none for a frame that goes away */
  target?: FrameVersion
}

interface Gathered {
  plan: Plan
  befores: ReadonlyMap<string, Before[]>
  pages: ReadonlyMap<string, Page>
}

/** When the state that a "before" holds was written. Before a frame was made there was none. */
const since = (before: Before): number => (before.created ? -Infinity : (before.savedAt ?? 0))

const isSolvedByAgent = (c: ElementComment): boolean =>
  !!c.resolvedAt && !!c.claimedBy && isSameAgent(c.resolvedBy, c.claimedBy)

/** The "befores" of one comment that can be used. Undefined when one of them is lost, or was put
 *  back already: then the comment cannot go back whole. */
function usable(befores: readonly Before[]): Before[] | undefined {
  const isLost = (b: Before) => b.isPutBack || (!b.created && (!b.versionId || !store.getFrame(b.frameId)))
  if (befores.some(isLost)) return undefined
  return befores.filter((b) => store.getFrame(b.frameId))
}

function plan(
  canvasId: string,
  commentIds: readonly string[],
  befores: ReadonlyMap<string, Before[]>,
): Plan | undefined {
  const roots = new Map(
    actions
      .getComments(canvasId)
      .filter((c) => !c.parentId)
      .map((c) => [c.id, c]),
  )
  const asked = commentIds.flatMap((id) => roots.get(id) ?? [])
  if (!asked.some(isSolvedByAgent)) return undefined
  const comments = new Map<string, ElementComment>()
  const frames = new Map<string, Before>()
  const take = (comment: ElementComment): boolean => {
    /* an open one that was put back already has nothing more to give */
    const mine = usable((befores.get(comment.id) ?? []).filter((b) => comment.resolvedAt || !b.isPutBack))
    if (!mine || (comment.resolvedAt && actions.whyStaysSolved(comment.id))) return false
    comments.set(comment.id, comment)
    for (const before of mine) {
      const held = frames.get(before.frameId)
      if (!held || since(before) < since(held)) frames.set(before.frameId, before)
    }
    return true
  }
  /* of one ask, one that a person solved stays solved */
  for (const comment of asked) if ((!comment.resolvedAt || isSolvedByAgent(comment)) && !take(comment)) return undefined
  const isSince = (comment: ElementComment) =>
    (befores.get(comment.id) ?? []).some((before) => {
      const target = frames.get(before.frameId)
      return !!target && !before.isPutBack && since(before) >= since(target)
    })
  for (let grew = true; grew;) {
    grew = false
    for (const comment of roots.values()) {
      if (comments.has(comment.id) || !isSolvedByAgent(comment) || !isSince(comment)) continue
      if (!take(comment)) return undefined
      grew = true
    }
  }
  return frames.size ? { asked, comments: [...comments.values()], frames } : undefined
}

/** What the canvas looks like to a plan: it must not move between the reading and the writing. */
function stampOf(canvasId: string): string {
  const frames = store.getCanvas(canvasId)?.frames ?? []
  const solved = actions.getComments(canvasId).filter((c) => c.resolvedAt)
  return JSON.stringify([
    frames.map((f) => [f.id, f.updatedAt, f.width, f.height, f.html.length, actions.designAuthor(f.id)?.at]),
    solved.map((c) => [c.id, c.resolvedAt]),
  ])
}

const TRIES = 5

/** Read what the plan needs, then hand it to `work` at once, on a canvas that has not moved
 *  since. Undefined when there is nothing to put back. */
async function withPlan<T>(
  canvasId: string,
  commentIds: readonly string[],
  work: (gathered: Gathered) => T,
): Promise<T | undefined> {
  for (let tries = 0; tries < TRIES; tries++) {
    const stamp = stampOf(canvasId)
    await runFrames.beforesKept()
    const rows = await persist.commentBefores(canvasId)
    const befores = new Map<string, Before[]>()
    for (const row of rows) befores.set(row.commentId, [...(befores.get(row.commentId) ?? []), row])
    const first = plan(canvasId, commentIds, befores)
    if (!first) return undefined
    const pages = new Map(
      await Promise.all(
        [...first.frames.values()].map(async ({ frameId, created, versionId }): Promise<[string, Page]> => {
          const history = await persist.listFrameVersions(frameId)
          const target = created || !versionId ? undefined : await persist.getFrameVersion(frameId, versionId)
          return [frameId, { history, ...(target ? { target } : {}) }]
        }),
      ),
    )
    if (stampOf(canvasId) !== stamp) continue
    const now = plan(canvasId, commentIds, befores)
    if (!now) return undefined
    /* a version that went while the others were read */
    if ([...now.frames.values()].some((b) => !pages.has(b.frameId) || (!b.created && !pages.get(b.frameId)?.target)))
      return undefined
    return work({ plan: now, befores, pages })
  }
  throw new Error('the canvas did not hold still long enough to be read')
}

/** The HTML without the ids of its things: a stamp is no change of the design. */
const design = (html: string) => html.replace(/\sdata-doop-id="[^"]*"/g, '')

const isSameDesign = (frame: Frame, version: FrameVersion): boolean =>
  frame.width === version.width && frame.height === version.height && design(frame.html) === design(version.html)

/** A state of a frame: who wrote it, and when it was written last. */
interface State {
  name: string
  kind: FrameVersionInfo['savedByKind']
  at: number
}

/** Whether a state is the work of an agent for one of the comments that go back: written by it
 *  after the page that the comment keeps, and before the comment was closed. What it wrote earlier,
 *  for no comment, is a change like any other, also when a comment of its own came after. */
function isWorkOf({ comments }: Plan, befores: Gathered['befores'], frameId: string, state: State): boolean {
  if (state.kind === 'user') return false
  return comments.some(
    (c) =>
      isSameAgent(c.claimedBy, state.name) &&
      state.at <= (c.resolvedAt ?? c.failedAt ?? Infinity) &&
      (befores.get(c.id) ?? []).some((b) => b.frameId === frameId && state.at > since(b)),
  )
}

/** Who wrote what the frames hold since their "before", comment work apart. A frame that is as it
 *  was has nothing to take away. */
function changedBy({ plan, befores, pages }: Gathered, me: string): PutBackFacts['changedBy'] {
  const names = new Set<string>()
  for (const [frameId, target] of plan.frames) {
    const live = store.getFrame(frameId)
    const page = pages.get(frameId)
    if (!live || !page || (page.target && isSameDesign(live, page.target))) continue
    const author = actions.designAuthor(frameId)
    const states: State[] = [
      ...page.history
        .filter((v) => v.savedAt > since(target))
        .map((v) => ({ name: v.savedBy, kind: v.savedByKind, at: v.savedAt }))
        .reverse(),
      ...(author ? [author] : []),
    ]
    for (const state of states) if (!isWorkOf(plan, befores, frameId, state)) names.add(state.name)
  }
  return [...names].map((name) => ({ name, isYou: name === me }))
}

/** The agent at work on one of these frames, for a comment or for a card. */
function agentOn(canvasId: string, { plan, befores }: Gathered): string | undefined {
  const frames = plan.frames
  for (const frameId of frames.keys()) {
    const drawing = actions.drawnBy(frameId)
    if (drawing) return drawing
  }
  const comments = actions.getComments(canvasId)
  for (const [id, { is, agent }] of agentWork(comments)) {
    if (is !== 'on') continue
    const comment = comments.find((c) => c.id === id)
    const about = [
      comment && commentFrameId(comment),
      ...(comment?.targets ?? []).map((target) => target.frameId),
      ...(befores.get(id) ?? []).map((before) => before.frameId),
    ]
    if (about.some((frameId) => frameId && frames.has(frameId))) return agent
  }
  /* an ask works comment by comment, which is read above */
  return runs.openRuns(canvasId).find((r) => r.state === 'running' && !r.asked && r.frameIds.some((f) => frames.has(f)))
    ?.agent
}

/** Whether a "before" holds the page as one of the comments asked for has it. */
const isSameBefore = (one: Before, other: Before) =>
  one.frameId === other.frameId && one.created === other.created && one.versionId === other.versionId

function factsOf(canvasId: string, gathered: Gathered, me: string): PutBackFacts {
  const { plan, befores } = gathered
  const askedIds = new Set(plan.asked.map((c) => c.id))
  const askedBefores = plan.asked.flatMap((c) => befores.get(c.id) ?? [])
  const along: string[] = []
  const later: ElementComment[] = []
  for (const comment of plan.comments) {
    if (askedIds.has(comment.id)) continue
    const isAlong = (befores.get(comment.id) ?? []).every((b) => askedBefores.some((a) => isSameBefore(a, b)))
    if (isAlong) along.push(comment.id)
    else later.push(comment)
  }
  const going = new Set([...plan.frames.values()].filter((b) => b.created).map((b) => b.frameId))
  const busy = agentOn(canvasId, gathered)
  const told: Omit<PutBackFacts, 'told' | 'busy'> = {
    before: plan.asked
      .flatMap((c) => usable(befores.get(c.id) ?? []) ?? [])
      .map(({ frameId, created, versionId }) => ({ frameId, ...(!created && versionId ? { versionId } : {}) })),
    along,
    since: { commentIds: later.map((c) => c.id), agents: [...new Set(later.map((c) => c.claimedBy!))] },
    changedBy: changedBy(gathered, me),
    goingComments: actions.getComments(canvasId).filter((c) => !c.parentId && going.has(commentFrameId(c) ?? ''))
      .length,
  }
  const state = [...plan.frames].map(([frameId, before]) => {
    const live = store.getFrame(frameId)!
    return [frameId, before.versionId ?? 'created', design(live.html), live.width, live.height]
  })
  const hash = createHash('sha256')
    .update(JSON.stringify([told, plan.comments.map((c) => c.id).sort(), state]))
    .digest('base64url')
  return { told: hash, ...told, ...(busy ? { busy } : {}) }
}

/** What "Put it back" would do for these comments now. Undefined: the two lines do not show. */
export function putBackFacts(
  canvasId: string,
  commentIds: readonly string[],
  me: string,
): Promise<PutBackFacts | undefined> {
  return withPlan(canvasId, commentIds, (gathered) => factsOf(canvasId, gathered, me))
}

const gone = () => new PutBackRefused({ error: 'The page before this comment is not here any more.', gone: true })

/** Put these comments back. `told` is what the person was shown: when it is not what is true now,
 *  nothing is written and they are asked again. */
export async function putBack(
  canvasId: string,
  commentIds: readonly string[],
  told: string,
  by: Presser,
): Promise<RollbackResult> {
  const written = await withPlan(canvasId, commentIds, (gathered) => {
    const facts = factsOf(canvasId, gathered, by.name)
    if (facts.busy) throw new PutBackRefused({ error: `${facts.busy} is still on this page.`, busy: facts.busy, facts })
    if (facts.told !== told) throw new PutBackRefused({ error: 'The page changed since you were asked.', facts })
    return write(canvasId, gathered, by)
  })
  if (!written) throw gone()
  /* the page has changed for everybody: what the database refuses is written again, not undone */
  await written.stored.catch((err: unknown) => console.error('[put-back] not all of it is saved', loggable(err)))
  return written.result
}

/** Everything that "Put it back" changes, without waiting for anything. */
function write(canvasId: string, { plan, befores, pages }: Gathered, by: Presser) {
  const solved = plan.comments.filter((c) => c.resolvedAt)
  /* open before the page goes back: the ids of their things are then written on it again */
  for (const comment of solved) actions.openAgain(comment.id, by.name)
  const result: RollbackResult = { restored: [], deleted: [] }
  const left = new Map<string, string>()
  for (const [frameId, before] of plan.frames) {
    if (before.created) {
      const taken = actions.removeCreatedFrame(frameId, by.actor)
      if (!taken) continue
      result.deleted.push(taken.frame)
      left.set(frameId, taken.removed.versionId)
    } else {
      const restored = actions.applyFrameVersion(pages.get(frameId)!.target!, by.actor)
      if (!restored) continue
      result.restored.push(restored)
      if (restored.replacedVersionId) left.set(frameId, restored.replacedVersionId)
    }
  }
  for (const comment of solved) actions.offerIdeasAgain(comment.id)
  /* every "before" that the page is back past is spent, one of an open comment too: the next
     write for it files a new one */
  const spent = [...befores.values()].flat().filter((b) => {
    const target = plan.frames.get(b.frameId)
    return !!target && !b.isPutBack && since(b) >= since(target)
  })
  for (const { commentId } of spent) runFrames.forgetBefores(commentId)
  const marked = persist.markPutBack(
    spent.map(({ commentId, frameId }) => ({
      commentId,
      frameId,
      canvasId,
      ...(left.has(frameId) ? { afterVersionId: left.get(frameId)! } : {}),
    })),
    { userId: by.userId, name: by.name },
    Date.now(),
  )
  const stored = Promise.all([
    marked,
    ...result.restored.map(({ frame }) => persist.saveFrameNow(frame)),
    ...solved.flatMap((c) => actions.commentThread(c)).map(persist.commentStored),
  ])
  return { result, stored }
}
