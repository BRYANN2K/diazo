import { useStore, roleOf } from '../lib/store'
import { useT } from '../lib/i18n'
import { Button } from './ui/button'
import { IconButton } from './ui/icon-button'
import { EyeIcon, XIcon } from './ui/icons'

const bannerClass =
  'pointer-events-auto flex w-max max-w-[calc(100vw-16px)] items-center gap-3 rounded-panel glass py-1.5 pr-1.5 pl-3.5 text-body text-ink'

/** The note above the bar of a canvas someone cannot edit, on a phone: a signed-out
 *  guest is asked to sign up, a signed-in viewer or commenter is told what their
 *  link allows and may put it away. A computer has AccessNote and CommentLine. */
export function AccessBanner({
  guest,
  away,
  onDismiss,
  onSignUp,
  onSignIn,
}: {
  guest: boolean
  /** the person put it away */
  away: boolean
  onDismiss: () => void
  onSignUp?: () => void
  onSignIn?: () => void
}) {
  const t = useT()
  const role = useStore(roleOf)
  const loaded = useStore((s) => !!s.canvas)
  if (!loaded || role === 'edit' || away) return null

  if (guest)
    return (
      <div role="status" className={bannerClass}>
        <span className="min-w-0">{t('canvas.guestBanner')}</span>
        <span className="flex flex-none items-center gap-1.5">
          <Button size="sm" onClick={onSignIn}>
            {t('auth.signIn')}
          </Button>
          <Button size="sm" onClick={onSignUp}>
            {t('auth.signUp')}
          </Button>
        </span>
      </div>
    )

  return (
    <div role="status" className={bannerClass}>
      <EyeIcon size="rail" className="flex-none text-ink-soft" />
      <span className="min-w-0">
        {role === 'comment' ? t('canvas.readOnlyCommentBanner') : t('canvas.readOnlyViewBanner')}
      </span>
      <IconButton size="sm" aria-label={t('canvas.dismissBanner')} onClick={onDismiss}>
        <XIcon size="rail" />
      </IconButton>
    </div>
  )
}
