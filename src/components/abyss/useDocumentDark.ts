import { useSyncExternalStore } from 'react'

/* Whether the document is painted dark right now: `.dark` on <html>. This
   follows the class itself rather than the theme preference, so it also
   tracks whatever else flips it (Storybook's theme switch, a test). */

function subscribe(onChange: () => void): () => void {
  if (typeof MutationObserver !== 'function') return () => {}
  const observer = new MutationObserver(onChange)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
  return () => observer.disconnect()
}

function isDark(): boolean {
  return document.documentElement.classList.contains('dark')
}

/** Light is the default theme, so a server render assumes light. */
export function useDocumentDark(): boolean {
  return useSyncExternalStore(subscribe, isDark, () => false)
}
