import { phoneLayout } from '../hooks/use-mobile'

/** Half of what a finger touches of a pin, on a phone: 44px in all, for a pin of 24. */
const REACH = 22

/** The pin that a finger on a phone meant, when the touch areas of several are under it:
 *  the one with the nearest middle. The pin that was pressed, anywhere else. */
export function meantPin(pressed: HTMLElement, x: number, y: number): HTMLElement {
  if (!phoneLayout()) return pressed
  let meant = pressed
  let nearest = Infinity
  for (const pin of document.querySelectorAll<HTMLElement>('[data-comment-pin]')) {
    const box = pin.getBoundingClientRect()
    const dx = x - (box.left + box.width / 2)
    const dy = y - (box.top + box.height / 2)
    const away = Math.hypot(dx, dy)
    if (Math.abs(dx) <= REACH && Math.abs(dy) <= REACH && away < nearest) {
      meant = pin
      nearest = away
    }
  }
  return meant
}
