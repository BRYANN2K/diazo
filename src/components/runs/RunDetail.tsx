import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { formatCost, formatTokens } from '../../../shared/agentRuns'
import type { ListedRun } from '../../../shared/runList'
import { isOpen, type Run, type RunEvent } from '../../../shared/runs'
import { formatClock } from '../../lib/agentUi'
import { api } from '../../lib/api'
import { useClock } from '../../lib/clock'
import { effortLabel } from '../../lib/effortLabels'
import { goToFrames } from '../../lib/goToFrames'
import { useT } from '../../lib/i18n'
import { actionProblem, retryRun, stopRun } from '../../lib/runActions'
import { useFrameNames } from '../../lib/runFacts'
import { runLines } from '../../lib/runLines'
import { useRunList } from '../../lib/runList'
import { useRunStory } from '../../lib/runStory'
import { useRunsPlace } from '../../lib/runsView'
import {
  agentWords,
  frameWords,
  framesLeft,
  isRetryable,
  isStoppable,
  lastState,
  minuteWords,
  outcomeWords,
  placeWords,
  runAgent,
  runLasted,
  runModel,
  runTitle,
  standingWords,
  stepOn,
  waitsOnPlan,
} from '../../lib/runWords'
import { canEditOpenCanvas, useStore } from '../../lib/store'
import { useWorkspaceName } from '../../lib/workspaceName'
import { cn } from '@/lib/utils'
import { Button } from '../ui/button'
import { Skeleton } from '../ui/skeleton'
import { RunAttention } from './RunAttention'
import { RunEvents } from './RunEvents'
import { AgentTile, RunStateMark } from './RunMark'
import { RunRoute } from './RunRoute'

/**
 * One run, in the place of the list: who did it and on what, what it took,
 * what it leaves the person, everything that happened, and what can be done
 * with it now. Live while the run is.
 */
export function RunDetail({ canvasId, runId, onBack }: { canvasId: string; runId: string; onBack: () => void }) {
  const t = useT()
  const story = useRunStory(runId)
  const { snapshot } = useRunList(canvasId)
  const { toAnswer = false } = useRunsPlace(canvasId)
  const canEdit = useStore(canEditOpenCanvas)
  const listed = snapshot.runs.find((held) => held.id === runId)
  const run = story.run ?? listed
  const crumb = useRef<HTMLButtonElement>(null)
  /* opened to answer, the question takes the keyboard (RunAttention) */
  useEffect(() => {
    if (!toAnswer) crumb.current?.focus({ preventScroll: true })
  }, [toAnswer])
  const { ref: box, keep, ...focusIn } = useKeptFocus(crumb)

  return (
    <section
      ref={box}
      {...focusIn}
      aria-label={t('runs.detail', { title: run ? runTitle(run, t) : runId })}
      data-run-detail={run?.state ?? ''}
      onKeyDown={(e) => {
        /* a menu or a field that used Esc for itself has said so */
        if (e.key !== 'Escape' || e.defaultPrevented) return
        e.preventDefault()
        e.stopPropagation()
        onBack()
      }}
      className="absolute inset-0 flex flex-col"
    >
      <nav className="flex h-10 flex-none items-center gap-1 px-2.5 text-body">
        <Button
          ref={crumb}
          variant="bare"
          size="sm"
          data-run-back=""
          className="px-1.5 text-body font-normal"
          onClick={onBack}
        >
          {t('runs.back')}
        </Button>
        <span aria-hidden className="text-ink-3">
          /
        </span>
        <span title={run && runTitle(run, t)} className="min-w-0 flex-1 truncate px-1 text-ink-3">
          {run && runTitle(run, t)}
        </span>
        <code title={runId} className="hidden flex-none px-1.5 text-caption text-ink-3 @min-[460px]:block">
          {runId}
        </code>
      </nav>
      {run ? (
        <>
          <RunHead run={run} events={story.events} place={listed} />
          <RunFigures run={run} events={story.events} canEdit={canEdit} />
          <RunAttention run={run} events={story.events} canEdit={canEdit} focus={toAnswer} keepFocus={keep} />
          <RunStoryLines run={run} story={story} />
          <RunActions run={run} runs={snapshot.runs} canEdit={canEdit} />
        </>
      ) : story.failed || story.gone ? (
        <p role="alert" className="flex items-center gap-1 px-4 py-2 text-body text-ink-2">
          {t(story.gone ? 'runs.detailGone' : 'runs.detailFailed')}
          {!story.gone && (
            <Button variant="bare" size="inline" className="text-body text-action-ink" onClick={story.retry}>
              {t('runs.tryAgain')}
            </Button>
          )}
        </p>
      ) : (
        <div aria-hidden className="flex flex-col gap-3 px-4 py-2">
          <Skeleton className="h-9 w-3/5" />
          <Skeleton className="h-14 w-full rounded-row" />
        </div>
      )}
    </section>
  )
}

/** A button that did its work leaves (an answer, Keep, Stop): the keyboard
 *  goes to the next thing to decide on, else to the way back, never out of the
 *  run. Someone who left for the canvas is not called back. */
function useKeptFocus(fallback: React.RefObject<HTMLElement | null>) {
  const ref = useRef<HTMLElement>(null)
  const inside = useRef(false)
  const keep = useCallback(() => {
    if (!inside.current || document.activeElement !== document.body) return
    const next = ref.current?.querySelector<HTMLElement>('[data-run-attention] button:enabled')
    ;(next ?? fallback.current)?.focus({ preventScroll: true })
  }, [fallback])
  useEffect(keep)
  return {
    ref,
    keep,
    onFocus: () => {
      inside.current = true
    },
    onBlur: (e: React.FocusEvent<HTMLElement>) => {
      /* a control that is switched off or taken away blurs too, but was not left */
      const gone = !e.target.isConnected || e.target.matches(':disabled')
      if (!gone) inside.current = e.currentTarget.contains(e.relatedTarget)
    },
  }
}

function RunHead({ run, events, place }: { run: Run; events: readonly RunEvent[]; place?: ListedRun }) {
  const t = useT()
  const names = useFrameNames()
  const when = useClock((now) =>
    t(run.startedAt === undefined ? 'runs.opened' : 'runs.started', {
      time: minuteWords(run.startedAt ?? run.createdAt, now),
    }),
  )
  const title = runTitle(run, t)
  const about = [agentWords(run, t), frameWords(run, names, t), when].filter(Boolean).join(' · ')
  const under =
    run.state === 'queued'
      ? placeWords({ ...run, queuePosition: place?.queuePosition }, t)
      : (stepOn(run)?.label ?? outcomeWords(run, t))
  return (
    <header className="flex flex-none items-start gap-2.5 px-4 pb-2.5">
      <span className="mt-1.5">
        <AgentTile agent={runAgent(run)} working={run.state === 'running'} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col">
        <h3 title={title} className="m-0 line-clamp-2 text-body font-medium break-words text-ink">
          {title}
        </h3>
        <p title={about} className="m-0 truncate text-meta text-ink-3">
          {about}
        </p>
        {/* its line in the timeline may be a thousand events down */}
        {run.state === 'failed' && run.error && (
          <p data-run-why="" title={run.error} className="m-0 line-clamp-3 pt-1 text-meta break-words text-ink-2">
            {run.error}
          </p>
        )}
      </div>
      <p role="status" className="m-0 flex max-w-[46%] flex-none flex-col items-end text-meta text-ink-2">
        <span className="flex max-w-full items-center gap-1">
          <RunStateMark state={run.state} />
          <span
            data-run-standing=""
            className={cn(
              'truncate tabular-nums',
              run.state === 'running' && 'text-life-ink',
              run.state === 'needs_input' && 'text-caution-ink',
            )}
          >
            {standingWords(run, { moved: lastState(events), plan: waitsOnPlan(events) }, t)}
          </span>
        </span>
        {under && (
          <span title={under} className="max-w-full truncate text-ink-3">
            {under}
          </span>
        )}
      </p>
    </header>
  )
}

/** What the run took. A figure nobody gave is not there. */
function RunFigures({ run, events, canEdit }: { run: Run; events: readonly RunEvent[]; canEdit: boolean }) {
  const t = useT()
  const lasted = useClock((now) => {
    const ms = runLasted(run, now, lastState(events))
    return ms === undefined ? '' : formatClock(ms)
  })
  const model = runModel(run)
  const figures: [string, string | undefined][] = [
    [t('runs.model'), model],
    [t('runs.duration'), lasted],
    [
      t('runs.tokens'),
      run.tokensIn || run.tokensOut
        ? t('runs.tokensValue', { in: formatTokens(run.tokensIn), out: formatTokens(run.tokensOut) })
        : undefined,
    ],
    [t('runs.cost'), canEdit && run.costUsd !== undefined ? formatCost(run.costUsd) : undefined],
    [t('runs.effort'), run.effort && effortLabel(run.effort, undefined, t)],
  ]
  const given = figures.filter(([, value]) => value)
  if (!given.length) return null
  return (
    <dl
      data-run-figures=""
      className="mx-3 mb-2 flex flex-none flex-wrap gap-x-7 gap-y-1.5 rounded-row bg-well px-3 py-2 @max-[460px]:gap-x-5"
    >
      {given.map(([label, value]) => (
        <div key={label} className="flex max-w-full min-w-0 flex-col">
          <dt className="text-meta text-ink-3">{label}</dt>
          <dd title={value} className="m-0 truncate text-body text-ink tabular-nums">
            {value}
          </dd>
        </div>
      ))}
    </dl>
  )
}

/** Close enough to the end to follow what comes next. */
const NEAR_END = 32

function RunStoryLines({ run, story }: { run: Run; story: ReturnType<typeof useRunStory> }) {
  const t = useT()
  const names = useFrameNames()
  const lines = useMemo(() => runLines(story.events, run, t), [story.events, run, t])
  const scroller = useRef<HTMLDivElement>(null)
  /* a run at work is read from its last line, a finished one from its first */
  const [startsAtEnd] = useState(() => isOpen(run.state))
  const following = useRef(startsAtEnd)
  const [away, setAway] = useState(false)

  const toEnd = () => {
    const box = scroller.current
    if (box) box.scrollTop = box.scrollHeight
  }
  useLayoutEffect(() => {
    if (following.current) toEnd()
  }, [lines])
  /* a line that folds, or is measured once in sight, moves the end */
  useEffect(() => {
    const box = scroller.current
    if (!box?.firstElementChild || typeof ResizeObserver === 'undefined') return
    const grown = new ResizeObserver(() => {
      if (following.current) toEnd()
    })
    grown.observe(box.firstElementChild)
    grown.observe(box)
    return () => grown.disconnect()
  }, [])

  return (
    <>
      <div className="flex h-7 flex-none items-center gap-1 px-4 text-meta text-ink-3 tabular-nums">
        <h4 className="m-0 font-normal">
          {t('runs.timeline')}
          {story.read && ` · ${t('runs.events', { count: lines.length })}`}
        </h4>
        {away && isOpen(run.state) && (
          <Button
            variant="bare"
            size="inline"
            className="ml-auto text-meta font-normal text-ink-2 hover:text-ink"
            onClick={() => {
              following.current = true
              setAway(false)
              toEnd()
            }}
          >
            {t('runs.latest')}
          </Button>
        )}
      </div>
      <div
        ref={scroller}
        data-run-story=""
        tabIndex={0}
        role="region"
        aria-label={t('runs.timeline')}
        onScroll={(e) => {
          const { scrollHeight, scrollTop, clientHeight } = e.currentTarget
          following.current = scrollHeight - scrollTop - clientHeight < NEAR_END
          setAway(!following.current)
        }}
        onKeyDown={(e) => {
          /* the arrows scroll the timeline, not the selected frame */
          if (e.key.startsWith('Arrow') || e.key === 'Home' || e.key === 'End') e.stopPropagation()
        }}
        className="min-h-24 flex-1 overflow-y-auto overscroll-contain px-4 pb-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-signal"
      >
        <div>
          <RunEvents lines={lines} names={names} writing={run.state === 'running'} />
          {story.failed ? (
            <p role="alert" className="m-0 flex items-center gap-1 py-1.5 text-body text-ink-2">
              {t('runs.timelineFailed')}
              <Button variant="bare" size="inline" className="text-body text-action-ink" onClick={story.retry}>
                {t('runs.tryAgain')}
              </Button>
            </p>
          ) : !story.read ? (
            <div role="status" className="flex flex-col">
              <span className="sr-only">{t('runs.timelineLoading')}</span>
              {Array.from({ length: lines.length ? 1 : 4 }, (_, i) => (
                <span key={i} aria-hidden className="flex h-8 items-center gap-2">
                  <Skeleton index={i} className="h-3 w-14" />
                  <Skeleton index={i} className="size-4" />
                  <Skeleton index={i} className="h-3 w-2/5" />
                </span>
              ))}
            </div>
          ) : (
            !lines.length && (
              <p className="m-0 py-1.5 text-body text-ink-3">
                {t(isOpen(run.state) ? 'runs.timelineEmpty' : 'runs.timelineNone')}
              </p>
            )
          )}
        </div>
      </div>
    </>
  )
}

function RunActions({ run, runs, canEdit }: { run: Run; runs: readonly ListedRun[]; canEdit: boolean }) {
  const t = useT()
  const names = useFrameNames()
  const workspace = useWorkspaceName()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string>()
  const left = framesLeft(run, names)
  const { taskId } = run

  const act = async (work: Promise<unknown>) => {
    setBusy(true)
    setProblem(undefined)
    try {
      await work
    } catch (err) {
      setProblem(actionProblem(err, t))
    }
    setBusy(false)
  }

  const stops = canEdit && isStoppable(run)
  const retries = canEdit && isRetryable(run)
  const routes = canEdit && run.state === 'queued' && run.kind === 'task' && taskId
  if (!stops && !retries && !routes && !left.length && !workspace) return null
  return (
    <footer className="flex flex-none flex-col border-t border-line-soft px-3 py-2">
      {problem && (
        <p role="alert" data-run-problem="" className="m-0 px-1 pb-1.5 text-meta break-words text-danger">
          {problem}
        </p>
      )}
      <div className="flex min-w-0 items-center gap-1.5">
        {stops && (
          <Button data-run-stop="" disabled={busy} onClick={() => void act(stopRun(run))}>
            {run.state !== 'queued' && <span aria-hidden className="size-2 bg-current" />}
            {t(run.state === 'queued' ? 'runs.cancel' : 'runs.stop')}
          </Button>
        )}
        {retries && (
          <Button data-run-retry="" disabled={busy} onClick={() => void act(retryRun(run))}>
            {t('runs.retry')}
          </Button>
        )}
        {routes && (
          <RunRoute
            run={run}
            runs={runs}
            disabled={busy}
            onRoute={(route) => void act(api.setCardRoute(run.canvasId, taskId, route))}
          />
        )}
        {left.length > 0 && (
          <Button variant="ghost" data-run-open="" onClick={() => goToFrames(left)}>
            {t(left.length > 1 ? 'runs.openFrames' : 'runs.openFrame')}
          </Button>
        )}
        <span title={workspace} className="ml-auto min-w-0 truncate pr-1 text-meta text-ink-3">
          {workspace}
        </span>
      </div>
    </footer>
  )
}
