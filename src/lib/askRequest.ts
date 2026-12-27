/**
 * One request to the agent, put on the server. It knows nothing of the field it was
 * written in: the one of Agent (askField.ts) and the line beside what is picked
 * (askBeside.ts) each keep their own words, their own state and their own errors.
 */
import type { AskContextInput } from '../../shared/askContext'
import type { RunnerPick } from '../../shared/agentRunner'
import type { ChatMessage } from '../../shared/types'
import { ApiError, api, type Allowance } from './api'
import { currentRunnerPick } from './runnerPick'
import { useStore } from './store'

export interface AskRequest {
  text: string
  /** the line it replies to; absent, it starts a conversation */
  threadId?: string
  context?: AskContextInput | undefined
  /** the id its line will have. Sent again with the same one, it is still one request */
  id?: string
}

/** Send it, and have its line here at once: the room tells it too, and what the room
 *  already said since is never written over. */
export async function putRequest(
  canvasId: string,
  { text, threadId, context, id }: AskRequest,
): Promise<{ line: ChatMessage; runner: RunnerPick | null }> {
  const runner = currentRunnerPick() ?? null
  const line = await api.sendChat(canvasId, {
    ...(id ? { id } : {}),
    text,
    ...(threadId ? { threadId } : {}),
    ...(context ? { context } : {}),
    ...(runner ? { runner } : {}),
  })
  const here = useStore.getState()
  if (here.canvas?.id === canvasId && !here.chat.some((known) => known.id === line.id)) here.upsertChat(line)
  return { line, runner }
}

/** Nothing is left to ask with: no free task and no model of their own. The
 *  cached allowance may be stale (an account connected in another tab), so
 *  the server says it; one that cannot be reached falls through, since it
 *  refuses the ask itself. */
export async function usedUp(allowance: Allowance | null): Promise<boolean> {
  const none = (left: Allowance | null) => !!left && !left.byoModel && left.used >= left.limit
  return none(allowance) && none(await api.agentAllowance().catch(() => null))
}

/** The ids the server says are no longer on the canvas. */
export function missingIds(err: unknown): string[] {
  const missing = err instanceof ApiError && err.status === 400 ? err.body.missing : undefined
  return Array.isArray(missing) ? missing.map(String) : []
}
