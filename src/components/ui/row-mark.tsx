import * as React from 'react'

import { cn } from '@/lib/utils'

const FILL = { you: 'bg-you', agent: 'bg-life', others: 'bg-others' } as const

/** Who is there, where only a mark fits: an 8px square with a thin black edge,
 *  because yellow, cyan and pink cannot be seen on white by themselves. Yellow
 *  is you, and what waits for your answer; cyan an agent; pink another person.
 *  Its name or its words are beside it or under the pointer. */
function RowMark({ who, className, ...props }: React.ComponentProps<'span'> & { who: keyof typeof FILL }) {
  return (
    <span
      data-slot="row-mark"
      data-who={who}
      aria-hidden={props.role ? undefined : true}
      className={cn(
        'inline-block size-2 flex-none border border-on-mark forced-color-adjust-none',
        FILL[who],
        className,
      )}
      {...props}
    />
  )
}

export { RowMark }
