import * as React from 'react'
import { cva } from 'class-variance-authority'

import { cn } from '@/lib/utils'

/* The row the dropdown, context and model menus share (01 Foundations ·
   MenuItem): 28px (30px on a phone), fill 2 under the pointer or the keyboard at
   once, its key at the right in soft ink. One that deletes has its words in
   danger, and the same fill. */
const menuItemVariants = cva(
  'flex min-h-[30px] w-full items-center gap-2 whitespace-nowrap rounded-row border-0 bg-transparent px-2 py-1 text-left text-body font-normal no-underline transition-colors duration-fast disabled:cursor-default disabled:text-ink-2 disabled:hover:bg-transparent md:min-h-7',
  {
    variants: {
      tone: {
        default: 'text-ink hover:bg-fill-2 hover:duration-0',
        danger: 'text-danger hover:bg-fill-2 hover:duration-0',
      },
    },
    defaultVariants: { tone: 'default' },
  },
)

/** Trailing keyboard shortcut inside a menu item. */
function MenuHint({ className, ...props }: React.ComponentProps<'span'>) {
  return (
    <span
      data-slot="menu-hint"
      className={cn('ml-auto pl-3 text-micro whitespace-nowrap text-ink-2', className)}
      {...props}
    />
  )
}

export { MenuHint, menuItemVariants }
