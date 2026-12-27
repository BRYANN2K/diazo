import type { CommentStanding } from '../../shared/comments'
import { canvasPages } from '../../shared/pages'
import type { ElementComment } from '../../shared/types'
import { showInList } from './commentRow'
import { shownComments } from './comments'
import { t } from './i18n'
import { isNotSent } from './keptComments'
import { useStore } from './store'
import { askCommentStanding, isGuestHere } from './ws'

/* A link to a comment arrives (src/components/Stage.tsx). It goes to the place of the
   comment and opens its thread; for one that is solved, or that is not here any more, a
   notice says so. */

/** The comment that a link names, of those on the canvas now: an answer stands for the first
 *  one of its thread. */
export function linkedComment(id: string): ElementComment | undefined {
  const s = useStore.getState()
  const shown = shownComments(s)
  const found = shown.find((c) => c.id === id)
  const root = found?.parentId ? shown.find((c) => c.id === found.parentId) : found
  if (!root || !s.canvas) return undefined
  /* off every frame, it goes with its page */
  const isOnPage = root.frameId ?? root.ink?.frameId ?? canvasPages(s.canvas).some((p) => p.id === root.pageId)
  return isOnPage ? root : undefined
}

function say(is: CommentStanding, showable?: ElementComment) {
  const { pushNotice } = useStore.getState()
  if (is === 'gone') return pushNotice(t('stage.linkGone'))
  if (is === 'open') return
  const action = showable && { label: t('stage.linkShow'), run: () => showInList(showable.id) }
  pushNotice(t('stage.linkSolved'), action && { action })
}

/** Say where the comment of a link stands, once the comments of the canvas are here. A guest
 *  has none of them, so theirs is asked of the room; without an answer nothing is said. */
export async function sayArrival(id: string, linked: ElementComment | undefined): Promise<void> {
  if (linked) return say(linked.resolvedAt ? 'solved' : 'open', linked)
  if (isNotSent(id)) return
  if (!isGuestHere()) return say('gone')
  const canvasId = useStore.getState().canvas?.id
  const is = await askCommentStanding(id)
  if (is && useStore.getState().canvas?.id === canvasId) say(is)
}
