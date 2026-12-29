import { usePutBackAnswer, useWhyNotNow } from '../hooks/use-put-back-facts'
import { useT } from '../lib/i18n'
import { putBack } from '../lib/putBack'
import { canEditOpenCanvas, useStore } from '../lib/store'
import { NoticeWord } from './StoreNotice'

/** "Undo", in the notice that says what an ask ended with: all that the ask did goes back, as with
 *  "Put it back". There is none for who cannot edit, nor without a page from before. */
export function UndoWord({ commentIds }: { commentIds: readonly string[] }) {
  const canEdit = useStore(canEditOpenCanvas)
  return canEdit ? <Undo commentIds={commentIds} /> : null
}

function Undo({ commentIds }: { commentIds: readonly string[] }) {
  const t = useT()
  const facts = usePutBackAnswer(commentIds)
  const reason = useWhyNotNow(facts)
  if (facts === null) return null
  return (
    <NoticeWord
      label={t('actions.undo')}
      isOff={!facts || !!reason}
      reason={reason}
      run={() => facts && void putBack(commentIds, facts)}
    />
  )
}
