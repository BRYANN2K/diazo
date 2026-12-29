import { useRef } from 'react'
import type { ElementComment } from '../../shared/types'
import { useAskAction } from '../hooks/use-ask-action'
import { useAgentWork } from '../lib/agentWork'
import { changedWhen, useChange } from '../lib/changedThing'
import { useClock } from '../lib/clock'
import { useT } from '../lib/i18n'
import { isNotSent } from '../lib/keptComments'
import { useWhoIs } from '../lib/presence'
import { solveComment, tellProblem } from '../lib/solveComment'
import { canCommentOpenCanvas, useStore } from '../lib/store'
import { cn } from '../lib/utils'
import { FailureLine } from './FailureLine'
import { OnlineButton } from './OnlineButton'

/** "Inès changed it 5 min ago", and Solve, for who came to look. In the list and in the thread,
 *  for as long as the thing is not what it was. A long name gives way, our words never. */
export function ChangedLine({
  root,
  onSolved,
  className,
}: {
  root: ElementComment
  /** what follows once the server has solved it */
  onSolved?: () => void
  className?: string
}) {
  const t = useT()
  const whoIs = useWhoIs()
  const work = useAgentWork().get(root.id)
  const change = useChange(root)
  const canComment = useStore(canCommentOpenCanvas)
  const line = useRef<HTMLDivElement>(null)
  const solving = useAskAction(canComment && !root.resolvedAt)
  const when = useClock((now) => (change ? changedWhen(change.at, now, t) : ''))
  if (!change || work?.is === 'on' || work?.is === 'next') return null
  const { by, userId } = change
  const isMine = userId !== undefined && whoIs({ kind: 'user', userId }) === 'you'

  function solve() {
    solving.act(() =>
      solveComment(root.id).then(onSolved, (err: unknown) => {
        /* the list or the thread closed meanwhile */
        if (line.current?.isConnected) throw err
        tellProblem(err)
      }),
    )
  }

  return (
    <div
      ref={line}
      data-changed-thing=""
      className={cn('flex flex-col items-start gap-2 text-caption text-ink-2', className)}
    >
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
        <OnlineButton size="sm" disabled={solving.busy} onClick={solve}>
          {t('stage.solve')}
        </OnlineButton>
      )}
      {solving.problem && <FailureLine>{solving.problem}</FailureLine>}
    </div>
  )
}
