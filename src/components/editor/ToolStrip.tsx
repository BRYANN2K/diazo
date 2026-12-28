import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, type ReactNode, type RefObject } from 'react'
import { nearest, stopWithTool, toolRow, toolStops, toolsWidth } from '../../lib/barTools'
import { useReducedMotion } from '../../lib/motion'
import { useStore } from '../../lib/store'
import type { Tool } from '../../lib/tools'
import { cn } from '@/lib/utils'
import { ToolbarHighlight } from '../ui/toolbar'
import { BarSeparator } from './barParts'

/** A wheel that turns this far goes to the next stop. */
const WHEEL_STEP = 38
/** After this long without the wheel, it starts again from where the tools are. */
const WHEEL_REST_MS = 250

/**
 * The tools of the bar on a computer, in groups with a thin line between them. Where
 * the room is too small they scroll sideways, with a tool cut in half at the edge.
 * They stop at the places of `toolStops`: the browser holds a finger and a trackpad to
 * them, a wheel goes from one to the next. The tool in use is brought whole in view
 * when it changes and when the room does, and so is the one that has the keyboard.
 */
export function ToolStrip({
  groups,
  drawTool,
  modes,
  room,
  scrolledRef,
  barRef,
  className,
}: {
  groups: readonly (readonly Tool[])[]
  drawTool: (id: Tool) => ReactNode
  /** switches that stand after the tools, in their last group: the fill that slides
   *  behind the tool in use never goes to them */
  modes: readonly ReactNode[]
  /** the widest it can be */
  room: number
  /** how far it is scrolled, kept by whoever outlives it */
  scrolledRef: RefObject<number>
  /** what the wheel turns over: the whole bar */
  barRef: RefObject<HTMLElement | null>
  className?: string
}) {
  const tool = useStore((s) => s.tool)
  const still = useReducedMotion()
  const boxRef = useRef<HTMLDivElement>(null)
  const tools = groups.flat()
  const inUse = tools.indexOf(tool)
  const counts = groups.map((group, i) => group.length + (i === groups.length - 1 ? modes.length : 0)).join()
  const row = useMemo(() => toolRow(counts.split(',').map(Number)), [counts])
  const width = toolsWidth(row, room)
  const stops = useMemo(() => toolStops(row, width), [row, width])
  const cut = stops.length > 1

  const bring = (at: number) => {
    const el = boxRef.current
    if (el && cut) el.scrollLeft = stopWithTool(row, width, at, el.scrollLeft)
  }
  const placeOf = (target: EventTarget) => {
    const button = target instanceof Element ? target.closest('button') : null
    return button && boxRef.current ? [...boxRef.current.querySelectorAll('button')].indexOf(button) : -1
  }

  /* from where it was, also when it comes back from the bar of a phone */
  useLayoutEffect(() => {
    const el = boxRef.current
    if (el) el.scrollLeft = cut ? stopWithTool(row, width, inUse, scrolledRef.current) : 0
  }, [inUse, row, width, cut, scrolledRef])

  /* a mouse with one wheel; what goes sideways is the browser's */
  useEffect(() => {
    const el = boxRef.current
    const bar = barRef.current
    if (!el || !bar || !cut) return
    let turned = 0
    let last = -Infinity
    let goal = 0
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return
      e.preventDefault()
      if (e.timeStamp - last > WHEEL_REST_MS) {
        turned = 0
        goal = el.scrollLeft
      }
      last = e.timeStamp
      turned += e.deltaMode === WheelEvent.DOM_DELTA_LINE ? e.deltaY * 16 : e.deltaY
      const steps = Math.trunc(turned / WHEEL_STEP)
      if (!steps) return
      turned -= steps * WHEEL_STEP
      const at = stops.indexOf(nearest(stops, goal)) + steps
      goal = stops[Math.max(0, Math.min(stops.length - 1, at))]!
      el.scrollTo({ left: goal, behavior: still ? 'instant' : 'smooth' })
    }
    bar.addEventListener('wheel', onWheel, { passive: false })
    return () => bar.removeEventListener('wheel', onWheel)
  }, [cut, stops, still, barRef])

  return (
    <div
      ref={boxRef}
      data-bar-tools=""
      className={cn(
        'relative flex h-full flex-none snap-x snap-mandatory items-center gap-0.5 overflow-x-auto overflow-y-hidden overscroll-x-contain px-1 [scrollbar-width:none]',
        className,
      )}
      style={{ width }}
      onScroll={(e) => {
        scrolledRef.current = e.currentTarget.scrollLeft
      }}
      /* a press with the pointer moves nothing until it is a click */
      onFocus={(e) => e.target.matches(':focus-visible') && bring(placeOf(e.target))}
      onClick={(e) => bring(placeOf(e.target))}
    >
      <div className="relative flex flex-none items-center gap-0.5">
        <ToolbarHighlight activeKey={tool} className="rounded-control bg-fill-2" />
        {groups.map((group, i) => (
          <Fragment key={group.join()}>
            {i > 0 && <BarSeparator />}
            {group.map(drawTool)}
          </Fragment>
        ))}
      </div>
      {modes}
      {cut &&
        stops.map((stop) => (
          <span key={stop} aria-hidden className="absolute top-0 size-px snap-start" style={{ left: stop }} />
        ))}
    </div>
  )
}
