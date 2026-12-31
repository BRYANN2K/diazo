import { create } from 'zustand'
import { canvasPages } from '../../shared/pages'
import { unsentWith } from './keptComments'
import { closeWindow, mayWrite, openWindow, useMarkWindow } from './markWindow'
import { placeOf } from './pinPlaces'
import { usePointed } from './pointedComment'
import { useStore } from './store'

/** The one thread that is open, and where the keyboard goes when it closes. */
interface OpenThread {
  id: string | null
  /** what it was opened from; without one, its pin */
  from: HTMLElement | null
  /** opened with the keyboard: the focus goes in */
  byKeyboard: boolean
  /** the agent whose name goes in its field, as if one had picked it in the list of names */
  naming: string | null
  /** its pin opened it on two ideas: a computer shows the card that compares them (ideaCard.ts) */
  asCard: boolean
}

const NOTHING: OpenThread = { id: null, from: null, byKeyboard: false, naming: null, asCard: false }

export const useOpenThread = create<OpenThread>(() => NOTHING)

export const isOpenThread = (id: string): boolean => useOpenThread.getState().id === id

/** Open the thread of a comment. The window for two words closes first; when nobody has
 *  its words it stays, and nothing else opens. A comment that the server does not have
 *  yet has no thread: its window opens. */
export function openThread(id: string, how: Partial<Omit<OpenThread, 'id'>> = {}): boolean {
  if (!closeWindow()) return mayWrite()
  const unsent = unsentWith(id)
  if (unsent) {
    openWindow(unsent)
    return true
  }
  useOpenThread.setState({ ...NOTHING, ...how, id })
  return true
}

/** Close it. `giveBack` puts the focus where it was opened from, for whoever closes
 *  it with a key or its cross; a press elsewhere takes the focus with it. */
export function closeThread({ giveBack = false } = {}) {
  const { id, from } = useOpenThread.getState()
  if (id === null) return
  useOpenThread.setState(NOTHING)
  if (!giveBack) return
  const pin = () => document.querySelector<HTMLElement>(`[data-comment-pin="${CSS.escape(id)}"]`)
  const back = from?.isConnected ? from : pin()
  if (back) {
    back.focus({ preventScroll: true })
    /* a pin that was clicked had the focus all along: with a key, it is looked at from now on */
    if (back.matches(':focus-visible')) usePointed.setState({ focused: id })
  } else if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
}

/** Whether the comment is on the page one looks at, with a place to stand. */
export function isOnOpenPage(id: string): boolean {
  const { canvas, activePageId, comments } = useStore.getState()
  const comment = comments.find((c) => c.id === id)
  const place = canvas && comment && placeOf(canvas, comment)
  return !!place && !place.hidden && place.pageId === (activePageId ?? canvasPages(canvas)[0]!.id)
}

/* its frame is gone, hidden or on another page, or its comment is deleted */
useStore.subscribe((s, prev) => {
  const { id } = useOpenThread.getState()
  if (id === null) return
  if (s.canvas === prev.canvas && s.activePageId === prev.activePageId && s.comments === prev.comments) return
  if (!isOnOpenPage(id)) closeThread()
})

/* one writes on another comment: the window takes the place of the thread */
useMarkWindow.subscribe((w, prev) => {
  if (w.open && w.open !== prev.open) closeThread()
})
