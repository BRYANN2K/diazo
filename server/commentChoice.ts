import * as actions from './actions.ts'
import { store } from './store.ts'
import { canvasPages, framePageId } from '../shared/pages.ts'
import { commentFrameId, isReviewMark, markNumbers, type Review } from '../shared/reviewInk.ts'
import type { Canvas, ElementComment } from '../shared/types.ts'

/**
 * Which comments one answer of `get_review` is about. Everything in that answer, the
 * JSON, the words, the code, the pictures, and what `claim` takes, is this one list.
 */

/** The most comments one answer has. */
export const MAX_COMMENTS = 20

/** What was asked for. Each one that is there narrows it more. */
export interface Asked {
  frameId?: string
  pageId?: string
  /** an account, or a name as it is written on the comments */
  author?: { account: string } | { name: string }
  /** comments by id; an answer stands for its thread */
  commentIds?: readonly string[]
}

export interface Choice {
  /** the first comments of their threads, oldest first */
  comments: ElementComment[]
  /** open too, and past the most an answer has */
  others: ElementComment[]
  /** another agent has them */
  withAnother: ElementComment[]
  /** asked for by id, and not open on this canvas */
  notOpen: string[]
}

export const isNarrowed = (asked: Asked): boolean =>
  asked.frameId !== undefined ||
  asked.pageId !== undefined ||
  asked.author !== undefined ||
  asked.commentIds !== undefined

/** The page a comment is on now: the one its frame is on, else the one it was left on. */
export function pageOf(canvas: Canvas, comment: ElementComment): string | undefined {
  const frameId = commentFrameId(comment)
  const frame = frameId ? store.getFrame(frameId) : undefined
  return frame ? framePageId(canvas, frame) : (comment.pageId ?? canvasPages(canvas)[0]?.id)
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** A comment is on the frame of its first thing. One whose stroke only ends on a frame
 *  is about the frame it leaves, so it is not among those of the other. */
function matches(canvas: Canvas, { frameId, pageId, author }: Asked, comment: ElementComment): boolean {
  if (frameId !== undefined && commentFrameId(comment) !== frameId) return false
  if (pageId !== undefined && pageOf(canvas, comment) !== pageId) return false
  if (!author) return true
  return 'account' in author ? comment.fromUserId === author.account : sameName(comment.from, author.name)
}

/**
 * Choose them. Without a review they are the open ones, and those that another agent
 * has are apart. A review is read whole, solved marks and those of other agents too,
 * and its open ones come first when it has more than an answer holds.
 */
export function chooseComments(
  canvas: Canvas,
  asked: Asked,
  { agent, review }: { agent?: actions.OutsideAgent; review?: Review } = {},
): Choice {
  const all = actions.getComments(canvas.id)
  /* the marks of a review go by the numbers they have; the others are oldest first, and
     the log is newest first, so reversed for those of one instant */
  const numbers = markNumbers(review ? all : [])
  const age = (a: ElementComment, b: ElementComment) => a.at - b.at
  const byNumber = (a: ElementComment, b: ElementComment) => (numbers.get(a.id) ?? 0) - (numbers.get(b.id) ?? 0)
  const roots = all
    .filter((c) => !c.parentId)
    .reverse()
    .sort(review ? byNumber : age)
  const pool = review
    ? roots.filter((c) => isReviewMark(c) && c.reviewId === review.id)
    : roots.filter((c) => !c.resolvedAt)
  const rootIds = asked.commentIds && new Set(asked.commentIds.map((id) => actions.findComment(id)?.parentId ?? id))
  const found = pool.filter((c) => (!rootIds || rootIds.has(c.id)) && matches(canvas, asked, c))
  const withAnother = found.filter((c) => actions.isWithAnother(c, agent))
  const mine = review ? found : found.filter((c) => !withAnother.includes(c))
  const first = new Set(
    [...mine.filter((c) => !c.resolvedAt), ...mine.filter((c) => c.resolvedAt)].slice(0, MAX_COMMENTS),
  )
  const inPool = new Set(pool.map((c) => c.id))
  return {
    comments: mine.filter((c) => first.has(c)),
    others: mine.filter((c) => !first.has(c)),
    withAnother,
    notOpen: (asked.commentIds ?? []).filter((id) => !inPool.has(actions.findComment(id)?.parentId ?? id)),
  }
}
