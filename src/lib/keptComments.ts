import { nanoid } from 'nanoid'
import { create } from 'zustand'
import type { ElementComment } from '../../shared/types'
import { inkBox, inkNow, type CommentPlace } from '../../shared/commentPlace'
import { gathered, isSameThing, pinnedOn, thingsOf, toggled, uncounted, withPaths } from '../../shared/commentThings'
import { drawingLock } from '../../shared/comments'
import { frameWorldPoint } from '../../shared/frameRotation'
import { canvasPages } from '../../shared/pages'
import {
  MAX_STROKES,
  boxOf,
  commentFrameId,
  isMark,
  isOnItsInk,
  isPointedAgain,
  toLocal,
  type InkStroke,
  type MarkInk,
  type MarkTarget,
} from '../../shared/reviewInk'
import { isSketch, sketchBox, type Sketch } from '../../shared/sketch'
import type { Point } from './commentMove'
import { ApiError, api } from './api'
import {
  entryNamed,
  nextOrder,
  purgeEntries,
  readEntries,
  readEntry,
  removeEntry,
  versionOf,
  writeEntry,
  type CommentEntry,
  type Making,
} from './commentEntries'
import { commentLine } from './commentLine'
import {
  commentQueue,
  type CommentPort,
  type CommentQueue,
  type Failure,
  type QueueOptions,
  type QueueView,
  type Saved,
  type Things,
  type Why,
  type Words,
} from './commentQueue'
import { hasWords } from './commentWords'
import { hasNoConnection, setConnection, useConnection } from './connection'
import {
  drawingBody,
  drawingInk,
  drawingOf,
  penPage,
  samePage,
  strokesNow,
  type Drawing,
  type PenPage,
} from './drawings'
import { t, type PlainMessageKey } from './i18n'
import { lastKnownNames } from './knownNames'
import { holdInk, holdThings, leavingComments, sayInk, sayThings, unsentWords } from './leavingComments'
import { navigate } from './navigate'
import { placeOf } from './pinPlaces'
import { posthog } from './posthog'
import { useStore } from './store'
import { TAB, callTabs, holdTab, onCalled, whenClosed } from './tabs'

/**
 * The comments one writes, each with its queue (commentQueue.ts). They outlive the
 * window they are written in, the canvas page, and the tab: what the server does not have
 * yet is kept in this browser for the account that wrote it (commentEntries.ts), and leaves
 * by one line (commentLine.ts), from whatever page of the app is open. This is the one
 * place that knows what the server does not have: `isNotSent` says it for a comment.
 *
 * Each belongs to one tab, which sends it. The other tabs show it as that tab wrote it,
 * and one of them takes it over when somebody writes on it there, or when its tab closed.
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
  /** the same as long as it is kept, whatever id the server takes */
  key: string
  canvasId: string
  canvasName: string
  pageId: string
  order: number
  /** when it was made, to be read by a person */
  at: number
  queue: CommentQueue
  /** what one drew; one more stroke replaces it */
  drawing?: Drawing
  /** where one clicked, or where the pin of one's comment is */
  place?: ClickPlace
  /** its things as this page picked them, with their paths, once one was added or taken out */
  picked?: Things
  /** where it was put on the page, for when its frame is gone */
  spot?: Point
  /** the request that makes it has left once */
  isTried?: boolean
  /** the request that makes it. For what one draws it is the drawing's, until the page is closed */
  make?: Making
  /** whose it is; null when nobody is signed in */
  account: string | null
  /** the comment as this page last saw it: what shows again when its end is undone */
  comment?: ElementComment
  /** the tab that sends it, when it is another one */
  tab?: string
  /** the words this browser has kept. Undefined when it could not keep them */
  stored?: string
  /** since when something waits for the server */
  waiting?: number
  /** Home has said that its canvas is closed to its author */
  isTold?: boolean
  /** settles with the first answer that the comment is there */
  made: { done: Promise<void>; resolve: () => void }
  /** a click on a frame that was a picture: until it is put on what the frame says is there */
  placing?: Promise<void>
}

export interface KeptView extends Omit<QueueView, 'failure'> {
  /** what the server refused, or what is neither there nor kept here */
  failure: QueueView['failure']
  /** the words are nowhere but on this page: the window keeps them, and one is asked before one leaves */
  holds: boolean
  /** it is in this browser, and the server is late */
  late: boolean
  /** and so are the last words one typed: one is told that they are saved here */
  here: boolean
}

/** Each is a new object when its view changed, so a screen reads what it needs. */
interface KeptRow extends KeptView {
  kept: Kept
}

/** What this build cannot read of what is kept: its words, to be copied. */
export interface Unread {
  key: string
  canvasId: string
  words: string
}

export const useKept = create<{ list: readonly KeptRow[]; unread: readonly Unread[] }>(() => ({ list: [], unread: [] }))

/** With a network, one is told that the words are only here after so long. */
export const LATE_MS = 2_000

const all = new Set<Kept>()
/* whose they are; null when nobody is signed in, or somebody only looks as another person */
let owner: string | null = null
let lastOrder = 0
let late: ReturnType<typeof setTimeout> | undefined

export function keptView(kept: Kept): KeptView {
  const view = kept.queue.view()
  const isKeptHere = kept.stored !== undefined
  const isUnsent = kept.queue.isUnsent()
  /* it waits behind the others, for a server that does not answer, and it is nowhere else */
  const isAwaited = isUnsent && !view.gone && !view.givenUp
  const isStuck = !isKeptHere && isAwaited && kept.waiting !== undefined && (hasNoConnection() || line.isDown())
  const silent = isKeptHere ? null : isStuck ? ({ kind: 'silent' } as const) : view.failure
  const failure = view.failure?.kind === 'refused' ? view.failure : silent
  const isWaited = hasNoConnection() || (kept.waiting !== undefined && Date.now() - kept.waiting >= LATE_MS)
  const late = !failure && isKeptHere && isWaited && isUnsent
  return {
    ...view,
    failure,
    holds: failure !== null && !isKeptHere,
    late,
    here: late && kept.stored === view.text,
  }
}

function show() {
  useKept.setState({ list: [...all].map((kept) => ({ ...keptView(kept), kept })) })
  clearTimeout(late)
  const waits = [...all].flatMap(({ waiting }) => (waiting === undefined ? [] : [waiting + LATE_MS - Date.now()]))
  const next = Math.min(...waits.filter((ms) => ms > 0))
  if (Number.isFinite(next)) late = setTimeout(show, next)
}

/** Whether the server does not have a comment, or its last words, as far as this browser knows. */
export const isNotSent = (id: string): boolean =>
  [...all].some(({ queue }) => queue.view().id === id && !queue.view().gone && queue.isUnsent())

/** Whether one is told that it is not there yet: it is late, or the server refused it. What is
 *  on this page alone is told by its window, which stays open. */
const isTold = (row: KeptView) => !row.gone && (row.late || (row.failure !== null && !row.holds))

/** What the server does not have on a canvas, for the pins and the list. */
export const toldRows = (list: readonly KeptRow[], canvasId: string | undefined): KeptRow[] =>
  list.filter((row) => row.kept.canvasId === canvasId && isTold(row))

/** A comment that the server does not have, in the shape of the ones it has. */
export function commentOf(kept: Kept, from: string): ElementComment {
  const { place, canvasId, pageId, at } = kept
  const { id, text } = kept.queue.view()
  const ink = inkOf(kept)
  const targets = targetsOf(kept)
  return {
    id,
    canvasId,
    pageId,
    from,
    at,
    text: kept.stored ?? text,
    snippet: '',
    ...(ink ? { ink } : {}),
    ...(targets?.length ? { targets: [...targets] } : {}),
    ...(place?.frameId ? { frameId: place.frameId } : {}),
    ...(place?.elementId ? { elementId: place.elementId } : {}),
    ...(place ? { x: place.x, y: place.y } : {}),
  }
}

/** The one with this id, while the room does not have it. */
export const unsentWith = (id: string): Kept | undefined =>
  hasComment(id) ? undefined : [...all].find(({ queue }) => queue.view().id === id && !queue.view().gone)

/* ---- the requests ---- */

/* a server that does not answer is one that failed */
const NO_ANSWER_MS = 15_000
/* a browser lets the requests of a page that closes out up to 64 KB, all together */
const OUTLIVE_BYTES = 60_000

async function answered<T>(request: Promise<T>): Promise<T> {
  try {
    const answer = await new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('no answer')), NO_ANSWER_MS)
      request.then(resolve, reject).finally(() => clearTimeout(timer))
    })
    setConnection({ server: true })
    return answer
  } catch (err) {
    setConnection({ server: err instanceof ApiError })
    throw err
  }
}

/** The answer to words that were saved. A role they name may have gone unasked, as no
 *  task is left: they are saved all the same. It may be long after they were written, so
 *  the wall waits until somebody asks for it. */
async function savedWords(request: Promise<ElementComment>, canvasId: string): Promise<ElementComment> {
  try {
    return await answered(request)
  } catch (err) {
    const comment = err instanceof ApiError && err.body.error === 'resident_limit' && err.body.comment
    if (!comment) throw err
    useStore.getState().pushNotice(t('ink.noTaskLeft'), {
      action: {
        label: t('ink.whatToDo'),
        run: () => {
          if (useStore.getState().canvas?.id !== canvasId || !location.pathname.startsWith('/c/'))
            navigate(`/c/${canvasId}`)
          useStore.getState().setLimitWall(true)
        },
      },
    })
    return comment as ElementComment
  }
}

/** The request that makes a comment, without its id and its words. */
function makingOf({ canvasId, drawing, make }: Pick<Kept, 'canvasId' | 'drawing' | 'make'>): Making | undefined {
  if (make || !drawing) return make
  const { id: _id, ...body } = drawingBody(drawing)
  return { path: `/api/canvases/${canvasId}/marks`, body: { ...body }, words: 'note' }
}

const cents = (n: number) => Math.round(n * 100) / 100

/** A drawing that comes late, in the pixels its frame had: the server puts it where that
 *  frame is now, moved, turned or on another page, and says so when it is gone. */
function lateBody(body: Making['body']): Making['body'] {
  const { strokes, frame, frameId } = body as Partial<ReturnType<typeof drawingBody>>
  if (!strokes || !frame || !frameId) return body
  const inFrame = (points: InkStroke['points']) =>
    toLocal(points, frame).map(({ x, y }) => ({ x: cents(x), y: cents(y) }))
  return { ...body, strokesIn: 'frame', strokes: strokes.map((s) => ({ ...s, points: inFrame(s.points) })) }
}

/** Sent once already, kept by a page before this one, or held up by the others. */
const isLate = ({ make, isTried, waiting }: Kept) =>
  !!make || isTried === true || (waiting !== undefined && Date.now() - waiting >= LATE_MS)

/** All the strokes of a sketch, in the pixels of its frame, with what they look like. */
function inkBody(drawing: Drawing): Making['body'] {
  const { strokes, strokesIn, frame, sketch, refs } = lateBody({ ...drawingBody(drawing) })
  return { strokes, strokesIn, frame, sketch, refs }
}

/** Once what the last stroke lies on is known, also when one more came meanwhile. */
async function readAll(kept: Kept): Promise<void> {
  for (let read: Drawing | undefined; read !== kept.drawing;) {
    read = kept.drawing
    await read?.read
  }
}

function clickMaking(canvasId: string, place: ClickPlace): Making {
  const { pageId, frameId, selector, elementId, snippet = '', x, y, elementOrigin, targets } = place
  if (!frameId) return { path: `/api/canvases/${canvasId}/comments`, body: { pageId, x, y }, words: 'text' }
  const on = { ...(selector ? { selector } : {}), ...(elementId ? { elementId } : {}), snippet, targets }
  const body = { ...on, x, y, ...(elementOrigin ? { elementOrigin } : {}) }
  return { path: `/api/frames/${frameId}/comments`, body, words: 'text' }
}

function portOf(kept: Kept): CommentPort {
  const { canvasId } = kept
  const land = async (request: Promise<ElementComment>): Promise<Saved> => {
    const comment = await savedWords(request, canvasId)
    /* somebody else is signed in by now: it is not theirs to see */
    if (kept.account !== owner) return { text: comment.text }
    kept.comment = comment
    unsentWords.delete(comment.id)
    const s = useStore.getState()
    if (s.canvas?.id === comment.canvasId) s.upsertComment(comment)
    return { text: comment.text, ...(comment.ink ? { strokes: comment.ink.strokes.length } : {}) }
  }
  const people = ({ picked }: Pick<Words, 'picked'>) => (picked ? { mentions: picked } : {})
  return {
    async create(id, words, last = false) {
      if (!last) await readAll(kept)
      const { path, body, words: name } = makingOf(kept)!
      const leaves = isLate(kept) ? lateBody(body) : body
      kept.isTried = true
      const request = JSON.stringify({ ...leaves, id, [name]: words.text, ...people(words), done: false })
      const outlive = (last || !!kept.drawing) && request.length < OUTLIVE_BYTES
      const saved = await land(api.makeComment(path, request, kept.account, outlive))
      kept.made.resolve()
      return saved
    },
    async change(id, change, done, last) {
      const hasInk = change?.strokes !== undefined
      if (hasInk && !last) await readAll(kept)
      const ink = hasInk && kept.drawing ? { ink: inkBody(kept.drawing) } : {}
      const said = change?.text === undefined ? {} : { note: change.text, ...people(change) }
      const on = change?.things ? { targets: change.things } : {}
      const words = { ...said, ...on, ...ink, done }
      const outlive = last && (!hasInk || JSON.stringify(words).length < OUTLIVE_BYTES)
      return land(api.rewordComment(id, words, kept.account, outlive))
    },
    remove: (id, last) => answered(api.deleteComment(id, kept.account, last)),
    restore: (id) => land(api.restoreComment(id, kept.account)),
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

/* ---- one line for all of them ---- */

/* what another tab was waited for and did not send in time */
const passedOver = new Set<string>()
const TURN_MS = 3_000

/** Comments made before this one in another tab leave first, if that tab sends them now. */
function turn(order: number): Promise<void> | undefined {
  const before = () =>
    [...all].filter((kept) => {
      const { want, has, refused } = kept.queue.state()
      const waits = !refused && !want.gone && has.there !== 'yes'
      return kept.tab !== undefined && kept.order < order && waits && !passedOver.has(kept.key)
    })
  if (!before().length) return undefined
  callTabs()
  return new Promise<void>((resolve) => {
    const stop = useKept.subscribe(() => !before().length && settle())
    const timer = setTimeout(settle, TURN_MS)
    function settle() {
      stop()
      clearTimeout(timer)
      for (const { key } of before()) passedOver.add(key)
      resolve()
    }
  })
}

const line = commentLine({ members: () => [...all].filter((kept) => kept.tab === undefined), turn })

/** There is a sign that the server is back. */
function sendNow() {
  passedOver.clear()
  line.kick()
}

/* ---- keeping one ---- */

type Start = Pick<Kept, 'canvasId' | 'pageId' | 'drawing' | 'place' | 'comment'>

function queueOf(
  kept: Kept,
  options: Pick<QueueOptions, 'id' | 'drawn' | 'existing' | 'existingStrokes' | 'held' | 'state'>,
) {
  const queue: CommentQueue = commentQueue({
    ...options,
    port: portOf(kept),
    canMake: () => !!makingOf(kept),
    failureOf,
    hasWords: (text) => hasWords(text, lastKnownNames(kept.canvasId)),
    newId: () => nanoid(12),
    ready: () => {
      kept.waiting ??= Date.now()
      show()
      line.ready()
    },
    keep: () => store(kept),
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
      strokesBack: (count, isRefused) => takeBack(kept, count, isRefused),
    },
  })
  return queue
}

function deferred(): Kept['made'] {
  let resolve = () => {}
  const done = new Promise<void>((settle) => (resolve = settle))
  return { done, resolve }
}

function keep(start: Start, held: boolean): Kept {
  const { comment, drawing, place } = start
  const id = comment?.id ?? drawing?.id ?? nanoid(12)
  const { canvas } = useStore.getState()
  lastOrder = Math.max(lastOrder + 1, owner ? nextOrder(owner) : 0)
  const frame = canvas?.frames.find((f) => f.id === place?.frameId)
  const kept = {
    ...start,
    account: owner,
    key: id,
    canvasName: canvas?.id === start.canvasId ? canvas.name : '',
    order: lastOrder,
    at: Date.now(),
    ...(place ? { spot: frame ? frameWorldPoint(place, frame) : { x: place.x, y: place.y } } : {}),
    ...(place && !comment ? { make: clickMaking(start.canvasId, place) } : {}),
    made: deferred(),
  } as Kept
  const drawn = !!drawing || (!!comment && isMark(comment))
  const existing = comment && { existing: comment.text, existingStrokes: comment.ink?.strokes.length }
  kept.queue = queueOf(kept, { id, drawn, ...existing, held })
  all.add(kept)
  store(kept)
  show()
  return kept
}

/** What one just drew. It is not sent before `release`: more strokes may join. */
export function keepDrawing(drawing: Drawing): Kept {
  const kept = keep({ canvasId: drawing.page.canvasId, pageId: drawing.page.pageId, drawing }, true)
  storeOnceRead(kept, drawing)
  return kept
}

/** The same drawing with one more stroke, or with what it lies on. */
export function redraw(kept: Kept, drawing: Drawing) {
  kept.drawing = drawing
  saveStrokes(kept)
  store(kept)
  storeOnceRead(kept, drawing)
  show()
}

/** What is under the ink is known a moment after it is drawn. */
const storeOnceRead = (kept: Kept, drawing: Drawing) => {
  void drawing.read
    .then(() => {
      if (kept.drawing !== drawing) return
      saveStrokes(kept)
      store(kept)
    })
    .catch(() => {})
  if (drawing.late && !awaited.has(drawing)) void nameOnceAwake(kept, drawing).catch(() => {})
}

/* the drawings whose frame is being woken */
const awaited = new WeakSet<Drawing>()

/** Its frame was a picture. When it answers, the request that makes the comment says what
 *  is there; when that one has left already, one more says it. */
async function nameOnceAwake(kept: Kept, drawing: Drawing): Promise<void> {
  awaited.add(drawing)
  if (!(await drawing.late) || kept.drawing !== drawing) return
  store(kept)
  show()
  const body = drawingBody(drawing)
  if (!kept.isTried || (!body.targets.length && !body.sketch)) return
  await kept.made.done
  await api.nameDrawing(kept.queue.view().id, body, kept.account)
}

/** A click on a picture is on its frame, at its point, from the start: it goes on the thing
 *  once the frame has said what is there. */
export function placeOnceAwake(kept: Kept, later: Promise<ClickPlace | null>) {
  const from = kept.place
  const placing = later.then(async (place) => {
    /* without an answer it stays where it is */
    if (!place?.targets) return
    kept.place = place
    kept.make = clickMaking(kept.canvasId, place)
    store(kept)
    show()
    if (!kept.isTried) return
    await kept.made.done
    const id = kept.queue.view().id
    const saved = useStore.getState().comments.find((c) => c.id === id)
    /* its pin was taken elsewhere meanwhile: it stays where it was put */
    if (saved && (saved.x !== from?.x || saved.y !== from?.y)) return
    const { pageId: _pageId, frameId, ...anchor } = place
    if (frameId) await api.moveComment(id, { frameId, ...anchor })
  })
  kept.placing = placing.catch(() => {}).then(() => void (kept.placing = undefined))
}

/** Each stroke of a sketch is saved as it comes, from the moment one knows that it is one. */
function saveStrokes({ drawing, queue }: Kept) {
  if (drawing?.about.sketch) queue.draw(drawing.strokes.length)
}

/* ---- a sketch, and its next stroke ---- */

/**
 * A sketch as one more stroke finds it: its strokes where its frame is now, in whatever page
 * or tab they were drawn. Null when it is no sketch, or takes no other stroke: it is full, its
 * frame is not on this page, or its author may not change it any more.
 */
export function openSketch(kept: Kept, page: PenPage): Drawing | null {
  const { drawing } = kept
  if (!isKeptSketch(kept)) return null
  const saved = savedOf(kept)?.ink
  const isAhead = !!drawing && drawing.strokes.length >= (saved?.strokes.length ?? 0)
  const sketch = isAhead ? drawing.about.sketch : saved?.sketch
  const frame = page.frames.find((f) => f.id === frameOf(kept))
  if (!sketch || !frame || frame.hidden || kept.canvasId !== page.canvasId || !mayChange(kept)) return null
  if (isAhead) return drawing.strokes.length < MAX_STROKES ? drawingNow(drawing, page) : null
  const strokes = [...inkNow(saved!, frame)]
  if (strokes.length >= MAX_STROKES) return null
  return {
    ...{ id: kept.queue.view().id, page, strokes, bbox: inkBox(strokes), zoom: 1, endedAt: 0 },
    about: { frame, targets: [], sketch },
    read: Promise.resolve(),
  }
}

/** The same drawing where its frame is now, also once its last stroke was read. */
function drawingNow(drawing: Drawing, page: PenPage): Drawing {
  const now = () => {
    const strokes = [...strokesNow(drawing, page)]
    return { strokes, bbox: inkBox(strokes), about: drawing.about }
  }
  const here: Drawing = { ...drawing, page, ...now(), read: drawing.read.then(() => void Object.assign(here, now())) }
  return here
}

/** The box of a sketch, in the px of its frame. */
export const boxOfSketch = (drawing: Drawing) => {
  const local = drawingInk(drawing).local
  return sketchBox(drawing.strokes.map((stroke, i) => ({ ...stroke, points: local?.[i] ?? stroke.points })))
}

/** A sketch with one more stroke. The request that made it before is not the one to send. */
export function drawOn(kept: Kept, drawing: Drawing) {
  own(kept)
  kept.make = undefined
  redraw(kept, drawing)
}

/* who has the window: it goes with the strokes (markWindow.ts) */
let moved: (from: Kept, to: Kept) => void = () => {}
export const onStrokesMoved = (listener: typeof moved) => (moved = listener)

/** The strokes after the first `count` are not on this comment. Refused by the server, they
 *  begin another one, with nothing else in it. */
function takeBack(kept: Kept, count: number, isRefused: boolean) {
  const { drawing } = kept
  if (!drawing) return
  /* what the server has, without the strokes that this page showed on it */
  const { id, exists } = kept.queue.view()
  if (exists) sayUnsent(kept, id, undefined)
  kept.comment = savedOf(kept)
  if (kept.comment?.ink) {
    kept.drawing = undefined
    kept.make = undefined
  }
  if (!isRefused) return
  const now = penPage()
  const { frame } = drawing.about
  const page = now && samePage(now, drawing.page) ? now : { ...drawing.page, frames: frame ? [frame] : [] }
  const strokes = strokesNow(drawing, page).slice(count)
  if (!strokes.length) return
  const next = drawingOf({ page, strokes, bbox: inkBox(strokes), zoom: drawing.zoom }, null)
  const another = keepDrawing(next)
  moved(kept, another)
  another.queue.release()
}

export const keepClick = (canvasId: string, place: ClickPlace): Kept =>
  keep({ canvasId, pageId: place.pageId, place }, false)

/** One's own comment, to change its words. `at` is where its pin is on its frame now. */
export function keepComment(comment: ElementComment, pageId: string, at?: Point): Kept {
  const place = isOnItsInk(comment)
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
  if (before.tab === undefined) before.queue.reopen(comment.text)
  return before
}

/* ---- in this browser ---- */

/** Keep what the server does not have, and forget it once it has it. */
function store(kept: Kept) {
  const { queue, key, canvasId } = kept
  if (kept.tab !== undefined || !owner) return
  const { text, exists, gone, id } = queue.view()
  const isUnsent = queue.isUnsent()
  if (!isUnsent) kept.waiting = undefined
  if (isUnsent) {
    kept.stored = writeEntry(owner, key, entryOf(kept, TAB)) ? text : undefined
  } else {
    removeEntry(owner, canvasId, key)
    kept.stored = undefined
  }
  if (exists && !gone) sayUnsent(kept, id, isUnsent ? text : undefined)
}

function entryOf(kept: Kept, tab: string): CommentEntry {
  const { queue, order, canvasId, canvasName, pageId, at, spot, isTold } = kept
  const make = makingOf(kept)
  return {
    v: versionOf(queue.state()),
    order,
    tab,
    id: queue.view().id,
    canvasId,
    canvasName,
    pageId,
    drawn: !!inkOf(kept),
    at,
    ...(make ? { make } : {}),
    ...(spot ? { spot } : {}),
    ...(isTold ? { isTold } : {}),
    state: queue.state(),
  }
}

/** New words that the server does not have yet are what one reads on the comment here, and
 *  its lines and its pin are on the things its author has it on. */
function sayUnsent({ queue, drawing }: Kept, id: string, text: string | undefined) {
  const things = text === undefined ? undefined : queue.things()
  const shown = useStore.getState().comments.find((c) => c.id === id)
  const now = shown && sayThings(shown, things)
  if (!shown) holdThings(id, things)
  if (now !== shown) useStore.setState(({ comments }) => ({ comments: comments.map((c) => (c === shown ? now! : c)) }))
  const ink = text !== undefined && drawing && queue.lacksStrokes() ? drawingInk(drawing) : undefined
  if (shown) {
    const inked = sayInk(now!, ink)
    if (inked !== now) useStore.setState(({ comments }) => ({ comments: comments.map((c) => (c === now ? inked : c)) }))
  } else holdInk(id, ink)
  const before = unsentWords.get(id)
  const reads = (words: string) =>
    useStore.setState(({ comments }) => ({ comments: comments.map((c) => (c.id === id ? { ...c, text: words } : c)) }))
  if (text === undefined || text.trim() === queue.state().has.text.trim()) {
    unsentWords.delete(id)
    if (before) reads(before.saved)
  } else if (before?.text !== text) {
    unsentWords.set(id, { text, saved: before?.saved ?? queue.state().has.text })
    reads(text)
  }
}

/** What an entry says of the drawing or the click, in the shapes a page works with. */
function startOf(entry: CommentEntry): Pick<Kept, 'drawing' | 'place'> {
  const { make, pageId, canvasId, id } = entry
  if (!make) return {}
  const { body } = make
  const frameId = typeof body.frameId === 'string' ? body.frameId : make.path.match(/^\/api\/frames\/([^/]+)\//)?.[1]
  const targets = (body.targets ?? []) as MarkTarget[]
  if (!entry.drawn)
    return { place: { ...body, pageId, ...(frameId ? { frameId } : {}), targets } as unknown as ClickPlace }
  const strokes = (body.strokes ?? []) as InkStroke[]
  const seen = body.frame as NonNullable<ReturnType<typeof drawingBody>['frame']> | undefined
  const snippet = typeof body.snippet === 'string' ? body.snippet : undefined
  const frame = frameId && seen ? { ...seen, id: frameId, name: '' } : undefined
  const sketch = body.sketch as Sketch | undefined
  return {
    drawing: {
      id,
      page: { canvasId, pageId, frames: [] },
      strokes,
      bbox: boxOf(strokes.flatMap((s) => s.points)),
      zoom: 1,
      endedAt: entry.at,
      about: { targets, ...(frame ? { frame } : {}), ...(snippet ? { snippet } : {}), ...(sketch ? { sketch } : {}) },
      read: Promise.resolve(),
    },
  }
}

/** Take what an entry says: `tab` is the other one that sends it, if any. */
function read(key: string, entry: CommentEntry, tab: string | undefined, known?: Kept): Kept {
  const { canvasId, canvasName, pageId, order, at, spot, make, drawn, id, isTold } = entry
  const { state } = entry
  /* a window that was open went with its page: its words are finished */
  if (tab === undefined) state.want.done = true
  const waiting = known?.waiting ?? Date.now()
  const now = { canvasId, canvasName, pageId, order, at, tab, account: owner, stored: state.want.text, waiting }
  const kept: Kept = Object.assign(
    known ?? ({ key, made: deferred() } as Kept),
    now,
    startOf(entry),
    isTold ? { isTold } : {},
    spot ? { spot } : {},
    make ? { make } : {},
  )
  known?.queue.dispose()
  kept.queue = queueOf(kept, { id, drawn, state })
  all.add(kept)
  if (state.want.gone) hide(kept)
  else if (leavingComments.has(id)) showAgain(kept)
  if (state.has.there === 'yes' && !state.want.gone) sayUnsent(kept, id, state.want.text)
  return kept
}

/** What another tab of this account did with one of them. */
function heard(key: string, canvasId: string) {
  if (!owner) return
  const now = readEntry(owner, canvasId, key)
  const kept = [...all].find((one) => one.key === key)
  if (now && !now.entry) return addUnread({ key, canvasId, words: now.words })
  if (now?.entry) {
    if (now.entry.tab !== TAB) read(key, now.entry, now.entry.tab, kept)
    if (now.entry.tab === '') takeOver()
    return show()
  }
  if (!kept || (kept.tab === undefined && kept.stored === undefined)) return
  const { id, gone } = kept.queue.view()
  kept.queue.dispose()
  sayUnsent(kept, id, undefined)
  /* the server has it: its pin stays until the room says so */
  if (gone || kept.tab === undefined || kept.comment || hasComment(id)) return drop(kept)
  kept.stored = undefined
  kept.waiting = undefined
  show()
  const stop = useStore.subscribe(() => hasComment(id) && settle())
  const timer = setTimeout(settle, NO_ANSWER_MS)
  function settle() {
    stop()
    clearTimeout(timer)
    drop(kept!)
  }
}

const hasComment = (id: string) => useStore.getState().comments.some((c) => c.id === id)

function drop(kept: Kept) {
  all.delete(kept)
  show()
}

function addUnread(one: Unread) {
  useKept.setState(({ unread }) => ({ unread: [...unread.filter(({ key }) => key !== one.key), one] }))
}

/** Home has said it: it stays here, and is not said again. */
export function setTold(kept: Kept) {
  own(kept)
  kept.isTold = true
  store(kept)
  show()
}

/** Forget what this build cannot read, once its person has seen its words. */
export function forgetUnread({ key, canvasId }: Unread) {
  if (owner) removeEntry(owner, canvasId, key)
  useKept.setState(({ unread }) => ({ unread: unread.filter((one) => one.key !== key) }))
}

/** This tab sends it from now on, and says so to the one that did. */
function own(kept: Kept) {
  if (kept.tab === undefined) return
  kept.tab = undefined
  store(kept)
}

/** Take what tabs that are closed left. */
function takeOver() {
  const account = owner
  const tabs = new Set([...all].flatMap(({ tab }) => (tab === undefined ? [] : [tab])))
  for (const tab of tabs)
    void whenClosed(tab, () => {
      if (!account || owner !== account) return
      for (const kept of [...all]) {
        if (kept.tab !== tab) continue
        const now = readEntry(account, kept.canvasId, kept.key)
        if (!now?.entry || now.entry.tab !== tab) heard(kept.key, kept.canvasId)
        else store(read(kept.key, now.entry, undefined, kept))
      }
      show()
      line.ready()
    }).catch(() => {})
}

/* ---- whose they are ---- */

/** Whose comments are kept and sent here: the account that is signed in, or nobody when an
 *  admin looks as somebody else. What another account left waits for it, unseen. */
export function setKeptOwner(account: string | null) {
  if (account === owner) return
  /* the last letters, unless the entries went meanwhile: another tab logged out */
  for (const kept of all) if (owner && readEntry(owner, kept.canvasId, kept.key)) store(kept)
  /* what was made before anybody knew who is there is of the one who is there */
  const early = owner === null ? [...all] : []
  forgetAll()
  owner = account
  if (!account) return
  for (const { key, canvasId, entry, ...found } of readEntries(account)) {
    if (entry) read(key, entry, entry.tab === TAB ? undefined : entry.tab)
    else if ('words' in found) addUnread({ key, canvasId, words: found.words })
  }
  lastOrder = Math.max(lastOrder, nextOrder(account) - 1)
  for (const kept of early) {
    all.add(kept)
    kept.account = account
    store(kept)
  }
  show()
  takeOver()
  line.ready()
}

function forgetAll() {
  line.stop()
  passedOver.clear()
  for (const kept of all) {
    const { id } = kept.queue.view()
    if (owner) {
      kept.queue.dispose()
      leavingComments.delete(id)
      unsentWords.delete(id)
      holdInk(id, undefined)
    }
  }
  all.clear()
  useKept.setState({ unread: [] })
  show()
}

/** How many comments, new words and bins the server does not have. */
export const unsentCount = (): number =>
  [...all].filter(({ queue }) => queue.isUnsent()).length + useKept.getState().unread.length

/** One logs out, or deletes one's account: nothing of it stays, here or in another tab. */
export function forgetAccount(account: string) {
  if (owner === account) {
    forgetAll()
    owner = null
  }
  purgeEntries(account)
}

/** The ink of a comment, wherever it is known from. */
export const inkOf = ({ drawing, comment }: Kept): MarkInk | undefined => (drawing ? drawingInk(drawing) : comment?.ink)

/** Whether one writes on a sketch: its ink may be here alone, or only in the room. */
export const isKeptSketch = (kept: Kept): boolean => {
  const saved = savedOf(kept)
  const ink = inkOf(kept) ?? saved?.ink
  return isSketch({ ...(ink ? { ink } : {}), ...(saved?.frameId ? { frameId: saved.frameId } : {}) })
}

/** Where a comment one writes is now, whether or not the server has it. */
export function placeOfKept(kept: Kept, byFrame?: Parameters<typeof placeOf>[2]): CommentPlace | null {
  const { canvas, comments } = useStore.getState()
  if (canvas?.id !== kept.canvasId) return null
  const { pageId, place, drawing } = kept
  const saved = comments.find((c) => c.id === kept.queue.view().id) ?? kept.comment
  /* a page that is gone leaves it on the first one, where it can be read */
  const shownPage = canvasPages(canvas).some((page) => page.id === pageId) ? pageId : canvasPages(canvas)[0]!.id
  /* a frame deleted meanwhile leaves the ink where it was drawn */
  if (drawing && !(saved && isPointedAgain(saved))) {
    const ink = drawingInk(drawing)
    const onPage = { ...ink, frameId: undefined, local: undefined, turn: undefined }
    return placeOf(canvas, { pageId, ink }, byFrame) ?? placeOf(canvas, { pageId: shownPage, ink: onPage })
  }
  const known = placeOf(canvas, saved ?? { ...place, pageId }, byFrame)
  return known ?? (kept.spot && !saved ? placeOf(canvas, { pageId: shownPage, ...kept.spot }) : null)
}

/** A click where nothing was said, and whatever is over, is forgotten. */
export function forgetEmpty() {
  for (const kept of all) {
    if (kept.tab !== undefined) continue
    const { exists, gone, saved, text } = kept.queue.view()
    if (!kept.drawing && !kept.comment && !exists && !gone && !saved && !hasWords(text, lastKnownNames(kept.canvasId)))
      all.delete(kept)
  }
  show()
}

/** Each key. */
export function writeWords(kept: Kept, text: string, picked?: readonly string[]) {
  own(kept)
  kept.queue.write(text, picked)
}

/* ---- its things ---- */

/** The comment as this page shows it, when the server has it. */
const savedOf = (kept: Kept): ElementComment | undefined => {
  const { id } = kept.queue.view()
  return useStore.getState().comments.find((c) => c.id === id) ?? kept.comment
}

/** What a comment is on, for its window: as its author has it, before the server does too. */
export const targetsOf = (kept: Kept): readonly MarkTarget[] | undefined =>
  savedOf(kept)?.targets ?? kept.drawing?.about.targets ?? kept.place?.targets

function thingsNow(kept: Kept): MarkTarget[] {
  const { queue, drawing, place, picked } = kept
  const waiting = queue.things()
  if (waiting) return [...waiting]
  const known = picked ?? drawing?.about.targets ?? place?.targets
  const saved = savedOf(kept)
  if (saved) return withPaths(thingsOf(saved), known)
  return drawing
    ? thingsOf({ ink: drawingInk(drawing), targets: drawing.about.targets })
    : thingsOf(place ?? { x: 0, y: 0 })
}

/** The frame it is about, if it is on one. What this page shows of it comes first: somebody
 *  may have put it on a thing of another frame since. */
export function frameOf(kept: Kept): string | undefined {
  const saved = savedOf(kept)
  return saved ? commentFrameId(saved) : (kept.drawing?.about.frame?.id ?? kept.place?.frameId)
}

/** Whether its author may still change it, as far as this page knows. */
export function mayChange(kept: Kept): boolean {
  const { failure, id, exists } = kept.queue.view()
  if (failure?.kind === 'refused' && !mayTryAgain(failure.why)) return failure.why === 'long'
  const { comments, reviews } = useStore.getState()
  const saved = exists ? comments.find((c) => c.id === id) : undefined
  const status = reviews.find((r) => r.id === saved?.reviewId)?.status
  return !saved || !kept.account || !drawingLock(saved, comments, status, kept.account)
}

/** Add a thing to a comment, or take it out when it is there. After a stroke that is saved at
 *  once, after a click with the first word. `last` and `full` are why it did not. */
export function toggleThing(kept: Kept, thing: MarkTarget): 'done' | 'last' | 'full' {
  const from = thingsNow(kept)
  const things = toggled(from, thing)
  if (!Array.isArray(things)) return things
  own(kept)
  const targets = gathered(things, uncounted({ targets: targetsOf(kept) }))
  const { drawing, make, place } = kept
  /* the excerpt of a drawing is the one of its first thing */
  const isFirst = isSameThing(things[0]!, from[0] ?? things[0]!)
  if (drawing) {
    const { snippet, ...about } = drawing.about
    kept.drawing = { ...drawing, about: { ...about, targets, ...(snippet && isFirst ? { snippet } : {}) } }
    if (make) {
      const { snippet: like, ...body } = make.body
      kept.make = { ...make, body: { ...body, targets, ...(like && isFirst ? { snippet: like } : {}) } }
    }
  } else if (place) {
    const at = pinnedOn(things)
    const { selector } = things[things.length - 1]!
    kept.place = { pageId: place.pageId, x: place.x, y: place.y, ...at, ...(selector ? { selector } : {}), targets }
    const frame = useStore.getState().canvas?.frames.find((f) => f.id === kept.place?.frameId)
    if (frame) kept.spot = frameWorldPoint(kept.place, frame)
    if (make) kept.make = clickMaking(kept.canvasId, kept.place)
  }
  kept.picked = things
  kept.queue.put(things, from)
  return 'done'
}

/** Try again, by hand. */
export function retry(kept: Kept) {
  own(kept)
  kept.queue.retry()
  sendNow()
}

/** The window closed. What another tab sends is finished there. */
export function finish(kept: Kept) {
  if (kept.tab !== undefined) return
  if (!kept.placing) return kept.queue.finish()
  /* the words leave now, and are finished once it is on its thing: it is not said to have moved */
  kept.queue.flush()
  void kept.placing.then(() => kept.queue.finish())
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
  own(kept)
  const { exists, text } = kept.queue.view()
  const wasThere = exists || !!kept.drawing || hasWords(text, lastKnownNames(kept.canvasId))
  hide(kept)
  kept.queue.remove()
  if (!wasThere) return forgetEmpty()
  useStore.getState().pushNotice(t(inkOf(kept) ? 'ink.drawingDeleted' : 'ink.commentDeleted'), {
    action: {
      label: t('ink.undo'),
      run: () => {
        showAgain(kept)
        kept.queue.undo()
        sendNow()
      },
    },
  })
}

/** Give up what is not saved. */
export function giveUp(kept: Kept) {
  own(kept)
  const { exists } = kept.queue.view()
  if (!exists) hide(kept)
  kept.queue.giveUp()
  sendNow()
}

/* ---- leaving the page ---- */

/** What is on this page alone: neither the server nor the browser has it. */
export const unsavedComments = (canvasId?: string): Kept[] =>
  [...all].filter((kept) => keptView(kept).holds && (!canvasId || kept.canvasId === canvasId))

/** The tab closes: what is not sent yet leaves now, and what does not arrive is left to the next one. */
export function sendKept() {
  const mine = [...all].filter((kept) => kept.tab === undefined).sort((a, b) => a.order - b.order)
  for (const kept of mine) {
    if (!owner || !kept.queue.isUnsent()) continue
    kept.stored = writeEntry(owner, kept.key, entryOf(kept, '')) ? kept.queue.view().text : undefined
  }
  let isStuck = false
  for (const { queue, stored } of mine) {
    const { failure, exists } = queue.view()
    if (stored !== undefined && hasNoConnection()) continue
    /* what comes after one that does not pass would arrive before it */
    if (failure?.kind === 'silent' && !exists) isStuck = true
    if (!isStuck || exists) queue.farewell()
  }
}

/** A drawing too big for what a page that closes may still send, and not kept either. */
function isTooBigToLeave(): boolean {
  return [...all].some(({ drawing, queue, stored }) => {
    const { exists, gone } = queue.view()
    if (!drawing || exists || gone || stored !== undefined) return false
    return JSON.stringify(drawingBody(drawing)).length >= OUTLIVE_BYTES
  })
}

window.addEventListener('pagehide', sendKept)
/* what nobody has cannot leave with the tab: the browser asks first */
window.addEventListener('beforeunload', (e) => {
  if (unsavedComments().length || isTooBigToLeave()) e.preventDefault()
})
/* a page that Back or Forward brings back may find that another tab has sent them */
window.addEventListener('pageshow', (e) => {
  if (!e.persisted || !owner) return
  holdTab()
  for (const kept of all) {
    const now = readEntry(owner, kept.canvasId, kept.key)
    if (kept.tab === undefined && now?.entry?.tab === '') store(kept)
    else if (kept.stored !== undefined) heard(kept.key, kept.canvasId)
  }
  sendNow()
})
window.addEventListener('storage', (e) => {
  if (e.storageArea !== localStorage || !owner) return
  /* the browser was emptied: what is still here is kept again */
  if (e.key === null) for (const kept of all) store(kept)
  const named = e.key === null ? null : entryNamed(e.key, owner)
  if (named) heard(named.key, named.canvasId)
})
useConnection.subscribe((now, before) => {
  show()
  if ((now.browser && !before.browser) || (now.room && !before.room)) sendNow()
})
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && sendNow())
onCalled(sendNow)
holdTab()
/* a tab that crashed says nothing: look now and then whether the others are still there */
const LOOK_MS = 15_000
setInterval(() => [...all].some(({ tab }) => tab !== undefined) && takeOver(), LOOK_MS)
