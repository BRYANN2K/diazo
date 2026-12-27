import { create } from 'zustand'
import { commentPageId } from '../../shared/commentPlace'
import { openAskView } from './askOpen'
import { useStore } from './store'

/** The line of the list that somebody asked for, marked until the next press. */
interface ShownRow {
  id: string
  /** a key asked: the line takes the keyboard */
  byKeyboard: boolean
}

export const useShownRow = create<{ row: ShownRow | null }>(() => ({ row: null }))

const forget = () => useShownRow.setState({ row: null })

/** Open the list of the comments on the line of this one, on its page and in the tab it is
 *  in now (src/components/CommentsPanel.tsx). */
export function showInList(commentId: string): void {
  const s = useStore.getState()
  const comment = s.comments.find((c) => c.id === commentId)
  if (!s.canvas || !comment) return
  const byKeyboard = !!document.activeElement?.matches(':focus-visible')
  const pageId = commentPageId(s.canvas, comment)
  if (pageId) s.setActivePage(pageId)
  openAskView(s.canvas.id, 'comments')
  useShownRow.setState({ row: { id: commentId, byKeyboard } })
  window.addEventListener('pointerdown', forget, { capture: true, once: true })
}
