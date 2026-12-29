import * as actions from './actions.ts'
import { loggable } from './db/failure.ts'
import * as allowance from './allowance.ts'
import { canEditCanvas } from './access.ts'
import { resolveCommentMentions, threadAuthorIds } from './canvasPeople.ts'
import { askByName } from './commentAsks.ts'
import { giveTaskBack, type TaskLimit } from './commentTasks.ts'
import { store } from './store.ts'
import { isResident, isSameAgent } from '../shared/asks.ts'
import { waitsForAnswer } from '../shared/questions.ts'
import type { ResolvedMentions } from '../shared/personMentions.ts'
import type { ActorKind, Canvas, ElementComment } from '../shared/types.ts'

/**
 * Who the words of a comment or of an answer ask, and when. A comment that comes whole
 * is read as it is posted. One whose words were not finished is read when its
 * browser says that they are, when they rested for two minutes, or when somebody
 * answers: the three call `finishWords`. An answer is always whole: `answer` posts it, and
 * its request goes on the comment it answers. What leaves then is decided by
 * server/commentLife.ts; here is only what takes time, the names, the meter and the ask.
 */

interface Read {
  mentions: ResolvedMentions
  /** the first agent they name, when their author may ask it */
  agent?: string
  /** a task was spent for it; `held` is the account whose free task it is */
  paid: boolean
  held?: string
  /** the role was not asked: no task is left */
  limit?: TaskLimit
}

interface HowToRead {
  authorIds?: readonly string[]
  picked?: unknown
  /** whether this agent has to be asked now; one that is there already costs nothing */
  isNew?: (agent: string) => boolean
  /** an agent wrote them: the name of an outside agent is only a word then */
  byAgent?: boolean
}

/**
 * Read who the words name, and spend a task when they ask a role of Diazo. The name of an
 * agent is only a word when its author cannot edit, since it would make the
 * changes that they may not, and when no task is left. The rights are those of now.
 */
export async function readNames(
  canvas: Canvas,
  userId: string | undefined,
  text: string,
  { authorIds, picked, isNew = () => true, byAgent = false }: HowToRead = {},
): Promise<Read> {
  const mentions = await resolveCommentMentions(canvas, text, { authorIds, picked })
  const agent = byAgent ? mentions.agents.find(isResident) : mentions.agents[0]
  const mayAsk = () => mayEdit(canvas, userId)
  if (!agent || !userId || !mayAsk()) return { mentions, paid: false }
  if (!isResident(agent) || !isNew(agent)) return { mentions, agent, paid: false }
  const gate = await allowance.consumeResidentTask(userId)
  if (!gate.ok) return { mentions, paid: false, limit: { used: gate.used, limit: gate.limit } }
  const held = allowance.heldTask(gate, userId)
  if (mayAsk()) return { mentions, agent, paid: true, ...(held ? { held } : {}) }
  await giveTaskBack(held)
  return { mentions, paid: false }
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
export async function finishLater(commentId: string): Promise<void> {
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
  if (comment.parentId) return askAgain(canvas, comment, comment.parentId)
  const life = actions.lifeOf(comment)
  const before = life.before ? await resolveCommentMentions(canvas, life.before) : undefined
  /* the last thing that can fail but the ask: it spends a task */
  const isNew = (agent: string) => actions.requestInWords(comment, agent) === 'ask'
  const read = await readNames(canvas, comment.fromUserId, comment.text, { picked: life.picked, isNew })
  const { agent, held } = read
  const words = { change: life.change, people: read.mentions.ids, before: before?.ids, agent, held }
  if (agent && !isResident(agent) && isNew(agent)) {
    const by = { id: comment.fromUserId, name: comment.from }
    await askByName({ canvas, agent, root: comment, by }, (ask) => actions.tellWords(commentId, { ...words, ask }))
    return undefined
  }
  /* somebody else was asked while the names were read: this role needs a task now */
  if (agent && !read.paid && isNew(agent)) return tell(commentId)
  const told = actions.tellWords(commentId, words)
  /* the comment is gone, its words changed, or the role had been asked already */
  if (!told?.asked) await giveTaskBack(held)
  if (told?.asked) unasked.delete(commentId)
  else if (read.limit) unasked.add(commentId)
  return told && read.limit
}

/* ---- an answer ---- */

export interface Answering {
  canvas: Canvas
  /** any comment of the thread */
  to: ElementComment
  text: string
  by: { id?: string; name: string }
  kind?: ActorKind
  picked?: unknown
  /** post nothing when the agent it names cannot be asked, as no task is left */
  refusesLimit?: boolean
  /** the answer that asked, when these words are one of its buttons: posted only while its
   *  question waits */
  question?: string
}

interface Answered {
  /** absent when nothing was posted: the thread was solved meanwhile, or `limit` says why */
  reply?: ElementComment
  /** the role it names was not asked: no task is left */
  limit?: TaskLimit
  /** the question of the button was over before these words came */
  isLate?: true
}

const mayEdit = (canvas: Canvas, userId: string | undefined): boolean => {
  const now = store.getCanvas(canvas.id)
  return !!userId && !!now && canEditCanvas(userId, now)
}

/** Whether words with these names answer the question of this comment: they name its agent,
 *  or nobody. Another agent is given the comment instead, and a person is who they are for. */
function answers(root: ElementComment | undefined, { agents, ids }: ResolvedMentions): boolean {
  if (!root) return false
  const [named] = agents
  return named ? isSameAgent(named, root.targetAgent) : !ids.length
}

/**
 * Post an answer. The first agent that it names is asked for the comment it answers, with
 * the whole thread, by the person who writes: whoever had that comment has it no more. The
 * database has the ask before anybody hears of the answer. When nothing was posted, nothing
 * was spent.
 *
 * While an agent's question waits, the words of a person who can edit answer it, and cost
 * nothing, also when they name that agent. Words that name somebody else are for them.
 */
export async function answer(answering: Answering): Promise<Answered> {
  const { canvas, to, text, by, kind = 'user', picked, refusesLimit = false, question } = answering
  const rootId = to.parentId ?? to.id
  const asking = () => {
    const root = actions.findComment(rootId)
    return root && waitsForAnswer(root) ? root : undefined
  }
  const isLate = () => question !== undefined && asking()?.questionId !== question
  if (isLate()) return { isLate: true }
  const waitsAlready = (agent: string) => {
    const root = actions.findComment(rootId)
    if (asking() && isSameAgent(agent, root?.targetAgent)) return true
    return !!root && isResident(agent) && actions.waitsFor(root, agent, by.id)
  }
  const read = await readNames(canvas, by.id, text, {
    authorIds: threadAuthorIds(to),
    picked,
    byAgent: kind === 'agent',
    isNew: (agent) => !waitsAlready(agent),
  })
  const { agent, held, limit } = read
  /* an agent began on it in between: it has to be asked once more */
  if (agent && isResident(agent) && !read.paid && !waitsAlready(agent)) return answer(answering)
  if (limit && refusesLimit) return { limit }
  /* read after the wait, and posted with nothing awaited: the first answer counts */
  if (isLate()) return { isLate: true }
  const isAnswer = kind === 'user' && mayEdit(canvas, by.id) && answers(asking(), read.mentions)
  const post = () => {
    const posted = actions.replyToComment(rootId, text, by.name, by.id, kind, read.mentions, agent)
    if (posted && isAnswer) actions.answerQuestion(rootId, posted)
    return posted
  }
  const root = actions.openThread(rootId)?.root
  const isAsk = agent !== undefined && !waitsAlready(agent)
  let reply: ElementComment | undefined
  try {
    if (root && isAsk)
      reply = await askByName({ canvas, agent, root, by }, (ask) => {
        const posted = post()
        if (posted) actions.placeAsk(ask, agent, [rootId], { held, how: 'name' })
        return posted
      })
    else if (root) reply = post()
  } finally {
    if (!reply) await giveTaskBack(held)
  }
  if (!reply) return {}
  if (limit) unasked.add(reply.id)
  return { reply, ...(limit ? { limit } : {}) }
}

/** An answer whose role went unasked, as no task was left, is sent again: its role is asked
 *  if a task is there now. */
async function askAgain(canvas: Canvas, reply: ElementComment, rootId: string): Promise<TaskLimit | undefined> {
  const root = actions.openThread(rootId)?.root
  if (!root || !unasked.has(reply.id)) return undefined
  const { agent, held, limit } = await readNames(canvas, reply.fromUserId, reply.text, {
    authorIds: threadAuthorIds(reply),
  })
  if (!agent) return limit
  const by = { id: reply.fromUserId, name: reply.from }
  let isAsked = false
  try {
    await askByName({ canvas, agent, root, by }, (ask) => {
      isAsked = actions.placeAsk(ask, agent, [rootId], { held, how: 'name' }).length > 0
      if (isAsked) actions.answerAsks(reply, agent)
    })
  } finally {
    if (isAsked) unasked.delete(reply.id)
    else await giveTaskBack(held)
  }
  return undefined
}

actions.onWordsRested((commentId) => void finishLater(commentId))

/* ---- no task left ---- */

/* the comments saved without asking the role they name, as no task was left. A
   tab keeps the words of an answer in its field then, and sends them again */
const unasked = new Set<string>()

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
