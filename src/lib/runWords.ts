/**
 * A run in words: who works it and for whom, on which frames, where it
 * stands, since when and for how long. The list and a run's own page share
 * them, so the two never disagree. What the server did not say is left out
 * rather than guessed.
 */
import { failureWords } from './failureWords'
import { formatCost } from '../../shared/agentRuns'
import { roleByAgentName } from '../../shared/agents'
import { isRunnerProvider, knownModelName, modelNameForId } from '../../shared/agentRunner'
import type { ListedRun } from '../../shared/runList'
import {
  isWorkOver,
  openAsk,
  type Run,
  type RunEvent,
  type RunOutcome,
  type RunProgress,
  type RunState,
} from '../../shared/runs'
import { formatClock } from './agentUi'
import { askedStep, askedTitle, isAsked, type AskedRun } from './askedRun'
import { spentAt, timeSpent, type TimeSpent } from './askRun'
import { getLocale, type PlainMessageKey, type Translate } from './i18n'
import { timeAgo } from './time'
import { givenWords } from './waitingAsk'

export type RunStateEvent = Extract<RunEvent, { type: 'state' }>

/** Frame names by id: the frames that still exist. */
export type FrameNames = ReadonlyMap<string, string>

/** Who the words are for. */
export interface Reader {
  /** the reader's own account */
  meId?: string
  /** they can answer and decide, so what waits on a person waits on them */
  canEdit: boolean
}

/** What a run's events add to its row. */
export interface RunTold {
  /** its last move */
  moved?: RunStateEvent
  /** what it waits on is a plan to approve, not a question */
  plan: boolean
  /** the time the agent has been at it */
  time?: TimeSpent
}

function lastState(events: readonly RunEvent[]): RunStateEvent | undefined {
  for (let i = events.length - 1; i >= 0; i--) {
    const event = events[i]!
    if (event.type === 'state') return event
  }
  return undefined
}

export function toldBy(run: Run, events: readonly RunEvent[]): RunTold {
  const moved = lastState(events)
  const time = timeSpent(run, events)
  return { plan: openAsk(events)?.type === 'plan', ...(moved ? { moved } : {}), ...(time ? { time } : {}) }
}

const STATE_WORDS = {
  queued: 'runs.queued',
  running: 'runs.working',
  needs_review: 'runs.needsReview',
  done: 'runs.done',
  failed: 'runs.failed',
  stopped: 'runs.stopped',
} as const satisfies Record<Exclude<RunState, 'needs_input'>, PlainMessageKey>

const OUTCOME_WORDS = {
  kept: 'runs.kept',
  reverted: 'runs.reverted',
  mixed: 'runs.mixed',
} as const satisfies Record<RunOutcome, PlainMessageKey>

const join = (parts: readonly (string | undefined)[]) => parts.filter(Boolean).join(' · ')

/** What was asked for. An ask on comments is said for who reads: "Claude Code on your
 *  comments". Its saved title is for a page that was opened before runs had them. */
export const runTitle = (run: Run, { meId }: Pick<Reader, 'meId'>, t: Translate) =>
  isAsked(run) ? askedTitle(run, meId, t) : run.title.trim() || t('runs.untitled')

/** The agent the run is with: a card left for outside agents is with the one
 *  it names, or with none yet. */
export function runAgent(run: Run): string | undefined {
  if (run.state === 'queued' && run.route) return run.route.agent
  return run.agent || undefined
}

/** "Claude Code for Alex". Diazo is everyone's: whom it works for is said when
 *  it is somebody else than the reader. */
export function agentWords(run: Run, { meId }: Reader, t: Translate): string {
  const agent = runAgent(run) ?? t('runs.outsideAgent')
  const owner = run.owner.name.trim()
  const mine = !!meId && run.owner.userId === meId && roleByAgentName(agent.trim()) !== undefined
  return owner && owner !== agent && !mine ? t('runs.agentFor', { agent, owner }) : agent
}

/** The run's frames that are still there, oldest first. */
export const framesLeft = (run: Run, names: FrameNames) => run.frameIds.filter((id) => names.has(id))

/** "Pricing", "Pricing, Hero", "5 frames"; nothing for a run on no frame. */
export function frameWords(run: Run, names: FrameNames, t: Translate): string {
  if (!run.frameIds.length) return ''
  const left = framesLeft(run, names)
  if (run.frameIds.length > 2) return t('runs.frames', { count: run.frameIds.length })
  if (!left.length) return t('runs.deletedFrame')
  return left.map((id) => names.get(id)).join(', ')
}

/** Why it failed, for a line that already names its agent and has no room for
 *  advice: "Diazo hit a snag before finishing. Retry when you are ready." is
 *  "hit a snag" there. The run itself says the whole of it. */
function whyFailed({ state, agent, error }: Run, t: Translate): string | undefined {
  if (state !== 'failed' || !error) return undefined
  const [first = ''] = failureWords(error.trim(), t).split(/(?: before finishing| antes de terminar)?\.(?:\s|$)/, 1)
  return first.startsWith(`${agent} `) ? first.slice(agent.length + 1) : first
}

/** The line under a row's title; a failed run says why. The title of an ask has the agent and
 *  the person already: `on` is the comment that it is on. One given away says who has it. */
export function aboutWords(run: Run, names: FrameNames, reader: Reader, t: Translate, on?: string): string {
  return join([
    isAsked(run) ? (on ?? givenWords(run, t)) : agentWords(run, reader, t),
    frameWords(run, names, t),
    whyFailed(run, t),
  ])
}

/** The move that brought the run where it is, when it is the one held. */
const lastMove = (run: Run, told: RunTold | undefined) =>
  told?.moved?.payload.to === run.state ? told.moved : undefined

/** The step a run at work is on, when its agent said its steps
 *  (docs/runs.md, Steps). Never a card's place in its pipeline. */
export const stepOn = (run: Run): RunProgress | undefined => (run.state === 'running' ? run.progress : undefined)

/** "Working", "Stopped by Alex", "Ready for review" */
export function stateWords(run: Run, told: RunTold | undefined, { canEdit }: Reader, t: Translate): string {
  if (run.state === 'needs_input') {
    if (told?.plan) return t(canEdit ? 'runs.needsApproval' : 'runs.needsAnyApproval')
    return t(canEdit ? 'runs.needsAnswer' : 'runs.needsAnyAnswer')
  }
  const by = run.state === 'stopped' ? lastMove(run, told)?.payload.by : undefined
  return by ? t('runs.stoppedBy', { name: by }) : t(STATE_WORDS[run.state])
}

/** "Working · 3 of 5": the state, with the step it is on. */
export function standingWords(run: Run, told: RunTold | undefined, reader: Reader, t: Translate): string {
  const on = stepOn(run)
  const step = isAsked(run) ? askedStep(run, t) : on && t('runs.step', { ...on })
  return join([stateWords(run, told, reader, t), step])
}

/** What a queued run waits for: its place, or the agent it was left for. */
export function placeWords(run: ListedRun, t: Translate): string {
  if (run.route) return run.route.agent ? t('runs.waitsFor', { agent: run.route.agent }) : t('runs.waitsOutside')
  if (run.queuePosition === undefined) return ''
  return run.queuePosition <= 1 ? t('runs.nextInLine') : t('runs.behind', { count: run.queuePosition - 1 })
}

/** How long it took, from its start to its end: the same figure in the list,
 *  which has no events for a run that is over, and on its own page. Until then,
 *  how long the agent has been at it, as far as anyone knows: when it began to
 *  wait on a person is only in its moves. */
export function runLasted(run: Run, told: RunTold | undefined, now: number): number | undefined {
  if (run.state === 'queued') return undefined
  const dated = run.state === 'needs_input' ? undefined : timeSpent(run, [])
  const time = isWorkOver(run.state) ? dated : (told?.time ?? dated)
  return time && spentAt(time, now)
}

/** Since when it stands where it does. */
export function runSince(run: Run, told?: RunTold): number {
  if (run.state === 'queued') return run.createdAt
  if (isWorkOver(run.state)) return run.endedAt ?? run.createdAt
  return lastMove(run, told)?.at ?? run.startedAt ?? run.createdAt
}

/** How long ago, to the minute: the one number that runs is an agent's time at work. */
const since = (at: number, now: number, t: Translate) => (now - at < 60_000 ? t('common.justNow') : timeAgo(at, now))

/** A row's second line: "3m ago · 0:48", the time so far while it works, or a
 *  queued run's place. */
export function whenWords(run: ListedRun, told: RunTold | undefined, now: number, t: Translate): string {
  if (run.state === 'queued') return placeWords(run, t) || since(run.createdAt, now, t)
  const lasted = runLasted(run, told, now)
  return join([
    run.state === 'running' && lasted !== undefined ? undefined : since(runSince(run, told), now, t),
    lasted === undefined ? undefined : formatClock(lasted),
  ])
}

/** A card's second line, above the bar: who is on it, then what matters of
 *  where it stands (`cardState`). "Diazo · step 3 of 5", "Codex · lost its
 *  session", "Claude Code" alone beside its Review. One left for an outside
 *  agent names it in what it waits for. */
export const cardAgent = (run: Run, t: Translate): string | undefined =>
  isAsked(run) || (run.state === 'queued' && run.route) ? undefined : (runAgent(run) ?? t('runs.outsideAgent'))

export function cardState(
  run: ListedRun,
  told: RunTold | undefined,
  { canEdit }: Reader,
  now: number,
  t: Translate,
): string | undefined {
  const on = stepOn(run)
  const by = lastMove(run, told)?.payload.by
  const given = run.asked?.given
  const says: Record<RunState, string | undefined> = {
    queued: placeWords(run, t) || t('runs.cardQueued'),
    running: isAsked(run) ? askedStep(run, t) : on ? t('runs.cardStep', { ...on }) : t('runs.cardWorking'),
    needs_input: told?.plan ? t('runs.cardPlanned') : t('runs.cardAsked', { time: since(runSince(run, told), now, t) }),
    /* who may decide reads it on the button */
    needs_review: canEdit ? undefined : t('runs.cardReady'),
    done: outcomeWords(run, t) || t('runs.cardDone'),
    failed: whyFailed(run, t) || t('runs.cardFailed'),
    stopped: given
      ? t('runs.cardGiven', { agent: given.to })
      : by
        ? t('runs.cardStoppedBy', { name: by })
        : t('runs.cardStopped'),
  }
  return says[run.state]
}

/** The same on a computer, in what a card has room for beside its button: the time of a
 *  question is apart (`cardAskedTime`), and a wait for any outside agent is said shorter. */
export function cardStands(run: ListedRun, told: RunTold | undefined, reader: Reader, now: number, t: Translate) {
  if (cardAsks(run, told)) return t('runs.cardAskedWord')
  if (run.state === 'queued' && run.route && !run.route.agent) return t('runs.cardWaitsOutside')
  return cardState(run, told, reader, now, t)
}

/** What a run on comments says on the one line it has on a phone: "Waiting for Claude Code",
 *  "Claude Code is on 1 of 3", then the title of its card and where it stands. */
export function stripWords(
  run: ListedRun & AskedRun,
  told: RunTold | undefined,
  reader: Reader,
  now: number,
  t: Translate,
) {
  const name = runAgent(run) ?? run.agent
  if (run.state === 'queued') return t('stage.waitingFor', { name })
  if (run.state === 'running') {
    const { index = 1, total = 1 } = run.progress ?? {}
    return total > 1 ? t('stage.isOnOf', { name, index, total }) : t('stage.isOnIt', { name })
  }
  const stands = cardStands(run, told, reader, now, t)
  return [askedTitle(run, reader.meId, t), stands].filter(Boolean).join(', ')
}

/** Whether it waits for an answer, and not on a plan. */
export const cardAsks = (run: Run, told: RunTold | undefined) => run.state === 'needs_input' && !told?.plan

/** Since when a question waits: the time can give way, the word before it cannot. */
export function cardAskedTime(run: Run, told: RunTold | undefined, now: number, t: Translate): string {
  const at = runSince(run, told)
  return now - at < 60_000 ? t('runs.cardAskedNow') : timeAgo(at, now)
}

/** The time that ends the line: how long the work took, or since when it waits
 *  on somebody. Apart from the words, because it gives way before them. */
export function cardTime(run: Run, told: RunTold | undefined, now: number, t: Translate): string {
  if (run.state === 'queued' || cardAsks(run, told)) return ''
  if (run.state === 'needs_input' || run.state === 'needs_review') return since(runSince(run, told), now, t)
  const lasted = runLasted(run, told, now)
  return lasted === undefined ? '' : formatClock(lasted)
}

/** What the run cost, to the cent when that says it all: "$0.38", "$0.042". */
export const runCost = (costUsd: number) => formatCost(costUsd).replace(/(\.\d\d)0$/, '$1')

/** How the review of its frames ended: "kept", "reverted", "some reverted". */
export const outcomeWords = (run: Run, t: Translate) => (run.outcome ? t(OUTCOME_WORDS[run.outcome]) : '')

/** The model as the menus name it; nothing when the server named none. */
export function runModel(run: Run): string | undefined {
  if (!run.model) return undefined
  const known = isRunnerProvider(run.provider) ? knownModelName(run.provider, run.model) : run.model
  return known === run.model ? modelNameForId(run.model) : known
}

/** Whether a person can stop or cancel it: work nobody can call back (a sweep
 *  of review marks) has no button (POST /api/runs/:id/stop). */
export const isStoppable = (run: Run) =>
  !isWorkOver(run.state) && Boolean(run.chatMessageId || run.taskId || run.asked || run.kind === 'external')

/** Whether it can be asked for again: a card's or a chat ask's run. An ask on comments has a
 *  button of its own (`AskAgain`). */
export const isRetryable = (run: Run) =>
  (run.state === 'failed' || run.state === 'stopped') && Boolean(run.chatMessageId || run.taskId)

/* ---- dates ---- */

const DAY_MS = 86_400_000
const dayStart = (at: number) => new Date(at).setHours(0, 0, 0, 0)

const formats = new Map<string, Intl.DateTimeFormat>()
/** One formatter per shape and language: making one costs far more than using it. */
function format(options: Intl.DateTimeFormatOptions, at: number): string {
  const key = `${getLocale()}${JSON.stringify(options)}`
  let made = formats.get(key)
  if (!made) formats.set(key, (made = new Intl.DateTimeFormat(getLocale(), options)))
  return made.format(at)
}

const CLOCK = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } as const

/** "14:02:10" */
export const secondWords = (at: number) => format({ ...CLOCK, second: '2-digit' }, at)

/** "18 December 2026 at 14:02:10", for a line's tooltip */
export const fullDate = (at: number) => format({ dateStyle: 'long', timeStyle: 'medium' }, at)

const sameYear = (a: number, b: number) => new Date(a).getFullYear() === new Date(b).getFullYear()

/** "Dec 18", with its year when it is another one */
const dateWords = (at: number, now: number) =>
  format({ month: 'short', day: 'numeric', ...(sameYear(at, now) ? {} : { year: 'numeric' }) }, at)

/** "14:02", with its day when it is not today's */
export function minuteWords(at: number, now: number): string {
  const time = format(CLOCK, at)
  return dayStart(at) === dayStart(now) ? time : `${dateWords(at, now)}, ${time}`
}

/** The heading a settled run stands under. */
export function dayWords(at: number, now: number, t: Translate): string {
  const days = Math.round((dayStart(now) - dayStart(at)) / DAY_MS)
  if (days <= 0) return t('runs.groupToday')
  return days === 1 ? t('runs.groupYesterday') : dateWords(at, now)
}
