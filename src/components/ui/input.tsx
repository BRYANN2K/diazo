import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'

import { cn } from '@/lib/utils'
import { TALL, useControlScale } from './control-scale'
import { useFieldError } from './field-context'

const FIELD_EDGE =
  'bg-paper shadow-field focus:shadow-field-focus aria-invalid:shadow-field-wrong aria-invalid:focus:shadow-field-wrong'

/* text-base below md is deliberate: iOS zooms the viewport when a focused
   field is under 16px, and that zoom is what makes a mobile form feel broken.
   The design size comes back at md, where no such thing happens.

   A field is paper inside 1px of edge, 2px of ink while one types and 2px of
   danger when its value is refused (`Field` says why). */
const fieldVariants = cva(
  'w-full min-w-0 text-base text-ink transition-[box-shadow,background-color] duration-fast outline-none placeholder:text-ink-3 disabled:cursor-not-allowed disabled:opacity-60 aria-invalid:animate-[field-shake_300ms_var(--ease-out)]',
  {
    variants: {
      variant: {
        default: `${FIELD_EDGE} md:text-body`,
        well: `${FIELD_EDGE} md:text-body`,
        /* lives inside another bordered shell (search rows, the prompt bar) */
        bare: 'border-0 bg-transparent p-0 focus:ring-0 md:text-copy',
        /* an editable heading: invisible until you hover or focus it */
        title:
          'rounded-row bg-transparent px-2 font-display font-medium hover:shadow-ring focus:bg-paper focus:shadow-field-focus md:text-lead',
      },
      inputSize: {
        /* a row's own field, 28px wherever it is */
        sm: 'h-[30px] rounded-row md:h-7',
        md: 'h-8',
        lg: 'h-10',
        auto: '',
      },
      scale: { page: '', editor: '' },
    },
    compoundVariants: [
      { variant: ['default', 'well'], inputSize: ['md', 'lg'], scale: 'page', class: `px-2.5 ${TALL.page}` },
      {
        variant: ['default', 'well'],
        inputSize: ['md', 'lg'],
        scale: 'editor',
        class: `px-2.5 md:px-2 ${TALL.editor}`,
      },
      { variant: ['default', 'well'], inputSize: 'sm', class: 'px-2' },
    ],
    defaultVariants: { variant: 'default', inputSize: 'md', scale: 'page' },
  },
)

type InputProps = React.ComponentProps<'input'> & Omit<VariantProps<typeof fieldVariants>, 'scale'>

const Input = React.forwardRef<HTMLInputElement, InputProps>(function Input(
  { className, variant, inputSize, type, ...props },
  ref,
) {
  const scale = useControlScale()
  return (
    <input
      ref={ref}
      type={type}
      data-slot="input"
      className={cn(fieldVariants({ variant, inputSize, scale }), className)}
      {...props}
      {...useFieldError(props)}
    />
  )
})

export { Input, FIELD_EDGE }
