import { useEffect } from 'react'
import { useDoneMenu } from '../lib/doneMenu'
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
    const saw = (id: string) => {
      if (!useSolvedPins.getState().ids.has(id)) return
      const { canvas, comments } = useStore.getState()
      const comment = comments.find((c) => c.id === id)
      if (canvas && comment?.resolvedAt) markSeen(account, canvas.id, id, comment.resolvedAt)
      look()
    }
    const stopThread = useOpenThread.subscribe(({ id }, { id: closed }) => {
      if (closed && closed !== id) saw(closed)
    })
    /* its menu too, unless a line of it was taken: that one says what becomes of the pin */
    const stopMenu = useDoneMenu.subscribe(({ id, isTaken }, { id: closed }) => {
      if (closed && closed !== id && !isTaken) saw(closed)
    })
    window.addEventListener('storage', look)
    const tick = window.setInterval(look, LOOK_AGAIN_MS)
    return () => {
      stopStore()
      stopThread()
      stopMenu()
      window.removeEventListener('storage', look)
      window.clearInterval(tick)
      showSolvedPins()
    }
  }, [account])
}
