import { nanoid } from 'nanoid'
import { canvasPages, framePageId } from '../../shared/pages'
import { sortByStack } from '../../shared/frameStack'
import {
  MAX_POINTS,
  boxOf,
  elementTargets,
  imageRegionTarget,
  isImageElementHtml,
  markFrame,
  padBox,
  simplifyStroke,
  strokeRefs,
  strokesOnFrame,
  toLocal,
  type InkBox,
  type InkGround,
  type InkPoint,
  type InkStroke,
  type MarkInk,
  type MarkTarget,
} from '../../shared/reviewInk'
import type { DrawingPost } from './api'
import { inkGround, type Backdrop } from './backdrop'
import { isCanvasElement } from './drawing'
import { requestFrame } from './frameBridge'
import { strokeBackdrop, strokeGround, type GroundElement, type GroundFrame } from './inkGround'
import { useStore } from './store'

/**
 * What a person drew. It knows its page, its frames and what was under the ink
 * from the moment the pen was lifted, so it can be saved from anywhere after
 * (src/lib/keptComments.ts). Its id is chosen here, so that a save made twice is
 * one comment.
 */

type PenFrame = GroundFrame & { updatedAt: number }

/** The page as the pen saw it, its frames back to front. */
export interface PenPage {
  canvasId: string
  pageId: string
  frames: PenFrame[]
}

/** What the ink is about, as far as it is known. */
export interface About {
  frame?: PenFrame
  targets: MarkTarget[]
  /** the excerpt of the first thing under it */
  snippet?: string
}

export interface Drawing {
  id: string
  page: PenPage
  /** each with its ground once `read` settles */
  strokes: InkStroke[]
  bbox: InkBox
  /** when its last stroke ended (ms) */
  endedAt: number
  about: About
  /** settles once the things under the last stroke were read */
  read: Promise<void>
}

export function penPage(): PenPage | null {
  const { canvas, activePageId } = useStore.getState()
  if (!canvas) return null
  const pageId = activePageId ?? canvasPages(canvas)[0]!.id
  const frames = sortByStack(canvas.frames.filter((f) => framePageId(canvas, f) === pageId)).map((f) => ({
    id: f.id,
    x: f.x,
    y: f.y,
    width: f.width,
    height: f.height,
    ...(f.rotation ? { rotation: f.rotation } : {}),
    updatedAt: f.updatedAt,
    ...(f.hidden ? { hidden: true } : {}),
    ...(!f.htmlDeferred && isImageElementHtml(f.html) ? { image: true } : {}),
    ...(!f.htmlDeferred && isCanvasElement(f.html) ? { seeThrough: true } : {}),
  }))
  return { canvasId: canvas.id, pageId, frames }
}

export const samePage = (a: Pick<PenPage, 'canvasId' | 'pageId'>, b: Pick<PenPage, 'canvasId' | 'pageId'>) =>
  a.canvasId === b.canvasId && a.pageId === b.pageId

/** A pen stroke with no more points than the server takes. */
export function lightStroke(points: readonly InkPoint[], tolerance: number): InkPoint[] {
  let light = simplifyStroke(points, tolerance)
  for (let wider = tolerance * 2; light.length > MAX_POINTS; wider *= 2) light = simplifyStroke(points, wider)
  return light
}

/** A drawing with these strokes: `before` with one more, or a new one. */
export function drawingOf(page: PenPage, strokes: InkStroke[], bbox: InkBox, before: Drawing | null): Drawing {
  const frame = markFrame(strokes, page.frames)
  const known = before && before.about.frame?.id === frame?.id ? before.about : { targets: [] }
  const drawing: Drawing = {
    id: before?.id ?? nanoid(12),
    page,
    strokes,
    bbox,
    endedAt: Date.now(),
    about: { ...known, ...(frame ? { frame } : {}) },
    read: Promise.resolve(),
  }
  /* a picture has nothing to read inside */
  const asked = frame && !frame.image ? askUnder(frame, localStrokes(strokes, frame, page.frames)) : null
  const under = frame ? readUnder(drawing, frame, asked, before) : null
  drawing.read = Promise.all([under, readGround(drawing, frame, asked, before)]).then(() => {})
  return drawing
}

/** Read what the last stroke lies on; the ones before it keep what was read for them. */
async function readGround(
  drawing: Drawing,
  of: PenFrame | undefined,
  asked: Promise<Under | null> | null,
  before: Drawing | null,
): Promise<void> {
  const { strokes, page } = drawing
  const last = strokes[strokes.length - 1]!
  const frame = markFrame([last], page.frames)
  const ground = await strokeGround(last, page.frames, frame ? { frameId: frame.id, ground: behindFirst(frame) } : null)
  await before?.read
  drawing.strokes = strokes.map((s, i) => (s === last ? { ...s, ground } : (before?.strokes[i] ?? s)))

  async function behindFirst(own: PenFrame): Promise<InkGround | undefined> {
    const [local] = localStrokes([last], own, page.frames)
    if (!local || own.image) return undefined
    const under = await (own.id === of?.id ? asked : askUnder(own, [local]))
    return under ? inkGround(strokeBackdrop(local, under.elements, under.ground), own.seeThrough) : undefined
  }
}

type NamedElement = GroundElement & { snippet?: string }

function isInkElements(value: unknown): value is NamedElement[] {
  return Array.isArray(value) && value.every((el) => el && typeof el === 'object' && 'box' in el && 'tag' in el)
}

/** What the strokes say about a frame, in its px. */
const localStrokes = (strokes: readonly InkStroke[], frame: PenFrame, frames: readonly PenFrame[]): InkStroke[] =>
  strokesOnFrame(strokes, frame, frames).map((s) => ({ kind: s.kind, points: toLocal(s.points, frame) }))

/** The elements of a frame under some strokes, and what the frame itself paints. */
interface Under {
  elements: NamedElement[]
  ground: Backdrop | undefined
}

async function askUnder(frame: PenFrame, local: readonly InkStroke[]): Promise<Under | null> {
  const box = padBox(boxOf(local.flatMap((s) => s.points)), 40)
  const reply = await requestFrame(frame.id, 'doop:ink-elements', { box })
  if (!isInkElements(reply?.elements)) return null
  return { elements: reply.elements, ground: reply.ground as Backdrop | undefined }
}

/** Read what is under the ink, now: the page may be another one in a moment. A
 *  frame that does not answer (zoomed far out, or gone) leaves what was known, once
 *  the read before this one is over: it may still find something. */
async function readUnder(
  drawing: Drawing,
  frame: PenFrame,
  asked: Promise<Under | null> | null,
  before: Drawing | null,
): Promise<void> {
  const local = localStrokes(drawing.strokes, frame, drawing.page.frames)
  if (frame.image) {
    const region = imageRegionTarget(frame.id, local, frame)
    drawing.about = { frame, targets: region ? [region] : [] }
    return
  }
  const reply = await asked
  if (!reply) {
    await before?.read
    if (before?.about.frame?.id === frame.id) drawing.about = { ...before.about, frame }
    return
  }
  const targets = elementTargets(frame.id, local, reply.elements)
  const snippet = reply.elements.find((el) => el.selector === targets[0]?.selector)?.snippet
  drawing.about = { frame, targets, ...(snippet ? { snippet } : {}) }
}

const seenFrame = ({ x, y, width, height, rotation, updatedAt }: PenFrame) => ({
  x,
  y,
  width,
  height,
  ...(rotation ? { rotation } : {}),
  updatedAt,
})

/** What a drawing holds of its ink before the server answers, in the same shape. */
export function drawingInk({ strokes, bbox, about: { frame } }: Pick<Drawing, 'strokes' | 'bbox' | 'about'>): MarkInk {
  if (!frame) return { strokes, bbox }
  return {
    strokes,
    bbox,
    frameId: frame.id,
    local: strokes.map((s) => toLocal(s.points, frame)),
    turn: frame.rotation ?? 0,
  }
}

/** A drawing as the server takes it: once what is under it was read, or with what
 *  is known of it when its page closes. */
export function drawingBody({ id, page, strokes, about: { frame, targets, snippet } }: Drawing): DrawingPost {
  return {
    id,
    pageId: page.pageId,
    strokes,
    targets,
    refs: strokeRefs(strokes, page.frames),
    ...(frame ? { frameId: frame.id, frame: seenFrame(frame) } : {}),
    ...(snippet ? { snippet } : {}),
  }
}
