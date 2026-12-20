import { useT } from '../../lib/i18n'
import { cn } from '@/lib/utils'
import { ActivityPanel } from '../ActivityPanel'

/**
 * Ask (mockup 06): the composer sheet that rises from the bar, on strong
 * glass. It holds what the right-hand panel held: the Agents composer (the
 * selection as its context chip, the model picker, attachments, the duel),
 * the team chat with its slash commands and streamed replies, the activity
 * feed, and Comments, Memory and Usage under More. Esc, Ask again or ✕
 * closes it; the canvas stays live around it.
 */
export function AskSheet({
  canvasId,
  onClose,
  onConnect,
  className,
}: {
  canvasId: string
  onClose: () => void
  onConnect?: () => void
  className?: string
}) {
  const t = useT()
  return (
    <div
      data-ask-sheet=""
      className={cn(
        'glass-strong pointer-events-auto flex h-[min(560px,calc(100dvh-200px))] w-[min(720px,calc(100vw-16px))] animate-enter flex-col overflow-hidden rounded-sheet',
        className,
      )}
      onKeyDown={(e) => {
        /* a field or menu that used Esc for itself has said so */
        if (e.key !== 'Escape' || e.defaultPrevented) return
        e.preventDefault()
        onClose()
      }}
    >
      <ActivityPanel
        canvasId={canvasId}
        heading={t('editor.askHeading')}
        onClose={onClose}
        onConnect={onConnect}
        surface="inline"
        className="bg-transparent"
      />
    </div>
  )
}
