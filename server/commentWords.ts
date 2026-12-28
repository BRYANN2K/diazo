import * as actions from './actions.ts'
import { loggable } from './db/failure.ts'
import * as allowance from './allowance.ts'
import { canEditCanvas } from './access.ts'
import { resolveCommentMentions, threadAuthorIds } from './canvasPeople.ts'
import { store } from './store.ts'
import { mentionedRole } from '../shared/agents.ts'
import type { ResolvedMentions } from '../shared/personMentions.ts'
import { isTaken } from '../shared/comments.ts'
import type { Canvas, ElementComment } from '../shared/types.ts'

/**
 * Who the words of a person's comment ask, and when. A comment that comes whole
 * is read as it is posted. One whose words were not finished is read when its
 * browser says that they are, when they rested for two minutes, or when somebody
 * answers: the three call `finishWords`. What leaves then is decided by
 * server/commentLife.ts; here is only what takes time, the names and the meter.
 */

export interface TaskLimit {
  used: number
  limit: number
}

interface Asked {
  /** as they are read, without the role when the author may not ask it */
  mentions: ResolvedMentions
  /** a task was there for the role; `held` is the account whose free task it is */
  paid: boolean
  held?: string
  /** the role was not asked: no task is left */
  limit?: TaskLimit
}

/** Give back the task a request spent, to the account that paid, if one did. */
export async function giveTaskBack(payer: string | undefined): Promise<void> {
  if (!payer) return
  await allowance.giveBackResidentTask(payer).catch((err) => {
    console.error(`[comments] could not give a resident task back to ${payer}:`, err)
  })
}

/**
 * Read who the words name, and spend a task when they name a role. The name of a
 * role is only a word when its author cannot edit, since an agent would make the
 * changes that they may not, and when no task is left. The rights are those of now.
 */
export async function readNames(
  canvas: Canvas,
  userId: string | undefined,
  text: string,
  options: { authorIds?: readonly string[]; picked?: unknown; asked?: boolean } = {},
): Promise<Asked> {
  const mentions = await resolveCommentMentions(canvas, text, options)
  if (!mentionedRole(mentions.roleText)) return { mentions, paid: false }
  const word: Asked = { mentions: { ...mentions, roleText: '' }, paid: false }
  const mayAsk = () => {
    const now = store.getCanvas(canvas.id)
    return !!now && canEditCanvas(userId, now)
  }
  if (!userId || !mayAsk()) return word
  if (options.asked) return { mentions, paid: false }
  const gate = await allowance.consumeResidentTask(userId)
  if (!gate.ok) return { ...word, limit: { used: gate.used, limit: gate.limit } }
  const held = allowance.heldTask(gate, userId)
  if (mayAsk()) return { mentions, paid: true, ...(held ? { held } : {}) }
  await giveTaskBack(held)
  return word
}

/* one telling at a time for a comment: the browser and the clock may say
   "finished" at the same instant, and only one task is there to spend */
const telling = new Map<string, Promise<unknown>>()

/** The words of a comment are finished: tell who they name. However often it is
 *  said, each person and the role hear of it once. Answers with the limit when a
 *  role was named and no task is left. Rejects when the names could not be read:
 *  the words still wait then. */
export function finishWords(commentId: string): Promise<TaskLimit | undefined> {
  const next = () => tell(commentId)
  const mine = (telling.get(commentId) ?? Promise.resolve()).then(next, next)
  telling.set(commentId, mine)
  const over = () => {
    if (telling.get(commentId) === mine) telling.delete(commentId)
  }
  mine.then(over, over)
  return mine
}

/** The same, when nobody waits to hear that it failed: it is tried again after a rest. */
async function finishLater(commentId: string): Promise<void> {
  try {
    await finishWords(commentId)
  } catch (err) {
    console.error(`[comments] could not tell the words of ${commentId}:`, loggable(err))
    actions.startRest(commentId)
  }
}

/** Somebody answers in the thread of this comment: when its words were still
 *  waiting, they are finished, and told before the answer is posted. */
export async function finishBeforeAnswer(comment: ElementComment): Promise<void> {
  const rootId = comment.parentId ?? comment.id
  if (actions.isUnfinished(rootId)) await finishLater(rootId)
}

async function tell(commentId: string): Promise<TaskLimit | undefined> {
  const comment = actions.findComment(commentId)
  const canvas = comment && store.getCanvas(comment.canvasId)
  if (!comment || !canvas || actions.lostPlace(comment)) return undefined
  const life = actions.lifeOf(comment)
  const authorIds = comment.parentId ? threadAuthorIds(comment) : []
  /* solved, or taken by an agent: its words ask nobody any more */
  const asked = comment.forAgent === true || !!comment.resolvedAt || isTaken(comment)
  const before = life.before ? await resolveCommentMentions(canvas, life.before, { authorIds }) : undefined
  /* the last thing that can fail: it spends a task */
  const read = await readNames(canvas, comment.fromUserId, comment.text, { authorIds, picked: life.picked, asked })
  const told = actions.tellWords(commentId, { ...read, change: life.change, before: before?.ids })
  /* the comment is gone, its words changed, or the role had been asked already */
  if (!told?.asked) await giveTaskBack(read.held)
  await giveTaskBack(told?.released)
  if (told?.asked) unasked.delete(commentId)
  else if (read.limit) unasked.add(commentId)
  return told && read.limit
}

actions.onWordsRested((commentId) => void finishLater(commentId))

/* ---- no task left ---- */

/* the comments saved without asking the role they name, as no task was left. A
   tab keeps the words of an answer in its field then, and sends them again */
const unasked = new Set<string>()

export const wentUnasked = (commentId: string) => void unasked.add(commentId)

/** The answer this person already left in the thread with the same words, when its
 *  role went unasked: sent again, it is the same answer. */
export function unaskedAnswer(rootId: string, userId: string, text: string): ElementComment | undefined {
  const root = actions.findComment(rootId)
  return (
    root &&
    actions
      .commentThread(root)
      .find((c) => c.parentId === root.id && c.fromUserId === userId && c.text === text && unasked.has(c.id))
  )
}
