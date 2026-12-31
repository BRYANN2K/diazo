import { canonicalAgentName, DEFAULT_ROLE_ID, roleByAgentName, roleName } from './agents.ts'
import type { ElementComment } from './types.ts'

/**
 * An ask: a person asks one agent to do some open comments. It is a row of `reviews`, sent
 * as it is made, whose author is the person who asks. Each comment asked for carries its id
 * (`reviewId`) and the agent (`targetAgent`), so nobody else takes it. The reviews from before
 * a drawing was a comment are in the same table, and only the id tells them apart.
 */

const ASK_ID = 'ask_'

/* made by a name in the words of a comment, or of an answer, and not by a button */
const NAME_ASK_ID = `${ASK_ID}name.`

export const newAskId = (unique: string, isByName = false): string => `${isByName ? NAME_ASK_ID : ASK_ID}${unique}`

/** Whether somebody made this ask by writing the name of the agent. */
export const isNameAsk = (id: string | undefined): boolean => id?.startsWith(NAME_ASK_ID) === true

export const isAskId = (id: string | undefined): id is string => id?.startsWith(ASK_ID) === true

/** The most letters the name of an agent has. */
export const MAX_AGENT_NAME = 80

/** The most comments one ask names. */
export const MAX_ASKED = 500

/** The name of the agent to ask: a role of Diazo as it is called now, or the name an outside
 *  agent gives itself. Undefined when it names nobody. */
export function askedName(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const name = value.trim()
  return name && name.length <= MAX_AGENT_NAME ? canonicalAgentName(name) : undefined
}

/** Capitals and the spaces around a name do not count. */
export const isSameAgent = (a: string | undefined, b: string | undefined): boolean =>
  a !== undefined && b !== undefined && a.trim().toLowerCase() === b.trim().toLowerCase()

/** Whether this name is one of Diazo's own agents. A request without a name is for the first of them. */
export const isResident = (name: string | undefined): boolean => name === undefined || !!roleByAgentName(name)

/** Where a comment stands for the agents. `free` and `failed` can be asked for. `asking` is one
 *  whose agent asked a question, which waits for a person. */
export type AgentStanding = 'free' | 'unfinished' | 'waiting' | 'asking' | 'taken' | 'failed' | 'solved'

export interface Standing {
  is: AgentStanding
  /** who was asked for it, has it, had it when it stopped, or solved it */
  agent?: string
}

function standingAlone(comment: ElementComment): Standing {
  const agent = comment.claimedBy ?? comment.targetAgent ?? roleName(DEFAULT_ROLE_ID)
  if (comment.resolvedAt) return { is: 'solved', ...(comment.resolvedBy ? { agent: comment.resolvedBy } : {}) }
  if (!comment.claimedBy && !comment.forAgent) return comment.questionId ? { is: 'asking', agent } : { is: 'free' }
  if (comment.failedAt) return { is: 'failed', agent }
  return { is: comment.claimedBy ? 'taken' : 'waiting', agent }
}

/**
 * Who has a comment: the one place that says so, for the server and for the screens. An
 * agent that was asked for an answer of the thread, or has it, has the comment too.
 */
export function whoHas(
  comment: ElementComment,
  { answers = [], isUnfinished = false }: { answers?: readonly ElementComment[]; isUnfinished?: boolean } = {},
): Standing {
  const own = standingAlone(comment)
  if (own.is === 'solved' || own.is === 'taken' || own.is === 'waiting' || own.is === 'asking') return own
  const inThread = answers.map(standingAlone)
  const withAgent = inThread.find(({ is }) => is === 'taken') ?? inThread.find(({ is }) => is === 'waiting')
  if (withAgent) return withAgent
  return isUnfinished ? { is: 'unfinished' } : own
}

/** The standings of a comment that can be asked for. */
type Askable = 'free' | 'failed'

export const canBeAsked = (is: AgentStanding): is is Askable => is === 'free' || is === 'failed'

/** The same for a person who takes the comments that wait for an outside agent, `insteadOf`, to
 *  give them to another one. What that agent has begun stays with it. */
export const canBeGiven = ({ is, agent }: Standing, insteadOf: string | undefined): boolean =>
  canBeAsked(is) || (is === 'waiting' && !isResident(agent) && isSameAgent(agent, insteadOf))

/** The agent an ask keeps this comment for, until it is solved: nobody else takes it. One that
 *  asked about it keeps it while the answer is awaited. */
export const keptFor = (comment: ElementComment): string | undefined =>
  isAskId(comment.reviewId) && (comment.forAgent || comment.questionId) && !comment.resolvedAt
    ? (comment.targetAgent ?? roleName(DEFAULT_ROLE_ID))
    : undefined

/** One comment that was not asked for, and why. `gone` is one that is deleted, that never was
 *  on this canvas, or whose frame is deleted. */
export interface NotFree {
  id: string
  why: Exclude<AgentStanding, Askable> | 'gone'
  agent?: string
}

/** What the server answers to an ask. */
export interface AskAnswer {
  /** absent when no comment was left to ask for: then nothing was saved, and nothing spent */
  ask?: { id: string; agent: string; author: string; sentAt: number }
  /** the comments this ask has */
  asked: string[]
  notFree: NotFree[]
}

/** Whether an ask keeps this comment for another agent than this one. */
export function isAskedOfAnother(comment: ElementComment, agent: string | undefined): boolean {
  const asked = keptFor(comment)
  return asked !== undefined && !isSameAgent(asked, agent)
}
