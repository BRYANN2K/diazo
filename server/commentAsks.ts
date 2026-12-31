import { nanoid } from 'nanoid'
import * as actions from './actions.ts'
import * as allowance from './allowance.ts'
import { giveTaskBack, type TaskLimit } from './commentTasks.ts'
import { inOrder } from './inOrder.ts'
import * as persist from './db/persist.ts'
import { loggable } from './db/failure.ts'
import { agentOn, isNotDone } from '../shared/comments.ts'
import {
  canBeGiven,
  isAskId,
  isNameAsk,
  isResident,
  keptFor,
  newAskId,
  type AskAnswer,
  type NotFree,
} from '../shared/asks.ts'
import { DEFAULT_ROLE_ID, roleName } from '../shared/agents.ts'
import { commentPageId } from '../shared/commentPlace.ts'
import { canvasPages } from '../shared/pages.ts'
import type { Review } from '../shared/reviewInk.ts'
import type { Canvas, ElementComment } from '../shared/types.ts'

/**
 * A person asks one agent to do some open comments, with a button (`askAgent`) or by its name
 * in the words of a comment (`askByName`). These are the two ways in: the asks
 * of a canvas are served one after the other, so two people who ask for the same comments
 * never both have one. The database has the whole ask before anybody hears of it, and what
 * it refused happened to nobody. The caller has checked the right to edit.
 */

interface AskRequest {
  canvas: Canvas
  /** a name `askedName` gave */
  agent: string
  /** an answer stands for its thread */
  commentIds: readonly string[]
  by: { id: string; name: string }
  /** the outside agent they may still wait for: the person takes them from it */
  insteadOf?: string
  /** asked from the thread itself: no status moves, and no `review.sent` */
  again?: boolean
}

type Outcome = AskAnswer | { limit: TaskLimit }

export const askAgent = (request: AskRequest): Promise<Outcome> =>
  inOrder(`asks of ${request.canvas.id}`, () => ask(request))

async function ask(request: AskRequest): Promise<Outcome> {
  const { agent, by } = request
  if (!choose(request).free.length) return madeBefore(request) ?? { asked: [], notFree: choose(request).notFree }
  const gate = isResident(agent) ? await allowance.consumeResidentTask(by.id) : undefined
  if (gate?.ok === false) return { limit: { used: gate.used, limit: gate.limit } }
  const held = gate && allowance.heldTask(gate, by.id)
  let made: Made | undefined
  try {
    made = await save(request, held)
  } finally {
    if (!made) await giveTaskBack(held)
  }
  return made ? answerFor(request, made) : { asked: [], notFree: choose(request).notFree }
}

interface Made {
  ask: Review
  asked: readonly ElementComment[]
}

/** The first comments of the threads that were named, once each: those that can be asked
 *  for now, and why the others cannot. */
function choose({ canvas, commentIds, insteadOf }: AskRequest): { free: ElementComment[]; notFree: NotFree[] } {
  const free = new Map<string, ElementComment>()
  const notFree = new Map<string, NotFree>()
  for (const id of commentIds) {
    const named = actions.findComment(id)
    const root = named?.parentId ? actions.findComment(named.parentId) : named
    if (!root || root.canvasId !== canvas.id || !actions.isCommentShown(root)) {
      notFree.set(id, { id, why: 'gone' })
      continue
    }
    const standing = actions.standingOf(root)
    const { is, agent } = standing
    if (is === 'free' || is === 'failed' || canBeGiven(standing, insteadOf)) free.set(root.id, root)
    else notFree.set(root.id, { id: root.id, why: is, ...(agent ? { agent } : {}) })
  }
  return { free: [...free.values()], notFree: [...notFree.values()] }
}

/** The database first, then everybody. Undefined when nothing was left to ask for: nothing
 *  is saved then. Throws when the database refused, and then nobody heard of it. */
async function save(request: AskRequest, held: string | undefined): Promise<Made | undefined> {
  const { canvas, agent, by, again, insteadOf } = request
  /* chosen here again: the meter is in the database too, and took its time */
  const { free } = choose(request)
  const [first] = free
  if (!first) return undefined
  const ask = newAsk(canvas, first, by, 'button')
  const ids = free.map((c) => c.id)
  const now = () => ids.flatMap((id) => actions.findComment(id) ?? [])
  const rewritten = await persist.saveAsk(ask, agent, now)
  const asked = actions.placeAsk(ask, agent, ids, { held, how: again ? 'again' : 'button', insteadOf })
  if (!asked.length) {
    persist.forgetAsk(ask.id, now)
    return undefined
  }
  await settleRows(now(), new Set(asked.map((c) => c.id)), rewritten)
  return { ask, asked }
}

function newAsk(canvas: Canvas, first: ElementComment, by: { id?: string; name: string }, how: 'button' | 'name') {
  const at = actions.nextMoment(canvas.id)
  const ask: Review = {
    id: newAskId(nanoid(10), how === 'name'),
    canvasId: canvas.id,
    pageId: commentPageId(canvas, first) ?? canvasPages(canvas)[0]!.id,
    status: 'sent',
    authorName: by.name,
    ...(by.id ? { authorUserId: by.id } : {}),
    createdAt: at,
    sentAt: at,
  }
  return ask
}

interface NameAsk {
  canvas: Canvas
  agent: string
  /** the first comment of the thread */
  root: ElementComment
  by: { id?: string; name: string }
  /** the comment is solved, and opens again with this ask (server/commentAgain.ts) */
  opens?: boolean
}

/**
 * The name of an agent asks it for one comment, whoever has that comment now. The database
 * has the ask first; then `place` does in one step what everybody hears of, and gives the
 * ask to `actions.placeAsk`. When it did not, since the comment was solved or its words
 * changed meanwhile, the ask never was. Throws when the database refused.
 */
export function askByName<Placed>(
  { canvas, agent, root, by, opens = false }: NameAsk,
  place: (ask: Review) => Placed,
): Promise<Placed> {
  return inOrder(`asks of ${canvas.id}`, async () => {
    /* one that opens again was asked for by its own words, or by a name in them, and still is */
    const ask = newAsk(canvas, root, by, opens && !isNameAsk(root.reviewId) ? 'button' : 'name')
    const now = () => [actions.findComment(root.id) ?? []].flat()
    const rewritten = await persist.saveAsk(ask, agent, now, { opens })
    const placed = place(ask)
    if (actions.findReview(ask.id)) await settleRows(now(), new Set([root.id]), rewritten)
    else persist.forgetAsk(ask.id, now)
    return placed
  })
}

/** Somebody may have changed, taken or solved one of these comments while the database
 *  wrote the ask: its row says what memory says before the answer leaves. The ask itself is
 *  saved, so a row that is refused here is only written later. */
async function settleRows(comments: readonly ElementComment[], asked: ReadonlySet<string>, rewritten: string[]) {
  const writes = comments.flatMap((c) => {
    if (!asked.has(c.id)) return [persist.commentStored(c)]
    return rewritten.includes(c.id) ? [persist.saveCommentNow(c)] : []
  })
  for (const result of await Promise.allSettled(writes))
    if (result.status === 'rejected') console.error('[asks] a comment was not written:', loggable(result.reason))
}

function answerFor(request: AskRequest, { ask, asked }: Made): AskAnswer {
  const { id, authorName, sentAt = ask.createdAt } = ask
  const has = new Set(asked.map((c) => c.id))
  return {
    ask: { id, agent: request.agent, author: authorName, sentAt },
    asked: [...has],
    notFree: choose(request).notFree.filter((c) => !has.has(c.id)),
  }
}

/** The ask this person already made for these comments, for a request that is sent again:
 *  its answer came too late, or was lost. It is the same answer, and costs nothing. */
function madeBefore(request: AskRequest): AskAnswer | undefined {
  const { canvas, agent, by } = request
  const ids = new Set(choose(request).notFree.map((c) => c.id))
  for (const { ask, comments } of actions.asksWaitingFor(canvas.id, agent)) {
    const asked = comments.filter((c) => ids.has(c.id))
    if (ask.authorUserId === by.id && asked.length) return answerFor(request, { ask, asked })
  }
  return undefined
}

/**
 * Retry of a comment that an ask keeps for an agent, or that an outside agent had: the same
 * agent is asked again, by the person who presses. Undefined for a role that the words of a
 * comment name, which `retryComment` starts again (server/actions.ts). One that its agent did
 * not do is out of every ask, so it is asked for again whoever the agent is.
 */
export function retryAsk(canvas: Canvas, comment: ElementComment, by: AskRequest['by']): Promise<Outcome> | undefined {
  const agent = keptFor(comment) ?? agentOn(comment) ?? roleName(DEFAULT_ROLE_ID)
  if (!isAskId(comment.reviewId) && !isNotDone(comment) && isResident(agent)) return undefined
  if (!comment.failedAt || comment.resolvedAt) return Promise.resolve({ asked: [], notFree: [] })
  return askAgent({ canvas, agent, commentIds: [comment.id], by, again: true })
}
