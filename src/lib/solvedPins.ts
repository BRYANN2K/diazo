import { create } from 'zustand'
import { keptComments } from '../../shared/comments'
import type { Review } from '../../shared/reviewInk'
import { isWaitingToBeSeen, UNSEEN_FOR_MS } from '../../shared/solved'
import { takenIdea } from '../../shared/questions'
import type { ElementComment } from '../../shared/types'

/**
 * The pins that turned black: a comment that an agent solved, which its author and the person
 * who asked have not opened yet. What one has seen is kept in this browser, for each account
 * and each canvas.
 */

const KEY = 'doop:seen-solved:'
const keyOf = (account: string, canvasId: string) => `${KEY}${account}:${canvasId}`

/** The comments one has seen solved, each with when it was solved: solved again, it is new. */
export type Seen = Readonly<Record<string, number>>

export function readSeen(account: string, canvasId: string): Seen {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(keyOf(account, canvasId)) ?? '{}')
    return kept && typeof kept === 'object' ? (kept as Seen) : {}
  } catch {
    return {}
  }
}

/** Keep that one has seen it. With a storage that takes nothing more, its pin stays. */
export function markSeen(account: string, canvasId: string, id: string, resolvedAt: number, now = Date.now()) {
  /* what is too old to show needs no memory */
  const recent = Object.entries(readSeen(account, canvasId)).filter(([, at]) => now - at < UNSEEN_FOR_MS)
  try {
    localStorage.setItem(keyOf(account, canvasId), JSON.stringify({ ...Object.fromEntries(recent), [id]: resolvedAt }))
  } catch {
    /* full or blocked: the pin stays */
  }
}

/** The account leaves this browser. */
export function forgetSeen(account: string) {
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(`${KEY}${account}:`)) localStorage.removeItem(key)
  } catch {
    /* blocked storage: nothing kept */
  }
}

interface Viewer {
  account: string
  reviews: readonly Review[]
  seen: Seen
  now: number
}

/** The ids of the comments whose pin is black for this person. `comments` are newest first. */
export function unseenSolved(comments: readonly ElementComment[], { account, reviews, seen, now }: Viewer) {
  /* one that left the newest hundred (DIA-130) has no pin, whatever else keeps it */
  const newest = new Set(keptComments(comments, () => false).map((c) => c.id))
  const askedBy = new Map(reviews.map((r) => [r.id, r.authorUserId]))
  return new Set(
    comments.flatMap((c) => {
      if (!isWaitingToBeSeen(c, now) || !newest.has(c.id) || seen[c.id] === c.resolvedAt) return []
      /* who took one of its two ideas knows what is on the page */
      if (takenIdea(comments.filter((one) => one.parentId === c.id))?.byId === account) return []
      const isMine = c.fromUserId === account || askedBy.get(c.reviewId ?? '') === account
      return isMine ? [c.id] : []
    }),
  )
}

const NONE: ReadonlySet<string> = new Set()

export const useSolvedPins = create<{ ids: ReadonlySet<string> }>(() => ({ ids: NONE }))

/** Show these, and tell nobody when they are the ones shown already. */
export function showSolvedPins(ids: ReadonlySet<string> = NONE) {
  const now = useSolvedPins.getState().ids
  if (ids.size !== now.size || [...ids].some((id) => !now.has(id))) useSolvedPins.setState({ ids })
}
