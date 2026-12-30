import * as actions from './actions.ts'
import * as allowance from './allowance.ts'
import { resolveCommentMentions, threadAuthorIds } from './canvasPeople.ts'
import { askByName } from './commentAsks.ts'
import { giveTaskBack, type TaskLimit } from './commentTasks.ts'
import * as persist from './db/persist.ts'
import { inOrder } from './inOrder.ts'
import { askedName, isResident } from '../shared/asks.ts'
import { ANOTHER_WAY } from '../shared/buttonWords.ts'
import { isSolvedByAgent } from '../shared/solved.ts'
import type { Canvas, ElementComment } from '../shared/types.ts'

interface OnceMore {
  canvas: Canvas
  /** the first comment of its thread */
  commentId: string
  /** what one adds; without it, "Do it another way." */
  text?: string
  by: { id: string; name: string }
  picked?: unknown
}

type AskedOnceMore =
  | { reply: ElementComment }
  /** no task is left */
  | { limit: TaskLimit }
  /** it is open, or no agent solved it, or it cannot open */
  | { stays: true }

/**
 * A comment that an agent solved is asked for once more: it opens again, the words are one's
 * answer in the thread, and the agent that solved it is asked, or the one that the words name.
 * All of it or nothing: when no task is left, or the database refuses, the comment stays solved.
 * The caller has checked the right to edit. Sent again, a request that went through is the same.
 */
export const askOnceMore = (asking: OnceMore): Promise<AskedOnceMore> =>
  inOrder(`once more ${asking.commentId}`, () => askNow(asking))

async function askNow({ canvas, commentId, text = ANOTHER_WAY, by, picked }: OnceMore): Promise<AskedOnceMore> {
  const root = canBeAskedOnceMore(commentId)
  const words = text.trim() || ANOTHER_WAY
  if (!root) {
    const reply = sentBefore(commentId, words, by.id)
    return reply ? { reply } : { stays: true }
  }
  const mentions = await resolveCommentMentions(canvas, words, { authorIds: threadAuthorIds(root), picked })
  const agent = mentions.agents[0] ?? askedName(root.resolvedBy)
  if (!agent) return { stays: true }
  const gate = isResident(agent) ? await allowance.consumeResidentTask(by.id) : undefined
  if (gate?.ok === false) return { limit: { used: gate.used, limit: gate.limit } }
  const held = gate && allowance.heldTask(gate, by.id)
  let reply: ElementComment | undefined
  try {
    reply = await askByName({ canvas, agent, root, by, opens: true }, (ask) => {
      /* somebody may have opened it while the database wrote */
      if (!canBeAskedOnceMore(commentId)) return undefined
      actions.openAgain(commentId, by.name)
      const said = actions.replyToComment(commentId, words, by.name, by.id, 'user', mentions, agent)
      actions.placeAsk(ask, agent, [commentId], { held, how: 'name' })
      /* what opening it wrote comes after the ask, and knows nothing of it */
      const now = actions.findComment(commentId)
      if (now) persist.saveComment(now)
      return said
    })
  } finally {
    if (!reply) await giveTaskBack(held)
  }
  return reply ? { reply } : { stays: true }
}

function canBeAskedOnceMore(commentId: string): ElementComment | undefined {
  const root = actions.findComment(commentId)
  return root && isSolvedByAgent(root) && !actions.whyStaysSolved(commentId) ? root : undefined
}

/** The answer that this person's same request left, while its agent still has to come. */
function sentBefore(commentId: string, text: string, userId: string): ElementComment | undefined {
  const root = actions.findComment(commentId)
  if (!root?.forAgent || root.resolvedAt) return undefined
  const last = actions
    .commentThread(root)
    .filter((c) => c.parentId === root.id)
    .at(-1)
  return last?.fromUserId === userId && last.text === text ? last : undefined
}
