import type { MarkColor } from '../../shared/reviewInk'

/** The badge of a review's mark: its intent's colour, under a white number. */
export const MARK_FILL: Readonly<Record<MarkColor, string>> = {
  red: 'var(--fix)',
  green: 'var(--keep)',
  blue: 'var(--idea)',
}
