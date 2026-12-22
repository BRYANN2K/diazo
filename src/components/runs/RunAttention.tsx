import { useEffect, useRef } from 'react'
import { openAsk, type Run, type RunEvent } from '../../../shared/runs'
import { useT } from '../../lib/i18n'
import { answerRun } from '../../lib/runSync'
import { useStore } from '../../lib/store'
import { useRunReview } from '@/hooks/use-run-review'
import { RunFrames } from '../RunFrames'
import { RunQuestion } from '../RunQuestion'
import { RunReviewNotes } from '../RunReviewNotes'
import { Button } from '../ui/button'

/**
 * What a run leaves the person, in the one place its detail keeps for it: the
 * question to answer, the plan to approve (in the chat, which holds it), or
 * the frames to keep or revert. A stopped or failed run only offers the way
 * back. Nothing to do, nothing here.
 */
export function RunAttention({
  run,
  events,
  canEdit,
  focus,
  keepFocus,
}: {
  run: Run
  events: readonly RunEvent[]
  canEdit: boolean
  /** put the keyboard on the question when it shows */
  focus: boolean
  /** a decision takes its own button away: where the keyboard goes then */
  keepFocus: () => void
}) {
  const t = useT()
  const review = useRunReview(run, events)
  const box = useRef<HTMLDivElement>(null)
  const ask = run.state === 'needs_input' ? openAsk(events) : undefined
  const asks = ask?.type
  useEffect(() => {
    if (!focus || !asks) return
    box.current
      ?.querySelector<HTMLElement>('[data-run-option]:enabled, [data-run-answer], [data-run-plan]')
      ?.focus({ preventScroll: true })
  }, [focus, asks])

  useEffect(keepFocus)

  if (!ask && !review.frames.length && !review.failed) return null
  return (
    <div
      ref={box}
      data-run-attention={asks ?? 'frames'}
      className="mx-3 mb-2 flex max-h-[45%] flex-none flex-col gap-1.5 overflow-y-auto overscroll-contain rounded-row px-3 py-2.5 shadow-ring"
    >
      {ask?.type === 'question' && (
        <RunQuestion
          key={ask.payload.id}
          question={ask.payload}
          {...(canEdit ? { onAnswer: (given) => answerRun(run.id, given) } : {})}
        />
      )}
      {ask?.type === 'plan' && (
        <>
          <p className="m-0 text-body text-ink">{t('runs.plan')}</p>
          <Button
            size="sm"
            data-run-plan=""
            className="self-start"
            onClick={() => useStore.getState().setPanelTab('chat')}
          >
            {t('runs.openChat')}
          </Button>
        </>
      )}
      {review.frames.length > 0 && (
        <RunFrames
          frames={review.frames}
          state={run.state}
          busy={review.busy}
          {...(canEdit ? { onDecide: review.decide } : {})}
        />
      )}
      <RunReviewNotes review={review} />
    </div>
  )
}
