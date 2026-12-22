import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'

import { cn } from '@/lib/utils'

/* A tile is a cover image over a short caption: a design in the Community
   gallery, a library, a canvas in the admin index. Since Abyss it is drawn the
   way Home draws a canvas card (03): the cover alone is the card, a rounded
   well with a hairline and a soft drop that deepens under the pointer, and the
   caption sits on the page under it. `frosted` and `solid` stay for callers
   and now look the same. */
const tileVariants = cva('group relative flex min-w-0 flex-col text-left text-ink', {
  variants: {
    tone: { frosted: '', solid: '' },
  },
  defaultVariants: { tone: 'frosted' },
})

function Tile({ className, tone, ...props }: React.ComponentProps<'div'> & VariantProps<typeof tileVariants>) {
  return <div data-slot="tile" className={cn(tileVariants({ tone, className }))} {...props} />
}

/* the cover's proportions, as literal classes so Tailwind sees them */
const TILE_ASPECTS = {
  '5/3': 'aspect-[5/3]',
  '16/10': 'aspect-[16/10]',
  '4/3': 'aspect-[4/3]',
} as const

type TileAspect = keyof typeof TILE_ASPECTS

/** The cover well: a frame preview centred in the rounded well, with room for
 *  overlays (an agent stack, a frame count) pinned to its corners. */
function TileCover({ className, aspect = '5/3', ...props }: React.ComponentProps<'div'> & { aspect?: TileAspect }) {
  return (
    <div
      data-slot="tile-cover"
      className={cn(
        'relative grid place-items-center overflow-hidden rounded-card bg-fill transition-shadow duration-fast',
        'shadow-[0_0_0_1px_var(--line-soft),0_18px_40px_-24px_rgba(16,32,60,0.3)] group-hover:shadow-[0_0_0_1px_var(--line),0_18px_40px_-20px_rgba(16,32,60,0.36)]',
        'dark:shadow-[0_0_0_1px_var(--line-soft),0_18px_40px_-24px_rgba(0,0,0,0.8)] dark:group-hover:shadow-[0_0_0_1px_var(--line),0_18px_40px_-20px_rgba(0,0,0,0.85)]',
        TILE_ASPECTS[aspect],
        className,
      )}
      {...props}
    />
  )
}

function TileBody({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="tile-body" className={cn('px-0.5 pb-1 pt-3', className)} {...props} />
}

/** The caption line under a title: its parts joined by a quiet `·`. Empty
 *  parts (`false`, `null`) drop out, so a conditional part never leaves a
 *  stray separator. `trailing` (a badge, an action) follows without one. */
function MetaLine({
  className,
  children,
  trailing,
  ...props
}: React.ComponentProps<'div'> & { trailing?: React.ReactNode }) {
  const parts = React.Children.toArray(children)
  return (
    <div
      data-slot="meta-line"
      className={cn('flex min-w-0 items-center gap-1.5 text-caption text-ink-3', className)}
      {...props}
    >
      {parts.map((part, i) => (
        <React.Fragment key={React.isValidElement(part) && part.key !== null ? part.key : i}>
          {i > 0 && (
            <span aria-hidden className="opacity-60">
              ·
            </span>
          )}
          {part}
        </React.Fragment>
      ))}
      {trailing}
    </div>
  )
}

export { Tile, TileCover, TileBody, MetaLine, tileVariants, TILE_ASPECTS, type TileAspect }
