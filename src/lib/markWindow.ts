import { create } from 'zustand'
import { finish, forgetEmpty, keptView, onStrokesMoved, unsavedComments, useKept, type Kept } from './keptComments'
import { useStore } from './store'

/**
 * The one window where one writes on a comment, drawn or clicked: which one is
 * open. The words and their saves are its queue's (keptComments.ts).
 */

interface MarkWindow {
  /** the comment being written on */
  open: Kept | null
  /** another stroke may still join it: the window lets the pen through */
  joining: boolean
  /** one more each time somebody is sent back to it */
  asked: number
  /** its author tried to add a thing past the twelve it takes */
  full: boolean
}

export const useMarkWindow = create<MarkWindow>(() => ({ open: null, joining: false, asked: 0, full: false }))

/** The one that shows on a canvas: the open one, else one that nobody has. */
export function shownWindow(canvasId: string | undefined, open: Kept | null): Kept | null {
  if (!canvasId) return null
  if (open?.canvasId === canvasId) return open
  return unsavedComments(canvasId)[0] ?? null
}

export function useShownWindow(): Kept | null {
  const canvasId = useStore((s) => s.canvas?.id)
  const open = useMarkWindow((s) => s.open)
  /* a save that fails after its window closed opens it again */
  useKept((s) => s.list)
  return shownWindow(canvasId, open)
}

const current = () => shownWindow(useStore.getState().canvas?.id, useMarkWindow.getState().open)

/** The comment that is being written: the one whose window is open. */
export const writtenComment = (): Kept | null => current()

/** It has its twelve things, and one tried another; false once that is over. */
export function setFull(full: boolean) {
  if (useMarkWindow.getState().full !== full) useMarkWindow.setState({ full })
}

/** Open the window on a comment. The one before it closes. */
export function openWindow(kept: Kept, { joining = false }: { joining?: boolean } = {}) {
  if (useMarkWindow.getState().open !== kept) closeWindow()
  useMarkWindow.setState({ open: kept, joining, full: false })
}

/** One more stroke joined it: the pen goes through the window again, for a moment. */
export const joinAgain = () => useMarkWindow.setState({ joining: true })

/** No other stroke joins what was drawn. */
export const stopJoining = () => useMarkWindow.setState({ joining: false })

/** Close it: its words are finished. It stays when neither the server nor the browser has them. */
export function closeWindow(): boolean {
  const kept = current()
  if (!kept) return true
  if (keptView(kept).holds) return false
  useMarkWindow.setState({ open: null, joining: false })
  finish(kept)
  forgetEmpty()
  return true
}

/** Its comment is gone: nothing is left to finish. */
export function leaveWindow() {
  useMarkWindow.setState({ open: null, joining: false })
}

/** Whether one may write on something else now. Not while words are on this page alone: then
 *  the window that has them comes forward, on its page. */
export function mayWrite(): boolean {
  const kept = current()
  if (!kept || !keptView(kept).holds) return true
  const s = useStore.getState()
  if (s.activePageId !== kept.pageId) s.setActivePage(kept.pageId)
  useMarkWindow.setState((w) => ({ asked: w.asked + 1 }))
  return false
}

/* another page or another canvas: what is written here is finished */
useStore.subscribe((s, prev) => {
  if (s.activePageId === prev.activePageId && s.canvas?.id === prev.canvas?.id) return
  const { open } = useMarkWindow.getState()
  if (!open || (s.canvas?.id === open.canvasId && (s.activePageId ?? open.pageId) === open.pageId)) return
  if (keptView(open).holds && s.canvas?.id === open.canvasId) return
  useMarkWindow.setState({ open: null, joining: false })
  finish(open)
  forgetEmpty()
})

/* strokes that begin another comment take the window of the first one, if it is still open */
onStrokesMoved((from, to) => {
  if (current() === from) openWindow(to)
})

/* it went with its account, or the server has it from another tab */
useKept.subscribe(({ list }) => {
  const { open } = useMarkWindow.getState()
  if (open && !list.some(({ kept }) => kept === open)) leaveWindow()
})
