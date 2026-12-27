import { ApiError, api } from './api'
import { t, type PlainMessageKey } from './i18n'
import { posthog } from './posthog'
import { useStore } from './store'

/** Why a comment did not open again, in words: it is deleted or solved long ago, what it is
 *  about is deleted, one may not comment any more, or the server did not do it. */
export function whyNotOpened(err: unknown): PlainMessageKey {
  if (!(err instanceof ApiError)) return 'stage.openAgainFailed'
  if (err.status === 403) return 'stage.openAgainRefused'
  if (err.body.gone === 'frame') return 'stage.openAgainNoFrame'
  if (err.body.gone === 'page') return 'stage.openAgainNoPage'
  return err.body.gone === 'comment' ? 'stage.linkGone' : 'stage.openAgainFailed'
}

/** Open a solved comment again, with the answers that closed with it. Every page hears it
 *  from the server. False when it stays solved, and then a notice says why. */
export async function openAgain(commentId: string): Promise<boolean> {
  try {
    await api.openCommentAgain(commentId)
    posthog.capture('element_comment_opened_again')
    return true
  } catch (err) {
    useStore.getState().pushNotice(t(whyNotOpened(err)))
    return false
  }
}
