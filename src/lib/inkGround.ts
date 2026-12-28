import {
  densify,
  frameAt,
  groundOfAll,
  hitTestStroke,
  inkInside,
  toLocal,
  type InkElement,
  type InkFrame,
  type InkGround,
  type InkPoint,
  type InkStroke,
} from '../../shared/reviewInk'
import { sortByStack } from '../../shared/frameStack'
import { inkGround, type Backdrop } from './backdrop'
import { isCanvasElement } from './drawing'
import { requestFrame } from './frameBridge'
import { currentPageCanvas } from './pages'

/**
 * What a stroke lies on, read while one draws and kept with it, so that ink on
 * something light lets one read the words under it (src/components/CanvasInk.tsx).
 */

/** A frame the pen meets. The page shows through a standalone element. */
export type GroundFrame = InkFrame & { seeThrough?: boolean }

/** An element as the frame's runtime measured it, with what it paints under its
 *  own words (`ground`) and what is behind it (`backdrop`). */
export type GroundElement = InkElement & { ground?: Backdrop; backdrop?: Backdrop }

/* they have no background one can read */
const PICTURES = new Set(['img', 'svg', 'video', 'canvas', 'iframe', 'object', 'embed'])

/** What is behind the first thing under a stroke (the one that names the comment),
 *  in a frame whose elements were measured. `body` is what the frame itself paints.
 *  A stroke over the words of a thing lies on the thing; one that goes round it, or
 *  points at it, lies on what is behind it. */
export function strokeBackdrop(
  stroke: InkStroke,
  elements: readonly GroundElement[],
  body: Backdrop | undefined,
): Backdrop | undefined {
  const isOn = (el: InkElement) => inkInside(stroke.points, el.box) >= 0.5
  if (elements.some((el) => PICTURES.has(el.tag) && isOn(el))) return null
  const [first] = hitTestStroke(stroke, elements).elements
  const thing = first === undefined ? undefined : elements[first]
  if (!thing) return body
  return isOn(thing) ? thing.ground : thing.backdrop
}

/** What a frame paints at a point of the canvas. */
async function groundIn(frame: GroundFrame, point: InkPoint): Promise<InkGround | undefined> {
  const [at] = toLocal([point], frame)
  const reply = await requestFrame(frame.id, 'doop:ink-ground', { ...at })
  return inkGround(reply?.ground, frame.seeThrough)
}

/** What a whole stroke lies on. `own` is its frame and what is behind the first
 *  thing under it there; any other frame it meets is asked for itself. */
export async function strokeGround(
  stroke: InkStroke,
  frames: readonly GroundFrame[],
  own: { frameId: string; ground: Promise<InkGround | undefined> } | null,
): Promise<InkGround | undefined> {
  const met = new Map<string, Promise<InkGround | undefined>>()
  let offFrames = false
  /* from its end: another frame is asked where the stroke ends on it */
  for (const point of densify(stroke.points, 4).reverse()) {
    const frame = frameAt(point, frames)
    if (!frame) offFrames = true
    else if (!met.has(frame.id)) met.set(frame.id, own?.frameId === frame.id ? own.ground : groundIn(frame, point))
  }
  const grounds = await Promise.all(met.values())
  return groundOfAll(offFrames ? [...grounds, 'page'] : grounds)
}

/** What is under the pen before and as it goes down, so that a stroke starts with
 *  the look it will keep. It is asked at each move, one question at a time. */
export function penGround() {
  let known: { frameId: string; ground: InkGround | undefined } | null = null
  let asking = false
  let next: InkPoint | null = null

  function frameUnder(point: InkPoint): GroundFrame | undefined {
    const frame = frameAt(point, sortByStack(currentPageCanvas()?.frames ?? []))
    return frame && { ...frame, seeThrough: !frame.htmlDeferred && isCanvasElement(frame.html) }
  }
  async function ask(point: InkPoint): Promise<InkGround | undefined> {
    const frame = frameUnder(point)
    if (!frame) return 'page'
    const ground = await groundIn(frame, point)
    known = { frameId: frame.id, ground }
    return ground
  }
  return {
    ask,
    /** What is known of a point now, without a question. */
    at(point: InkPoint): InkGround | undefined {
      const frame = frameUnder(point)
      if (!frame) return 'page'
      return known?.frameId === frame.id ? known.ground : undefined
    },
    async hover(point: InkPoint): Promise<void> {
      next = point
      if (asking) return
      asking = true
      for (let at: InkPoint | null = next; at; at = next) {
        next = null
        await ask(at)
      }
      asking = false
    },
  }
}
