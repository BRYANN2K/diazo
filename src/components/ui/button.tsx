import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { Slot } from '@radix-ui/react-slot'

import { cn } from '@/lib/utils'
import { TALL, useControlScale } from './control-scale'

/* Diazo's button (docs/design/interface.md, The shared pieces). It has three
   looks: the black one, once in a view; outlined, paper with 1px of edge that
   turns to ink under the pointer; plain, with nothing behind it until then. The
   names of the variants are older than the looks, and several share one. Off, a
   button is soft ink on fill 2. A glyph alone in a plain button is ink, and soft
   ink with no fill when it is off. */
const OFF = 'disabled:bg-fill-2 disabled:text-ink-2 disabled:shadow-none'
const MAIN = `bg-ink text-on-ink hover:bg-ink-2 ${OFF}`
const EDGED = 'bg-paper shadow-field data-[state=open]:shadow-field-hover'
const OUTLINED = `${EDGED} text-ink hover:shadow-field-hover ${OFF}`
const PLAIN = `bg-transparent text-ink-2 hover:bg-fill-2 hover:text-ink ${OFF}`

const buttonVariants = cva(
  [
    'inline-flex shrink-0 select-none items-center justify-center gap-1.5 whitespace-nowrap',
    'font-medium transition-[background-color,color,box-shadow,transform]',
    'duration-fast ease-out hover:duration-instant active:scale-[0.97]',
    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink',
    'disabled:pointer-events-none',
    "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  ],
  {
    variants: {
      variant: {
        primary: MAIN,
        action: MAIN,
        solid: MAIN,
        default: OUTLINED,
        clear: OUTLINED,
        glass: OUTLINED,
        /* an action an agent carries out (Ask Diazo): the agent's square before its words */
        agent: `${OUTLINED} before:size-2.5 before:flex-none before:border before:border-on-mark before:bg-life before:content-['']`,
        ghost: PLAIN,
        bare: PLAIN,
        /* it deletes: its words are in danger, and its edge under the pointer */
        danger: `${EDGED} text-danger hover:shadow-field-danger ${OFF}`,
        'danger-solid': `${EDGED} text-danger hover:shadow-field-danger ${OFF}`,
        'bare-danger': `bg-transparent text-danger hover:bg-fill-2 ${OFF}`,
        /* ink like the words around it, so the line under it says that it is a link */
        link: 'bg-transparent text-ink underline decoration-edge underline-offset-4 hover:decoration-current active:scale-100 disabled:text-ink-2',
      },
      /* two heights: 28px in a row and in the editor, 36px on a page and in a
         dialog (`tall`, by the scale). Under 900px each keeps its own */
      size: {
        pill: 'h-[22px] rounded-row px-2 text-caption md:h-7 md:px-[11px] md:text-body',
        sm: 'h-7 rounded-row px-[11px] text-body',
        md: 'h-8 px-3.5 text-body',
        bar: 'h-8 px-3.5 text-body',
        lg: 'h-9 px-3.5 text-body',
        icon: 'size-8 p-0',
        'icon-sm': 'size-[26px] rounded-row p-0 md:size-7',
        /* a glyph inside something shorter than a button: a chip, a compact
           field, the heading of a panel. Its caller gives the size */
        inset: 'size-5 rounded-row p-0',
        /* a text action inside a line of copy or a selection bar ("Clear",
           "Select page", "Codex & other clients"): no box, no fill, the
           caption step. Pair it with `bare` or `link`. */
        inline: 'h-auto gap-1 rounded-row p-0 text-caption hover:bg-transparent active:scale-100',
        /* a button holding more than a label (a title over a line of text, a
           sentence): it grows with its lines, wraps, starts its text on the
           left and gives way in a narrow row */
        auto: 'h-auto min-h-8 shrink items-start justify-start whitespace-normal rounded-row px-3 py-2 text-left text-body',
      },
      scale: { page: '', editor: '' },
      /* stretches to the container — the mobile default for primary actions */
      block: { true: 'w-full justify-center', false: '' },
    },
    compoundVariants: [
      { size: ['md', 'bar', 'lg'], scale: 'page', class: TALL.page },
      { size: ['md', 'bar', 'lg'], scale: 'editor', class: `${TALL.editor} md:px-[11px]` },
      { size: 'icon', scale: 'page', class: 'rounded-control md:size-9' },
      { size: 'icon', scale: 'editor', class: 'rounded-control md:size-7 md:rounded-row' },
      /* nothing is drawn round a plain button, so its words stand closer to its ends */
      { variant: ['ghost', 'bare', 'bare-danger'], size: ['pill', 'sm', 'md', 'bar', 'lg'], class: 'px-2 md:px-2' },
      /* a glyph alone is ink, so that one sees when it is off: soft ink, and no
         fill, which on a glyph says "on" */
      { variant: ['ghost', 'bare'], size: ['icon', 'icon-sm', 'inset'], class: 'text-ink' },
      {
        variant: ['ghost', 'bare', 'bare-danger'],
        size: ['icon', 'icon-sm', 'inset', 'inline'],
        class: 'disabled:bg-transparent',
      },
    ],
    defaultVariants: { variant: 'default', size: 'md', scale: 'page', block: false },
  },
)

type ButtonProps = React.ComponentProps<'button'> &
  Omit<VariantProps<typeof buttonVariants>, 'scale'> & { asChild?: boolean }

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { className, variant, size, block, asChild = false, type, ...props },
  ref,
) {
  const Comp = asChild ? Slot : 'button'
  const scale = useControlScale()

  return (
    <Comp
      ref={ref}
      data-slot="button"
      /* A bare <button> inside a form is a submit button, so any Button that
         is not explicitly a submit would be activated by Enter in a text
         field — on the sign-in form that meant Enter firing "Forgot
         password?". Default to "button"; forms opt in with type="submit". */
      {...(asChild ? {} : { type: type ?? 'button' })}
      className={cn(buttonVariants({ variant, size, scale, block }), className)}
      {...props}
    />
  )
})

export { Button, buttonVariants }
