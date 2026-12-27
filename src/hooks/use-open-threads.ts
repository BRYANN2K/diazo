import { useMemo } from 'react'
import { canvasPages } from '../../shared/pages'
import { openThreadCount } from '../lib/comments'
import { placeOfKept, toldRows, useKept } from '../lib/keptComments'
import { useStore } from '../lib/store'

/** Open threads on the page in view, told by the comments button of the head and in a phone's "…". */
export function useOpenThreadCount(): number {
  return useStore((s) => openThreadCount(s.comments, s.canvas, s.activePageId)) + useUnsentHere().length
}

/** What this browser keeps for the page in view and the room does not have, the newest first. */
export function useUnsentHere() {
  const canvas = useStore((s) => s.canvas)
  const comments = useStore((s) => s.comments)
  const activePageId = useStore((s) => s.activePageId)
  const list = useKept((s) => s.list)
  return useMemo(() => {
    if (!canvas) return []
    const page = activePageId ?? canvasPages(canvas)[0]!.id
    const known = new Set(comments.map((c) => c.id))
    return toldRows(list, canvas.id)
      .filter(({ id, kept }) => !known.has(id) && (placeOfKept(kept)?.pageId ?? kept.pageId) === page)
      .sort((a, b) => b.kept.order - a.kept.order)
  }, [canvas, comments, activePageId, list])
}
