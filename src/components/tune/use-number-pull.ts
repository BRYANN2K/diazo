import { useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { movedTo, standingAt, type NumberSlider } from '../../../shared/sliders'

/* A row that is pulled sideways. It is beside `useValueSlide`, which steps by 1, 10
   and 0.1 whatever the field, leaves the presses on a button to that button, and
   refuses one while the field has the focus: here the steps are the slider's, a pull
   may start on the number or on the tick, and the row has the focus from the press. */

const TRAVEL_PX = 3

/** The click that the browser makes of a release has been dealt with: call it on `pointerup`. There may be none, when what was pressed is
 *  gone, and the next one may be Enter on a button: a click of the keyboard, which has no `detail`, is let be. */
export function swallowClick() {
  const stop = (e: MouseEvent) => {
    if (e.detail === 0) return
    e.preventDefault()
    e.stopPropagation()
    over()
  }
  const over = () => window.removeEventListener('click', stop, true)
  window.addEventListener('click', stop, true)
  setTimeout(over, 0)
}

/** A press that was given back is still down: the click of its release is dealt with when it comes. A release that
 *  is lost, outside the window, is known by the next press, which is let be. */
function swallowReleaseOf(pointerId: number) {
  const end = (e: PointerEvent) => {
    if (e.pointerId !== pointerId) return
    window.removeEventListener('pointerdown', end, true)
    window.removeEventListener('pointerup', end, true)
    window.removeEventListener('pointercancel', end, true)
    if (e.type === 'pointerup') swallowClick()
  }
  window.addEventListener('pointerdown', end, true)
  window.addEventListener('pointerup', end, true)
  window.addEventListener('pointercancel', end, true)
}

export interface NumberPull {
  slider: NumberSlider
  /** the value the hand starts from */
  text: string
  /** several frames do not agree on it: once the hand has moved them, letting go there keeps it in all */
  isMixed: boolean
  /** what a press may not start: the row is off */
  isOff: boolean
  onPress: () => void
  /** a press that went nowhere, on this element */
  onClick: (hit: Element) => void
  onShow: (text: string) => void
  onKeep: (text: string) => void
  onGiveBack: () => void
}

export function useNumberPull(pull: NumberPull) {
  const [pulled, setPulled] = useState(false)
  const latest = useRef(pull)
  useLayoutEffect(() => {
    latest.current = pull
  })
  /* the row goes away under the hand: what it had is kept, or a notice says why not */
  const leave = useRef<(() => void) | null>(null)
  useLayoutEffect(() => () => leave.current?.(), [])

  function onPointerDown(event: ReactPointerEvent<HTMLElement>) {
    /* a finger scrolls the column, and its tap is a click */
    if (event.button !== 0 || !event.isPrimary || event.pointerType === 'touch' || leave.current) return
    const row = event.currentTarget
    const hit = event.target as Element
    /* React bubbles presses out of portals, and a number that is typed keeps the pointer for its text */
    if (!row.contains(hit) || hit.closest('input')) return
    event.preventDefault()
    if (latest.current.isOff) return
    latest.current.onPress()
    const { pointerId, clientX: startX } = event
    const { isMixed } = latest.current
    const { width } = row.getBoundingClientRect()
    /* null until the hand has gone far enough to be a pull */
    let from: string | null = null
    let last = ''
    /* where letting go changes nothing */
    let unchanged: string | null = null
    let value = 0
    let lastX = startX
    let cursor: HTMLStyleElement | null = null
    row.setPointerCapture(pointerId)

    function begin() {
      from = last = unchanged = latest.current.text
      value = standingAt(latest.current.slider, from)
      cursor = document.createElement('style')
      cursor.textContent = '* { cursor: ew-resize !important; user-select: none !important; }'
      document.head.append(cursor)
      setPulled(true)
    }
    function move(e: PointerEvent) {
      if (e.pointerId !== pointerId) return
      if (from === null && Math.abs(e.clientX - startX) < TRAVEL_PX) return
      if (from === null) begin()
      const { slider, onShow } = latest.current
      const { min, max } = slider
      const speed = e.altKey ? 0.1 : 1
      /* the whole line is the whole range. The value goes by each move of the hand, so a key that is
         pressed on the way never makes it jump */
      value = Math.min(max, Math.max(min, value + ((e.clientX - lastX) / width) * (max - min) * speed))
      lastX = e.clientX
      const next = movedTo(slider, from!, value, e.shiftKey ? 10 : 1)
      if (next === last) return
      last = next
      if (isMixed) unchanged = null
      onShow(next)
    }
    function dispose() {
      row.removeEventListener('pointermove', move)
      row.removeEventListener('pointerup', release)
      row.removeEventListener('pointercancel', release)
      row.removeEventListener('lostpointercapture', release)
      window.removeEventListener('blur', keep)
      window.removeEventListener('keydown', onKey, true)
      cursor?.remove()
      if (row.hasPointerCapture(pointerId)) row.releasePointerCapture(pointerId)
      leave.current = null
    }
    function keep() {
      dispose()
      setPulled(false)
      if (from === null) return
      if (last === unchanged) latest.current.onGiveBack()
      else latest.current.onKeep(last)
    }
    function release(e: PointerEvent) {
      if (e.pointerId !== pointerId) return
      const isClick = from === null && e.type === 'pointerup'
      keep()
      if (e.type === 'pointerup') swallowClick()
      if (isClick) latest.current.onClick(hit)
    }
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      dispose()
      setPulled(false)
      if (from !== null) latest.current.onGiveBack()
      /* the hand is still down: its release must not click what it is over, the mark or the number */
      swallowReleaseOf(pointerId)
    }
    leave.current = keep
    row.addEventListener('pointermove', move)
    row.addEventListener('pointerup', release)
    row.addEventListener('pointercancel', release)
    row.addEventListener('lostpointercapture', release)
    window.addEventListener('blur', keep)
    window.addEventListener('keydown', onKey, true)
  }

  return { pulled, onPointerDown }
}
