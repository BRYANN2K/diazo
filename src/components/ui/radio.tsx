import * as React from 'react'

import { cn } from '@/lib/utils'

/* The mark of a choice where exactly one is on: 18px, round, 1px of soft ink,
   and a 5px ring of ink once chosen. `RadioMark` is the drawing alone, for a row
   that is itself the radio; `Radio` is a native input under that drawing, which
   keeps the keys and the form of a radio group. */
const MARK =
  'pointer-events-none block size-4.5 flex-none rounded-full bg-paper shadow-[inset_0_0_0_1px_var(--ink-2)] transition-shadow duration-fast'
const CHOSEN = 'shadow-[inset_0_0_0_5px_var(--ink)]'

function RadioMark({ checked, className }: { checked: boolean; className?: string }) {
  return <span aria-hidden data-slot="radio-mark" className={cn(MARK, checked && CHOSEN, className)} />
}

function Radio({ className, ...props }: Omit<React.ComponentProps<'input'>, 'type'>) {
  return (
    <span data-slot="radio-control" className={cn('relative grid size-4.5 flex-none', className)}>
      <input
        type="radio"
        data-slot="radio"
        className="peer absolute inset-0 z-[1] m-0 size-full cursor-pointer appearance-none opacity-0 disabled:cursor-default"
        {...props}
      />
      <span
        aria-hidden
        data-slot="radio-mark"
        className={cn(
          MARK,
          'peer-checked:shadow-[inset_0_0_0_5px_var(--ink)] peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ink peer-disabled:opacity-50',
        )}
      />
    </span>
  )
}

export { Radio, RadioMark }
