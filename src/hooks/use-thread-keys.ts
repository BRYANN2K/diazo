import { useEffect, type KeyboardEvent, type RefObject } from 'react'
import { gesture } from '../lib/gesture'
import { isComposingEnter, isTypingTarget } from '../lib/keys'
import { closeThread } from '../lib/openThread'
import { useStore } from '../lib/store'

/** How an open thread, or the card of its two ideas, is left: a press anywhere else, or Esc from the page.
 *  What it returns is for the keys pressed inside: Esc closes it, and Tab goes round. */
export function useThreadKeys({
  box,
  stage,
  docked = false,
}: {
  box: RefObject<HTMLElement | null>
  stage: RefObject<HTMLElement | null>
  /** in the foot of a phone */
  docked?: boolean
}): (e: KeyboardEvent) => void {
  useEffect(() => {
    /* anything else one presses closes it, and does its own work */
    function onPress(e: PointerEvent) {
      const target = e.target as Element
      if (box.current?.contains(target)) return
      const s = useStore.getState()
      const isPan = e.button === 1 || s.panMode || s.tool === 'hand'
      if (isPan && stage.current?.contains(target)) return
      /* a pin says itself what its press does, and so does its menu */
      if (target.closest('[data-comment-pin], [role="menu"], [data-mention-list], [data-slot="toast"]')) return
      if (docked && (s.askSheetOpen || target.closest('[data-head-comments]'))) return
      /* with the pen on a phone, a finger on the page may be the first of two that move it:
         it is told when it lifts */
      if (docked && s.tool === 'mark' && e.pointerType === 'touch' && stage.current?.contains(target)) {
        const lifted = () => !gesture.pinching && closeThread()
        window.addEventListener('pointerup', lifted, { once: true })
        return
      }
      closeThread()
    }
    /* the focus may be on the pin, or on the page */
    function onKey(e: globalThis.KeyboardEvent) {
      if (e.key !== 'Escape' || e.isComposing || e.defaultPrevented) return
      const target = e.target as Element
      if (box.current?.contains(target) || isTypingTarget(target)) return
      if (useStore.getState().commentDrag || target.closest?.('[role="menu"], [role="dialog"]')) return
      e.preventDefault()
      e.stopImmediatePropagation()
      closeThread({ giveBack: true })
    }
    window.addEventListener('pointerdown', onPress, true)
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('pointerdown', onPress, true)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [box, stage, docked])

  /** Tab stays in the thread, as in a dialog, and goes round. */
  function tabInside(e: KeyboardEvent) {
    const stops = [...(box.current?.querySelectorAll<HTMLElement>('button, textarea') ?? [])].filter(
      (el) => !el.matches(':disabled, [tabindex="-1"]'),
    )
    const at = stops.indexOf(document.activeElement as HTMLElement)
    const next = at < 0 && e.shiftKey ? stops.length - 1 : at + (e.shiftKey ? -1 : 1)
    e.preventDefault()
    e.stopPropagation()
    stops[(next + stops.length) % stops.length]?.focus()
  }

  return function onKeyDown(e: KeyboardEvent) {
    /* the list of names takes its own keys (AnswerField) */
    if (e.nativeEvent.isComposing || isComposingEnter(e)) return e.stopPropagation()
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      return closeThread({ giveBack: true })
    }
    if (e.key === 'Tab') return tabInside(e)
    /* the keys of the canvas are letters here, and ⌫ deletes nothing behind */
    if (!e.metaKey && !e.ctrlKey && !e.altKey) e.stopPropagation()
  }
}
