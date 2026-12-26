import * as React from 'react'

import { cn } from '@/lib/utils'

/** A key cap: 18px tall, the key in 12px on a quiet fill, with no
 *  edge, so it stays lighter than the words beside it. A hint in a search field;
 *  in a menu's row and in a tip the key has no cap (MenuKeys, ShortcutLabel). */
function Kbd({ className, ...props }: React.ComponentProps<'kbd'>) {
  return (
    <kbd
      data-slot="kbd"
      className={cn(
        'inline-flex h-4.5 min-w-4.5 flex-none items-center justify-center whitespace-nowrap rounded-tick bg-fill px-[5px] font-ui text-meta text-ink-2',
        className,
      )}
      {...props}
    />
  )
}

export { Kbd }
