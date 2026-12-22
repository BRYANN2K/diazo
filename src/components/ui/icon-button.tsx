import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'

import { cn } from '@/lib/utils'

/** The frosted chip over a preview: the surface at 72%, blurred, edged by the
 *  elevation ring rather than a border. The tile's actions button wears it,
 *  and so do the static agent marks beside it. */
const frostedSurface = 'bg-surface/72 shadow-elevation-1 backdrop-blur-[6px]'

/* A glyph on a disc: a row's "more" button, a modal's close, the grid and list
   toggles. Quiet by default — no ring, the fill appears on hover and stays
   while it is `on` (a toggled control, an open menu). `shape="square"` is for
   a glyph that sits in a field or a tiled row; the rail's 40px tiles are the
   one other exception. The label is what the button says to a screen reader
   and the tooltip, so it is not optional. */
const iconButtonVariants = cva(
  [
    'inline-grid flex-none cursor-pointer place-items-center',
    'transition-[background-color,color,box-shadow,opacity,transform] duration-fast ease-out hover:duration-instant',
    'active:scale-[0.94] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-signal',
    'disabled:pointer-events-none disabled:opacity-45',
  ],
  {
    variants: {
      variant: {
        /* 01 Foundations · IconButton: transparent, the lifted fill under the
           pointer; `on` keeps it (an open panel's toggle) */
        quiet: 'text-ink-2 hover:bg-fill-2 hover:text-ink data-[on]:bg-fill-2 data-[on]:text-ink',
        /* a row's remove control: the failure red only under the pointer */
        danger: 'text-ink-2 hover:bg-danger-wash hover:text-danger',
        /* the one ink action of a composer (send) */
        primary: 'bg-ink text-on-ink hover:bg-ink-2',
        /* over a preview image: the frosted chip, lifted on hover */
        frosted: cn(frostedSurface, 'text-ink hover:shadow-elevation-1-hover focus-visible:shadow-elevation-1-focus'),
      },
      /* sm sits in a panel's row, md in a page's header, lg in a composer */
      size: { sm: 'size-6', md: 'size-[30px]', lg: 'size-8' },
      shape: { square: 'rounded-row', round: 'rounded-full' },
    },
    defaultVariants: { variant: 'quiet', size: 'md', shape: 'round' },
  },
)

type IconButtonProps = Omit<React.ComponentProps<'button'>, 'aria-label'> &
  VariantProps<typeof iconButtonVariants> & {
    /** required: the glyph has no text of its own */
    'aria-label': string
    /** the pressed state of a toggle, or the open state of what it reveals */
    on?: boolean
  }

const IconButton = React.forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { className, variant, size, shape, on = false, type, title, ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type ?? 'button'}
      data-slot="icon-button"
      data-on={on || undefined}
      aria-pressed={on || undefined}
      title={title ?? props['aria-label']}
      className={cn(iconButtonVariants({ variant, size, shape, className }))}
      {...props}
    />
  )
})

export { IconButton, iconButtonVariants, frostedSurface }
