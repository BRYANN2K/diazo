import * as React from 'react'

import { cn } from '@/lib/utils'

/** A key cap: 18px tall, the key in 12px on a quiet fill, with no
 *  edge, so it stays lighter than the words beside it. Shortcut hints in search fields and
 *  tooltips; a menu row's hint is the same cap without its fill (MenuKeys). */
function Kbd({ className, ...props }: React.ComponentProps<'kbd'>) {
  return (
    <kbd
      data-slot="kbd"
      className={cn(
        'inline-flex h-4.5 min-w-4.5 flex-none items-center justify-center whitespace-nowrap rounded-[5px] bg-fill px-[5px] font-ui text-meta text-ink-2',
        className,
      )}
      {...props}
    />
  )
}

export { Kbd }
