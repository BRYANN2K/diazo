import * as React from 'react'
import * as SheetPrimitive from '@radix-ui/react-dialog'

import { cn } from '@/lib/utils'
import { ControlScale } from './control-scale'
import { useT } from '@/lib/i18n'
import { XIcon } from './icons'
import { useSetAside } from './keeps-dialogs'
import { dialogCloseCls } from './modal'
import { keepOpenForToast } from './toast'

/* A dialog that slides from an edge: the phone's rail drawer, the editor's
   sheets. Same Abyss material as Modal (opaque over a dimmed canvas,
   16px corners on its open edge, the same cross), sliding on the Abyss
   curve. */
function Sheet({ ...props }: React.ComponentProps<typeof SheetPrimitive.Root>) {
  return <SheetPrimitive.Root data-slot="sheet" {...props} />
}

function SheetTrigger({ ...props }: React.ComponentProps<typeof SheetPrimitive.Trigger>) {
  return <SheetPrimitive.Trigger data-slot="sheet-trigger" {...props} />
}

function SheetClose({ ...props }: React.ComponentProps<typeof SheetPrimitive.Close>) {
  return <SheetPrimitive.Close data-slot="sheet-close" {...props} />
}

function SheetPortal({ ...props }: React.ComponentProps<typeof SheetPrimitive.Portal>) {
  return <SheetPrimitive.Portal data-slot="sheet-portal" {...props} />
}

function SheetOverlay({ className, ...props }: React.ComponentProps<typeof SheetPrimitive.Overlay>) {
  return (
    <SheetPrimitive.Overlay
      data-slot="sheet-overlay"
      className={cn(
        'fixed inset-0 z-50 bg-[var(--scrim)] duration-slow ease-abyss data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0 data-closed:duration-200',
        className,
      )}
      {...props}
    />
  )
}

/* the edge each side slides from. Plain classes, so what a caller passes (a
   width, a height, a corner) takes their place */
const SHEET_SIDE = {
  bottom:
    'inset-x-0 bottom-0 h-auto rounded-t-sheet data-open:slide-in-from-bottom-10 data-closed:slide-out-to-bottom-10',
  top: 'inset-x-0 top-0 h-auto rounded-b-sheet data-open:slide-in-from-top-10 data-closed:slide-out-to-top-10',
  left: 'inset-y-0 left-0 h-full w-3/4 rounded-r-sheet data-open:slide-in-from-left-10 data-closed:slide-out-to-left-10 sm:max-w-sm',
  right:
    'inset-y-0 right-0 h-full w-3/4 rounded-l-sheet data-open:slide-in-from-right-10 data-closed:slide-out-to-right-10 sm:max-w-sm',
} as const

function SheetContent({
  className,
  children,
  side = 'right',
  showCloseButton = true,
  onInteractOutside,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Content> & {
  side?: keyof typeof SHEET_SIDE
  showCloseButton?: boolean
}) {
  const t = useT()
  /* unseen at once, with no way out to play: it only waits for a dialog opened from it */
  const aside = useSetAside() && 'invisible transition-none'
  return (
    <SheetPortal>
      <SheetOverlay className={cn(aside)} />
      <SheetPrimitive.Content
        data-slot="sheet-content"
        data-side={side}
        className={cn(
          'glass-strong shadow-modal fixed z-50 flex flex-col gap-4 text-body text-ink outline-none duration-slow ease-abyss data-closed:duration-200',
          'data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0',
          SHEET_SIDE[side],
          className,
          aside,
        )}
        onInteractOutside={(event) => {
          keepOpenForToast(event)
          onInteractOutside?.(event)
        }}
        {...props}
      >
        <ControlScale scale="page">{children}</ControlScale>
        {showCloseButton && (
          <SheetPrimitive.Close data-slot="sheet-close" aria-label={t('common.close')} className={dialogCloseCls}>
            <XIcon className="size-4" />
          </SheetPrimitive.Close>
        )}
      </SheetPrimitive.Content>
    </SheetPortal>
  )
}

/** The title and its line; the room at the right end is the ×'s. */
function SheetHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="sheet-header" className={cn('flex flex-col gap-0.5 p-5 pr-14', className)} {...props} />
}

function SheetFooter({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="sheet-footer" className={cn('mt-auto flex flex-col gap-2 p-5', className)} {...props} />
}

function SheetTitle({ className, ...props }: React.ComponentProps<typeof SheetPrimitive.Title>) {
  return (
    <SheetPrimitive.Title
      data-slot="sheet-title"
      className={cn('text-heading font-medium text-ink', className)}
      {...props}
    />
  )
}

function SheetDescription({ className, ...props }: React.ComponentProps<typeof SheetPrimitive.Description>) {
  return (
    <SheetPrimitive.Description
      data-slot="sheet-description"
      className={cn('text-copy text-ink-2', className)}
      {...props}
    />
  )
}

export { Sheet, SheetTrigger, SheetClose, SheetContent, SheetHeader, SheetFooter, SheetTitle, SheetDescription }
