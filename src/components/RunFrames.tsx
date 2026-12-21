import { type ReviewDecision, type RunFrame, type RunState } from '../../shared/runs'
import { useStore } from '../lib/store'
import { useT } from '../lib/i18n'
import { cn } from '@/lib/utils'
import { Button } from './ui/button'

/* The frames a run created or changed, one row each: its name, which goes to
   it, and Keep / Revert while nobody has decided. Under them, both for all of
   them at once. A run that was stopped or failed asks nothing: its frames can
   only be put back. Presentational: LiveRunTimeline reads and decides. */

const QUIET = 'press h-6 flex-none rounded-control px-2 text-meta hover:bg-well'

function goTo(frameId: string) {
  const s = useStore.getState()
  s.select(frameId)
  s.requestFlyTo(frameId)
}

export interface RunFramesProps {
  frames: readonly RunFrame[]
  /** the run's: only one that waits for its review can be kept */
  state: RunState
  /** absent for who can only read */
  onDecide?: (decision: ReviewDecision, frameId?: string) => void
  busy?: boolean
}

export function RunFrames({ frames, state, onDecide, busy = false }: RunFramesProps) {
  const t = useT()
  const pending = frames.filter((frame) => frame.decision === 'pending' && frame.exists)
  const keeps = state === 'needs_review'
  return (
    <div data-run-frames="" className="flex min-w-0 flex-col gap-0.5">
      <ul aria-label={t('panels.runFrames')} className="m-0 flex list-none flex-col p-0">
        {frames.map((frame) => (
          <FrameRow
            key={frame.frameId}
            frame={frame}
            keeps={keeps}
            busy={busy}
            {...(onDecide && pending.includes(frame) ? { onDecide } : {})}
          />
        ))}
      </ul>
      {onDecide && pending.length > 1 && (
        <div className="flex items-center justify-end gap-1">
          {keeps && (
            <Button size="sm" data-run-keep-all="" disabled={busy} onClick={() => onDecide('keep')}>
              {t('panels.runKeepAll')}
            </Button>
          )}
          <Button size="sm" data-run-revert-all="" disabled={busy} onClick={() => onDecide('revert')}>
            {t('panels.runRevertAll')}
          </Button>
        </div>
      )}
    </div>
  )
}

function FrameRow({
  frame,
  keeps,
  busy,
  onDecide,
}: {
  frame: RunFrame
  keeps: boolean
  busy: boolean
  onDecide?: (decision: ReviewDecision, frameId?: string) => void
}) {
  const t = useT()
  const decided =
    frame.decision === 'kept'
      ? t('panels.runFrameKept')
      : frame.decision === 'reverted'
        ? t('panels.runFrameReverted')
        : frame.exists
          ? ''
          : t('panels.runFrameGone')
  const notes = [
    frame.change === 'created' ? t('panels.runFrameNew') : '',
    frame.editedSince && frame.decision === 'pending' ? t('panels.runFrameEdited') : '',
  ].filter(Boolean)
  return (
    <li data-run-frame={frame.decision} className="flex h-7 min-w-0 items-center gap-2 text-meta">
      <Button
        variant="bare"
        size="inline"
        disabled={!frame.exists}
        title={frame.exists ? t('panels.activityGoTo', { name: frame.name }) : frame.name}
        className="block min-w-0 shrink truncate text-left text-meta font-normal text-ink disabled:text-ink-3 disabled:opacity-100"
        onClick={() => goTo(frame.frameId)}
      >
        {frame.name}
      </Button>
      {notes.length > 0 && <span className="min-w-0 truncate text-ink-3">{notes.join(' · ')}</span>}
      <span className="ml-auto flex flex-none items-center gap-0.5">
        {decided && (
          <span
            title={frame.decidedBy ? t('panels.runFrameDecidedBy', { name: frame.decidedBy }) : undefined}
            className="text-ink-3"
          >
            {decided}
          </span>
        )}
        {onDecide && keeps && (
          <Button
            variant="bare"
            size="sm"
            disabled={busy}
            aria-label={t('panels.runKeepFrame', { name: frame.name })}
            className={cn(QUIET, 'text-ink hover:text-ink')}
            onClick={() => onDecide('keep', frame.frameId)}
          >
            {t('panels.runKeep')}
          </Button>
        )}
        {onDecide && (
          <Button
            variant="bare"
            size="sm"
            disabled={busy}
            aria-label={t('panels.runRevertFrame', { name: frame.name })}
            title={frame.change === 'created' ? t('panels.runRevertNewTitle') : t('panels.runRevertTitle')}
            className={cn(QUIET, 'text-ink-2 hover:text-ink')}
            onClick={() => onDecide('revert', frame.frameId)}
          >
            {t('panels.runRevert')}
          </Button>
        )}
      </span>
    </li>
  )
}
