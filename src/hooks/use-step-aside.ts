import { useEffect, type RefObject } from 'react'
import { frameOf, type Kept } from '../lib/keptComments'
import { useStore } from '../lib/store'

/**
 * The window for two words stands beside its thing, so it may lie on the very thing one
 * wants to add. When the pointer moves over it with Shift held, or is pressed there, it is out
 * of sight and lets the press through (`data-aside`). It keeps the keyboard, and is back once
 * Shift is let go or the pointer has left. Shift alone is a capital letter: nothing moves. Over
 * a field with words it stays too: Shift and a click selects there.
 */
export function useStepAside(
  root: RefObject<HTMLElement | null>,
  field: RefObject<HTMLTextAreaElement | null>,
  kept: Kept,
) {
  useEffect(() => {
    const isOver = (el: HTMLElement | null, { clientX: x, clientY: y }: PointerEvent) => {
      const box = el?.getBoundingClientRect()
      return !!box && x >= box.left && x <= box.right && y >= box.top && y <= box.bottom
    }
    /* written at once, and not at the next render: the press may come right behind */
    const step = (isAside: boolean) => root.current?.toggleAttribute('data-aside', isAside)
    const isInTheWay = (e: PointerEvent) => {
      const { tool, panMode } = useStore.getState()
      if (!e.shiftKey || tool !== 'mark' || panMode || !frameOf(kept)) return false
      return isOver(root.current, e) && !(field.current?.value && isOver(field.current, e))
    }
    let last = { x: NaN, y: NaN }
    function onMove(e: PointerEvent) {
      /* a browser also says a move when the page changes under a pointer at rest */
      const isAtRest = e.clientX === last.x && e.clientY === last.y
      last = { x: e.clientX, y: e.clientY }
      if (!e.buttons && !isAtRest) step(isInTheWay(e))
    }
    /** Shift came after the pointer: the press goes to what is under the window. */
    function onPress(e: PointerEvent) {
      if (e.button !== 0 || !root.current?.contains(e.target as Node) || !isInTheWay(e)) return
      e.preventDefault()
      e.stopImmediatePropagation()
      step(true)
      document.elementFromPoint(e.clientX, e.clientY)?.dispatchEvent(new PointerEvent(e.type, e))
    }
    const onKeyUp = (e: KeyboardEvent) => e.key === 'Shift' && step(false)
    const back = () => step(false)
    window.addEventListener('pointermove', onMove, true)
    window.addEventListener('pointerdown', onPress, true)
    window.addEventListener('keyup', onKeyUp, true)
    window.addEventListener('blur', back)
    return () => {
      window.removeEventListener('pointermove', onMove, true)
      window.removeEventListener('pointerdown', onPress, true)
      window.removeEventListener('keyup', onKeyUp, true)
      window.removeEventListener('blur', back)
    }
  }, [root, field, kept])
}
