import { useState } from 'react'
import type { ElementComment } from '../../shared/types'
import { useT } from '../lib/i18n'
import { removeMark, shareMark } from '../lib/onlyYou'
import { canCommentOpenCanvas, useStore } from '../lib/store'
import { cn } from '../lib/utils'
import { OnlineButton } from './OnlineButton'
import { IconButton } from './ui/icon-button'
import { TrashIcon } from './ui/icons'

/** Under a mark that was never sent: that its author alone sees it, and what they may do
 *  with it, one mark at a time. */
export function OnlyYou({ mark, className }: { mark: ElementComment; className?: string }) {
  const t = useT()
  const canComment = useStore(canCommentOpenCanvas)
  const [isBusy, setBusy] = useState(false)

  function run(act: (mark: ElementComment) => Promise<void>) {
    setBusy(true)
    void act(mark).finally(() => setBusy(false))
  }

  return (
    <div data-only-you={mark.id} className={cn('flex items-center gap-1.5', className)}>
      <span className="mr-auto min-w-0 text-label text-ink-2">{t('ink.onlyYou')}</span>
      {canComment && (
        <>
          <OnlineButton size="sm" data-share-mark="" disabled={isBusy} onClick={() => run(shareMark)}>
            {t('ink.share')}
          </OnlineButton>
          <IconButton
            variant="danger"
            data-remove-mark=""
            aria-label={t(mark.ink ? 'ink.delete' : 'ink.deleteComment')}
            disabled={isBusy}
            onClick={() => run(removeMark)}
          >
            <TrashIcon size={14} />
          </IconButton>
        </>
      )}
    </div>
  )
}
