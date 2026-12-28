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

function subscribe(changed: () => void): () => void {
  const query = window.matchMedia(MOBILE_QUERY)
  query.addEventListener('change', changed)
  return () => query.removeEventListener('change', changed)
}

/** One shared breakpoint for the dashboard rail and canvas workspace. Everything
 *  that asks in one render has one answer: with two, a sheet of the phone opened
 *  for a moment as the window crossed the width. */
export function useIsMobile(): boolean {
  return useSyncExternalStore(subscribe, phoneLayout)
}
