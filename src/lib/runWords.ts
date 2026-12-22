/**
 * A run in words: who works it and for whom, on which frames, where it
 * stands, when and how long. Shared by the Runs list, a run's detail and the
 * cards above the bar, so the three never disagree. What the server did not
 * say is left out rather than guessed.
 */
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
import { getLocale, type PlainMessageKey, type Translate } from './i18n'
import { timeAgo } from './time'

export type RunStateEvent = Extract<RunEvent, { type: 'state' }>

/** Frame names by id: the frames that still exist. */
export type FrameNames = ReadonlyMap<string, string>

const STATE_WORDS = {
  queued: 'runs.queued',
  running: 'runs.working',
  needs_input: 'runs.needsInput',
  needs_review: 'runs.needsReview',
  done: 'runs.done',
  failed: 'runs.failed',
  stopped: 'runs.stopped',
} as const satisfies Record<RunState, PlainMessageKey>

const OUTCOME_WORDS = {
  kept: 'runs.kept',
  reverted: 'runs.reverted',
  mixed: 'runs.mixed',
} as const satisfies Record<RunOutcome, PlainMessageKey>

const SEP = ' · '
const join = (parts: readonly (string | undefined)[]) => parts.filter(Boolean).join(SEP)

export const runTitle = (run: Run, t: Translate) => run.title.trim() || t('runs.untitled')

/** The agent the run is with: a card left for outside agents is with the one
 *  it names, or with none yet. */
export function runAgent(run: Run): string | undefined {
  if (run.state === 'queued' && run.route) return run.route.agent
  return run.agent || undefined
}

/** "Claude Code for Alex" */
export function agentWords(run: Run, t: Translate): string {
  const agent = runAgent(run) ?? t('runs.outsideAgent')
  const owner = run.owner.name.trim()
  return owner && owner !== agent ? t('runs.agentFor', { agent, owner }) : agent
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

/** The line under a row's title; a failed run says why. */
export function aboutWords(run: Run, names: FrameNames, t: Translate): string {
  return join([agentWords(run, t), frameWords(run, names, t), run.state === 'failed' ? run.error : undefined])
}

export interface RunStanding {
  /** the run's last state event, when this browser has heard it */
  moved?: RunStateEvent
  /** what it waits on is a plan to approve, not a question */
  plan?: boolean
}

/** The move that brought the run where it is, when it is the one held. */
const lastMove = (run: Run, moved: RunStateEvent | undefined) => (moved?.payload.to === run.state ? moved : undefined)

/** The step a run at work is on, when its agent said its steps
 *  (docs/runs.md, Steps). Never a card's place in its pipeline. */
export const stepOn = (run: Run): RunProgress | undefined => (run.state === 'running' ? run.progress : undefined)

/** "Working · 3 of 5": the state, with the step it is on. */
export function standingWords(run: Run, standing: RunStanding, t: Translate): string {
  const on = stepOn(run)
  return join([stateWords(run, standing, t), on && t('runs.step', { ...on })])
}

/** "Working", "Stopped by Alex", "Ready for review" */
export function stateWords(run: Run, { moved, plan }: RunStanding, t: Translate): string {
  if (run.state === 'needs_input' && plan) return t('runs.needsApproval')
  const by = run.state === 'stopped' ? lastMove(run, moved)?.payload.by : undefined
  return by ? t('runs.stoppedBy', { name: by }) : t(STATE_WORDS[run.state])
}

/** What a queued run waits for: its place, or the agent it was left for. */
export function placeWords(run: ListedRun, t: Translate): string {
  if (run.route) return run.route.agent ? t('runs.waitsFor', { agent: run.route.agent }) : t('runs.waitsOutside')
  if (run.queuePosition === undefined) return ''
  return run.queuePosition <= 1 ? t('runs.nextInLine') : t('runs.behind', { count: run.queuePosition - 1 })
}

/** How long the current attempt has worked, as far as anyone knows. */
export function runLasted(run: Run, now: number, moved?: RunStateEvent): number | undefined {
  if (run.startedAt === undefined || run.state === 'queued') return undefined
  if (run.state === 'running') return now - run.startedAt
  const end = run.endedAt ?? lastMove(run, moved)?.at
  return end === undefined ? undefined : end - run.startedAt
}

/** Since when it stands where it does. */
export function runSince(run: Run, moved?: RunStateEvent): number {
  if (run.state === 'queued') return run.createdAt
  if (isWorkOver(run.state)) return run.endedAt ?? run.createdAt
  return lastMove(run, moved)?.at ?? run.startedAt ?? run.createdAt
}

/** A row's second figure: "3m ago · 0:48", or a queued run's place. */
export function whenWords(run: ListedRun, now: number, moved: RunStateEvent | undefined, t: Translate): string {
  if (run.state === 'queued') return placeWords(run, t) || timeAgo(run.createdAt, now)
  const lasted = runLasted(run, now, moved)
  return join([timeAgo(runSince(run, moved), now), lasted === undefined ? undefined : formatClock(lasted)])
}

const lastStates = new WeakMap<readonly RunEvent[], RunStateEvent | undefined>()

/** The last state event among those held, looked for once per list of events. */
export function lastState(events: readonly RunEvent[] | undefined): RunStateEvent | undefined {
  if (!events) return undefined
  if (!lastStates.has(events)) lastStates.set(events, findLastState(events))
  return lastStates.get(events)
}

function findLastState(events: readonly RunEvent[]): RunStateEvent | undefined {
  for (let i = events.length - 1; i >= 0; i--) {
    const event = events[i]
    if (event?.type === 'state') return event
  }
  return undefined
}

const plans = new WeakMap<readonly RunEvent[], boolean>()

/** The run waits on a plan it proposed, as far as the events held say. */
export function waitsOnPlan(events: readonly RunEvent[] | undefined): boolean {
  if (!events) return false
  if (!plans.has(events)) plans.set(events, openAsk(events)?.type === 'plan')
  return plans.get(events) ?? false
}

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
  !isWorkOver(run.state) && Boolean(run.chatMessageId || run.taskId || run.kind === 'external')

/** Whether it can be asked for again: a card's or a chat ask's run. */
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
export const dateWords = (at: number, now: number) =>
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
