import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import type { ListedRun } from '../../../shared/runList'
import { useClock } from '../../lib/clock'
import { useT, type PlainMessageKey } from '../../lib/i18n'
import { canShow, groupRuns, runsIn, useRunList, viewKey, type RunsShown } from '../../lib/runList'
import { useFrameNames, useRunMoves, useRunPlans } from '../../lib/runFacts'
import { closeRun, openRun, runsScroll, showRuns, useRunsPlace } from '../../lib/runsView'
import { dayWords } from '../../lib/runWords'
import { canEditOpenCanvas, useStore } from '../../lib/store'
import { useWorkspaceName } from '../../lib/workspaceName'
import { cn } from '@/lib/utils'
import { DuelCards } from '../DuelCards'
import { PromptBar } from '../PromptBar'
import { Button } from '../ui/button'
import { Skeleton } from '../ui/skeleton'
import { RunDetail } from './RunDetail'
import { RunRow, type RunRowProps } from './RunRow'
import { RunsFilters } from './RunsFilters'

/**
 * The Runs tab: every piece of agent work on the canvas, whoever does it,
 * with the composer docked under it. A run opens in its place; the list stays
 * behind it, so going back finds the filter, the scroll and the focus where
 * they were.
 */
export function RunsPanel({ canvasId }: { canvasId: string }) {
  const { runId } = useRunsPlace(canvasId)
  const canEdit = useStore(canEditOpenCanvas)
  const listRef = useRef<HTMLDivElement>(null)
  const [cameFrom, setCameFrom] = useState<string>()

  const open = useCallback((id: string) => openRun(canvasId, id), [canvasId])
  const back = () => {
    setCameFrom(runId)
    closeRun(canvasId)
  }
  /* once the list may take focus again, it goes back to the row it left */
  useLayoutEffect(() => {
    if (runId || !cameFrom) return
    const row = listRef.current?.querySelector<HTMLElement>(`[data-run-row="${CSS.escape(cameFrom)}"]`)
    if (row) {
      row.focus({ preventScroll: true })
      row.scrollIntoView({ block: 'nearest' })
    } else listRef.current?.querySelector<HTMLElement>('[data-run-filter][data-state="on"]')?.focus()
  }, [runId, cameFrom])

  return (
    <div className="@container relative flex min-h-0 flex-1 flex-col">
      <div ref={listRef} inert={!!runId} className={cn('flex min-h-0 flex-1 flex-col', runId && 'invisible')}>
        <RunsList canvasId={canvasId} onOpen={open} />
        {/* the composer briefs agents to change frames: editors only */}
        {canEdit && <PromptBar canvasId={canvasId} />}
      </div>
      {runId && <RunDetail key={runId} canvasId={canvasId} runId={runId} onBack={back} />}
    </div>
  )
}

function RunsList({ canvasId, onOpen }: { canvasId: string; onOpen: (runId: string) => void }) {
  const t = useT()
  const { filter, agent } = useRunsPlace(canvasId)
  const { list, snapshot } = useRunList(canvasId)
  const canEdit = useStore(canEditOpenCanvas)
  const shown = useMemo<RunsShown>(() => ({ filter, agent }), [filter, agent])
  const scroller = useRef<HTMLDivElement>(null)

  useEffect(() => list.show(shown), [list, shown])
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollTop = runsScroll.of(canvasId)
  }, [canvasId])
  /* a row's hover outlines its frame on the canvas; leaving the tab lets go */
  useEffect(() => () => useStore.getState().setHoveredLayer(null), [])

  const paging = snapshot.paging[viewKey(shown)]
  const runs = useMemo(() => (canShow(snapshot, shown) ? runsIn(snapshot, shown) : []), [snapshot, shown])
  const show = (next: RunsShown) => {
    showRuns(canvasId, next)
    runsScroll.keep(canvasId, 0)
    if (scroller.current) scroller.current.scrollTop = 0
  }

  return (
    <section aria-label={t('runs.list')} className="flex min-h-0 flex-1 flex-col">
      <RunsFilters
        shown={shown}
        counts={snapshot.counts[agent ?? '']}
        failed={!!paging?.failed}
        runs={snapshot.runs}
        onShow={show}
      />
      <div
        ref={scroller}
        data-runs-scroll=""
        onScroll={(e) => runsScroll.keep(canvasId, e.currentTarget.scrollTop)}
        onKeyDown={moveBetweenRows}
        className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-1.5 pb-1.5"
      >
        {canEdit && <DuelCards canvasId={canvasId} />}
        <RunGroups runs={runs} onOpen={onOpen} />
        <RunsEnd
          key={paging?.cursor ?? ''}
          rows={runs.length}
          read={!!paging?.read}
          older={!!paging?.cursor}
          failed={!!paging?.failed}
          loading={!!paging?.loading}
          shown={shown}
          onMore={() => list.more()}
        />
      </div>
      <RunsFoot today={snapshot.today} waiting={!paging?.read && !paging?.failed} />
    </section>
  )
}

/** Up, Down, Home and End walk the rows; the canvas behind must not hear them. */
function moveBetweenRows(e: KeyboardEvent<HTMLDivElement>) {
  if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key) || e.altKey || e.metaKey || e.ctrlKey) return
  const rows = [...e.currentTarget.querySelectorAll<HTMLElement>('[data-run-row]')]
  const at = rows.findIndex((row) => row === document.activeElement)
  if (at < 0) return
  e.preventDefault()
  e.stopPropagation()
  const to = { ArrowUp: at - 1, ArrowDown: at + 1, Home: 0, End: rows.length - 1 }[e.key] ?? at
  rows[Math.max(0, Math.min(rows.length - 1, to))]?.focus()
}

function RunGroups({ runs: listed, onOpen }: { runs: readonly ListedRun[]; onOpen: (runId: string) => void }) {
  const t = useT()
  const names = useFrameNames()
  const moves = useRunMoves()
  const plans = useRunPlans()
  const [stop, setStop] = useState<string>()
  const { needs, working, days } = useMemo(() => groupRuns(listed), [listed])
  /* the headings turn at midnight, not every second */
  const today = Number(useClock((now) => String(new Date(now).setHours(0, 0, 0, 0))))

  const groups = [
    { key: 'needs', label: t('runs.groupNeeds'), runs: needs },
    { key: 'working', label: t('runs.groupWorking'), runs: working },
    ...days.map(({ day, runs }) => ({ key: String(day), label: dayWords(day, today, t), runs })),
  ].filter((group) => group.runs.length > 0)
  const all = groups.flatMap((group) => group.runs)
  const tabStop = all.some((run) => run.id === stop) ? stop : all[0]?.id

  return groups.map(({ key, label, runs }) => (
    <div
      key={key}
      role="group"
      aria-label={label}
      data-run-group={key}
      onFocus={(e) => setStop((e.target as HTMLElement).dataset.runRow ?? stop)}
      className="flex flex-none flex-col"
    >
      <h3 aria-hidden className="flex h-7 flex-none items-center px-2.5 text-caption font-medium text-ink-3">
        {label}
      </h3>
      {runs.map((run) => {
        const row: RunRowProps = {
          run,
          names,
          moved: moves[run.id],
          plan: plans.has(run.id),
          tabbable: run.id === tabStop,
          onOpen,
        }
        return <RunRow key={run.id} {...row} />
      })}
    </div>
  ))
}

const EMPTY = {
  needs_me: 'runs.emptyNeeds',
  working: 'runs.emptyWorking',
  settled: 'runs.emptyDone',
} as const satisfies Record<string, PlainMessageKey>

/** What stands after the last row: the older runs on their way, why they are
 *  not coming, or that there is nothing to list. */
function RunsEnd({
  rows,
  read,
  older,
  failed,
  loading,
  shown,
  onMore,
}: {
  rows: number
  read: boolean
  older: boolean
  failed: boolean
  loading: boolean
  shown: RunsShown
  onMore: () => void
}) {
  const t = useT()
  const sentinel = useRef<HTMLDivElement>(null)
  const waiting = older && !failed && !loading
  useEffect(() => {
    const end = sentinel.current
    if (!waiting || !end || typeof IntersectionObserver === 'undefined') return
    const near = new IntersectionObserver(([entry]) => entry?.isIntersecting && onMore(), {
      root: end.closest('[data-runs-scroll]'),
      rootMargin: '480px',
    })
    near.observe(end)
    return () => near.disconnect()
  })

  if (failed && (!read || older))
    return (
      <div
        role="alert"
        data-runs-failed=""
        className="flex flex-none items-center gap-1 px-2.5 py-2 text-body text-ink-2"
      >
        {t(rows ? 'runs.olderFailed' : 'runs.loadFailed')}
        <Button variant="bare" size="inline" className="text-body text-action-ink" onClick={onMore}>
          {t('runs.tryAgain')}
        </Button>
      </div>
    )
  if (!read || older)
    return (
      <div ref={sentinel} role="status" data-runs-loading="" className="flex flex-none flex-col">
        <span className="sr-only">{t(rows ? 'runs.olderLoading' : 'runs.loading')}</span>
        {!rows && <span aria-hidden className="h-7" />}
        {Array.from({ length: rows ? 1 : 5 }, (_, i) => (
          <RowSkeleton key={i} index={i} />
        ))}
      </div>
    )
  if (rows) return null
  if (shown.filter || shown.agent)
    return (
      <p data-runs-empty="" className="px-2.5 py-3 text-body text-ink-3">
        {shown.agent ? t('runs.emptyAgent', { agent: shown.agent }) : shown.filter && t(EMPTY[shown.filter])}
      </p>
    )
  return (
    <div key="empty" data-runs-empty="" className="m-auto flex max-w-72 flex-col gap-1 px-4 py-6 text-center">
      <h3 className="text-body font-medium text-ink">{t('runs.emptyTitle')}</h3>
      <p className="text-meta text-ink-3">{t('runs.emptyBody')}</p>
    </div>
  )
}

/** A row's own footprint, so the runs land where the wait was. */
function RowSkeleton({ index }: { index: number }) {
  return (
    <span aria-hidden className="flex h-12 flex-none items-center gap-2.5 px-2.5">
      <Skeleton index={index} className="size-5.5 flex-none" />
      <span className="flex min-w-0 flex-1 flex-col gap-1.5">
        <Skeleton index={index} className="h-3 w-3/5" />
        <Skeleton index={index} className="h-2.5 w-2/5" />
      </span>
      <Skeleton index={index} className="h-3 w-20 flex-none" />
    </span>
  )
}

/** The workspace waits for the count, which would push it aside. */
function RunsFoot({ today, waiting }: { today?: number; waiting: boolean }) {
  const t = useT()
  const name = useWorkspaceName()
  const workspace = today === undefined && waiting ? undefined : name
  return (
    <p
      data-runs-foot=""
      className="flex h-8 flex-none items-center gap-1 border-t border-line-soft px-4 text-meta text-ink-3 tabular-nums"
    >
      {today !== undefined && <span className="flex-none">{t('runs.today', { count: today })}</span>}
      {today !== undefined && workspace && <span aria-hidden>·</span>}
      <span title={workspace} className="min-w-0 truncate">
        {workspace}
      </span>
    </p>
  )
}
