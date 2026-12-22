import { useLayoutEffect, useRef, useState, useSyncExternalStore, type FocusEvent, type ReactNode } from 'react'
import type { ListedRun } from '../../../shared/runList'
import type { Run, RunState } from '../../../shared/runs'
import { formatClock } from '../../lib/agentUi'
import { useClock } from '../../lib/clock'
import { goToFrames } from '../../lib/goToFrames'
import { useT, type Translate } from '../../lib/i18n'
import { actionProblem, retryRun, stopRun } from '../../lib/runActions'
import { CARDS_SHOWN, RunCards, type RunCard } from '../../lib/runCards'
import { useFrameNames, useRunMoves, useRunPlans } from '../../lib/runFacts'
import { useRunList } from '../../lib/runList'
import { closeRun, openRun } from '../../lib/runsView'
import {
  agentWords,
  framesLeft,
  isRetryable,
  isStoppable,
  outcomeWords,
  placeWords,
  runAgent,
  runLasted,
  runSince,
  runTitle,
  stateWords,
  stepOn,
  type RunStateEvent,
} from '../../lib/runWords'
import { canEditOpenCanvas, useStore } from '../../lib/store'
import { timeAgo } from '../../lib/time'
import { cn } from '@/lib/utils'
import { JellyGlyph } from '../abyss/JellyGlyph'
import { RunStateMark } from '../runs/RunMark'
import { Button } from '../ui/button'
import { IconButton } from '../ui/icon-button'
import { XIcon } from '../ui/icons'
import { Pressable } from '../ui/pressable'

/* The agents' runs, stacked 8px above the bar (Abyss rule 3): a 48px glass
   card per run, two at most, then "n more", which opens Runs. A title, a line
   of meta, the state as a mark, one quiet action. Which runs have one and
   for how long is in src/lib/runCards.ts. */

/** The stack is looked at while the pointer or the keyboard is on it. A press
 *  leaves the focus where it was made: only the keyboard's own counts. */
function useLookedAt(stack: RunCards) {
  const ref = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    /* what goes takes no leave and no blur with it */
    const section = ref.current
    if (!section) stack.hold('pointed at', false)
    if (!section?.contains(document.activeElement)) stack.hold('focused', false)
  })
  return {
    ref,
    onPointerEnter: () => stack.hold('pointed at', true),
    onPointerLeave: () => stack.hold('pointed at', false),
    onFocus: (e: FocusEvent<HTMLElement>) => stack.hold('focused', e.target.matches(':focus-visible')),
    onBlur: () => stack.hold('focused', false),
  }
}

/** Opens Ask on the Runs tab, or on the chat for a plan. */
export type OpenAsk = (tab: 'tasks' | 'chat') => void

function useRunCards(): { cards: readonly RunCard[]; stack: RunCards } {
  const [stack] = useState(() => new RunCards())
  const cards = useSyncExternalStore(stack.subscribe, stack.getSnapshot)
  useLayoutEffect(() => {
    stack.hear(useStore.getState().runs)
    const seen = () => stack.hold('unseen', document.hidden)
    seen()
    document.addEventListener('visibilitychange', seen)
    const unhear = useStore.subscribe((s, before) => {
      if (s.runHeard && s.runHeard !== before.runHeard) stack.hear([s.runHeard])
      /* `init` replaces the rows: what it no longer lists is not open */
      if (s.runs !== before.runs) stack.hear(s.runs, { all: true })
    })
    return () => {
      document.removeEventListener('visibilitychange', seen)
      unhear()
      stack.hold('unseen', true)
    }
  }, [stack])
  return { cards, stack }
}

export function RunCardStack({
  canvasId,
  hidden,
  onOpenAsk,
  className,
}: {
  canvasId: string
  /** Ask is open, or marking up: the stack keeps its count out of sight */
  hidden: boolean
  onOpenAsk: OpenAsk
  className?: string
}) {
  const t = useT()
  const { cards, stack } = useRunCards()
  const lookedAt = useLookedAt(stack)
  const canEdit = useStore(canEditOpenCanvas)
  const moves = useRunMoves()
  const plans = useRunPlans()
  if (hidden || !cards.length) return null
  const shown = cards.slice(0, CARDS_SHOWN)
  const more = cards.length - shown.length
  const pill = 'glass pointer-events-auto flex h-6 items-center self-center rounded-pill px-2.5 text-meta text-ink-2'
  return (
    <section
      aria-label={t('runs.cards')}
      data-run-cards=""
      {...lookedAt}
      className={cn(
        /* on a phone the stack keeps to the left and leaves the zoom pill
           its corner above the bar's right end */
        'pointer-events-none flex w-[min(340px,calc(100vw-16px))] flex-col gap-1.5 max-sm:w-[min(340px,calc(100vw-88px))] max-sm:self-start',
        className,
      )}
    >
      {more > 0 &&
        (canEdit ? (
          <Pressable
            layout="inline"
            focus="ring"
            data-runs-more=""
            title={t('runs.moreHint')}
            onClick={() => {
              closeRun(canvasId)
              onOpenAsk('tasks')
            }}
            className={cn(pill, 'press hover:text-ink')}
          >
            {t('runs.more', { count: more })}
          </Pressable>
        ) : (
          <span className={pill}>{t('runs.more', { count: more })}</span>
        ))}
      {shown.map(({ run, leaving }) => (
        <RunCardView
          key={run.id}
          canvasId={canvasId}
          run={run}
          leaving={leaving}
          canEdit={canEdit}
          moved={moves[run.id]}
          plan={plans.has(run.id)}
          onDismiss={() => stack.dismiss(run.id)}
          onOpenAsk={onOpenAsk}
        />
      ))}
    </section>
  )
}

interface CardProps {
  canvasId: string
  run: ListedRun
  leaving: boolean
  canEdit: boolean
  moved?: RunStateEvent
  plan: boolean
  onDismiss: () => void
  onOpenAsk: OpenAsk
}

/** "Diazo · step 3 of 5 · 0:42", "Claude Code for Alex · 2m ago" */
function metaWords({ run, moved, plan }: CardMetaProps, now: number, t: Translate) {
  const agent = runAgent(run) ?? t('runs.outsideAgent')
  const on = stepOn(run)
  const lasted = runLasted(run, now, moved)
  const clock = lasted === undefined ? '' : formatClock(lasted)
  const since = timeAgo(runSince(run, moved), now)
  const parts: Record<RunState, string[]> = {
    queued: [agent, placeWords(run, t) || t('runs.queued')],
    running: [agent, on ? t('runs.cardStep', { ...on }) : '', clock],
    needs_input: [agent, plan ? stateWords(run, { plan }, t) : t('runs.cardAsked', { time: since })],
    needs_review: [agentWords(run, t), since],
    done: [agent, outcomeWords(run, t), clock],
    failed: [agent, run.error ?? t('runs.failed'), clock],
    stopped: [agent, stateWords(run, { moved }, t), clock],
  }
  return parts[run.state].filter(Boolean).join(' · ')
}

type CardMetaProps = Pick<CardProps, 'run' | 'moved' | 'plan'>

function CardMeta(props: CardMetaProps) {
  const t = useT()
  const meta = useClock((now) => metaWords(props, now, t))
  const { run, moved, plan } = props
  return (
    <span data-run-card-meta="" title={meta} className="truncate text-meta text-ink-2 tabular-nums">
      {/* the mark says it to the eye */}
      <span className="sr-only">{stateWords(run, { moved, plan }, t)} · </span>
      {meta}
    </span>
  )
}

/** A place in line comes from the runs list, which is read only while a card
 *  on screen shows one. */
function QueuedMeta({ canvasId, run }: { canvasId: string; run: Run }) {
  const { snapshot } = useRunList(canvasId)
  const place = snapshot.runs.find((listed) => listed.id === run.id)?.queuePosition
  return <CardMeta run={{ ...run, queuePosition: place }} plan={false} />
}

/** One card, whatever its state. */
export function RunCardView({ canvasId, run, leaving, canEdit, moved, plan, onDismiss, onOpenAsk }: CardProps) {
  const t = useT()
  const names = useFrameNames()
  const [busy, setBusy] = useState(false)
  const title = runTitle(run, t)
  const left = framesLeft(run, names)
  const { state } = run

  const detail = (toAnswer = false) => {
    openRun(canvasId, run.id, { toAnswer })
    onOpenAsk('tasks')
  }
  const act = (work: Promise<unknown>) => {
    setBusy(true)
    void work
      .catch((err: unknown) => {
        const problem = actionProblem(err, t)
        if (problem) useStore.getState().pushNotice(problem)
      })
      .finally(() => setBusy(false))
  }

  const actions: Record<RunState, ReactNode> = {
    queued: isStoppable(run) && (
      <CardAction disabled={busy} onClick={() => act(stopRun(run))}>
        {t('runs.cancel')}
      </CardAction>
    ),
    running: isStoppable(run) && (
      <CardAction disabled={busy} onClick={() => act(stopRun(run))}>
        <span aria-hidden className="size-1.5 bg-current" />
        {t('runs.stop')}
      </CardAction>
    ),
    needs_input: (
      <CardAction tone="action" onClick={() => (plan ? onOpenAsk('chat') : detail(true))}>
        {t('runs.answer')}
      </CardAction>
    ),
    needs_review: (
      <CardAction tone="action" onClick={() => detail()}>
        {t('runs.reviewAction')}
      </CardAction>
    ),
    done: null,
    failed: isRetryable(run) && (
      <CardAction tone="ink" disabled={busy} onClick={() => act(retryRun(run))}>
        {t('runs.retry')}
      </CardAction>
    ),
    stopped: <CardAction onClick={() => detail()}>{t('runs.open')}</CardAction>,
  }
  const dismissable = state === 'done' || state === 'failed'
  const on = stepOn(run)

  return (
    <div
      data-run-card={state}
      data-run-id={run.id}
      data-leaving={leaving ? '' : undefined}
      className="group/card glass pointer-events-auto relative flex h-12 flex-none animate-[card-in_240ms_var(--ease-abyss)_both] items-center gap-1 overflow-hidden rounded-control py-1.5 pr-2 pl-1.5 transition-opacity duration-normal ease-exit data-[leaving]:opacity-0"
    >
      <Pressable
        layout="inline"
        focus="ring"
        disabled={!left.length && !canEdit}
        title={left.length ? t('runs.goTo', { frame: names.get(left.at(-1)!) ?? '' }) : undefined}
        /* the card flies to its frame; one with none opens its run */
        onClick={() => (left.length ? goToFrames(left.slice(-1)) : detail())}
        className="h-9 min-w-0 flex-1 cursor-pointer gap-2.5 rounded-row pr-1 pl-1.5 text-left disabled:cursor-default"
      >
        <span className="grid size-5 flex-none place-items-center">
          {state === 'running' ? (
            <JellyGlyph size={20} label={t('runs.cardWorking', { agent: runAgent(run) ?? t('runs.outsideAgent') })} />
          ) : (
            <RunStateMark state={state} />
          )}
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <b data-run-card-title="" className="truncate text-body font-medium text-ink" title={title}>
            {title}
          </b>
          {state === 'queued' ? (
            <QueuedMeta canvasId={canvasId} run={run} />
          ) : (
            <CardMeta run={run} moved={moved} plan={plan} />
          )}
        </span>
      </Pressable>
      {canEdit && actions[state]}
      {dismissable && (
        <IconButton
          size="sm"
          shape="round"
          data-run-dismiss=""
          aria-label={t('runs.dismiss')}
          className="size-7 flex-none"
          onClick={onDismiss}
        >
          <XIcon className="size-3.5" />
        </IconButton>
      )}
      {on && (
        <span
          aria-hidden
          data-run-progress=""
          className="absolute inset-x-0 bottom-0 h-[1.5px] origin-left bg-life transition-transform duration-slow ease-abyss"
          style={{ transform: `scaleX(${on.index / on.total})` }}
        />
      )}
    </div>
  )
}

const TONES = {
  quiet: 'text-ink-2 hover:text-ink',
  ink: 'text-ink hover:text-ink',
  action: 'text-action-ink hover:text-action-ink',
} as const

function CardAction({
  tone = 'quiet',
  ...props
}: Omit<React.ComponentProps<typeof Button>, 'variant' | 'size'> & { tone?: keyof typeof TONES }) {
  return (
    <Button
      variant="bare"
      size="sm"
      data-run-card-action=""
      className={cn('press h-7 flex-none rounded-control px-2 text-body font-normal', TONES[tone])}
      {...props}
    />
  )
}
