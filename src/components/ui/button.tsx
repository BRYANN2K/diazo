import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { Slot } from '@radix-ui/react-slot'

import { cn } from '@/lib/utils'

/* Diazo's button (01 Foundations · Button): a pill of see-through fill with no
   edge, one ink primary per screen, and the agent tone for an action an agent
   will carry out. Hover changes colour only (80ms in, 140ms out); a press
   scales to .97 over 140ms. No border, not even a transparent one: the action's
   gradient would repeat under it and draw a second edge. A button beside or
   under a 40px field takes the field's corner (`rounded-field`). */
const buttonVariants = cva(
  [
    'inline-flex shrink-0 select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-pill',
    'font-medium transition-[background-color,color,box-shadow,transform]',
    'duration-fast ease-out hover:duration-instant active:scale-[0.97]',
    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal',
    'disabled:pointer-events-none disabled:opacity-45',
    "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  ],
  {
    variants: {
      variant: {
        /* secondary, the workhorse: the lifted fill, one step more under the pointer */
        default: 'bg-fill-2 text-ink hover:bg-fill-3',
        primary: 'bg-ink text-on-ink hover:bg-ink-2',
        /* the one blue action of a screen (Sign in, Invite, Send review): white
           on the action fill, never on signal, with a soft blue lift. While it
           cannot run it is grey, not a washed-out blue */
        action:
          'action-fill disabled:bg-fill-3 disabled:bg-none disabled:text-ink-2 disabled:opacity-100 disabled:shadow-none',
        /* beside a hero (Import, Create an account): the same fill on a blur, so
           the water shows through */
        clear: 'bg-fill-2 text-ink shadow-panel backdrop-blur-xl backdrop-saturate-[1.65] hover:bg-fill-3',
        /* over a picture, a frame or text: the glass itself, so the label never
           depends on what is behind it */
        glass: 'glass over-fill-2 text-ink hover:over-fill-3 hover:text-ink',
        /* toolbars, menus, a dialog's Cancel: nothing until the pointer is on it */
        ghost: 'bg-transparent text-ink-2 hover:bg-fill-2 hover:text-ink',
        /* an action an agent carries out (Ask Diazo): orange wash and the agent dot */
        agent:
          "bg-agent-wash text-agent-ink shadow-[0_0_0_1px_color-mix(in_srgb,var(--agent)_35%,transparent)] before:size-[7px] before:flex-none before:rounded-full before:bg-agent before:content-[''] hover:bg-[color-mix(in_srgb,var(--agent)_16%,transparent)]",
        /* the red on its own wash (01 · Delete), one step more under the pointer */
        danger: 'bg-danger-wash text-danger hover:bg-[color-mix(in_srgb,var(--danger)_20%,transparent)]',
        /* bare text action — menu rows, inline destructive links */
        bare: 'bg-transparent text-ink-2 hover:bg-fill-2 hover:text-ink',
        'bare-danger': 'bg-transparent text-danger hover:bg-danger-wash',
        link: 'bg-transparent text-ink underline-offset-4 hover:underline active:scale-100',
        /* filled destructive — the retry affordance on failed tasks */
        'danger-solid': 'bg-danger text-white hover:bg-ink hover:text-on-ink',
        /* flat ink fill: compact affordances inside cards */
        solid: 'bg-ink text-on-ink hover:bg-ink-2 disabled:opacity-40',
      },
      /* three heights: 28 in a row or a panel, 32 in a form, 36 in a page's
         header and as a dialog's or a page's main action */
      size: {
        pill: 'h-[22px] px-2 text-caption',
        sm: 'h-7 px-2.5 text-body',
        md: 'h-8 px-3 text-body',
        lg: 'h-9 px-3.5 text-body',
        /* the header and toolbar action with a leading glyph (Import, New canvas) */
        bar: 'h-8 pl-2.5 pr-3 text-body',
        icon: 'size-8 p-0',
        'icon-sm': 'size-[26px] p-0',
        /* a text action inside a line of copy or a selection bar ("Clear",
           "Select page", "Codex & other clients"): no box, no fill, the
           caption step. Pair it with `bare` or `link`. */
        inline: 'h-auto gap-1 rounded-tag p-0 text-caption hover:bg-transparent active:scale-100',
        /* a button holding more than a label (a title over a line of text, a
           sentence): at least md's height, it grows with its lines, wraps,
           starts its text on the left and gives way in a narrow row */
        auto: 'h-auto min-h-8 shrink items-start justify-start whitespace-normal rounded-control px-3 py-2 text-left text-body',
      },
      /* stretches to the container — the mobile default for primary actions */
      block: { true: 'w-full justify-center', false: '' },
    },
    defaultVariants: { variant: 'default', size: 'md', block: false },
  },
)

type ButtonProps = React.ComponentProps<'button'> & VariantProps<typeof buttonVariants> & { asChild?: boolean }

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { className, variant, size, block, asChild = false, type, ...props },
  ref,
) {
  const Comp = asChild ? Slot : 'button'

  return (
    <Comp
      ref={ref}
      data-slot="button"
      /* A bare <button> inside a form is a submit button, so any Button that
         is not explicitly a submit would be activated by Enter in a text
         field — on the sign-in form that meant Enter firing "Forgot
         password?". Default to "button"; forms opt in with type="submit". */
      {...(asChild ? {} : { type: type ?? 'button' })}
      className={cn(buttonVariants({ variant, size, block, className }))}
      {...props}
    />
  )
})

export { Button, buttonVariants }
