import type { ElementComment } from '../../shared/types'
import { aboutComment } from '../lib/aboutComment'
import { useIsGone } from '../lib/goneThing'
import { useLocale, useT } from '../lib/i18n'
import { isNotSent } from '../lib/keptComments'
import { pointAgain } from '../lib/pointAgain'
import { canCommentOpenCanvas, useStore } from '../lib/store'
import { cn } from '../lib/utils'
import { OnlineButton } from './OnlineButton'

/** "Button, not here any more", and the way to say where it went. In the list and in the
 *  thread, for as long as the thing is not in its page. A long name gives way, our words never.
 *  A mark that was never sent is only shared or deleted: it cannot be put elsewhere. */
export function GoneLine({ root, className }: { root: ElementComment; className?: string }) {
  const t = useT()
  const { locale } = useLocale()
  const isGone = useIsGone(root)
  const canComment = useStore(canCommentOpenCanvas)
  const name = useStore((s) => (isGone && s.canvas ? aboutComment(s.canvas, root, locale).name : undefined))
  if (!isGone || root.onlyYou) return null
  return (
    <div data-gone-thing="" className={cn('flex flex-col items-start gap-2 text-caption text-ink-2', className)}>
      <span className="flex max-w-full">
        {name && (
          <span title={name} className="min-w-0 truncate">
            {name}
          </span>
        )}
        <span className="flex-none whitespace-pre">{t(name ? 'stage.goneThing' : 'stage.goneNameless')}</span>
      </span>
      {canComment && !isNotSent(root.id) && (
        <OnlineButton size="sm" onClick={() => pointAgain(root)}>
          {t('stage.pointAgain')}
        </OnlineButton>
      )}
    </div>
  )
}
