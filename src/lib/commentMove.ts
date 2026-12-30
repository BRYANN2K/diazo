import type { Canvas, ElementComment, Frame } from '../../shared/types'
import { canvasPages, framePageId } from '../../shared/pages'
import { frameDesignPoint } from '../../shared/frameRotation'
import { FRAME_COMMENT_SELECTOR, sameCommentAnchor, type CommentAnchorInput } from '../../shared/comments'
import { useStore } from './store'
import { api } from './api'
import { t } from './i18n'
import { requestFrame } from './frameBridge'
import { clickedOn, type PickedThing } from './frameThings'
import type { ClickPlace } from './keptComments'

/**
 * What a comment is on, from a point of the canvas: a click with Mark (CanvasInk.tsx), or
 * a pin that was dragged. The pin's pointer gesture lives in CommentPins; this
 * module turns the drop point into the thread's new anchor: the element
 * under the pointer in the frame there, the frame as a whole when no element
 * is, or the canvas itself off every frame. A pin can change kind either
 * way — an element comment dropped on empty canvas becomes a canvas comment,
 * a canvas comment dropped on a button becomes that button's comment.
 */

export interface Point {
  x: number
  y: number
}

/** Past this many screen px a press on a pin is a drag, not a click. */
export const DRAG_THRESHOLD_PX = 3

/** A screen point in world px, the way the Stage maps its own presses. */
export function clientToWorld(clientX: number, clientY: number): Point {
  const stage = document.querySelector('.stage')?.getBoundingClientRect()
  const vp = useStore.getState().viewport
  return {
    x: (clientX - (stage?.left ?? 0) - vp.x) / vp.zoom,
    y: (clientY - (stage?.top ?? 0) - vp.y) / vp.zoom,
  }
}

/** The topmost visible frame on the page under a world point. Locked
 *  frames count: they can be commented on, only not edited. */
export function frameAtPoint(
  canvas: Pick<Canvas, 'id' | 'pages' | 'frames'>,
  pageId: string | null,
  point: Point,
): Frame | undefined {
  return [...canvas.frames].reverse().find((f) => {
    if (f.hidden || (pageId !== null && framePageId(canvas, f) !== pageId)) return false
    /* a turned frame is hit where it is drawn: the point goes into its own axes first */
    const d = frameDesignPoint(point, f)
    return d.x >= 0 && d.y >= 0 && d.x <= f.width && d.y <= f.height
  })
}

/** The anchor a pin dropped at a world point takes. `probe` asks a frame's
 *  document what sits at a design point; it answers null for the frame's
 *  own background, and undefined when the frame cannot be asked. */
export async function resolveCommentDrop(
  canvas: Pick<Canvas, 'id' | 'pages' | 'frames' | 'components'>,
  pageId: string,
  point: Point,
  probe: (frameId: string, x: number, y: number) => Promise<PickedThing | null | undefined>,
): Promise<CommentAnchorInput> {
  const frame = frameAtPoint(canvas, pageId, point)
  if (!frame) return { pageId, x: point.x, y: point.y }
  /* in the frame's own axes, so a turned frame is probed and pinned where the pin was let go */
  const { x, y } = frameDesignPoint(point, frame)
  const hit = await probe(frame.id, x, y)
  if (hit === undefined) return { frameId: frame.id, snippet: '', x, y }
  const { thing, targets } = clickedOn(frame, hit?.selector === FRAME_COMMENT_SELECTOR ? null : hit, canvas.components)
  const about = targets.length ? { targets } : {}
  if (thing) {
    /* the point rides along: should the element not be found in the saved
       HTML, the server pins the thread to the frame there instead */
    return {
      frameId: frame.id,
      selector: thing.selector,
      ...(thing.elementId ? { elementId: thing.elementId } : {}),
      snippet: thing.snippet,
      ...(thing.origin ? { elementOrigin: thing.origin } : {}),
      x,
      y,
      ...about,
    }
  }
  return { frameId: frame.id, snippet: '', x, y, ...about }
}

/** What a pin that is let go here would be about, as `resolveCommentDrop` says it. */
export const dropPlace = (
  canvas: Pick<Canvas, 'id' | 'pages' | 'frames' | 'components'>,
  pageId: string,
  point: Point,
): Promise<CommentAnchorInput> =>
  resolveCommentDrop(canvas, pageId, point, (id, x, y) => probeFrame(id, x, y, CLICK_WAIT_MS))

/* a click opens its window even when the frame does not say what is there */
const CLICK_WAIT_MS = 1_000
/* a comment left on the name of a frame is just inside its top-left corner, under that name */
const NAME_INSET = 12

/** Where a click leaves its comment. `named` is the frame whose name was clicked: the
 *  comment is on the whole of it, also when its layers leave no ground to click on. A frame
 *  that is a picture, or that does not answer, has the comment on it as a whole. */
export async function placeOfClick(
  canvas: Pick<Canvas, 'id' | 'pages' | 'frames' | 'components'>,
  pageId: string,
  point: Point,
  named?: string,
): Promise<ClickPlace> {
  const frame = named === undefined ? undefined : canvas.frames.find((f) => f.id === named)
  const anchor = frame
    ? {
        frameId: frame.id,
        x: Math.min(NAME_INSET, frame.width / 2),
        y: Math.min(NAME_INSET, frame.height / 2),
        targets: clickedOn(frame, null, canvas.components).targets,
      }
    : await dropPlace(canvas, pageId, point)
  if (!('frameId' in anchor)) return { pageId, x: anchor.x, y: anchor.y }
  const { x, y } = anchor
  return { pageId, selector: FRAME_COMMENT_SELECTOR, elementOrigin: { x, y }, ...anchor }
}

async function probeFrame(
  frameId: string,
  x: number,
  y: number,
  waitMs?: number,
): Promise<PickedThing | null | undefined> {
  const reply = await requestFrame(frameId, 'doop:probe', { x, y }, waitMs)
  if (!reply) return undefined
  const hit = reply.hit as PickedThing | null | undefined
  return hit && typeof hit.selector === 'string' ? { ...hit, snippet: hit.snippet ?? '' } : null
}

/** Re-pin the thread where its pin was let go. Nothing is sent when the
 *  drop lands where the thread already is; a refused move is reported. */
export async function dropComment(root: ElementComment, point: Point): Promise<void> {
  const s = useStore.getState()
  if (!s.canvas) return
  const pageId = s.activePageId ?? canvasPages(s.canvas)[0]!.id
  const anchor = await resolveCommentDrop(s.canvas, pageId, point, (id, x, y) => probeFrame(id, x, y))
  if (sameCommentAnchor(root, anchor)) return
  try {
    await api.moveComment(root.id, anchor)
  } catch (err) {
    console.error(err)
    useStore.getState().pushNotice(t('stage.moveFailed'))
  }
}
