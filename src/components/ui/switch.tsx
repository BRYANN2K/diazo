import * as React from 'react'
import * as SwitchPrimitive from '@radix-ui/react-switch'

import { cn } from '@/lib/utils'

/* An on/off setting that applies the moment it flips: an automation running,
   a notification on. 36 by 22px: paper inside 1px of soft ink while it is off,
   ink with an on-ink thumb at the right while it is on. Radix gives it
   role="switch", aria-checked and Space/Enter. */
function Switch({ className, ...props }: React.ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        'peer group/switch relative inline-flex h-5.5 w-9 flex-none cursor-pointer items-center rounded-row px-0.75 transition-[background-color,box-shadow] duration-fast outline-none',
        'data-[state=checked]:bg-ink data-[state=unchecked]:bg-paper data-[state=unchecked]:shadow-[inset_0_0_0_1px_var(--ink-2)]',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className="pointer-events-none block size-4 rounded-[3px] bg-thumb transition-[transform,background-color] duration-[320ms] ease-spring-snap data-[state=checked]:translate-x-3.5 data-[state=checked]:bg-on-ink"
      />
    </SwitchPrimitive.Root>
  )
}

export { Switch }
