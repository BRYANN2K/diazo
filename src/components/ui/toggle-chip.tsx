import * as React from 'react'
import * as ToggleGroupPrimitive from '@radix-ui/react-toggle-group'
import { cva, type VariantProps } from 'class-variance-authority'

import { cn } from '@/lib/utils'

/* The plan/model pickers: a row of chips where the chosen one is lit, one
   step more fill and ink text. `idle` is the read-only form used on rows that
   only list what a connection can do. `sm` is the compact row: the gallery's
   shelf filter, the publish shelf picker. */
const toggleChipVariants = cva(
  'inline-flex items-center gap-1.75 rounded-row border font-medium md:h-7 md:py-0 transition-[background-color,color,box-shadow,border-color]',
  {
    variants: {
      state: {
        off: 'cursor-pointer border-transparent bg-fill text-ink-2 hover:bg-fill-2 hover:text-ink',
        on: 'border-transparent bg-fill-3 text-ink',
        idle: 'cursor-default border-transparent bg-fill text-ink-2 opacity-75',
      },
      size: {
        md: 'px-3 py-1.75 text-body',
        sm: 'px-2.5 py-1 text-label',
      },
    },
    defaultVariants: { state: 'off', size: 'md' },
  },
)

/** A row of chips where exactly one is chosen. Arrow keys move between them. */
function ToggleChipGroup({
  className,
  value,
  onValueChange,
  ...props
}: Omit<React.ComponentProps<typeof ToggleGroupPrimitive.Root>, 'type' | 'value' | 'defaultValue' | 'onValueChange'> & {
  value: string
  onValueChange: (value: string) => void
}) {
  return (
    <ToggleGroupPrimitive.Root
      type="single"
      data-slot="toggle-chip-group"
      value={value}
      onValueChange={(next) => next && onValueChange(next)}
      className={cn('flex flex-wrap gap-[9px]', className)}
      {...props}
    />
  )
}

/** One chip inside a ToggleChipGroup. */
function ToggleChipItem({
  className,
  size,
  ...props
}: React.ComponentProps<typeof ToggleGroupPrimitive.Item> & Pick<VariantProps<typeof toggleChipVariants>, 'size'>) {
  return (
    <ToggleGroupPrimitive.Item
      data-slot="toggle-chip"
      className={cn(
        toggleChipVariants({ state: 'off', size }),
        'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ink data-[state=on]:bg-fill-3 data-[state=on]:text-ink',
        className,
      )}
      {...props}
    />
  )
}

/** A chip that only reports state — the capability lists on unconnected rows. */
function ToggleChip({
  className,
  state,
  ...props
}: React.ComponentProps<'span'> & VariantProps<typeof toggleChipVariants>) {
  return <span data-slot="toggle-chip" className={cn(toggleChipVariants({ state, className }))} {...props} />
}

export { ToggleChip, ToggleChipGroup, ToggleChipItem, toggleChipVariants }
