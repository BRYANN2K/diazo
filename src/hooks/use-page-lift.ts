import { useEffect, useRef } from 'react'
import { useStore } from '../lib/store'
import type { WorldBox } from '../lib/viewFit'

/* the room left between what one drew and the head, or the foot */
const AIR = 8
/* a thread that the list opened comes while the view is still on its way to it */
const ON_THE_WAY_MS = 1_200
const SETTLE_MS = 80

export interface Lift {
  /** 'none' lets the page go back, 'wait' leaves it as it is; else it changes with what
   *  is to be seen and with the room, and never with a pan of the view */
  key: string
  /** what one is writing about or reading, in the px of the stage; and the room for it */
  measure: () => { thing: WorldBox; top: number; bottom: number } | null
}

/**
 * The page goes up by what is missing for the foot of a phone not to cover what it is
 * about, and comes back down by as much. When that is taller than the room, its top and
 * its pin are seen. The zoom never changes, and nothing moves under a finger.
 */
export function usePageLift({ key, measure }: Lift): void {
  const lifted = useRef(0)
  const fingers = useRef(0)
  const followUntil = useRef(0)
  const timer = useRef<number | undefined>(undefined)
  const latest = useRef({ key, measure })
  useEffect(() => {
    latest.current = { key, measure }
  })
  const later = useRef<() => void>(() => {})

  useEffect(() => {
    function apply() {
      const { key, measure } = latest.current
      if (fingers.current > 0 || key === 'wait') return
      const at = key === 'none' ? null : measure()
      if (key !== 'none' && !at) return
      let want = 0
      if (at) {
        /* where it would be with the page where it was */
        const top = at.thing.y + lifted.current
        const over = top + at.thing.height - (at.bottom - AIR)
        want = Math.round(Math.max(0, Math.min(over, top - (at.top + AIR))))
      }
      const by = want - lifted.current
      if (!by) return
      lifted.current = want
      const { viewport, setViewport } = useStore.getState()
      setViewport({ ...viewport, y: viewport.y - by })
    }
    const soon = () => {
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(apply, SETTLE_MS)
    }
    later.current = soon
    const touched = (e: TouchEvent) => {
      const before = fingers.current
      fingers.current = e.touches.length
      /* what waited for the finger to lift */
      if (before > 0 && fingers.current === 0 && Date.now() < followUntil.current) soon()
    }
    const events = ['touchstart', 'touchend', 'touchcancel'] as const
    for (const type of events) document.addEventListener(type, touched, { capture: true, passive: true })
    const unsub = useStore.subscribe((s, prev) => {
      /* another page has a view of its own */
      if (s.activePageId !== prev.activePageId) lifted.current = 0
      else if (s.viewport !== prev.viewport && Date.now() < followUntil.current) soon()
    })
    return () => {
      for (const type of events) document.removeEventListener(type, touched, { capture: true })
      unsub()
      window.clearTimeout(timer.current)
    }
  }, [])

  useEffect(() => {
    if (key === 'wait') return
    followUntil.current = Date.now() + ON_THE_WAY_MS
    later.current()
  }, [key])
}
