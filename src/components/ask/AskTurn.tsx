import { memo, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { AskContext } from '../../../shared/askContext'
import { isDecidable, isWorkOver, openAsk, type Run, type RunEvent, type RunState } from '../../../shared/runs'
import type { ChatMessage } from '../../../shared/types'
import { isFirstClick, reportLimit } from '../../lib/agentUi'
import { api } from '../../lib/api'
import { retryAsk } from '../../lib/askFlight'
import { currentWords, stepRows, stoppedBy, workingWords } from '../../lib/askRun'
import { askBlocks, leadRun, type AskSection } from '../../lib/askThreads'
import { useClock } from '../../lib/clock'
import { goToElement, goToFrame } from '../../lib/goTo'
import { useT } from '../../lib/i18n'
import { stopFailed } from '../../lib/runActions'
import { answerRun } from '../../lib/runAnswer'
import { syncRun } from '../../lib/runSync'
import { canEditOpenCanvas, useStore } from '../../lib/store'
import { timeShort } from '../../lib/time'
import { useRunReview } from '@/hooks/use-run-review'
import { cn } from '@/lib/utils'
import { ReviewFrames } from '../ReviewFrames'
import { ReviewNotes } from '../RunFrames'
import { RunQuestion } from '../RunQuestion'
import { Button } from '../ui/button'
import { BoxIcon, ChevronDownIcon, FrameIcon, ImageIcon, PageIcon, StopIcon } from '../ui/icons'
import { IconButton } from '../ui/icon-button'
import { AgentTile, AskChip } from './AskParts'
import { AskPlan } from './AskPlan'
import { AskProse, AskProseLine } from './AskProse'
import { AskState } from './AskState'
import { AskSteps } from './AskSteps'

const NO_EVENTS: RunEvent[] = []

export interface AskTurnsProps {
  section: AskSection
  /** the runs of its asks */
  runs: readonly Run[]
  /** the reader's own account: their lines carry no name */
  meId: string | undefined
  /** what it left to decide on is shown; else it is with its steps */
  onShow: boolean
  /** its review goes with a newer one (isTakenOver) */
  takenOver: boolean
}

/** What was asked and what came of it. Drawn again only when one of its lines
 *  or its runs changed: a thread of 200 lines follows one that streams. */
export const AskTurns = memo(function AskTurns({ section, runs, meId, onShow, takenOver }: AskTurnsProps) {
  const run = leadRun(runs)
  const blocks = useMemo(() => askBlocks(section, run), [section, run])
  return blocks.map((block) => {
    if (!block.agent) return <PersonTurn key={block.id} lines={block.lines} meId={meId} />
    /* the same turn from the moment the ask is sent, whatever is said in it */
    if (block.tellsRun)
      return (
        <AgentAnswer
          key={`${section.id}:run`}
          asks={section.asks}
          run={run}
          lines={block.lines}
          onShow={onShow}
          takenOver={takenOver}
        />
      )
    return <AgentTurn key={block.id} lines={block.lines} />
  })
}, sameTurns)

const same = <T,>(a: readonly T[], b: readonly T[]) => a.length === b.length && a.every((one, i) => one === b[i])

function sameTurns(a: AskTurnsProps, b: AskTurnsProps): boolean {
  if (a.meId !== b.meId || a.onShow !== b.onShow || a.takenOver !== b.takenOver) return false
  return same(a.runs, b.runs) && same(a.section.lines, b.section.lines)
}

/* ---- a person ---- */

/** What a person said, at the right: what they pointed at, then their words.
 *  Somebody else's lines say who and when. */
function PersonTurn({ lines, meId }: { lines: readonly ChatMessage[]; meId: string | undefined }) {
  const t = useT()
  const first = lines[0]
  if (!first) return null
  const mine = !!meId && first.fromUserId === meId
  return (
    <div data-ask-turn="person" className="flex max-w-[min(470px,88%)] flex-col items-end gap-1.5 self-end">
      {mine ? (
        <span className="sr-only">{t('ask.you')}</span>
      ) : (
        <span className="flex max-w-full items-baseline gap-2 px-0.5">
          <span className="min-w-0 truncate text-meta text-ink-2">{first.from}</span>
          <Age at={first.at} />
        </span>
      )}
      {lines.map((line) => (
        <PersonLine key={line.id} line={line} />
      ))}
    </div>
  )
}

function Age({ at }: { at: number }) {
  const age = useClock(() => timeShort(at))
  return <span className="flex-none font-mono text-caption text-ink-3 tabular-nums">{age}</span>
}

function PersonLine({ line }: { line: ChatMessage }) {
  return (
    <>
      {line.context && <LineContext context={line.context} />}
      <div
        data-ask-line={line.id}
        title={new Date(line.at).toLocaleString()}
        className="max-w-full rounded-card bg-fill-2 px-3.5 py-2.5 text-body/[1.5] break-words whitespace-pre-wrap text-ink"
        /* the corner that points at who says it: under the smallest token */
        style={{ borderBottomRightRadius: 4 }}
      >
        {line.text}
      </div>
    </>
  )
}

const CHIP = 'h-6'

/** What a line pointed at, each a way there while it is on the canvas. */
function LineContext({ context }: { context: AskContext }) {
  const t = useT()
  const canvas = useStore((s) => s.canvas)
  const frameName = (id: string) => canvas?.frames.find((frame) => frame.id === id)?.name
  const { element, frames = [], pages = [], attachments = [] } = context
  const open = (exists: boolean, name: string, go: () => void) =>
    exists ? { title: t('panels.activityGoTo', { name }), onOpen: go } : { title: name }
  return (
    <span className="flex max-w-full flex-wrap justify-end gap-1.5">
      {element && (
        <AskChip
          className={CHIP}
          icon={<BoxIcon className="size-3" />}
          label={element.label || t('ask.element')}
          {...open(!!frameName(element.frameId), element.label || t('ask.element'), () => goToElement(element))}
        />
      )}
      {frames.map(({ id, name }) => (
        <AskChip
          key={id}
          className={CHIP}
          icon={<FrameIcon className="size-3" />}
          label={name}
          {...open(!!frameName(id), name, () => goToFrame(id))}
        />
      ))}
      {pages.map(({ id, name }) => (
        <AskChip
          key={id}
          className={CHIP}
          icon={<PageIcon className="size-3" />}
          label={name}
          {...open(!!canvas?.pages?.some((page) => page.id === id), name, () => useStore.getState().setActivePage(id))}
        />
      ))}
      {attachments.map(({ id, name }) => (
        <AskChip
          key={id}
          className={CHIP}
          icon={<ImageIcon className="size-3" />}
          label={name}
          {...open(!!frameName(id), name, () => goToFrame(id))}
        />
      ))}
    </span>
  )
}

/* ---- the agent ---- */

/** An agent's turn: its mark, its name and where it stands, then what it did
 *  and says (mockup 06). */
function Turn({
  name,
  at,
  working = false,
  state,
  action,
  children,
}: {
  name: string
  at?: number
  working?: boolean
  state?: ReactNode
  action?: ReactNode
  children?: ReactNode
}) {
  return (
    <div data-ask-turn="agent" className="flex gap-3">
      <AgentTile name={name} working={working} />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span
            title={at === undefined ? undefined : new Date(at).toLocaleString()}
            className="max-w-[50%] flex-none truncate text-body font-medium text-ink"
          >
            {name}
          </span>
          {state}
          {action}
        </div>
        {children}
      </div>
    </div>
  )
}

/** Lines of the agent beside the one that answers. */
function AgentTurn({ lines }: { lines: readonly ChatMessage[] }) {
  const first = lines[0]
  if (!first) return null
  return (
    <Turn name={first.from} at={first.at}>
      {lines.map((line) => (
        <AgentLine key={line.id} line={line} />
      ))}
    </Turn>
  )
}

/** A line the agent said, or the plan it put there: the words of a line with a
 *  plan are the summary it was proposed with, which the plan shows as it is
 *  now. */
function AgentLine({ line }: { line: ChatMessage }) {
  return (
    <div data-ask-line={line.id} className="min-w-0">
      {line.plan ? <AskPlan message={line} plan={line.plan} /> : <AskProse text={line.text} />}
    </div>
  )
}

/** What it said of the frames it left, in one line: they say the rest. */
function BriefLine({ line, onMore }: { line: ChatMessage; onMore: () => void }) {
  return (
    <div data-ask-line={line.id} data-ask-brief="" className="min-w-0">
      <AskProseLine text={line.text} onMore={onMore} />
    </div>
  )
}

/** Where an ask stands when its run is not known here (yet). */
function stateOfAsk({ failedAt, answeredAt, claimedBy }: ChatMessage): RunState {
  if (failedAt) return 'failed'
  if (answeredAt) return 'done'
  return claimedBy ? 'running' : 'queued'
}

/** The turn that answers an ask, from the moment it is sent: where it stands,
 *  in one line, the words as they come, then what it leaves the person (a
 *  question, a plan, frames to keep or revert), or why it did not end well.
 *  Beside frames to look at, what it says is one line too. How it works is
 *  behind the chevron: its steps, and what it says over them. */
function AgentAnswer({
  asks,
  run,
  lines,
  onShow,
  takenOver,
}: {
  /** the asks it answers: one, or the ones taken on together */
  asks: readonly ChatMessage[]
  run: Run | undefined
  lines: readonly ChatMessage[]
} & Pick<AskTurnsProps, 'onShow' | 'takenOver'>) {
  const t = useT()
  const ask = asks.find(({ id }) => id === run?.chatMessageId) ?? asks.at(-1)!
  const canEdit = useStore(canEditOpenCanvas)
  const runId = run?.id
  const events = useStore((s) => (runId ? s.runEvents[runId] : undefined) ?? NO_EVENTS)
  /* the newer ask is where what it left waits */
  const state = takenOver ? 'done' : (run?.state ?? stateOfAsk(ask))
  const over = isWorkOver(state)
  const waits = state === 'needs_input'

  const [unfolded, setUnfolded] = useState(false)
  const reads = !over || unfolded || state === 'stopped'
  useEffect(() => {
    if (runId && reads) void syncRun(runId)
  }, [runId, reads])
  const hasSteps = useMemo(() => stepRows(events, state).rows.length > 0, [events, state])
  /* what became of frames already decided on goes with the steps, and so do the
     ones an ask sent since goes on from */
  const review = useRunReview(run && (unfolded || (onShow && isDecidable(run.state))) ? run : undefined, events)

  const failed = state === 'failed' ? (ask.failureReason ?? run?.error ?? t('ask.failed')) : undefined
  /* a drawing that failed says why in the thread too: the reason is told once */
  const told = failed !== undefined && lines.at(-1)?.text === failed ? lines.slice(0, -1) : lines
  const said = told.at(-1)
  const words = useMemo(
    () => (over || waits ? '' : unfolded ? workingWords(events) : currentWords(events)),
    [events, over, waits, unfolded],
  )
  /* its last line closes the turn, under the steps: from the moment the words
     that streamed there are said */
  const closing = over || waits || said?.text.trim() === words ? said : undefined
  const before = closing ? told.slice(0, -1) : told
  const open = waits ? openAsk(events) : undefined
  const question = open?.type === 'question' ? open.payload : undefined
  const planned = waits && (open?.type === 'plan' || !!said?.plan)
  const [whole, setWhole] = useState(false)
  const leftFrames = takenOver || state === 'needs_review' || (state === 'done' && !!run?.outcome)
  const brief = leftFrames && !unfolded && !whole && !closing?.plan

  const stops = canEdit && !over
  const failures = canEdit && (state === 'failed' || state === 'stopped') ? asks.filter((one) => one.failedAt) : []
  return (
    <Turn
      name={ask.claimedBy ?? said?.from ?? (run?.agent || undefined) ?? ask.targetAgent ?? 'Diazo'}
      at={lines.at(-1)?.at ?? ask.at}
      working={state === 'running'}
      state={
        <>
          <AskState
            state={state}
            plan={planned}
            {...(run ? { run } : {})}
            {...(takenOver ? { outcome: null } : {})}
            {...(state === 'stopped' ? { by: stoppedBy(events) } : {})}
          />
          {/* the steps of one that is over are read once they are asked for */}
          {run && (over || hasSteps) && (
            <IconButton
              size="sm"
              data-ask-steps-toggle=""
              aria-expanded={unfolded}
              aria-label={unfolded ? t('panels.runHideSteps') : t('panels.runShowSteps')}
              className="relative -my-1 -ml-1 size-5 before:absolute before:-inset-1.5"
              onClick={() => setUnfolded((v) => !v)}
            >
              <ChevronDownIcon className={cn('size-3 transition-transform', unfolded && 'rotate-180')} />
            </IconButton>
          )}
        </>
      }
      action={
        stops ? (
          <TurnAction
            data-ask-stop=""
            title={t('panels.runStopTitle')}
            onClick={(e) => {
              if (!isFirstClick(e)) return
              for (const { id, failedAt } of asks) if (!failedAt) void api.stopChatAsk(id).catch(stopFailed)
            }}
          >
            <StopIcon size={12} />
            {t('panels.runStop')}
          </TurnAction>
        ) : failures.length > 0 ? (
          <TurnAction
            data-ask-retry=""
            onClick={(e) => {
              if (!isFirstClick(e)) return
              for (const one of failures) void retryAsk(one).catch(reportLimit)
            }}
          >
            {t('panels.activityRetry')}
          </TurnAction>
        ) : null
      }
    >
      {!brief && before.map((line) => <AgentLine key={line.id} line={line} />)}
      {unfolded && <AskSteps events={events} state={state} />}
      {unfolded && over && events.length > 0 && !hasSteps && (
        <p className="m-0 text-body text-ink-3">{t('ask.noSteps')}</p>
      )}
      {!closing && words && (
        /* two lines are kept for them, so the panel does not jump each time
           they start over */
        <div data-ask-words="" aria-live="off" className="min-h-[2lh] text-body/[1.6]">
          <AskProse text={words} streaming={state === 'running'} />
        </div>
      )}
      {closing && (brief ? <BriefLine line={closing} onMore={() => setWhole(true)} /> : <AgentLine line={closing} />)}
      {failed && (
        <p data-ask-failure="" className="m-0 text-body/[1.6] break-words text-danger">
          {failed}
        </p>
      )}
      {question && runId && (
        <RunQuestion
          key={question.id}
          question={question}
          hideText={!!said}
          hideField
          {...(canEdit ? { onAnswer: (answer) => answerRun(runId, answer) } : {})}
        />
      )}
      {run && (review.frames.length > 0 || (review.loading && run.state === 'needs_review')) && (
        <ReviewFrames run={run} review={review} canEdit={canEdit} />
      )}
      <ReviewNotes review={review} />
    </Turn>
  )
}

/** The one quiet action of a turn, at the end of its first line. */
export function TurnAction({ className, ...props }: Omit<React.ComponentProps<typeof Button>, 'variant' | 'size'>) {
  return (
    <Button
      variant="ghost"
      size="sm"
      className={cn('-my-1 ml-auto h-6 px-2 text-meta [&_svg]:size-3', className)}
      {...props}
    />
  )
}
