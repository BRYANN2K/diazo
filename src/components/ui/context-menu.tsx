import * as React from 'react'
import * as ContextMenuPrimitive from '@radix-ui/react-context-menu'
import { Slot } from '@radix-ui/react-slot'

import { keepMenuKeys } from '@/lib/keys'
import { cn } from '@/lib/utils'
import { useStripHeight, useStripPadding } from './app-inset'
import { menuItemVariants } from './menu'
import type { VariantProps } from 'class-variance-authority'

/* Right-click menus on Radix: it owns the pointer anchor, the collision
   flipping, focus (the menu takes it on open and hands it back on close),
   arrow-key roving and typeahead — all of which the hand-rolled portal this
   replaces did not have. The look comes from the same recipes as `Menu`, so
   the canvas menus and the account menu stay one design.

   Content is portalled to the body, so it positions in screen coordinates and
   the zoomed `.world` transform underneath never scales it. */

const ContextMenu = ContextMenuPrimitive.Root

/* the presses of a finger that a trigger already waits on */
const held = new WeakSet<Event>()

/** Between Radix and the trigger's element. Each trigger under a finger starts
 *  its own long-press timer, so one inside another (a pin, its frame, the
 *  canvas) opened every menu at once: the innermost alone gets the press. The
 *  event itself goes on, for whoever pans, picks or drags with it. */
function InnermostHold({ onPointerDown, ...props }: React.ComponentProps<typeof Slot>) {
  return (
    <Slot
      {...props}
      onPointerDown={(e) => {
        /* a disabled trigger hands down no handler, and takes nothing */
        if (!onPointerDown) return
        if (e.pointerType === 'touch') {
          if (held.has(e.nativeEvent)) return
          held.add(e.nativeEvent)
        }
        onPointerDown(e)
      }}
    />
  )
}

function ContextMenuTrigger({ children, ...props }: React.ComponentProps<typeof ContextMenuPrimitive.Trigger>) {
  return (
    <ContextMenuPrimitive.Trigger {...props}>
      {props.asChild ? <InnermostHold>{children}</InnermostHold> : children}
    </ContextMenuPrimitive.Trigger>
  )
}

function ContextMenuContent({
  className,
  onKeyDown,
  ...props
}: React.ComponentProps<typeof ContextMenuPrimitive.Content>) {
  const hasStrip = useStripHeight() > 0
  return (
    <ContextMenuPrimitive.Portal>
      <ContextMenuPrimitive.Content
        data-slot="context-menu-content"
        collisionPadding={useStripPadding(8)}
        className={cn(
          /* the width of a dropdown's `md`: every menu of the editor is one column */
          'z-[70] menu-grow [--menu-width:220px] rounded-menu glass-strong p-1',
          hasStrip && 'max-h-(--radix-context-menu-content-available-height) overflow-y-auto',
          /* on a phone a menu can be taller than the screen: it scrolls */
          'max-md:max-h-(--radix-context-menu-content-available-height) max-md:overflow-y-auto',
          'animate-[menu-in_200ms_var(--ease-out)] data-[state=closed]:animate-none',
          className,
        )}
        onKeyDown={(e) => {
          onKeyDown?.(e)
          keepMenuKeys(e)
        }}
        {...props}
      />
    </ContextMenuPrimitive.Portal>
  )
}

function ContextMenuItem({
  className,
  tone,
  ...props
}: React.ComponentProps<typeof ContextMenuPrimitive.Item> & VariantProps<typeof menuItemVariants>) {
  return (
    <ContextMenuPrimitive.Item
      data-slot="context-menu-item"
      className={cn(
        menuItemVariants({ tone }),
        /* Radix drives hover AND keyboard focus through data-highlighted, so
           the two states cannot drift apart. A sentence wraps at the menu's
           full width */
        'cursor-pointer whitespace-normal outline-none data-[highlighted]:bg-fill-2 data-[disabled]:pointer-events-none data-[disabled]:text-ink-2',
        className,
      )}
      {...props}
    />
  )
}

function ContextMenuSeparator({ className, ...props }: React.ComponentProps<typeof ContextMenuPrimitive.Separator>) {
  return (
    <ContextMenuPrimitive.Separator
      data-slot="context-menu-separator"
      className={cn('mx-1 my-1 h-px bg-line-soft', className)}
      {...props}
    />
  )
}

/** What the menu is about, over its rows, as `DropdownMenuCaption`. */
function ContextMenuCaption({ className, ...props }: React.ComponentProps<typeof ContextMenuPrimitive.Label>) {
  return (
    <ContextMenuPrimitive.Label
      data-slot="context-menu-caption"
      className={cn('truncate px-2 pt-2 pb-0.75 text-caption font-medium text-ink-2', className)}
      {...props}
    />
  )
}

export {
  ContextMenu,
  ContextMenuTrigger,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuCaption,
}
