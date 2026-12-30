import { roleByAgentName } from './agents.ts'

/* A run that reached its limit of turns, on a connected account or on the
   desktop's Claude Code. The server writes the sentence once, in English; the
   browser says it in the reader's language (src/lib/failureWords.ts). */

const SAID = ' ran out of turns before finishing. Retry when you are ready.'

export const outOfTurnsReason = (agent: string): string => agent + SAID

/** The agent that sentence is about, or undefined for any other sentence. */
export function outOfTurnsAgent(reason: string): string | undefined {
  const agent = reason.endsWith(SAID) ? reason.slice(0, -SAID.length) : undefined
  return roleByAgentName(agent) && agent
}
