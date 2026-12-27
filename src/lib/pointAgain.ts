import { create } from 'zustand'
import { FRAME_COMMENT_SELECTOR } from '../../shared/comments'
import { commentFrameId, type InkPoint } from '../../shared/reviewInk'
import type { ElementComment } from '../../shared/types'
import { api } from './api'
import { placeOfClick } from './commentMove'
import type { PenPage } from './drawings'
import { t } from './i18n'
import { closeWindow } from './markWindow'
import { closeThread } from './openThread'
import { useStore } from './store'
import type { Tool } from './tools'

/**
 * "Point at it again": one shows with a click what a comment is about, when its thing left
 * the page. The pencil is in the hand for that one click, and draws nothing; then the tool
 * one had comes back. Esc, or another tool, leaves the comment as it is.
 */
interface Pointing {
  /** the comment that waits for its thing */
  id: string | null
  before: Tool
}

const NOTHING: Pointing = { id: null, before: 'select' }

export const usePointAgain = create<Pointing>(() => NOTHING)

export const isPointingAgain = () => usePointAgain.getState().id !== null

/** Take the pencil and go to the frame. The thread and the sheet of a phone close: the thing
 *  may be under them. Words that nobody has yet keep their window, and nothing starts. */
export function pointAgain(comment: ElementComment) {
  if (!closeWindow()) return
  const { tool, setTool, requestFlyTo, setAskSheetOpen } = useStore.getState()
  const before = isPointingAgain() ? usePointAgain.getState().before : tool
  closeThread()
  setAskSheetOpen(false)
  const frameId = commentFrameId(comment)
  if (frameId) requestFlyTo(frameId)
  /* Esc is for the canvas now */
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  usePointAgain.setState({ id: comment.id, before })
  setTool('mark')
}

export function stopPointingAgain() {
  const { id, before } = usePointAgain.getState()
  if (id === null) return
  usePointAgain.setState(NOTHING)
  if (useStore.getState().tool === 'mark') useStore.getState().setTool(before)
}

/** A click while one points. On a thing it moves the comment there; anywhere else it does
 *  nothing, and one can click again. */
export async function pointAt(at: InkPoint, { canvasId, pageId }: PenPage) {
  const { id } = usePointAgain.getState()
  const { canvas } = useStore.getState()
  if (id === null || canvas?.id !== canvasId) return
  const place = await placeOfClick(canvas, pageId, at)
  /* Esc, or a second click, came before the frame answered */
  if (usePointAgain.getState().id !== id) return
  const { frameId, selector } = place
  if (!frameId || selector === FRAME_COMMENT_SELECTOR) return
  stopPointingAgain()
  try {
    await api.moveComment(id, { ...place, frameId })
  } catch (err) {
    console.error(err)
    useStore.getState().pushNotice(t('stage.notPointed'))
  }
}

/* another tool, another canvas, or a comment that is solved or deleted meanwhile */
useStore.subscribe((s, prev) => {
  const { id } = usePointAgain.getState()
  if (id === null) return
  if (s.tool !== 'mark') return usePointAgain.setState(NOTHING)
  if (s.canvas?.id !== prev.canvas?.id) return stopPointingAgain()
  if (s.comments !== prev.comments && !s.comments.some((c) => c.id === id && !c.resolvedAt)) stopPointingAgain()
})
