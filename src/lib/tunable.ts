import { isLiveFrame } from '../../shared/liveFrame'
import { canvasPages, COMPONENTS_PAGE } from '../../shared/pages'
import type { Canvas, Frame } from '../../shared/types'
import { isCanvasElement } from './drawing'

/* read once for each version of a frame: a page of fifty is asked at every change of one */
const known = new WeakMap<Frame, boolean>()

/** Whether an agent could leave sliders in this frame: not in an app that runs live, nor in a picture, a shape or a
 *  text placed straight on the canvas. Not known before its HTML is here. */
export function takesSliders(frame: Frame): boolean {
  if (frame.htmlDeferred) return false
  let takes = known.get(frame)
  if (takes === undefined) {
    takes = !isLiveFrame(frame.html) && !isCanvasElement(frame.html)
    known.set(frame, takes)
  }
  return takes
}

/** The page of the components has their mains: a slider is asked for on a page that uses them. */
export const isComponentsPage = (canvas: Canvas | null, pageId: string | undefined): boolean =>
  !!canvas && canvasPages(canvas).find((page) => page.id === pageId)?.name === COMPONENTS_PAGE
