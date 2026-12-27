import { useEffect, type PointerEvent as ReactPointerEvent } from 'react'
import { IS_MAC } from '../lib/actions/chords'
import { clientToWorld } from '../lib/commentMove'
import { penPage } from '../lib/drawings'
import { gesture } from '../lib/gesture'
import { isTypingTarget } from '../lib/keys'
import { layerOpen } from '../lib/layerEscape'
import { isPointingAgain, pointAt, stopPointingAgain, usePointAgain } from '../lib/pointAgain'
import { useStore } from '../lib/store'
import { markPress, resolvePointerAction } from '../lib/tools'

/** The press of the pencil while one points at the thing of a comment again. True when it
 *  took it: no ink, no new comment, and a pin over the thing is not in the way. */
export function usePointAgainPress() {
  const isPointing = usePointAgain((s) => s.id !== null)
  useEffect(() => {
    if (!isPointing) return
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'Escape' || e.isComposing || isTypingTarget(e.target) || layerOpen()) return
      e.preventDefault()
      e.stopImmediatePropagation()
      stopPointingAgain()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [isPointing])

  return function onPointerDown(e: ReactPointerEvent<HTMLElement>): boolean {
    if (!isPointingAgain()) return false
    const { panMode } = useStore.getState()
    const { button, pointerType, pointerId } = e
    const action = resolvePointerAction({ tool: 'mark', target: 'background', button, pointerType, spaceHeld: panMode })
    const page = penPage()
    if (!e.isPrimary || gesture.pinching || (IS_MAC && e.ctrlKey) || action !== 'mark' || !page) return false
    if ((e.target as Element).closest('[data-ruler]')) return false
    e.preventDefault()
    e.stopPropagation()
    const from = { x: e.clientX, y: e.clientY }
    let reach = 0
    const goes = (to: PointerEvent) => {
      if (to.pointerId === pointerId) reach = Math.max(reach, Math.hypot(to.clientX - from.x, to.clientY - from.y))
    }
    const stop = () => {
      window.removeEventListener('pointermove', goes)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', stop)
    }
    function up(to: PointerEvent) {
      if (to.pointerId !== pointerId) return
      goes(to)
      stop()
      if (gesture.pinching || markPress({ reach, pointerType, joins: false }) !== 'click') return
      void pointAt(clientToWorld(from.x, from.y), page!)
    }
    window.addEventListener('pointermove', goes)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', stop)
    return true
  }
}
