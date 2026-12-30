import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'

import { cn } from '@/lib/utils'
import { useControlScale } from './control-scale'
import { Input } from './input'
import { SearchIcon } from './icons'

/* The search field: a leading glyph, a bare input, room for a shortcut hint.
   `ring` is a field like any other (the home list, a panel's search); `bar` is
   the palette's top line, a 48px row closed by a hairline. The label is the hit
   area, so a click anywhere in the field focuses the input. `size="header"` is
   the ring field as a DashHeader's search: on a phone it drops to its own
   full-width 40px row under the brand row, from md it stands beside the title,
   at most 320px wide. */
const searchFieldVariants = cva('flex items-center text-ink-3', {
  variants: {
    variant: {
      ring: 'h-[30px] gap-[7px] bg-paper px-2.5 shadow-field transition-shadow duration-fast focus-within:shadow-field-focus',
      bar: 'h-12 gap-2.5 border-b border-line px-4',
    },
    size: {
      default: '',
      header: 'order-2 h-10 max-w-none flex-1 basis-full md:order-none md:max-w-[320px] md:basis-auto',
    },
    scale: { page: '', editor: '' },
  },
  compoundVariants: [
    /* 30px on a phone: corners of 6, and of 8 on the 40px one of a header */
    { variant: 'ring', scale: 'page', class: 'rounded-row md:h-9 md:rounded-control' },
    { variant: 'ring', scale: 'editor', class: 'rounded-row md:h-7 md:px-2' },
    { variant: 'ring', size: 'header', class: 'rounded-control' },
  ],
  defaultVariants: { variant: 'ring', size: 'default', scale: 'page' },
})

const ICON_SIZE = { ring: 14, bar: 15 } as const

type SearchFieldProps = Omit<React.ComponentProps<typeof Input>, 'variant' | 'inputSize' | 'size'> &
  Omit<VariantProps<typeof searchFieldVariants>, 'scale'> & {
    /** classes for the shell; `className` on the input itself is `inputClassName` */
    className?: string
    inputClassName?: string
    /** a shortcut hint (a Kbd) or a clear button after the input */
    trailing?: React.ReactNode
  }

const SearchField = React.forwardRef<HTMLInputElement, SearchFieldProps>(function SearchField(
  { className, inputClassName, variant, size, trailing, type, ...props },
  ref,
) {
  const glyph = ICON_SIZE[variant ?? 'ring']
  const scale = useControlScale()
  return (
    <label data-slot="search-field" className={cn(searchFieldVariants({ variant, size, scale }), className)}>
      <SearchIcon width={glyph} height={glyph} aria-hidden />
      <Input
        ref={ref}
        type={type ?? 'text'}
        variant="bare"
        inputSize="auto"
        className={cn('flex-1 md:text-body', inputClassName)}
        {...props}
      />
      {trailing}
    </label>
  )
})

export { SearchField, searchFieldVariants }
