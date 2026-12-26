import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'

import { cn } from '@/lib/utils'

/** The chip over a preview: the opaque surface, edged by the elevation ring
 *  rather than a border. The tile's actions button wears it,
 *  and so do the static agent marks beside it. */
const frostedSurface = 'bg-surface shadow-elevation-1'

/* A glyph alone: a row's "more" button, the grid and list toggles. 28px with
   corners of 6, and plain: ink at rest, soft ink when it is off. The fill appears
   under the pointer and stays while it is `on` (a toggled control, an open menu).
   The label is what the button says to a screen reader and the tooltip, so it is
   not optional. */
const iconButtonVariants = cva(
  [
    'inline-grid flex-none cursor-pointer place-items-center',
    'transition-[background-color,color,box-shadow,opacity,transform] duration-fast ease-out hover:duration-instant',
    'active:scale-[0.94] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink',
    'disabled:pointer-events-none disabled:text-ink-2',
  ],
  {
    variants: {
      variant: {
        quiet: 'text-ink hover:bg-fill-2 data-[on]:bg-fill-2',
        /* a row's remove control: the failure red only under the pointer */
        danger: 'text-ink hover:bg-fill-2 hover:text-danger',
        /* the one ink action of a composer (send) */
        primary: 'bg-ink text-on-ink hover:bg-ink-2 disabled:bg-fill-2',
        /* over a preview image: the opaque chip, its line darker on hover */
        frosted: cn(frostedSurface, 'text-ink hover:shadow-elevation-1-hover focus-visible:shadow-elevation-1-focus'),
      },
      /* one size; under 900px each name keeps the one it had. `inset` is for a
         glyph inside something shorter than a button (a chip, a compact field,
         the heading of a panel): its caller gives the size */
      size: {
        sm: 'size-6 rounded-row md:size-7',
        md: 'size-[30px] rounded-row md:size-7',
        lg: 'size-8 rounded-control md:size-7 md:rounded-row',
        inset: 'size-5 rounded-row',
      },
    },
    defaultVariants: { variant: 'quiet', size: 'md' },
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
  { className, variant, size, on = false, type, title, ...props },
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
      className={cn(iconButtonVariants({ variant, size }), className)}
      {...props}
    />
  )
})

export { IconButton, iconButtonVariants, frostedSurface }
