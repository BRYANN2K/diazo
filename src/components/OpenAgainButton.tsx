import type { ComponentProps } from 'react'
import { useT } from '../lib/i18n'
import { openAgain } from '../lib/openAgain'
import { canCommentOpenCanvas, useStore } from '../lib/store'
import { OnlineButton } from './OnlineButton'

interface OpenAgainButtonProps extends Pick<ComponentProps<typeof OnlineButton>, 'variant' | 'size' | 'className'> {
  /** a solved comment */
  commentId: string
  /** it is open again */
  onOpened?: () => void
}

/** "Open again", wherever a solved comment is. Who can only look has none, and like Solve
 *  it is off without a network. */
export function OpenAgainButton({ commentId, onOpened, ...look }: OpenAgainButtonProps) {
  const t = useT()
  const canComment = useStore(canCommentOpenCanvas)
  if (!canComment) return null
  const open = async () => {
    if (await openAgain(commentId)) onOpened?.()
  }
  return (
    <OnlineButton {...look} data-open-again={commentId} onClick={() => void open()}>
      {t('stage.openAgain')}
    </OnlineButton>
  )
}
