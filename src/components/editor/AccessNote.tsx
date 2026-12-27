import { roleOf, useStore } from '../../lib/store'
import { useT, type PlainMessageKey } from '../../lib/i18n'
import { cn } from '@/lib/utils'
import { Button } from '../ui/button'

/* What somebody who cannot edit may do, on a computer. It stands at the foot of
   the left column; with the column closed, a guest has it above the bar. A
   commenter has CommentLine there instead (ToolLine.tsx), a phone AccessBanner. */

type Limited = 'guest' | 'view' | 'comment'
const NOTE: Record<Exclude<Limited, 'comment'>, PlainMessageKey> = {
  guest: 'canvas.guestNote',
  view: 'canvas.viewNote',
}

/** What the person here is, or null for who can edit. */
export function useLimitedTo(guest: boolean): Limited | null {
  const loaded = useStore((s) => !!s.canvas)
  const role = useStore(roleOf)
  if (!loaded || role === 'edit') return null
  return guest ? 'guest' : role
}

export interface AccessNoteProps {
  guest: boolean
  onSignUp?: () => void
  onSignIn?: () => void
}

export function AccessNote({
  place,
  guest,
  onSignUp,
  onSignIn,
  className,
}: AccessNoteProps & { place: 'column' | 'bar'; className?: string }) {
  const t = useT()
  const limited = useLimitedTo(guest)
  if (!limited || limited === 'comment') return null
  const inColumn = place === 'column'
  return (
    <div
      data-access-note={place}
      className={cn(
        'text-body',
        inColumn
          ? 'mx-2.5 mb-2.5 flex flex-none flex-col gap-3 rounded-menu px-3.5 py-3.5 shadow-field'
          : 'glass pointer-events-auto flex w-max max-w-(--bar-room) items-center gap-3 rounded-panel py-1.5 pr-1.5 pl-3.5',
        className,
      )}
    >
      {/* AccessNoteSaid is what a screen reader hears */}
      <p aria-hidden className={cn('min-w-0', guest ? 'text-ink' : 'text-ink-2')}>
        {t(NOTE[limited])}
      </p>
      {guest && (
        <div className="flex flex-none items-center gap-2">
          <Button size="sm" variant="primary" onClick={onSignUp}>
            {t('auth.signUp')}
          </Button>
          <Button size="sm" onClick={onSignIn}>
            {t('auth.signIn')}
          </Button>
        </div>
      )}
    </div>
  )
}

/** The same words for a screen reader, in one region that is always there: they are
 *  said once, and not again when the note goes from the column to the bar, or when
 *  the line of a commenter comes back after a tool. */
export function AccessNoteSaid({ guest }: { guest: boolean }) {
  const t = useT()
  const limited = useLimitedTo(guest)
  return (
    <p role="status" data-access-said="" className="sr-only">
      {limited === 'comment'
        ? `${t('canvas.commentLine')}. ${t('canvas.commentLineHow')}`
        : limited && t(NOTE[limited])}
    </p>
  )
}
