import { useEffect, useState } from 'react'
import { useT } from '../lib/i18n'
import { giveUp, unsavedComments } from '../lib/keptComments'
import { keepEscape } from '../lib/keys'
import { setLeaveGuard } from '../lib/navigate'
import { ConfirmDialog } from './ui/alert-dialog'

/** Asks before one leaves the canvas with words that are on this page alone: the server did not
 *  take them, and this browser could not keep them. */
export function LeaveUnsaved() {
  const t = useT()
  const [held, setHeld] = useState<{ go: () => void } | null>(null)
  useEffect(() => {
    setLeaveGuard((go) => {
      if (!unsavedComments().length) return false
      setHeld({ go })
      return true
    })
    return () => setLeaveGuard(null)
  }, [])
  return (
    <ConfirmDialog
      open={held !== null}
      onOpenChange={(open) => !open && setHeld(null)}
      title={t('ink.leaveTitle')}
      description={t('ink.leaveText')}
      confirmLabel={t('ink.leaveGo')}
      cancelLabel={t('ink.leaveStay')}
      destructive
      /* it closes the question alone: the tool and what is picked stay */
      onEscapeKeyDown={keepEscape}
      onConfirm={() => {
        for (const kept of unsavedComments()) giveUp(kept)
        held?.go()
        setHeld(null)
      }}
    />
  )
}
