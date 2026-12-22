/**
 * The agents' work on a canvas as one list, for the cards above the bar and
 * the list of agent tasks. A board card is a task of the log; an ask is only
 * a run, told here in a task's terms. What an agent says it is on is a task
 * too: it counts when nothing else tells that work (an outside agent, a
 * comment).
 */
import { chatThreadId, isOpenPlan } from '../../shared/chat'
import type { Run } from '../../shared/runs'
import type { AgentTask, ChatMessage } from '../../shared/types'
import { api } from './api'

export interface AgentWork {
  task: AgentTask
  /** the run of the ask it answers; absent on a card and a status line */
  ask?: Run
}

/** An ask's run as a task: what was asked, who is on it, how it ended. */
function askTask(run: Run): AgentTask {
  const over = run.endedAt ?? (run.state === 'failed' ? run.createdAt : undefined)
  return {
    id: run.id,
    agentName: run.agent,
    owner: run.owner.name,
    color: '',
    status: run.title,
    startedAt: run.startedAt ?? run.createdAt,
    frameIds: run.frameIds,
    ...(over === undefined ? {} : run.state === 'failed' ? { failedAt: over } : { endedAt: over }),
    ...(run.error ? { failureReason: run.error } : {}),
  }
}

/** The agent said this while it worked on the run, and the run has an entry of
 *  its own. One that waits on the person has no end yet: what the agent is on
 *  meanwhile is something else. */
function narrates(task: AgentTask, run: Run): boolean {
  if (task.agentName !== run.agent || run.startedAt === undefined) return false
  /* a Retry keeps the run and moves its start */
  if (task.startedAt < (run.attempt > 1 ? run.createdAt : run.startedAt)) return false
  if (run.endedAt !== undefined) return task.startedAt <= run.endedAt
  return run.state === 'running' || task.endedAt !== undefined
}

/** Everything an agent works on or worked on, the newest first. An ask nobody
 *  has taken yet waits in its conversation, a stopped one was let go there. */
export function agentWork(tasks: readonly AgentTask[], runs: readonly Run[]): AgentWork[] {
  const cards = new Set(tasks.flatMap((task) => (task.queuedBy ? [task.id] : [])))
  const told = runs.filter((run) => !!run.chatMessageId || (!!run.taskId && cards.has(run.taskId)))
  const asks = told.filter((run) => !!run.chatMessageId && run.state !== 'queued' && run.state !== 'stopped')
  return [
    ...tasks
      .filter((task) => task.agentName && (task.queuedBy || !told.some((run) => narrates(task, run))))
      .map((task): AgentWork => ({ task })),
    ...asks.map((ask): AgentWork => ({ task: askTask(ask), ask })),
  ].sort((a, b) => b.task.startedAt - a.task.startedAt)
}

/** The conversation a run belongs to: its ask's, or its plan's. */
export function threadOfRun(run: Run | undefined): string | undefined {
  return run?.threadId ?? run?.chatMessageId
}

/** What this ask waits on is a plan to launch or change, not an answer. */
export function waitsOnPlan(chat: readonly ChatMessage[], run: Run): boolean {
  const thread = threadOfRun(run)
  return isOpenPlan(chat.find((line) => !!line.agent && chatThreadId(line) === thread)?.plan)
}

/** Stop it: an ask in its conversation, a card on the board. */
export function stopWork({ task, ask }: AgentWork, canvasId: string): Promise<unknown> {
  return ask?.chatMessageId ? api.stopChatAsk(ask.chatMessageId) : api.stopCard(canvasId, task.id)
}

/** Try a failed one again. */
export function retryWork({ task, ask }: AgentWork, canvasId: string): Promise<unknown> {
  return ask?.chatMessageId ? api.retryChatAsk(ask.chatMessageId) : api.retryCard(canvasId, task.id)
}
