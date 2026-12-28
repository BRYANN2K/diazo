import { useSyncExternalStore } from 'react'

/* Mirrors --breakpoint-md in styles.css: below this the canvas swaps its
   rails for sheets and the dashboard hides its sidebar. Change both together. */
export const MOBILE_QUERY = '(max-width: 900px)'

/** The same question outside a component, asked once. */
export function phoneLayout(): boolean {
  try {
    return window.matchMedia(MOBILE_QUERY).matches
  } catch {
    return false
  }
}

const onChange = (query: string) => (changed: () => void) => {
  const list = window.matchMedia(query)
  list.addEventListener('change', changed)
  return () => list.removeEventListener('change', changed)
}
const subscribe = onChange(MOBILE_QUERY)

/* Tailwind's `sm`, where the banner of a borrowed session goes from two lines to one */
const NARROW_QUERY = '(max-width: 639.98px)'
const subscribeNarrow = onChange(NARROW_QUERY)

export function useIsNarrow(): boolean {
  return useSyncExternalStore(subscribeNarrow, () => window.matchMedia(NARROW_QUERY).matches)
}

/** One shared breakpoint for the dashboard rail and canvas workspace. Everything
 *  that asks in one render has one answer: with two, a sheet of the phone opened
 *  for a moment as the window crossed the width. */
export function useIsMobile(): boolean {
  return useSyncExternalStore(subscribe, phoneLayout)
}
