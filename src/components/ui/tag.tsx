import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'

import { cn } from '@/lib/utils'

const tagVariants = cva(
  'inline-flex h-4.5 items-center whitespace-nowrap px-[5px] font-label text-meta tabular-nums forced-color-adjust-none',
  {
    variants: {
      tone: {
        you: 'bg-you text-on-mark',
        agent: 'bg-life text-on-mark',
        others: 'bg-others text-on-mark',
        /* the name of what is under the pointer */
        black: 'bg-tag text-on-tag',
        /* a distance: black on a light background, white on a dark one */
        trace: 'bg-trace text-on-trace',
      },
    },
    defaultVariants: { tone: 'black' },
  },
)

/** A name, a few words or a distance on a colour: 18px tall, no corners. */
function Tag({ className, tone, ...props }: React.ComponentProps<'span'> & VariantProps<typeof tagVariants>) {
  return <span data-slot="tag" className={cn(tagVariants({ tone, className }))} {...props} />
}

export { Tag }
