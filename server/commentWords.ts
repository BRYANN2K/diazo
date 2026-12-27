import * as actions from './actions.ts'
import * as allowance from './allowance.ts'
import { canEditCanvas } from './access.ts'
import { resolveCommentMentions, threadAuthorIds } from './canvasPeople.ts'
import * as persist from './db/persist.ts'
import { store } from './store.ts'
import { mentionedRole } from '../shared/agents.ts'
import type { ResolvedMentions } from '../shared/personMentions.ts'
import { isTaken } from '../shared/comments.ts'
import { canvasPages } from '../shared/pages.ts'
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
 *  role was named and no task is left. Never rejects. */
export function finishWords(commentId: string): Promise<TaskLimit | undefined> {
  const before = telling.get(commentId)
  const mine = (before ?? Promise.resolve())
    .then(() => tell(commentId))
    .catch((err: unknown) => {
      console.error(`[comments] could not tell the words of ${commentId}`, err)
      return undefined
    })
    .finally(() => {
      if (telling.get(commentId) === mine) telling.delete(commentId)
    })
  telling.set(commentId, mine)
  return mine
}

/** Somebody answers in the thread of this comment: when its words were still
 *  waiting, they are finished, and told before the answer is posted. */
export async function finishBeforeAnswer(comment: ElementComment): Promise<void> {
  const rootId = comment.parentId ?? comment.id
  if (actions.isUnfinished(rootId)) await finishWords(rootId)
}

async function tell(commentId: string): Promise<TaskLimit | undefined> {
  const comment = actions.findComment(commentId)
  const canvas = comment && store.getCanvas(comment.canvasId)
  if (!comment || !canvas || lostPlace(comment)) return undefined
  const life = actions.lifeOf(comment)
  const authorIds = comment.parentId ? threadAuthorIds(comment) : []
  /* solved, or taken by an agent: its words ask nobody any more */
  const asked = comment.forAgent === true || !!comment.resolvedAt || isTaken(comment)
  const [before, read] = await Promise.all([
    life.before ? resolveCommentMentions(canvas, life.before, { authorIds }) : undefined,
    readNames(canvas, comment.fromUserId, comment.text, { authorIds, picked: life.picked, asked }),
  ])
  const told = actions.tellWords(commentId, { ...read, change: life.change, before: before?.ids })
  /* the comment is gone, its words changed, or the role had been asked already */
  if (!told?.asked) await giveTaskBack(read.held)
  await giveTaskBack(told?.released)
  if (told?.asked) unasked.delete(commentId)
  else if (read.limit) unasked.add(commentId)
  return told && read.limit
}

actions.onWordsRested((commentId) => void finishWords(commentId))

/**
 * Undo a deletion: the comment is as it was, and nobody is told again. A request
 * that waited for its agent spends the task it gave back; with none left the
 * comment comes back without it, and the limit is the answer. Words that were not
 * finished are now, since no window is open on them.
 */
export async function undoDeletion(
  commentId: string,
): Promise<{ comment: ElementComment; limit?: TaskLimit } | undefined> {
  const payer = actions.removedComment(commentId)?.payer
  const gate = payer ? await allowance.consumeResidentTask(payer) : undefined
  const held = gate && payer ? allowance.heldTask(gate, payer) : undefined
  const comment = actions.restoreComment(commentId, { held, unasked: gate?.ok === false })
  if (!comment) {
    /* undone twice at once */
    await giveTaskBack(held)
    return undefined
  }
  if (gate?.ok === false) return { comment, limit: { used: gate.used, limit: gate.limit } }
  const limit = actions.isUnfinished(commentId) ? await finishWords(commentId) : undefined
  return { comment, ...(limit ? { limit } : {}) }
}

/** Which of the two a comment is about is gone, clicked or drawn: its words cannot
 *  change here, and nobody is told them. */
export function lostPlace(comment: ElementComment): 'frame' | 'page' | undefined {
  if (!actions.isCommentShown(comment)) return 'frame'
  if (comment.frameId) return undefined
  const canvas = store.getCanvas(comment.canvasId)
  return canvas && canvasPages(canvas).some((page) => page.id === comment.pageId) ? undefined : 'page'
}

/** Once a comment that is on its way under this id is here, or was refused. */
export async function arrived(id: string): Promise<void> {
  await arriving.get(id)
}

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

/* ---- the id a browser gives ---- */

export type Refused = 'taken' | 'deleted'

/* the ids being used for the first time, so that two requests at once are one after the other */
const arriving = new Map<string, Promise<unknown>>()

/**
 * Make a comment under the id its browser chose, once. Sent again by the same
 * person on the same canvas, it is the comment as it stands, whatever words come
 * with it. An id that anything else has, on any canvas, in memory or in the
 * database, is `taken`; one whose comment was deleted does not come back.
 */
export async function once<Made>(
  id: string | undefined,
  owner: { canvasId: string; userId: string; drawn: boolean },
  make: () => Promise<Made>,
): Promise<Made | { again: ElementComment } | { refused: Refused }> {
  if (!id) return make()
  while (arriving.has(id)) await arriving.get(id)
  const making = first(id, owner, make)
  arriving.set(
    id,
    making.then(
      () => {},
      () => {},
    ),
  )
  return making.finally(() => arriving.delete(id))
}

async function first<Made>(
  id: string,
  { canvasId, userId, drawn }: { canvasId: string; userId: string; drawn: boolean },
  make: () => Promise<Made>,
): Promise<Made | { again: ElementComment } | { refused: Refused }> {
  if (actions.wasDeleted(id)) return { refused: 'deleted' }
  const found = actions.findComment(id) ?? (await persist.readComment(id))
  if (!found) return make()
  const same = found.canvasId === canvasId && found.fromUserId === userId && !found.parentId && !!found.ink === drawn
  return same ? { again: found } : { refused: 'taken' }
}
