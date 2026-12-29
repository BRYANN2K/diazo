/**
 * Runs: one piece of agent work from the moment it is asked for until it
 * settles, and the ordered events it produced on the way (docs/runs.md).
 *
 * A board card is a run (kind `task`), so is a chat ask (`chat`) and a batch
 * of comments or review marks the resident picks up (`review`). The row keeps
 * where the run stands; the events keep what happened, numbered by `seq` per
 * run so a client that reconnects reads what it missed over REST and then
 * follows the room without a gap or a duplicate.
 *
 * Shared by the server (server/runs.ts) and the client (src/lib/store.ts):
 * the state machine is a pure function so both sides agree on it.
 */

import { roleByAgentName } from './agents.ts'
import type { AskContext } from './askContext.ts'
import type { CardRoute } from './cardRoute.ts'

export const RUN_KINDS = ['chat', 'task', 'review', 'duel', 'automation', 'external'] as const
export type RunKind = (typeof RUN_KINDS)[number]

export const RUN_STATES = ['queued', 'running', 'needs_input', 'needs_review', 'done', 'failed', 'stopped'] as const
export type RunState = (typeof RUN_STATES)[number]

/** The composer's four notches; each provider maps them onto its own levels. */
export const RUN_EFFORTS = ['low', 'medium', 'high', 'max'] as const
export type RunEffort = (typeof RUN_EFFORTS)[number]

export const RUN_EVENT_TYPES = [
  'state',
  'text',
  'step_start',
  'step_end',
  'frame_touched',
  'sliders',
  'steps',
  'plan',
  'question',
  'answer',
  'review_decision',
  'usage',
  'error',
] as const
export type RunEventType = (typeof RUN_EVENT_TYPES)[number]

/** How the review of a run's frames ended: every one kept, every one
 *  reverted, or some of each. */
export const RUN_OUTCOMES = ['kept', 'reverted', 'mixed'] as const
export type RunOutcome = (typeof RUN_OUTCOMES)[number]

/** Where the agent says it is in its own steps: "3 of 5, Pricing table". */
export interface RunProgress {
  /** 1 for the first */
  index: number
  total: number
  label: string
}

/** Where one comment of an ask stands in its run. The agent does them one at a time: it is
 *  `on` one, and the others it has to do are `next`. */
export type AskedState = 'done' | 'on' | 'next' | 'failed'

export interface AskedComment {
  id: string
  /** its words, or what was drawn, cut short: for who has not the comment any more */
  label: string
  is: AskedState
  /** its agent asked about it, and waits for the answer: `is` stays `next`, which a page from
   *  before reads */
  asks?: true
}

/** The ask that a run is (shared/asks.ts), and its comments, in the order they are done. One
 *  that is deleted, or that a person gives to somebody else, is in the run no more. Once the
 *  run is over they stay as they were. */
export interface RunAsked {
  /** the id of the ask (reviews.id) */
  id: string
  comments: AskedComment[]
  /** comments that went out of the ask while it had them: not done, asked back, or given to
   *  somebody else. What is said of the run at its end counts those still open */
  left?: string[]
  /** the account behind the outside agent that took it last */
  account?: string
  /** the connection of that agent was taken away while it had them: they wait for it again */
  disconnected?: true
  /** a person gave the last one it had to somebody else */
  given?: { by: string; to: string }
  /** a person stopped it, and whether the agent had written anything by then */
  stopped?: { by: string; changed: boolean }
}

/** "2 of 3, A softer title": the comment an ask is on, past those that are over. */
export function askedProgress({ comments }: RunAsked): RunProgress | undefined {
  const isOver = ({ is }: AskedComment) => is === 'done' || is === 'failed'
  const now = comments.find(({ is }) => is === 'on') ?? comments.find(({ is }) => is === 'next') ?? comments.at(-1)
  if (!now) return undefined
  const total = comments.length
  return { index: Math.min(comments.filter(isOver).length + 1, total), total, label: now.label }
}

/** Who the run is for: the person who queued it. */
export interface RunOwner {
  userId?: string
  name: string
}

export interface Run {
  id: string
  canvasId: string
  pageId?: string
  kind: RunKind
  /** the agent working it (a role name, "Diazo"); changes down a pipeline */
  agent: string
  owner: RunOwner
  state: RunState
  /** the request in a line: the card's text, the ask */
  title: string
  /** the frames the run is about or touched, oldest first */
  frameIds: string[]
  /** the model id the run asked for or ran on */
  model?: string
  effort?: RunEffort
  /** the connection: `chatgpt`, `anthropic-key`, `claude-local`, `anthropic` (the server tier)… */
  provider?: string
  /** 1 on the first try; a retry of a failed or stopped run adds one */
  attempt: number
  tokensIn: number
  tokensOut: number
  costUsd?: number
  /** why a failed run failed, in words for the person */
  error?: string
  createdAt: number
  /** when the current attempt started running */
  startedAt?: number
  /** when the agent's work ended: the run settled (done, failed, stopped) or
   *  went to review; deciding on its frames later does not move it */
  endedAt?: number
  /** how the person's review of its frames ended, on a run that had one */
  outcome?: RunOutcome
  /** the board card this run is (agent_tasks.id) */
  taskId?: string
  /** the chat ask this run answers (chat_messages.id) */
  chatMessageId?: string
  /** the chat thread it belongs to, by its first line: an ask's own, or the
   *  one of the plan that queued the card */
  threadId?: string
  /** the step it is on, for a run that said its steps */
  progress?: RunProgress
  /** the usage ledger row of its latest execution (agent_runs.id) */
  agentRunId?: string
  /** its card, or its ask, is left for an outside agent (shared/cardRoute.ts) */
  route?: CardRoute
  /** the ask on comments that this run is */
  asked?: RunAsked
}

/* ---- events ---- */

export interface RunStatePayload {
  from: RunState | null
  to: RunState
  /** the person who caused it (Stop, Retry, a last decision), when one did */
  by?: string
  reason?: string
  /** back in the queue because the process running it stopped (its lease
   *  expired): the next attempt is told what this one did */
  resumed?: true
}

export interface RunTextPayload {
  /** model text since the previous text event (coalesced, about every 100 ms) */
  delta: string
}

export interface RunStepStartPayload {
  /** pairs a step_start with its step_end */
  stepId: string
  tool: string
  /** the step in words: "Read Hero", "Edit Pricing" */
  summary: string
  frameId?: string
}

export interface RunStepEndPayload {
  stepId: string
  tool: string
  ok: boolean
  /** the error's first line when the step failed */
  detail?: string
}

export interface RunFrameTouchedPayload {
  frameId: string
  name?: string
  /** the run created the frame rather than changed it */
  created?: boolean
}

/** The sliders the run put in a frame, told at the write, before anybody sees the frame. */
export interface RunSlidersPayload {
  frameId: string
  /** the variables that its last finished version did not have */
  added: string[]
  /** those that nobody can pull, by their names (`readSliders` skips them) */
  skipped: string[]
  /** they are skipped because the frame has as many as it can */
  isFull?: true
}

/** The steps the agent said it goes through, and the one it is on: once when
 *  it says them, then each time it moves to another. */
export interface RunStepsPayload {
  steps: string[]
  /** 1 for the first */
  current: number
}

export interface RunPlanPayload {
  summary: string
  screens: string[]
  /** the chat line carrying the plan card */
  messageId?: string
}

export interface RunQuestionPayload {
  /** what an answer names; absent on questions from before answers had one */
  id?: string
  text: string
  /** 2 to 4 short answers to pick from */
  options?: string[]
  /** the option the agent would pick */
  suggested?: string
  /** why it asks, or why it suggests that option, in a line */
  why?: string
  /** the chat line carrying the question; a card's question has none, it
   *  lives on its run */
  messageId?: string
}

export interface RunAnswerPayload {
  text: string
  /** the question it answers; absent when it asks for a change to a plan */
  questionId?: string
  /** the option picked, when it was one of the question's */
  option?: string
  by?: string
  /** what the person pointed at while answering */
  context?: AskContext
  /** the chat line carrying the answer, in an ask's thread */
  messageId?: string
}

/** A person's call on one frame of the run. */
export interface RunReviewDecisionPayload {
  frameId: string
  name: string
  decision: ReviewDecision
  by: string
  /** the frame was deleted by hand instead: nothing of the run is left on it */
  deleted?: true
}

export interface RunUsagePayload {
  /** this call's tokens; the row carries the totals */
  tokensIn: number
  tokensOut: number
  costUsd?: number
}

export interface RunErrorPayload {
  reason: string
  /** Retry can help (a crash, a timeout), as opposed to a missing account */
  retryable: boolean
}

export type RunEventBody =
  | { type: 'state'; payload: RunStatePayload }
  | { type: 'text'; payload: RunTextPayload }
  | { type: 'step_start'; payload: RunStepStartPayload }
  | { type: 'step_end'; payload: RunStepEndPayload }
  | { type: 'frame_touched'; payload: RunFrameTouchedPayload }
  | { type: 'sliders'; payload: RunSlidersPayload }
  | { type: 'steps'; payload: RunStepsPayload }
  | { type: 'plan'; payload: RunPlanPayload }
  | { type: 'question'; payload: RunQuestionPayload }
  | { type: 'answer'; payload: RunAnswerPayload }
  | { type: 'review_decision'; payload: RunReviewDecisionPayload }
  | { type: 'usage'; payload: RunUsagePayload }
  | { type: 'error'; payload: RunErrorPayload }

export type RunEvent = RunEventBody & {
  runId: string
  /** 1, 2, 3… per run, never reused */
  seq: number
  at: number
}

/** What GET /api/runs/:id answers: the row and one page of its events. */
export interface RunPage {
  run: Run
  events: RunEvent[]
  /** set when more events follow: ask again with `after` = this */
  nextAfter?: number
}

/* ---- the review of a run's frames ---- */

export const REVIEW_DECISIONS = ['keep', 'revert'] as const
export type ReviewDecision = (typeof REVIEW_DECISIONS)[number]

export const FRAME_REVIEWS = ['pending', 'kept', 'reverted'] as const
export type FrameReview = (typeof FRAME_REVIEWS)[number]

/** One frame a run created or changed, and what became of it. */
export interface RunFrame {
  frameId: string
  name: string
  /** false once the frame is off the canvas */
  exists: boolean
  change: 'created' | 'changed'
  decision: FrameReview
  /** the version holding the frame as it was before the run; none for a frame it created */
  beforeVersionId?: string
  /** the version holding what the run left, once something replaced it;
   *  absent while the frame on the canvas is still that */
  afterVersionId?: string
  /** written over since the run: a revert needs `force` */
  editedSince: boolean
  /** who decided, by name, and when */
  decidedBy?: string
  decidedAt?: number
}

/** What GET /api/runs/:id/frames answers. */
export interface RunFrames {
  run: Run
  frames: RunFrame[]
}

/** The frames each run left that nobody has decided on, and whether it created
 *  or changed them: run id -> frame id. */
export type PendingFrames = Record<string, Record<string, RunFrame['change']>>

/** Runs waiting for a review a room's `init` carries at most, the newest
 *  first. The rest reads over REST: a backlog must not weigh on every join. */
export const ROOM_REVIEWS_MAX = 20

export function isRunOutcome(value: unknown): value is RunOutcome {
  return typeof value === 'string' && (RUN_OUTCOMES as readonly string[]).includes(value)
}

export function isReviewDecision(value: unknown): value is ReviewDecision {
  return typeof value === 'string' && (REVIEW_DECISIONS as readonly string[]).includes(value)
}

/** The kinds of run a person reviews. The others have their own loops: a
 *  review sweep its marks, a duel its vote, an automation its schedule, an
 *  outside agent's own work the person beside it. */
export function isReviewed(kind: RunKind): boolean {
  return kind === 'task' || kind === 'chat'
}

/** The run's frames may be decided on: it waits for that, or it was cut short
 *  and what it left can still be put back. */
export function isDecidable(state: RunState): boolean {
  return state === 'needs_review' || state === 'failed' || state === 'stopped'
}

/** How a review ended, from its decisions; undefined without any. */
export function reviewOutcome(decisions: readonly FrameReview[]): RunOutcome | undefined {
  const kept = decisions.includes('kept')
  const reverted = decisions.includes('reverted')
  if (kept && reverted) return 'mixed'
  return kept ? 'kept' : reverted ? 'reverted' : undefined
}

/* ---- questions ---- */

/** The kinds of run that can put a question to a person and wait for the
 *  answer. A duel and an automation have nobody beside them to give one. */
export function canAsk(kind: RunKind): boolean {
  return kind === 'task' || kind === 'chat'
}

export const MAX_QUESTION_OPTIONS = 4
const MIN_QUESTION_OPTIONS = 2
const MAX_OPTION_CHARS = 60
const MAX_WHY_CHARS = 200

/**
 * What a question offers besides its text, as the model gave it: 2 to 4
 * distinct short labels, the one it suggests, one line of why. Labels that do
 * not make a choice (one, or none) are dropped, and so is a suggestion that is
 * not among them: the question still stands as text.
 */
export function questionChoices(
  input: Record<string, unknown>,
): Pick<RunQuestionPayload, 'options' | 'suggested' | 'why'> {
  const line = (value: unknown, max: number) =>
    typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max).trim() : ''
  const given = Array.isArray(input.options) ? input.options : []
  const labels = [...new Set(given.map((option) => line(option, MAX_OPTION_CHARS)).filter(Boolean))]
  const options = labels.length < MIN_QUESTION_OPTIONS ? [] : labels.slice(0, MAX_QUESTION_OPTIONS)
  const suggested = line(input.suggested, MAX_OPTION_CHARS)
  const why = line(input.why, MAX_WHY_CHARS)
  return {
    ...(options.length ? { options } : {}),
    ...(options.includes(suggested) ? { suggested } : {}),
    ...(why ? { why } : {}),
  }
}

/** What a run puts to the person and waits on: a question, or a plan. */
export type RunAsk = Extract<RunEventBody, { type: 'question' | 'plan' }>

/** The ask a run's events leave open: the last question or plan, unless an
 *  answer followed it. */
export function openAsk(events: readonly RunEvent[]): RunAsk | undefined {
  for (let i = events.length - 1; i >= 0; i--) {
    const event = events[i]!
    if (event.type === 'answer') return undefined
    if (event.type === 'question') return { type: event.type, payload: event.payload }
    if (event.type === 'plan') return { type: event.type, payload: event.payload }
  }
  return undefined
}

/* ---- the agent's own steps ---- */

export const MIN_RUN_STEPS = 2
export const MAX_RUN_STEPS = 6
const MAX_STEP_LABEL_CHARS = 48

/** The steps an agent names, as short distinct labels; undefined when they
 *  are not two to six. */
export function cleanRunSteps(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined
  const labels = value.map((step) => (typeof step === 'string' ? clip(step, MAX_STEP_LABEL_CHARS) : ''))
  const distinct = new Set(labels).size === labels.length && !labels.includes('')
  return distinct && labels.length >= MIN_RUN_STEPS && labels.length <= MAX_RUN_STEPS ? labels : undefined
}

/** A `steps` event as the row carries it. */
export function progressOf({ steps, current }: RunStepsPayload): RunProgress | undefined {
  const label = steps[current - 1]
  return label === undefined ? undefined : { index: current, total: steps.length, label }
}

/* ---- the state machine ---- */

/** Where each state may go. `running` → `queued` is a pipeline hand-off to
 *  the next agent; `failed` / `stopped` → `queued` is a retry. */
export const RUN_TRANSITIONS: Readonly<Record<RunState, readonly RunState[]>> = {
  queued: ['running', 'failed', 'stopped'],
  running: ['queued', 'needs_input', 'needs_review', 'done', 'failed', 'stopped'],
  needs_input: ['queued', 'running', 'done', 'failed', 'stopped'],
  needs_review: ['queued', 'done', 'failed', 'stopped'],
  done: [],
  failed: ['queued'],
  stopped: ['queued'],
}

export function isRunState(value: unknown): value is RunState {
  return typeof value === 'string' && (RUN_STATES as readonly string[]).includes(value)
}

export function isRunKind(value: unknown): value is RunKind {
  return typeof value === 'string' && (RUN_KINDS as readonly string[]).includes(value)
}

export function isRunEventType(value: unknown): value is RunEventType {
  return typeof value === 'string' && (RUN_EVENT_TYPES as readonly string[]).includes(value)
}

/** done, failed and stopped: nothing runs until a person retries */
export function isSettled(state: RunState): boolean {
  return state === 'done' || state === 'failed' || state === 'stopped'
}

/** The run still holds a place in someone's attention: waiting, working or
 *  waiting on a person. */
export function isOpen(state: RunState): boolean {
  return !isSettled(state)
}

/** The agent's work is over: settled, or only a person's review is left. */
export function isWorkOver(state: RunState): boolean {
  return isSettled(state) || state === 'needs_review'
}

/** A card's or an ask's run: its work goes back to the queue when the
 *  process running it stops, and starts over (docs/runs.md, Resume). A review
 *  sweep, an outside agent's own work and a run with no card or ask behind it
 *  cannot be started over. */
export function isResumable(run: { kind: string; taskId?: string | null; chatMessageId?: string | null }): boolean {
  return run.kind !== 'external' && run.kind !== 'review' && Boolean(run.taskId || run.chatMessageId)
}

/** An ask on comments that an outside agent was given. What that agent has stays with it while
 *  the server restarts, so its run is neither failed nor started over then. */
export const isOutsideAsk = (run: Pick<Run, 'asked' | 'route'>): boolean =>
  run.asked !== undefined && run.route !== undefined

export function canTransition(from: RunState, to: RunState): boolean {
  return RUN_TRANSITIONS[from].includes(to)
}

export interface TransitionOptions {
  by?: string
  reason?: string
  /** for `failed`: the reason the person reads */
  error?: string
  /** `running` back to `queued` as a new attempt rather than a pipeline
   *  hand-off: the outside agent that claimed it left before finishing */
  newAttempt?: boolean
  /** a new attempt because the process running it stopped (server/runner.ts) */
  resumed?: boolean
  /** for `done` out of `needs_review`: how the review ended */
  outcome?: RunOutcome
}

/**
 * The run after moving to `to` at `at`, and the state event that records the
 * move, or null when the machine does not allow it (or it is already there).
 * Pure: the caller stores and broadcasts.
 */
export function transition(
  run: Run,
  to: RunState,
  at: number,
  options: TransitionOptions = {},
): { run: Run; event: Extract<RunEventBody, { type: 'state' }> } | null {
  if (run.state === to || !canTransition(run.state, to)) return null
  const next: Run = { ...run, state: to }
  if (to === 'running') {
    /* a hand-off back to running keeps the attempt's start */
    next.startedAt ??= at
    delete next.endedAt
    const progress = next.asked && askedProgress(next.asked)
    if (progress) next.progress = progress
  }
  if (to === 'queued') {
    delete next.endedAt
    delete next.error
    /* the same work goes on after an answer or a restart; anything else
       starts it over, or hands it to another agent, with steps of its own */
    if (run.state !== 'needs_input' && !options.resumed) delete next.progress
    /* a retry is a new attempt; a pipeline hand-off is the same one */
    if (run.state === 'failed' || run.state === 'stopped' || options.newAttempt || options.resumed) {
      next.attempt = run.attempt + 1
      delete next.startedAt
    }
  }
  if (isWorkOver(to) && run.state !== 'needs_review') next.endedAt = at
  if (to === 'done' && options.outcome) next.outcome = options.outcome
  if (to === 'failed') next.error = options.error ?? options.reason ?? run.error ?? 'The run failed.'
  const payload: RunStatePayload = {
    from: run.state,
    to,
    ...(options.by ? { by: options.by } : {}),
    ...((options.reason ?? options.error) ? { reason: options.reason ?? options.error } : {}),
    ...(options.resumed && to === 'queued' ? { resumed: true as const } : {}),
  }
  return { run: next, event: { type: 'state', payload } }
}

/* ---- outside agents ---- */

/**
 * The outside agent (connected over MCP) working the run, by the name it
 * gave: an external run's agent, or a card it claimed. Undefined when a
 * resident role has it, or nobody yet.
 */
export function outsideAgent(run: Pick<Run, 'kind' | 'agent' | 'state'>): string | undefined {
  if (run.kind === 'external') return run.agent || undefined
  if (run.state === 'queued' || !run.agent || roleByAgentName(run.agent)) return undefined
  return run.agent
}

/* ---- effort ---- */

/**
 * A provider's effort level on the four notches. Today's top level ("Extra
 * high", `xhigh`) is Max; levels below Low (`minimal`, `none`) are Low.
 */
export function toRunEffort(level: string | undefined): RunEffort | undefined {
  switch (level) {
    case 'none':
    case 'minimal':
    case 'low':
      return 'low'
    case 'medium':
      return 'medium'
    case 'high':
      return 'high'
    case 'xhigh':
    case 'max':
      return 'max'
    default:
      return undefined
  }
}

/**
 * The provider level for a notch, out of the levels the connection offers:
 * the notch's own level when offered, else the closest one below it, else the
 * lowest offered. Max is the highest level offered. A missing Medium is High
 * where there is one: the providers with only Low, High and Max (DeepSeek,
 * Kimi) say themselves that Medium means High.
 */
export function fromRunEffort(effort: RunEffort, offered: readonly string[]): string | undefined {
  if (offered.length === 0) return undefined
  const rank = (level: string) => RUN_EFFORTS.indexOf(toRunEffort(level) ?? 'medium')
  const ranked = offered
    .map((level, i) => ({ level, rank: rank(level), i }))
    .sort((a, b) => a.rank - b.rank || a.i - b.i)
  if (effort === 'max') return ranked.at(-1)?.level
  const want = RUN_EFFORTS.indexOf(effort)
  const exact = ranked.filter((r) => r.rank === want)
  /* `low` and `minimal` are both Low: the one named `low` wins */
  if (exact.length) return (exact.find((r) => r.level === effort) ?? exact[0])!.level
  if (effort === 'medium') {
    const high = ranked.find((r) => r.level === 'high')
    if (high) return high.level
  }
  const below = ranked.filter((r) => r.rank < want)
  return (below.at(-1) ?? ranked[0])!.level
}

/* ---- steps in words ---- */

/** The verb a tool's step reads as; a tool missing here reads as its name. */
const STEP_VERBS: Readonly<Record<string, string>> = {
  get_canvas: 'Read the canvas',
  get_frame: 'Read',
  get_frame_html: 'Read',
  inspect_frame: 'Inspect',
  screenshot_frame: 'Look at',
  edit_frame_html: 'Edit',
  set_frame_html: 'Rewrite',
  begin_frame_rewrite: 'Start rewriting',
  append_frame_rewrite: 'Write',
  commit_frame_rewrite: 'Finish rewriting',
  create_frame: 'Create',
  update_frame: 'Update',
  delete_frame: 'Delete',
  lint_frame: 'Lint',
  check_frame: 'Check',
  set_status: 'Note',
  search_images: 'Search images',
  search_icons: 'Search icons',
  search_logos: 'Search logos',
  list_backgrounds: 'Browse backgrounds',
  generate_image: 'Generate an image',
  import_webpage: 'Import',
  view_website: 'Visit',
  reply_to_comment: 'Reply',
  resolve_comment: 'Solve a comment',
  propose_plan: 'Propose a plan',
  ask_in_chat: 'Ask a question',
  ask_question: 'Ask a question',
  start_design: 'Start designing',
  find_in_canvas: 'Search the canvas',
  find_references: 'Search the library',
  get_reference: 'Read a reference',
  create_tokens: 'Create tokens',
  set_tokens: 'Update tokens',
  create_component: 'Create a component',
  create_components: 'Create components',
  update_component: 'Update a component',
  repo_list: 'List the project',
  repo_read: 'Read the project',
  repo_search: 'Search the project',
}

/** Steps whose verb already names their whole object. */
const STEP_STANDALONE = new Set([
  'get_canvas',
  'search_images',
  'search_icons',
  'search_logos',
  'list_backgrounds',
  'generate_image',
  'resolve_comment',
  'propose_plan',
  'ask_in_chat',
  'ask_question',
  'start_design',
  'find_in_canvas',
  'find_references',
  'get_reference',
  'create_tokens',
  'set_tokens',
  'create_component',
  'create_components',
  'update_component',
  'repo_list',
  'repo_read',
  'repo_search',
])

const MAX_SUMMARY = 80

function clip(text: string, max = MAX_SUMMARY): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean
}

/** `edit_frame_html` → "Edit frame html": a tool nobody named yet. */
function humanTool(tool: string): string {
  const words = tool.replace(/[_-]+/g, ' ').trim()
  return words ? words[0]!.toUpperCase() + words.slice(1) : 'Work'
}

/**
 * One tool call in a few words for the timeline: the verb, then what it acts
 * on (a frame by name, a URL, a query). `frameName` is the name of the frame
 * the call names, when the caller could resolve it.
 */
export function describeStep(tool: string, input: unknown, frameName?: string): string {
  const args = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  const str = (key: string) => (typeof args[key] === 'string' ? (args[key] as string).trim() : '')
  const verb = STEP_VERBS[tool]
  if (tool === 'set_status') return clip(str('status') || 'Note the status')
  if (!verb) return clip(frameName ? `${humanTool(tool)}: ${frameName}` : humanTool(tool))
  if (tool === 'resolve_comment' && str('not_done')) return 'Say why a comment is not done'
  if (STEP_STANDALONE.has(tool)) {
    const detail = str('query') || str('path') || str('name')
    return clip(detail ? `${verb}: ${detail}` : verb)
  }
  const object =
    frameName ||
    (tool === 'create_frame' ? str('name') : '') ||
    str('url') ||
    (tool === 'reply_to_comment' ? 'to a comment' : '') ||
    str('frame_id')
  return clip(object ? `${verb} ${object}` : verb)
}

/* ---- client merge ---- */

/**
 * Events in seq order without duplicates: what a client holds after reading
 * a page over REST and hearing the same run live, in any interleaving.
 * `cap` keeps the newest events only.
 */
export function mergeRunEvents(
  current: readonly RunEvent[],
  incoming: readonly RunEvent[],
  cap = Infinity,
): RunEvent[] {
  const bySeq = new Map<number, RunEvent>()
  for (const event of current) bySeq.set(event.seq, event)
  let added = false
  for (const event of incoming) {
    if (bySeq.has(event.seq)) continue
    bySeq.set(event.seq, event)
    added = true
  }
  /* nothing new: the same array, so a store can skip the update */
  if (!added) return current as RunEvent[]
  const merged = [...bySeq.values()].sort((a, b) => a.seq - b.seq)
  return merged.length > cap ? merged.slice(merged.length - cap) : merged
}

/** The first seq missing below the newest event held, or undefined when the
 *  run's events are contiguous from `from`. A client asks for `after` = the
 *  returned value minus one. */
export function firstGap(events: readonly RunEvent[], from = 1): number | undefined {
  let expected = from
  for (const event of events) {
    if (event.seq < expected) continue
    if (event.seq > expected) return expected
    expected++
  }
  return undefined
}

/** The model's words so far: the text deltas joined in order. Deltas a step
 *  or any other event separates came from different turns, so they read as
 *  paragraphs rather than run together. */
export function runText(events: readonly RunEvent[]): string {
  let text = ''
  let broken = false
  for (const event of events) {
    if (event.type !== 'text') {
      broken = text.length > 0
      continue
    }
    if (broken && event.payload.delta.trim()) {
      text = `${text.trimEnd()}\n\n${event.payload.delta.trimStart()}`
      broken = false
    } else text += event.payload.delta
  }
  return text
}

export type RunStepStatus = 'live' | 'done' | 'failed'

export interface RunStep {
  stepId: string
  tool: string
  summary: string
  status: RunStepStatus
  frameId?: string
  at: number
}

/** The timeline's steps: one per step_start, closed by its step_end. A step
 *  still open once the work is over reads as failed when the run was cut off
 *  (failed, stopped), else as done. */
export function runSteps(events: readonly RunEvent[], state?: RunState): RunStep[] {
  const steps: RunStep[] = []
  const open = new Map<string, RunStep>()
  for (const event of events) {
    if (event.type === 'step_start') {
      const step: RunStep = {
        stepId: event.payload.stepId,
        tool: event.payload.tool,
        summary: event.payload.summary,
        status: 'live',
        ...(event.payload.frameId ? { frameId: event.payload.frameId } : {}),
        at: event.at,
      }
      steps.push(step)
      open.set(step.stepId, step)
    } else if (event.type === 'step_end') {
      const step = open.get(event.payload.stepId)
      if (!step) continue
      step.status = event.payload.ok ? 'done' : 'failed'
      open.delete(step.stepId)
    }
  }
  if (state && isWorkOver(state)) {
    const cut = state === 'failed' || state === 'stopped'
    for (const step of open.values()) step.status = cut ? 'failed' : 'done'
  }
  return steps
}
