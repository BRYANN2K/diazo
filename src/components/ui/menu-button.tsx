import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'

import { cn } from '@/lib/utils'
import { TALL, useControlScale } from './control-scale'
import { ChevronDownIcon } from './icons'

/* The trigger of a dropdown: what is chosen, then a chevron. `ring` has the
   look and the height of a select (the sort order in a page's header); `quiet`
   is plain, 28px, inside a composer or a toolbar (drafts, model). Wrap it in
   a DropdownMenuTrigger asChild; it forwards the ref. */
const menuButtonVariants = cva(
  [
    'inline-flex flex-none cursor-pointer items-center gap-1',
    'transition-[background-color,color,box-shadow] duration-normal ease-out-quad',
    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink',
    'disabled:pointer-events-none disabled:bg-fill-2 disabled:text-ink-2 disabled:shadow-none',
  ],
  {
    variants: {
      variant: {
        ring: 'bg-paper text-body text-ink shadow-field hover:shadow-field-hover data-[state=open]:shadow-field-hover',
        quiet: 'h-7 rounded-row px-2 text-label text-ink-2 hover:bg-fill-2 hover:text-ink',
      },
      /* `sm` is the 28px one of a row */
      size: { sm: '', md: '' },
      scale: { page: '', editor: '' },
    },
    compoundVariants: [
      { variant: 'ring', size: 'sm', class: 'h-7 rounded-row px-2' },
      { variant: 'ring', size: 'md', class: 'h-8 px-2.5' },
      { variant: 'ring', size: 'md', scale: 'page', class: TALL.page },
      { variant: 'ring', size: 'md', scale: 'editor', class: `${TALL.editor} md:px-2` },
    ],
    defaultVariants: { variant: 'ring', size: 'md', scale: 'page' },
  },
)

type MenuButtonProps = React.ComponentProps<'button'> &
  Omit<VariantProps<typeof menuButtonVariants>, 'scale'> & {
    /** a 14px glyph before the label */
    icon?: React.ReactNode
  }

const MenuButton = React.forwardRef<HTMLButtonElement, MenuButtonProps>(function MenuButton(
  { className, variant, size, icon, type, children, ...props },
  ref,
) {
  const scale = useControlScale()
  return (
    <button
      ref={ref}
      type={type ?? 'button'}
      data-slot="menu-button"
      className={cn(menuButtonVariants({ variant, size, scale }), className)}
      {...props}
    >
      {icon}
      {children}
      <ChevronDownIcon className="size-3 flex-none text-ink-faint" />
    </button>
  )
})

export { MenuButton, menuButtonVariants }
