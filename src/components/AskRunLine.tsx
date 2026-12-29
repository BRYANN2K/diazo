import type { ReactNode } from 'react'
import { askedWork, leftToAsk, stoppedWords, type AskedRun } from '../lib/askedRun'
import { askForComments, useAsking } from '../lib/askAgent'
import { reportLimit } from '../lib/agentUi'
import { useT } from '../lib/i18n'
import { stopRun } from '../lib/runActions'
import { canEditOpenCanvas, useStore } from '../lib/store'
import { cn } from '../lib/utils'
import { OnlineButton } from './OnlineButton'
import type { ElementComment } from '../../shared/types'

/** Stops the whole ask that a comment is in: its tip says how many that is. */
function StopAsk({ run }: { run: AskedRun }) {
  const t = useT()
  const left = run.asked.comments.filter(({ is }) => is === 'on' || is === 'next').length
  return (
    <OnlineButton
      size="sm"
      data-ask-stop=""
      className="flex-none"
      tip={left > 1 ? t('runs.stopTip', { agent: run.agent, count: left }) : undefined}
      onClick={() => void stopRun(run).catch(reportLimit)}
    >
      {t('runs.stop')}
    </OnlineButton>
  )
}

/** Asks the same agent for these comments again, those of the run by default. Not there when
 *  somebody has them all, or solved them. */
export function AskAgain({ run, only }: { run: AskedRun; only?: string }) {
  const t = useT()
  const isAsking = useAsking((s) => s.agent !== null)
  const left = useStore((s) => leftToAsk(run, s.comments).join(' '))
  const ids = left.split(' ').filter((id) => id && (only === undefined || id === only))
  if (!ids.length) return null
  return (
    <OnlineButton
      size="sm"
      data-ask-again=""
      className="flex-none"
      disabled={isAsking}
      onClick={() => void askForComments(run.canvasId, run.agent, ids)}
    >
      {t('runs.askAgain')}
    </OnlineButton>
  )
}

/**
 * The work of an agent on one comment, in the list and in its thread: `children` say who is on
 * it (`AgentLine`), with Stop beside them; once a person stopped it, who did, after how long, and
 * Ask again. The buttons are for who can edit.
 */
export function AskRunLine({
  comment,
  children,
  className,
}: {
  comment: ElementComment
  children?: ReactNode
  className?: string
}) {
  const t = useT()
  const canEdit = useStore(canEditOpenCanvas)
  const runs = useStore((s) => s.runs)
  const work = askedWork(comment, runs)
  if (work?.is === 'stopped') {
    const { title, detail } = stoppedWords(work.run, t)
    return (
      <div data-ask-stopped="" className={cn('flex gap-2 text-label', className)}>
        <span aria-hidden className="mt-1 size-2.5 flex-none bg-ink-2" />
        <div className="flex min-w-0 flex-1 flex-col items-start gap-1 break-words text-ink-2">
          <span className="max-w-full font-medium">{title}</span>
          <span className="max-w-full text-caption">{detail}</span>
          {canEdit && <AskAgain run={work.run} only={comment.id} />}
        </div>
      </div>
    )
  }
  if (!children && !work) return null
  const canStop = work !== undefined && canEdit
  return (
    <div className={cn('flex items-start gap-2 text-label', className)}>
      {/* the first line is level with the middle of the button, which is 44px in a phone's foot */}
      <div className={cn('min-w-0 flex-1', canStop && 'pt-[5px] in-data-phone-foot:pt-[13px]')}>{children}</div>
      {canStop && <StopAsk run={work.run} />}
    </div>
  )
}
