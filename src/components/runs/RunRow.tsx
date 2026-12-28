import { memo } from 'react'
import type { ListedRun } from '../../../shared/runList'
import { useClock } from '../../lib/clock'
import { commentOn, isAsked } from '../../lib/askedRun'
import { useT } from '../../lib/i18n'
import {
  aboutWords,
  framesLeft,
  runTitle,
  standingWords,
  whenWords,
  type FrameNames,
  type Reader,
  type RunTold,
} from '../../lib/runWords'
import { useStore } from '../../lib/store'
import { cn } from '@/lib/utils'
import { Pressable } from '../ui/pressable'
import { useNobodyCame } from './NobodyCame'
import { useAskedLabels } from './RunComments'
import { RunStateMark, RunTile } from './RunMark'
import { RunTitle } from './RunTitle'
import { runTone } from '../../lib/runTone'

export interface RunRowProps {
  run: ListedRun
  names: FrameNames
  told: RunTold | undefined
  reader: Reader
  /** the one row Tab stops at; the arrows move between the others */
  tabbable: boolean
  onOpen: (runId: string) => void
}

/** The small text of a row goes one step darker on its fill. */
const QUIET =
  'text-ink-3 transition-colors duration-fast group-hover/run:text-ink-2 group-focus-visible/run:text-ink-2 group-hover/run:duration-instant'

/**
 * One run on two lines: what and who on the left, where it stands and since
 * when on the right. The whole row opens it; hovering it outlines the frame it
 * is on. Rows out of sight are not laid out, so a thousand scroll like fifty.
 */
export const RunRow = memo(function RunRow({ run, names, told, reader, tabbable, onOpen }: RunRowProps) {
  const t = useT()
  const title = runTitle(run, reader, t)
  const labels = useAskedLabels(isAsked(run) ? run : undefined)
  const on = isAsked(run) && run.state === 'running' ? commentOn(run) : undefined
  const nobody = useNobodyCame(run, reader.meId)
  const about = aboutWords(run, names, reader, t, nobody?.title ?? (on && labels.get(on.id)))
  const standing = standingWords(run, told, reader, t)
  const when = useClock((now) => whenWords(run, told, now, t))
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
      className="group/run flex h-12 flex-none items-center gap-3 rounded-control px-3 transition-colors duration-fast [contain-intrinsic-size:auto_48px] [content-visibility:auto] hover:bg-fill hover:duration-instant focus-visible:bg-fill in-data-right-column:@max-[420px]:h-auto in-data-right-column:@max-[420px]:flex-wrap in-data-right-column:@max-[420px]:gap-y-px in-data-right-column:@max-[420px]:py-1.5 in-data-right-column:@max-[420px]:[contain-intrinsic-size:auto_66px]"
    >
      <RunTile run={run} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span title={title} className="truncate text-body font-medium text-ink">
          <RunTitle run={run} title={title} reader={reader} />
        </span>
        <span
          title={nobody ? `${about}. ${nobody.detail}` : about}
          className={cn(
            'truncate text-meta in-data-right-column:@max-[420px]:break-words in-data-right-column:@max-[420px]:whitespace-normal',
            QUIET,
          )}
        >
          {about}
          {/* its line wraps in the column, and has no room for more elsewhere */}
          {nobody && <span className="hidden in-data-right-column:@max-[420px]:inline">. {nobody.detail}</span>}
        </span>
      </span>
      {/* in a narrow column, a line of its own under the two others: no word of
          a state is cut */}
      <span className="flex max-w-[46%] flex-none flex-col items-end gap-px in-data-right-column:@max-[420px]:max-w-full in-data-right-column:@max-[420px]:basis-full in-data-right-column:@max-[420px]:flex-row in-data-right-column:@max-[420px]:items-center in-data-right-column:@max-[420px]:justify-between in-data-right-column:@max-[420px]:flex-wrap in-data-right-column:@max-[420px]:gap-x-2 in-data-right-column:@max-[420px]:pl-10">
        <span className="flex max-w-full items-center gap-1 text-meta text-ink-2">
          <RunStateMark state={run.state} />
          <span
            title={standing}
            className={cn(
              'truncate tabular-nums in-data-right-column:@max-[420px]:break-words in-data-right-column:@max-[420px]:whitespace-normal',
              runTone(run.state),
            )}
          >
            {standing}
          </span>
        </span>
        <span title={when} className={cn('max-w-full truncate text-meta tabular-nums', QUIET)}>
          {when}
        </span>
      </span>
    </Pressable>
  )
})
