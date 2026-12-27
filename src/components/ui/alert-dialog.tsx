import * as React from 'react'
import * as AlertDialogPrimitive from '@radix-ui/react-alert-dialog'

import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'
import { Button } from './button'
import { ControlScale } from './control-scale'
import { XIcon } from './icons'
import { HoldsPanel } from './keeps-dialogs'
import { dialogCloseCls, modalVariants, overlayCls } from './modal'

/* "Are you sure?" as a real dialog rather than window.confirm: it can be
   styled, it says what will happen in the app's own voice, and — the part
   window.confirm cannot do — it names its action ("Delete guide") instead of
   an anonymous OK. Radix gives it the alertdialog role, focus on the safe
   action, and Escape/outside-click that both mean cancel. It wears the
   dialog's surface (modalVariants); the confirm is the one black button, or an
   outlined one with its words in danger when it deletes something. */
function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  cancelLabel,
  destructive = false,
  onConfirm,
  onEscapeKeyDown,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: React.ReactNode
  description?: React.ReactNode
  confirmLabel?: string
  cancelLabel?: string
  destructive?: boolean
  onConfirm: () => void
  /** hears Esc before it cancels */
  onEscapeKeyDown?: (event: KeyboardEvent) => void
}) {
  const t = useT()
  return (
    <AlertDialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <AlertDialogPrimitive.Portal>
        <AlertDialogPrimitive.Overlay className={cn(overlayCls, 'z-[80]')} />
        <AlertDialogPrimitive.Content
          data-slot="confirm-dialog"
          onEscapeKeyDown={onEscapeKeyDown}
          className={cn(modalVariants({ size: 'confirm' }), 'z-[80]')}
        >
          <HoldsPanel />
          <AlertDialogPrimitive.Title className="pr-10 text-heading font-medium text-ink">
            {title}
          </AlertDialogPrimitive.Title>
          {description ? (
            <AlertDialogPrimitive.Description className="mt-1.5 text-copy text-ink-2">
              {description}
            </AlertDialogPrimitive.Description>
          ) : null}
          <ControlScale scale="page">
            <div className="mt-6 flex flex-wrap justify-end gap-2 [&>*]:max-xs:flex-1 [&>*]:max-xs:justify-center">
              <AlertDialogPrimitive.Cancel asChild>
                <Button>{cancelLabel ?? t('common.cancel')}</Button>
              </AlertDialogPrimitive.Cancel>
              <AlertDialogPrimitive.Action asChild>
                <Button variant={destructive ? 'danger' : 'primary'} onClick={onConfirm}>
                  {confirmLabel ?? t('ui.confirm')}
                </Button>
              </AlertDialogPrimitive.Action>
            </div>
          </ControlScale>
          {/* after the buttons, so opening focuses Cancel; drawn in the corner */}
          <button
            type="button"
            data-slot="confirm-dialog-close"
            aria-label={t('common.close')}
            onClick={() => onOpenChange(false)}
            className={dialogCloseCls}
          >
            <XIcon className="size-4" />
          </button>
        </AlertDialogPrimitive.Content>
      </AlertDialogPrimitive.Portal>
    </AlertDialogPrimitive.Root>
  )
}

export { ConfirmDialog }
