import { FRAME_COMMENT_SELECTOR } from '../../shared/comments'
import { elementIdSelector } from '../../shared/elementId'
import { canvasPages } from '../../shared/pages'
import type { Canvas } from '../../shared/types'
import { layerAt, layerName } from './layers'

/** What a comment is about, as far as its name goes. */
export interface Thing {
  pageId: string
  frameId?: string
  elementId?: string
  selector?: string
  /** ink that has nothing under it goes by what it is */
  drawn: boolean
}

/** The name the thing has in Layers, and the frame it is in. No name means a
 *  drawing with nothing under it. This is the one place that names it. */
export function thingName(canvas: Canvas, thing: Thing): { name?: string; frame?: string } {
  const frame = canvas.frames.find((f) => f.id === thing.frameId)
  if (!frame) {
    if (thing.drawn) return {}
    const page = canvasPages(canvas).find((p) => p.id === thing.pageId)
    return page ? { name: page.name } : {}
  }
  const selector = thing.elementId ? elementIdSelector(thing.elementId) : thing.selector
  const isInside = selector && selector !== FRAME_COMMENT_SELECTOR && !frame.htmlDeferred
  const layer = isInside ? layerAt(frame.html, selector) : null
  if (layer) return { name: layerName(layer), frame: frame.name }
  return thing.drawn ? { frame: frame.name } : { name: frame.name }
}
