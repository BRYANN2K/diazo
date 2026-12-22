import * as React from 'react'
import * as SwitchPrimitive from '@radix-ui/react-switch'
import { cva, type VariantProps } from 'class-variance-authority'

import { cn } from '@/lib/utils'

/* An on/off setting that applies the moment it flips: an automation running,
   a notification on. The blue action fill when on, the lit fill when off, and
   a light thumb in both themes (white on the blue), lifted by a soft shadow
   rather than a border. Radix gives it role="switch", aria-checked and
   Space/Enter. */
const switchVariants = cva(
  'peer group/switch relative inline-flex flex-none cursor-pointer items-center rounded-full transition-colors duration-fast outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:bg-action data-[state=unchecked]:bg-fill-3',
  {
    variants: {
      size: {
        sm: 'h-4 w-[26px]',
        md: 'h-5 w-[34px]',
      },
    },
    defaultVariants: { size: 'md' },
  },
)

const thumbVariants = cva(
  'pointer-events-none block rounded-full bg-thumb shadow-[0_1px_2px_rgba(0,0,0,0.2)] transition-[transform,background-color] data-[state=checked]:bg-white duration-[320ms] ease-spring-snap data-[state=unchecked]:translate-x-0.5',
  {
    variants: {
      size: {
        sm: 'size-3 data-[state=checked]:translate-x-3',
        md: 'size-4 data-[state=checked]:translate-x-4',
      },
    },
    defaultVariants: { size: 'md' },
  },
)

function Switch({
  className,
  size,
  ...props
}: React.ComponentProps<typeof SwitchPrimitive.Root> & VariantProps<typeof switchVariants>) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      data-size={size ?? 'md'}
      className={cn(switchVariants({ size, className }))}
      {...props}
    >
      <SwitchPrimitive.Thumb data-slot="switch-thumb" className={thumbVariants({ size })} />
    </SwitchPrimitive.Root>
  )
}

export { Switch, switchVariants }
