import { useMemo } from 'react'
import type { Canvas, ElementComment, Frame } from '../../shared/types'
import { canvasPages, framePageId } from '../../shared/pages'
import { commentsOnCanvas } from '../../shared/comments'
import { commentFrameId } from '../../shared/reviewInk'
import { placeOfKept, toldRows, useKept } from './keptComments'
import { useStore } from './store'

let last: { comments: ElementComment[]; frames: Frame[] | undefined; shown: ElementComment[] } | undefined

/** The comments on the canvas now (shared/comments.ts). The store keeps those of a
 *  deleted frame, which come back with it. The list stays the same one until what
 *  it holds changes, so that a frame being dragged draws nothing again. */
export function shownComments(s: { comments: ElementComment[]; canvas: Pick<Canvas, 'frames'> | null }) {
  const frames = s.canvas?.frames
  if (last?.comments === s.comments && last.frames === frames) return last.shown
  const ids = new Set(frames?.map((f) => f.id))
  const now = commentsOnCanvas(s.comments, (id) => ids.has(id))
  const before = last?.shown
  const same = before?.length === now.length && now.every((c, i) => c === before[i])
  const shown = same ? before : now
  last = { comments: s.comments, frames, shown }
  return shown
}

/** One comment thread: its root pin plus the replies under it. */
export interface CommentThreadGroup {
  root: ElementComment
  /** oldest → newest */
  replies: ElementComment[]
  /** the frame it was clicked or drawn on; absent when it is off every frame */
  frame?: Frame
  /** when the thread last moved: the newest reply, or the root itself */
  lastAt: number
}

export type ThreadState = 'open' | 'resolved'

export function threadState(thread: Pick<CommentThreadGroup, 'root'>): ThreadState {
  return thread.root.resolvedAt ? 'resolved' : 'open'
}

/** The threads on one page — pinned to its frames or to the canvas itself —
 *  newest activity first. Those of a deleted frame are not there. Replies whose root is not in `comments` are dropped
 *  rather than shown as headless threads. */
export function pageThreads(
  comments: ElementComment[],
  canvas: Pick<Canvas, 'id' | 'pages' | 'frames'> | null,
  pageId: string | null,
): CommentThreadGroup[] {
  if (!canvas) return []
  const page = pageId ?? canvasPages(canvas)[0]!.id
  const frames = new Map(canvas.frames.map((f) => [f.id, f]))
  const replies = new Map<string, ElementComment[]>()
  const here = new Set(canvas.frames.map((f) => f.id))
  const shown = commentsOnCanvas(comments, (id) => here.has(id))
  for (const c of shown) {
    if (!c.parentId) continue
    const list = replies.get(c.parentId) ?? []
    list.push(c)
    replies.set(c.parentId, list)
  }
  const threads: CommentThreadGroup[] = []
  for (const root of shown) {
    if (root.parentId) continue
    /* a comment about a frame, clicked or drawn, is on the page its frame is on */
    const frame = frames.get(commentFrameId(root) ?? '')
    if ((frame ? framePageId(canvas, frame) : root.pageId) !== page) continue
    const own = (replies.get(root.id) ?? []).sort((a, b) => a.at - b.at)
    const lastAt = own.length ? own[own.length - 1]!.at : root.at
    threads.push({ root, replies: own, ...(frame ? { frame } : {}), lastAt })
  }
  return threads.sort((a, b) => b.lastAt - a.lastAt)
}

/** How many threads on the page are still open. */
export function openThreadCount(
  comments: ElementComment[],
  canvas: Pick<Canvas, 'id' | 'pages' | 'frames'> | null,
  pageId: string | null,
): number {
  return pageThreads(comments, canvas, pageId).filter((t) => threadState(t) === 'open').length
}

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
