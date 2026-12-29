import { create } from 'zustand'
import type { PutBackFacts } from '../../shared/putBack'
import { ApiError, api, errorMessage } from './api'
import { recordServerChange } from './history'
import { t } from './i18n'
import { posthog } from './posthog'
import { useStore } from './store'

/** A "Put it back" that waits for the answer of the person: what it would take away is told
 *  first (PutBackAsk.tsx, which the canvas holds). */
export interface PutBackAsking {
  canvasId: string
  commentIds: readonly string[]
  facts: PutBackFacts
}

export const usePutBackAsking = create<{ asking: PutBackAsking | null }>(() => ({ asking: null }))

/** Whether putting back takes away something that must be said first. */
export const takesMoreAway = ({ changedBy, since, goingComments }: PutBackFacts): boolean =>
  !!changedBy.length || !!since.commentIds.length || goingComments > 0

/** Put these comments back: one from a menu, all those of one ask from "Undo" of its notice.
 *  `facts` are what the server said last: it compares them with what is true. */
export async function putBack(commentIds: readonly string[], facts: PutBackFacts): Promise<void> {
  const canvasId = useStore.getState().canvas?.id
  if (!canvasId) return
  const asking = { canvasId, commentIds, facts }
  if (takesMoreAway(facts)) usePutBackAsking.setState({ asking })
  else await send(asking, { again: true })
}

/** The person said yes to what they were told. */
export async function putBackAsAsked(asking: PutBackAsking): Promise<void> {
  usePutBackAsking.setState({ asking: null })
  await send(asking, { again: true })
}

async function send(asking: PutBackAsking, { again }: { again: boolean }): Promise<void> {
  const { canvasId, commentIds, facts } = asking
  const notice = (words: string) => useStore.getState().pushNotice(words)
  if (facts.busy) return notice(t('stage.stillOnPage', { agent: facts.busy }))
  try {
    const result = await api.putBack(canvasId, commentIds, facts.told)
    posthog.capture('element_comment_put_back')
    if (useStore.getState().canvas?.id !== canvasId) return
    for (const { frame } of result.restored) useStore.getState().upsertFrame(frame)
    recordServerChange(result.restored, result.deleted)
  } catch (err) {
    if (!(err instanceof ApiError) || err.status !== 409) return notice(t('stage.putBackFailed'))
    if (err.body.gone) return notice(t('stage.putBackGone'))
    if (typeof err.body.busy === 'string') return notice(t('stage.stillOnPage', { agent: err.body.busy }))
    const now = err.body.facts as PutBackFacts | undefined
    if (!now) return notice(errorMessage(err, t('stage.putBackFailed')))
    /* somebody wrote meanwhile: ask again, unless there is nothing left to ask */
    if (takesMoreAway(now)) usePutBackAsking.setState({ asking: { canvasId, commentIds, facts: now } })
    else if (again) await send({ canvasId, commentIds, facts: now }, { again: false })
    else notice(t('stage.putBackFailed'))
  }
}
