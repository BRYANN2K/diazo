import { useEffect, useLayoutEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { ListedRun } from '../../../shared/runList'
import { isOpen, type Run, type RunState } from '../../../shared/runs'
import { isFirstClick } from '../../lib/agentUi'
import { commentOn, isAsked } from '../../lib/askedRun'
import { threadOfRun } from '../../lib/runThread'
import { useClock } from '../../lib/clock'
import { goToFrame } from '../../lib/goTo'
import { openQuestion, useChooses } from '../../lib/goToThread'
import { useT, type Translate } from '../../lib/i18n'
import { actionProblem, retryRun, stopRun } from '../../lib/runActions'
import { CARDS_SHOWN, RunCards, type RunCard } from '../../lib/runCards'
import { useFrameNames, useReader, useRunsTold } from '../../lib/runFacts'
import { useRunList } from '../../lib/runList'
import {
  cardAgent,
  cardAskedTime,
  cardAsks,
  cardStands,
  cardState,
  cardTime,
  framesLeft,
  isRetryable,
  isStoppable,
  runAgent,
  runTitle,
  stateWords,
  stepOn,
  type FrameNames,
  type Reader,
  type RunTold,
} from '../../lib/runWords'
import { useStore } from '../../lib/store'
import { useIsMobile } from '../../hooks/use-mobile'
import { cn } from '@/lib/utils'
import { JellyGlyph } from '../abyss/JellyGlyph'
import { NobodyCameActions, useNobodyCame } from '../runs/NobodyCame'
import { useAskedLabels } from '../runs/RunComments'
import { RunTitle } from '../runs/RunTitle'
import { Button } from '../ui/button'
import { IconButton } from '../ui/icon-button'
import { AlertIcon, CheckIcon, ClockIcon, StopIcon, XIcon } from '../ui/icons'
import { Pressable } from '../ui/pressable'
import { RowMark } from '../ui/row-mark'
import { runTone } from '../../lib/runTone'
import { AskStrip } from './AskStrip'

/* The agents' runs, stacked above the bar (Abyss rule 3): a 48px glass
   card for each, two at most, then "n more", which opens Runs in Ask. A card is
   one line of title and one of meta, its state on a small tile, and one quiet
   action. Which runs have one, in what order and for how long is in
   src/lib/runCards.ts. */

const NO_CARDS: readonly RunCard[] = []

export interface RunCardStackProps {
  canvasId: string
  /** Ask is open, or somebody marks up: the cards keep their count unseen */
  hidden?: boolean
  /** where a phone has the strip of a run on comments, in place of its card: over the bar, or
   *  in this box of the foot of Mark. Null where none shows, and on a computer */
  strip?: 'dock' | HTMLElement | null
  /** opens Ask on the runs */
  onShowAll: () => void
  /** opens Ask on a conversation */
  onOpenThread: (threadId: string) => void
  /** opens Ask on one run */
  onOpenRun: (runId: string) => void
  /** opens Connect AI (an editor's only) */
  onConnect?: () => void
}

export function RunCardStack({ canvasId, hidden = false, strip = null, ...props }: RunCardStackProps) {
  const [stack] = useState(() => new RunCards(canvasId))
  const cards = useSyncExternalStore(stack.subscribe, stack.getSnapshot)
  useLayoutEffect(() => {
    stack.hear(useStore.getState().runs)
    const unhear = useStore.subscribe((s, before) => {
      if (s.runHeard && s.runHeard !== before.runHeard) stack.hear([s.runHeard])
      /* `init` replaces the rows: what it no longer lists is not open */
      if (s.runs !== before.runs) stack.hear(s.runs, { all: true })
    })
    const seen = () => stack.hold('page', document.hidden)
    seen()
    document.addEventListener('visibilitychange', seen)
    return () => {
      unhear()
      document.removeEventListener('visibilitychange', seen)
      stack.hold('page', true)
    }
  }, [stack])
  const isMobile = useIsMobile()
  const onLine = (card: RunCard) => isMobile && isAsked(card.run)
  /* one line at a time: the most pressing one */
  const first = strip === null ? undefined : cards.find(onLine)
  const others = hidden ? NO_CARDS : isMobile ? cards.filter((card) => !onLine(card)) : cards
  if (!first && !others.length) return null
  return (
    <LookedAt stack={stack}>
      {others.length > 0 && <Cards canvasId={canvasId} stack={stack} cards={others} {...props} />}
      {first && strip && <Strip key={first.run.id} card={first} place={strip} onSeen={stack.dismiss} />}
    </LookedAt>
  )
}

/** The cards wait while the pointer or the keyboard is on them. A card that
 *  goes takes no leave of either, so both are read from where they are now. */
function LookedAt({ stack, children }: { stack: RunCards; children: ReactNode }) {
  useEffect(() => {
    const within = (e: Event) => isInCards(e.target)
    /* a finger is gone once it has tapped */
    const over = (e: PointerEvent) => stack.hold('pointer', e.pointerType !== 'touch' && within(e))
    /* a press leaves the focus where it was made: only the keyboard's counts */
    const focus = (e: FocusEvent) =>
      stack.hold('keyboard', within(e) && e.target instanceof Element && e.target.matches(':focus-visible'))
    document.addEventListener('pointerover', over)
    document.addEventListener('focusin', focus)
    return () => {
      document.removeEventListener('pointerover', over)
      document.removeEventListener('focusin', focus)
      stack.hold('pointer', false)
      stack.hold('keyboard', false)
    }
  }, [stack])
  useEffect(() => {
    if (!isInCards(document.activeElement)) stack.hold('keyboard', false)
  })
  return children
}

/** The strip may be in the foot, apart from the cards. */
const isInCards = (el: EventTarget | null) =>
  el instanceof Element && el.closest('[data-run-cards], [data-ask-strip]') !== null

/** The run on comments that a phone tells of, on one line. */
function Strip({
  card: { run, leaving },
  place,
  onSeen,
}: {
  card: RunCard
  place: 'dock' | HTMLElement
  onSeen: (runId: string) => void
}) {
  const told = useRunsTold()
  const reader = useReader()
  if (!isAsked(run)) return null
  const strip = (
    <AskStrip
      run={run}
      leaving={leaving}
      reader={reader}
      told={told[run.id]}
      /* what is over has been read; what goes on comes back with its line */
      onSee={() => !isOpen(run.state) && onSeen(run.id)}
      inFoot={place !== 'dock'}
    />
  )
  return place === 'dock' ? strip : createPortal(strip, place)
}

function Cards({
  canvasId,
  stack,
  cards,
  onShowAll,
  onOpenThread,
  onOpenRun,
  onConnect,
}: Omit<RunCardStackProps, 'hidden' | 'strip'> & { stack: RunCards; cards: readonly RunCard[] }) {
  const t = useT()
  const isMobile = useIsMobile()
  const names = useFrameNames()
  const told = useRunsTold()
  const reader = useReader()
  const shown = cards.slice(0, CARDS_SHOWN)
  const more = cards.length - shown.length
  const open = (run: Run) => {
    const thread = threadOfRun(run)
    if (thread) onOpenThread(thread)
    else onOpenRun(run.id)
  }
  return (
    <section
      aria-label={t('runs.cards')}
      data-run-cards=""
      /* on a phone the stack keeps to the left and leaves the zoom pill its
         corner above the bar's right end */
      className={cn(
        'pointer-events-none isolate flex w-[min(340px,var(--bar-room,calc(100vw-16px)))] flex-col max-sm:w-[min(340px,calc(100vw-88px))] max-sm:self-start',
        /* on a computer the air round it is the stack's, not that of its first card */
        isMobile ? 'mb-1' : more === 0 && '-mt-2',
      )}
    >
      {more > 0 && (
        <Pressable
          layout="inline"
          focus="ring"
          data-runs-more=""
          title={t('runs.moreTitle')}
          onClick={onShowAll}
          className="glass press pointer-events-auto h-6 gap-1.5 self-center rounded-row px-2.5 text-caption text-ink-2 hover:over-fill-2 hover:text-ink"
        >
          <ClockIcon className="size-3" />
          {t('runs.more', { count: more })}
        </Pressable>
      )}
      {shown.map(({ run, leaving }) => {
        const props = {
          run,
          leaving,
          names,
          reader,
          told: told[run.id],
          onDismiss: stack.dismiss,
          onOpen: open,
          onConnect,
        }
        return run.state === 'queued' ? (
          <QueuedCard key={run.id} canvasId={canvasId} {...props} />
        ) : (
          <RunCardView key={run.id} {...props} />
        )
      })}
    </section>
  )
}

/** The frame a card flies to: the last one its run touched that is still
 *  there, or the one its agent is on before it touched any. */
function useCardFrame(run: Run, names: FrameNames): string | undefined {
  return useStore((s) => {
    const last = framesLeft(run, names).at(-1)
    if (last || run.state !== 'running') return last
    const agent = Object.values(s.presences).find((one) => one.kind === 'agent' && one.name === run.agent)
    if (agent?.activeFrameId && names.has(agent.activeFrameId)) return agent.activeFrameId
    return Object.entries(s.streams).find(([id, one]) => one.name === run.agent && names.has(id))?.[0]
  })
}

/** What was asked for. An outside agent on work of its own says what it is on,
 *  line after line: the newest one, while it is at it. */
function useCardTitle(run: Run, reader: Reader, t: Translate): string {
  const says = useStore((s) =>
    run.kind === 'external' && run.state === 'running'
      ? Object.values(s.presences).find((one) => one.kind === 'agent' && one.name === run.agent)?.status
      : undefined,
  )
  return says?.trim() || runTitle(run, reader, t)
}

const DOT = 'size-[9px] rounded-full bg-current'

/** A run's state when no agent is at work: a mark (it waits on somebody) or a
 *  glyph (it is over), on a fill. */
const TILES: Record<Exclude<RunState, 'running'>, { tint: string; mark: ReactNode }> = {
  queued: {
    tint: 'bg-fill',
    mark: <span className="size-2.5 rounded-full shadow-[inset_0_0_0_1.5px_var(--ink-3)]" />,
  },
  needs_input: { tint: 'bg-fill', mark: <RowMark who="you" /> },
  needs_review: { tint: 'bg-fill-2 text-ink', mark: <span className={DOT} /> },
  done: { tint: 'bg-fill-2 text-ink', mark: <CheckIcon className="size-4" /> },
  failed: { tint: 'bg-danger-wash text-danger', mark: <AlertIcon className="size-4" /> },
  stopped: { tint: 'bg-fill', mark: <span className="size-2 bg-ink-3" style={{ borderRadius: 2 }} /> },
}

/** The state on its 32px tile. */
function CardTile({ run }: { run: Run }) {
  const t = useT()
  if (run.state === 'running')
    return (
      <JellyGlyph
        size={32}
        label={t('runs.cardAtWork', { agent: runAgent(run) ?? t('runs.outsideAgent') })}
        className="bg-fill shadow-none"
      />
    )
  const { tint, mark } = TILES[run.state]
  return (
    <span aria-hidden className={cn('grid size-8 flex-none place-items-center rounded-control', tint)}>
      {mark}
    </span>
  )
}

interface CardProps {
  run: ListedRun
  leaving: boolean
  names: FrameNames
  reader: Reader
  told: RunTold | undefined
  onDismiss: (runId: string) => void
  /** opens Ask where the run is told: its conversation, else the run itself */
  onOpen: (run: Run) => void
  /** opens Connect AI */
  onConnect?: () => void
}

/** A place in line comes from the runs list, which is read only while a card
 *  on screen waits in it. */
function QueuedCard({ canvasId, ...props }: CardProps & { canvasId: string }) {
  const { snapshot } = useRunList(canvasId)
  const place = snapshot.runs.find((run) => run.id === props.run.id)?.queuePosition
  return <RunCardView {...props} run={place === undefined ? props.run : { ...props.run, queuePosition: place }} />
}

/** What a card's one action looks like: plain, or outlined when it is what the
 *  run waits for. */
const QUIET = 'bare'
const WANTED = 'default'

/** One card, whatever its state. */
export function RunCardView({ run, leaving, names, reader, told, onDismiss, onOpen, onConnect }: CardProps) {
  const t = useT()
  const title = useCardTitle(run, reader, t)
  const frameId = useCardFrame(run, names)
  const labels = useAskedLabels(isAsked(run) ? run : undefined)
  const on = isAsked(run) && run.state === 'running' ? commentOn(run) : undefined
  /* an ask has the comment that its agent is on where another run has the agent, which is in
     its title: "A softer title, 2 of 3" */
  const agent = on ? labels.get(on.id) : cardAgent(run, t)
  const between = on ? ',' : ' ·'
  const says = useClock((now) => cardState(run, told, reader, now, t) ?? '')
  const words = [agent, says].filter(Boolean).join(`${between} `)
  const time = useClock((now) => cardTime(run, told, now, t))
  /* on a computer "asked 3m ago" is in two, so that its time can give way too */
  const isMobile = useIsMobile()
  const stands = useClock((now) => (isMobile ? says : (cardStands(run, told, reader, now, t) ?? '')))
  const askedTime = useClock((now) => (!isMobile && cardAsks(run, told) ? cardAskedTime(run, told, now, t) : ''))
  const [busy, setBusy] = useState(false)
  const { state } = run
  const step = stepOn(run)
  const nobody = useNobodyCame(run, reader.meId)

  const chooses = useChooses(run)
  const act = (work: (run: Run) => Promise<unknown>) => (e: React.MouseEvent) => {
    /* the second click of a double one may land on the next card */
    if (!isFirstClick(e)) return
    setBusy(true)
    void work(run)
      .catch((err: unknown) => {
        const problem = actionProblem(err, t)
        if (problem) useStore.getState().pushNotice(problem)
      })
      .finally(() => setBusy(false))
  }
  const action = (
    words: string,
    onClick: (e: React.MouseEvent) => void,
    look: typeof QUIET | typeof WANTED = QUIET,
    icon?: ReactNode,
  ) => (
    <Button
      variant={look}
      size="sm"
      data-run-card-action=""
      disabled={busy}
      onClick={onClick}
      className="press flex-none px-2.5 max-sm:px-2"
    >
      {icon}
      {words}
    </Button>
  )
  const actions: Record<RunState, ReactNode> = {
    queued: isStoppable(run) && action(t(run.asked ? 'runs.stop' : 'runs.cancel'), act(stopRun)),
    running: isStoppable(run) && action(t('runs.stop'), act(stopRun), QUIET, <StopIcon size={12} />),
    needs_input: action(
      t(told?.plan ? 'runs.cardReview' : chooses ? 'runs.cardChoose' : 'runs.cardAnswer'),
      (e) => {
        if (!openQuestion(run, { from: e.currentTarget as HTMLElement, byKeyboard: e.detail === 0 })) onOpen(run)
      },
      WANTED,
    ),
    needs_review: action(
      t('runs.cardReview'),
      () => {
        goToFrame(frameId)
        onOpen(run)
      },
      WANTED,
    ),
    done: null,
    failed: isRetryable(run) && action(t('runs.retry'), act(retryRun)),
    stopped: action(t('runs.cardOpen'), () => onOpen(run)),
  }

  /* two sentences and their button: no room on the one line of the others */
  if (nobody)
    return (
      <div data-run-card={state} data-run-id={run.id} data-nobody-came={nobody.is} className="relative pt-2">
        <div className="glass pointer-events-auto flex animate-enter flex-col gap-2 rounded-bar p-2 pl-1.5">
          <Pressable
            layout="inline"
            focus="ring"
            onClick={() => onOpen(run)}
            className="min-w-0 cursor-pointer items-start gap-3 rounded-control pr-1 pl-0.5 text-left max-sm:gap-2"
          >
            <CardTile run={run} />
            <span className="flex min-w-0 flex-1 flex-col">
              <b data-run-card-title="" className="text-body font-medium break-words text-ink">
                {nobody.title}
              </b>
              <span
                data-run-card-meta=""
                title={nobody.detail}
                className="text-caption break-words text-ink-2 tabular-nums"
              >
                {nobody.detail}
              </span>
            </span>
          </Pressable>
          {reader.canEdit && (
            <div className="flex flex-wrap gap-1.5 pl-11.5 max-sm:pl-10.5">
              <NobodyCameActions run={run} is={nobody.is} meId={reader.meId} onConnect={onConnect} />
              {actions.queued}
            </div>
          )}
        </div>
      </div>
    )

  return (
    <div
      data-run-card={state}
      data-run-id={run.id}
      data-leaving={leaving || undefined}
      inert={leaving}
      /* one that leaves fades where it is, and what stands above comes down over it */
      className="group/card relative pt-2 transition-[margin-top] duration-normal ease-abyss data-[leaving]:-z-1 data-[leaving]:-mt-14"
    >
      <div className="glass pointer-events-auto relative flex h-12 animate-enter items-center gap-1 overflow-hidden rounded-bar pr-2.5 pl-1.5 group-data-[leaving]/card:animate-exit">
        <Pressable
          layout="inline"
          focus="ring"
          /* it flies to its frame; one with none opens its run */
          title={frameId ? t('runs.goTo', { frame: names.get(frameId)! }) : undefined}
          onClick={() => (frameId ? goToFrame(frameId) : onOpen(run))}
          className="h-9 min-w-0 flex-1 cursor-pointer gap-3 rounded-control pr-1 pl-0.5 text-left max-sm:gap-2"
        >
          <CardTile run={run} />
          <span className="flex min-w-0 flex-1 flex-col">
            <b data-run-card-title="" className="flex min-w-0 flex-col">
              <RunTitle run={run} title={title} reader={reader} />
            </b>
            {/* one line: with no room for both the time goes under it, unseen */}
            <span
              data-run-card-meta=""
              className="flex h-[1lh] flex-wrap overflow-hidden text-caption text-ink-3 tabular-nums"
              title={time ? `${words} · ${time}` : words}
            >
              {/* on a computer the name of the agent gives way first, then the time, never where
                  it stands: this box asks for the least it can do with, a letter of the name, and
                  takes what the time leaves */}
              <span
                className={cn(
                  'max-w-full truncate min-[901px]:flex min-[901px]:max-w-max min-[901px]:grow min-[901px]:basis-[min-content]',
                  state === 'needs_input' && runTone(state),
                )}
              >
                {state !== 'running' && <span className="sr-only">{stateWords(run, told, reader, t)} · </span>}
                {agent && (
                  <span className="whitespace-pre min-[901px]:line-clamp-1 min-[901px]:min-w-0 min-[901px]:shrink-[99999] min-[901px]:break-all min-[901px]:whitespace-normal">
                    {stands && !on ? `${agent} ·` : agent}
                  </span>
                )}
                {stands && (
                  <span
                    data-run-card-state=""
                    className="whitespace-pre min-[901px]:overflow-hidden min-[901px]:text-ellipsis"
                  >
                    {/* a comma stays with the words after it, whole when the comment ends in "…" */}
                    {agent ? `${on ? ',' : ''} ${stands}` : stands}
                  </span>
                )}
              </span>
              {askedTime && (
                /* the same tag goes on, over the air at the end of the box before */
                <span data-run-card-time="" className={cn(runTone(state), '-ml-1 pl-0 whitespace-pre')}>
                  {` ${askedTime}`}
                </span>
              )}
              {time && (
                <span data-run-card-time="" className="whitespace-pre">
                  {` · ${time}`}
                </span>
              )}
            </span>
          </span>
        </Pressable>
        {(reader.canEdit || state === 'stopped') && actions[state]}
        {state === 'done' && (
          <IconButton
            data-run-dismiss=""
            aria-label={t('runs.dismiss')}
            className="flex-none"
            onClick={() => onDismiss(run.id)}
          >
            <XIcon className="size-3.5" />
          </IconButton>
        )}
        {step && (
          <span
            aria-hidden
            data-run-progress=""
            className="absolute inset-x-0 bottom-0 h-0.5 origin-left bg-life transition-transform duration-slow ease-abyss"
            style={{ transform: `scaleX(${step.index / step.total})` }}
          />
        )}
      </div>
      {(state === 'failed' || state === 'needs_review') && (
        /* the two that stay until somebody acts can be put away, from the
           corner so that nothing moves; a finger has no hover to call it */
        <IconButton
          variant="frosted"
          size="inset"
          data-run-dismiss=""
          aria-label={t('runs.dismiss')}
          className="pointer-events-auto absolute top-0.5 -right-1.25 size-5 opacity-0 group-hover/card:opacity-100 group-data-[leaving]/card:hidden before:absolute before:-top-2 before:-right-2 before:bottom-0 before:left-0 focus-visible:opacity-100 pointer-coarse:opacity-100"
          onClick={() => onDismiss(run.id)}
        >
          <XIcon className="size-3" />
        </IconButton>
      )}
    </div>
  )
}
