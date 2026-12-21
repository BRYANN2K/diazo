import type { AgentTask, ChatMessage } from '../shared/types.ts'
import type { RunnerPick } from '../shared/agentRunner.ts'
import { chatThreadId } from '../shared/chat.ts'
import { DEFAULT_ROLE_ID, roleName } from '../shared/agents.ts'
import { isOpen, toRunEffort, type Run, type RunKind, type TransitionOptions } from '../shared/runs.ts'
import * as runs from './runs.ts'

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
  runs.moveRun(run.id, 'done')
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
  return runs.openRun({
    canvasId: message.canvasId,
    kind: 'chat',
    agent: message.targetAgent ?? roleName(DEFAULT_ROLE_ID),
    owner: { ...(message.fromUserId ? { userId: message.fromUserId } : {}), name: message.from },
    title: message.text,
    ...pickFields(message.runner),
    chatMessageId: message.id,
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

/** The agent answered. A run that ended on a question waits for the person
 *  instead (needs_input) until they reply in the thread. */
export function chatAnswered(message: ChatMessage) {
  const run = chatRun(message)
  if (run.state === 'needs_input') return
  runs.moveRun(run.id, 'done')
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

export function chatRetried(message: ChatMessage) {
  runs.moveRun(chatRun(message).id, 'queued', { reason: 'Retried' })
}

/**
 * A person wrote in a thread: every run of that thread waiting on their
 * answer gets it and settles. The new line is an ask of its own when it is
 * for the agent, with its own run.
 */
export function threadReplied(message: ChatMessage, thread: readonly ChatMessage[]) {
  if (message.agent) return
  const root = chatThreadId(message)
  for (const earlier of thread) {
    if (earlier.id === message.id || chatThreadId(earlier) !== root) continue
    const run = runs.runForChat(earlier.id)
    if (run?.state !== 'needs_input') continue
    runs.emit(run.id, { type: 'answer', payload: { text: message.text, by: message.from, messageId: message.id } })
    runs.moveRun(run.id, 'done')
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
