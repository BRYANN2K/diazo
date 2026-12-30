import * as actions from './actions.ts'
import { isAskedOfAnother, isAskId, isSameAgent } from '../shared/asks.ts'
import { commentPageId } from '../shared/commentPlace.ts'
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
  /** another agent has them, or was asked for them */
  withAnother: ElementComment[]
  /** the ids of those that an agent of the same name has, which works for another account */
  withNamesake: ReadonlySet<string>
  /** asked for by id, and not open on this canvas */
  notOpen: string[]
}

export const isNarrowed = (asked: Asked): boolean =>
  asked.frameId !== undefined ||
  asked.pageId !== undefined ||
  asked.author !== undefined ||
  asked.commentIds !== undefined

/** A comment is on the frame of its first thing. One whose stroke only ends on a frame
 *  is about the frame it leaves, so it is not among those of the other. */
function matches(canvas: Canvas, { frameId, pageId, author }: Asked, comment: ElementComment): boolean {
  if (frameId !== undefined && commentFrameId(comment) !== frameId) return false
  if (pageId !== undefined && commentPageId(canvas, comment) !== pageId) return false
  if (!author) return true
  return 'account' in author ? comment.fromUserId === author.account : isSameAgent(comment.from, author.name)
}

/**
 * Choose them. Without a review they are the open ones, and those that another agent
 * has, or was asked for, are apart. A review, or an ask, is read whole, solved marks and those of other agents too,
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
  const isAsk = isAskId(review?.id)
  const byNumber = (a: ElementComment, b: ElementComment) => (numbers.get(a.id) ?? 0) - (numbers.get(b.id) ?? 0)
  const roots = all
    .filter((c) => !c.parentId)
    .reverse()
    .sort(review && !isAsk ? byNumber : age)
  const pool = review
    ? roots.filter((c) => c.reviewId === review.id && (isAsk || isReviewMark(c)))
    : roots.filter((c) => !c.resolvedAt)
  const rootIds = asked.commentIds && new Set(asked.commentIds.map((id) => actions.findComment(id)?.parentId ?? id))
  const found = pool.filter((c) => (!rootIds || rootIds.has(c.id)) && matches(canvas, asked, c))
  const withAnother = found.filter((c) => actions.isWithAnother(c, agent) || isAskedOfAnother(c, agent?.name))
  const mine = review ? found : found.filter((c) => !withAnother.includes(c))
  const first = new Set(
    [...mine.filter((c) => !c.resolvedAt), ...mine.filter((c) => c.resolvedAt)].slice(0, MAX_COMMENTS),
  )
  const inPool = new Set(pool.map((c) => c.id))
  return {
    comments: mine.filter((c) => first.has(c)),
    others: mine.filter((c) => !first.has(c)),
    withAnother,
    withNamesake: new Set(withAnother.filter((c) => actions.isWithNamesake(c, agent)).map((c) => c.id)),
    notOpen: (asked.commentIds ?? []).filter((id) => !inPool.has(actions.findComment(id)?.parentId ?? id)),
  }
}
