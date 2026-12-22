import * as React from 'react'
import { Command as CommandPrimitive } from 'cmdk'

import { cn } from '@/lib/utils'
import { Kbd } from './kbd'
import { SearchIcon } from './icons'

/* The command list behind the ⌘K palette: cmdk does the fuzzy filtering,
   the highlight that follows the arrow keys and Enter; these parts dress it
   in Abyss's palette look: a big quiet field on a 56px line, results grouped
   under quiet captions in 32px rows (the menus' size), each shortcut in a
   small key cap. */

function Command({ className, ...props }: React.ComponentProps<typeof CommandPrimitive>) {
  return (
    <CommandPrimitive data-slot="command" className={cn('flex flex-col text-ink outline-none', className)} {...props} />
  )
}

/** The palette's top line: a glyph and a bare field, closed by a hairline. */
function CommandInput({ className, ...props }: React.ComponentProps<typeof CommandPrimitive.Input>) {
  return (
    <div data-slot="command-input" className="flex h-14 items-center gap-3 border-b border-line-soft px-5 text-ink-3">
      <SearchIcon width={18} height={18} aria-hidden />
      <CommandPrimitive.Input
        className={cn(
          'h-full min-w-0 flex-1 bg-transparent text-lead text-ink outline-none placeholder:text-ink-3',
          className,
        )}
        {...props}
      />
    </div>
  )
}

function CommandList({ className, ...props }: React.ComponentProps<typeof CommandPrimitive.List>) {
  return (
    <CommandPrimitive.List
      data-slot="command-list"
      className={cn('max-h-[min(60vh,440px)] scroll-py-2 overflow-y-auto p-2', className)}
      {...props}
    />
  )
}

function CommandEmpty({ className, ...props }: React.ComponentProps<typeof CommandPrimitive.Empty>) {
  return (
    <CommandPrimitive.Empty
      data-slot="command-empty"
      className={cn('px-3 py-8 text-center text-body text-ink-3', className)}
      {...props}
    />
  )
}

/** Rows under a caption ("Arrange"). */
function CommandGroup({ className, ...props }: React.ComponentProps<typeof CommandPrimitive.Group>) {
  return (
    <CommandPrimitive.Group
      data-slot="command-group"
      className={cn(
        '[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:pt-3 [&_[cmdk-group-heading]]:pb-1.5 [&_[cmdk-group-heading]]:text-caption [&_[cmdk-group-heading]]:text-ink-3 [&:first-child_[cmdk-group-heading]]:pt-1.5',
        className,
      )}
      {...props}
    />
  )
}

function CommandItem({ className, ...props }: React.ComponentProps<typeof CommandPrimitive.Item>) {
  return (
    <CommandPrimitive.Item
      data-slot="command-item"
      className={cn(
        'flex h-8 cursor-pointer items-center gap-2.5 rounded-row px-2.5 text-body text-ink outline-none select-none data-[selected=true]:bg-fill-2 data-[disabled=true]:pointer-events-none data-[disabled=true]:text-ink-3',
        className,
      )}
      {...props}
    />
  )
}

/** The chord at a row's end, in a small key cap (mono, on the well). */
/** The row's chord as one key cap, the same `Kbd` as menus and tooltips. */
function CommandShortcut({ className, ...props }: React.ComponentProps<'kbd'>) {
  return <Kbd data-slot="command-shortcut" className={cn('ml-auto', className)} {...props} />
}

export { Command, CommandInput, CommandList, CommandEmpty, CommandGroup, CommandItem, CommandShortcut }
