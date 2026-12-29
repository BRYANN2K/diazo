import * as actions from './actions.ts'
import * as allowance from './allowance.ts'
import { begin } from './changedThings.ts'
import { changed } from './commentLife.ts'
import { giveTaskBack, type TaskLimit } from './commentTasks.ts'
import { finishWords } from './commentWords.ts'
import { inOrder } from './inOrder.ts'
import * as persist from './db/persist.ts'
import type { inkThings } from './reviewInput.ts'
import { withMoreInk, type MoreInk } from './sketchInk.ts'
import { store } from './store.ts'
import type { DrawingLock } from '../shared/comments.ts'
import { isSameThing, onThings, thingFields, thingsOf } from '../shared/commentThings.ts'
import type { MarkTarget } from '../shared/reviewInk.ts'
import type { ElementComment } from '../shared/types.ts'

/**
 * What a browser asks of one comment: to make it, to change its words, to delete
 * it, to bring it back. Each is written first, then told to everybody, then
 * answered, so an answer is a promise that a restart keeps, and what the database
 * refused happened to nobody. The requests of one comment are served one after the
 * other: the last one is the last one in the database too.
 */

/* ---- make it, once ---- */

export type Refused = 'taken' | 'deleted'
interface Owner {
  canvasId: string
  userId: string
  drawn: boolean
}

/**
 * Make a comment under the id its browser chose, once. Sent again by the same
 * person on the same canvas, it is the comment as it stands, whatever words come
 * with it. An id that anything else has, on any canvas, in memory or in the
 * database, is `taken`; one whose author deleted the comment does not bring it back.
 */
export async function once<Made>(
  id: string | undefined,
  owner: Owner,
  make: () => Promise<Made>,
): Promise<Made | { again: ElementComment } | { refused: Refused }> {
  return id ? inOrder(id, () => first(id, owner, make)) : make()
}

async function first<Made>(
  id: string,
  { canvasId, userId, drawn }: Owner,
  make: () => Promise<Made>,
): Promise<Made | { again: ElementComment } | { refused: Refused }> {
  if (actions.findUnsent(id)) return { refused: 'taken' }
  const here = actions.findComment(id)
  const found = here ?? (await persist.readComment(id))
  if (!found) return unwanted.get(id) === userId ? { refused: 'deleted' } : make()
  if (found.canvasId !== canvasId || found.fromUserId !== userId) return { refused: 'taken' }
  if (persist.isDeletedComment(found)) return { refused: 'deleted' }
  if (found.parentId || !!found.ink !== drawn) return { refused: 'taken' }
  return isUntold(found, here) ? make() : { again: found }
}

/** A comment that the database has and nobody was told of: its connection was lost
 *  before it could say so. Memory keeps every other open one. */
const isUntold = (found: ElementComment, here: ElementComment | undefined) => !here && !found.resolvedAt

/** The comment this person made under this id, for a request that is sent again
 *  after the frame or the page it names was deleted. */
export async function madeBefore(id: string | undefined, userId: string): Promise<ElementComment | undefined> {
  if (!id) return undefined
  const found = await inOrder(id, async () => actions.findComment(id))
  return found?.fromUserId === userId && !found.parentId ? found : undefined
}

/* ---- change it, delete it, bring it back ---- */

/** The comment with this id, also an old one that is solved and not in memory. */
export async function findWritten(id: string): Promise<ElementComment | undefined> {
  /* a mark that was never sent is changed by no request of this kind */
  if (actions.findUnsent(id)) return undefined
  const here = actions.findComment(id)
  if (here) return here
  const found = await persist.readComment(id)
  return found && !persist.isDeletedComment(found) && !isUntold(found, here) ? found : undefined
}

/** The comment that the database has, that this person made and that nobody was told of,
 *  not even them: their browser heard of an error. */
export async function findUntold(id: string, userId: string): Promise<ElementComment | undefined> {
  if (actions.findUnsent(id)) return undefined
  const here = actions.findComment(id)
  const found = here ?? (await persist.readComment(id))
  if (!found || found.parentId || found.fromUserId !== userId) return undefined
  return isUntold(found, here) ? found : undefined
}

/** Delete such a comment. Nobody hears of it, since nobody knew it. Undone, it comes
 *  back as one whose words were not finished, and is told then. */
export async function removeUntold(comment: ElementComment): Promise<void> {
  const life = await persist.readCommentLife(comment.id)
  await persist.deleteCommentNow(comment)
  if (life) actions.keepForUndo(comment, life)
}

/** New words, by the author of a comment that nothing locks. Somebody may answer
 *  while they are written: the words stay as they were then, and the lock is the answer. */
export async function saveWords(
  comment: ElementComment,
  text: string,
  picked: readonly string[] | undefined,
  userId: string,
): Promise<DrawingLock | undefined> {
  const { id } = comment
  /* the words of before must not be told while the new ones are on their way */
  if (actions.isUnfinished(id)) actions.startRest(id)
  await persist.saveCommentNow({ ...comment, text }, changed(actions.lifeOf(comment), picked))
  const now = actions.findComment(id) ?? comment
  const lock = actions.lockOf(now, userId)
  if (lock) await persist.saveCommentNow(now)
  else actions.writeWords(now, text, picked)
  return lock
}

/**
 * What a comment is on, by its author, under the same lock: `sent` is all its things, in
 * the order they were picked, and the last request wins. What it was on already stays as
 * it was saved. Each new one takes its id in the frame first: that is on disk before the
 * comment that names it, and stays there when the thing is taken out.
 */
export async function saveThings(
  comment: ElementComment,
  sent: readonly MarkTarget[],
  by: string,
  userId: string,
): Promise<DrawingLock | undefined> {
  const { id } = comment
  const [{ frameId } = { frameId: '' }] = sent
  const before = thingsOf(comment)
  const things = sent.map((thing) => before.find((one) => isSameThing(one, thing)) ?? thing)
  const named = await actions.nameThings(frameId, things, by)
  /* the frame has another version since, and the ink on it goes along */
  const seen = actions.findComment(id) ?? comment
  const first = actions.lockOf(seen, userId)
  if (first) return first
  const fields = thingFields(seen, named)
  const onNow = (at: ElementComment) => ({ ...fields, targets: begin(fields.targets ?? [], frameOf, at.targets) })
  const on = onNow(seen)
  if (JSON.stringify(on.targets) === JSON.stringify(seen.targets)) return undefined
  if (actions.isUnfinished(id)) actions.startRest(id)
  await persist.saveCommentNow(onThings(seen, on))
  const now = actions.findComment(id) ?? seen
  const lock = actions.lockOf(now, userId)
  /* somebody may have changed a thing while the database wrote */
  if (lock) await persist.saveCommentNow(now)
  else actions.writeThings(now, onNow(now))
  return lock
}

const frameOf = (frameId: string) => store.getFrame(frameId)

/** Whether a drawing has its things, or is a sketch, which has none. */
const saysWhatItIsOn = ({ targets, ink }: ElementComment): boolean => !!targets?.length || !!ink?.sketch

/**
 * What a drawing is on, when its frame answered after it was saved: by its author, under
 * the same lock, and only while it has nothing, so it is said once.
 */
export async function saveNamed(
  comment: ElementComment,
  read: ReturnType<typeof inkThings>,
  by: string,
  userId: string,
): Promise<DrawingLock | undefined> {
  /* asked before a thing takes its id: a request that changes nothing writes nothing in the frame */
  if (saysWhatItIsOn(comment)) return undefined
  const { targets, sketch, like } = read
  const named = await actions.nameInk({ ink: comment.ink!, targets, like }, by)
  const seen = actions.findComment(comment.id) ?? comment
  const first = actions.lockOf(seen, userId)
  if (first || saysWhatItIsOn(seen)) return first
  const on = { ...named, ...(sketch ? { ink: { ...seen.ink!, sketch } } : {}) }
  await persist.saveCommentNow({ ...seen, ...on })
  const now = actions.findComment(comment.id) ?? seen
  const lock = actions.lockOf(now, userId)
  if (lock) await persist.saveCommentNow(now)
  else actions.writeInk(now, on)
  return lock
}

/**
 * More strokes of a sketch, by its author, under the same lock. The ones that are saved stay
 * as they are. `strokes` when the new ones cannot follow them: they are for another comment.
 */
export async function saveStrokes(
  comment: ElementComment,
  sent: MoreInk,
  userId: string,
): Promise<DrawingLock | 'strokes' | undefined> {
  const { id } = comment
  const frame = store.getFrame(comment.ink?.frameId ?? '')
  const ink = frame ? withMoreInk(comment, sent.ink, frame) : 'strokes'
  if (ink === 'strokes') return ink
  if (!ink) return undefined
  if (actions.isUnfinished(id)) actions.startRest(id)
  await persist.saveCommentNow({ ...comment, ...actions.drawnInk(ink, sent.refs) })
  const now = actions.findComment(id) ?? comment
  const lock = actions.lockOf(now, userId)
  if (lock) await persist.saveCommentNow(now)
  else actions.writeInk(now, actions.drawnInk(ink, sent.refs))
  return lock
}

/** Delete it, for good after a few minutes. The answer is a lock when somebody
 *  answered, solved it or took it while the database wrote. */
export async function remove(comment: ElementComment, userId: string): Promise<DrawingLock | undefined> {
  await persist.deleteCommentNow(comment)
  const now = actions.findComment(comment.id)
  if (!now) return undefined
  const lock = actions.lockOf(now, userId)
  if (lock) await persist.saveCommentNow(now)
  else await giveTaskBack(actions.deleteDrawing(now))
  return lock
}

/* What people deleted before it came here, by id: a request that was lost on its way
   and arrives after its own deletion makes nothing. In memory, the newest thousand. */
const unwanted = new Map<string, string>()
const MOST_UNWANTED = 1_000

export function neverCame(id: string, userId: string) {
  unwanted.delete(id)
  unwanted.set(id, userId)
  const [oldest] = unwanted.keys()
  if (unwanted.size > MOST_UNWANTED && oldest !== undefined) unwanted.delete(oldest)
}

/** Its author wants it after all: it may come under its id. */
export function mayCome(id: string, userId: string) {
  if (unwanted.get(id) === userId) unwanted.delete(id)
}

/**
 * Undo a deletion: the comment is as it was, and nobody is told again. A request
 * that waited for its agent spends the task it gave back; with none left the
 * comment comes back without it, and the limit is the answer. Words that were not
 * finished are now, since no window is open on them.
 */
export async function undoDeletion(
  commentId: string,
): Promise<{ comment: ElementComment; limit?: TaskLimit } | undefined> {
  const removed = actions.removedComment(commentId)
  if (!removed) return undefined
  const { payer } = removed
  const gate = payer ? await allowance.consumeResidentTask(payer) : undefined
  const held = gate && payer ? allowance.heldTask(gate, payer) : undefined
  try {
    await persist.saveCommentNow(removed.comment, removed.life)
  } catch (err) {
    await giveTaskBack(held)
    throw err
  }
  const comment = actions.restoreComment(commentId, { held, unasked: gate?.ok === false })
  if (!comment) {
    /* the time to undo it ended meanwhile */
    await giveTaskBack(held)
    await persist.deleteCommentNow(removed.comment)
    return undefined
  }
  if (gate?.ok === false) return { comment, limit: { used: gate.used, limit: gate.limit } }
  const limit = actions.isUnfinished(commentId) ? await finishWords(commentId) : undefined
  return { comment, ...(limit ? { limit } : {}) }
}
