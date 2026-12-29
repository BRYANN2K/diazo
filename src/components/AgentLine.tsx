import type { ReactNode } from 'react'
import { useShallow } from 'zustand/react/shallow'
import type { Mentionable } from '../../shared/personMentions'
import { type AgentWork, type WorkState } from '../../shared/agentWork'
import { useAskAction } from '../hooks/use-ask-action'
import { whyStopped, workName, workWords } from '../lib/agentWork'
import { api } from '../lib/api'
import { useT } from '../lib/i18n'
import { canEditOpenCanvas, useStore } from '../lib/store'
import { cn } from '../lib/utils'
import { waitSaid, waitWords, waitsOutside } from '../lib/waitingAsk'
import { useClock } from '../lib/clock'
import { FailureLine } from './FailureLine'
import { GiveToDiazo } from './GiveToDiazo'
import { MentionText } from './MentionPicker'
import { OnlineButton } from './OnlineButton'
import { Button } from './ui/button'
import { RowMark } from './ui/row-mark'

const SQUARE: Record<WorkState, string> = {
  waiting: 'bg-white',
  next: 'bg-white',
  on: '',
  failed: 'bg-danger',
  'not-done': 'bg-danger',
}

/** Where a comment stands with its agent: white, it waits; cyan, the agent is on it; danger, it
 *  did not finish, or did not do it. Its words are beside it, or in the name of the pin it is on. */
export function AgentSquare({ is, className }: { is: WorkState; className?: string }) {
  return <RowMark who="agent" data-agent-square={is} className={cn(SQUARE[is], className)} />
}

/**
 * The one line that says who is on a comment, in the list and in its thread: the square, the
 * words, and when it stopped, why, with Retry for who can edit. One that waits for an outside
 * agent can be given to Diazo. One that the agent did not do has its reason and "Say it again".
 * `inThread` says how long it waits from the first minute, where the list says it once nobody
 * has come for ten, and leaves out the reason that the thread has already.
 */
export function AgentLine({
  work,
  inThread,
  authors,
  onSayAgain,
  className,
}: {
  work: AgentWork
  inThread?: boolean
  /** whoever wrote in the thread: the reason may name them */
  authors?: readonly Mentionable[]
  /** open the thread, with the name of the agent in its field */
  onSayAgain: (from: HTMLElement) => void
  className?: string
}) {
  const t = useT()
  const canEdit = useStore(canEditOpenCanvas)
  const isFailed = work.is === 'failed'
  const retry = useAskAction(isFailed && canEdit)
  const isNotDone = work.is === 'not-done'
  const isBad = isFailed || isNotDone
  const shown = workWords(work, t)
  const name = workName(work, t)
  return (
    <div data-agent-line={work.is} className={cn('flex gap-2 text-label', className)}>
      <AgentSquare is={work.is} className={cn('mt-1', isBad && 'border-danger')} />
      <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
        <span
          role={inThread ? 'status' : undefined}
          className={cn('max-w-full font-medium break-words', isBad ? 'text-danger' : 'text-ink')}
        >
          {name === shown ? shown : <Said words={name}>{shown}</Said>}
          {work.is === 'on' && (
            <span
              aria-hidden
              className="ml-1.5 inline-block h-3 w-1.5 bg-life align-[-1px] [animation:stream-pulse_1.1s_ease-in-out_infinite]"
            />
          )}
        </span>
        {work.is === 'waiting' && <AskedSince work={work} isAlways={inThread} />}
        {canEdit && waitsOutside(work) && (
          <GiveToDiazo
            canvasId={work.request.canvasId}
            from={work.agent}
            commentIds={[work.request.parentId ?? work.request.id]}
          />
        )}
        {isFailed && <span className="max-w-full break-words text-ink-2">{whyStopped(work, t)}</span>}
        {isFailed && canEdit && (
          <OnlineButton size="sm" onClick={() => retry.act(() => api.retryComment(work.request.id))}>
            {t('stage.retry')}
          </OnlineButton>
        )}
        {retry.problem && <FailureLine className="text-label">{retry.problem}</FailureLine>}
        {isNotDone && !inThread && (
          <span className="line-clamp-3 max-w-full break-words text-ink-2">
            {work.answer ? <MentionText comment={work.answer} byAgent authors={authors} /> : t('stage.noReason')}
          </span>
        )}
        {isNotDone && canEdit && (
          <Button size="sm" data-say-again="" onClick={(e) => onSayAgain(e.currentTarget)}>
            {t('stage.sayAgain')}
          </Button>
        )}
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

function AskedSince({ work, isAlways = false }: { work: AgentWork; isAlways?: boolean }) {
  const t = useT()
  const wait = useStore(useShallow((s) => waitSaid(work, s)))
  const words = useClock((now) => waitWords(wait, { now, isAlways }, t))
  return words && <span className="max-w-full break-words text-ink-2">{words}</span>
}
