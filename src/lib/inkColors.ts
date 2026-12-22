import type { MarkColor } from '../../shared/reviewInk'

/** A stroke on the canvas: its intent's colour in the theme. */
export const INK_COLOR: Readonly<Record<MarkColor, string>> = {
  red: 'var(--fix)',
  green: 'var(--keep)',
  blue: 'var(--idea)',
}

/** A mark's numbered badge: a deeper tone, so its white number holds 4.5:1 in both themes. */
export const MARK_FILL: Readonly<Record<MarkColor, string>> = {
  red: 'var(--fix-solid)',
  green: 'var(--keep-solid)',
  blue: 'var(--idea-solid)',
}
