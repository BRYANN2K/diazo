import type { KeyboardEvent, MouseEvent } from 'react'
import { flushSync } from 'react-dom'
import { isTypingTarget } from './keys'

/** a list of ours that is closed: its button is the field */
const LIST = '[role="combobox"]'

/** Esc in a field of the settings gives the canvas the keyboard, once the field has put its
 *  old value back (`givesValueBack`). What is picked stays picked: the next Esc lets go of it. */
export function leaveFieldOnEscape(e: KeyboardEvent<HTMLElement>): void {
  const field = e.target
  if (e.key !== 'Escape' || e.nativeEvent.isComposing || !(field instanceof HTMLElement)) return
  /* a list or a panel that a field opened is somewhere else in the page: its Esc is its own */
  if (!e.currentTarget.contains(field)) return
  const list = field.matches(LIST)
  if (!list && !isTypingTarget(field)) return
  /* the canvas knows a field that types, not the button of a list */
  if (list) e.stopPropagation()
  /* a field saves what it holds when one leaves it: the old value is drawn first */
  flushSync(() => {})
  field.blur()
}

/** A tab pressed with the pointer gives the canvas the keyboard back: ⇧Enter, ⌫ and the arrows
 *  are for what is picked there. One reached with the keys keeps it (a click of theirs counts 0). */
export function leaveTabAfterPress(e: MouseEvent<HTMLElement>): void {
  if (e.detail === 0) return
  const { activeElement } = document
  if (activeElement instanceof HTMLElement && e.currentTarget.contains(activeElement)) activeElement.blur()
}
