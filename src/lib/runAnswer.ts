import { ApiError, api, errorMessage } from './api'
import { watchAsk } from './askFlight'
import { t } from './i18n'
import { syncRun } from './runSync'
import { useStore } from './store'

/** An option the agent offered, or the person's own words. */
export type RunAnswer = { option: string } | { text: string }

/** Answer what a run asked. One that no longer waits is read again, so what
 *  became of it shows instead of the question. */
export async function answerRun(runId: string, answer: RunAnswer): Promise<void> {
  const s = useStore.getState()
  try {
    const { run } = await api.answerRun(runId, answer)
    s.upsertRun(run)
    /* what it draws from here is on its way: it may have waited a long time */
    if (run.chatMessageId) watchAsk(run.canvasId, run.chatMessageId)
  } catch (err) {
    const late = err instanceof ApiError && err.status === 409
    s.pushNotice(late ? t('panels.runAnswerLate') : errorMessage(err, t('panels.runAnswerFailed')))
    if (late) void syncRun(runId, { tail: true })
  }
}
