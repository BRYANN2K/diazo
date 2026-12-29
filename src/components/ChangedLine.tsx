import type { ElementComment } from '../../shared/types'
import { reportLimit } from '../lib/agentUi'
import { useAgentWork } from '../lib/agentWork'
import { api } from '../lib/api'
import { changedWhen, useChange } from '../lib/changedThing'
import { useClock } from '../lib/clock'
import { useT } from '../lib/i18n'
import { isNotSent } from '../lib/keptComments'
import { posthog } from '../lib/posthog'
import { useWhoIs } from '../lib/presence'
import { canCommentOpenCanvas, useStore } from '../lib/store'
import { cn } from '../lib/utils'
import { OnlineButton } from './OnlineButton'

/** "Inès changed it 5 min ago", and Solve, for who came to look. In the list and in the thread,
 *  for as long as the thing is not what it was. A long name gives way, our words never. */
export function ChangedLine({
  root,
  onSolve,
  className,
}: {
  root: ElementComment
  /** what else its Solve does */
  onSolve?: () => void
  className?: string
}) {
  const t = useT()
  const whoIs = useWhoIs()
  const work = useAgentWork().get(root.id)
  const change = useChange(root)
  const canComment = useStore(canCommentOpenCanvas)
  const when = useClock((now) => (change ? changedWhen(change.at, now, t) : ''))
  if (!change || work?.is === 'on' || work?.is === 'next') return null
  const { by, userId } = change
  const isMine = userId !== undefined && whoIs({ kind: 'user', userId }) === 'you'

  function solve() {
    api
      .resolveComment(root.id)
      .then(() => posthog.capture('element_comment_resolved'))
      .catch(reportLimit)
    onSolve?.()
  }

  return (
    <div data-changed-thing="" className={cn('flex flex-col items-start gap-2 text-caption text-ink-2', className)}>
      <span className="flex max-w-full">
        {!isMine && (
          <span title={by} className="min-w-0 truncate">
            {by}
          </span>
        )}
        <span className="flex-none whitespace-pre">
          {t(isMine ? 'stage.youChanged' : 'stage.somebodyChanged', { when })}
        </span>
      </span>
      {canComment && !isNotSent(root.id) && (
        <OnlineButton size="sm" onClick={solve}>
          {t('stage.solve')}
        </OnlineButton>
      )}
    </div>
  )
}
