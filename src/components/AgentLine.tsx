import type { ReactNode } from 'react'
import { askedAt, type AgentWork, type WorkState } from '../../shared/agentWork'
import { useAskAction } from '../hooks/use-ask-action'
import { askedAgo, whyStopped, workName, workWords } from '../lib/agentWork'
import { api } from '../lib/api'
import { useClock } from '../lib/clock'
import { useT } from '../lib/i18n'
import { canEditOpenCanvas, useStore } from '../lib/store'
import { cn } from '../lib/utils'
import { FailureLine } from './FailureLine'
import { OnlineButton } from './OnlineButton'
import { RowMark } from './ui/row-mark'

const SQUARE: Record<WorkState, string> = { waiting: 'bg-white', next: 'bg-white', on: '', failed: 'bg-danger' }

/** Where a comment stands with its agent: white, it waits; cyan, the agent is on it; danger, it
 *  did not finish. Its words are beside it, or in the name of the pin it is on. */
export function AgentSquare({ is, className }: { is: WorkState; className?: string }) {
  return <RowMark who="agent" data-agent-square={is} className={cn(SQUARE[is], className)} />
}

/**
 * The one line that says who is on a comment, in the list and in its thread: the square, the
 * words, and when it stopped, why, with Retry for who can edit. `since` adds how long it waits.
 */
export function AgentLine({ work, since, className }: { work: AgentWork; since?: boolean; className?: string }) {
  const t = useT()
  const canEdit = useStore(canEditOpenCanvas)
  const isFailed = work.is === 'failed'
  const retry = useAskAction(isFailed && canEdit)
  const shown = workWords(work, t)
  const name = workName(work, t)
  return (
    <div data-agent-line={work.is} className={cn('flex gap-2 text-label', className)}>
      <AgentSquare is={work.is} className={cn('mt-1', isFailed && 'border-danger')} />
      <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
        <span
          role={since ? 'status' : undefined}
          className={cn('max-w-full font-medium break-words', isFailed ? 'text-danger' : 'text-ink')}
        >
          {name === shown ? shown : <Said words={name}>{shown}</Said>}
          {work.is === 'on' && (
            <span
              aria-hidden
              className="ml-1.5 inline-block h-3 w-1.5 bg-life align-[-1px] [animation:stream-pulse_1.1s_ease-in-out_infinite]"
            />
          )}
        </span>
        {since && work.is === 'waiting' && <AskedSince work={work} />}
        {isFailed && <span className="max-w-full break-words text-ink-2">{whyStopped(work, t)}</span>}
        {isFailed && canEdit && (
          <OnlineButton size="sm" onClick={() => retry.act(() => api.retryComment(work.request.id))}>
            {t('stage.retry')}
          </OnlineButton>
        )}
        {retry.problem && <FailureLine className="text-label">{retry.problem}</FailureLine>}
      </div>
    </div>
  )
}

/** Words on the screen that a reader hears in full. */
function Said({ words, children }: { words: string; children: ReactNode }) {
  return (
    <>
      <span aria-hidden>{children}</span>
      <span className="sr-only">{words}</span>
    </>
  )
}

function AskedSince({ work }: { work: AgentWork }) {
  const t = useT()
  const at = useStore((s) => askedAt(work, s.reviews))
  return <span className="text-ink-2">{useClock((now) => askedAgo(at, now, t))}</span>
}
