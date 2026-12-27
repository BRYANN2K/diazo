import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { EDGE, TOOL_LINE } from '../lib/editorShell'
import { useThings } from '../lib/pinPlaces'
import { stageRoom } from '../lib/stageRoom'
import { useStore } from '../lib/store'
import { hasToolLine } from '../lib/tools'
import type { Room, WorldBox } from '../lib/viewFit'
import { WINDOW_AIR, placeWindow, type Place } from '../lib/windowPlace'
import { STANDS_ABOVE, boxAboveBar } from './use-notice-lift'

/* what the list of names needs under the field */
const LIST_H = 250

/** What a window stands beside, in the px of the stage. */
export interface Beside {
  /** it is never covered: the ink with its pin, or a pin alone */
  thing: WorldBox
  /** points of the ink, for one that leaves no side free */
  ink?: readonly { x: number; y: number }[]
  /** what is never covered when nothing has room beside the whole thing */
  least?: WorldBox
}

/** Call `apply` now, and whenever the view, the frames, what is in them or the room change. */
export function followView(stage: RefObject<HTMLElement | null>, apply: () => void): () => void {
  apply()
  const stop = useStore.subscribe((s, prev) => {
    if (
      s.viewport !== prev.viewport ||
      s.canvas !== prev.canvas ||
      s.comments !== prev.comments ||
      s.tool !== prev.tool
    )
      apply()
  })
  const stopThings = useThings.subscribe(apply)
  const resize = new ResizeObserver(apply)
  if (stage.current) resize.observe(stage.current)
  /* a column opened, closed or dragged: the page writes what they cover there */
  const chrome = stage.current?.closest('[style*="--chrome-left"]')
  const columns = new MutationObserver(apply)
  if (chrome) columns.observe(chrome, { attributes: true, attributeFilter: ['style'] })
  return () => {
    stop()
    stopThings()
    resize.disconnect()
    columns.disconnect()
  }
}

const barDock = () => document.querySelector<HTMLElement>('[data-bar-dock]')

/** The room a window has: what the columns and the bar leave, and the line of the tool
 *  on the bar, which takes a second line between two columns. */
function windowRoom(stage: HTMLElement) {
  const room = stageRoom(stage)
  if (!hasToolLine(useStore.getState().tool)) return room
  const drawn = barDock()?.querySelector<HTMLElement>('[data-tool-line]')?.offsetHeight ?? 0
  return { ...room, height: Math.max(1, room.height - Math.max(TOOL_LINE, drawn + EDGE)) }
}

/** The top of the cards of the agents, or of what else stands above the bar, where a
 *  window at this place would go under it. In the px of the stage. */
function topOfWhatCovers(stage: HTMLElement, at: { left: number; top: number; width: number; height: number }) {
  const dock = barDock()
  if (!dock) return undefined
  const from = stage.getBoundingClientRect()
  const tops = [...dock.querySelectorAll<HTMLElement>(STANDS_ABOVE)].flatMap((el) => {
    const box = boxAboveBar(el, dock)
    const [left, right] = [innerWidth - box.left - from.left, innerWidth - box.right - from.left]
    const [top, bottom] = [innerHeight - box.top - from.top, innerHeight - box.bottom - from.top]
    const meets = at.left < right && at.left + at.width > left && at.top < bottom && at.top + at.height > top
    return meets ? [top] : []
  })
  return tops.length ? Math.min(...tops) : undefined
}

/** Keep a window beside its thing (windowPlace.ts), in the px of the screen: it is
 *  placed before it is painted, and follows the view. `beside` answers null while
 *  there is nothing to stand beside. `shape` changes when what it stands beside does. */
export function useWindowPlace(
  {
    stage,
    root,
    width,
    shape,
  }: {
    stage: RefObject<HTMLElement | null>
    root: RefObject<HTMLElement | null>
    /** the most it takes; a small room makes it narrower */
    width: number
    shape: unknown
  },
  beside: () => Beside | null,
) {
  const [place, setPlace] = useState<{ side: Place['side']; above: boolean } | null>(null)
  const side = useRef<Place['side'] | undefined>(undefined)
  const latest = useRef(beside)
  useLayoutEffect(() => {
    latest.current = beside
  })
  useLayoutEffect(() => {
    const el = root.current
    if (!el) return
    const apply = () => {
      const at = latest.current()
      if (!stage.current || !at) return
      let room = windowRoom(stage.current)
      const wide = Math.min(width, room.width - 2 * WINDOW_AIR)
      el.style.width = `${wide}px`
      const height = el.offsetHeight
      const put = (room: Room) => {
        const common = { room, width: wide, height, ...(side.current ? { before: side.current } : {}) }
        const next = placeWindow({ ...common, thing: at.thing, ink: at.ink ?? [] })
        return next.side === 'over' && at.least ? placeWindow({ ...common, thing: at.least }) : next
      }
      let next = put(room)
      const top = topOfWhatCovers(stage.current, { ...next, width: wide, height })
      if (top !== undefined && top - room.top >= height + 2 * WINDOW_AIR) {
        /* it goes over the cards, unless it would hide its own thing there */
        const higher = { ...room, height: top - room.top }
        const lifted = put(higher)
        if (lifted.side !== 'over') [next, room] = [lifted, higher]
      }
      side.current = next.side
      el.style.transform = `translate(${Math.round(next.left)}px, ${Math.round(next.top)}px)`
      const above = next.top + height + LIST_H > room.top + room.height && next.top - room.top > LIST_H / 2
      setPlace((p) => (p?.side === next.side && p.above === above ? p : { side: next.side, above }))
    }
    const stop = followView(stage, apply)
    const grows = new ResizeObserver(apply)
    grows.observe(el)
    /* a card comes or goes above the bar */
    const cards = new MutationObserver(apply)
    const dock = barDock()
    if (dock) cards.observe(dock, { subtree: true, childList: true })
    return () => {
      stop()
      grows.disconnect()
      cards.disconnect()
    }
  }, [shape, stage, root, width])
  return { side: place?.side, above: place?.above ?? false }
}
