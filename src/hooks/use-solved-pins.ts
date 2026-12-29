import { useEffect } from 'react'
import { useOpenThread } from '../lib/openThread'
import { markSeen, readSeen, showSolvedPins, unseenSolved, useSolvedPins } from '../lib/solvedPins'
import { useStore } from '../lib/store'

/* the seven days run out on a page that nobody touches */
const LOOK_AGAIN_MS = 60_000

/** Keep the black pins of the open canvas (`useSolvedPins`): a pin that was opened and closed is
 *  seen, here and in the other tabs of this browser. */
export function useSolvedPinsWatch(account: string | undefined) {
  useEffect(() => {
    if (!account) return
    const look = () => {
      const { canvas, comments, reviews } = useStore.getState()
      if (!canvas) return showSolvedPins()
      const seen = readSeen(account, canvas.id)
      showSolvedPins(unseenSolved(comments, { account, reviews, seen, now: Date.now() }))
    }
    look()
    const stopStore = useStore.subscribe((s, prev) => {
      if (s.comments !== prev.comments || s.reviews !== prev.reviews || s.canvas?.id !== prev.canvas?.id) look()
    })
    const stopThread = useOpenThread.subscribe(({ id }, { id: closed }) => {
      if (!closed || closed === id || !useSolvedPins.getState().ids.has(closed)) return
      const { canvas, comments } = useStore.getState()
      const comment = comments.find((c) => c.id === closed)
      if (canvas && comment?.resolvedAt) markSeen(account, canvas.id, closed, comment.resolvedAt)
      look()
    })
    window.addEventListener('storage', look)
    const tick = window.setInterval(look, LOOK_AGAIN_MS)
    return () => {
      stopStore()
      stopThread()
      window.removeEventListener('storage', look)
      window.clearInterval(tick)
      showSolvedPins()
    }
  }, [account])
}
