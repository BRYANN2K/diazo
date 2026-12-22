import type { RunState } from '../../../shared/runs'
import { cn } from '@/lib/utils'
import { agentBrandOf, isDiazoAgent } from '../AgentIcon'
import { DiazoMark } from '../Logo'
import { JellyGlyph } from '../abyss/JellyGlyph'
import { initials } from '../ui/avatar'
import { BrandMark } from '../ui/brand-mark'
import { CheckIcon, PlugIcon } from '../ui/icons'

/** A run's state as a small mark, always beside its word. Cyan is for an
 *  agent at work and nothing else. */
export function RunStateMark({ state, className }: { state: RunState; className?: string }) {
  return (
    <span aria-hidden data-run-mark={state} className={cn('grid size-4 flex-none place-items-center', className)}>
      {state === 'done' ? (
        <CheckIcon className="size-3.5 text-ok" />
      ) : state === 'stopped' ? (
        <span className="size-2 bg-ink-3" style={{ borderRadius: 2 }} />
      ) : (
        <span
          className={cn(
            'size-2 rounded-pill',
            state === 'queued' && 'shadow-[inset_0_0_0_1.5px_var(--ink-3)]',
            state === 'running' && 'size-1.5 animate-[agent-pulse_1.6s_ease-in-out_infinite] bg-life',
            state === 'needs_input' && 'bg-warn shadow-[0_0_0_3px_color-mix(in_srgb,var(--warn)_24%,transparent)]',
            state === 'needs_review' && 'bg-signal shadow-[0_0_0_3px_color-mix(in_srgb,var(--signal)_24%,transparent)]',
            state === 'failed' && 'bg-danger shadow-[0_0_0_3px_color-mix(in_srgb,var(--danger)_24%,transparent)]',
          )}
        />
      )}
    </span>
  )
}

/** The agent on a run's row: its brand, Diazo's own mark (the jellyfish only
 *  while it works), or its initials. No name yet: a card left for any outside
 *  agent. */
export function AgentTile({ agent, working = false }: { agent?: string; working?: boolean }) {
  const brand = agent ? agentBrandOf(agent) : undefined
  return (
    <span
      aria-hidden
      data-agent-tile=""
      className="grid size-5.5 flex-none place-items-center overflow-hidden rounded-tag bg-well text-caption font-medium text-ink-2"
    >
      {!agent ? (
        <PlugIcon className="size-3 text-ink-3" />
      ) : brand ? (
        <BrandMark brand={brand} size={13} />
      ) : isDiazoAgent(agent) ? (
        working ? (
          <JellyGlyph size={20} />
        ) : (
          <DiazoMark size={12} />
        )
      ) : (
        initials(agent)
      )}
    </span>
  )
}
