import type { AgentTask, ChatMessage, ElementComment, Frame } from '../shared/types.ts'
import type { RunnerPick } from '../shared/agentRunner.ts'
import { DEFAULT_ROLE_ID, roleName } from '../shared/agents.ts'
import { contextFrameIds } from '../shared/askContext.ts'
import { isResident, isSameAgent } from '../shared/asks.ts'
import { chatThreadId } from '../shared/chat.ts'
import {
  isOpen,
  isReviewed,
  canAsk,
  isWorkOver,
  openAsk,
  isDecidable,
  reviewOutcome,
  toRunEffort,
  type AskedComment,
  type Run,
  type RunAsk,
  type RunAsked,
  type RunKind,
  type TransitionOptions,
} from '../shared/runs.ts'
import { factsIn } from '../shared/commentFacts.ts'
import { oneLine } from '../shared/markWords.ts'
import { commentFrameId, type Review } from '../shared/reviewInk.ts'
import { personWords } from '../shared/strokeWords.ts'
import { contextPage } from './askContext.ts'
import * as runs from './runs.ts'
import * as runFrames from './runFrames.ts'

/**
 * The board card and the chat ask, read as runs (docs/runs.md). actions.ts
 * keeps the cards' and asks' own lifecycle as it always did; each step of it
 * calls the matching function here, which moves the run that belongs to it.
 * Work from before runs existed gets its run the first time it moves.
 */

/** The connection, model and effort a pick names, as the row records them. */
function pickFields(pick: RunnerPick | undefined): Pick<Run, 'provider' | 'model' | 'effort'> {
  if (!pick) return {}
  const effort = toRunEffort(pick.effort)
  return { provider: pick.provider, ...(pick.model ? { model: pick.model } : {}), ...(effort ? { effort } : {}) }
}

/** The agent a card is with now: the one that claimed it, else its stage's. */
function cardAgent(card: AgentTask): string {
  if (card.agentName) return card.agentName
  const pipeline = card.pipeline?.length ? card.pipeline : [DEFAULT_ROLE_ID]
  return roleName(pipeline[Math.min(card.stage ?? 0, pipeline.length - 1)] ?? DEFAULT_ROLE_ID)
}

export interface CardRunContext {
  kind?: RunKind
  pageId?: string
  /** the chat thread whose plan queued the card */
  threadId?: string
}

/** A card was queued: its run opens, queued. */
export function cardQueued(canvasId: string, card: AgentTask, context: CardRunContext = {}): Run {
  const existing = runs.runForTask(card.id)
  if (existing) return existing
  return runs.openRun({
    canvasId,
    kind: context.kind ?? 'task',
    agent: cardAgent(card),
    owner: { ...(card.queuedByUserId ? { userId: card.queuedByUserId } : {}), name: card.queuedBy ?? '' },
    title: card.status,
    ...(context.pageId ? { pageId: context.pageId } : {}),
    ...(context.threadId ? { threadId: context.threadId } : {}),
    frameIds: [...(card.scope ? [card.scope.frameId] : []), ...(card.attachments ?? [])],
    ...pickFields(card.runner),
    taskId: card.id,
  })
}

/** The run of a card, opened now for a card from before runs existed. */
export function cardRun(canvasId: string, card: AgentTask): Run {
  return runs.runForTask(card.id) ?? cardQueued(canvasId, card)
}

/** A different kind than the default `task` (a duel's entries). */
export function retagCard(cardId: string, kind: RunKind) {
  const run = runs.runForTask(cardId)
  if (run) runs.updateRun(run.id, { kind })
}

/** An agent took the card; an outside agent's claim says who (`by`). */
export function cardClaimed(canvasId: string, card: AgentTask, claim: TransitionOptions = {}) {
  const run = cardRun(canvasId, card)
  runs.updateRun(run.id, { agent: card.agentName })
  runs.moveRun(run.id, 'running', claim)
}

/** The outside agent that claimed the card left: the run waits in the queue
 *  again as a new attempt, for its stage's agent or anyone who claims it. */
export function cardReleased(canvasId: string, card: AgentTask, reason: string) {
  const run = cardRun(canvasId, card)
  runs.updateRun(run.id, { agent: cardAgent(card) })
  runs.moveRun(run.id, 'queued', { reason, newAttempt: true })
}

/** The process running the card's run stopped before it finished: the run
 *  waits in the queue again as a new attempt, told what the last one did
 *  (server/runResume.ts). */
export function cardResumed(canvasId: string, card: AgentTask, reason: string) {
  const run = cardRun(canvasId, card)
  runs.updateRun(run.id, { agent: cardAgent(card) })
  runs.moveRun(run.id, 'queued', { reason, resumed: true })
}

/** Why the card's agent could not finish it, ahead of the failure itself. */
export function cardError(canvasId: string, card: AgentTask, reason: string) {
  runs.emit(cardRun(canvasId, card).id, { type: 'error', payload: { reason, retryable: true } })
}

/** Down the pipeline: the run waits for the next stage's agent. */
export function cardHandedOff(canvasId: string, card: AgentTask) {
  const run = cardRun(canvasId, card)
  runs.updateRun(run.id, { agent: cardAgent(card) })
  runs.moveRun(run.id, 'queued', { reason: `Handed to ${cardAgent(card)}` })
}

export function cardDone(canvasId: string, card: AgentTask) {
  const run = cardRun(canvasId, card)
  /* a card marked done by hand before any agent took it */
  if (run.state === 'queued') runs.moveRun(run.id, 'running')
  workEnded(run)
}

/** The agent finished: the run waits for a person's decision on each frame it
 *  left, when its kind is reviewed and there is one; else it is done. */
function workEnded(run: Run) {
  const reviewed = isReviewed(run.kind) && runFrames.hasPendingFrame(run.id)
  runs.moveRun(run.id, reviewed ? 'needs_review' : 'done')
}

/** A run waiting for a review ends once none of its frames is left to decide
 *  on, with how the review went. */
export async function settleReview(runId: string, by: string): Promise<Run | undefined> {
  const run = runs.getRun(runId)
  if (run?.state !== 'needs_review') return run
  const records = await runFrames.runFrameRecords(runId)
  if (runs.getRun(runId)?.state !== 'needs_review' || records.some(runFrames.isUndecided)) return runs.getRun(runId)
  const outcome = reviewOutcome(records.map((record) => record.decision))
  return runs.moveRun(runId, 'done', { by, ...(outcome ? { outcome } : {}) })
}

/** A frame left the canvas by hand. A run still at work forgets it; for one that
 *  waits on its review, failed or was stopped, deleting the frame is the decision,
 *  and stays it should the frame come back under its id. */
export async function frameDeleted(frame: Pick<Frame, 'id' | 'name'>, by: string): Promise<void> {
  runFrames.forgetDeleted(frame.id)
  try {
    for (const record of await runFrames.recordsOnFrame(frame.id)) {
      if (record.decision !== 'pending') continue
      const run = await runs.holdRun(record.runId)
      if (!run || !isDecidable(run.state)) continue
      runFrames.recordDecision(record, { decision: 'reverted', by: { name: by } })
      runs.recordDecision(run.id, { frameId: frame.id, name: record.name, decision: 'revert', by, deleted: true })
      await settleReview(run.id, by)
    }
  } catch (err) {
    console.error('[runs] could not settle the reviews of a deleted frame', err)
  }
}

export function cardFailed(canvasId: string, card: AgentTask, reason: string) {
  const run = cardRun(canvasId, card)
  /* a stopped run stays stopped: stopCard pauses the card through failCard */
  if (run.state === 'stopped') return
  runs.moveRun(run.id, 'failed', { error: reason })
}

export function cardStopped(canvasId: string, card: AgentTask, by: string) {
  const run = cardRun(canvasId, card)
  runs.moveRun(run.id, 'stopped', { by, reason: `Stopped by ${by}.` })
}

export function cardRetried(canvasId: string, card: AgentTask, by: string) {
  const run = cardRun(canvasId, card)
  runs.updateRun(run.id, { agent: cardAgent(card) })
  runs.moveRun(run.id, 'queued', { by, reason: `Retried by ${by}` })
}

/* ---- chat asks ---- */

/** An ask for the agent landed in the chat: its run opens, queued. */
export function chatAsked(message: ChatMessage): Run {
  const existing = runs.runForChat(message.id)
  if (existing) return existing
  const pageId = contextPage(message.canvasId, message.context)
  return runs.openRun({
    canvasId: message.canvasId,
    kind: 'chat',
    agent: message.targetAgent ?? roleName(DEFAULT_ROLE_ID),
    owner: { ...(message.fromUserId ? { userId: message.fromUserId } : {}), name: message.from },
    title: message.text,
    ...(pageId ? { pageId } : {}),
    frameIds: contextFrameIds(message.context),
    ...pickFields(message.runner),
    chatMessageId: message.id,
    threadId: chatThreadId(message),
  })
}

export function chatRun(message: ChatMessage): Run {
  return runs.runForChat(message.id) ?? chatAsked(message)
}

export function chatClaimed(message: ChatMessage) {
  const run = chatRun(message)
  if (message.claimedBy) runs.updateRun(run.id, { agent: message.claimedBy })
  runs.moveRun(run.id, 'running')
}

/** The agent answered. A run that ended on a question or a plan waits for the
 *  person instead (chatWaits). */
export function chatAnswered(message: ChatMessage) {
  const run = chatRun(message)
  if (run.state !== 'needs_input') workEnded(run)
}

export function chatFailed(message: ChatMessage, reason: string) {
  const run = chatRun(message)
  if (run.state === 'stopped') return
  runs.moveRun(run.id, 'failed', { error: reason })
}

export function chatStopped(message: ChatMessage, by: string) {
  runs.moveRun(chatRun(message).id, 'stopped', { by, reason: `Stopped by ${by}.` })
}

/** The process answering the ask stopped before it finished: it waits in the
 *  queue again as a new attempt (cardResumed). */
export function chatResumed(message: ChatMessage, reason: string) {
  runs.moveRun(chatRun(message).id, 'queued', { reason, resumed: true })
}

/** The agent takes the ask on as design work: the frames it is about join its run. */
export function askDraws(message: ChatMessage, frameIds: readonly string[]) {
  runs.addFrames(chatRun(message).id, frameIds)
}

/** The chat turn is over and the design loop goes on: the same run and the
 *  same attempt, back in the queue. */
export function askHandedOff(message: ChatMessage) {
  runs.moveRun(chatRun(message).id, 'queued', { reason: 'Starts designing' })
}

export function chatRetried(message: ChatMessage) {
  runs.moveRun(chatRun(message).id, 'queued', { reason: 'Retried' })
}

/* ---- asks on comments (shared/asks.ts) ---- */

/** A comment of an ask, with what its run says of it. */
export interface AskedWork {
  comment: ElementComment
  is: AskedComment['is']
  /** its agent asked about it: nothing to do until a person answers */
  asks?: true
}

/* longer is cut: the comment itself has the rest */
const LABEL_CHARS = 60

/** A comment in a few words, for who has not the comment itself. */
function commentLabel({ text, targets }: ElementComment): string {
  const facts = factsIn(targets)
  const drawn = facts ? Object.values(personWords(facts, 'en')).join(', ') : 'A drawing'
  return oneLine(text.trim() || drawn, LABEL_CHARS)
}

const askedComments = (work: readonly AskedWork[]): AskedComment[] =>
  work.map(({ comment, is, asks }) => ({ id: comment.id, label: commentLabel(comment), is, ...(asks ? { asks } : {}) }))

/** What a page from before a run had its comments reads: true, and the same for everybody. */
const askTitle = ({ length }: readonly AskedWork[]) => `${length} comment${length === 1 ? '' : 's'}`

/** The run of an ask, opened the moment it is made. One for an outside agent is left for it. */
export function askRun(ask: Review, agent: string, work: readonly AskedWork[]): Run {
  const existing = runs.runOfAsk(ask.id)
  if (existing && !isWorkOver(existing.state)) return existing
  const { canvasId, pageId, authorName, authorUserId } = ask
  return runs.openRun({
    canvasId,
    kind: 'review',
    agent,
    owner: { ...(authorUserId ? { userId: authorUserId } : {}), name: authorName },
    title: askTitle(work),
    pageId,
    frameIds: work.flatMap(({ comment }) => commentFrameId(comment) ?? []),
    ...(isResident(agent) ? {} : { route: { to: 'outside', agent } }),
    asked: { id: ask.id, comments: askedComments(work) },
  })
}

/** The agent takes the ask, for the account it works for. */
export function askTaken(run: Run, { name, account }: { name: string; account?: string }) {
  const { account: _before, disconnected: _gone, ...asked } = run.asked!
  runs.setAsked(run.id, { ...asked, ...(account ? { account } : {}) })
  runs.moveRun(run.id, 'running', { by: name, reason: `Taken by ${name}` })
}

const NOTHING_LEFT = 'Nothing was left to do.'

/** A person gave one of its comments to another agent, and it is about to leave the run. */
export function askGiven(run: Run, given: NonNullable<RunAsked['given']>) {
  if (run.asked) runs.setAsked(run.id, { ...run.asked, given })
}

/** Only questions are left of the ask: its run waits for the person. */
export function askWaits(run: Run) {
  if (run.state === 'queued') runs.moveRun(run.id, 'running')
  runs.moveRun(run.id, 'needs_input')
}

/** The comments of the ask changed. Its run follows, and ends once none is left to do. It waits
 *  for the person while only questions are left, and for its agent again once one is answered.
 *  One of Diazo's that is at work moves with the session that works it, which still has words
 *  to say (server/actions.ts, `closeRun`).
 *  `notDone` is a comment that the agent just left, and that is out of the ask: a run that has
 *  nothing else keeps it, to say what it was about, and is done all the same. */
export function askFollowed(run: Run, inAsk: readonly AskedWork[], notDone?: ElementComment) {
  if (!run.asked || isWorkOver(run.state)) return
  const work = notDone && !inAsk.length ? [{ comment: notDone, is: 'failed' as const }] : inAsk
  const isToDo = work.some(({ is, asks }) => (is === 'on' || is === 'next') && !asks)
  const isAsking = work.some(({ asks }) => asks)
  const isOver = !isToDo && !isAsking
  const { given, left, ...asked } = run.asked
  const comments = askedComments(work)
  const gone = goneFrom(run.asked, comments)
  /* it says who has them now once the last one is given, and not while it has others to do */
  runs.setAsked(
    run.id,
    { ...asked, ...(isOver && given ? { given } : {}), ...(gone.length ? { left: gone } : {}), comments },
    askTitle(work),
  )
  if (isToDo) {
    if (run.state === 'needs_input') runs.moveRun(run.id, 'queued', { reason: 'Answered.' })
    return
  }
  if (isResident(run.agent) && run.state === 'running') return
  if (isAsking) return askWaits(run)
  const solved = work.filter(({ is }) => is === 'done')
  const isItsWork = run.state === 'running' || solved.some(({ comment }) => isSameAgent(comment.resolvedBy, run.agent))
  if (!notDone && (!solved.length || !isItsWork)) {
    const reason = given ? `${given.by} gave its comments to ${given.to}.` : NOTHING_LEFT
    return void runs.moveRun(run.id, 'stopped', { reason })
  }
  if (run.state === 'queued') runs.moveRun(run.id, 'running')
  runs.moveRun(run.id, 'done')
}

/** The comments that the run had and has no more. One that comes back is one of its own again. */
function goneFrom({ comments, left = [] }: RunAsked, now: readonly AskedComment[]): string[] {
  const here = new Set(now.map((c) => c.id))
  return [...new Set([...left, ...comments.map((c) => c.id)])].filter((id) => !here.has(id))
}

/** The agent was silent for too long, or its connection was taken away: the ask waits for it again. */
export function askReleased(run: Run, { disconnected }: { disconnected: boolean }) {
  if (run.asked && disconnected) runs.setAsked(run.id, { ...run.asked, disconnected: true })
  const what = disconnected ? 'was disconnected' : 'was silent for ten minutes'
  runs.moveRun(run.id, 'queued', {
    reason: `${run.agent} ${what}. Its comments wait for it again.`,
    newAttempt: true,
  })
}

/** The agent that was disconnected called again: its comments only wait for it now. */
export function askAgentIsBack(run: Run) {
  if (!run.asked?.disconnected) return
  const { disconnected: _gone, ...asked } = run.asked
  runs.setAsked(run.id, asked)
}

/** A person stopped it. `changed`: the agent had written something. */
export function askStopped(run: Run, by: string, changed: boolean) {
  if (run.asked) runs.setAsked(run.id, { ...run.asked, stopped: { by, changed } })
  runs.moveRun(run.id, 'stopped', { by, reason: `Stopped by ${by}.` })
}

/* ---- a run waiting on the person ---- */

/** the question or plan each run at work or waiting has put to the person */
const openAsks = new Map<string, RunAsk>()

/** The agent put a question or a plan to the person: each run it is for says
 *  so, and waits on it once the agent's turn ends (chatWaits). */
export function agentAsked(runIds: readonly string[], ask: RunAsk) {
  for (const id of runIds) if (runs.emit(id, ask)) openAsks.set(id, ask)
}

/** The agent asked instead of finishing the card: its run waits on the
 *  answer. The card stays with the agent, so nothing else takes it. */
export function cardWaits(canvasId: string, card: AgentTask) {
  runs.moveRun(cardRun(canvasId, card).id, 'needs_input')
}

/** What the run waits on, or will once its turn ends. */
export function openAskOf(runId: string): RunAsk | undefined {
  return openAsks.get(runId)
}

export function chatWaits(message: ChatMessage) {
  runs.moveRun(chatRun(message).id, 'needs_input')
}

/** Boot: what the runs of the last process had asked. */
export async function hydrateOpenAsks(): Promise<void> {
  for (const run of runs.allOpenRuns()) {
    if (!canAsk(run.kind) || isWorkOver(run.state)) continue
    const ask = openAsk(await runs.readEventsOfTypes(run.id, ['question', 'plan', 'answer'], { last: 1 }))
    if (ask) openAsks.set(run.id, ask)
  }
}

runs.onRunMoved((run) => {
  if (isWorkOver(run.state)) openAsks.delete(run.id)
})
runs.onRunForgotten((runId) => openAsks.delete(runId))

/** The runs of a thread waiting on the person, each asked by the agent the
 *  ask was for. */
function waitingIn(thread: readonly ChatMessage[], agent?: string): Run[] {
  return thread.flatMap((message) => {
    if (agent !== undefined && (message.targetAgent ?? roleName(DEFAULT_ROLE_ID)) !== agent) return []
    const run = runs.runForChat(message.id)
    return run?.state === 'needs_input' ? [run] : []
  })
}

const askedIn = (run: Run) => openAsks.get(run.id)?.payload.messageId

/**
 * The runs one answer settles: those waiting on the line `about` waits on, or
 * without it on the last thing the thread's agent asked. Several asks worked
 * together wait on the same line; another agent's question in the thread waits
 * for its own answer.
 */
export function answerable(thread: readonly ChatMessage[], of: { about?: Run; agent?: string } = {}): Run[] {
  const waiting = waitingIn(thread, of.agent)
  const lines = new Set(waiting.map(askedIn))
  const line = of.about ? askedIn(of.about) : [...thread].reverse().find((message) => lines.has(message.id))?.id
  return waiting.filter((run) => askedIn(run) === line)
}

/** The person answered: the same run goes back to the queue, its attempt
 *  unchanged, and its next turn is given the answer (server/runAnswers.ts).
 *  `line` is what they said; it has an id when it is in the chat. */
export function answered(
  run: Run,
  line: Pick<ChatMessage, 'from' | 'text' | 'context'> & { id?: string },
  option?: string,
) {
  const ask = openAsks.get(run.id)
  const questionId = ask?.type === 'question' ? ask.payload.id : undefined
  runs.emit(run.id, {
    type: 'answer',
    payload: {
      text: line.text,
      ...(questionId ? { questionId } : {}),
      ...(option ? { option } : {}),
      by: line.from,
      ...(line.context ? { context: line.context } : {}),
      ...(line.id ? { messageId: line.id } : {}),
    },
  })
  openAsks.delete(run.id)
  runs.moveRun(run.id, 'queued', { by: line.from, reason: `Answered by ${line.from}` })
}

/** A person decided on a plan card: the runs waiting on it end, done when it
 *  was launched (its cards are runs of their own), stopped when canceled. */
export function planDecided(plan: ChatMessage, thread: readonly ChatMessage[], to: 'done' | 'stopped', by: string) {
  const reason = to === 'done' ? `Plan launched by ${by}.` : `Plan canceled by ${by}.`
  for (const run of waitingIn(thread)) {
    const ask = openAsks.get(run.id)
    /* a plan from before its event named its line is the thread's open one */
    if (ask?.type === 'plan' && (ask.payload.messageId ?? plan.id) === plan.id) runs.moveRun(run.id, to, { by, reason })
  }
}

/**
 * Boot: a card or an ask the last process left mid-flight, which actions.ts
 * fails as interrupted. Only a run that exists and is still open follows it:
 * work from before runs existed gets no run at boot.
 */
export function interrupted(ids: { taskId?: string; chatMessageId?: string }, reason: string) {
  const run = ids.taskId
    ? runs.runForTask(ids.taskId)
    : ids.chatMessageId
      ? runs.runForChat(ids.chatMessageId)
      : undefined
  if (!run || !isOpen(run.state)) return
  runs.emit(run.id, { type: 'error', payload: { reason, retryable: true } })
  runs.moveRun(run.id, 'failed', { error: reason })
}
