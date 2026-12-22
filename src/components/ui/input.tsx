import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'

import { cn } from '@/lib/utils'

/* text-base below md is deliberate: iOS zooms the viewport when a focused
   field is under 16px, and that zoom is what makes a mobile form feel broken.
   The design size comes back at md, where no such thing happens. */
export const fieldVariants = cva(
  'w-full min-w-0 text-base text-ink transition-[border-color,box-shadow,background-color] duration-fast outline-none placeholder:text-ink-3 disabled:cursor-not-allowed disabled:opacity-60 aria-invalid:border-danger aria-invalid:animate-[field-shake_300ms_var(--ease-out)]',
  {
    variants: {
      variant: {
        /* 01 Foundations · Field: the resting fill inside a hairline; on focus
           it keeps its fill and takes a blue edge and a 4px halo */
        default:
          'rounded-control border border-line-soft bg-fill px-2.5 focus:border-action focus:ring-4 focus:ring-action/22 md:text-body',
        /* the same field in a modal or form */
        well: 'rounded-control border border-line-soft bg-fill px-2.5 focus:border-action focus:ring-4 focus:ring-action/22 md:text-body',
        /* ids, keys, URLs, sizes: the mono field */
        mono: 'rounded-control border border-line-soft bg-fill px-2.25 font-mono focus:border-action focus:ring-4 focus:ring-action/22 md:text-label',
        /* lives inside another bordered shell (search rows, the prompt bar) */
        bare: 'border-0 bg-transparent p-0 focus:ring-0 md:text-copy',
        /* an editable heading: invisible until you hover or focus it */
        title:
          'rounded-control border border-transparent bg-transparent px-2 font-display font-semibold hover:border-line focus:border-action focus:bg-fill md:text-lead',
      },
      inputSize: {
        sm: 'h-[30px] py-1',
        md: 'h-8 py-1.5',
        /* 01's own field: 40px, a 12px corner, 12px in */
        lg: 'h-10 rounded-field px-3 py-2',
        auto: '',
      },
    },
    defaultVariants: { variant: 'default', inputSize: 'md' },
  },
)

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<'input'> & VariantProps<typeof fieldVariants>>(
  function Input({ className, variant, inputSize, type, ...props }, ref) {
    return (
      <input
        ref={ref}
        type={type}
        data-slot="input"
        className={cn(fieldVariants({ variant, inputSize, className }))}
        {...props}
      />
    )
  },
)

export { Input }
