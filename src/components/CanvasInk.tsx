import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react'
import type { CommentPlace } from '../../shared/commentPlace'
import {
  GROUP_WINDOW_MS,
  arrowHeadPathData,
  boxOf,
  inkPathData,
  joinsMark,
  padBox,
  unionBox,
  type InkGround,
  type InkPoint,
  type InkStroke,
} from '../../shared/reviewInk'
import { shownComments } from '../lib/comments'
import { drawingOf, lightStroke, penPage, samePage, type PenPage } from '../lib/drawings'
import { gesture } from '../lib/gesture'
import { penGround } from '../lib/inkGround'
import { keepDrawing, placeOfKept, redraw, sendKept, useKept, type Kept } from '../lib/keptComments'
import { closeWindow, mayWrite, openWindow, stopJoining, useMarkWindow, useShownWindow } from '../lib/markWindow'
import { closeThread, openThread, useOpenThread } from '../lib/openThread'
import { usePaper } from '../lib/paper'
import { placeOf } from '../lib/pinPlaces'
import { usePointed } from '../lib/pointedComment'
import { WHO_COLOR, useWhoWrote } from '../lib/presence'
import { useStore } from '../lib/store'
import type { ResolvedTheme } from '../lib/theme'
import { resolvePointerAction } from '../lib/tools'
import { cn } from '../lib/utils'

/**
 * Ink on the stage: the Mark tool draws strokes in world space above the frames.
 * The strokes drawn close in time and space are one comment. Its window opens as
 * the pen is lifted (MarkWindow.tsx), and it is saved as soon as the pen rests or
 * its person does anything else (src/lib/keptComments.ts). Ink never writes a
 * frame's HTML.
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
  const group = useRef<Kept | null>(null)
  const [live, setLive] = useState<InkStroke | null>(null)
  const pen = useRef<Pen | null>(null)
  const timer = useRef<number | null>(null)
  const [ground] = useState(penGround)
  const stopTimer = useCallback(() => {
    if (timer.current !== null) window.clearTimeout(timer.current)
    timer.current = null
  }, [])

  /** No other stroke joins what was drawn: it is saved. Its window stays. */
  const commit = useCallback(() => {
    stopTimer()
    const done = group.current
    if (!done) return
    group.current = null
    stopJoining()
    done.queue.release()
  }, [stopTimer])

  const rest = useCallback(() => {
    stopTimer()
    if (group.current) timer.current = window.setTimeout(commit, GROUP_WINDOW_MS)
  }, [commit, stopTimer])

  useEffect(() => {
    /* anything else one does ends the stroke, on the page it was drawn on, and saves */
    const leave = () => {
      pen.current?.lift()
      commit()
    }
    const unsub = useStore.subscribe((s, prev) => {
      if (s.tool === prev.tool && s.activePageId === prev.activePageId && s.canvas?.id === prev.canvas?.id) return
      leave()
    })
    /* a press beside the page: the bar, a menu, the head, a window. The pen may start on a pin */
    function onPress(e: PointerEvent) {
      const target = e.target as Element
      if (!stage.current?.contains(target) || isWindow(target)) commit()
    }
    function onPageHide() {
      leave()
      sendKept()
    }
    function onKey(e: KeyboardEvent) {
      if (useStore.getState().tool !== 'mark' || e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key !== 'Escape' || !pen.current) return
      /* the stroke under the pen goes, also while the field has the keyboard, and the
         ones already lifted stay; the next Esc closes their window */
      e.preventDefault()
      e.stopImmediatePropagation()
      pen.current.drop()
      commit()
    }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('pointerdown', onPress, true)
    window.addEventListener('pagehide', onPageHide)
    return () => {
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
    /* once its window is closed, or its comment in the bin, a drawing takes no other stroke */
    const kept = group.current === useMarkWindow.getState().open ? group.current : null
    const open = kept?.drawing
    const joins =
      !!open &&
      samePage(open.page, page) &&
      joinsMark({ strokes: open.strokes.length, bbox: open.bbox, endedAt: open.endedAt }, { bbox, startedAt }, zoom)
    if (group.current && !joins) commit()
    const next =
      kept && open && joins
        ? drawingOf({ page, strokes: [...open.strokes, stroke], bbox: unionBox([open.bbox, bbox]), zoom }, open)
        : drawingOf({ page, strokes: [stroke], bbox, zoom }, null)
    const drawn = kept && joins ? kept : keepDrawing(next)
    if (drawn === kept) redraw(kept, next)
    else openWindow(drawn, { joining: true })
    group.current = drawn
    /* what it lies on, and the name of what is under it, are known a moment later */
    void next.read.then(() => {
      if (drawn.drawing === next) redraw(drawn, next)
    })
  }

  function onPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    if (useStore.getState().tool === 'mark' && !pen.current) void ground.hover(toWorld(e.clientX, e.clientY))
  }

  function onPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    const s = useStore.getState()
    if (s.tool !== 'mark') return
    const target = e.target as Element
    if (isWindow(target) || target.closest('[data-ruler]')) return
    const pin = target.closest<HTMLElement>('[data-comment-pin]')?.dataset.commentPin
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
    /* words that are not saved come first */
    if (!mayWrite()) return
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
      /* a tap is not ink: it is a press elsewhere, which closes the window, or a click on a pin */
      if (Math.max(box.width, box.height) * zoom < 4) {
        commit()
        closeWindow()
        if (pin) togglePin(pin)
        return
      }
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

  return { layer: <InkLayer live={live} />, onPointerDown, onPointerMove }
}

/** What stands over the page and is not a pin: the pen does not draw in it. */
const isWindow = (target: Element) => !!target.closest('[data-comment-ui]') && !target.closest('[data-comment-pin]')

function togglePin(id: string) {
  if (useOpenThread.getState().id === id) closeThread()
  else openThread(id)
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
 * strokes that cross stay one colour. The pins are over both.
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

/**
 * The ink one looks at: the stroke under the pen, and the drawing whose window or
 * thread is open, or whose pin or row one points at. At any other time the page shows
 * the designs and the pins alone, with the pen on too.
 */
function InkLayer({ live }: { live: InkStroke | null }) {
  const canvas = useStore((s) => s.canvas)
  const pageId = useStore((s) => (s.canvas ? (s.activePageId ?? s.canvas.pages?.[0]?.id) : undefined))
  const shown = useStore(shownComments)
  const written = useShownWindow()
  /* its strokes change under the pen */
  useKept((s) => s.list)
  const openId = useOpenThread((s) => s.id)
  const { hovered, focused } = usePointed()
  const whoOf = useWhoWrote()
  const paper = usePaper()

  const inks: InkOf[] = []
  const add = (key: string, color: string, place: CommentPlace | null) => {
    if (place?.strokes && !place.hidden && place.pageId === pageId) inks.push({ key, color, strokes: place.strokes })
  }
  const writtenId = written?.queue.view().id
  if (canvas) {
    const ids = new Set([openId, hovered, focused].filter((id) => id !== null && id !== writtenId))
    for (const c of ids.size ? shown : [])
      if (c.ink && ids.has(c.id)) add(c.id, WHO_COLOR[whoOf(c)], placeOf(canvas, c))
  }
  if (written && !written.queue.view().gone) add(writtenId!, WHO_COLOR.you, placeOfKept(written))
  if (live) inks.push({ key: 'live', color: WHO_COLOR.you, strokes: [live] })
  return <InkSheets inks={inks} page={paper.tone} />
}
