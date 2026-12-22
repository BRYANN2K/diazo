import type { AskElement } from '../../shared/askContext'
import { useStore } from './store'

/** Select a frame and bring it into view, on its page. Nothing happens for
 *  one that is off the canvas. */
export function goToFrame(frameId: string | undefined) {
  const s = useStore.getState()
  if (!frameId || !s.canvas?.frames.some((frame) => frame.id === frameId)) return
  s.select(frameId)
  s.requestFlyTo(frameId)
}

/** The same, with one of its elements outlined. */
export function goToElement({ frameId, selector }: Pick<AskElement, 'frameId' | 'selector'>) {
  goToFrame(frameId)
  useStore.getState().setSelectedElement({ frameId, selector })
}
