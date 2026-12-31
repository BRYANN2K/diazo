import { isAskId, isSameAgent } from './asks.ts'
import type { ElementComment } from './types.ts'

/**
 * A comment that an agent solved: what it says it did, how long it had it, and how long its
 * pin waits to be seen. The server and the screens read the same rules.
 */

/** How long the pin of a comment that an agent solved waits to be seen. */
export const UNSEEN_FOR_MS = 7 * 24 * 60 * 60 * 1000

/** What an agent says it did is cut to this many letters. */
export const MAX_DONE = 500

/* what took less than this was taken to be solved: the time says nothing */
const SHORTEST_TOLD_MS = 1000

/** Whether an agent that was asked for this comment took it, and solved it. */
export function isSolvedByAgent(comment: ElementComment): comment is ElementComment & { resolvedAt: number } {
  const { parentId, resolvedAt, resolvedBy, claimedBy, reviewId, targetAgent } = comment
  return (
    !parentId &&
    resolvedAt !== undefined &&
    isAskId(reviewId) &&
    targetAgent !== undefined &&
    isSameAgent(resolvedBy, claimedBy)
  )
}

/** Whether its pin may still wait to be seen. */
export const isWaitingToBeSeen = (
  comment: ElementComment,
  now: number,
): comment is ElementComment & { resolvedAt: number } =>
  isSolvedByAgent(comment) && now - comment.resolvedAt < UNSEEN_FOR_MS

/** What the agent said it did: its last answer in the thread, a question apart. Undefined when it
 *  said nothing. */
export function agentsWords(root: ElementComment, comments: readonly ElementComment[]): string | undefined {
  return comments
    .filter((c) => c.parentId === root.id && !c.question && isSameAgent(c.from, root.resolvedBy) && c.text.trim())
    .sort((a, b) => a.at - b.at)
    .at(-1)?.text
}

/** The sentence of an agent as it goes in its thread: trimmed and cut. Undefined when it has no
 *  letter nor figure. */
export function cutDone(given: string | undefined): string | undefined {
  const said = given?.trim() ?? ''
  if (!/[\p{L}\p{N}]/u.test(said)) return undefined
  /* by code points: a cut never halves a letter */
  const letters = Array.from(said)
  return letters.length > MAX_DONE ? `${letters.slice(0, MAX_DONE - 1).join('')}…` : said
}

/**
 * How long the agent had a comment, from when it took it to when it solved it. Undefined when
 * that says nothing: it took it to solve it, or it asked a question in between. `questions` are
 * the moments it asked one.
 */
export function solveTime(
  { claimedAt, resolvedAt }: ElementComment,
  questions: readonly number[] = [],
): number | undefined {
  if (claimedAt === undefined || resolvedAt === undefined) return undefined
  if (questions.some((at) => at >= claimedAt && at <= resolvedAt)) return undefined
  const took = resolvedAt - claimedAt
  return took < SHORTEST_TOLD_MS ? undefined : took
}
