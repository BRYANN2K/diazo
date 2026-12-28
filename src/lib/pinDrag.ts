import { create } from 'zustand'
import { canvasPages } from '../../shared/pages'
import { dropPlace, type Point } from './commentMove'
import { useStore } from './store'

/**
 * A pin in the hand. What is under it has the line and the name that a thing has under the
 * pointer (FrameView.tsx), so that one sees what the comment will be about; the line above
 * the bar says how to let go. Esc puts the pin back, and nothing else hears that key.
 */
interface PinDrag {
  isHeld: boolean
  /** the frame that the comment would be about as a whole */
  frameId: string | null
}

const NOTHING: PinDrag = { isHeld: false, frameId: null }

export const usePinDrag = create<PinDrag>(() => NOTHING)

let putBack: (() => void) | null = null
/* one question at a time to the frames: the last place wins */
let next: Point | null = null
let isAsking = false

/** The pin follows the pointer from now on. `cancel` puts it back. */
export function holdPin(cancel: () => void): void {
  putBack = cancel
  usePinDrag.setState({ ...NOTHING, isHeld: true })
}

/** The pin is over this point of the canvas. */
export function pinOver(point: Point): void {
  next = point
  if (!isAsking) void look()
}

/** It was let go, put back, or its pin is gone. */
export function releasePin(): void {
  if (!putBack) return
  putBack = null
  next = null
  usePinDrag.setState(NOTHING)
  useStore.getState().setHoveredLayer(null)
}

async function look(): Promise<void> {
  isAsking = true
  while (next && putBack) {
    const at = next
    next = null
    const { canvas, activePageId } = useStore.getState()
    if (!canvas) break
    const place = await dropPlace(canvas, activePageId ?? canvasPages(canvas)[0]!.id, at)
    if (!putBack) break
    const frameId = 'frameId' in place ? place.frameId : null
    const selector = 'selector' in place ? place.selector : undefined
    useStore.getState().setHoveredLayer(frameId && selector ? { frameId, selector } : null)
    usePinDrag.setState({ frameId: selector ? null : frameId })
  }
  isAsking = false
}

/* here from the start, so that it hears the key before a thread or a window that is open */
window.addEventListener(
  'keydown',
  (e) => {
    if (e.key !== 'Escape' || !putBack) return
    e.preventDefault()
    e.stopImmediatePropagation()
    putBack()
  },
  true,
)
