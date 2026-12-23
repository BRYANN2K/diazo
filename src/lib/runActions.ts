import type { Run } from '../../shared/runs'
import { isResidentLimit } from '../components/TeamAllowance'
import { reportLimit } from './agentUi'
import { api, errorMessage } from './api'
import { retryAsk } from './askFlight'
import { t as say, type Translate } from './i18n'
import { useStore } from './store'

/* A run is stopped by its own id, but asked for again through what it is the
   run of: its board card, or its line in the conversation. */

/** Why one of these failed, in words. Nothing for the free tier's limit, which
 *  puts its own wall up. */
export function actionProblem(err: unknown, t: Translate): string | undefined {
  if (!isResidentLimit(err)) return errorMessage(err, t('runs.actionFailed'))
  reportLimit(err)
  return undefined
}

export const stopRun = (run: Run): Promise<unknown> => api.stopRun(run.id)

/** A stop that did not go through: the work goes on, and that is said. */
export function stopFailed(err: unknown) {
  console.error(err)
  useStore.getState().pushNotice(say('ask.stopFailed'))
}

export function retryRun(run: Run): Promise<unknown> {
  if (run.taskId) return api.retryCard(run.canvasId, run.taskId)
  if (run.chatMessageId) return retryAsk({ id: run.chatMessageId, canvasId: run.canvasId })
  return Promise.reject(new Error('This run has no card or message to ask again.'))
}
