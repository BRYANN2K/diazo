import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'

import { cn } from '@/lib/utils'
import { useControlScale } from './control-scale'
import { useFieldError } from './field-context'
import { FIELD_EDGE } from './input'

const textareaVariants = cva(
  'w-full min-w-0 resize-none text-base text-ink outline-none placeholder:text-ink-3 disabled:cursor-not-allowed disabled:opacity-60 md:text-body aria-invalid:animate-[field-shake_300ms_var(--ease-out)]',
  {
    variants: {
      variant: {
        /* the Input's field, as tall as its lines */
        default: `${FIELD_EDGE} rounded-control px-2.5 py-2 transition-[box-shadow,background-color] duration-fast`,
        well: `${FIELD_EDGE} rounded-control px-2.5 py-2 transition-[box-shadow,background-color] duration-fast`,
        /* an HTML editor: ink on the ground colour at the caption step, tabs two wide */
        code: 'border-0 bg-code p-3 font-label text-code-ink [tab-size:2] md:text-caption',
        /* composers: the surrounding card is the field, this is just the text */
        bare: 'border-0 bg-transparent p-0',
        /* the home composer: the brief written at the display step */
        hero: 'border-0 bg-transparent p-0 md:text-display',
      },
      scale: { page: '', editor: '' },
    },
    compoundVariants: [{ variant: ['default', 'well'], scale: 'editor', class: 'md:rounded-row md:px-2 md:py-1.25' }],
    defaultVariants: { variant: 'default', scale: 'page' },
  },
)

const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.ComponentProps<'textarea'> & Omit<VariantProps<typeof textareaVariants>, 'scale'>
>(function Textarea({ className, variant, ...props }, ref) {
  const scale = useControlScale()
  return (
    <textarea
      ref={ref}
      data-slot="textarea"
      className={cn(textareaVariants({ variant, scale }), className)}
      {...props}
      {...useFieldError(props)}
    />
  )
})

/** The hero variant's type, for text drawn over the field in its place (the
 *  home composer's ghost suggestion): the same size, line and tracking, 16px on a phone like any field. */
const heroTextClass = 'text-base md:text-display'

/** A composer's type, for the same use (Ask's placeholder, with a key set in
 *  it): 16px on a phone, where a smaller field makes the page zoom. */
const composerTextClass = 'text-base md:text-body'

export { Textarea, textareaVariants, heroTextClass, composerTextClass }
