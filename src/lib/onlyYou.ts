import type { ElementComment } from '../../shared/types'
import { api } from './api'
import { hasNoConnection } from './connection'
import { t } from './i18n'
import { failureOf, whyWords } from './keptComments'
import { useStore } from './store'

/**
 * A mark that was never sent is its author's alone (`onlyYou`): these are the two things
 * they may do with it. Nothing changes on the page before the server has done it: a mark
 * it could not share or delete stays private and in place, and one is told why.
 */

/** Why it did not happen, in one sentence. */
function why(err: unknown): string {
  if (hasNoConnection()) return t('common.noConnection')
  const failure = failureOf(err)
  return whyWords(failure.kind === 'refused' ? failure.why : 'other')
}

const notify = useStore.getState

/** It becomes an open comment, which the room then tells everybody. */
export async function shareMark({ id, fromUserId }: ElementComment): Promise<void> {
  try {
    await api.shareComment(id, fromUserId ?? null)
  } catch (err) {
    notify().pushNotice(t('ink.notShared', { why: why(err) }))
  }
}

export async function removeMark({ id, fromUserId, ink }: ElementComment): Promise<void> {
  const account = fromUserId ?? null
  try {
    await api.deleteComment(id, account)
  } catch (err) {
    notify().pushNotice(t('ink.stays', { why: why(err) }))
    return
  }
  notify().pushNotice(t(ink ? 'ink.drawingDeleted' : 'ink.commentDeleted'), {
    action: {
      label: t('ink.undo'),
      run: () => void api.restoreComment(id, account).catch(() => notify().pushNotice(t('ink.lost'))),
    },
  })
}
