import * as React from 'react'

import { cn } from '@/lib/utils'

/** how long each step of the agent's work stays up before the next rolls in */
const STEP_MS = 2400

/**
 * 01 Foundations · ThinkingStatus: the agent's live status line, in ink beside
 * the agent's square. A pulsing square and a label that rolls up through the agent's
 * human-readable steps; `done` folds it into a quiet line ("Thought for 12s").
 * Under reduced motion the label still changes, but without the roll or the
 * pulse.
 */
function ThinkingStatus({
  steps,
  done,
  className,
  ...props
}: Omit<React.ComponentProps<'div'>, 'children'> & {
  /** what the agent is doing, newest last; the line shows them in turn */
  steps: string[]
  /** once set, the line rests on this text in ink-3 */
  done?: string
}) {
  const [tick, setTick] = React.useState(0)
  const count = steps.length
  React.useEffect(() => {
    if (done || count < 2) return
    const id = window.setInterval(() => setTick((n) => n + 1), STEP_MS)
    return () => window.clearInterval(id)
  }, [done, count])
  const label = count ? steps[tick % count] : ''
  return (
    <div
      data-slot="thinking-status"
      data-state={done ? 'done' : 'thinking'}
      role="status"
      aria-live="polite"
      className={cn('flex h-[22px] min-w-0 items-center gap-2 text-body', className)}
      {...props}
    >
      <span
        aria-hidden
        className={cn(
          'flex-none',
          done
            ? 'size-2 rounded-full bg-ink-3'
            : 'size-2.5 border border-on-mark bg-life animate-[agent-pulse_1.6s_ease-in-out_infinite]',
        )}
      />
      {done ? (
        <span className="truncate text-ink-3">{done}</span>
      ) : (
        <span className="block h-4.5 min-w-0 overflow-hidden">
          <span
            key={label}
            className="block truncate font-medium text-ink animate-[status-in_var(--dur-base)_var(--ease-out)_both]"
          >
            {label}
          </span>
        </span>
      )}
    </div>
  )
}

export { ThinkingStatus }
