/**
 * What of the window a phone shows: its keyboard, and whatever else comes up from the
 * bottom, takes from the visual viewport and not from the page. This is the one place
 * that asks it, so a test puts its own in the place of `visualViewport`.
 */
export interface VisibleWindow {
  /** how far the page is scrolled under the top of what is seen */
  top: number
  /** what is covered at the bottom */
  bottom: number
  height: number
}

export function visibleWindow(): VisibleWindow {
  const seen = window.visualViewport
  /* zoomed in by the browser, what is seen is a part of the page, and nothing covers it */
  if (!seen || seen.scale > 1.01) return { top: 0, bottom: 0, height: window.innerHeight }
  const top = Math.max(0, Math.round(seen.offsetTop))
  const bottom = Math.max(0, Math.round(window.innerHeight - seen.height - seen.offsetTop))
  return { top, bottom, height: Math.round(seen.height) }
}

/** On a phone held sideways a keyboard leaves less than the head and the field take: the
 *  head gives way for as long as one types, so that what one drew is still seen. */
export const headGivesWay = ({ bottom, height }: VisibleWindow) => bottom > 0 && height < 320
