import { nanoid } from 'nanoid'
import { canvasPages, framePageId } from '../../shared/pages'
import { sortByStack } from '../../shared/frameStack'
import { isTogether } from '../../shared/commentThings'
import { bareTarget } from '../../shared/commentFacts'
import { inkNow } from '../../shared/commentPlace'
import { SKETCH_GAP_PX, beginsSketch, placeOnPage, sketchBox, type Sketch } from '../../shared/sketch'
import { readSketch } from '../../shared/sketchWords'
import { readStrokes, type StrokeFrame, type StrokeReading, type StrokeThing } from '../../shared/strokeWords'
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
  strokeRelation,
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
import { hasFrameWindow, requestFrame } from './frameBridge'
import { frameThings, readTargets, strokeThings, wholeFrame, withFacts, type FrameThing } from './frameThings'
import { askAwake } from './frameWake'
import { strokeBackdrop, strokeGround, type GroundFrame } from './inkGround'
import { useStore } from './store'

/**
 * What a person drew. It knows its page, its frames and what was under the ink
 * from the moment the pen was lifted, so it can be saved from anywhere after
 * (src/lib/keptComments.ts). Its id is chosen here, so that a save made twice is
 * one comment.
 */

type PenFrame = GroundFrame & { name: string; updatedAt: number }

/** The page as the pen saw it, its frames back to front. */
export interface PenPage {
  canvasId: string
  pageId: string
  frames: PenFrame[]
}

/** What the ink is about, as far as it is known. */
export interface About {
  frame?: PenFrame
  /** the first has the facts, once the frame has answered */
  targets: MarkTarget[]
  /** the excerpt of the first thing under it */
  snippet?: string
  /** it is a sketch, once the frame has said that nothing is there: it has no target then */
  sketch?: Sketch
}

export interface Drawing {
  id: string
  page: PenPage
  /** each with its ground once `read` settles */
  strokes: InkStroke[]
  bbox: InkBox
  /** screen px for one of the canvas, when its last stroke was drawn */
  zoom: number
  /** when its last stroke ended (ms) */
  endedAt: number
  about: About
  /** settles once the things under the last stroke were read */
  read: Promise<void>
  /** its frame was a picture: whether it woke and said what is there, a moment later */
  late?: Promise<boolean>
}

export function penPage(): PenPage | null {
  const { canvas, activePageId } = useStore.getState()
  if (!canvas) return null
  const pageId = activePageId ?? canvasPages(canvas)[0]!.id
  const frames = sortByStack(canvas.frames.filter((f) => framePageId(canvas, f) === pageId)).map((f) => ({
    id: f.id,
    name: f.name,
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
export function drawingOf(
  { page, strokes, bbox, zoom }: Pick<Drawing, 'page' | 'strokes' | 'bbox' | 'zoom'>,
  before: Drawing | null,
): Drawing {
  const frame = markFrame(strokes, page.frames)
  if (before?.about.sketch) return sketchWith({ page, strokes, bbox, zoom }, before, before.about.sketch)
  const known = before && before.about.frame?.id === frame?.id ? before.about : { targets: [] }
  const drawing: Drawing = {
    id: before?.id ?? nanoid(12),
    page,
    strokes,
    bbox,
    zoom,
    endedAt: Date.now(),
    about: { ...known, ...(frame ? { frame } : {}) },
    read: Promise.resolve(),
  }
  /* its frame is only shown as a picture: it is saved as it is, and read once the frame is awake */
  if (frame && !frame.image && !hasFrameWindow(frame.id)) {
    drawing.late = readAwake(drawing, frame, before)
    return drawing
  }
  /* a picture has nothing to read inside */
  const asked = frame && !frame.image ? askUnder(frame, localStrokes(strokes, frame, page.frames)) : null
  const under = frame ? readUnder(drawing, frame, asked, before) : null
  if (!frame) drawing.about = { targets: aloneTargets(drawing) }
  drawing.read = Promise.all([under, readGround(drawing, frame, asked, before)]).then(() => {})
  return drawing
}

/** A frame that is woken and asked. The drawing is read on a copy: an answer that comes
 *  too late changes nothing. */
async function readAwake(drawing: Drawing, frame: PenFrame, before: Drawing | null): Promise<boolean> {
  const read = await askAwake(frame.id, async () => {
    const copy = { ...drawing }
    const asked = askUnder(frame, localStrokes(copy.strokes, frame, copy.page.frames))
    await Promise.all([readUnder(copy, frame, asked, before), readGround(copy, frame, asked, before)])
    return copy
  })
  if (!read) return false
  Object.assign(drawing, { about: read.about, strokes: read.strokes })
  return true
}

/* the page is asked for all of it, whatever its height */
const FAR = 1e7
/* a page that says this many things has more (frameThingsRuntime.ts) */
const MOST_THINGS = 1500

/** A sketch with one more stroke: it stays one, on the frame it began on. */
function sketchWith(
  { page, strokes, bbox, zoom }: Pick<Drawing, 'page' | 'strokes' | 'bbox' | 'zoom'>,
  before: Drawing,
  sketch: Sketch,
): Drawing {
  const frame = page.frames.find((f) => f.id === before.about.frame?.id) ?? before.about.frame
  const drawing: Drawing = {
    ...{ id: before.id, page, strokes, bbox, zoom },
    endedAt: Date.now(),
    about: { ...(frame ? { frame } : {}), targets: [], sketch: { ...sketch, ...partsOf(strokes, frame, zoom) } },
    read: Promise.resolve(),
  }
  const last = frame && toLocal(strokes[strokes.length - 1]!.points, frame)
  const asked = last ? askUnder(frame, [{ kind: 'pen', points: last }]) : null
  drawing.read = Promise.all([
    frame ? readPlace(drawing, frame, before) : null,
    readGround(drawing, frame, asked, before),
  ]).then(() => {})
  return drawing
}

/** What the strokes look like, in the axes of their frame, which may be turned. */
const partsOf = (strokes: readonly InkStroke[], frame: PenFrame | undefined, zoom: number) =>
  readSketch(inFrame(strokes, frame), SKETCH_GAP_PX / zoom)

const inFrame = (strokes: readonly InkStroke[], frame: PenFrame | undefined): InkStroke[] =>
  strokes.map((stroke) => (frame ? { ...stroke, points: toLocal(stroke.points, frame) } : stroke))

/** Read what is just above a sketch and just below it, now: with each stroke, since the box
 *  may be another one and the page may have changed. A frame that does not answer leaves
 *  what was known. */
async function readPlace(drawing: Drawing, frame: PenFrame, before?: Drawing): Promise<void> {
  const box = sketchBox(inFrame(drawing.strokes, frame))
  const column = box && { x: box.x, y: -FAR, width: box.width, height: 2 * FAR }
  const reply = column && (await requestFrame(frame.id, 'doop:ink-elements', { box: column, ends: [], bare: true }))
  const elements = frameThings(reply?.elements)
  const { sketch } = drawing.about
  if (!sketch || !box) return
  if (!elements) {
    await before?.read
    const { above, below } = before?.about.sketch ?? sketch
    drawing.about = {
      ...drawing.about,
      sketch: { parts: sketch.parts, ...(above && { above }), ...(below && { below }) },
    }
    return
  }
  const things = strokeThings(elements, useStore.getState().canvas?.components)
  const isWhole = elements.length < MOST_THINGS
  const place = placeOnPage(things, box, { zoom: drawing.zoom, page: frame, isWhole })
  drawing.about = { ...drawing.about, sketch: { parts: sketch.parts, ...place } }
}

/** The strokes of a drawing where they are now: its frame may have moved or turned since. */
export function strokesNow(drawing: Pick<Drawing, 'strokes' | 'bbox' | 'about'>, page: PenPage): readonly InkStroke[] {
  const frame = page.frames.find((f) => f.id === drawing.about.frame?.id)
  return frame ? inkNow(drawingInk(drawing), frame) : drawing.strokes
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

/** What the strokes say about a frame, in its px. */
const localStrokes = (strokes: readonly InkStroke[], frame: PenFrame, frames: readonly PenFrame[]): InkStroke[] =>
  strokesOnFrame(strokes, frame, frames).map((s) => ({ kind: s.kind, points: toLocal(s.points, frame) }))

/** The elements of a frame under some strokes, and what the frame itself paints. */
interface Under {
  elements: FrameThing[]
  ground: Backdrop | undefined
}

async function askUnder(frame: PenFrame, local: readonly InkStroke[]): Promise<Under | null> {
  const box = padBox(boxOf(local.flatMap((s) => s.points)), 40)
  const ends = local.flatMap(({ points }) => [points[0]!, points[points.length - 1]!])
  const reply = await requestFrame(frame.id, 'doop:ink-elements', { box, ends })
  const elements = frameThings(reply?.elements)
  return elements && { elements, ground: reply?.ground as Backdrop | undefined }
}

/* a shape alone on the canvas shows the page through, and is one thing */
const strokeFrame = (frame: PenFrame): StrokeFrame => ({ ...frame, ...(frame.seeThrough ? { alone: true } : {}) })

/** What the strokes say: null when nobody knows what is under them. */
const readingOf = ({ strokes, page, zoom }: Drawing, frame?: PenFrame, things?: StrokeThing[]): StrokeReading | null =>
  readStrokes(strokes, {
    ...(frame ? { frame: strokeFrame(frame) } : {}),
    frames: page.frames.map(strokeFrame),
    ...(things ? { things } : {}),
    zoom,
  })

/** The images and the shapes of the canvas that a drawing off every frame is about. */
function aloneTargets(drawing: Drawing): MarkTarget[] {
  const reading = readingOf(drawing)
  const about = drawing.page.frames.filter((f) => reading?.alone?.includes(f.id))
  const relation = strokeRelation(drawing.strokes[0]!)
  return reading
    ? withFacts(
        about.map((f) => wholeFrame(f, relation)),
        reading,
      )
    : []
}

/** Read what is under the ink, now: the page may be another one in a moment. A
 *  frame that does not answer (zoomed far out, or gone) leaves what was known, once
 *  the read before this one is over: it may still find something. It has no facts
 *  then, for the ones before do not know of the last stroke. */
async function readUnder(
  drawing: Drawing,
  frame: PenFrame,
  asked: Promise<Under | null> | null,
  before: Drawing | null,
): Promise<void> {
  const local = localStrokes(drawing.strokes, frame, drawing.page.frames)
  if (frame.image) {
    const region = imageRegionTarget(frame.id, local, frame)
    const reading = readingOf(drawing, frame)
    drawing.about = { frame, targets: region && reading ? withFacts([region], reading) : [] }
    return
  }
  const reply = await asked
  if (!reply) {
    await before?.read
    if (before?.about.frame?.id === frame.id)
      drawing.about = { ...before.about, frame, targets: before.about.targets.map(bareTarget) }
    return
  }
  const { elements } = reply
  const components = useStore.getState().canvas?.components
  const things = strokeThings(elements, components)
  if (isSketched()) {
    drawing.about = { frame, targets: [], sketch: partsOf(drawing.strokes, frame, drawing.zoom) }
    return readPlace(drawing, frame)
  }
  const reading = readingOf(drawing, frame, things)
  const relation = local[0] ? strokeRelation(local[0]) : 'crosses'
  const targets = !reading
    ? elementTargets(frame.id, local, elements)
    : frame.seeThrough
      ? shapeTargets(reading)
      : readTargets(frame.id, reading, elements, relation)
  const snippet = elements.find((el) => el.selector === targets[0]?.selector)?.snippet
  drawing.about = { frame, targets, ...(snippet ? { snippet } : {}) }

  /** Not once a thing was added by hand while the frame was asked: it is about that. */
  function isSketched() {
    const { strokes, page, zoom, about } = drawing
    const scene = { frame: strokeFrame(frame), frames: page.frames.map(strokeFrame), things, zoom }
    return !isTogether(about) && beginsSketch(strokes, scene)
  }

  /** One thing, whatever is under the ink in it. */
  function shapeTargets(read: StrokeReading): MarkTarget[] {
    const [under] = elementTargets(frame.id, local, elements)
    return withFacts([under ?? wholeFrame(frame, relation)], read)
  }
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
export function drawingInk({
  strokes,
  bbox,
  about: { frame, sketch },
}: Pick<Drawing, 'strokes' | 'bbox' | 'about'>): MarkInk {
  if (!frame) return { strokes, bbox }
  return {
    strokes,
    bbox,
    frameId: frame.id,
    local: strokes.map((s) => toLocal(s.points, frame)),
    turn: frame.rotation ?? 0,
    ...(sketch ? { sketch } : {}),
  }
}

/** A drawing as the server takes it: once what is under it was read, or with what
 *  is known of it when its page closes. */
export function drawingBody({ id, page, strokes, about: { frame, targets, snippet, sketch } }: Drawing): DrawingPost {
  return {
    id,
    pageId: page.pageId,
    strokes,
    targets,
    refs: strokeRefs(strokes, page.frames),
    ...(frame ? { frameId: frame.id, frame: seenFrame(frame) } : {}),
    ...(snippet ? { snippet } : {}),
    ...(sketch ? { sketch } : {}),
  }
}
