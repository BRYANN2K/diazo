import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react'
import { drawingLock } from '../../shared/comments'
import {
  GROUP_WINDOW_MS,
  arrowHeadPathData,
  boxOf,
  inkPathData,
  isMark,
  isReviewMark,
  joinsMark,
  markNumbers,
  padBox,
  unionBox,
  type InkGround,
  type InkPoint,
  type InkStroke,
  type MarkComment,
  type MarkIntent,
} from '../../shared/reviewInk'
import { api } from '../lib/api'
import { authClient } from '../lib/auth'
import { copyCommentLink } from '../lib/commentLink'
import { shownComments } from '../lib/comments'
import {
  drawingOf,
  forgetWords,
  lightStroke,
  penPage,
  refusalWords,
  samePage,
  saveDrawing,
  saveWords,
  sendWaiting,
  unsavedWords,
  useWaitingDrawings,
  type Drawing,
  type PenPage,
} from '../lib/drawings'
import { gesture } from '../lib/gesture'
import { useT } from '../lib/i18n'
import { MARK_FILL } from '../lib/inkColors'
import { penGround } from '../lib/inkGround'
import { isTypingTarget } from '../lib/keys'
import { usePaper } from '../lib/paper'
import { WHO_COLOR, useWhoWrote } from '../lib/presence'
import { useStore } from '../lib/store'
import { timeAgo, timeShort } from '../lib/time'
import type { ResolvedTheme } from '../lib/theme'
import { resolvePointerAction } from '../lib/tools'
import { cn } from '../lib/utils'
import { MentionText, useMentionPicker } from './MentionPicker'
import { NoteColumns } from './NoteColumns'
import { isResidentLimit } from './TeamAllowance'
import { faceLetters } from './ui/avatar'
import { Button } from './ui/button'
import { IconButton } from './ui/icon-button'
import { LinkIcon, TrashIcon } from './ui/icons'
import { Pressable } from './ui/pressable'
import { RowMark } from './ui/row-mark'
import { Textarea } from './ui/textarea'

/**
 * Ink on the stage: the Mark tool draws strokes in world space above the frames.
 * The strokes drawn close in time and space are one comment, saved as soon as the
 * pen rests or its person does anything else (src/lib/drawings.ts). Ink never
 * writes a frame's HTML.
 */

/* ink keeps a readable width at every zoom: 6 world px, never under 6 screen px */
const INK_PX = 6
const INK_SCALE = 'max(1, calc(1 / var(--zoom, 1)))'
const INK_WIDTH = `calc(${INK_PX}px * ${INK_SCALE})`
/* the barbs of an arrow, which grow with its line */
const HEAD_SIZE = 24

/* what the frame says of the point where the pen went down counts this long; a
   stroke that is already long keeps the look it has until the pen lifts */
const GROUND_WAIT_MS = 100

/** The stroke under the pen: lifted, it is ink; dropped, it never was. */
interface Pen {
  lift: () => void
  drop: () => void
}

export function useMarkTool(stage: RefObject<HTMLDivElement | null>) {
  /* the strokes that one more may still join */
  const [group, renderGroup] = useState<Drawing | null>(null)
  const groupRef = useRef<Drawing | null>(null)
  const [live, setLive] = useState<InkStroke | null>(null)
  const pen = useRef<Pen | null>(null)
  const timer = useRef<number | null>(null)
  const mounted = useRef(false)
  const [ground] = useState(penGround)
  const [noteFor, setNoteFor] = useState<string | null>(null)

  const setGroup = useCallback((value: Drawing | null) => {
    groupRef.current = value
    renderGroup(value)
  }, [])

  /* a link to a drawing (?comment=) or its row in the Comments panel asks for
     it: its note opens. Consumed once open, like a comment pin's request. */
  const requestedMark = useStore((s) =>
    s.threadRequest && shownComments(s).some((c) => c.id === s.threadRequest?.id && isMark(c)) ? s.threadRequest : null,
  )
  const [seenMark, setSeenMark] = useState<typeof requestedMark>(null)
  if (requestedMark !== seenMark) {
    setSeenMark(requestedMark)
    if (requestedMark) setNoteFor(requestedMark.id)
  }
  useEffect(() => {
    if (requestedMark) useStore.getState().clearThreadRequest()
  }, [requestedMark])

  const stopTimer = useCallback(() => {
    if (timer.current !== null) window.clearTimeout(timer.current)
    timer.current = null
  }, [])

  /** Save what was drawn. Its note opens only for somebody who is still there
   *  with the pen, and doing nothing else. */
  const commit = useCallback(
    (thenNote = false) => {
      stopTimer()
      const done = groupRef.current
      if (!done) return
      setGroup(null)
      void saveDrawing(done).then((comment) => {
        const page = penPage()
        if (!comment || !thenNote || !mounted.current || !page || !samePage(page, done.page)) return
        if (useStore.getState().tool !== 'mark' || groupRef.current || pen.current) return
        if (!isTypingTarget(document.activeElement)) setNoteFor(comment.id)
      })
    },
    [setGroup, stopTimer],
  )

  const rest = useCallback(() => {
    stopTimer()
    if (groupRef.current) timer.current = window.setTimeout(() => commit(true), GROUP_WINDOW_MS)
  }, [commit, stopTimer])

  useEffect(() => {
    mounted.current = true
    /* anything else one does ends the stroke, on the page it was drawn on, and saves */
    const leave = () => {
      pen.current?.lift()
      commit()
    }
    const unsub = useStore.subscribe((s, prev) => {
      if (s.tool === prev.tool && s.activePageId === prev.activePageId && s.canvas?.id === prev.canvas?.id) return
      leave()
      if (s.tool !== 'mark') setNoteFor(null)
    })
    /* a press beside the page: the bar, a menu, the head, a note */
    function onPress(e: PointerEvent) {
      const target = e.target as Element
      if (!stage.current?.contains(target) || target.closest('[data-ink-ui], [data-comment-ui]')) commit()
    }
    function onPageHide() {
      leave()
      sendWaiting()
    }
    function onKey(e: KeyboardEvent) {
      if (useStore.getState().tool !== 'mark' || e.isComposing || isTypingTarget(e.target)) return
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key === 'Escape' && (pen.current || groupRef.current)) {
        /* the stroke under the pen goes, the ones already lifted are saved; a second Esc leaves the tool */
        e.preventDefault()
        e.stopImmediatePropagation()
        pen.current?.drop()
        commit()
      } else if (e.key === 'Enter' && groupRef.current && !pen.current) {
        e.preventDefault()
        commit(true)
      }
    }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('pointerdown', onPress, true)
    window.addEventListener('pagehide', onPageHide)
    return () => {
      mounted.current = false
      unsub()
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('pointerdown', onPress, true)
      window.removeEventListener('pagehide', onPageHide)
      leave()
    }
  }, [commit, stage])

  function toWorld(clientX: number, clientY: number): InkPoint {
    const rect = stage.current!.getBoundingClientRect()
    const vp = useStore.getState().viewport
    return { x: (clientX - rect.left - vp.x) / vp.zoom, y: (clientY - rect.top - vp.y) / vp.zoom }
  }

  /** One more stroke: it joins the ones before it, or starts another comment. */
  function addStroke(stroke: InkStroke, startedAt: number, page: PenPage, zoom: number) {
    const bbox = boxOf(stroke.points)
    const open = groupRef.current
    const joins =
      !!open &&
      samePage(open.page, page) &&
      joinsMark({ strokes: open.strokes.length, bbox: open.bbox, endedAt: open.endedAt }, { bbox, startedAt }, zoom)
    if (open && !joins) commit()
    const next =
      open && joins
        ? drawingOf(page, [...open.strokes, stroke], unionBox([open.bbox, bbox]), open)
        : drawingOf(page, [stroke], bbox, null)
    setGroup(next)
    /* what it lies on is known a moment later */
    void next.read.then(() => {
      if (groupRef.current === next) renderGroup({ ...next })
    })
  }

  function onPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    if (useStore.getState().tool === 'mark' && !pen.current) void ground.hover(toWorld(e.clientX, e.clientY))
  }

  function onPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    const s = useStore.getState()
    if (s.tool !== 'mark') return
    if ((e.target as Element).closest('[data-ink-ui], [data-comment-ui], [data-ruler]')) return
    if (!e.isPrimary || gesture.pinching) return
    const action = resolvePointerAction({
      tool: 'mark',
      target: 'background',
      button: e.button,
      pointerType: e.pointerType,
      spaceHeld: s.panMode,
    })
    const pressed = penPage()
    if (action !== 'mark' || !pressed) return
    e.preventDefault()
    e.stopPropagation()
    setNoteFor(null)
    stopTimer()
    const startedAt = Date.now()
    const start = toWorld(e.clientX, e.clientY)
    const points: InkPoint[] = [start]
    let arrow = e.shiftKey
    let under = ground.at(start)
    const drawn = (): InkStroke =>
      arrow
        ? { kind: 'arrow', points: [start, points[points.length - 1]!], ground: under }
        : { kind: 'pen', points: [...points], ground: under }
    setLive(drawn())
    const el = e.currentTarget
    const pointerId = e.pointerId
    el.setPointerCapture(pointerId)

    function drop() {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancelled)
      if (el.hasPointerCapture(pointerId)) el.releasePointerCapture(pointerId)
      pen.current = null
      setLive(null)
    }
    function lift() {
      drop()
      const zoom = useStore.getState().viewport.zoom
      const box = boxOf(points)
      /* a tap is not ink */
      if (Math.max(box.width, box.height) * zoom < 4) return
      const whole = drawn()
      const stroke = arrow ? whole : { ...whole, points: lightStroke(points, 0.8 / zoom) }
      /* the frames as they are now, unless another page is already there */
      const now = penPage()
      addStroke(stroke, startedAt, now && samePage(now, pressed!) ? now : pressed!, zoom)
    }
    /** Two fingers move the page: the stroke of the first one was not meant. */
    function giveUp() {
      drop()
      commit()
    }
    function move(ev: PointerEvent) {
      if (ev.pointerId !== pointerId) return
      if (gesture.pinching) return giveUp()
      const zoom = useStore.getState().viewport.zoom
      for (const sample of ev.getCoalescedEvents?.() ?? [ev]) {
        const at = toWorld(sample.clientX, sample.clientY)
        const last = points[points.length - 1]!
        if (Math.hypot(at.x - last.x, at.y - last.y) * zoom >= 1.5) points.push(at)
      }
      arrow = ev.shiftKey
      setLive(drawn())
    }
    function up(ev: PointerEvent) {
      if (ev.pointerId !== pointerId) return
      if (gesture.pinching) return giveUp()
      lift()
      rest()
    }
    function cancelled(ev: PointerEvent) {
      if (ev.pointerId === pointerId) giveUp()
    }
    const held: Pen = { lift, drop }
    pen.current = held
    void ground.ask(start).then((read) => {
      if (pen.current !== held || read === under || Date.now() - startedAt > GROUND_WAIT_MS) return
      under = read
      setLive(drawn())
    })
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancelled)
  }

  const layer = (
    <InkLayer
      stage={stage}
      group={group}
      live={live}
      noteFor={noteFor}
      onOpenNote={(id) => {
        commit()
        setNoteFor(id)
      }}
      onCloseNote={() => setNoteFor(null)}
    />
  )
  return { layer, onPointerDown, onPointerMove }
}

function StrokePaths({ color, strokes }: { color: string; strokes: readonly InkStroke[] }) {
  return (
    <>
      {strokes.map((stroke, i) => (
        <g
          key={i}
          stroke={color}
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{ strokeWidth: INK_WIDTH }}
        >
          <path d={inkPathData(stroke)} />
          {stroke.kind === 'arrow' && <ArrowHead stroke={stroke} />}
        </g>
      ))}
    </>
  )
}

/** The head keeps its shape: it grows with the line round its tip, zoomed out. */
function ArrowHead({ stroke }: { stroke: InkStroke }) {
  const tip = stroke.points[stroke.points.length - 1]!
  return (
    <path
      d={arrowHeadPathData(stroke, HEAD_SIZE)}
      style={{ strokeWidth: INK_PX, transformOrigin: `${tip.x}px ${tip.y}px`, transform: `scale(${INK_SCALE})` }}
    />
  )
}

/** One mark's ink in world space: an SVG over its bounds, overflowing for the stroke width. */
function InkSvg({ color, strokes }: { color: string; strokes: readonly InkStroke[] }) {
  const box = padBox(unionBox(strokes.map((s) => boxOf(s.points))), HEAD_SIZE)
  return (
    <svg
      data-ink=""
      aria-hidden
      className="pointer-events-none absolute overflow-visible"
      style={{
        left: box.x,
        top: box.y,
        width: Math.max(1, box.width),
        height: Math.max(1, box.height),
      }}
      viewBox={`${box.x} ${box.y} ${Math.max(1, box.width)} ${Math.max(1, box.height)}`}
    >
      <StrokePaths color={color} strokes={strokes} />
    </svg>
  )
}

/** Ink of one hand, as it is drawn: a saved drawing, one on its way, the stroke under the pen. */
interface InkOf {
  key: string
  color: string
  strokes: readonly InkStroke[]
}

/** Whether one reads the words under a stroke: what it lies on is light. On a dark
 *  or an unknown ground such ink would be lost, so it is plain. */
const seesThrough = (ground: InkGround | undefined, page: ResolvedTheme) =>
  ground === 'light' || (ground === 'page' && page === 'light')

/**
 * All the ink of the page, straight in `.world`: only there does what multiplies
 * have the frames to multiply with. One element for each kind of ink, so that two
 * strokes that cross stay one colour. The badges and the notes are over both.
 */
function InkSheets({ inks, page }: { inks: readonly InkOf[]; page: ResolvedTheme }) {
  return [true, false].map((through) => {
    const sheet = inks.flatMap(({ key, color, strokes }) => {
      const kind = strokes.filter((s) => seesThrough(s.ground, page) === through)
      return kind.length ? [<InkSvg key={key} color={color} strokes={kind} />] : []
    })
    return (
      sheet.length > 0 && (
        <div
          key={String(through)}
          data-ink-sheet={through ? 'see-through' : 'plain'}
          className={cn('pointer-events-none absolute left-0 top-0 z-20', through && 'mix-blend-multiply')}
        >
          {sheet}
        </div>
      )
    )
  })
}

/* badges keep their screen size at every zoom, like comment pins */
const COUNTER_SCALE = 'origin-top-left [transform:scale(calc(1/var(--zoom,1)))]'
/* an outline, since a badge and a note have a shadow of their own, which a ring would fight */
const FOCUS_OUTLINE =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink focus-visible:outline-solid'

function InkLayer({
  stage,
  group,
  live,
  noteFor,
  onOpenNote,
  onCloseNote,
}: {
  stage: RefObject<HTMLElement | null>
  group: Drawing | null
  live: InkStroke | null
  noteFor: string | null
  onOpenNote: (id: string) => void
  onCloseNote: () => void
}) {
  const canvasId = useStore((s) => s.canvas?.id)
  const pageId = useStore((s) => (s.canvas ? (s.activePageId ?? s.canvas.pages?.[0]?.id) : undefined))
  const comments = useStore((s) => s.comments)
  const shown = useStore(shownComments)
  const drawing = useStore((s) => s.tool === 'mark')
  const waiting = useWaitingDrawings((s) => s.waiting)
  const whoOf = useWhoWrote()
  const paper = usePaper()
  const numbers = useMemo(() => markNumbers(comments), [comments])
  /* without the pen the canvas shows the designs alone, but for the drawing whose note is
     open: the Comments panel or a link asked for it */
  const marks = useMemo(
    () =>
      shown.filter(
        (c): c is MarkComment => isMark(c) && c.pageId === pageId && !c.resolvedAt && (drawing || c.id === noteFor),
      ),
    [shown, pageId, drawing, noteFor],
  )
  const open = noteFor ? marks.find((m) => m.id === noteFor) : undefined
  /* with the pen on every note shows, so the page reads without opening one */
  const noted = useMemo(() => marks.filter((m) => m.id === noteFor || m.text.trim()), [marks, noteFor])
  /* what is not saved yet: the room may have it before the answer is here */
  const unsaved = [...waiting, ...(group ? [group] : [])].filter(
    ({ id, page }) => page.canvasId === canvasId && page.pageId === pageId && !comments.some((c) => c.id === id),
  )
  const inks: InkOf[] = [
    ...marks.map((m) => ({ key: m.id, color: WHO_COLOR[whoOf(m)], strokes: m.ink.strokes })),
    ...unsaved.map(({ id, strokes }) => ({ key: id, color: WHO_COLOR.you, strokes })),
    ...(live ? [{ key: 'live', color: WHO_COLOR.you, strokes: [live] }] : []),
  ]
  return (
    <>
      <InkSheets inks={inks} page={paper.tone} />
      <div data-ink-layer="" className="pointer-events-none absolute left-0 top-0 z-20">
        {marks.map((m) => (
          <div key={`badge-${m.id}`} className={`absolute flex ${COUNTER_SCALE}`} style={{ left: m.x, top: m.y }}>
            <MarkBadge mark={m} n={numbers.get(m.id)} onOpen={() => onOpenNote(m.id)} />
          </div>
        ))}
        {noted.length > 0 && (
          <NoteColumns marks={noted} openId={open?.id} stage={stage}>
            {(m) =>
              m.id === open?.id ? (
                <MarkNote key={m.id} mark={m} n={numbers.get(m.id)} onClose={onCloseNote} />
              ) : (
                <MarkNotePreview mark={m} onOpen={() => onOpenNote(m.id)} />
              )
            }
          </NoteColumns>
        )}
      </div>
    </>
  )
}

const INTENT_LABEL = { fix: 'ink.intentFix', keep: 'ink.intentKeep', idea: 'ink.intentIdea' } as const
const INTENT_DOT: Record<MarkIntent, string> = { fix: 'bg-fix', keep: 'bg-keep', idea: 'bg-idea' }

/** What a badge has in it: the number of a review's mark on the colour of its
 *  intent, or the letters of who drew, on their colour. */
function useBadge(mark: MarkComment, n: number | undefined) {
  const t = useT()
  const who = useWhoWrote()(mark)
  if (isReviewMark(mark) && mark.ink.color && n !== undefined) {
    return {
      text: String(n),
      label: t('ink.markBadge', { n, intent: t(INTENT_LABEL[mark.intent]) }),
      ink: 'text-on-review',
      fill: MARK_FILL[mark.ink.color],
      edge: '',
    }
  }
  return {
    text: faceLetters(mark.from, who),
    label: t('ink.drawingBy', { name: mark.from }),
    ink: 'text-on-mark',
    fill: WHO_COLOR[who],
    edge: '0 0 0 1px var(--on-mark), ',
  }
}

function MarkBadge({ mark, n, onOpen }: { mark: MarkComment; n: number | undefined; onOpen: () => void }) {
  const badge = useBadge(mark, n)
  return (
    <Pressable
      data-ink-ui=""
      data-ink-badge={mark.id}
      layout="inline"
      focus="none"
      aria-label={badge.label}
      onClick={onOpen}
      className={cn(
        'pointer-events-auto -translate-x-3/4 -translate-y-3/4 justify-center rounded-tick text-caption font-medium',
        badge.ink,
        FOCUS_OUTLINE,
      )}
      style={{
        backgroundColor: badge.fill,
        boxShadow: `${badge.edge}0 0 0 3px var(--ground)`,
        minWidth: 22,
        height: 22,
        padding: '0 6px',
      }}
    >
      {badge.text}
    </Pressable>
  )
}

/** A note beside its frame: who wrote it and when, the words, and the intent of a
 *  review's mark. */
function MarkNotePreview({ mark, onOpen }: { mark: MarkComment; onOpen: () => void }) {
  const t = useT()
  const who = useWhoWrote()(mark)
  const drawnAt = isReviewMark(mark) ? `${mark.from} · ${timeAgo(mark.at)}` : timeAgo(mark.at)
  return (
    <Pressable
      data-ink-ui=""
      data-mark-note-preview={mark.id}
      layout="inline"
      focus="none"
      onClick={onOpen}
      className={cn(
        'pointer-events-auto flex w-full glass flex-col items-stretch gap-1 rounded-menu px-3 py-2.5 text-left',
        FOCUS_OUTLINE,
      )}
    >
      <span className="flex items-center gap-[7px] text-label">
        {isReviewMark(mark) ? (
          <>
            <span className={cn('size-1.5 shrink-0 rounded-full', INTENT_DOT[mark.intent])} aria-hidden />
            <span className="font-medium text-ink">{t(INTENT_LABEL[mark.intent])}</span>
          </>
        ) : (
          <>
            <RowMark who={who} />
            <span className="min-w-0 truncate font-medium text-ink">{mark.from}</span>
          </>
        )}
        <span className="ml-auto shrink-0 truncate text-caption text-ink-3" title={drawnAt}>
          <span className="sr-only">{drawnAt}</span>
          <span data-mark-note-meta="" aria-hidden>
            {isReviewMark(mark) && `${mark.from.trim().split(/\s+/)[0]} · `}
            {timeShort(mark.at)}
          </span>
        </span>
      </span>
      <span className="line-clamp-3 text-copy text-ink-2">
        <MentionText text={mark.text} />
      </span>
    </Pressable>
  )
}

/** The note of a drawing: its words, which its author may write, change or delete
 *  until somebody answers or an agent takes it. */
function MarkNote({ mark, n, onClose }: { mark: MarkComment; n: number | undefined; onClose: () => void }) {
  const t = useT()
  const comments = useStore((s) => s.comments)
  const review = useStore((s) => s.reviews.find((r) => r.id === mark.reviewId)?.status)
  const { data: session } = authClient.useSession()
  const lock = drawingLock(mark, comments, review, session?.user.id)
  const [note, setNote] = useState(() => unsavedWords(mark.id) ?? mark.text)
  const typed = note.trim() !== mark.text.trim()
  const [refused, setRefused] = useState<string | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const fieldRef = useRef<HTMLTextAreaElement>(null)
  const mentions = useMentionPicker({ value: note, onChange: setNote, fieldRef })
  const badge = useBadge(mark, n)

  /* what is typed and not saved leaves with the note, however it closes */
  const leaving = useRef<(() => void) | null>(null)
  /* from the press on the bin: the room may take the note away before the answer */
  const deleting = useRef(false)
  useEffect(() => {
    leaving.current = typed
      ? () =>
          void saveWords(mark.id, note, mentions.picked(note)).catch((err: unknown) => {
            if (isResidentLimit(err)) useStore.getState().setLimitWall(true)
            useStore.getState().pushNotice(t('ink.wordsWait', { reason: refusalWords(err) }))
          })
      : null
  })
  useEffect(() => {
    const leave = () => {
      if (deleting.current) return
      leaving.current?.()
      leaving.current = null
    }
    window.addEventListener('pagehide', leave)
    return () => {
      window.removeEventListener('pagehide', leave)
      leave()
    }
  }, [])

  function saveAndClose() {
    if (!typed) return onClose()
    setRefused(null)
    saveWords(mark.id, note, mentions.picked(note)).then(
      () => {
        leaving.current = null
        onClose()
      },
      (err: unknown) => {
        if (isResidentLimit(err)) useStore.getState().setLimitWall(true)
        setRefused(refusalWords(err))
      },
    )
  }

  /* a press anywhere else closes the note */
  useEffect(() => {
    function onPress(e: PointerEvent) {
      if (!root.current?.contains(e.target as Node)) onClose()
    }
    window.addEventListener('pointerdown', onPress, true)
    return () => window.removeEventListener('pointerdown', onPress, true)
  }, [onClose])

  function remove() {
    setRefused(null)
    deleting.current = true
    api.deleteDrawing(mark.id).then(
      () => {
        leaving.current = null
        forgetWords(mark.id)
        useStore.getState().removeComment(mark.id)
        onClose()
      },
      (err: unknown) => {
        deleting.current = false
        if (root.current) return setRefused(refusalWords(err))
        /* the note closed meanwhile: its words leave now, if the drawing is still there */
        if (useStore.getState().comments.some((c) => c.id === mark.id)) leaving.current?.()
        leaving.current = null
      },
    )
  }

  /* somebody may answer while it is being written: the field stays, with what was typed */
  const writable = !lock || (typed && lock !== 'author')
  return (
    <div
      ref={root}
      data-ink-ui=""
      data-mark-note-open={mark.id}
      className="glass pointer-events-auto flex flex-col gap-2 rounded-menu p-2.5"
      style={{ boxShadow: `0 0 0 1.5px ${badge.fill}, var(--drop-menu)` }}
    >
      <div className="flex items-center gap-2 text-label font-medium text-ink">
        <span
          aria-hidden
          className={cn(
            'inline-flex h-5 min-w-5 flex-none items-center justify-center rounded-tick px-1.5 text-caption font-medium',
            badge.ink,
          )}
          style={{ backgroundColor: badge.fill, boxShadow: badge.edge.replace(', ', '') || undefined }}
        >
          {badge.text}
        </span>
        <span className="min-w-0 truncate">
          {isReviewMark(mark) && n !== undefined ? t('ink.markLabel', { n }) : mark.from}
        </span>
        {isReviewMark(mark) && (
          <span className="flex-none text-caption text-ink-3">{t(INTENT_LABEL[mark.intent])}</span>
        )}
        <IconButton
          size="sm"
          className="ml-auto"
          aria-label={t('stage.copyCommentLink')}
          title={t('stage.copyCommentLink')}
          onClick={() => void copyCommentLink(mark)}
        >
          <LinkIcon size="rail" />
        </IconButton>
        {!lock && (
          <IconButton size="sm" variant="danger" aria-label={t('ink.delete')} onClick={remove}>
            <TrashIcon />
          </IconButton>
        )}
      </div>
      {writable ? (
        <>
          <div className="relative">
            <Textarea
              ref={fieldRef}
              autoFocus
              rows={2}
              aria-label={t('ink.noteLabel')}
              placeholder={t('ink.notePlaceholder')}
              value={note}
              onChange={(e) => {
                setNote(e.target.value)
                mentions.onCaret(e)
              }}
              {...mentions.fieldProps}
              onKeyDown={(e) => {
                if (mentions.onKeyDown(e)) return
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  saveAndClose()
                } else if (e.key === 'Escape') {
                  e.preventDefault()
                  e.stopPropagation()
                  onClose()
                }
              }}
            />
            {mentions.list}
          </div>
          <div className="flex items-center justify-between gap-2">
            <span role="alert" className="text-caption text-danger">
              {refused}
            </span>
            <Button size="sm" onClick={saveAndClose}>
              {t('ink.noteSave')}
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className="m-0 whitespace-pre-wrap text-body text-ink-2">
            {mark.text ? <MentionText text={mark.text} /> : t('ink.noNote')}
          </p>
          {(lock === 'answered' || lock === 'agent') && (
            <p className="m-0 text-caption text-ink-3">{t(`ink.${lock === 'agent' ? 'lockAgent' : 'lockAnswered'}`)}</p>
          )}
        </>
      )}
    </div>
  )
}
