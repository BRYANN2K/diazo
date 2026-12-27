import { isAskId, isSameAgent, whoHas } from './asks.ts'
import { FRAME_WAS_GONE_REASON, UNTAKEN_REASON, isNotDone, isTaken, isWaiting } from './comments.ts'
import type { Review } from './reviewInk.ts'
import type { ElementComment } from './types.ts'

/**
 * Where each open comment stands with the agent that was asked for it. An agent does its
 * comments one at a time: it is on the first one still open, in the order it took them
 * (`claimedAt`, which is later for each one, and is saved). The pin, the list, the thread,
 * the ink on the page and the server all read it here.
 */

/** `waiting`: asked, nobody began. `next`: taken, after the one the agent is on. `failed`: its
 *  run ended before it. `not-done`: the agent said that it did not do it. */
export type WorkState = 'waiting' | 'on' | 'next' | 'failed' | 'not-done'

export interface AgentWork {
  is: WorkState
  agent: string
  /** the comment of the thread that holds the request: the first one, or an answer from
   *  before an answer asked for its comment. Retry is about this one */
  request: ElementComment
  /** what the agent said last in the thread, on one that it did not do: why */
  answer?: ElementComment
}

interface Thread {
  root: ElementComment
  answers: ElementComment[]
}

function threadsOf(comments: readonly ElementComment[]): Thread[] {
  const threads = new Map<string, Thread>()
  for (const root of comments) if (!root.parentId) threads.set(root.id, { root, answers: [] })
  for (const c of comments) if (c.parentId) threads.get(c.parentId)?.answers.push(c)
  return [...threads.values()]
}

const isFailed = (c: ElementComment) => !!c.failedAt && !c.resolvedAt && (!!c.claimedBy || !!c.forAgent)
const HOLDS = { taken: isTaken, waiting: isWaiting, failed: isFailed } as const

/** A thread that an agent was asked for, before one knows which one its agent is on. */
function requestOf({ root, answers }: Thread) {
  const { is, agent } = whoHas(root, { answers })
  /* an answer that failed by itself says nothing of its comment to who asks for that one */
  const state = is === 'free' && answers.some(isFailed) ? 'failed' : is
  if (state !== 'taken' && state !== 'waiting' && state !== 'failed') return undefined
  const request = [root, ...answers].find(HOLDS[state])
  if (!request) return undefined
  return { state, agent: agent ?? whoHas(request).agent ?? '', request }
}

/** The last words of this agent in a thread, whoever wrote after it. */
const lastOf = (agent: string, answers: readonly ElementComment[]): ElementComment | undefined =>
  answers.filter((c) => isSameAgent(c.from, agent)).sort((a, b) => oldestFirst(b, a))[0]

/** The one order of comments: two of the same millisecond have theirs too, the same for everybody. */
export const oldestFirst = (a: ElementComment, b: ElementComment): number =>
  a.at - b.at || Number(a.id > b.id) - Number(a.id < b.id)

const byTaking = (a: ElementComment, b: ElementComment) => (a.claimedAt ?? 0) - (b.claimedAt ?? 0) || oldestFirst(a, b)

/** The work on every open comment that an agent was asked for, by the id of the first
 *  comment of its thread. `comments` are all those on the canvas now, whatever their page. */
export function agentWork(comments: readonly ElementComment[]): ReadonlyMap<string, AgentWork> {
  const work = new Map<string, AgentWork>()
  const first = new Map<string, AgentWork>()
  for (const thread of threadsOf(comments)) {
    const found = requestOf(thread)
    if (!found) continue
    const { state, agent, request } = found
    const one: AgentWork = isNotDone(request)
      ? { is: 'not-done', agent, request, answer: lastOf(agent, thread.answers) }
      : { is: state === 'taken' ? 'next' : state, agent, request }
    work.set(thread.root.id, one)
    if (state !== 'taken') continue
    const key = agent.trim().toLowerCase()
    const before = first.get(key)
    if (!before || byTaking(request, before.request) < 0) first.set(key, one)
  }
  for (const one of first.values()) one.is = 'on'
  return work
}

/** The comment this agent is on now: the first one of its thread. Undefined when it has none. */
export function commentInHand(comments: readonly ElementComment[], agent: string): ElementComment | undefined {
  for (const [id, { is, agent: name }] of agentWork(comments))
    if (is === 'on' && isSameAgent(name, agent)) return comments.find((c) => c.id === id)
  return undefined
}

/** When a request that waits was made: with its ask, else with its words. */
export function askedAt({ request }: AgentWork, reviews: readonly Pick<Review, 'id' | 'sentAt'>[]): number {
  const ask = isAskId(request.reviewId) ? reviews.find((r) => r.id === request.reviewId) : undefined
  return ask?.sentAt ?? request.at
}

/** Whether a request that stopped was never begun: nobody took it, or its frame was deleted first. */
export const neverBegan = ({ request }: AgentWork): boolean =>
  request.failureReason === UNTAKEN_REASON || request.failureReason === FRAME_WAS_GONE_REASON
