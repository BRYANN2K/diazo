import { nanoid } from 'nanoid'
import { create } from 'zustand'
import type { ElementComment } from '../../shared/types'
import type { CommentPlace } from '../../shared/commentPlace'
import { isMark, type MarkInk, type MarkTarget } from '../../shared/reviewInk'
import type { Point } from './commentMove'
import { ApiError, api } from './api'
import {
  commentQueue,
  type CommentPort,
  type CommentQueue,
  type Failure,
  type QueueView,
  type Saved,
  type Why,
  type Words,
} from './commentQueue'
import { hasWords } from './commentWords'
import { drawingBody, drawingInk, type Drawing } from './drawings'
import { t, type PlainMessageKey } from './i18n'
import { leavingComments } from './leavingComments'
import { lastKnownPeople } from '../hooks/use-mention-people'
import { placeOf } from './pinPlaces'
import { posthog } from './posthog'
import { useStore } from './store'

/**
 * The comments this page writes, each with its queue (commentQueue.ts). They
 * outlive the window they are written in and the canvas page: what is typed is
 * saved from Home as from the canvas. This is the one place that knows what the
 * server does not have yet.
 */

/** Where a click left a comment: a point of the page, or of a frame with the thing under it. */
export interface ClickPlace {
  pageId: string
  frameId?: string
  selector?: string
  elementId?: string
  snippet?: string
  /** world px on the page, design px on a frame */
  x: number
  y: number
  elementOrigin?: Point
  /** what it is about, with the facts, when the frame said it */
  targets?: readonly MarkTarget[]
}

export interface Kept {
  /** the same as long as the page is open, whatever id the server takes */
  key: string
  canvasId: string
  pageId: string
  queue: CommentQueue
  /** what one drew, until the page is closed; one more stroke replaces it */
  drawing?: Drawing
  /** where one clicked, or where the pin of one's comment is */
  place?: ClickPlace
  /** the comment as this page last saw it: what shows again when its end is undone */
  comment?: ElementComment
}

/** Each is a new object when its view changed, so a screen reads what it needs. */
interface KeptView extends QueueView {
  kept: Kept
}

export const useKept = create<{ list: readonly KeptView[] }>(() => ({ list: [] }))

const all = new Set<Kept>()
const show = () => useKept.setState({ list: [...all].map((kept) => ({ ...kept.queue.view(), kept })) })

export const keptView = (kept: Kept): QueueView => kept.queue.view()

/* ---- the requests ---- */

/* a server that does not answer is one that failed */
const NO_ANSWER_MS = 15_000
/* a browser lets the requests of a page that closes out up to 64 KB, all together */
const OUTLIVE_BYTES = 60_000

function answered<T>(request: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('no answer')), NO_ANSWER_MS)
    request.then(resolve, reject).finally(() => clearTimeout(timer))
  })
}

/** The answer to words that were saved. A role they name may have gone unasked, as no
 *  task is left: they are saved all the same, and the wall goes up. */
async function savedWords(request: Promise<ElementComment>): Promise<ElementComment> {
  try {
    return await answered(request)
  } catch (err) {
    const comment = err instanceof ApiError && err.body.error === 'resident_limit' && err.body.comment
    if (!comment) throw err
    useStore.getState().setLimitWall(true)
    useStore.getState().pushNotice(t('ink.noTaskLeft'))
    return comment as ElementComment
  }
}

function portOf(kept: () => Kept): CommentPort {
  const land = async (request: Promise<ElementComment>): Promise<Saved> => {
    const comment = await savedWords(request)
    const one = kept()
    one.comment = comment
    const s = useStore.getState()
    if (s.canvas?.id === comment.canvasId) s.upsertComment(comment)
    return comment
  }
  const named = ({ text, picked }: Words) => ({ note: text, ...(picked ? { mentions: picked } : {}) })
  return {
    async create(id, words, last = false) {
      const { canvasId, drawing, place } = kept()
      if (drawing) {
        if (!last) await drawing.read
        const body = JSON.stringify({ ...drawingBody({ ...kept().drawing!, id }), ...named(words), done: false })
        return land(api.addDrawing(canvasId, body, body.length < OUTLIVE_BYTES))
      }
      const { pageId, frameId, selector, elementId, snippet = '', x, y, elementOrigin, targets } = place!
      const said = { id, done: false, text: words.text, ...(words.picked ? { mentions: words.picked } : {}) } as const
      if (!frameId) return land(api.addCanvasComment(canvasId, { pageId, x, y, ...said }, last))
      const on = { ...(selector ? { selector } : {}), ...(elementId ? { elementId } : {}), snippet, targets }
      return land(api.addComment(frameId, { ...on, x, y, ...(elementOrigin ? { elementOrigin } : {}), ...said }, last))
    },
    change: (id, words, done, last) => land(api.rewordComment(id, { ...(words ? named(words) : {}), done }, last)),
    remove: (id, last) => answered(api.deleteComment(id, last)),
    restore: (id) => land(api.restoreComment(id)),
  }
}

const LOCKS: Readonly<Record<string, Why>> = {
  answered: 'answered',
  agent: 'agent',
  solved: 'solved',
  author: 'author',
  click: 'author',
}

/** What went wrong with a request. */
export function failureOf(err: unknown): Failure {
  if (!(err instanceof ApiError)) return { kind: 'silent' }
  const { status, body } = err
  /* no network, a restart, a session that ended: over in a moment, maybe */
  if (status >= 500 || [401, 408, 425, 429].includes(status)) return { kind: 'silent' }
  const refused = (why: Why): Failure => ({ kind: 'refused', why })
  if (typeof body.lock === 'string') return refused(LOCKS[body.lock] ?? 'other')
  if (body.gone === 'frame' || body.gone === 'page') return refused(body.gone)
  if (typeof body.limit === 'number') return refused('long')
  if (status === 409) return { kind: 'taken' }
  if (status === 403) return refused('access')
  if (status === 404 || status === 410) return refused('deleted')
  return refused('other')
}

const WHY: Readonly<Record<Why, PlainMessageKey>> = {
  answered: 'ink.whyAnswered',
  agent: 'ink.whyAgent',
  solved: 'ink.whySolved',
  author: 'ink.whyAuthor',
  access: 'ink.whyAccess',
  frame: 'ink.whyFrame',
  page: 'ink.whyPage',
  deleted: 'ink.whyDeleted',
  long: 'ink.whyLong',
  other: 'ink.whyOther',
}

/** Why the server says no, in one sentence. */
export const whyWords = (why: Why): string => t(WHY[why])

/** What may be over by itself, so that trying again is worth a button. */
export const mayTryAgain = (why: Why) => why === 'frame' || why === 'page' || why === 'access' || why === 'other'

/* ---- keeping one ---- */

type Start = Pick<Kept, 'canvasId' | 'pageId' | 'drawing' | 'place' | 'comment'>

function keep(start: Start, held: boolean): Kept {
  const { canvasId, comment, drawing } = start
  const id = comment?.id ?? drawing?.id ?? nanoid(12)
  const kept: Kept = {
    ...start,
    key: id,
    queue: commentQueue({
      id,
      drawn: !!drawing || (!!comment && isMark(comment)),
      ...(comment ? { existing: comment.text } : {}),
      held,
      port: portOf(() => kept),
      failureOf,
      hasWords: (text) => hasWords(text, lastKnownPeople(canvasId)),
      newId: () => nanoid(12),
      changed: () => show(),
      events: {
        created: () => {
          const on = kept.place && (kept.place.frameId ? 'element_comment_created' : 'canvas_comment_created')
          if (on) posthog.capture(on)
        },
        stays: (why) => {
          showAgain(kept)
          useStore.getState().pushNotice(t('ink.stays', { why: whyWords(why) }))
        },
        removeWaits: () => useStore.getState().pushNotice(t('ink.removeWaits')),
        lost: () => {
          hide(kept)
          useStore.getState().pushNotice(t('ink.lost'))
        },
      },
    }),
  }
  all.add(kept)
  show()
  return kept
}

/** What one just drew. It is not sent before `release`: more strokes may join. */
export const keepDrawing = (drawing: Drawing): Kept =>
  keep({ canvasId: drawing.page.canvasId, pageId: drawing.page.pageId, drawing }, true)

/** The same drawing with one more stroke, or with what it lies on. */
export function redraw(kept: Kept, drawing: Drawing) {
  kept.drawing = drawing
  show()
}

export const keepClick = (canvasId: string, place: ClickPlace): Kept =>
  keep({ canvasId, pageId: place.pageId, place }, false)

/** One's own comment, to change its words. `at` is where its pin is on its frame now. */
export function keepComment(comment: ElementComment, pageId: string, at?: Point): Kept {
  const place = isMark(comment)
    ? undefined
    : {
        pageId,
        ...(comment.frameId ? { frameId: comment.frameId } : {}),
        ...(comment.elementId ? { elementId: comment.elementId } : {}),
        x: at?.x ?? comment.x ?? 0,
        y: at?.y ?? comment.y ?? 0,
      }
  const before = [...all].find((one) => one.queue.view().id === comment.id)
  if (!before) return keep({ canvasId: comment.canvasId, pageId, comment, ...(place ? { place } : {}) }, false)
  before.comment = comment
  /* the click knew the thing under it by its path, which an edit may change */
  if (place) before.place = place
  before.queue.reopen(comment.text)
  return before
}

/** The ink of a comment, wherever it is known from. */
export const inkOf = ({ drawing, comment }: Kept): MarkInk | undefined => (drawing ? drawingInk(drawing) : comment?.ink)

/** Where a comment one writes is now, whether or not the server has it. */
export function placeOfKept(kept: Kept, byFrame?: Parameters<typeof placeOf>[2]): CommentPlace | null {
  const { canvas, comments } = useStore.getState()
  if (canvas?.id !== kept.canvasId) return null
  const { pageId, place, drawing } = kept
  const saved = comments.find((c) => c.id === kept.queue.view().id) ?? kept.comment
  /* a frame deleted meanwhile leaves the ink where it was drawn */
  if (drawing) {
    const ink = drawingInk(drawing)
    return placeOf(canvas, { pageId, ink }, byFrame) ?? placeOf(canvas, { pageId, ink: { ...ink, frameId: undefined } })
  }
  return placeOf(canvas, saved ?? { pageId, ...place }, byFrame)
}

/** A click where nothing was said, and whatever is over, is forgotten. */
export function forgetEmpty() {
  for (const kept of all) {
    const { exists, gone, saved, text } = kept.queue.view()
    if (!kept.drawing && !kept.comment && !exists && !gone && !saved && !hasWords(text, lastKnownPeople(kept.canvasId)))
      all.delete(kept)
  }
  show()
}

/* ---- the bin and its undo ---- */

function hide(kept: Kept) {
  const { id } = kept.queue.view()
  leavingComments.add(id)
  const s = useStore.getState()
  kept.comment = s.comments.find((c) => c.id === id) ?? kept.comment
  s.removeComment(id)
}

function showAgain(kept: Kept) {
  leavingComments.delete(kept.queue.view().id)
  const s = useStore.getState()
  if (kept.comment && s.canvas?.id === kept.canvasId) s.upsertComment(kept.comment)
}

/** Delete a comment. What was there can come back for as long as the notice stays. */
export function binComment(kept: Kept) {
  const { exists, text } = kept.queue.view()
  const wasThere = exists || !!kept.drawing || hasWords(text, lastKnownPeople(kept.canvasId))
  hide(kept)
  kept.queue.remove()
  if (!wasThere) return forgetEmpty()
  useStore.getState().pushNotice(t(inkOf(kept) ? 'ink.drawingDeleted' : 'ink.commentDeleted'), {
    action: {
      label: t('ink.undo'),
      run: () => {
        showAgain(kept)
        kept.queue.undo()
      },
    },
  })
}

/** Give up what is not saved. */
export function giveUp(kept: Kept) {
  const { exists } = kept.queue.view()
  if (!exists) hide(kept)
  kept.queue.giveUp()
}

/* ---- leaving the page ---- */

const isUnsaved = ({ failure }: QueueView) => failure !== null

/** What the server did not take, on a canvas or on any. */
export const unsavedComments = (canvasId?: string): Kept[] =>
  [...all].filter((kept) => isUnsaved(kept.queue.view()) && (!canvasId || kept.canvasId === canvasId))

/** The tab closes: what is not sent yet leaves now. */
export function sendKept() {
  for (const { queue } of all) queue.farewell()
}

/** A drawing too big for what a page that closes may still send. */
function isTooBigToLeave(): boolean {
  return [...all].some(({ drawing, queue }) => {
    const { exists, gone } = queue.view()
    return !!drawing && !exists && !gone && JSON.stringify(drawingBody(drawing)).length >= OUTLIVE_BYTES
  })
}

window.addEventListener('pagehide', sendKept)
/* what the server did not take cannot leave with the tab: the browser asks first */
window.addEventListener('beforeunload', (e) => {
  if (unsavedComments().length || isTooBigToLeave()) e.preventDefault()
})
/* the network is back: no need to wait for the next try */
window.addEventListener('online', () => {
  for (const { queue } of all) if (queue.view().failure?.kind === 'silent') queue.retry()
})
