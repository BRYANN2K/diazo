import type { Review } from '../../shared/reviewInk'
import { takenIdea } from '../../shared/questions'
import { isWorkOver, type Run } from '../../shared/runs'
import { isSketch } from '../../shared/sketch'
import { isSolvedByAgent, solveTime } from '../../shared/solved'
import type { DesignDecision, ElementComment } from '../../shared/types'
import type { Translate } from './i18n'

/**
 * What is said to the person who asked when the run of an ask ends: one notice, with how many
 * comments its agent solved, how many are still open, and how long one took.
 */

export interface AskEnded {
  agent: string
  /** each solve that is told now, so that it is told once */
  told: string[]
  solved: number
  open: number
  /** the comments of this ask, done or not: what its "Undo" puts back */
  undo: string[]
  /** the one that was solved is one's own comment */
  isOwn: boolean
  /** and a sketch */
  isSketch: boolean
  /** how long the one that was solved took, when it is alone and the time says something */
  took?: number
}

interface Asking {
  me: string
  reviews: readonly Review[]
  /** the solves that were told already */
  told: ReadonlySet<string>
}

/** The run of an ask that was at work, and is over now. */
export const hasJustEnded = (run: Run, before: Run | undefined): boolean =>
  !!run.asked && !!before && !isWorkOver(before.state) && isWorkOver(run.state)

const keyOf = (c: ElementComment) => `${c.id}:${c.resolvedAt}`

/** What to tell of a run that ended. Undefined for somebody else's ask, and when nothing new
 *  was solved: the danger squares say that. */
export function askEnded(
  run: Run,
  comments: readonly ElementComment[],
  { me, reviews, told }: Asking,
): AskEnded | undefined {
  const { asked } = run
  if (!asked || reviews.find((r) => r.id === asked.id)?.authorUserId !== me) return undefined
  const ids = new Set([...asked.comments.map((c) => c.id), ...(asked.left ?? [])])
  const theirs = comments.filter((c) => !c.parentId && ids.has(c.id))
  const solved = theirs.filter((c) => c.reviewId === asked.id && isSolvedByAgent(c) && !told.has(keyOf(c)))
  const [first] = solved
  if (!first) return undefined
  /* it ended as this person took an idea, and that has its own notice */
  const [last] = [...solved].sort((a, b) => (b.resolvedAt ?? 0) - (a.resolvedAt ?? 0))
  if (last && takenIdea(comments.filter((c) => c.parentId === last.id))?.byId === me) return undefined
  /* one that was given to somebody else is in their ask, and they say what becomes of it */
  const own = theirs.filter((c) => c.reviewId === asked.id || (!c.resolvedAt && c.reviewId === undefined))
  const open = own.filter((c) => !c.resolvedAt).length
  /* the time is not said when it asked a question meanwhile: the person took some of it */
  const questions = comments.flatMap((c) => (c.parentId === first.id && c.question ? [c.at] : []))
  const took = solved.length === 1 && !open ? solveTime(first, questions) : undefined
  return {
    agent: run.agent,
    told: solved.map(keyOf),
    solved: solved.length,
    open,
    undo: own.map((c) => c.id),
    isOwn: first.fromUserId === me,
    isSketch: isSketch(first),
    ...(took === undefined ? {} : { took }),
  }
}

/** "23 seconds", "4 minutes", "2 hours". */
function lasted(ms: number, t: Translate): string {
  const seconds = Math.floor(ms / 1000)
  if (seconds < 60) return t('stage.tookSeconds', { count: seconds })
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return t('stage.tookMinutes', { count: minutes })
  return t('stage.tookHours', { count: Math.floor(minutes / 60) })
}

export function askNotice({ agent, solved, open, isOwn, isSketch, took }: AskEnded, t: Translate): string {
  if (open) return `${t('stage.askSolved', { agent, count: solved })}. ${t('stage.askStillOpen', { count: open })}`
  if (solved > 1) return t('stage.askSolved', { agent, count: solved })
  if (took === undefined) {
    if (isOwn && isSketch) return t('stage.askDidSketch', { agent })
    return isOwn ? t('stage.askSolvedYours', { agent }) : t('stage.askSolved', { agent, count: 1 })
  }
  const time = lasted(took, t)
  if (isOwn && isSketch) return t('stage.askDidSketchIn', { agent, time })
  return isOwn ? t('stage.askSolvedYoursIn', { agent, time }) : t('stage.askSolvedIn', { agent, time })
}

/** Whether the notice says what this decision would: it is the one of a comment that an agent
 *  solved for this person, or has its words, so "Saved to Memory" stays quiet. */
export function isSaidByNotice(
  decision: Pick<DesignDecision, 'id' | 'source' | 'text' | 'from' | 'frameId'>,
  comments: readonly ElementComment[],
  { me, reviews }: Pick<Asking, 'me' | 'reviews'>,
): boolean {
  if (decision.source !== 'comment') return false
  return comments.some((c) => {
    const isSame = c.text === decision.text && c.from === decision.from && c.frameId === decision.frameId
    if (c.id !== decision.id && !isSame) return false
    const root = c.parentId ? comments.find((other) => other.id === c.parentId) : c
    return !!root && isSolvedByAgent(root) && reviews.find((r) => r.id === root.reviewId)?.authorUserId === me
  })
}
