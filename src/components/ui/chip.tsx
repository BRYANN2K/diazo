import * as React from 'react'

import { cn } from '@/lib/utils'

/**
 * 01 Foundations · Chip: 28px with corners of 6 (26px on a phone) on the lifted
 * fill, for suggestions, composer attachments, filters and pickers. `on` is a
 * chosen filter (one step more fill, ink text); `tone="agent"` marks something an
 * agent produced or will run (its square). Hover changes colour only; a chip pops
 * in from .92 on the snap spring when it mounts (still under reduced motion).
 */
type ChipProps = React.ComponentProps<'button'> & {
  /** a 13px glyph for the tile; omit for a text-only chip */
  icon?: React.ReactNode
  on?: boolean
  tone?: 'default' | 'agent'
}

const Chip = React.forwardRef<HTMLButtonElement, ChipProps>(function Chip(
  { className, icon, on = false, tone = 'default', type, children, ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type ?? 'button'}
      data-slot="chip"
      data-on={on || undefined}
      data-tone={tone}
      className={cn(
        'relative inline-flex h-[26px] flex-none md:h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-row bg-fill-2 px-2.5 text-label text-ink-2',
        'animate-[pop-in_320ms_var(--spring-snap)_both] transition-[background-color,color,box-shadow] duration-fast hover:bg-fill-3 hover:text-ink hover:duration-instant',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink',
        tone === 'agent' &&
          "text-ink before:size-2.5 before:flex-none before:border before:border-on-mark before:bg-life before:content-['']",
        on && 'bg-fill-3 text-ink',
        className,
      )}
      {...props}
    >
      {icon ? <ChipIcon>{icon}</ChipIcon> : null}
      {children}
    </button>
  )
})

/** the 16px tile a chip's glyph sits on: a faint ink wash */
function ChipIcon({ className, ...props }: React.ComponentProps<'span'>) {
  return (
    <span
      data-slot="chip-icon"
      className={cn('-ml-1 grid size-4 flex-none place-items-center rounded-tag text-current', className)}
      {...props}
    />
  )
}

export { Chip, ChipIcon }
