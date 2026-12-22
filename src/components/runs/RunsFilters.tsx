import { useMemo, useState } from 'react'
import { isDiazoAgent } from '../AgentIcon'
import { RUN_FILTERS, type ListedRun, type RunFilter } from '../../../shared/runList'
import { useT, type PlainMessageKey } from '../../lib/i18n'
import type { RunCounts, RunsShown } from '../../lib/runList'
import { Button } from '../ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu'
import { ChevronDownIcon, UsersIcon } from '../ui/icons'
import { Skeleton } from '../ui/skeleton'
import { ToggleChipGroup, ToggleChipItem } from '../ui/toggle-chip'
import { AgentTile } from './RunMark'

type Shown = 'all' | RunFilter

const FILTERS: readonly { id: Shown; label: PlainMessageKey }[] = [
  { id: 'all', label: 'runs.filterAll' },
  { id: 'needs_me', label: 'runs.filterNeedsMe' },
  { id: 'working', label: 'runs.filterWorking' },
  { id: 'settled', label: 'runs.filterDone' },
]

const countOf = (counts: RunCounts, id: Shown) =>
  id === 'all' ? (Object.keys(RUN_FILTERS) as RunFilter[]).reduce((sum, filter) => sum + counts[filter], 0) : counts[id]

/** Diazo's own roles first, then the agents people connected. */
function agentsOf(runs: readonly ListedRun[], chosen: string | undefined): string[] {
  const names = new Set(runs.map((run) => run.agent).filter(Boolean))
  if (chosen) names.add(chosen)
  const outside = (name: string) => (isDiazoAgent(name) ? 0 : 1)
  return [...names].sort((a, b) => outside(a) - outside(b) || a.localeCompare(b))
}

/** What the list shows: a state with its count, and one agent or all. The
 *  counts are the server's; the last ones stay up while others are read. */
export function RunsFilters({
  shown,
  counts,
  failed,
  runs,
  onShow,
}: {
  shown: RunsShown
  counts?: RunCounts
  /** the counts could not be read: the filters work without them */
  failed: boolean
  runs: readonly ListedRun[]
  onShow: (shown: RunsShown) => void
}) {
  const t = useT()
  const [held, setHeld] = useState(counts)
  if (counts && counts !== held) setHeld(counts)
  const agents = useMemo(() => agentsOf(runs, shown.agent), [runs, shown.agent])
  const { filter, agent } = shown

  return (
    <div className="flex h-11 flex-none items-center gap-1 px-3">
      {held || failed ? (
        <ToggleChipGroup
          aria-label={t('runs.filters')}
          value={filter ?? 'all'}
          onValueChange={(next) => onShow({ agent, filter: next === 'all' ? undefined : (next as RunFilter) })}
          className="min-w-0 flex-nowrap gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {FILTERS.map(({ id, label }) => (
            <ToggleChipItem
              key={id}
              value={id}
              size="sm"
              data-run-filter={id}
              className="h-6.5 flex-none gap-1.5 whitespace-nowrap border-transparent bg-transparent py-0 pr-1.5 pl-2.5 font-normal data-[state=on]:border-transparent data-[state=on]:bg-well data-[state=on]:font-medium"
            >
              {t(label)}
              {held && (
                /* room for two figures, so 9 becoming 10 moves nothing */
                <span data-run-count="" className="min-w-[2ch] text-meta font-normal text-ink-3 tabular-nums">
                  {countOf(held, id)}
                </span>
              )}
            </ToggleChipItem>
          ))}
        </ToggleChipGroup>
      ) : (
        <Skeleton className="h-6.5 w-64 max-w-full rounded-row" />
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="bare"
            data-run-agent=""
            aria-label={t('runs.agentFilter', { agent: agent ?? t('runs.agentAll') })}
            className="ml-auto h-6.5 min-w-0 flex-none gap-1 rounded-row px-2 text-label font-normal text-ink-2 hover:bg-well hover:text-ink"
          >
            {/* a narrow panel keeps the room for the counts */}
            <span className="hidden max-w-40 truncate @min-[460px]:block">{agent ?? t('runs.agentAll')}</span>
            <span className="grid size-5 place-items-center @min-[460px]:hidden">
              {agent ? <AgentTile agent={agent} /> : <UsersIcon className="size-3.5" />}
            </span>
            <ChevronDownIcon className="size-3 flex-none text-ink-3" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent width="md" align="end">
          <DropdownMenuRadioGroup
            value={agent ?? ''}
            onValueChange={(next) => onShow({ filter, agent: next || undefined })}
          >
            <DropdownMenuRadioItem value="">{t('runs.agentAll')}</DropdownMenuRadioItem>
            {agents.map((name) => (
              <DropdownMenuRadioItem key={name} value={name}>
                <span title={name} className="block min-w-0 truncate">
                  {name}
                </span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
