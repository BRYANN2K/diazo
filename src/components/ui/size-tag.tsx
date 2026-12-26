import * as React from 'react'

import { cn } from '@/lib/utils'

/** The size of what is picked, under its line: white on black in both themes,
 *  18px tall. A frame and an element have the same one. */
function SizeTag({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="size-tag"
      className={cn(
        'pointer-events-none flex h-4.5 items-center whitespace-nowrap rounded-[4px] bg-tag px-1.5 text-caption text-on-tag tabular-nums',
        className,
      )}
      {...props}
    />
  )
}

export { SizeTag }
