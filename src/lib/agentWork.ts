import { agentWork, neverBegan, type AgentWork } from '../../shared/agentWork'
import type { ElementComment } from '../../shared/types'
import { shownComments } from './comments'
import { failureWords } from './failureWords'
import type { Translate } from './i18n'
import { useStore } from './store'

let last: { comments: readonly ElementComment[]; work: ReadonlyMap<string, AgentWork> } | undefined

/** Where every open comment of the canvas stands with its agent (shared/agentWork.ts), by the id
 *  of the first comment of its thread. Worked out once for the pins, the list, the thread and the ink. */
export function useAgentWork(): ReadonlyMap<string, AgentWork> {
  return workOn(useStore(shownComments))
}

function workOn(comments: readonly ElementComment[]) {
  if (last?.comments !== comments) last = { comments, work: agentWork(comments) }
  return last.work
}

/** What one reads of it: the same words in the list and in the thread. */
export function workWords(work: AgentWork, t: Translate): string {
  const name = work.agent
  switch (work.is) {
    case 'waiting':
      return t('stage.waitingFor', { name })
    case 'on':
      return t('stage.isOnIt', { name })
    case 'next':
      return t('stage.agentNext')
    case 'failed':
      return t(neverBegan(work) ? 'stage.agentDidNotStart' : 'stage.agentDidNotFinish', { name })
    case 'not-done':
      return t('stage.agentDidNotDoIt', { name })
  }
}

/** The same for a screen reader, wherever it meets it: on the pin, in the list, in the thread.
 *  "Next" alone does not say whose turn it is. */
export const workName = (work: AgentWork, t: Translate): string =>
  work.is === 'next' ? t('stage.agentNextFor', { name: work.agent }) : workWords(work, t)

/** Why it stopped, or never began. */
export function whyStopped(work: AgentWork, t: Translate): string {
  if (neverBegan(work)) return t('stage.nobodyTookIt')
  const { failureReason } = work.request
  return failureReason ? failureWords(failureReason, t) : t('stage.noReason')
}

const MINUTE = 60_000

/** How long a request has waited. To the minute: a line that says it does not change each second. */
export function askedAgo(at: number, now: number, t: Translate): string {
  const minutes = Math.floor(Math.max(0, now - at) / MINUTE)
  const hours = Math.floor(minutes / 60)
  if (minutes < 1) return t('stage.askedNow')
  if (hours < 1) return t('stage.askedMinutes', { count: minutes })
  if (hours < 24) return t('stage.askedHours', { count: hours })
  return t('stage.askedDays', { count: Math.floor(hours / 24) })
}
