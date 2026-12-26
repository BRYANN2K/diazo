import * as React from 'react'

import { cn } from '@/lib/utils'

export type StatusShapeKind = 'ring' | 'disc' | 'half' | 'tick' | 'square'

/* The tick is a hole, so it has the colour of what is behind it, whatever the
   colour of its disc. */
const TICKED_DISC = 'M6 0a6 6 0 1 1 0 12A6 6 0 0 1 6 0ZM2.94 6.66 5.31 9.03 9.17 4.95 8.23 4.05 5.29 7.17 3.86 5.74Z'

const DRAWN: Record<StatusShapeKind, React.ReactNode> = {
  ring: <circle cx="6" cy="6" r="5.25" fill="none" stroke="currentColor" strokeWidth="1.5" />,
  disc: <circle cx="6" cy="6" r="6" fill="currentColor" />,
  half: (
    <>
      <circle cx="6" cy="6" r="5.4" fill="none" stroke="currentColor" strokeWidth="1.2" />
      <path d="M6 0a6 6 0 0 0 0 12Z" fill="currentColor" />
    </>
  ),
  tick: <path d={TICKED_DISC} fillRule="evenodd" fill="currentColor" />,
  square: <rect width="12" height="12" rx="2" fill="currentColor" />,
}

/** Where a frame stands, as a 12px shape: the shape says it, not the colour.
 *  It says nothing to a screen reader; the name of the status is for its caller
 *  to give. `color` is a CSS colour, which gives way to `--status-color` where a
 *  page has a colour of its own (src/styles.css). */
function StatusShape({
  kind,
  color,
  className,
  ...props
}: Omit<React.ComponentProps<'svg'>, 'color' | 'children'> & { kind: StatusShapeKind; color: string }) {
  return (
    <svg
      data-slot="status-shape"
      data-shape={kind}
      viewBox="0 0 12 12"
      aria-hidden
      className={cn('size-3 flex-none', className)}
      style={{ color: `var(--status-color, ${color})` }}
      {...props}
    >
      {DRAWN[kind]}
    </svg>
  )
}

export { StatusShape }
