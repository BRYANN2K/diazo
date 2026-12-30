import { isAskId } from './asks.ts'
import { commentFrameId, isMark, type MarkTarget, type ReviewStatus } from './reviewInk.ts'
import type { ElementComment } from './types.ts'

/** A canvas keeps this many of its newest comments, answers included. */
export const COMMENT_WINDOW = 100

/** What tells where a comment stands in its thread, in memory or in a row. */
interface Threaded {
  id: string
  parentId?: string | null
  resolvedAt?: number | null
}

/** The comments that count, of a list: every root, and every answer whose root
 *  is in the list. The newest hundred is counted among these alone. */
export function countedComments<T extends Threaded>(list: readonly T[]): T[] {
  const roots = new Set<string>()
  for (const c of list) if (!c.parentId) roots.add(c.id)
  return list.filter((c) => !c.parentId || roots.has(c.parentId))
}

/** The comments a canvas keeps, of a list newest first: every thread that is
 *  open or has a message among the newest, and those with a comment `inReview`
 *  holds. A thread stays or goes whole, and an answer whose root is not in the
 *  list goes. The server, its start and the browser all cut here. */
export function keptComments<T extends Threaded>(newestFirst: readonly T[], inReview: (comment: T) => boolean): T[] {
  const counted = countedComments(newestFirst)
  const rootId = (c: T) => c.parentId || c.id
  const kept = new Set<string>()
  counted.forEach((c, place) => {
    const openRoot = !c.parentId && !c.resolvedAt
    if (place < COMMENT_WINDOW || openRoot || inReview(c)) kept.add(rootId(c))
  })
  return counted.filter((c) => kept.has(rootId(c)))
}

/** Why a request to an agent reads as stopped when it was past the newest
 *  comments at a start of the server and nobody had taken it: starting it weeks
 *  later would surprise everybody. Never written to the database
 *  (server/db/persist.ts); Retry makes it an ordinary request again. */
export const UNTAKEN_REASON = 'No agent took this request. Retry if you still want it.'

/** Why a request reads as stopped after its frame was deleted and brought back:
 *  nobody had taken it, and bringing a frame back starts nobody. Written to the
 *  database, so no later start of an agent picks it up. */
export const FRAME_WAS_GONE_REASON =
  'No agent took this request before its frame was deleted. Retry if you still want it.'

/** What tells whether a comment is on the canvas now. */
export interface CanvasNow {
  hasFrame: (frameId: string) => boolean
  comment: (id: string) => ElementComment | undefined
}

/** Whether a comment is on the canvas now. One about a frame, clicked or drawn,
 *  goes with its frame and comes back with it; an answer goes with the first
 *  comment of its thread. Whatever shows, counts, sends or hands out comments
 *  asks this. Nothing is deleted: a comment that is not here is only not given. */
export function isOnCanvas(comment: ElementComment, now: CanvasNow): boolean {
  const root = (comment.parentId && now.comment(comment.parentId)) || comment
  const frameId = commentFrameId(root)
  return frameId === undefined || now.hasFrame(frameId)
}

/** The comments of a list that are on the canvas now, in the same order. */
export function commentsOnCanvas(
  comments: readonly ElementComment[],
  hasFrame: CanvasNow['hasFrame'],
): ElementComment[] {
  const byId = new Map(comments.map((c) => [c.id, c]))
  return comments.filter((c) => isOnCanvas(c, { hasFrame, comment: (id) => byId.get(id) }))
}

/** A comment pinned to a point on the canvas rather than to an element. */
export type CanvasComment = ElementComment & { frameId?: undefined; pageId: string; x: number; y: number }

export function isCanvasComment(c: ElementComment): c is CanvasComment {
  return c.frameId === undefined && c.pageId !== undefined && c.x !== undefined && c.y !== undefined
}

/** What the frame runtime answers for a click on the frame's own background,
 *  where no element sits under the pointer; the server reads it, like an
 *  empty selector, as "no element": the comment goes on the frame at the point. */
export const FRAME_COMMENT_SELECTOR = 'body'

/** A comment on one element inside a frame, found again by its `data-doop-id`. */
export type ElementAnchoredComment = ElementComment & { frameId: string; elementId: string }

export function isElementComment(c: ElementComment): c is ElementAnchoredComment {
  return c.frameId !== undefined && c.elementId !== undefined
}

/** A comment on a frame as a whole, pinned at the point clicked (design px
 *  from the frame's top-left): a click with Mark on the frame's own
 *  background, where no element sits under the pointer. */
export type FrameComment = ElementComment & { frameId: string; elementId?: undefined; x: number; y: number }

export function isFrameComment(c: ElementComment): c is FrameComment {
  return c.frameId !== undefined && c.elementId === undefined && c.x !== undefined && c.y !== undefined
}

/** Where a thread is pinned after a move. On a frame, `selector` is the
 *  positional path of the element under the pointer in the live document
 *  (the server stamps its `data-doop-id` from it), `elementId` the id it
 *  already carries if any, and the point is where the pin was let go. `elementOrigin` records
 *  the element top-left then, so a later move can fall back to its new top-left. Off every frame it is
 *  a page and a world point. The root and every reply take the new anchor
 *  together, so a thread never straddles two. */
export type CommentAnchorInput =
  | {
      frameId: string
      selector?: string
      elementId?: string
      snippet?: string
      x: number
      y: number
      elementOrigin?: { x: number; y: number }
      /** what the thread is about now, with its facts: the ones from before go */
      targets?: readonly MarkTarget[]
    }
  | { pageId: string; x: number; y: number; timeStart?: number; timeEnd?: number }

/** Whether a dropped anchor is where the thread already sits: the same
 *  element and placement, or a frame-wide or canvas pin at the same point. */
export function sameCommentAnchor(c: ElementComment, anchor: CommentAnchorInput): boolean {
  if ('frameId' in anchor) {
    if (c.frameId !== anchor.frameId) return false
    if (anchor.selector || anchor.elementId)
      return (
        c.elementId !== undefined &&
        c.elementId === anchor.elementId &&
        c.x === anchor.x &&
        c.y === anchor.y &&
        c.elementOrigin?.x === anchor.elementOrigin?.x &&
        c.elementOrigin?.y === anchor.elementOrigin?.y
      )
    return c.elementId === undefined && c.x === anchor.x && c.y === anchor.y
  }
  return c.frameId === undefined && c.pageId === anchor.pageId && c.x === anchor.x && c.y === anchor.y
}

/** Keep the clicked point while the element stays put. Missing elements hide
 * their pins; older comments and moved elements use the current top-left. */
export function elementCommentPosition(
  comment: Pick<ElementComment, 'x' | 'y' | 'elementOrigin'>,
  origin: { x: number; y: number } | null | undefined,
): { x: number; y: number } | null {
  if (!origin) return null
  if (
    comment.x !== undefined &&
    comment.y !== undefined &&
    comment.elementOrigin &&
    Math.abs(origin.x - comment.elementOrigin.x) < 0.5 &&
    Math.abs(origin.y - comment.elementOrigin.y) < 0.5
  )
    return { x: comment.x, y: comment.y }
  return { x: origin.x, y: origin.y }
}

/** The most letters the words of a comment have. Nothing cuts them: past this the
 *  window says so while one types, and the server refuses them whole. In a request
 *  they are 30 KB at most, whatever the letters, so the last save of a page that
 *  closes fits in what a browser lets out (64 KB). */
export const MAX_WORDS = 10_000

/** Whether an agent was asked for this comment: its words name a role, or an agent
 *  took it because a person told it to, in its own window. What shows an agent at
 *  work, or keeps what was decided, asks this. What starts an agent does not: it
 *  reads `forAgent`, the request itself. */
export function wasAsked(comment: Pick<ElementComment, 'forAgent' | 'claimedBy'>): boolean {
  return comment.forAgent === true || comment.claimedBy !== undefined
}

/** An answer whose words asked an agent for the comment they answer. The request itself is
 *  on that comment (`forAgent`), so that its whole thread is what the agent does. */
export const asksInAnswer = (comment: Pick<ElementComment, 'parentId' | 'targetAgent'>): boolean =>
  comment.parentId !== undefined && comment.targetAgent !== undefined

/** The agent on a comment: the one that took it, else the one it was meant for.
 *  Undefined for the default agent, and for a comment that asked nobody. */
export function agentOn(comment: Pick<ElementComment, 'claimedBy' | 'targetAgent'>): string | undefined {
  return comment.claimedBy ?? comment.targetAgent
}

/** A request that no agent has begun. */
export function isWaiting(
  comment: Pick<ElementComment, 'forAgent' | 'claimedBy' | 'failedAt' | 'resolvedAt'>,
): boolean {
  return comment.forAgent === true && !comment.claimedBy && !comment.failedAt && !comment.resolvedAt
}

/** Whether an agent has it now: it took it, and did not stop. */
export function isTaken(comment: Pick<ElementComment, 'claimedBy' | 'failedAt' | 'resolvedAt'>): boolean {
  return comment.claimedBy !== undefined && !comment.failedAt && !comment.resolvedAt
}

/** Whether the agent that had it said that it did not do it. Why is its last answer in the
 *  thread. A run that ended by itself leaves `failureReason`, and this never does: that is what
 *  tells the two apart, in memory and in a row. */
export function isNotDone(
  comment: Pick<ElementComment, 'claimedBy' | 'failedAt' | 'resolvedAt' | 'forAgent' | 'failureReason'>,
): boolean {
  const { claimedBy, failedAt, resolvedAt, forAgent, failureReason } = comment
  return claimedBy !== undefined && !!failedAt && !resolvedAt && !forAgent && failureReason === undefined
}

/** The most letters an agent has to say why it did not do a comment. It is read in a list. */
export const MAX_NOT_DONE = 1000

/** How far apart the answers and the comment that one Solve closed can be, in rows from
 *  before they shared one time: each read the clock for itself, a moment after the other. */
export const SOLVED_TOGETHER_MS = 250

/** The answers of a solved comment that were closed with it, by whoever solved it, and not
 *  before it by themselves. A Solve of today gives them all one time, which is further than
 *  this from whatever its author had closed before (server/actions.ts, `resolveComment`). */
export function closedWith(root: ElementComment, comments: readonly ElementComment[]): ElementComment[] {
  const { id, resolvedAt, resolvedBy } = root
  if (!resolvedAt) return []
  return comments.filter(
    (c) =>
      c.parentId === id &&
      c.resolvedAt &&
      c.resolvedBy === resolvedBy &&
      Math.abs(c.resolvedAt - resolvedAt) <= SOLVED_TOGETHER_MS,
  )
}

/** Why a solved comment does not open again: it is deleted or solved long ago, or what it is
 *  about is deleted. */
export type StaysSolved = 'comment' | 'frame' | 'page'

/** What a link learns of a comment, and nothing else. `gone` is deleted, solved long ago, or
 *  never there. */
export type CommentStanding = 'open' | 'solved' | 'gone'

/** Why a comment may no longer be changed or deleted by this person. */
export type DrawingLock = 'author' | 'click' | 'solved' | 'answered' | 'agent'

/**
 * Who may change the words of a drawing, or delete it: its author, while nobody
 * has answered or solved it and no agent has it. An agent's answer is an answer, and so is
 * the author's own. The marks of a review that was sent are with the agents. A comment
 * somebody asked an agent for is still its author's until that agent takes it (shared/asks.ts).
 * Undefined when nothing stands in the way. The server decides with it; the
 * browser asks it to know what to show. Its words must be of the kind that may
 * change: a drawing's always are, and a click's when its browser told the server
 * that they were not finished (`changes`).
 */
export function drawingLock(
  comment: ElementComment,
  comments: readonly ElementComment[],
  review: ReviewStatus | undefined,
  userId: string | undefined,
  changes = isMark(comment) || comment.changes === true,
): DrawingLock | undefined {
  if (!userId || comment.fromUserId !== userId) return 'author'
  if (!changes) return 'click'
  if (comments.some((c) => c.parentId === comment.id)) return 'answered'
  const isSent = !isAskId(comment.reviewId) && (review === 'sent' || review === 'done')
  if (isSent || (comment.claimedBy && !comment.failedAt)) return 'agent'
  if (comment.resolvedAt) return 'solved'
  return undefined
}
