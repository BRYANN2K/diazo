/** Going to a comment from where it is listed: the Comments list, and the run that waits on it. */
import type { Run } from '../../shared/runs'
import type { ElementComment } from '../../shared/types'
import { placeOf } from './pinPlaces'
import { useStore } from './store'

export interface GoneFrom {
  /** what was pressed, which has the keyboard again once the thread closes */
  from: HTMLElement
  byKeyboard: boolean
  /** the agent whose name is put in the field */
  naming?: string
}

/** Fly to the pin of a comment, on its frame or at its point on the canvas, and open its thread:
 *  the pin shows the whole conversation. A solved one has no thread to open. */
export function goToThread(root: ElementComment, by: GoneFrom) {
  const s = useStore.getState()
  const place = s.canvas && placeOf(s.canvas, root)
  if (root.frameId) {
    s.select(root.frameId)
    s.requestFlyTo(root.frameId)
  } else if (place) {
    if (place.pageId !== s.activePageId) s.setActivePage(place.pageId)
    s.select(null)
    s.requestFlyToPoint(place.point.x, place.point.y)
  }
  if (!root.resolvedAt) s.requestOpenThread(root.id, by)
}

/** "Answer" of a run that waits: the thread of its first question, where one answers. False when
 *  it has none to open. */
export function openQuestion(run: Run, by: GoneFrom): boolean {
  if (run.state !== 'needs_input') return false
  const id = run.asked?.comments.find(({ asks }) => asks)?.id
  const root = useStore.getState().comments.find((c) => c.id === id)
  if (root) goToThread(root, by)
  return !!root
}
