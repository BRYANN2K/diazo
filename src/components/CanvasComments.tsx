import { useEffect, useRef, useState } from 'react'
import type { ElementComment } from '../../shared/types'
import { canvasPages } from '../../shared/pages'
import { isCanvasComment, type CanvasComment } from '../../shared/comments'
import { shownComments } from '../lib/comments'
import { useStore } from '../lib/store'
import { api } from '../lib/api'
import { keepComment } from '../lib/keptComments'
import { mayWrite, openWindow } from '../lib/markWindow'
import { posthog } from '../lib/posthog'
import { isResidentLimit } from './TeamAllowance'
import { reportLimit } from '../lib/agentUi'
import { CommentPin, CommentThread, PIN_FACE, PIN_SCALE } from './CommentPopovers'
import { WHO_COLOR, useWhoWrote } from '../lib/presence'
import { faceLetters } from './ui/avatar'
import { cn } from '@/lib/utils'

/** Comments pinned to the canvas itself — a point on the page rather than
 *  an element: their pins on the active page, and the thread that is open.
 *  Lives in the world layer so pins stay glued to their point as the camera
 *  moves; the pins and popovers counter-scale through `--zoom`. */
export function CanvasComments() {
  const pageId = useStore((s) => (s.canvas ? (s.activePageId ?? canvasPages(s.canvas)[0]!.id) : null))
  const all = useStore(shownComments)
  /* only thread roots get a pin; replies live inside the root's popover */
  const roots = all.filter(
    /* a mark wears its numbered badge on the ink layer (CanvasInk.tsx), not a pin */
    (c): c is CanvasComment => isCanvasComment(c) && c.pageId === pageId && !c.parentId && !c.resolvedAt && !c.ink,
  )
  const [openThread, setOpenThread] = useState<string | null>(null)
  /* ⇧C hides the pins (an open thread stays); the Comment tool shows them */
  const pinsShown = useStore((s) => s.viewOptions.comments || s.tool === 'comment')
  const rootRef = useRef<HTMLDivElement>(null)
  /* a pin being dragged, from this layer or out of a frame: its ghost rides
     the pointer here, above every frame, where no frame surface clips it */
  const drag = useStore((s) => s.commentDrag)
  const dragRoot = drag ? all.find((c) => c.id === drag.id) : undefined
  const whoWrote = useWhoWrote()

  /* the Comments panel asked for one of these threads to open: the request
     is consumed once the thread is up, so a page switch back never reopens it */
  const threadRequest = useStore((s) => s.threadRequest)
  const requested = threadRequest && roots.some((c) => c.id === threadRequest.id) ? threadRequest : null
  const [seenRequest, setSeenRequest] = useState<typeof requested>(null)
  if (requested !== seenRequest) {
    setSeenRequest(requested)
    if (requested) setOpenThread(requested.id)
  }
  useEffect(() => {
    if (requested) useStore.getState().clearThreadRequest()
  }, [requested])

  /* Esc, or a press anywhere outside the popovers, closes them. The press
     is watched in the capture phase: a frame stops it before it would reach
     the Stage. */
  const anyOpen = openThread !== null
  useEffect(() => {
    if (!anyOpen) return
    const close = () => setOpenThread(null)
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') close()
    }
    function onPress(e: PointerEvent) {
      if (rootRef.current?.contains(e.target as Node)) return
      close()
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', onPress, true)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', onPress, true)
    }
  }, [anyOpen])

  return (
    /* `data-comment-ui`: the Comment tool's cursor is forced over the whole
       stage except inside the comment UI, which keeps its own cursors */
    <div ref={rootRef} data-comment-ui className="pointer-events-none absolute left-0 top-0 z-[6]">
      {roots.map((c) => {
        const replies = all.filter((r) => r.parentId === c.id).sort((a, b) => a.at - b.at)
        const thread: [ElementComment, ...ElementComment[]] = [c, ...replies]
        const open = openThread === c.id
        /* a pin being dragged stays mounted: its release listeners live on it */
        if (!pinsShown && !open && drag?.id !== c.id) return null
        return (
          <CommentPin
            /* keyed by its anchor too: a re-anchored pin lands with the pop */
            key={`${c.id}@${c.x},${c.y}`}
            thread={thread}
            open={open}
            left={c.x}
            top={c.y}
            onToggle={() => setOpenThread(open ? null : c.id)}
          >
            <CommentThread
              thread={thread}
              onReply={(text, mentions) =>
                api
                  .replyComment(c.id, text, mentions)
                  .then(() => posthog.capture('element_comment_replied'))
                  .catch((err) => {
                    /* the wall explains a hit limit; anything else surfaces
                       in the thread so the draft survives */
                    if (isResidentLimit(err)) useStore.getState().setLimitWall(true)
                    throw err
                  })
              }
              onResolve={() => {
                api
                  .resolveComment(c.id)
                  .then(() => posthog.capture('element_comment_resolved'))
                  .catch(console.error)
                setOpenThread(null)
              }}
              onRetry={(id) => api.retryComment(id).catch(reportLimit)}
              onChangeWords={() => {
                if (!mayWrite()) return
                setOpenThread(null)
                openWindow(keepComment(c, c.pageId))
              }}
            />
          </CommentPin>
        )
      })}

      {drag && dragRoot && (
        <div
          data-comment-drag
          className={cn(PIN_FACE, 'pointer-events-none absolute z-[8] shadow-pop', PIN_SCALE)}
          style={{ left: drag.x, top: drag.y, background: WHO_COLOR[whoWrote(dragRoot)] }}
        >
          {faceLetters(dragRoot.from, whoWrote(dragRoot))}
        </div>
      )}
    </div>
  )
}
