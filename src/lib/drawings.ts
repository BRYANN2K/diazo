import { nanoid } from 'nanoid'
import { create } from 'zustand'
import type { DrawingLock } from '../../shared/comments'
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
  type MarkTarget,
} from '../../shared/reviewInk'
import type { ElementComment } from '../../shared/types'
import { ApiError, api, type DrawingPost } from './api'
import { inkGround, type Backdrop } from './backdrop'
import { isCanvasElement } from './drawing'
import { requestFrame } from './frameBridge'
import { strokeBackdrop, strokeGround, type GroundElement, type GroundFrame } from './inkGround'
import { t } from './i18n'
import { useStore } from './store'

/**
 * What a person drew, on its way to the server. A drawing is a comment as soon as
 * it is saved, so nothing here may lose one: it knows its page, its frames and
 * what was under the ink from the moment the pen was lifted, it outlives the
 * canvas page (Home, another canvas), and a save that fails is made again. Its id
 * is chosen here, so that a save made twice is one comment.
 */

type PenFrame = GroundFrame & { updatedAt: number }

/** The page as the pen saw it, its frames back to front. */
export interface PenPage {
  canvasId: string
  pageId: string
  frames: PenFrame[]
}

/** What the ink is about, as far as it is known. */
interface About {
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

/* ---- saving ---- */

interface Waiting extends Drawing {
  /** the request under way */
  sending?: Promise<ElementComment>
  /** it failed at least once, and its person was told */
  late?: boolean
  /** the server will never take it */
  refused?: boolean
}

/** What was drawn and is not on the server yet, still shown on its page. */
export const useWaitingDrawings = create<{ waiting: readonly Drawing[] }>(() => ({ waiting: [] }))

const waiting = new Set<Waiting>()
/* copies: what a drawing lies on is read after it shows */
const show = () => useWaitingDrawings.setState({ waiting: [...waiting].map((item) => ({ ...item })) })

const RETRY_MS = [1_000, 3_000, 8_000, 20_000]
/* a browser lets a request outlive its page up to 64 KB */
const KEEPALIVE_BYTES = 60_000

function bodyOf({ id, page, strokes, about: { frame, targets, snippet } }: Drawing): DrawingPost {
  return {
    id,
    pageId: page.pageId,
    strokes,
    targets,
    refs: strokeRefs(strokes, page.frames),
    ...(frame ? { frameId: frame.id, frame: { x: frame.x, y: frame.y, updatedAt: frame.updatedAt } } : {}),
    ...(snippet ? { snippet } : {}),
  }
}

function send(item: Waiting): Promise<ElementComment> {
  if (item.sending) return item.sending
  const body = JSON.stringify(bodyOf(item))
  const sending = api
    .addDrawing(item.page.canvasId, body, body.length < KEEPALIVE_BYTES)
    .finally(() => delete item.sending)
  item.sending = sending
  return sending
}

/** Gone for good: access was taken back, or the page is deleted. Anything else (no
 *  network, a restart, a session that ended) may be over in a moment. */
const isRefusal = (err: unknown): err is ApiError =>
  err instanceof ApiError && err.status >= 400 && err.status < 500 && ![401, 408, 425, 429].includes(err.status)

/** Until `ms` are over, or the network is back. */
function pause(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const over = () => {
      window.clearTimeout(timer)
      window.removeEventListener('online', over)
      resolve()
    }
    const timer = window.setTimeout(over, ms)
    window.addEventListener('online', over)
  })
}

/** Save a drawing as a comment, however long it takes. Null when the server
 *  refused it: its person is told, and it stays on the page until a reload. */
export async function saveDrawing(drawing: Drawing): Promise<ElementComment | null> {
  const item: Waiting = drawing
  waiting.add(item)
  show()
  await item.read
  show()
  for (let tries = 0; ; tries++) {
    try {
      const comment = await send(item)
      const s = useStore.getState()
      if (s.canvas?.id === comment.canvasId && !s.comments.some((c) => c.id === comment.id)) s.upsertComment(comment)
      waiting.delete(item)
      show()
      if (item.late) s.pushNotice(t('ink.drawingSaved'))
      return comment
    } catch (err) {
      if (isRefusal(err)) {
        item.refused = true
        useStore.getState().pushNotice(t(err.status === 403 ? 'ink.drawingNoAccess' : 'ink.drawingRefused'))
        return null
      }
      if (!item.late) useStore.getState().pushNotice(t('ink.drawingWaits'))
      item.late = true
      await pause(RETRY_MS[Math.min(tries, RETRY_MS.length - 1)]!)
    }
  }
}

/** The tab closes: what is not sent yet leaves now, with what is known of it. */
export function sendWaiting() {
  for (const item of waiting) if (!item.refused) void send(item).catch(() => {})
}

window.addEventListener('pagehide', sendWaiting)
/* a save that keeps failing cannot leave with the tab: the browser asks first */
window.addEventListener('beforeunload', (e) => {
  if ([...waiting].some((item) => item.late && !item.refused)) e.preventDefault()
})

/* ---- its words ---- */

/* words the server did not take, by drawing: its note shows them when it opens again */
const unsaved = new Map<string, string>()

export const unsavedWords = (id: string): string | undefined => unsaved.get(id)

const LOCKED = {
  author: 'ink.lockAuthor',
  click: 'ink.lockAuthor',
  answered: 'ink.lockAnswered',
  agent: 'ink.lockAgent',
} as const satisfies Record<DrawingLock, string>

const isLock = (value: unknown): value is DrawingLock => typeof value === 'string' && value in LOCKED

/** Why the server did not take new words, or a deletion. */
export function refusalWords(err: unknown): string {
  if (!(err instanceof ApiError)) return t('ink.saveFailed')
  const { lock, error } = err.body
  if (isLock(lock)) return t(LOCKED[lock])
  if (error === 'resident_limit') return t('ink.noTaskLeft')
  return err.status === 403 && typeof error === 'string' ? error : t('ink.saveFailed')
}

/** Save the words of a drawing. Throws when the server does not take them; they
 *  are then kept here. */
export async function saveWords(id: string, text: string, mentions: string[]): Promise<void> {
  unsaved.set(id, text)
  const next = await api.rewordDrawing(id, text, mentions)
  if (unsaved.get(id) === text) unsaved.delete(id)
  useStore.getState().upsertComment(next)
}

/** Forget what was typed: the drawing is deleted. */
export const forgetWords = (id: string) => void unsaved.delete(id)
