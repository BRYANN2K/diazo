import { memo } from 'react'
import type { ListedRun } from '../../../shared/runList'
import { useClock } from '../../lib/clock'
import { useT } from '../../lib/i18n'
import {
  aboutWords,
  framesLeft,
  runAgent,
  runTitle,
  standingWords,
  whenWords,
  type FrameNames,
  type RunStateEvent,
} from '../../lib/runWords'
import { useStore } from '../../lib/store'
import { cn } from '@/lib/utils'
import { Pressable } from '../ui/pressable'
import { AgentTile, RunStateMark } from './RunMark'

export interface RunRowProps {
  run: ListedRun
  names: FrameNames
  moved?: RunStateEvent
  /** it waits on a plan, not a question */
  plan: boolean
  /** the one row Tab stops at; the arrows move between the others */
  tabbable: boolean
  onOpen: (runId: string) => void
}

/**
 * One run on two lines: who and what on the left, where it stands and since
 * when on the right. The whole row opens its detail; hovering it outlines the
 * frame it is on. Rows out of sight are not laid out, so a thousand scroll
 * like fifty.
 */
export const RunRow = memo(function RunRow({ run, names, moved, plan, tabbable, onOpen }: RunRowProps) {
  const t = useT()
  const title = runTitle(run, t)
  const about = aboutWords(run, names, t)
  const standing = standingWords(run, { moved, plan }, t)
  const when = useClock((now) => whenWords(run, now, moved, t))
  const outline = (on: boolean) => {
    const frameId = framesLeft(run, names).at(-1)
    if (frameId) useStore.getState().setHoveredLayer(on ? { frameId, selector: 'body' } : null)
  }
  return (
    <Pressable
      data-run-row={run.id}
      data-run-state={run.state}
      tabIndex={tabbable ? 0 : -1}
      onClick={() => onOpen(run.id)}
      onPointerEnter={() => outline(true)}
      onPointerLeave={() => outline(false)}
      className="flex h-12 flex-none items-center gap-2.5 rounded-row px-2.5 transition-colors duration-fast [contain-intrinsic-size:auto_48px] [content-visibility:auto] hover:bg-well hover:duration-instant"
    >
      <AgentTile agent={runAgent(run)} working={run.state === 'running'} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span title={title} className="truncate text-body font-medium text-ink">
          {title}
        </span>
        <span title={about} className="truncate text-meta text-ink-3">
          {about}
        </span>
      </span>
      <span className="flex max-w-[46%] flex-none flex-col items-end">
        <span className="flex max-w-full items-center gap-1 text-meta text-ink-2">
          <RunStateMark state={run.state} />
          <span
            title={standing}
            className={cn(
              'truncate tabular-nums',
              run.state === 'running' && 'text-life-ink',
              run.state === 'needs_input' && 'text-caution-ink',
            )}
          >
            {standing}
          </span>
        </span>
        <span title={when} className="max-w-full truncate text-meta text-ink-3 tabular-nums">
          {when}
        </span>
      </span>
    </Pressable>
  )
})
