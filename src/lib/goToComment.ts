import { inkBox, type CommentPlace } from '../../shared/commentPlace'
import type { ElementComment } from '../../shared/types'
import { placeOf } from './pinPlaces'
import { useStore } from './store'

/** Bring the place of a comment in view: the whole of what was drawn, or the point. */
export function goToPlace({ point, strokes }: CommentPlace): void {
  const s = useStore.getState()
  if (strokes?.length) s.requestFlyToDrawing(inkBox(strokes))
  else s.requestFlyToPoint(point.x, point.y)
}

/** Go to a comment, and open nothing: its frame for one that was clicked there, else its place. */
export function goToComment(root: ElementComment): void {
  const s = useStore.getState()
  const place = s.canvas && placeOf(s.canvas, root)
  if (root.frameId) {
    s.select(root.frameId)
    s.requestFlyTo(root.frameId)
  } else if (place) {
    if (place.pageId !== s.activePageId) s.setActivePage(place.pageId)
    s.select(null)
    goToPlace(place)
  }
}
