import type { KeyboardEvent } from 'react'

/** Up, Down, Home and End walk the rows of a list, those that `row` selects; the canvas
 *  behind must not hear them. For the onKeyDown of what holds the rows. */
export const moveBetweenRows = (row: string) => (e: KeyboardEvent<HTMLElement>) => {
  if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key) || e.altKey || e.metaKey || e.ctrlKey) return
  const rows = [...e.currentTarget.querySelectorAll<HTMLElement>(row)]
  const at = rows.findIndex((row) => row === document.activeElement)
  if (at < 0) return
  e.preventDefault()
  e.stopPropagation()
  const to = { ArrowUp: at - 1, ArrowDown: at + 1, Home: 0, End: rows.length - 1 }[e.key] ?? at
  rows[Math.max(0, Math.min(rows.length - 1, to))]?.focus()
}
