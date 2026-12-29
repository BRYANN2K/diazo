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
  type InkBox,
  type InkGround,
  type InkPoint,
  type InkStroke,
} from '../../shared/reviewInk'
import { addThingAt, commentToAddTo, isWindow, nameUnder, OWN_PRESS } from '../lib/addThing'
import { placeOfClick } from '../lib/commentMove'
import { useAgentWork } from '../lib/agentWork'
import { shownComments } from '../lib/comments'
import { IS_MAC } from '../lib/actions/chords'
import { drawingOf, lightStroke, penPage, samePage, type PenPage } from '../lib/drawings'
import { gesture } from '../lib/gesture'
import { penGround } from '../lib/inkGround'
import { HEAD_SIZE, INK_PX } from '../lib/inkShape'
import { isSketchOpen, sketchToJoin } from '../lib/joinSketch'
import { hasFrameWindow } from '../lib/frameBridge'
import { askAwake } from '../lib/frameWake'
import {
  drawOn,
  keepClick,
  keepDrawing,
  placeOfKept,
  placeOnceAwake,
  redraw,
  sendKept,
  useKept,
  type Kept,
} from '../lib/keptComments'
import {
  closeWindow,
  joinAgain,
  mayWrite,
  openWindow,
  stopJoining,
  useMarkWindow,
  useShownWindow,
} from '../lib/markWindow'
import { closeThread, openThread, useOpenThread } from '../lib/openThread'
import { usePaper } from '../lib/paper'
import { placeOf } from '../lib/pinPlaces'
import { meantPin } from '../lib/pinTouch'
import { usePageShown } from '../lib/pageShown'
import { usePointed } from '../lib/pointedComment'
import { WHO_COLOR, useWhoWrote } from '../lib/presence'
import { useStore } from '../lib/store'
import type { ResolvedTheme } from '../lib/theme'
import { markPress, resolvePointerAction } from '../lib/tools'
import { cn } from '../lib/utils'

/**
 * The Mark tool, over the frames and the page. A press that stays still is a click: a
 * comment on what is there, which picks nothing. One that moves draws ink in world space
 * (`markPress` tells the two apart). The strokes drawn close in time and space are one
 * comment. Its window opens as the pen is lifted (MarkWindow.tsx). A drawing is saved as
 * soon as the pen rests or its person does anything else, a click with its first word
 * (src/lib/keptComments.ts). Neither writes a frame's HTML.
 */

const INK_SCALE = 'max(1, calc(1 / var(--zoom, 1)))'
const INK_WIDTH = `calc(${INK_PX}px * ${INK_SCALE})`

/* what the frame says of the point where the pen went down counts this long; a
   stroke that is already long keeps the look it has until the pen lifts */
const GROUND_WAIT_MS = 100

/** The press of the pen: lifted, it is what it was; dropped, it never was. */
interface Pen {
  lift: () => void
  drop: () => void
}

export function useMarkTool(stage: RefObject<HTMLDivElement | null>) {
  /* the strokes that one more may still join */
  const group = useRef<Kept | null>(null)
  const [live, setLive] = useState<InkStroke | null>(null)
  /* the last comment left since the tool was taken */
  const [last, setLast] = useState<Kept | null>(null)
  /* the server has it all: what is only in this browser says so on its own pin and window */
  const isSaved = useKept((s) =>
    s.list.some((one) => one.kept === last && one.exists && !one.gone && !one.late && !one.failure),
  )
  /* one more for each press: what a frame says of an older click comes too late */
  const presses = useRef(0)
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
      presses.current++
      commit()
    }
    const unsub = useStore.subscribe((s, prev) => {
      if (s.tool === prev.tool && s.activePageId === prev.activePageId && s.canvas?.id === prev.canvas?.id) return
      leave()
      if (s.tool !== prev.tool) setLast(null)
    })
    /* a press beside the page: the bar, a menu, the head, a window. The pen may start on a pin */
    function onPress(e: PointerEvent) {
      /* a second finger, wherever it lands: two move the page, and the first one meant nothing */
      if (e.pointerType === 'touch' && !e.isPrimary && pen.current) {
        pen.current.drop()
        rest()
      }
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
  }, [commit, rest, stage])

  function toWorld(clientX: number, clientY: number): InkPoint {
    const rect = stage.current!.getBoundingClientRect()
    const vp = useStore.getState().viewport
    return { x: (clientX - rect.left - vp.x) / vp.zoom, y: (clientY - rect.top - vp.y) / vp.zoom }
  }

  /** The drawing that a stroke joins, if there is one. A sketch takes what starts in its box
   *  or near it, for as long as its window is open, and nothing else. */
  function joined(start: InkPoint, bbox: InkBox, startedAt: number, page: PenPage, zoom: number) {
    if (isSketchOpen()) return sketchToJoin(start, startedAt, page, zoom)
    const kept = group.current
    const open = kept?.drawing
    /* once its window is closed, or its comment in the bin, a drawing takes no other stroke */
    if (!open || kept !== useMarkWindow.getState().open || !samePage(open.page, page)) return null
    const mark = { strokes: open.strokes.length, bbox: open.bbox, endedAt: open.endedAt }
    return joinsMark(mark, { bbox, startedAt }, zoom) ? { kept, open, sketch: null } : null
  }

  /** One more stroke: it joins the ones before it, or starts another comment. */
  function addStroke(stroke: InkStroke, startedAt: number, page: PenPage, zoom: number) {
    const bbox = boxOf(stroke.points)
    const before = joined(stroke.points[0]!, bbox, startedAt, page, zoom)
    if (group.current && !before) commit()
    const next = before
      ? drawingOf(
          { page, strokes: [...before.open.strokes, stroke], bbox: unionBox([before.open.bbox, bbox]), zoom },
          before.open,
        )
      : drawingOf({ page, strokes: [stroke], bbox, zoom }, null)
    const drawn = before?.kept ?? keepDrawing(next)
    if (before?.sketch) {
      drawOn(drawn, next)
      joinAgain()
    } else if (before) redraw(drawn, next)
    else openWindow(drawn, { joining: true })
    group.current = drawn
    setLast(drawn)
    /* what it lies on, and the name of what is under it, are known a moment later */
    void next.read.then(() => {
      if (drawn.drawing === next) redraw(drawn, next)
    })
  }

  /** A comment on what is under the point, or on the frame whose name was clicked. Its
   *  window opens once the frame has said what is there; on a picture it opens at once,
   *  and the frame is woken to say it. */
  async function click(at: InkPoint, { canvasId, pageId }: PenPage, named: string | undefined) {
    const press = presses.current
    const { canvas } = useStore.getState()
    if (canvas?.id !== canvasId) return
    const place = await placeOfClick(canvas, pageId, at, named)
    if (press !== presses.current || !mayWrite()) return
    /* its frame was deleted meanwhile: what one clicked is not there any more */
    if (place.frameId && !useStore.getState().canvas?.frames.some((f) => f.id === place.frameId)) return
    const kept = keepClick(canvasId, place)
    openWindow(kept)
    setLast(kept)
    const { frameId } = place
    if (frameId && named === undefined && !hasFrameWindow(frameId))
      placeOnceAwake(
        kept,
        askAwake(frameId, () => placeOfClick(canvas, pageId, at)),
      )
  }

  function onPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    if (useStore.getState().tool === 'mark' && !pen.current) void ground.hover(toWorld(e.clientX, e.clientY))
  }

  function onPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    const s = useStore.getState()
    if (s.tool !== 'mark') return
    const target = e.target as Element
    if (isWindow(target) || target.closest(OWN_PRESS)) return
    const pressedPin = target.closest<HTMLElement>('[data-comment-pin]')
    const pin = pressedPin && meantPin(pressedPin, e.clientX, e.clientY).dataset.commentPin
    const named = nameUnder(target)
    /* a second finger does nothing here, and starts no long press */
    if (!e.isPrimary || gesture.pinching) {
      if (e.pointerType !== 'touch') return
      e.preventDefault()
      return e.stopPropagation()
    }
    /* ⌃ and a click is a right click on a Mac */
    if (IS_MAC && e.ctrlKey) return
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
    const startedAt = Date.now()
    const start = toWorld(e.clientX, e.clientY)
    const joining = joined(start, boxOf([start]), startedAt, pressed, s.viewport.zoom)
    /* words that are not saved come first, but for one more stroke of their own sketch */
    if (!joining?.sketch && !mayWrite()) return
    /* asked now: the window is still open, and Shift may be let go before the button */
    const adding = commentToAddTo(e.nativeEvent)
    stopTimer()
    presses.current++
    /* the press that is not for the sketch closes its window, as any press beside a window does */
    if (!joining && !pin && isSketchOpen()) closeWindow()
    const from = { x: e.clientX, y: e.clientY }
    const points: InkPoint[] = [start]
    /* the farthest it went, in px of the screen */
    let reach = 0
    const goes = (to: PointerEvent) => {
      reach = Math.max(reach, Math.hypot(to.clientX - from.x, to.clientY - from.y))
    }
    let under = ground.at(start)
    /* with Shift a press that stays still is a thing, also beside ink that takes a dot */
    const joins = !adding && !!joining
    const was = () => markPress({ reach, pointerType: e.pointerType, joins, sketch: joining?.sketch })
    const drawn = (): InkStroke => ({ kind: 'pen', points: [...points], ground: under })
    /* a click leaves no ink, so there is none before it is a stroke */
    const show = () => {
      const press = was()
      const isClick = press === 'click' || press === 'nothing'
      /* a stroke is another comment, unless it joins the ink */
      if (!isClick && adding && !useMarkWindow.getState().joining) closeWindow()
      setLive(isClick ? null : drawn())
    }
    show()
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
      const press = was()
      /* a pin has its own click, also beside ink that takes a dot */
      if (press !== 'stroke' && pin && !adding) {
        commit()
        closeWindow()
        togglePin(pin)
        return
      }
      if (press === 'nothing') return
      if (press === 'click') {
        commit()
        if (adding) {
          void addThingAt(adding, start, named)
          return
        }
        /* the window lets the pen through while a stroke may join, and is no page to click on */
        if (isInWindow(from)) return
        closeWindow()
        void click(start, pressed!, named)
        return
      }
      const { zoom } = useStore.getState().viewport
      /* a dot is one point, wherever the hand shook */
      const light = press === 'dot' ? [start] : lightStroke(points, 0.8 / zoom)
      /* the frames as they are now, unless another page is already there */
      const now = penPage()
      addStroke({ ...drawn(), points: light }, startedAt, now && samePage(now, pressed!) ? now : pressed!, zoom)
    }
    /** Two fingers move the page: what the first one did was not meant. */
    function giveUp() {
      drop()
      commit()
    }
    function move(ev: PointerEvent) {
      if (ev.pointerId !== pointerId) return
      if (gesture.pinching) return giveUp()
      const zoom = useStore.getState().viewport.zoom
      for (const sample of ev.getCoalescedEvents?.() ?? [ev]) {
        goes(sample)
        const at = toWorld(sample.clientX, sample.clientY)
        const last = points[points.length - 1]!
        if (Math.hypot(at.x - last.x, at.y - last.y) * zoom >= 1.5) points.push(at)
      }
      show()
    }
    function up(ev: PointerEvent) {
      if (ev.pointerId !== pointerId) return
      if (gesture.pinching) return giveUp()
      goes(ev)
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
      show()
    })
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancelled)
  }

  return { layer: <InkLayer live={live} />, isSaved, onPointerDown, onPointerMove }
}

function isInWindow({ x, y }: InkPoint) {
  const box = document.querySelector('[data-mark-window]')?.getBoundingClientRect()
  return !!box && x >= box.left && x <= box.right && y >= box.top && y <= box.bottom
}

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
 * thread is open, or whose pin or row one points at. Also the one an agent is on, for
 * everybody and as long as it is, unless the pins are hidden. At any other time the page
 * shows the designs and the pins alone, with the pen on too.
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
  /* the comment whose page from before is shown */
  const lookedAt = usePageShown((s) => s.shown?.commentId ?? null)
  const work = useAgentWork()
  const isWorkShown = useStore((s) => s.viewOptions.comments || s.tool === 'mark')
  const whoOf = useWhoWrote()
  const paper = usePaper()

  const inks: InkOf[] = []
  const add = (key: string, color: string, place: CommentPlace | null) => {
    if (place?.strokes && !place.hidden && place.pageId === pageId) inks.push({ key, color, strokes: place.strokes })
  }
  const writtenId = written?.queue.view().id
  if (canvas) {
    const inHand = isWorkShown ? [...work].flatMap(([id, { is }]) => (is === 'on' ? [id] : [])) : []
    const ids = new Set([openId, hovered, focused, lookedAt, ...inHand].filter((id) => id !== null && id !== writtenId))
    for (const c of ids.size ? shown : [])
      if (c.ink && ids.has(c.id)) add(c.id, WHO_COLOR[whoOf(c)], placeOf(canvas, c))
  }
  if (written && !written.queue.view().gone) add(writtenId!, WHO_COLOR.you, placeOfKept(written))
  if (live) inks.push({ key: 'live', color: WHO_COLOR.you, strokes: [live] })
  return <InkSheets inks={inks} page={paper.tone} />
}
