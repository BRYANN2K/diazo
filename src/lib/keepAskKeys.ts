import type { KeyboardEvent } from 'react'
import { isTypingTarget } from './keys'

/** What they do on the canvas, to what is picked there or to the page on show,
 *  is not meant by somebody who reads a thread or walks a list. */
const CANVAS_KEYS = /^(Backspace|Delete|Enter|Tab|Home|End|Page(Up|Down)|Arrow(Up|Down|Left|Right))$/

/** The keys pressed in the conversation. The canvas listens on window: here they
 *  scroll and press as anywhere, and the keys of the tools go on to it. Esc, once
 *  nothing here had a use for it, gives the canvas the keyboard and lets go of nothing. */
export function keepAskKeys(e: KeyboardEvent) {
  const deletes = e.key === 'Backspace' || e.key === 'Delete'
  const chord = (e.metaKey || e.ctrlKey) && !deletes
  /* a menu or a dialog that it opened is somewhere else in the page: its keys are its own */
  if (!e.currentTarget.contains(e.target as Node)) {
    if (!chord) e.stopPropagation()
    return
  }
  if (e.key === 'Escape') {
    e.stopPropagation()
    if (e.defaultPrevented || e.nativeEvent.isComposing) return
    e.preventDefault()
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    return
  }
  if (isTypingTarget(e.target) || chord || !CANVAS_KEYS.test(e.key)) return
  e.stopPropagation()
  /* some engines go back a page on ⌫ */
  if (deletes) e.preventDefault()
}
