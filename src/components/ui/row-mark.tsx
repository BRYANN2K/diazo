import * as React from 'react'

import type { Who } from '@/lib/presence'
import { cn } from '@/lib/utils'

const FILL: Record<Who, string> = { you: 'bg-you', agent: 'bg-life', others: 'bg-others' }

/** Who is there, where only a mark fits: an 8px square with a 1px black edge
 *  round it, 10px in all, because yellow, cyan and pink cannot be seen on
 *  white by themselves. Yellow is you, and what waits for your answer; cyan an
 *  agent; pink another person. Its name or its words are beside it or under the
 *  pointer. */
function RowMark({ who, className, ...props }: React.ComponentProps<'span'> & { who: Who }) {
  return (
    <span
      data-slot="row-mark"
      data-who={who}
      aria-hidden={props.role ? undefined : true}
      className={cn(
        'inline-block size-2.5 flex-none border border-on-mark forced-color-adjust-none',
        FILL[who],
        className,
      )}
      {...props}
    />
  )
}

export { RowMark }
