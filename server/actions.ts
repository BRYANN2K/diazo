import type { LibraryInfo } from '../shared/library.ts'
import { resolveMentions, wordsBesideNames, type ResolvedMentions } from '../shared/personMentions.ts'
import { createHash } from 'node:crypto'
import { nanoid } from 'nanoid'
import { MAX_DECISION_CHARS } from '../shared/designDecisions.ts'
import { prepareChunk, prepareFrameHtml, referencesComponent } from './components.ts'
import { COMPONENT_ATTR, type ComponentDef, type ComponentIssue } from '../shared/components.ts'
import { maxPages, PageLimitError, store } from './store.ts'
import * as persist from './db/persist.ts'
import { giveBackResidentTask } from './allowance.ts'
import { beginComment, followThings } from './changedThings.ts'
import { keepIds, rememberThings } from './keptThings.ts'
import { hasLeft, isGoneFrom, MAX_EXCERPT, readPage, type PageOf } from '../shared/pageThings.ts'
import { noteAnswer, noteHeld } from './sliderAnswers.ts'
import { guardSliders, signedByHand, type AgentWrite } from './sliderGuard.ts'
import * as runLifecycle from './runLifecycle.ts'
import * as externalRuns from './externalRuns.ts'
import * as agentSteps from './agentSteps.ts'
import * as runFrames from './runFrames.ts'
import {
  allOpenRuns,
  canvasRuns,
  emit as emitRunEvent,
  getRun,
  isResumable,
  isReviewRun,
  moveRun,
  runForChat,
  readEventsOfTypes,
  runForTask,
  runOfAsk,
  setRunEffort,
  setRunRoute,
  slidersPut,
} from './runs.ts'
import * as thumbs from './thumbs.ts'
import { colorFor } from '../shared/types.ts'
import type { StackWrite } from '../shared/frameStack.ts'
import {
  DEFAULT_ROLE_ID,
  mentionedRole,
  normalizePipeline,
  roleByAgentName,
  roleById,
  roleName,
} from '../shared/agents.ts'
import { MAX_ATTACHMENTS, type AskContext, type AskDesign } from '../shared/askContext.ts'
import { canvasPages, framePageId } from '../shared/pages.ts'
import {
  isWorkOver,
  toRunEffort,
  type Run,
  type RunKind,
  type RunState,
  type TransitionOptions,
} from '../shared/runs.ts'
import {
  givesIdeas,
  openIdeas,
  waitsForAnswer,
  type CommentQuestion,
  type IdeaName,
  type IdeasAnswer,
  type IdeasQuestion,
} from '../shared/questions.ts'
import { isWaitingToBeSeen } from '../shared/solved.ts'
import { routeAllows, routeNames, sameRoute, type CardRoute, type CardRouteChoice } from '../shared/cardRoute.ts'
import {
  applyCompositionOps,
  newComposition,
  type Composition,
  type CompositionBody,
  type CompositionOp,
} from '../shared/motion.ts'
import { dropRenderJobs } from './motionJobs.ts'
import {
  canBeGiven,
  isAskId,
  isAskedOfAnother,
  isNameAsk,
  isResident,
  isSameAgent,
  keptFor,
  newAskId,
  whoHas,
  type Standing,
} from '../shared/asks.ts'
import { isOfButton } from '../shared/buttonWords.ts'
import { commentInHand as firstInHand, oldestFirst } from '../shared/agentWork.ts'
import {
  FRAME_COMMENT_SELECTOR,
  FRAME_WAS_GONE_REASON,
  SOLVED_TOGETHER_MS,
  asksInAnswer,
  closedWith,
  commentsOnCanvas,
  drawingLock,
  isCanvasComment,
  isNotDone,
  isOnCanvas,
  isTaken,
  isWaiting,
  keptComments,
  wasAsked,
  type CanvasNow,
  type CommentAnchorInput,
  type CommentStanding,
  type DrawingLock,
  type StaysSolved,
} from '../shared/comments.ts'
import {
  commentFrameId,
  isMark,
  isOnItsInk,
  isReviewMark,
  type MarkInk,
  type MarkRef,
  type MarkTarget,
  type Review,
  type ReviewMark,
} from '../shared/reviewInk.ts'
import { commentPageId, settledInk } from '../shared/commentPlace.ts'
import { isWholeFrame, type MovePlace } from '../shared/commentFacts.ts'
import {
  gathered,
  isSameThing,
  isTogether,
  onThings,
  pinnedOn,
  thingsOf,
  uncounted,
  type ThingFields,
} from '../shared/commentThings.ts'
import { isElementId } from '../shared/elementId.ts'
import {
  changesRequestedStatus,
  clearsStatus,
  DEFAULT_FRAME_STATUSES,
  findFrameStatus,
  frameStatusOf,
  isApproved,
  isReopened,
  isSignOff,
  readyForReviewStatus,
  statusRecord,
  statusView,
  type FrameStatus,
  type FrameStatusView,
} from '../shared/frameStatuses.ts'
import { frameStatusesOf } from './frameStatusLists.ts'
import {
  MAX_SKILL_CHARS,
  MAX_SKILL_DESCRIPTION_CHARS,
  MAX_SKILLS,
  SKILL_NAME_RE,
  invokedSkills,
  skillSlug,
  type CanvasSkill,
} from '../shared/skills.ts'
import { parseRunnerPick, runnerKey, type RunnerPick } from '../shared/agentRunner.ts'
import {
  describeSnippet,
  excerptOf,
  hadOwnId,
  idAt,
  idCounter,
  hasElementId,
  isAnotherElement,
  readHolder,
  stampElementId,
  standsAt,
} from './elementIds.ts'
import { idSince } from './sharedIds.ts'
import { decodeEscapedHtml, looksEscapedHtml, repairEscapedHtml } from './escapedHtml.ts'
import { fontsForCanvas } from './fonts.ts'
import { withFontFaces } from '../shared/fonts.ts'
import {
  differByQuestionsAlone,
  isSameValue,
  readSliders,
  shownValue,
  slidersAdded,
  withQuestionsOf,
  writeSlider,
} from '../shared/sliders.ts'
import { withWebFontLinks } from '../shared/webFonts.ts'
import {
  MAX_TOKENS,
  MAX_TOKEN_DESCRIPTION,
  MAX_TOKEN_THEMES,
  aliasOf,
  isThemeName,
  isTokenName,
  isTokenType,
  normalizeTokenName,
  normalizeTokenValue,
  renameThemeAttrs,
  resolveToken,
  usesToken,
  withTokenBlock,
  type DesignToken,
  type TokenEdit,
  type TokenResult,
  type TokenType,
} from '../shared/designTokens.ts'
import { env } from './env.ts'
import { emitCanvasEvent } from './events.ts'
import {
  alreadyTold,
  areClosed,
  changed,
  interrupted,
  lives,
  named,
  requestAfter,
  untold,
  type CommentLife,
  type Leaves,
} from './commentLife.ts'
import {
  CHAT_LOG_CAP,
  MAX_CHAT_TEXT_CHARS,
  chatPlanCardTitle,
  chatThreadId,
  cleanPlanReferences,
  isOpenPlan,
} from '../shared/chat.ts'
import type {
  Actor,
  CanvasGuide,
  ActorKind,
  ActivityItem,
  AgentTask,
  CardScope,
  ChatMessage,
  ChatPlan,
  DesignDecision,
  ElementComment,
  Frame,
  FrameVersion,
  GuidelineDoc,
  MemoryProposal,
  MemoryReference,
  RepoCardKind,
  RepoCardPayload,
  DriftCardPayload,
  RepoScreenRef,
  ServerMessage,
  TaskFeedback,
} from '../shared/types.ts'

/**
 * Mutations shared by the REST API and the MCP tools. Every mutation
 * appends to the canvas activity log and broadcasts to the ws room.
 */

type Broadcast = (canvasId: string, msg: ServerMessage, excludeClientId?: string) => void
type AgentTouch = (
  canvasId: string,
  agentName: string,
  frameId?: string | null,
  status?: string | null,
  owner?: string,
) => void

/* lazy because the resident depends on this module; single-flight because of
   two import() calls made at once, a test that replaces the resident only
   reaches the first: the second runs the real one */
let resident: Promise<typeof import('./resident.ts')> | undefined
const loadResident = () => (resident ??= import('./resident.ts'))

/** This canvas has work for the resident agent. */
function wakeAgent(canvasId: string) {
  loadResident()
    .then((r) => r.onFeedback(canvasId))
    .catch(() => {})
}

/** A card or an ask of this canvas stopped: the resident drops a turn nobody waits for. */
function tellCardStopped(canvasId: string) {
  loadResident()
    .then((r) => r.onCardStopped(canvasId))
    .catch(() => {})
}

let broadcast: Broadcast = () => {}
let agentTouch: AgentTouch = () => {}
/* to the tabs of one account, and to nobody else */
type TellAccount = (canvasId: string, userId: string, msg: ServerMessage) => void
let tellAccount: TellAccount = () => {}

export function wire(b: Broadcast, t: AgentTouch, toAccount: TellAccount = () => {}) {
  broadcast = b
  tellAccount = toAccount
  agentTouch = t
}

const activityLog = new Map<string, ActivityItem[]>() // canvasId -> items (newest first)

/** Fill the log maps from the database at boot. */
export function hydrateLogs(data: {
  tasks: Map<string, AgentTask[]>
  feedback: Map<string, TaskFeedback[]>
  comments: Map<string, ElementComment[]>
  /** what the rows keep of the comments whose words may change (server/commentLife.ts) */
  commentLives?: Map<string, CommentLife>
  chat?: Map<string, ChatMessage[]>
  activity: Map<string, ActivityItem[]>
  decisions: Map<string, DesignDecision[]>
  proposals: Map<string, MemoryProposal[]>
  reviews?: Map<string, Review[]>
}) {
  for (const [canvasId, list] of data.reviews ?? []) reviewLog.set(canvasId, list)
  for (const [canvasId, list] of data.tasks) taskLog.set(canvasId, list)
  for (const [canvasId, list] of data.feedback) feedbackLog.set(canvasId, list)
  for (const [canvasId, list] of data.comments) {
    list.forEach(settleDrawing)
    setApart(canvasId, list)
  }
  for (const [commentId, life] of data.commentLives ?? []) {
    lives.set(commentId, life)
    /* the server stopped before its words were told: two minutes again, from now */
    if (life.waiting) startRest(commentId)
  }
  for (const [canvasId, list] of data.chat ?? []) {
    chatLog.set(canvasId, list)
    for (const m of list) chatById.set(m.id, m)
  }
  for (const [canvasId, list] of data.activity) activityLog.set(canvasId, list)
  for (const [canvasId, list] of data.decisions) decisionLog.set(canvasId, list)
  for (const [canvasId, list] of data.proposals) proposalLog.set(canvasId, list)
  failInterruptedWork()
  hydrateAsks()
}

/** Boot: the asks whose comments an outside agent still has go on, and one that waits for an
 *  outside agent has a run, also when it was made before an ask had one. */
function hydrateAsks() {
  for (const run of allOpenRuns()) {
    if (!run.asked) continue
    const account = externalRuns.holderOf(run.id)?.ownerId
    if (account) for (const c of commentsOfRun(run)) if (isTaken(c)) takenFor.set(c.id, account)
    followAsk(run.asked.id)
  }
  for (const ask of [...reviewLog.values()].flat()) {
    const agent = ask.status === 'sent' ? askedAgent(ask) : undefined
    if (agent && !isResident(agent) && reviewMarks(ask).some(isWaiting)) startAskRun(ask, agent)
  }
}

/** A card or an ask whose run was running when the process stopped, and can
 *  start over: the runner resumes it once its lease runs out, or the outside
 *  agent that claimed it carries on (server/runner.ts, externalRuns.ts). */
function resumes(run: Run | undefined): boolean {
  return run?.state === 'running' && isResumable(run)
}

/** Work that was mid-flight when the process last died (deploy, crash,
 *  dev restart) and that nothing will resume: at boot it becomes a visible,
 *  retryable failure instead of sitting "in progress" forever. A card or an
 *  ask with a resumable run waits for the runner instead, and the comments an
 *  outside agent holds stay with it. */
function failInterruptedWork() {
  const reason = 'Interrupted by a server restart. Retry when you are ready.'
  const now = Date.now()
  for (const [canvasId, list] of taskLog) {
    for (const t of list) {
      if (t.endedAt || t.failedAt || !t.agentName) continue
      if (t.queuedBy && (resumes(runForTask(t.id)) || cardWaits(t))) continue
      if (t.queuedBy) {
        /* a claimed card whose run died — retryable */
        t.failedAt = now
        t.failureReason = reason
        runLifecycle.interrupted({ taskId: t.id }, reason)
      } else {
        /* a live status row from the dead process — just close it out */
        t.endedAt = now
      }
      persist.saveTask(canvasId, t)
    }
  }
  for (const [, list] of feedbackLog) {
    for (const f of list) {
      if (f.deliveredAt && !f.completedAt && !f.failedAt) {
        f.failedAt = now
        f.failureReason = reason
        persist.saveFeedback(f)
      }
    }
  }
  for (const [, list] of commentLog) {
    for (const c of list) {
      if (c.claimedBy && !c.resolvedAt && !c.failedAt && !isHeldOutside(c)) {
        c.failedAt = now
        c.failureReason = reason
        persist.saveComment(c)
      }
    }
  }
  for (const [, list] of chatLog) {
    for (const m of list) {
      if (m.claimedBy && !m.answeredAt && !m.failedAt && !resumes(runForChat(m.id))) {
        m.failedAt = now
        m.failureReason = reason
        runLifecycle.interrupted({ chatMessageId: m.id }, reason)
        persist.saveChatMessage(m)
      }
    }
  }
}

export function getActivity(canvasId: string): ActivityItem[] {
  return activityLog.get(canvasId) ?? []
}

function logActivity(canvasId: string, actor: Actor, message: string, frameId?: string) {
  const item: ActivityItem = {
    id: nanoid(8),
    actorName: actor.name,
    actorKind: actor.kind,
    actorColor: actor.color,
    message,
    frameId,
    at: Date.now(),
    ...(actor.runId ? { runId: actor.runId } : {}),
  }
  const list = activityLog.get(canvasId) ?? []
  list.unshift(item)
  if (list.length > 100) list.length = 100
  activityLog.set(canvasId, list)
  persist.saveActivity(canvasId, item)
  broadcast(canvasId, { type: 'activity', item })
}

export function resolveActor(
  raw: { name?: string; kind?: string; clientId?: string; owner?: string } | undefined,
): Actor {
  const kind = raw?.kind === 'agent' ? 'agent' : raw?.kind === 'user' ? 'user' : 'agent'
  const name = raw?.name?.trim() || (kind === 'agent' ? 'AI Agent' : 'Anonymous')
  return { name, kind, color: colorFor(name), clientId: raw?.clientId, owner: raw?.owner }
}

function touch(canvasId: string, actor: Actor, frameId?: string | null) {
  if (actor.kind === 'agent') signOfLife(canvasId, actor, frameId)
}

/** Every sign of life also keeps what an outside agent claimed with it. */
function signOfLife(canvasId: string, actor: Actor, frameId?: string | null, status?: string | null) {
  externalRuns.seen(canvasId, actor.name, externalRuns.accountOf(actor))
  agentTouch(canvasId, actor.name, frameId, status, actor.owner)
}

/** Refresh an agent's presence without changing its frame or status. A model
 *  turn can stay silent longer than the presence TTL, and expiry fails the
 *  run's claimed cards as "disconnected" — resident runs beat this on a timer
 *  for as long as they are actually alive. */
export function heartbeatAgent(canvasId: string, actor: Actor) {
  touch(canvasId, actor)
}

/** The frame an agent works on, before its first write there; null at the
 *  start of its work, so the frame its last run ended on is let go. */
export function agentOnFrame(canvasId: string, actor: Actor, frameId: string | null) {
  touch(canvasId, actor, frameId)
}

/** Same agent identity = same name. (Owner-scoping deferred until MCP auth.) */
function sameAgent(t: { agentName: string }, actor: Actor): boolean {
  return t.agentName === actor.name
}

/* ------------------------------------------------------------------ */
/* Agent routing: a board card carries an ordered pipeline of roles and */
/* is only ever visible to the role at its current stage. Feedback and  */
/* element comments carry a target agent instead. Untargeted work stays */
/* open to anyone — that's what outside MCP agents pick up.             */
/* ------------------------------------------------------------------ */

/** The pipeline of a card, tolerating cards queued before pipelines existed. */
export function pipelineOf(task: AgentTask): string[] {
  return task.pipeline?.length ? task.pipeline : [DEFAULT_ROLE_ID]
}

/** The agent whose turn it is on this card. */
function stageAgent(task: AgentTask): string {
  const pipeline = pipelineOf(task)
  return roleName(pipeline[Math.min(task.stage ?? 0, pipeline.length - 1)])
}

/** The card waits for a resident agent: queued, taken by nobody, not paused,
 *  and not left for an outside agent (shared/cardRoute.ts). Everything that
 *  picks the resident's cards goes through here. */
function waitsForResident(card: AgentTask): boolean {
  return Boolean(card.queuedBy) && !card.agentName && !card.failedAt && !card.endedAt && !card.route
}

/** Distinct resident agents with work waiting, in the order work arrived. */
export function pendingWorkAgents(canvasId: string): string[] {
  const names: string[] = []
  const add = (name: string) => {
    if (!names.includes(name)) names.push(name)
  }
  /* oldest first so a queue is worked in the order humans filled it */
  for (const card of [...(taskLog.get(canvasId) ?? [])].reverse()) {
    if (waitsForResident(card)) add(stageAgent(card))
  }
  for (const f of [...(feedbackLog.get(canvasId) ?? [])].reverse()) {
    if (!f.deliveredAt && !f.failedAt) add(f.targetAgent ?? roleName(DEFAULT_ROLE_ID))
  }
  for (const c of residentRequests(canvasId).reverse()) add(c.targetAgent ?? roleName(DEFAULT_ROLE_ID))
  for (const m of [...(chatLog.get(canvasId) ?? [])].reverse()) {
    if (m.forAgent && !m.claimedBy && !m.failedAt && !m.answeredAt) add(m.targetAgent ?? roleName(DEFAULT_ROLE_ID))
  }
  return names
}

/** The runs of comments and feedback that wait for Diazo. */
const queuedReviews = () => allOpenRuns().filter((run) => isReviewRun(run) && run.state === 'queued' && !run.route)

/** A card, a chat ask, a review run or an ask on comments waits for the resident here. A
 *  chat ask from before runs existed is left alone: nobody is waiting on it any more. So is
 *  a role that the words of a comment name, until something else wakes the canvas. An answer
 *  that waits by itself is from before an answer asked for its comment: it starts now. */
export function hasQueuedWork(canvasId: string): boolean {
  return (
    (taskLog.get(canvasId) ?? []).some(waitsForResident) ||
    queuedReviews().some((run) => run.canvasId === canvasId) ||
    residentRequests(canvasId).some((c) => isAskId(c.reviewId) || c.parentId !== undefined) ||
    (chatLog.get(canvasId) ?? []).some((m) => m.forAgent && !m.claimedBy && runForChat(m.id)?.state === 'queued')
  )
}

/** The canvases to pick work up on after a restart. */
export function canvasesWithQueuedWork(): string[] {
  const reviewed = queuedReviews().map((run) => run.canvasId)
  return [...new Set([...taskLog.keys(), ...chatLog.keys(), ...commentLog.keys(), ...reviewed])].filter(hasQueuedWork)
}

/** The oldest claimable item's requester and the connection it asked for. */
export interface NextWork {
  /** '' when the item predates per-user attribution */
  payer: string
  /** the card's pick; absent (and `key` '') for work on the Settings default */
  runner?: RunnerPick
  /** `payer` and the pick together: what one run claims, and what a sweep skips */
  key: string
  /** the oldest item is a chat ask: the run takes the chat's tool loop and
   *  claims only chat messages, never cards/comments/feedback */
  chat?: boolean
  /** the oldest item is an ask that draws, by id: the design loop works it
   *  alone, on its own thread */
  design?: string
  /** the oldest item is an ask on comments (shared/asks.ts), by id: it is worked alone,
   *  whatever else waits for the same person */
  ask?: string
}

export function workKey(payer: string, runner: RunnerPick | undefined): string {
  return `${payer}\n${runnerKey(runner)}`
}

/** Feedback runs on what the task it answers ran on, so a reply to a card
 *  sent to the Claude Plan stays on the Claude Plan. The pick is kept on the
 *  feedback itself; the task history is only asked for feedback left before
 *  that, while its task is still there. */
function feedbackRunner(f: TaskFeedback): RunnerPick | undefined {
  return f.runner ?? (taskLog.get(f.canvasId) ?? []).find((t) => t.id === f.taskId)?.runner
}

/**
 * Who pays for the next run, and on what: the account behind the OLDEST piece
 * of work this agent can claim, and the connection that work asked for. A run
 * bills exactly one person and calls one model, so the queue is worked one
 * requester and one connection at a time rather than sweeping several
 * people's work into a single model call on whichever account happened to
 * be found first.
 *
 * `payer` is '' when the oldest item predates per-user attribution (the
 * caller falls back to the canvas owner); the result is undefined when
 * nothing is claimable. `skip` holds work keys already found to have no
 * usable model this sweep, so one stalled requester never blocks everyone
 * behind them.
 */
export function nextWork(canvasId: string, agentName: string, skip?: ReadonlySet<string>): NextWork | undefined {
  return oldestWork(canvasId, agentName, (work) => !!skip?.has(work.key))
}

/** The oldest claimable work the predicate does not pass over. */
function oldestWork(canvasId: string, agentName: string, passOver: (work: NextWork) => boolean): NextWork | undefined {
  let oldest: { at: number; work: NextWork } | undefined
  const consider = (
    at: number,
    userId: string | undefined,
    runner: RunnerPick | undefined,
    alone: Pick<NextWork, 'chat' | 'design' | 'ask'> = {},
  ) => {
    const payer = userId ?? ''
    const key = workKey(payer, runner)
    if (passOver({ payer, key })) return
    if (!oldest || at < oldest.at) oldest = { at, work: { payer, ...(runner ? { runner } : {}), key, ...alone } }
  }
  for (const card of taskLog.get(canvasId) ?? []) {
    if (waitsForResident(card) && stageAgent(card) === agentName) {
      consider(card.startedAt, card.queuedByUserId, card.runner)
    }
  }
  for (const c of requestsFor(canvasId, agentName)) {
    const ask = askOf(c)
    consider(ask?.sentAt ?? c.at, requesterOf(c).userId, undefined, ask ? { ask: ask.id } : {})
  }
  for (const f of feedbackLog.get(canvasId) ?? []) {
    if (!f.deliveredAt && !f.failedAt && (!f.targetAgent || f.targetAgent === agentName)) {
      consider(f.at, f.fromUserId, feedbackRunner(f))
    }
  }
  for (const m of chatLog.get(canvasId) ?? []) {
    if (
      m.forAgent &&
      !m.claimedBy &&
      !m.failedAt &&
      !m.answeredAt &&
      (m.targetAgent ?? roleName(DEFAULT_ROLE_ID)) === agentName
    ) {
      consider(m.at, m.fromUserId, m.runner, m.design ? { design: m.id } : { chat: true })
    }
  }
  return oldest?.work
}

/** Who has comments or feedback waiting for this agent: '' for what predates
 *  per-user attribution. */
export function reviewers(canvasId: string, agentName: string): string[] {
  const asking = requestsFor(canvasId, agentName).map((c) => requesterOf(c).userId)
  const answering = openFeedbackFor(canvasId, agentName).map((f) => f.fromUserId)
  return [...new Set([...asking, ...answering].map((id) => id ?? ''))]
}

/** A person's oldest ask, comment or feedback waiting for this agent, with what a
 *  run for them on its connection would take: separate mode opens their review
 *  run before a worker picks it up. An ask is alone in its run; `isLeft` passes over some. */
export function nextReview(
  canvasId: string,
  agentName: string,
  userId: string,
  isLeft: (askId: string) => boolean = () => false,
): (Pick<NextWork, 'payer' | 'runner' | 'ask'> & { comments: ElementComment[]; feedback: TaskFeedback[] }) | undefined {
  const comments = openCommentsFor(canvasId, agentName, userId)
  const feedback = openFeedbackFor(canvasId, agentName, userId)
  const comment = comments[0]
  /* newest first */
  const reply = feedback.at(-1)
  const first = reply && (!comment || reply.at < comment.at) ? reply : comment
  const ask = requestsFor(canvasId, agentName)
    .flatMap((c) => ((requesterOf(c).userId ?? '') === userId ? (askOf(c) ?? []) : []))
    .filter(({ id }) => !isLeft(id))
    .sort((a, b) => sentAtOf(a) - sentAtOf(b))[0]
  if (ask && (!first || sentAtOf(ask) < first.at)) {
    const asked = openCommentsFor(canvasId, agentName, userId, '', ask.id)
    return { payer: userId, ask: ask.id, comments: asked, feedback: [] }
  }
  if (!first) return undefined
  const runner = first === reply ? feedbackRunner(reply) : undefined
  return {
    payer: userId,
    ...(runner ? { runner } : {}),
    comments: openCommentsFor(canvasId, agentName, userId, runnerKey(runner)),
    feedback: openFeedbackFor(canvasId, agentName, userId, runnerKey(runner)),
  }
}

/** The requester behind the oldest work, for callers that bill but do not
 *  run; `skip` holds requesters (not work keys) who cannot pay. */
export function nextWorkPayer(canvasId: string, agentName: string, skip?: ReadonlySet<string>): string | undefined {
  return oldestWork(canvasId, agentName, (work) => !!skip?.has(work.payer))?.payer
}

/* ------------------------------------------------------------------ */
/* Agent tasks: every set_status becomes a task entry, so the client   */
/* can show a per-agent history of work (à la Cursor's agent panel),   */
/* not just the current status. A new status completes the previous.   */
/* ------------------------------------------------------------------ */

const taskLog = new Map<string, AgentTask[]>() // canvasId -> tasks (newest first)

export function getTasks(canvasId: string): AgentTask[] {
  return taskLog.get(canvasId) ?? []
}

/** Which canvas a task lives on — routes that take a bare task id resolve it
 *  here so the canvas access check can run before mutating. */
export function taskCanvasId(taskId: string): string | undefined {
  for (const [canvasId, list] of taskLog) if (list.some((t) => t.id === taskId)) return canvasId
  return undefined
}

/** Agent announces what it is working on right now (empty string clears it). */
export function setAgentStatus(canvasId: string, actor: Actor, status: string) {
  const clean = status.trim()
  signOfLife(canvasId, actor, undefined, clean || null)

  const list = taskLog.get(canvasId) ?? []
  /* board cards stay open until explicitly completed — a status change
     narrates work ON a card, it doesn't end it */
  const open = list.find((t) => sameAgent(t, actor) && !t.endedAt && !t.queuedBy)
  if (open?.status === clean) return // same status re-posted: nothing new
  const runStartedAt = open ? (open.runStartedAt ?? open.startedAt) : undefined
  if (open) {
    open.endedAt = Date.now()
    persist.saveTask(canvasId, open)
    broadcast(canvasId, { type: 'task', task: open })
  }
  if (clean) {
    const task: AgentTask = {
      id: nanoid(8),
      agentName: actor.name,
      owner: actor.owner,
      color: actor.color,
      status: clean,
      startedAt: Date.now(),
      ...(runStartedAt ? { runStartedAt } : {}),
    }
    list.unshift(task)
    taskLog.set(canvasId, trimTaskLog(list))
    persist.saveTask(canvasId, task)
    broadcast(canvasId, { type: 'task', task })
    logActivity(canvasId, actor, `is working on: ${clean}`)
  }
}

/* ------------------------------------------------------------------ */
/* Task feedback: humans reply to a task in the UI; the text is        */
/* delivered to the agent inside its NEXT MCP tool result (MCP is      */
/* pull-based — the result-nudge layer is our channel into the agent). */
/* ------------------------------------------------------------------ */

const feedbackLog = new Map<string, TaskFeedback[]>() // canvasId -> entries (newest first)

export function getFeedback(canvasId: string): TaskFeedback[] {
  return feedbackLog.get(canvasId) ?? []
}

/** Look a feedback entry up by id (it carries its canvasId) for access checks. */
export function findFeedback(feedbackId: string): TaskFeedback | undefined {
  for (const list of feedbackLog.values()) {
    const fb = list.find((f) => f.id === feedbackId)
    if (fb) return fb
  }
  return undefined
}

export function addTaskFeedback(
  taskId: string,
  from: string,
  text: string,
  fromUserId?: string,
): TaskFeedback | undefined {
  const clean = text.trim()
  if (!clean) return undefined
  for (const [canvasId, tasks] of taskLog) {
    const task = tasks.find((t) => t.id === taskId)
    if (!task) continue
    /* a reply goes back to the agent whose work it is about — unless that was
       an outside agent, in which case it stays open to whoever shows up */
    const target = roleByAgentName(task.agentName)?.name
    const fb: TaskFeedback = {
      id: nanoid(8),
      taskId,
      canvasId,
      agentName: task.agentName,
      ...(target ? { targetAgent: target } : {}),
      from,
      ...(fromUserId ? { fromUserId } : {}),
      ...(task.runner ? { runner: task.runner } : {}),
      text: clean,
      at: Date.now(),
    }
    const list = feedbackLog.get(canvasId) ?? []
    list.unshift(fb)
    if (list.length > 100) list.length = 100
    feedbackLog.set(canvasId, list)
    persist.saveFeedback(fb)
    broadcast(canvasId, { type: 'feedback', feedback: fb })
    /* resident Doop agent picks feedback up instantly (no-op without an API
       key) */
    wakeAgent(canvasId)
    logActivity(
      canvasId,
      resolveActor({ name: from, kind: 'user' }),
      `left feedback on ${task.agentName}’s task: “${clean}”`,
    )
    return fb
  }
  return undefined
}

/** The feedback takeFeedbackFor would claim, left unclaimed: what read-only
 *  tools mention without assigning anything. */
export function openFeedbackFor(canvasId: string, agentName: string, payer?: string, runner?: string): TaskFeedback[] {
  return (feedbackLog.get(canvasId) ?? []).filter(
    (f) =>
      !f.deliveredAt &&
      !f.failedAt &&
      (!f.targetAgent || f.targetAgent === agentName) &&
      (payer === undefined || (f.fromUserId ?? '') === payer) &&
      (runner === undefined || runnerKey(feedbackRunner(f)) === runner),
  )
}

/** Open feedback this agent may take: everything addressed to it, plus
 *  untargeted feedback — that part stays a canvas-level queue where the first
 *  identified agent call wins. `runner` (a `runnerKey`) narrows the claim to
 *  one connection, since a run calls one model. */
export function takeFeedbackFor(canvasId: string, agentName: string, payer?: string, runner?: string): TaskFeedback[] {
  const pending = openFeedbackFor(canvasId, agentName, payer, runner)
  for (const f of pending) {
    f.deliveredAt = Date.now()
    f.claimedBy = agentName
    persist.saveFeedback(f)
    broadcast(canvasId, { type: 'feedback', feedback: f }) // clients flip the entry to "picked up"
  }
  return pending
}

export function failTaskFeedback(feedbackId: string, reason: string): TaskFeedback | undefined {
  for (const [canvasId, list] of feedbackLog) {
    const feedback = list.find((f) => f.id === feedbackId)
    if (!feedback) continue
    feedback.failedAt = Date.now()
    feedback.failureReason = reason
    persist.saveFeedback(feedback)
    broadcast(canvasId, { type: 'feedback', feedback })
    return feedback
  }
  return undefined
}

export function completeTaskFeedback(feedbackId: string): TaskFeedback | undefined {
  for (const [canvasId, list] of feedbackLog) {
    const feedback = list.find((f) => f.id === feedbackId)
    if (!feedback) continue
    feedback.completedAt = Date.now()
    delete feedback.failedAt
    delete feedback.failureReason
    persist.saveFeedback(feedback)
    broadcast(canvasId, { type: 'feedback', feedback })
    /* addressed feedback is a settled design decision — capture it into Memory */
    captureDecision(canvasId, {
      text: feedback.text,
      source: 'feedback',
      from: feedback.from,
      agentName: feedback.claimedBy,
    })
    return feedback
  }
  return undefined
}

export function retryTaskFeedback(feedbackId: string, by: string): TaskFeedback | undefined {
  for (const [canvasId, list] of feedbackLog) {
    const feedback = list.find((f) => f.id === feedbackId)
    if (!feedback) continue
    if (!feedback.failedAt) return feedback
    delete feedback.deliveredAt
    delete feedback.claimedBy
    delete feedback.completedAt
    delete feedback.failedAt
    delete feedback.failureReason
    persist.saveFeedback(feedback)
    broadcast(canvasId, { type: 'feedback', feedback })
    logActivity(canvasId, resolveActor({ name: by, kind: 'user' }), 'retried agent feedback')
    wakeAgent(canvasId)
    return feedback
  }
  return undefined
}

/* ------------------------------------------------------------------ */
/* Comments: pinned to a specific element inside a frame, or to a      */
/* point on the canvas. Comments mentioning @Doop are routed to the    */
/* resident agent; the rest are notes for the humans in the room.      */
/* ------------------------------------------------------------------ */

const commentLog = new Map<string, ElementComment[]>() // canvasId -> entries (newest first)
const chatLog = new Map<string, ChatMessage[]>() // canvasId -> messages (newest first)
const chatById = new Map<string, ChatMessage>() // message id -> the row, across canvases

/* Marks drawn in a review and never sent, from before what one draws was a comment:
   each is its author's alone, to share or to delete. They are kept apart from the log,
   so that nothing that gives comments to anybody can reach one. One with no known
   account stays in the database and is given to nobody. */
const unsentLog = new Map<string, ElementComment[]>() // canvasId -> marks and their answers (newest first)

/** Every comment of a canvas, those of a deleted frame included: they are kept,
 *  to come back with it. What is given to anybody goes through `getComments`. */
const allComments = (canvasId: string): ElementComment[] => commentLog.get(canvasId) ?? []

const canvasNow = (canvasId: string): CanvasNow => ({
  hasFrame: (frameId) => store.getFrame(frameId)?.canvasId === canvasId,
  comment: findComment,
})

/** The comments on the canvas now, newest first: what a room, an agent and a
 *  count get. */
export function getComments(canvasId: string): ElementComment[] {
  return commentsOnCanvas(allComments(canvasId), canvasNow(canvasId).hasFrame)
}

/** Whether a comment is on its canvas now, for what leaves later than it was written. */
export function isCommentShown(comment: ElementComment): boolean {
  return isOnCanvas(comment, canvasNow(comment.canvasId))
}

/** The requests that Diazo's own agents may begin now, newest first. What an outside agent
 *  was asked for waits for that one (shared/asks.ts). */
const residentRequests = (canvasId: string) =>
  getComments(canvasId).filter((c) => isWaiting(c) && isResident(c.targetAgent))

/** Those of them for one agent. */
const requestsFor = (canvasId: string, agentName: string) =>
  residentRequests(canvasId).filter((c) => (c.targetAgent ?? roleName(DEFAULT_ROLE_ID)) === agentName)

/** The ask a comment is in. */
const askOf = ({ canvasId, reviewId }: ElementComment): Review | undefined =>
  isAskId(reviewId) ? getReviews(canvasId).find((r) => r.id === reviewId) : undefined

export const sentAtOf = (ask: Review): number => ask.sentAt ?? ask.createdAt

/** Who the work on a comment is for, and who pays for it: the person who asked for it, else
 *  the one who wrote it. */
export function requesterOf(comment: ElementComment): { userId?: string; name: string } {
  const ask = askOf(comment)
  const { userId, name } = ask
    ? { userId: ask.authorUserId, name: ask.authorName }
    : { userId: comment.fromUserId, name: comment.from }
  return { ...(userId ? { userId } : {}), name }
}

/** Who has the comment now (shared/asks.ts), its thread read too. */
export function standingOf(comment: ElementComment): Standing {
  const answers = commentThread(comment).filter((c) => c.id !== comment.id)
  return whoHas(comment, { answers, isUnfinished: isUnfinished(comment.id) })
}

/** Look a comment up by id (it carries its canvasId) for access checks. */
export function findComment(commentId: string): ElementComment | undefined {
  for (const list of commentLog.values()) {
    const c = list.find((x) => x.id === commentId)
    if (c) return c
  }
  return undefined
}

/** Where a new comment sits: on an element inside a frame (by its
 *  `data-doop-id`), on a frame as a whole at a design point, or at a world
 *  point on one page of the canvas. */
type CommentAnchor =
  | {
      frame: Frame
      elementId?: string
      snippet: string
      /** what was clicked, with its facts; or, without a way to it, the thing that
       *  the frame does not have any more */
      about?: MarkTarget
      /** instead of it, for a click on several: all of them, the pinned one last */
      things?: MarkTarget[]
      point?: { x: number; y: number }
      elementOrigin?: { x: number; y: number }
    }
  | { pageId: string; x: number; y: number; timeStart?: number; timeEnd?: number }

/** What a client knows about the element it is pointing at: the positional
 *  path the live document answered with, the id the element already wears if
 *  any, an excerpt, and the design point of the click. */
export interface FrameAnchorInput {
  selector?: unknown
  elementId?: unknown
  snippet?: unknown
  x?: unknown
  y?: unknown
  elementOrigin?: unknown
  /** checked (`parseClicked`): what it is about, with its facts. Several were put
   *  together before the comment came (`parseTogether`) */
  targets?: readonly MarkTarget[]
}

export const MAX_ELEMENT_SELECTOR_CHARS = 1_000

/* Stamps that are in a frame's HTML in memory but not yet known to be on
   disk, per frame: the write that carries them, while one is out. An id is
   handed out only once its frame write has landed, whichever request made
   it and whether or not that first write failed. */
const unsavedStamps = new Map<string, { ids: Set<string>; drawn: Set<string>; write?: Promise<void> }>()

/* The versions of a frame that show one design, and the one they led to: between them an
   element was given its id, or the frame was moved, turned, renamed or given a status. Ink
   drawn on any of them was drawn on this design. In memory: after a start, a drawing that
   comes late from before such a change says that the frame changed. */
const stampedVersions = new Map<string, { from: Set<number>; to: number }>()

/** The version of a frame its ink was drawn on, brought up to the last one that
 *  shows the same design. */
export function drawnVersion(frameId: string, seen: number): number {
  const stamped = stampedVersions.get(frameId)
  return stamped?.from.has(seen) ? stamped.to : seen
}

/** Bring a drawing up to date that was in no list while its frame moved or changed: its
 *  version is the last one with the design it was drawn on, and its things say whether they
 *  had their id for themselves. False when nothing is new. */
function keepVersion(comment: ElementComment): boolean {
  const { ink, targets } = comment
  if (!ink?.frameId || ink.frameVersion === undefined) return false
  const { frameId, frameVersion: seen } = ink
  const version = drawnVersion(frameId, seen)
  const isChanged = version !== store.getFrame(frameId)?.updatedAt
  const noted = targets?.map((target): MarkTarget => {
    if (!target.elementId || target.frameId !== frameId) return target
    const since = idSince(frameId, target.elementId, seen)
    const idWas = since === 'shared' ? since : (target.idWas ?? (isChanged ? since : undefined))
    return idWas === target.idWas ? target : { ...target, idWas }
  })
  const isNoted = !!noted?.some((target, i) => target !== targets![i])
  if (version === seen && !isNoted) return false
  comment.ink = { ...ink, frameVersion: version }
  if (isNoted) comment.targets = noted
  return true
}

/** The frame has a new version and the same design: an element was given its id, or the
 *  frame was moved, turned, renamed or given a status. The open drawings made on the one
 *  before go along, so that none of them says the frame changed. Returns them: their rows
 *  are written after the frame's. */
function carryDrawings(frame: Frame, before: number): string[] {
  const known = stampedVersions.get(frame.id)
  stampedVersions.set(frame.id, {
    from: new Set([...(known?.to === before ? known.from : []), before]),
    to: frame.updatedAt,
  })
  const carried: string[] = []
  for (const c of allComments(frame.canvasId)) {
    if (!isMark(c) || c.resolvedAt || c.ink.frameId !== frame.id || c.ink.frameVersion !== before) continue
    c.ink = { ...c.ink, frameVersion: frame.updatedAt }
    carried.push(c.id)
  }
  return carried
}

/** The same, with the rows written. A design is its HTML and its size. */
function keepDrawings(frame: Frame, before: number) {
  for (const id of carryDrawings(frame, before)) persist.saveComment(findComment(id)!)
}

/** Resolves true once `id` is in a stored copy of the frame: at once for an
 *  id that was never pending, else after the write that carries it (a write
 *  already out is waited for; one that failed is retried once by this
 *  caller). False when the frame is gone or the write fails. */
async function stampSaved(frameId: string, id: string): Promise<boolean> {
  let tried = false
  for (;;) {
    const pending = unsavedStamps.get(frameId)
    if (!pending?.ids.has(id)) return true
    if (pending.write) {
      await pending.write
      continue
    }
    const frame = store.getFrame(frameId)
    if (tried || !frame) return false
    tried = true
    /* the row is taken from the frame as it is now: every stamp so far goes in */
    const carried = new Set(pending.ids)
    const drawn = [...pending.drawn]
    const version = frame.updatedAt
    const write: Promise<void> = persist
      .saveFrameNow(frame)
      .then(
        () => {
          /* deleted while the write was out: the write must not bring it back */
          if (!store.getFrame(frameId)) persist.deleteFrame(frame.canvasId, frameId)
          else if (drawn.length) persist.moveDrawnVersion(frame.canvasId, drawn, version)
          for (const id of drawn) pending.drawn.delete(id)
          for (const stamp of carried) pending.ids.delete(stamp)
          if (!pending.ids.size && unsavedStamps.get(frameId) === pending) unsavedStamps.delete(frameId)
        },
        (err: unknown) => {
          console.error(`[comments] element id stamp on frame ${frameId} not written:`, err)
        },
      )
      .finally(() => {
        if (pending.write === write) pending.write = undefined
      })
    pending.write = write
  }
}

/** Land a batch of `data-doop-id` stamps on a frame: the annotated HTML goes
 *  in (sign-off stands, no design-history version), every fresh id is tracked
 *  until the write that carries it is on disk, and the room sees the frame
 *  once. Callers hand the ids out only after this returns, so a link is never
 *  ahead of its stamp. Undefined when the frame is gone or the write fails. */
export async function commitElementStamps(
  frame: Frame,
  html: string,
  ids: readonly string[],
  by: string,
  kind: ActorKind = 'user',
): Promise<Frame | undefined> {
  const before = frame.updatedAt
  const next = store.updateFrame(frame.id, { html }, by, { annotation: true })
  if (!next) return undefined
  const pending = unsavedStamps.get(frame.id) ?? { ids: new Set<string>(), drawn: new Set<string>() }
  for (const id of ids) pending.ids.add(id)
  for (const id of carryDrawings(next, before)) pending.drawn.add(id)
  unsavedStamps.set(frame.id, pending)
  for (const id of ids) {
    /* the first stampSaved writes the frame carrying every pending id; the
       rest see their id already carried and return at once */
    if (!(await stampSaved(frame.id, id))) return undefined
  }
  /* deleted meanwhile: an update now would put it back on every screen, or the
     old one over the one that came back since */
  if (store.getFrame(frame.id) !== next) return undefined
  /* nothing anybody would see changed: no screen shows it as an edit */
  broadcast(next.canvasId, {
    type: 'frame:updated',
    frame: next,
    actor: resolveActor({ name: by, kind }),
    annotation: true,
  })
  return next
}

/** Make the element a positional selector names addressable by id: the id
 *  it already carries, or a fresh `data-doop-id` written into the frame's
 *  HTML as an annotation (sign-off stands, no design-history version, no
 *  activity line). Whatever names the id (a comment, a copied link) is
 *  written after this returns, so the frame carrying it is on disk first.
 *  Undefined when the frame is gone, is being streamed into, the selector
 *  does not resolve in the stored HTML, or the stamp cannot be written (it
 *  then stays in memory, unnamed, and goes to disk with a later save). */
export async function ensureElementId(
  frameId: string,
  selector: string,
  by: string,
  /** the live element's excerpt, when known: the stamp is refused if the
   *  saved element at that path is not the one the client saw */
  like?: string,
  { isShared = false }: { isShared?: boolean } = {},
): Promise<{ id: string; frame: Frame } | undefined> {
  const frame = store.getFrame(frameId)
  if (!frame || isFrameStreaming(frameId)) return undefined
  const stamped = stampElementId(frame.html, selector.slice(0, MAX_ELEMENT_SELECTOR_CHARS), { like, isShared })
  if (!stamped) return undefined
  if (stamped.html === frame.html) {
    if (!(await stampSaved(frameId, stamped.id))) return undefined
    /* the frame may have been deleted while the write was awaited */
    const current = store.getFrame(frameId)
    return current ? { id: stamped.id, frame: current } : undefined
  }
  const follow = whoPointsAt(frame, selector)
  const next = await commitElementStamps(frame, stamped.html, [stamped.id], by)
  if (next) await follow(stamped.id)
  return next ? { id: stamped.id, frame: next } : undefined
}

/** The comments that point at the element at a path by the id it has, whatever that is.
 *  Call this before a stamp takes the place of the id, and its answer after: a comment on
 *  this element takes the new id, and a drawing that may be on it or on another with the
 *  same id says so from then on. */
function whoPointsAt(frame: Frame, selector: string): (elementId: string) => Promise<void> {
  const { id: frameId, canvasId, html, updatedAt } = frame
  const comments = allComments(canvasId).filter((c) => commentFrameId(c) === frameId)
  const holder = comments.length ? readHolder(html, selector) : undefined
  if (!holder) return async () => {}
  /* a click may be on several things, one of which is this one */
  const isOn = (c: ElementComment) => c.elementId === holder.id || c.targets?.some((t) => t.elementId === holder.id)
  const clicks = comments.filter((c) => !isOnItsInk(c) && isOn(c) && holder.isIt({}) === true)
  const drawn = comments.filter(isOnItsInk).flatMap((comment) =>
    (comment.targets ?? []).flatMap((target) => {
      if (target.frameId !== frameId || target.elementId !== holder.id) return []
      const version = comment.ink.frameVersion
      const isIt = holder.isIt({ ...target, isUnchanged: version === updatedAt })
      return isIt ? [{ comment, target, version, isIt }] : []
    }),
  )
  return async (elementId) => {
    const renamed = (target: MarkTarget) => (target.elementId === holder.id ? { ...target, elementId } : target)
    for (const comment of clicks) {
      if (comment.elementId === holder.id) comment.elementId = elementId
      if (comment.targets) comment.targets = comment.targets.map(renamed)
    }
    for (const { comment, target, version, isIt } of drawn) {
      const isSure =
        isIt === true && (version === updatedAt || (await isStillItsThing(target, { frameId, html, version })))
      const found: Partial<MarkTarget> = {
        ...(isIt === true ? { elementId } : {}),
        ...(isSure ? {} : { idWas: 'shared' as const }),
      }
      /* what is known of its HTML may be newer than what was read before the history */
      const isTarget = (t: MarkTarget) =>
        t.frameId === frameId && t.elementId === target.elementId && t.selector === target.selector
      comment.targets = comment.targets?.map((t) => (isTarget(t) ? { ...t, ...found } : t))
    }
    for (const comment of new Set([...clicks, ...drawn.map((d) => d.comment)])) {
      /* deleted while the stamp was written */
      if (findComment(comment.id) !== comment) continue
      persist.saveComment(comment)
      broadcast(canvasId, { type: 'comment', comment })
    }
  }
}

/** A frame is about to change, or has: `before` is what it was. The drawings on it note
 *  whether their elements had an id for themselves, while that can still be read. */
function noteIds(before: Pick<Frame, 'id' | 'canvasId' | 'html' | 'updatedAt'>) {
  const { id: frameId, html } = before
  const count = idCounter(html)
  const isTwice = (id: string) => html.indexOf(id) !== html.lastIndexOf(id)
  for (const comment of [...allComments(before.canvasId), ...allUnsent(before.canvasId)]) {
    if (!isOnItsInk(comment) || comment.ink.frameId !== frameId || !comment.targets) continue
    const isOnIt = comment.ink.frameVersion === before.updatedAt
    let isNoted = false
    const targets = comment.targets.map((target): MarkTarget => {
      const { elementId, idWas } = target
      if (!elementId || target.frameId !== frameId || idWas === 'shared') return target
      if (!isTwice(elementId) && (idWas || !isOnIt)) return target
      const holders = count(elementId)
      const now = holders > 1 ? 'shared' : holders === 1 && isOnIt ? 'own' : idWas
      if (!now || now === idWas) return target
      isNoted = true
      return { ...target, idWas: now }
    })
    if (!isNoted) continue
    comment.targets = targets
    persist.saveComment(comment)
  }
}

/** Whether the one element that has the id of a drawing in this HTML is the one that was
 *  drawn on, when the frame has changed since. */
export async function isStillItsThing(
  target: MarkTarget,
  { frameId, html, version }: { frameId: string; html: string; version: number | undefined },
): Promise<boolean> {
  if (!target.elementId || target.idWas) return target.idWas !== 'shared'
  if (version !== undefined && idSince(frameId, target.elementId, version) === 'shared') return false
  const known =
    version === undefined
      ? []
      : await persist.designsAround(frameId, version).catch((err: unknown) => {
          console.error(`[comments] the history of frame ${frameId} could not be read:`, err)
          return []
        })
  return hadOwnId([...known, html], target.elementId, target)
}

/** Give an id to each of these elements of a frame, in one write. Undefined for one that
 *  is not there, or not the one its browser saw; all of them are when the frame is gone,
 *  is being streamed into or could not be written. The HTML is read and changed in one
 *  step, so nothing that somebody else edits is lost. */
async function ensureElementIds(
  frameId: string,
  wanted: readonly { selector: string; like?: string }[],
  by: string,
): Promise<Array<string | undefined>> {
  const frame = store.getFrame(frameId)
  const none = wanted.map(() => undefined)
  if (!frame || isFrameStreaming(frameId)) return none
  let html = frame.html
  const fresh: string[] = []
  const follows: Array<() => Promise<void>> = []
  const ids = wanted.map(({ selector, like }) => {
    const stamped = stampElementId(html, selector.slice(0, MAX_ELEMENT_SELECTOR_CHARS), like ? { like } : {})
    if (stamped && stamped.html !== html) {
      fresh.push(stamped.id)
      const follow = whoPointsAt(frame, selector)
      follows.push(() => follow(stamped.id))
    }
    html = stamped?.html ?? html
    return stamped?.id
  })
  if (fresh.length && !(await commitElementStamps(frame, html, fresh, by))) return none
  for (const follow of follows) await follow()
  const saved = await Promise.all(ids.map((id) => id !== undefined && stampSaved(frameId, id)))
  return ids.map((id, i) => (saved[i] ? id : undefined))
}

/** The things of one frame, each by the id of its element. One that cannot have an id
 *  keeps its path, but no path to something else that took its place. */
export async function nameThings(frameId: string, things: readonly MarkTarget[], by: string): Promise<MarkTarget[]> {
  const paths = things.flatMap((thing) => {
    const { selector, elementId, kind, click } = thing
    /* a click gives an id of its own to a thing whose id was written by hand, as alone */
    const isNamed = elementId !== undefined && (!click || isElementId(elementId))
    if (isNamed || !selector || kind !== 'element' || isWholeFrame(thing)) return []
    /* what a loop went round has no excerpt: its tag and its words say whether it is there */
    if (!click?.snippet && !standsAt(store.getFrame(frameId)?.html ?? '', selector, thing)) return []
    return [{ thing, selector, ...(click?.snippet ? { like: click.snippet } : {}) }]
  })
  const ids = await ensureElementIds(frameId, paths, by)
  const html = store.getFrame(frameId)?.html ?? ''
  return things.map((thing) => {
    const at = paths.findIndex((path) => path.thing === thing)
    const path = paths[at]
    const { selector, ...own } = thing
    if (!path) return thing.elementId ? own : thing
    const elementId = ids[at]
    if (elementId) return { ...own, elementId }
    if (own.elementId) return own
    return path.like && isAnotherElement(html, selector!, path.like) ? own : thing
  })
}

/** An anchor inside a frame, as a client sent it. An element is kept by the
 *  id it carries, else stamped from the positional selector; when neither
 *  works (the element left or changed meanwhile, it came from a script, or the
 *  frame is mid-stream) the comment lands on the frame at the point instead,
 *  with the HTML and the name the element had, so it is never lost. A
 *  client that sends no point (older apps) still gets a frame comment, one
 *  that is listed without a pin. */
async function frameAnchor(frame: Frame, input: FrameAnchorInput, by: string): Promise<CommentAnchor> {
  const point =
    Number.isFinite(input.x) && Number.isFinite(input.y) ? { x: Number(input.x), y: Number(input.y) } : undefined
  const origin = input.elementOrigin
  const elementOrigin =
    point &&
    origin &&
    typeof origin === 'object' &&
    'x' in origin &&
    'y' in origin &&
    Number.isFinite(origin.x) &&
    Number.isFinite(origin.y)
      ? { x: Number(origin.x), y: Number(origin.y) }
      : undefined
  const placement = { ...(point ? { point } : {}), ...(elementOrigin ? { elementOrigin } : {}) }
  const snippet = String(input.snippet ?? '').slice(0, 400)
  const selector = String(input.selector ?? '').trim()
  const onElement = selector !== '' && selector !== FRAME_COMMENT_SELECTOR
  if (isTogether(input)) return togetherAnchor(frame, input.targets ?? [], by)
  const clicked = input.targets?.[0]
  if (
    isElementId(input.elementId) &&
    hasElementId(frame.html, input.elementId) &&
    (await stampSaved(frame.id, input.elementId))
  ) {
    return { frame, elementId: input.elementId, snippet, ...onThing(clicked, input.elementId), ...placement }
  }
  if (onElement) {
    const stamped = await ensureElementId(frame.id, selector, by, snippet || undefined)
    if (stamped)
      return {
        ...{ frame: stamped.frame, elementId: stamped.id, snippet },
        ...onThing(clicked, stamped.id),
        ...placement,
      }
  }
  const isLost = snippet !== '' && (onElement || isElementId(input.elementId))
  if (!isLost) {
    const about = clicked && isWholeFrame(clicked) ? { about: clicked } : {}
    return { frame, snippet: '', ...about, ...(point ? { point } : {}) }
  }
  const lost = point && lostThing(frame.id, snippet, point)
  /* the thing left, and what one clicked is still true */
  const facts = clicked?.facts?.does === 'point' ? { facts: clicked.facts } : {}
  return { frame, snippet, ...(lost ? { about: { ...lost, ...facts } } : {}), ...(point ? { point } : {}) }
}

/** Several things of a frame that one comment is on: its pin is on the last. */
async function togetherAnchor(frame: Frame, targets: readonly MarkTarget[], by: string): Promise<CommentAnchor> {
  const named = await nameThings(frame.id, thingsOf({ targets }), by)
  const { snippet = '', elementId, x, y, elementOrigin } = pinnedOn(named) ?? {}
  return {
    frame: store.getFrame(frame.id) ?? frame,
    ...(elementId ? { elementId } : {}),
    snippet,
    things: gathered(named, uncounted({ targets })),
    ...(x !== undefined && y !== undefined ? { point: { x, y } } : {}),
    ...(elementOrigin ? { elementOrigin } : {}),
  }
}

/** What was clicked, by the id that its element has now. */
function onThing(clicked: MarkTarget | undefined, elementId: string): { about?: MarkTarget } {
  /* a click on a thing is not one on the whole page, whatever its browser says */
  if (clicked?.facts?.does !== 'point') return {}
  if (isWholeFrame(clicked)) return { about: clicked }
  const { selector: _selector, ...thing } = clicked
  return { about: { ...thing, elementId } }
}

/** What was clicked, by its tag and its words, like the target of a drawing. It has no
 *  path: something else may stand there now. */
function lostThing(frameId: string, snippet: string, { x, y }: { x: number; y: number }): MarkTarget | undefined {
  const thing = describeSnippet(snippet)
  return (
    thing && {
      frameId,
      kind: 'element',
      relation: 'points',
      tag: thing.tag.slice(0, 40),
      ...(thing.text ? { text: thing.text.slice(0, 80) } : {}),
      bbox: { x, y, width: 0, height: 0 },
    }
  )
}

export async function addElementComment(
  frameId: string,
  input: FrameAnchorInput & { text: string } & ArrivingWords,
  from: string,
  fromUserId?: string,
  kind: ActorKind = 'user',
): Promise<ElementComment | undefined> {
  const frame = store.getFrame(frameId)
  if (!frame || !input.text.trim()) return undefined
  const anchor = await frameAnchor(frame, input, from)
  /* a frame deleted while its element was being stamped takes no comment */
  if (!store.getFrame(frameId)) return undefined
  const { text, id, unfinished, mentions, asks } = input
  const words = { text, from, fromUserId, kind, id, unfinished, mentions, asks }
  /* an agent does not wait for the database, a person does */
  return kind === 'agent' ? postComment(frame.canvasId, anchor, words) : postWritten(frame.canvasId, anchor, words)
}

/** The anchor as it is written onto a comment; what the anchor does not
 *  carry is absent, so a moved comment sheds its old frame, element or page. */
function anchorFields(
  anchor: CommentAnchor,
): Pick<
  ElementComment,
  'frameId' | 'elementId' | 'snippet' | 'targets' | 'pageId' | 'x' | 'y' | 'elementOrigin' | 'timeStart' | 'timeEnd'
> {
  if ('frame' in anchor) {
    return {
      frameId: anchor.frame.id,
      ...(anchor.elementId ? { elementId: anchor.elementId } : {}),
      snippet: anchor.snippet,
      ...(anchor.things ? { targets: anchor.things } : anchor.about ? { targets: [anchor.about] } : {}),
      ...anchor.point,
      ...(anchor.elementOrigin ? { elementOrigin: anchor.elementOrigin } : {}),
    }
  }
  return {
    snippet: '',
    pageId: anchor.pageId,
    x: anchor.x,
    y: anchor.y,
    ...(anchor.timeStart !== undefined ? { timeStart: anchor.timeStart } : {}),
    ...(anchor.timeEnd !== undefined ? { timeEnd: anchor.timeEnd } : {}),
  }
}

/** Comments anchored by a positional CSS path before element ids existed:
 *  stamp each element and keep the comment on it. Runs once after boot, frame
 *  by frame: every stamp for a frame is written and awaited before the
 *  comments naming those ids are, so a crash in between leaves selectors to
 *  retry, never a comment pointing at an id no frame carries. A path that no
 *  longer resolves spends its selector and leaves a lost anchor (frame and
 *  snippet, no pin): HTML only drifts further, so retrying it would not help.
 *  A malformed selector, a frame that will not parse or a failed write is
 *  logged and left for the next boot; one bad row never stops the others.
 *  The comments are in memory and displayed throughout; pins appear as the
 *  stamps land, with the frames broadcast to anyone already in the room. */
export async function backfillElementIds(
  legacy: Map<string, string>,
): Promise<{ stamped: number; lost: number; failed: number }> {
  const byFrame = new Map<string, Array<{ comment: ElementComment; selector: string }>>()
  for (const [commentId, selector] of legacy) {
    const comment = findComment(commentId)
    if (!comment?.frameId || !store.getFrame(comment.frameId)) continue
    const list = byFrame.get(comment.frameId) ?? []
    list.push({ comment, selector })
    byFrame.set(comment.frameId, list)
  }
  const counts = { stamped: 0, lost: 0, failed: 0 }
  for (const [frameId, rows] of byFrame) {
    const found: Array<{ comment: ElementComment; id: string }> = []
    const lost: ElementComment[] = []
    /* one frame's canvas at a time; the idle sweep gives it back afterwards */
    let html = (await store.loadFrame(frameId))?.html
    if (html === undefined) continue
    for (const { comment, selector } of rows) {
      try {
        const result = stampElementId(html, selector)
        if (result) {
          html = result.html
          found.push({ comment, id: result.id })
        } else lost.push(comment)
      } catch (err) {
        counts.failed++
        console.error(`[comments] element id backfill: comment ${comment.id} on frame ${frameId}:`, err)
      }
    }
    try {
      const frame = store.getFrame(frameId)
      if (frame && html !== frame.html) {
        const next = store.updateFrame(frameId, { html }, frame.updatedBy, { annotation: true })
        if (!next) continue
        await persist.saveFrameNow(next)
        broadcast(next.canvasId, {
          type: 'frame:updated',
          frame: next,
          actor: resolveActor({ name: next.updatedBy, kind: 'user' }),
        })
      }
      for (const { comment, id } of found) {
        if (reanchored(comment)) continue
        comment.elementId = id
        await persist.saveCommentNow(comment)
        broadcast(comment.canvasId, { type: 'comment', comment })
        counts.stamped++
      }
      for (const comment of lost) {
        if (reanchored(comment)) continue
        await persist.saveCommentNow(comment)
        counts.lost++
      }
    } catch (err) {
      counts.failed += found.length + lost.length
      console.error(`[comments] element id backfill: frame ${frameId} not written, left for the next boot:`, err)
    }
  }
  return counts
}

/* a thread moved while the backfill awaited a write: the move replaced the
   comment in the log and saved its new anchor (spending the selector), so
   the object the backfill holds is stale and writing it would undo the move */
function reanchored(comment: ElementComment): boolean {
  return findComment(comment.id) !== comment
}

/** Re-pin a thread where its root pin was dropped: on an element, on a
 *  frame as a whole or on the canvas, on any frame of the same canvas. The
 *  root and its replies move together, since replies inherit the anchor.
 *  Undefined when the comment, the frame or the page is not there. */
export async function moveComment(
  commentId: string,
  input: CommentAnchorInput,
  by: string,
): Promise<ElementComment | undefined> {
  const found = findComment(commentId)
  if (!found) return undefined
  const root = found.parentId ? findComment(found.parentId) : found
  if (!root) return undefined
  const canvas = store.getCanvas(root.canvasId)
  if (!canvas) return undefined
  let anchor: CommentAnchor
  if ('frameId' in input) {
    const frame = store.getFrame(input.frameId)
    if (!frame || frame.canvasId !== root.canvasId) return undefined
    anchor = await frameAnchor(frame, input, by)
    if (!store.getFrame(frame.id)) return undefined
    if (frame.id === root.frameId) anchor = movedAmong(findComment(root.id) ?? root, anchor)
  } else {
    if (!canvasPages(canvas).some((page) => page.id === input.pageId)) return undefined
    anchor = { pageId: input.pageId, x: input.x, y: input.y }
  }
  const { targets, ...place } = anchorFields(anchor)
  const list = commentLog.get(root.canvasId) ?? []
  let moved = root
  list.forEach((c, i) => {
    if (c.id !== root.id && c.parentId !== root.id) return
    const {
      frameId: _frameId,
      elementId: _elementId,
      elementOrigin: _elementOrigin,
      targets: _targets,
      pageId: _pageId,
      x: _x,
      y: _y,
      ...rest
    } = c
    /* what it is about goes with the first comment: its answers are about that one */
    const next: ElementComment = { ...rest, ...place, ...(targets && c.id === root.id ? { targets } : {}) }
    Object.assign(next, beginComment(next, frameOf, c))
    list[i] = next
    if (c.id === root.id) moved = next
    persist.saveComment(next)
    broadcast(root.canvasId, { type: 'comment', comment: next })
  })
  /* a comment nobody was told of yet is not said to have moved: its one line comes with its words */
  if (!lifeOf(root).created) return moved
  const frame = 'frame' in anchor ? anchor.frame : undefined
  logActivity(
    root.canvasId,
    resolveActor({ name: by, kind: 'user' }),
    frame ? `moved a comment to “${frame.name}”` : 'moved a comment onto the canvas',
    frame?.id,
  )
  return moved
}

/** Where a pin was let go on its own frame: a comment on several things keeps the others,
 *  and what it is on now is the last. A thing it was on already is not there twice, and
 *  then none goes. */
function movedAmong(comment: ElementComment, anchor: CommentAnchor): CommentAnchor {
  /* with none of them left, it is about the new one alone */
  if (!isTogether(comment) || !('frame' in anchor) || hasThingLeft(comment)) return anchor
  const [onto] = thingsOf(anchorFields(anchor))
  if (!onto) return anchor
  const before = thingsOf(comment)
  const others = before.filter((thing) => !isSameThing(thing, onto))
  const kept = others.length < before.length ? others : before.slice(0, -1)
  return { ...anchor, things: gathered([...kept, onto], uncounted(comment)) }
}

/** Whether two times are a range inside the composition of a page. */
export function isSceneTime(canvasId: string, pageId: string, start: unknown, end: unknown): boolean {
  const comp = store.getComposition(canvasId, pageId)
  if (!comp || typeof start !== 'number' || typeof end !== 'number') return false
  return start >= 0 && end > start && end <= comp.duration
}

/** A comment pinned to a point on the canvas (world coordinates on one of
 *  its pages) rather than to an element — a note about the layout, a gap
 *  between frames, or a spot where something should go. */
export async function addCanvasComment(
  canvasId: string,
  input: {
    pageId: string
    x: number
    y: number
    text: string
    timeStart?: number
    timeEnd?: number
  } & ArrivingWords,
  from: string,
  fromUserId?: string,
): Promise<ElementComment | undefined> {
  const canvas = store.getCanvas(canvasId)
  if (!canvas || !canvasPages(canvas).some((page) => page.id === input.pageId)) return undefined
  if (!Number.isFinite(input.x) || !Number.isFinite(input.y)) return undefined
  const { timeStart, timeEnd } = input
  if ((timeStart !== undefined || timeEnd !== undefined) && !isSceneTime(canvasId, input.pageId, timeStart, timeEnd))
    return undefined
  return postWritten(
    canvasId,
    {
      pageId: input.pageId,
      x: input.x,
      y: input.y,
      ...(input.timeStart !== undefined ? { timeStart: input.timeStart } : {}),
      ...(input.timeEnd !== undefined ? { timeEnd: input.timeEnd } : {}),
    },
    {
      text: input.text,
      from,
      fromUserId,
      id: input.id,
      unfinished: input.unfinished,
      mentions: input.mentions,
      asks: input.asks,
    },
  )
}

/** Reply inside a thread: the reply inherits the root comment's anchor (its
 *  element, or its point on the canvas). `asks` is the agent its words ask for that
 *  comment: the answer says so, and the caller places the request on the comment in the
 *  same step (server/commentWords.ts, the way in for an answer that a person writes). */
export function replyToComment(
  commentId: string,
  text: string,
  from: string,
  fromUserId?: string,
  kind: ActorKind = 'user',
  mentions?: ResolvedMentions,
  asks?: string,
  /* what an agent asks with these words (`askQuestion`) */
  question?: CommentQuestion,
): ElementComment | undefined {
  const open = openThread(commentId)
  if (!open) return undefined
  const anchor = replyAnchor(open)
  if (!anchor || !text.trim()) return undefined
  endWait(open.root)
  return postComment(open.root.canvasId, anchor, {
    text,
    from,
    fromUserId,
    kind,
    parentId: open.root.id,
    mentions,
    asks,
    question,
  })
}

/** An answer that is here already asks this agent now: its role went unasked when it came,
 *  since no task was left. */
export function answerAsks(answer: ElementComment, agent: string) {
  answer.targetAgent = agent
  persist.saveComment(answer)
  broadcast(answer.canvasId, { type: 'comment', comment: answer })
}

function replyAnchor({ root, frame }: { root: ElementComment; frame?: Frame }): CommentAnchor | undefined {
  if (frame) {
    const point = root.x !== undefined && root.y !== undefined ? { point: { x: root.x, y: root.y } } : {}
    return {
      frame,
      ...(root.elementId ? { elementId: root.elementId } : {}),
      snippet: root.snippet,
      ...point,
      ...(root.elementOrigin ? { elementOrigin: root.elementOrigin } : {}),
    }
  }
  return isCanvasComment(root) ? { pageId: root.pageId, x: root.x, y: root.y } : undefined
}

/** The root a reply to this comment would land under, with its frame when
 *  it is an element comment (a canvas comment has none), or undefined when
 *  the thread is resolved or its frame is gone — checked before any metering
 *  so a rejected reply never costs a resident task. */
export function openThread(commentId: string): { root: ElementComment; frame?: Frame } | undefined {
  const parent = findComment(commentId)
  if (!parent) return undefined
  const root = parent.parentId ? findComment(parent.parentId) : parent
  if (!root || root.resolvedAt || !isCommentShown(root)) return undefined
  if (isCanvasComment(root)) return { root }
  const frame = root.frameId ? store.getFrame(root.frameId) : undefined
  if (!frame) return undefined
  return { root, frame }
}

/** How the words of a comment come. */
interface ArrivingWords {
  /** chosen by the browser, and free (server/commentWrites.ts, `once`) */
  id?: string
  /** nothing leaves before `tellWords`, as they may still change. `picked` is who their
   *  author chose in the list of names; `whole` words do not change, and wait for a moment
   *  alone, while the database writes whom they ask */
  unfinished?: { picked: readonly string[]; whole?: boolean }
  /** who the text @mentions, read by the caller (server/canvasPeople.ts) */
  mentions?: ResolvedMentions
  /** the agent that these words ask, when their author may (server/commentWords.ts) */
  asks?: string
}

interface NewComment extends ArrivingWords {
  text: string
  from: string
  fromUserId?: string
  kind?: ActorKind
  parentId?: string
  /** what was drawn: such a comment may have no words. `snippet` is the HTML of a
   *  thing that the frame does not have any more */
  drawn?: { ink: MarkInk; targets: MarkTarget[]; refs: MarkRef[]; snippet?: string }
  question?: CommentQuestion
}

/* The moments of a canvas's comments, each later than the one before: when one
   was left, or when a role was asked. Thread order is read from `at` after a
   restart, and `diazo wait` wakes only for what is later than what it saw. */
const lastMoment = new Map<string, number>()

export function nextMoment(canvasId: string): number {
  const at = Math.max(Date.now(), (allComments(canvasId)[0]?.at ?? 0) + 1, (lastMoment.get(canvasId) ?? 0) + 1)
  lastMoment.set(canvasId, at)
  return at
}

/** The one way in for an answer, and for the comment of an agent: it is told at once,
 *  and its write goes on by itself. */
function postComment(canvasId: string, anchor: CommentAnchor, words: NewComment): ElementComment | undefined {
  const comment = compose(canvasId, anchor, words)
  if (!comment) return undefined
  persist.saveComment(comment)
  tellNew(comment, words)
  return comment
}

/** The one way in for what a person clicks or draws: the database has it first, then
 *  everybody hears of it. Throws when the database refuses, and then nobody did.
 *  Undefined when its place went away meanwhile. */
async function postWritten(
  canvasId: string,
  anchor: CommentAnchor,
  words: NewComment,
): Promise<ElementComment | undefined> {
  const comment = compose(canvasId, anchor, words)
  if (!comment) return undefined
  await persist.saveCommentNow(comment, words.unfinished && untold(words.unfinished.picked))
  if (lostPlace(comment)) {
    persist.forgetComment(comment.id)
    return undefined
  }
  /* something newer was told while the database wrote: this one comes after it. Its frame
     may have been moved, or an element given its id, which is no change of the design */
  const isLater = lastMoment.get(canvasId) !== comment.at
  const isCarried = keepVersion(comment)
  if (isLater) comment.at = nextMoment(canvasId)
  if (isLater || isCarried) persist.saveComment(comment)
  tellNew(comment, words)
  return comment
}

/** What a comment is about that is gone, clicked or drawn. The page counts only for
 *  one that is off every frame. */
export function lostPlace(comment: ElementComment): 'frame' | 'page' | undefined {
  if (!isCommentShown(comment)) return 'frame'
  if (commentFrameId(comment)) return undefined
  const canvas = store.getCanvas(comment.canvasId)
  return canvas && canvasPages(canvas).some((page) => page.id === comment.pageId) ? undefined : 'page'
}

/** A new comment, which nobody knows of yet. */
function compose(
  canvasId: string,
  anchor: CommentAnchor,
  { id, text, from, fromUserId, parentId, mentions, asks, unfinished, drawn, question }: NewComment,
): ElementComment | undefined {
  const clean = text.trim()
  if (!clean && !drawn) return undefined
  /* a role of Diazo that the words of a new comment name picks it up. Words that nobody
     read ask by the role that stands in them */
  const named = asks ?? (mentions || parentId ? undefined : resolveMentions(clean, {}).agents[0])
  const target = unfinished ? undefined : named
  /* a reply in a mark's thread belongs to its review, so it stays in memory as long as the
     review. An ask has the first comments of its threads alone */
  const rootReview = parentId ? findComment(parentId)?.reviewId : undefined
  const reviewId = isAskId(rootReview) ? undefined : rootReview
  const comment: ElementComment = {
    id: id ?? nanoid(8),
    canvasId,
    ...anchorFields(anchor),
    from,
    ...(fromUserId ? { fromUserId } : {}),
    text: clean,
    at: nextMoment(canvasId),
    ...(target ? { targetAgent: target, ...(parentId ? {} : { forAgent: true }) } : {}),
    ...(parentId ? { parentId } : {}),
    ...(reviewId ? { reviewId } : {}),
    ...(drawn ?? (unfinished && !unfinished.whole ? { changes: true } : {})),
    ...(question ? { question } : {}),
  }
  return { ...comment, ...beginComment(comment, frameOf) }
}

/** A comment is on its canvas from here on, for everybody. */
function tellNew(comment: ElementComment, { kind = 'user', mentions, unfinished }: NewComment) {
  const { canvasId } = comment
  commentLog.set(canvasId, trimCommentLog([comment, ...allComments(canvasId)]))
  if (unfinished) {
    stepLife(comment, untold(unfinished.picked))
    startRest(comment.id)
  }
  broadcast(canvasId, { type: 'comment', comment })
  if (!unfinished) announce(comment, kind, mentions?.ids)
}

/** What leaves once for a comment: its line in the activity, its request to a
 *  role, and its event, which the emails and the webhooks follow. */
function announce(comment: ElementComment, kind: ActorKind, people: readonly string[] = []) {
  const { canvasId, text, parentId, ink } = comment
  const frameId = commentFrameId(comment)
  const frame = frameId ? store.getFrame(frameId) : undefined
  const excerpt = text.length > 80 ? text.slice(0, 77) + '…' : text
  const where = frame ? `in “${frame.name}”` : 'on the canvas'
  const did = parentId
    ? `replied to a comment ${where}`
    : ink
      ? `drew on ${frame ? `“${frame.name}”` : 'the canvas'}`
      : frame
        ? `commented on an element in “${frame.name}”`
        : 'commented on the canvas'
  logActivity(canvasId, resolveActor({ name: comment.from, kind }), excerpt ? `${did}: “${excerpt}”` : did, frame?.id)
  if (comment.forAgent) {
    /* @Doop mention: the resident agent picks it up instantly (no-op without
       an API key) */
    wakeAgent(canvasId)
  }
  emitCanvasEvent(canvasId, {
    type: parentId ? 'comment.replied' : 'comment.created',
    comment,
    frame,
    actorKind: kind,
    ...(people.length ? { mentions: [...people] } : {}),
  })
}

/** The whole conversation a comment belongs to, oldest first. */
export function commentThread(comment: ElementComment): ElementComment[] {
  const rootId = comment.parentId ?? comment.id
  /* the log is newest-first; reverse before the (stable) sort so replies
     posted within the same millisecond keep their arrival order */
  return [...(commentLog.get(comment.canvasId) ?? [])]
    .reverse()
    .filter((c) => c.id === rootId || c.parentId === rootId)
    .sort((a, b) => a.at - b.at)
}

/** Open comments for this agent, oldest first: those of one ask, else those whose words
 *  @mention it. A comment carries no pick, so it is claimed only by a run on the Settings
 *  default (`runner` '' or unset). */
export function openCommentsFor(
  canvasId: string,
  agentName: string,
  payer?: string,
  runner?: string,
  ask?: string,
): ElementComment[] {
  if (runner) return []
  return requestsFor(canvasId, agentName)
    .filter((c) => askOf(c)?.id === ask && (payer === undefined || (requesterOf(c).userId ?? '') === payer))
    .sort(oldestFirst)
}

/* when the last comment was taken: each is taken later than the one before, so the moment
   tells one taking from the next (`stillHas`) */
let lastTaken = 0

function claim(comment: ElementComment, agent: string) {
  lastTaken = Math.max(Date.now(), lastTaken + 1)
  /* one that waited for an answer kept its moment, and so its place: it is done next */
  comment.claimedAt = (!comment.claimedBy && comment.claimedAt) || lastTaken
  comment.claimedBy = agent
}

/** Whether a run still has a comment it took. It has not once a person named an agent for
 *  it since, the same one or another: the comment is no longer its own to answer or close. */
export function stillHas(taken: ElementComment): boolean {
  const now = findComment(taken.id)
  return !!now && now.claimedBy === taken.claimedBy && now.claimedAt === taken.claimedAt
}

/** The open comments (openCommentsFor), claimed by the agent one after the other, the oldest
 *  first: that is the order it does them in (`commentInHand`). Each as it was taken, which is
 *  what `stillHas` compares. */
export function takeAgentCommentsFor(
  canvasId: string,
  agentName: string,
  payer?: string,
  runner?: string,
  ask?: string,
): ElementComment[] {
  const pending = openCommentsFor(canvasId, agentName, payer, runner, ask)
  if (ask) heldAsks.delete(ask)
  for (const c of pending) {
    endWait(c)
    takenFor.delete(c.id)
    claim(c, agentName)
    heldTasks.delete(c.id)
    persist.saveComment(c)
    broadcast(canvasId, { type: 'comment', comment: c }) // pins flip to "Diazo is on it"
  }
  if (ask) followAsk(ask)
  return pending.map((c) => ({ ...c }))
}

export function failComment(commentId: string, reason: string): ElementComment | undefined {
  for (const [canvasId, list] of commentLog) {
    const comment = list.find((c) => c.id === commentId)
    if (!comment || comment.resolvedAt) continue
    comment.failedAt = Date.now()
    comment.failureReason = reason
    persist.saveComment(comment)
    broadcast(canvasId, { type: 'comment', comment })
    if (comment.reviewId) followAsk(comment.reviewId)
    return comment
  }
  return undefined
}

/** How the agent that has a comment ends it without doing it. */
export interface NotDone {
  /** why, in the words of the agent. A person it names is told, as in any of its answers */
  reason: string
  mentions?: ResolvedMentions
}

/** Why an agent cannot end a comment this way. */
export type StaysAsItIs = 'solved' | 'gone' | 'free' | { with: string }

/** What this agent has of a thread, and who has it when the agent does not. */
function heldIn(root: ElementComment, agent: OutsideAgent & { isDiazo?: boolean }) {
  /* a request from before an answer asked for its comment is on the answer itself */
  const taken = commentThread(root).filter(isTaken)
  /* an agent from outside may call itself Diazo: what Diazo took is not its own */
  const isDiazos = (c: ElementComment) => isResident(c.claimedBy) && !takenFor.has(c.id)
  const mine = taken.filter((c) => !isWithAnother(c, agent) && (agent.isDiazo || !isDiazos(c)))
  return { mine, holder: taken[0]?.claimedBy }
}

/**
 * The agent that has a comment says that it did not do it. Its reason is an answer in the
 * thread, and the comment is open, and out of its ask: the rest of the ask goes on. Said twice,
 * it counts once. One step with nothing awaited, so that a Stop, a Solve or another ask comes
 * before it or after it, and never in the middle.
 */
export function leaveNotDone(
  commentId: string,
  agent: OutsideAgent & { isDiazo?: boolean },
  { reason, mentions }: NotDone,
): { comment: ElementComment; answer?: ElementComment } | { stays: StaysAsItIs } {
  const found = findComment(commentId)
  const root = found?.parentId ? findComment(found.parentId) : found
  if (!root) return { stays: 'gone' }
  if (root.resolvedAt) return { stays: 'solved' }
  const { mine, holder } = heldIn(root, agent)
  if (!mine.length) {
    if (isNotDone(root) && isSameAgent(root.claimedBy, agent.name)) return { comment: root }
    return { stays: holder ? { with: holder } : 'free' }
  }
  const answer = replyToComment(root.id, reason, agent.name, agent.account, 'agent', mentions)
  if (!answer) return { stays: 'gone' }
  for (const comment of mine) {
    comment.failedAt = Date.now()
    delete comment.failureReason
    delete comment.forAgent
    comment.targetAgent = comment.claimedBy
    takenFor.delete(comment.id)
    leaveAsk(comment, comment)
    persist.saveComment(comment)
    broadcast(comment.canvasId, { type: 'comment', comment })
  }
  return { comment: mine[0]!, answer }
}

/** Start again on a comment whose words name a role of Diazo. Any other one is asked for
 *  again (server/commentAsks.ts, `retryAsk`). */
export function retryComment(commentId: string, by: string): ElementComment | undefined {
  for (const [canvasId, list] of commentLog) {
    const comment = list.find((c) => c.id === commentId)
    if (!comment || comment.resolvedAt) continue
    if (!comment.failedAt) return comment
    dropClaim(comment)
    persist.saveComment(comment)
    broadcast(canvasId, { type: 'comment', comment })
    logActivity(canvasId, resolveActor({ name: by, kind: 'user' }), 'retried a comment', comment.frameId)
    wakeAgent(canvasId)
    return comment
  }
  return undefined
}

/* ---- questions (shared/questions.ts) ---- */

export interface Question {
  text: string
  /** what one can press, none or more */
  choices: string[]
  /** two ideas to choose from, in place of words */
  ideas?: IdeasQuestion
  mentions?: ResolvedMentions
}

/**
 * The agent that has a comment asks about it, in the thread. Nobody is on it from here on, and
 * nobody takes or solves it until a person answers (`answerQuestion`). It stays in its ask, whose
 * run says that it waits once nothing else is left to do. One step with nothing awaited.
 */
export function askQuestion(
  commentId: string,
  agent: OutsideAgent & { isDiazo?: boolean },
  { text, choices, ideas, mentions }: Question,
): { comment: ElementComment; question: ElementComment } | { stays: StaysAsItIs | 'asking' } {
  const root = rootOf(commentId)
  if (!root) return { stays: 'gone' }
  if (root.resolvedAt) return { stays: 'solved' }
  if (waitsForAnswer(root)) return { stays: 'asking' }
  const { mine, holder } = heldIn(root, agent)
  if (!mine.length) return { stays: holder ? { with: holder } : 'free' }
  const asked = ideas ?? { kind: 'words' as const, choices }
  const question = replyToComment(root.id, text, agent.name, agent.account, 'agent', mentions, undefined, asked)
  if (!question) return { stays: 'gone' }
  endIdeas(root, question)
  if (!askOf(root)) writeAskFor(root)
  for (const comment of mine) takenFor.delete(comment.id)
  for (const comment of mine.filter((c) => c !== root)) {
    dropClaim(comment)
    delete comment.forAgent
    persist.saveComment(comment)
    broadcast(comment.canvasId, { type: 'comment', comment })
  }
  delete root.claimedBy
  delete root.forAgent
  root.targetAgent = agent.name
  root.questionId = question.id
  persist.saveComment(root)
  broadcast(root.canvasId, { type: 'comment', comment: root })
  runOfQuestion(root)
  return { comment: root, question }
}

/** A role that words named was asked without an ask: one is written when it asks, so that its
 *  run can say that it waits, and the answer has an ask to go on in. */
function writeAskFor(root: ElementComment) {
  const { userId, name } = requesterOf(root)
  const before = root.reviewId
  root.reviewId = writeAsk(root.canvasId, root, name, userId).id
  if (before) settleReview(before)
}

/** The run of the ask that a question is in, opened when it has none, says where it stands. */
function runOfQuestion(root: ElementComment) {
  const ask = askOf(root)
  if (!ask) return
  startAskRun(ask, root.targetAgent ?? roleName(DEFAULT_ROLE_ID))
  followAsk(ask.id)
}

/** The question of a comment is over: the answer that asked keeps what ended it, so that its
 *  buttons go, and do not come back. */
function endQuestion(root: ElementComment, answer?: string) {
  const asked = root.questionId === undefined ? undefined : findComment(root.questionId)
  delete root.questionId
  if (!asked?.question || asked.question.ended) return
  saveQuestion(asked, { ...asked.question, ended: answer ? { answer } : {} })
}

/** What an answer asked is over, or is asked again. */
function saveQuestion(asked: ElementComment, question: CommentQuestion) {
  asked.question = question
  persist.saveComment(asked)
  broadcast(asked.canvasId, { type: 'comment', comment: asked })
}

/** The ideas that one could still take while the agent had the comment are over: it asks something
 *  else now (`by`), or the comment is solved. */
function endIdeas(root: ElementComment, by?: ElementComment) {
  for (const one of commentThread(root))
    if (one !== by && givesIdeas(one) && !one.question.ended) saveQuestion(one, { ...one.question, ended: {} })
}

/** Two others were asked for, with this answer: the agent has the comment again, and the two that
 *  are here can be taken until it gives them. */
export function keepIdeas(asked: IdeasAnswer, answer: ElementComment) {
  const root = findComment(asked.parentId)
  if (root) delete root.questionId
  saveQuestion(asked, { ...asked.question, others: answer.id })
}

/**
 * A person takes an idea: `html` is the page with it. The change is the agent's, with the page of
 * now as its "before", and the agent solved the comment, whoever had it meanwhile. One step with
 * nothing awaited.
 */
export function takeIdea(asked: IdeasAnswer, name: IdeaName, html: string, by: { id: string; name: string }) {
  const root = findComment(asked.parentId)
  const frame = root && commentFrameId(root)
  if (!root || !frame) return undefined
  const agent = resolveActor({ name: asked.from, kind: 'agent' })
  if (!askOf(root)) writeAskFor(root)
  /* somebody who looked for two others has nothing to do any more: a task that nobody began goes back */
  if (isWaiting(root)) returnTask(releaseTask(root.id))
  delete root.questionId
  delete root.forAgent
  if (!isSameAgent(root.claimedBy, agent.name)) dropClaim(root)
  delete root.failedAt
  delete root.failureReason
  claim(root, agent.name)
  root.targetAgent = agent.name
  updateFrame(frame, { html }, agent, { chosenFor: root })
  saveQuestion(asked, { ...asked.question, ended: { took: name, by: by.name, byId: by.id } })
  const solved = resolveComment(root.id, agent.name, { user: by, agent })
  if (solved) noteSolvedByAgent(solved, { name: agent.name })
  return solved
}

/** The page is back to what it was before an idea of this comment: one can choose again. */
export function offerIdeasAgain(commentId: string) {
  const root = findComment(commentId)
  const last = root && commentThread(root).filter(givesIdeas).at(-1)
  if (!root || root.resolvedAt || !last?.question.ended?.took) return
  const { ended: _ended, others: _others, ...question } = last.question
  saveQuestion(last, question)
  root.questionId = last.id
  root.targetAgent = last.from
  if (!askOf(root)) writeAskFor(root)
  persist.saveComment(root)
  broadcast(root.canvasId, { type: 'comment', comment: root })
  runOfQuestion(root)
}

/** The two ideas of this comment that one can take now. */
export const ideasOf = (root: ElementComment): IdeasAnswer | undefined =>
  root.resolvedAt ? undefined : openIdeas(commentThread(root))

/**
 * A person who can edit answered. The comment waits for the agent that asked, like one that was
 * asked for, and its ask takes a new time, which wakes `diazo wait`. No task is spent: it is the
 * same ask.
 */
export function answerQuestion(rootId: string, answer: ElementComment) {
  const root = findComment(rootId)
  if (!root || !waitsForAnswer(root)) return
  endQuestion(root, answer.id)
  root.forAgent = true
  persist.saveComment(root)
  broadcast(root.canvasId, { type: 'comment', comment: root })
  const ask = askOf(root)
  if (ask) sendAgain(ask)
  runOfQuestion(root)
  if (isResident(root.targetAgent)) wakeAgent(root.canvasId)
}

/** An ask waits for its agent again, with a new time. */
function sendAgain(ask: Review) {
  ask.sentAt = nextMoment(ask.canvasId)
  persist.saveReview(ask)
  broadcast(ask.canvasId, { type: 'review', review: ask })
}

/** The words that asked an agent for this comment, to remember them once it is done: its
 *  own, those of the last answer that asked for it, or both. An answer that has nothing but
 *  names says nothing by itself: then the comment is what was asked. Nor does one of a button,
 *  which stands for the answer before it. */
function wordsThatAsked(root: ElementComment): ElementComment[] {
  if (!wasAsked(root)) return []
  const answer = commentThread(root)
    .reverse()
    .find((c) => c.parentId === root.id && asksInAnswer(c) && !c.forAgent && !isOfButton(c.text))
  const agents = answer?.targetAgent ? [answer.targetAgent] : []
  const beside = answer ? wordsBesideNames(answer.text, { agents }).replace(/@\S+/gu, '') : ''
  const says = /[\p{L}\p{N}]/u.test(beside)
  const isOwn = !says || !isNameAsk(root.reviewId)
  return [...(isOwn ? [root] : []), ...(answer && says ? [answer] : [])]
}

/** Resolve a thread. An answer that asked an agent for the comment stands for it. `statusBy` is who a frame status move the review loop
 *  makes is attributed to (the person, and the agent working for them); by
 *  default the resolver by name. */
export function resolveComment(commentId: string, by: string, statusBy?: StatusBy): ElementComment | undefined {
  /* what waits for a person's answer: no agent solves it, the one that asked included, and a
     person who does ends the question */
  const asked = rootOf(commentId)
  if (asked && waitsForAnswer(asked)) {
    if (statusBy?.agent) return undefined
    if (asked.id === commentId) endQuestion(asked)
  }
  if (asked?.id === commentId && !asked.resolvedAt) endIdeas(asked)
  for (const [canvasId, list] of commentLog) {
    const named = list.find((x) => x.id === commentId)
    if (!named) continue
    const root = named.parentId && (named.forAgent || asksInAnswer(named)) ? findComment(named.parentId) : undefined
    const c = root ?? named
    if (c.resolvedAt) return c
    /* resolving the root closes its whole thread: an open reply under a
       resolved pin would be invisible yet still queued for an agent */
    const closing = c.parentId ? [c] : list.filter((x) => x.id === c.id || (x.parentId === c.id && !x.resolvedAt))
    endWait(c)
    /* a resolved @agent comment was an instruction that got carried out —
       capture it as a decision (plain human-to-human notes are not; nor
       is a mark with no note, whose words are its ink) */
    const asked = new Set([
      ...(c.parentId ? [] : wordsThatAsked(c)),
      ...closing.filter((x) => x.parentId && wasAsked(x)).reverse(),
    ])
    const resolvedAt = momentToSolve(c, by)
    for (const item of closing) {
      item.resolvedBy = by
      item.resolvedAt = resolvedAt
      heldTasks.delete(item.id)
      persist.saveComment(item)
      broadcast(canvasId, { type: 'comment', comment: item })
    }
    remember(c, [...asked], by)
    emitCanvasEvent(canvasId, {
      type: 'comment.resolved',
      comment: c,
      frame: c.frameId ? store.getFrame(c.frameId) : undefined,
      by,
    })
    if (!c.parentId && c.reviewId) {
      settleReview(c.reviewId)
      returnTask(releaseAsk(c.reviewId))
    }
    if (!c.parentId) settleCommentedFrame(c, statusBy ?? { user: { id: '', name: by } })
    return c
  }
  return undefined
}

/** One time for a comment and the answers that close with it. It is later than the answers
 *  that this person closed before by themselves, so that these are told apart (`closedWith`). */
function momentToSolve(comment: ElementComment, by: string): number {
  const before = commentThread(comment).flatMap((c) =>
    c.parentId === comment.id && c.resolvedAt && c.resolvedBy === by ? [c.resolvedAt + SOLVED_TOGETHER_MS + 1] : [],
  )
  return Math.max(Date.now(), ...before)
}

/** Memory has one decision for a comment, however often it is solved: the words that asked, then
 *  those that were added each time it was asked again. */
function remember(comment: ElementComment, asked: readonly ElementComment[], by: string) {
  const { canvasId, frameId } = comment
  const known = decisionOf(comment)
  const isKnown = (words: string) => `\n${known?.text ?? ''}\n`.includes(`\n${words}\n`)
  const said = asked.filter(({ text }) => text.trim() && !isOfButton(text) && !isKnown(text))
  const [first] = said
  if (!first) return
  captureDecision(canvasId, {
    id: known?.id ?? comment.id,
    text: [...(known ? [known.text] : []), ...said.map((c) => c.text)].join('\n'),
    source: 'comment',
    frameId,
    from: known?.from ?? first.from,
    agentName: comment.claimedBy ?? first.claimedBy ?? (by !== first.from ? by : undefined),
  })
}

/** What Memory has of this comment since it was solved before. A decision has the id of its
 *  comment. One from before that has an id of its own, and is told by its words: another comment
 *  with the same words, of the same person on the same frame, has one too. */
function decisionOf({ id, canvasId, at, text, from, frameId }: ElementComment): DesignDecision | undefined {
  const decisions = getDecisions(canvasId)
  const own = decisions.find((d) => d.id === id)
  if (own) return own
  const isSame = (one: { from: string; frameId?: string }) => one.from === from && one.frameId === frameId
  const comments = allComments(canvasId)
  const ids = new Set(comments.map((c) => c.id))
  const isOld = (d: DesignDecision) => d.source === 'comment' && d.at >= at && !ids.has(d.id)
  const old = decisions.filter((d) => isOld(d) && isSame(d) && `${d.text}\n`.startsWith(`${text}\n`))
  const hasOwn = new Set(decisions.map((d) => d.id))
  const others = comments.filter(
    (c) => c.id !== id && !hasOwn.has(c.id) && (c.resolvedAt ?? 0) >= at && c.text === text && isSame(c),
  )
  return old[others.length]
}

/** The first comment of the thread that this one is in. */
function rootOf(commentId: string): ElementComment | undefined {
  const found = findComment(commentId)
  return found?.parentId ? findComment(found.parentId) : found
}

/** Why a comment cannot open again. Undefined for one that can, and for one that is open. */
export function whyStaysSolved(commentId: string): StaysSolved | undefined {
  const root = rootOf(commentId)
  if (!root) return 'comment'
  return root.resolvedAt ? lostPlace(root) : undefined
}

/**
 * Open a solved comment again, with the answers that closed with it. Nobody is asked and
 * nobody is told: no event leaves, so no email and no webhook, and the status of its frame
 * stays. What they kept of an earlier ask goes before anything is sent. An answer stands for
 * its comment. One that is open, or that cannot open (`whyStaysSolved`), is answered as it is.
 */
export function openAgain(commentId: string, by: string): ElementComment | undefined {
  const root = rootOf(commentId)
  if (!root?.resolvedAt || whyStaysSolved(commentId)) return root
  const { canvasId } = root
  const opening = [root, ...closedWith(root, allComments(canvasId))]
  keepWhoWasAsked(root)
  for (const item of opening) {
    delete item.resolvedBy
    delete item.resolvedAt
    dropRequest(item)
    /* of a review from before a drawing was a comment, which `dropRequest` leaves */
    delete item.reviewId
  }
  things.openedAgain(root)
  /* the comment first: a page that let the thread go drops an answer without its comment */
  for (const item of opening) {
    persist.saveComment(item)
    broadcast(canvasId, { type: 'comment', comment: item })
  }
  logActivity(canvasId, resolveActor({ name: by, kind: 'user' }), 'opened a comment again', commentFrameId(root))
  return root
}

/** The words of this comment asked their agent already, or were closed before they could:
 *  once it is open again only another name in them asks (`requestInWords`). */
function keepWhoWasAsked(root: ElementComment) {
  const life = lifeOf(root)
  const { before: asked = life.asked } = askedInWords(root)
  /* the words of a click that came whole never change: nothing is kept for it */
  if (lives.has(root.id) || root.ink) stepLife(root, { ...life, ...(asked ? { asked } : {}), closedAt: life.change })
}

/** What a link learns of a comment of this canvas: a word, for whoever may look at it. */
export function commentStanding(canvasId: string, commentId: string): CommentStanding {
  const root = rootOf(commentId)
  if (!root || root.canvasId !== canvasId || lostPlace(root)) return 'gone'
  return root.resolvedAt ? 'solved' : 'open'
}

/* ------------------------------------------------------------------ */
/* Ink (shared/reviewInk.ts): what a person draws is one open comment, */
/* pinned to the canvas at the top-left of its ink, and saved at once. */
/* A review is from before: nothing makes a new one, and the agents    */
/* finish the ones they were sent. What is asked now is an ask          */
/* (shared/asks.ts), a row of the same table.                          */
/* ------------------------------------------------------------------ */

const reviewLog = new Map<string, Review[]>() // canvasId -> reviews (newest first)

/** What stays in memory (shared/comments.ts), with every comment of a review
 *  not yet done: a long conversation must never push an open mark out. */
const trimCommentLog = (list: readonly ElementComment[]) =>
  keptComments(list, (c) => !!c.reviewId && findReview(c.reviewId)?.status !== 'done')

export function getReviews(canvasId: string): Review[] {
  return reviewLog.get(canvasId) ?? []
}

export function findReview(reviewId: string): Review | undefined {
  for (const list of reviewLog.values()) {
    const found = list.find((r) => r.id === reviewId)
    if (found) return found
  }
  return undefined
}

/** The reviews a page needs: an ask that is over tells it nothing more, except who asked while the
 *  pin of one of its comments may still wait to be seen (shared/solved.ts). A review that was
 *  never sent is nobody's business. */
export function reviewsForRoom(canvasId: string): Review[] {
  const now = Date.now()
  const told = new Set(
    getComments(canvasId).flatMap((c) => (isWaitingToBeSeen(c, now) && c.reviewId ? [c.reviewId] : [])),
  )
  return getReviews(canvasId).filter(
    (r) => r.status !== 'draft' && (!isAskId(r.id) || r.status === 'sent' || told.has(r.id)),
  )
}

/** The marks of a review, or the comments of an ask, that are on the canvas now, oldest first. */
export function reviewMarks(review: Review): ElementComment[] {
  return marksOf(review, getComments(review.canvasId))
}

function marksOf(review: Review, comments: readonly ElementComment[]): ElementComment[] {
  const isIn = isAskId(review.id) ? (c: ElementComment) => !c.parentId : isReviewMark
  return comments.filter((c) => c.reviewId === review.id && isIn(c)).sort((a, b) => a.at - b.at)
}

export interface DrawingInput {
  /** chosen by the browser, so that a save made twice is one comment */
  id?: string
  /** its words are on their way (`ArrivingWords`) */
  unfinished?: { picked: readonly string[] }
  /** absent: the page its frame is on now */
  pageId?: string
  ink: MarkInk
  targets: MarkTarget[]
  refs: MarkRef[]
  /** the words it already has, when its page closes */
  text?: string
  /** the excerpt of the first thing under the ink, as the browser saw it */
  like?: string
}

/** Where a drawing's thread is pinned: its badge, at the top-left of its ink. */
function markPin(ink: MarkInk): { x: number; y: number } {
  return { x: Math.round(ink.bbox.x), y: Math.round(ink.bbox.y) }
}

/** The ink of a sketch as it is saved, with its pin and the frames it goes over. */
export type DrawnInk = Pick<ElementComment, 'ink' | 'refs' | 'x' | 'y'>

/** The version of its frame is the last one with the same design, as for a new drawing. */
export function drawnInk(ink: MarkInk, refs: MarkRef[]): DrawnInk {
  const { frameId, frameVersion } = ink
  const version =
    frameId !== undefined && frameVersion !== undefined ? { frameVersion: drawnVersion(frameId, frameVersion) } : {}
  return { ink: { ...ink, ...version }, refs, ...markPin(ink) }
}

/* the drawings from before December 2026 that were given the turn of their frame
   (shared/commentPlace.ts) and whose rows do not have it yet */
const unsavedTurns = new Set<string>()

/** Let an old drawing follow its frame. Its row is written the day the frame is
 *  turned or resized: until then a start of the server finds the same turn again. */
function settleDrawing(comment: ElementComment) {
  const frame = comment.ink?.frameId ? store.getFrame(comment.ink.frameId) : undefined
  const ink = frame && comment.ink && settledInk(comment.ink, frame)
  if (!ink) return
  comment.ink = ink
  unsavedTurns.add(comment.id)
}

/** The frame is about to be turned or resized: what was drawn on it is written with
 *  the turn it had, which nothing could find again. */
function saveTurns(frame: Frame, patch: Partial<Pick<Frame, 'width' | 'height' | 'rotation'>>) {
  if (!unsavedTurns.size) return
  if (patch.width === undefined && patch.height === undefined && !('rotation' in patch)) return
  const unsent = allUnsent(frame.canvasId).filter((c) => c.ink?.frameId === frame.id)
  for (const comment of [...commentsOfFrame(frame), ...unsent]) {
    if (unsavedTurns.delete(comment.id)) persist.saveComment(comment)
  }
}

/** The page a drawing is on: the one it names, else the one of its frame, which may
 *  have left the page that is gone. Undefined when there is none. */
function pageOfDrawing(canvasId: string, { pageId, ink }: DrawingInput): string | undefined {
  const canvas = store.getCanvas(canvasId)
  if (!canvas) return undefined
  if (canvasPages(canvas).some((page) => page.id === pageId)) return pageId
  const frame = ink.frameId ? store.getFrame(ink.frameId) : undefined
  return frame && framePageId(canvas, frame)
}

/** Save what a person drew as one open comment on its page. Its words come later
 *  (`writeWords`). Undefined when its place is gone. */
export async function addDrawnComment(
  canvasId: string,
  input: DrawingInput,
  from: string,
  fromUserId?: string,
): Promise<ElementComment | undefined> {
  if (!pageOfDrawing(canvasId, input)) return undefined
  const named = await nameInk(input, from)
  const pageId = pageOfDrawing(canvasId, input)
  if (!pageId) return undefined
  const { ink } = input
  /* read after the id was given, so the version is the frame's as it is now */
  const version =
    ink.frameId !== undefined && ink.frameVersion !== undefined
      ? { frameVersion: drawnVersion(ink.frameId, ink.frameVersion) }
      : {}
  return postWritten(
    canvasId,
    { pageId, ...markPin(ink) },
    {
      text: input.text ?? '',
      from,
      fromUserId,
      id: input.id,
      unfinished: input.unfinished,
      drawn: { ink: { ...ink, ...version }, ...named, refs: input.refs },
    },
  )
}

type Named = Pick<DrawingInput, 'ink' | 'targets' | 'like'>

/** The things under some ink, as they are saved: each takes its id. */
export async function nameInk(input: Named, by: string): Promise<{ targets: MarkTarget[]; snippet?: string }> {
  const sent = { ...input, targets: await tellApart(input, by) }
  return isTogether(sent) ? nameTogether(sent, by) : nameFirstTarget(sent, by)
}

/** Things that share an id each take one of their own: nothing else would tell them apart
 *  after an edit. An id that is on one element stays, and so does one that a film moves.
 *  The path has then said what it had to, also of a thing that took its own id meanwhile. */
async function tellApart({ ink, targets }: Named, by: string): Promise<MarkTarget[]> {
  const apart: MarkTarget[] = []
  for (const target of targets) {
    const { selector, idWas, alike = 0, ...thing } = target
    const { elementId } = thing
    if (!elementId) {
      apart.push(target)
      continue
    }
    const frame = thing.frameId === ink.frameId ? store.getFrame(thing.frameId) : undefined
    const seen = ink.frameVersion
    if (!frame || seen === undefined) {
      apart.push(thing)
      continue
    }
    const isUnchanged = drawnVersion(frame.id, seen) === frame.updatedAt
    const at = isUnchanged && selector ? idAt(frame.html, selector, thing) : undefined
    const wasShared = idSince(frame.id, elementId, seen) === 'shared'
    /* its tab saw more of the same than the HTML has: a script made some, so the path may be
       the one of a copy. A tab may also not have heard yet that one of them took its own id */
    const isCopied = !!at && !wasShared && alike > at.alike
    if (selector && at?.id === elementId && !isCopied) {
      const stamped =
        at.isShared && !isInFilm(frame, elementId)
          ? await ensureElementId(frame.id, selector, by, undefined, { isShared: true })
          : undefined
      apart.push(stamped ? { ...thing, elementId: stamped.id } : thing)
      continue
    }
    /* others have or had this id, by what the frame was since, or by what its tab saw: it comes
       late, or a script of the page made it */
    if (wasShared && at && !at.isShared) apart.push({ ...thing, elementId: at.id })
    else apart.push(wasShared || idWas === 'shared' ? { ...thing, idWas: 'shared' } : thing)
  }
  return apart
}

/** A film finds what it moves by its id. */
const isInFilm = (frame: Frame, elementId: string): boolean =>
  !!store
    .getCanvas(frame.canvasId)
    ?.compositions?.some(({ tracks }) => tracks.some((t) => t.frameId === frame.id && t.elementId === elementId))

/** The first thing under the ink takes a stable id, as it does under a click, so
 *  the comment finds it after an edit, with the start of its HTML as it is that day.
 *  When it cannot (an agent is drawing the frame, a script made the element, the write
 *  failed) the comment keeps its path, and the HTML the browser saw. It keeps no path to
 *  something else that took its place. */
async function nameFirstTarget(
  { ink, targets, like }: Named,
  by: string,
): Promise<{ targets: MarkTarget[]; snippet?: string }> {
  const [sent, ...rest] = targets
  if (!sent || sent.kind !== 'element' || isWholeFrame(sent)) return { targets }
  const seen = like ? { snippet: like } : {}
  const frame = store.getFrame(sent.frameId)
  const isChanged = () =>
    !!frame && ink.frameVersion !== undefined && drawnVersion(frame.id, ink.frameVersion) !== frame.updatedAt
  const first = sent.goes ? { ...sent, goes: placeNow(sent.goes, frame, isChanged()) } : sent
  const { selector, ...thing } = first
  if (!selector) {
    /* the first element with an id that others have too may be another one */
    const isSure = first.elementId !== undefined && first.idWas !== 'shared'
    const excerpt = frame && isSure ? excerptOf(frame.html, first.elementId!, MAX_EXCERPT) : undefined
    return { targets: [first, ...rest], ...(excerpt ? { snippet: excerpt } : seen) }
  }
  const stamped = await ensureElementId(first.frameId, selector, by, like)
  if (stamped) {
    const snippet = excerptOf(stamped.frame.html, stamped.id, MAX_EXCERPT)
    return { targets: [{ ...thing, elementId: stamped.id }, ...rest], ...(snippet ? { snippet } : seen) }
  }
  const isReplaced = !!frame && isChanged() && !!like && isAnotherElement(frame.html, selector, like)
  return { targets: [isReplaced ? thing : first, ...rest], ...seen }
}

/** The same for a drawing whose author added a thing before it came: each takes its id. */
async function nameTogether(input: Named, by: string): Promise<{ targets: MarkTarget[]; snippet?: string }> {
  const [first, ...clicked] = thingsOf(input)
  if (!first) return { targets: [] }
  /* the first is what the ink is on, when it was not taken out */
  const { targets: drawn, snippet } = await nameFirstTarget(
    { ...input, targets: [first], ...(first.click ? { like: first.click.snippet } : {}) },
    by,
  )
  const others = await nameThings(first.frameId, clicked, by)
  return { targets: gathered([...drawn, ...others], uncounted(input)), ...(snippet ? { snippet } : {}) }
}

/** Where a move goes, with the way to the thing beside it only when it is the right one:
 *  an id that the frame has, or a path in the design that the pen was on. */
function placeNow(
  { elementId, selector, ...place }: MovePlace,
  frame: Frame | undefined,
  isChanged: boolean,
): MovePlace {
  if (elementId && frame && hasElementId(frame.html, elementId)) return { ...place, elementId }
  return { ...place, ...(selector && !isChanged ? { selector } : {}) }
}

/** Why this person may not change or delete a comment here, if they may not. */
export function lockOf(comment: ElementComment, userId: string): DrawingLock | undefined {
  return drawingLock(
    comment,
    allComments(comment.canvasId),
    comment.reviewId ? findReview(comment.reviewId)?.status : undefined,
    userId,
  )
}

/* ------------------------------------------------------------------ */
/* An ask is one run (docs/runs.md): it is opened as somebody asks, or  */
/* as an outside agent takes comments that nobody had asked it for, and */
/* it follows its comments until none is left to do.                   */
/* ------------------------------------------------------------------ */

/** The comments of a run that is an ask, in the order they are done: those taken as they were
 *  taken, then the others, the oldest first. */
export function commentsOfRun({ canvasId, asked }: Run): ElementComment[] {
  if (!asked) return []
  return allComments(canvasId)
    .filter((c) => !c.parentId && c.reviewId === asked.id)
    .sort((a, b) => (a.claimedAt ?? Infinity) - (b.claimedAt ?? Infinity) || oldestFirst(a, b))
}

/** Take a comment out of its run: no agent has it, and nobody is asked for it any more. */
export function endInRun(comment: ElementComment) {
  takenFor.delete(comment.id)
  leaveRequest(comment)
  persist.saveComment(comment)
  broadcast(comment.canvasId, { type: 'comment', comment })
}

function askedWork(comments: readonly ElementComment[]): runLifecycle.AskedWork[] {
  const inHand = comments.find(isTaken)
  return comments.map((comment) => {
    const is = standsInRun(comment, comment === inHand)
    return { comment, is, ...(is === 'next' && comment.questionId ? { asks: true as const } : {}) }
  })
}

function standsInRun(comment: ElementComment, isInHand: boolean): runLifecycle.AskedWork['is'] {
  if (comment.resolvedAt) return 'done'
  /* a frame that is deleted takes its comments with it */
  if (comment.failedAt || !isCommentShown(comment)) return 'failed'
  return isInHand ? 'on' : 'next'
}

/** The run of an ask, opened now when it has none. */
export const startAskRun = (ask: Review, agent: string): Run =>
  runLifecycle.askRun(
    ask,
    agent,
    askedWork(
      allComments(ask.canvasId)
        .filter((c) => !c.parentId && c.reviewId === ask.id)
        .sort(oldestFirst),
    ),
  )

/** Something changed in the comments of an ask: its run says so, and ends with the last one.
 *  `notDone` is the one that its agent just left. */
function followAsk(askId: string, notDone?: ElementComment) {
  const run = runOfAsk(askId)
  if (run) runLifecycle.askFollowed(run, askedWork(commentsOfRun(run)), notDone)
}

/**
 * The work on a run is over. An ask with a question that waits goes to the person instead, and
 * one that was answered meanwhile waits for another session. A run that failed, and left a
 * comment failed, fails all the same.
 */
export function closeRun(runId: string, to: RunState, options: TransitionOptions = {}) {
  const run = getRun(runId)
  const work = run?.asked && !isWorkOver(run.state) ? askedWork(commentsOfRun(run)) : []
  const isAnswered = work.some(({ comment, is }) => is === 'next' && isWaiting(comment))
  const hasFailed = to === 'failed' && work.some(({ is }) => is === 'failed')
  if (!run || hasFailed || !(isAnswered || work.some(({ asks }) => asks))) return void moveRun(runId, to, options)
  if (!isAnswered) return runLifecycle.askWaits(run)
  /* one that is queued already waits, and waking for it again would go round */
  if (moveRun(runId, 'queued', { reason: 'Answered.' })) wakeAgent(run.canvasId)
}

/** Whether an outside agent holds the run of the ask this comment is in. */
function isHeldOutside({ reviewId }: ElementComment): boolean {
  const run = reviewId === undefined ? undefined : runOfAsk(reviewId)
  return run !== undefined && externalRuns.holderOf(run.id) !== undefined
}

/**
 * A person stops an ask, whether its agent has begun or not. What is solved stays solved; the
 * others are open and free. An outside agent hears of it in its next tool result. Undefined
 * when the run is over already.
 */
export async function stopAsk(runId: string, by: string): Promise<Run | undefined> {
  const touched = await readEventsOfTypes(runId, ['frame_touched'], { last: 1 })
  const run = getRun(runId)
  if (!run?.asked || isWorkOver(run.state)) return undefined
  const left = commentsOfRun(run).filter((c) => !c.resolvedAt)
  runLifecycle.askStopped(run, by, touched.length > 0 || runFrames.hasPendingFrame(run.id))
  left.forEach(endInRun)
  logActivity(
    run.canvasId,
    resolveActor({ name: by, kind: 'user' }),
    `stopped ${run.agent} on ${left.length} comment${left.length === 1 ? '' : 's'}`,
  )
  tellCardStopped(run.canvasId)
  return getRun(run.id)
}

/** The run a person stopped this agent in, when this comment was still to do in it and nobody
 *  asked for the comment since: the agent does not close it any more, until it takes it again. */
export function stoppedOn(comment: ElementComment, { name, account }: OutsideAgent): Run | undefined {
  if (comment.resolvedAt || isTaken(comment) || isWaiting(comment)) return undefined
  const last = canvasRuns(comment.canvasId, Infinity).find((run) =>
    run.asked?.comments.some((c) => c.id === comment.id),
  )
  if (!last?.asked?.stopped || !isSameAgent(last.agent, name)) return undefined
  const { account: whose } = last.asked
  return whose === undefined || account === undefined || whose === account ? last : undefined
}

/** The agents that were silent for too long let go of what they had claimed (server/externalRuns.ts). */
export const releaseIdleClaims = (now?: number) => backInQueue(externalRuns.releaseIdle(now))

/** A connection was taken away in the settings: the comments that its agent had wait for it
 *  again, at once, and their run says why. */
export function connectionTakenAway(connection: string) {
  for (const id of externalRuns.releaseConnection(connection)) {
    const run = getRun(id)
    if (run?.asked) releaseAskRun(run, run.asked.id, { disconnected: true })
  }
}

function backInQueue(runIds: readonly string[]) {
  for (const id of runIds) {
    const run = getRun(id)
    const card = run && cardOfRun(run.canvasId, run)
    if (card && !card.endedAt && !card.failedAt) releaseCard(run.canvasId, card, card.agentName)
    else if (run?.asked) releaseAskRun(run, run.asked.id)
  }
}

/** The ask waits for its agent again, with a new time: `diazo wait` wakes on it. From now on it
 *  asks that agent, also when no person had: it had been told in its own window. */
function releaseAskRun(run: Run, askId: string, { disconnected = false } = {}) {
  for (const comment of commentsOfRun(run).filter(isTaken)) {
    begunIn.set(comment.id, askId)
    takenFor.delete(comment.id)
    dropClaim(comment)
    comment.forAgent = true
    persist.saveComment(comment)
    broadcast(run.canvasId, { type: 'comment', comment })
  }
  const ask = findReview(askId)
  if (ask) sendAgain(ask)
  runLifecycle.askReleased(run, { disconnected })
  followAsk(askId)
}

/** The frame of these comments is deleted. An outside agent that had one is not on it any more,
 *  so that it does not hold up the rest of its ask. */
function leaveDeletedFrame(comments: readonly ElementComment[]) {
  const asks = new Set<string>()
  for (const comment of comments) {
    if (comment.parentId || !isAskId(comment.reviewId)) continue
    asks.add(comment.reviewId)
    if (!isTaken(comment) || !isHeldOutside(comment)) continue
    comment.failedAt = Date.now()
    comment.failureReason = FRAME_WAS_GONE_REASON
    persist.saveComment(comment)
  }
  asks.forEach((id) => followAsk(id))
}

/* the account whose free task the request of a comment spent, by comment, until
   an agent starts on it */
const heldTasks = new Map<string, string>()

/* the same for an ask, by its id: one task, however many comments it has */
const heldAsks = new Map<string, string>()

/** Write down who paid for a request, when the task is spent: the author does not
 *  say it, since an own account pays nothing and anybody may press Retry. `payer`
 *  is what `allowance.heldTask` answers. A request that an agent has begun by then
 *  holds nothing, and one whose frame has just gone gives the task back at once. */
export function holdTask(comment: ElementComment, payer: string | undefined) {
  if (!payer || !isWaiting(comment)) return
  const ask = askOf(comment)
  if (ask) heldAsks.set(ask.id, payer)
  else heldTasks.set(comment.id, payer)
  if (!isCommentShown(comment)) giveBackWaitingTasks([comment])
}

/** A request that no agent had begun when its frame was deleted is stopped: a
 *  person decides with Retry. False when it was not one. */
function stopRequest(comment: ElementComment): boolean {
  if (!isWaiting(comment)) return false
  comment.failedAt = Date.now()
  comment.failureReason = FRAME_WAS_GONE_REASON
  return true
}

/** Take the task a request holds, to give it back. Once: it holds none after. */
function releaseTask(commentId: string): string | undefined {
  const payer = heldTasks.get(commentId)
  heldTasks.delete(commentId)
  return payer
}

/** Take the task an ask holds, to give it back, when no agent had begun and none of its
 *  comments waits on the canvas any more. While one waits, the ask is still to be done. */
function releaseAsk(askId: string): string | undefined {
  const payer = heldAsks.get(askId)
  const ask = payer === undefined ? undefined : findReview(askId)
  if (ask && reviewMarks(ask).some(isWaiting)) return undefined
  heldAsks.delete(askId)
  return payer
}

/** Give a task back, without waiting for it. */
function returnTask(payer: string | undefined) {
  if (!payer) return
  giveBackResidentTask(payer).catch((err) => {
    console.error(`[comments] could not give a resident task back to ${payer}:`, err)
  })
}

/** A comment goes out of the ask it is in, if it is in one: nobody keeps it for an agent. */
function leaveAsk(comment: ElementComment, notDone?: ElementComment) {
  const askId = comment.reviewId
  if (!isAskId(askId)) return
  delete comment.reviewId
  settleReview(askId, notDone)
  returnTask(releaseAsk(askId))
}

/** The comments of a frame, on the canvas or not, newest first: clicked, drawn and answers. */
function commentsOfFrame({ id, canvasId }: Frame): ElementComment[] {
  return allComments(canvasId).filter((c) => {
    const root = (c.parentId && findComment(c.parentId)) || c
    return commentFrameId(root) === id
  })
}

/** Give back the task of each of these requests that no agent has begun, to the
 *  account that paid: their frame is deleted, so nobody will take them. */
function giveBackWaitingTasks(comments: readonly ElementComment[]) {
  for (const comment of comments.filter(isWaiting)) {
    returnTask(releaseTask(comment.id))
    if (isAskId(comment.reviewId)) returnTask(releaseAsk(comment.reviewId))
  }
}

/* The words of a comment that may still change (server/commentLife.ts). They rest
   for two minutes after the last change, then count as finished: `whenRested`,
   wired by server/commentWords.ts, reads their names and calls `tellWords`. */
const rests = new Map<string, ReturnType<typeof setTimeout>>()
let whenRested: (commentId: string) => void = () => {}

export function onWordsRested(tell: (commentId: string) => void) {
  whenRested = tell
}

/** Its two minutes start now, whether or not they had. Also for a comment whose
 *  words waited when its frame went away and came back. */
export function startRest(commentId: string) {
  stopRest(commentId)
  const timer = setTimeout(() => {
    rests.delete(commentId)
    whenRested(commentId)
  }, env.DOOP_COMMENT_REST_MS)
  /* a comment that waits must not keep the process alive: its row says so, and
     the next start waits again */
  timer.unref?.()
  rests.set(commentId, timer)
}

function stopRest(commentId: string) {
  clearTimeout(rests.get(commentId))
  rests.delete(commentId)
}

/** The life of a comment; one that is not followed was told when it came. */
export function lifeOf(comment: ElementComment): CommentLife {
  return lives.get(comment.id) ?? alreadyTold(comment.text)
}

/** Whether the words of a comment may still change, so that nobody was told them. */
export const isUnfinished = (commentId: string): boolean => lives.get(commentId)?.waiting === true

export const unfinishedComments = (canvasId: string): string[] =>
  allComments(canvasId).flatMap((c) => (isUnfinished(c.id) ? [c.id] : []))

/** The next step of a comment's life. The room hears when its author begins to write or has
 *  finished: until then nobody can ask an agent to do it. */
function stepLife(comment: ElementComment, life: CommentLife) {
  const was = isUnfinished(comment.id)
  lives.set(comment.id, life)
  if (life.waiting === was) return
  broadcast(comment.canvasId, { type: 'comments:unfinished', ids: unfinishedComments(comment.canvasId) })
}

/* when a role was asked in a comment left before that. In memory: after a
   restart the comment has the moment it was left again */
const askedAt = new Map<string, number>()

/** The moment a comment counts from for an agent: when it was left, or when a
 *  role was asked in it. */
export const agentMoment = (comment: ElementComment): number => askedAt.get(comment.id) ?? comment.at

/** New words. Everybody on the canvas sees them, and nothing else leaves until
 *  `tellWords`. `picked` is who their author chose in the list of names. */
export function writeWords(comment: ElementComment, text: string, picked?: readonly string[]) {
  stepLife(comment, changed(lifeOf(comment), picked))
  startRest(comment.id)
  comment.text = text.trim()
  persist.saveComment(comment)
  broadcast(comment.canvasId, { type: 'comment', comment })
}

/** What a comment is on from now on. Nobody is told but who looks at it: its words are the
 *  same, whether or not they are finished. */
export function writeThings(comment: ElementComment, on: ThingFields) {
  if (isUnfinished(comment.id)) startRest(comment.id)
  const next = onThings(comment, on)
  const list = commentLog.get(comment.canvasId) ?? []
  const at = list.findIndex((c) => c.id === comment.id)
  if (at >= 0) list[at] = next
  persist.saveComment(next)
  broadcast(next.canvasId, { type: 'comment', comment: next })
}

/** A sketch with one more stroke. As for its things, only who looks at it is told. */
export function writeInk(
  comment: ElementComment,
  drawn: DrawnInk & Pick<Partial<ElementComment>, 'targets' | 'snippet'>,
) {
  if (isUnfinished(comment.id)) startRest(comment.id)
  Object.assign(comment, drawn)
  persist.saveComment(comment)
  broadcast(comment.canvasId, { type: 'comment', comment })
}

/** What was read in the words of one change (`CommentLife.change`). */
export interface WordsRead {
  change: number
  /** the people that they name */
  people: readonly string[]
  /** who the words from before this life named */
  before?: readonly string[]
  /** the agent that they ask, when their author may ask it and a task was there for it */
  agent?: string
  /** the account whose free task a role of Diazo spends */
  held?: string
  /** the ask of an outside agent, which the database has */
  ask?: Review
}

/** What the words of a comment asked before, and whether that request still stands. */
function askedInWords(comment: ElementComment): { before?: string; stands: boolean } {
  if (comment.forAgent && !isAskId(comment.reviewId))
    return { before: comment.targetAgent ?? roleName(DEFAULT_ROLE_ID), stands: true }
  const { asked: before } = lifeOf(comment)
  return { before, stands: before !== undefined && isNameAsk(comment.reviewId) }
}

/** What finished words do to the request of their comment, whose author may ask `agent`. An
 *  agent that waits already for this same person is not asked again. */
export function requestInWords(comment: ElementComment, agent: string | undefined): ReturnType<typeof requestAfter> {
  const request = requestAfter({
    ...askedInWords(comment),
    agent,
    closed: !!comment.resolvedAt || isTaken(comment) || areClosed(lifeOf(comment)),
  })
  return request === 'ask' && agent && waitsFor(comment, agent, comment.fromUserId) ? undefined : request
}

/** Whether this person asked this agent for the comment, and it has not begun. */
export const waitsFor = (comment: ElementComment, agent: string, userId: string | undefined): boolean =>
  isWaiting(comment) &&
  isSameAgent(comment.targetAgent ?? roleName(DEFAULT_ROLE_ID), agent) &&
  requesterOf(comment).userId === userId

/** The words are finished: tell who they name for the first time, and ask their agent.
 *  Undefined when the comment is gone, its frame is deleted or its words changed since they
 *  were read. `asked` says that the task or the ask that came with them was used. */
export function tellWords(commentId: string, read: WordsRead): { asked: boolean } | undefined {
  const comment = findComment(commentId)
  const step = comment && named(lifeOf(comment), read)
  /* its words wait for its frame (bringCommentsBack) */
  if (!step || !isCommentShown(comment)) return undefined
  const { agent, ask, held } = read
  const request = requestInWords(comment, agent)
  stopRest(commentId)
  if (request === 'rename') comment.targetAgent = agent
  else if (request) leaveRequest(comment)
  if (request === 'ask' && agent && !ask) {
    askedAt.set(commentId, nextMoment(comment.canvasId))
    comment.forAgent = true
    comment.targetAgent = agent
    holdTask(comment, held)
  }
  /* taken, they ask nobody else, and nobody less. Solved, whom they name is kept: opened
     again, only another name asks */
  stepLife(comment, { ...step.life, asked: isTaken(comment) ? step.life.asked : agent })
  /* before the comment is told: `comment.created` says whom it asks */
  if (request === 'ask' && agent && ask) placeAsk(ask, agent, [commentId], { how: 'name' })
  persist.saveComment(comment)
  if (request) broadcast(comment.canvasId, { type: 'comment', comment })
  leave(comment, step.leaves)
  if (request === 'ask' && !ask && !step.leaves.created) wakeAgent(comment.canvasId)
  return { asked: request === 'ask' }
}

/** Nobody is asked for a comment any more, or somebody else is about to be: the task of a
 *  request that no agent had begun goes back. */
function leaveRequest(comment: ElementComment) {
  const waited = isWaiting(comment)
  dropRequest(comment)
  if (waited) returnTask(releaseTask(comment.id))
}

/** What a step of a comment's life sends. Only a browser gives the sign, so a
 *  comment that waited is always a person's. */
function leave(comment: ElementComment, { created, people }: Leaves) {
  if (created) return announce(comment, 'user', people)
  if (!people.length) return
  const frameId = commentFrameId(comment)
  emitCanvasEvent(comment.canvasId, {
    type: 'comment.mentioned',
    comment,
    frame: frameId ? store.getFrame(frameId) : undefined,
    mentions: people,
  })
}

/** Somebody answers, solves it or takes it: the wait ends and `comment.created`
 *  leaves now, before their own event. The names are read after. */
function endWait(comment: ElementComment) {
  const step = interrupted(lifeOf(comment))
  if (!step) return
  stopRest(comment.id)
  stepLife(comment, step.life)
  persist.saveComment(comment)
  leave(comment, step.leaves)
  whenRested(comment.id)
}

/* The comments that were deleted: an id does not come back by itself, and none is
   mailed. What a comment was stays beside its id for as long as its author may undo.
   In memory: a restart ends the undo, and the comment stays deleted. */
const deleted = new Map<string, Removed | undefined>()

interface Removed {
  comment: ElementComment
  life: CommentLife | undefined
  askedAt: number | undefined
  /** the account its request's free task went back to */
  payer: string | undefined
}

/** How long a deleted comment can come back: much longer than the notice that
 *  offers it, for a page that lost its network meanwhile. */
export const UNDO_MS = 5 * 60_000

export const wasDeleted = (commentId: string): boolean => deleted.has(commentId)

/** What is left of a deleted comment, for its author to bring back. */
export const removedComment = (commentId: string): Readonly<Removed> | undefined => deleted.get(commentId)

/* ---- the marks that were never sent ---- */

/** Whether its review is still a draft. An ask is no review, and was always sent. */
export function isNeverSent({ reviewId }: ElementComment): boolean {
  return !!reviewId && !isAskId(reviewId) && (findReview(reviewId)?.status ?? 'draft') === 'draft'
}

/** Keep the marks that were never sent, and what answers them, out of a canvas's list. */
function setApart(canvasId: string, comments: ElementComment[]) {
  const byId = new Map(comments.map((c) => [c.id, c]))
  const isApart = (c: ElementComment) => isNeverSent((c.parentId && byId.get(c.parentId)) || c)
  commentLog.set(
    canvasId,
    comments.filter((c) => !isApart(c)),
  )
  const apart = comments.filter(isApart)
  if (apart.length) unsentLog.set(canvasId, apart)
}

const allUnsent = (canvasId: string): ElementComment[] => unsentLog.get(canvasId) ?? []

/** A mark that was never sent, by its id, or an answer to one. */
export function findUnsent(commentId: string): ElementComment | undefined {
  for (const list of unsentLog.values()) {
    const found = list.find((c) => c.id === commentId)
    if (found) return found
  }
  return undefined
}

const forItsAuthor = (comment: ElementComment): ElementComment => ({ ...comment, onlyYou: true })

/** The marks of this person that were never sent, with what answers them, for their own
 *  tabs: nobody else is ever given one. */
export function unsentFor(canvasId: string, userId: string): ElementComment[] {
  const marks = allUnsent(canvasId)
  const theirs = new Set(marks.filter((c) => !c.parentId && c.fromUserId === userId).map((c) => c.id))
  return marks.filter((c) => theirs.has(c.parentId ?? c.id)).map(forItsAuthor)
}

/** As any open comment has it: in no review, and for no agent. */
function asOpenComment(comment: ElementComment): ElementComment {
  const { reviewId, forAgent, targetAgent, claimedBy, claimedAt, ...rest } = comment
  const { failedAt, failureReason, resolvedAt, resolvedBy, ...open } = rest
  return open
}

/** Share a mark that was never sent: it is an open comment of its author from here on,
 *  for everybody, with what answered it. Nobody is told of it and no agent is asked. It
 *  is written before anything else changes, the mark last: while a write fails, the whole
 *  of it stays private. */
export async function shareUnsent(mark: ElementComment): Promise<ElementComment> {
  const { canvasId, id } = mark
  const answers = allUnsent(canvasId).filter((c) => c.parentId === id)
  const shared = [...answers, mark].map(asOpenComment)
  for (const comment of shared) keepVersion(comment)
  /* a turn of its frame must not write the draft again behind this */
  for (const comment of shared) unsavedTurns.delete(comment.id)
  for (const comment of shared) await persist.saveCommentNow(comment)
  const ids = new Set(shared.map((c) => c.id))
  unsentLog.set(
    canvasId,
    allUnsent(canvasId).filter((c) => !ids.has(c.id)),
  )
  commentLog.set(canvasId, trimCommentLog([...allComments(canvasId), ...shared].sort((a, b) => b.at - a.at)))
  /* the mark before its answers: a page drops an answer to nothing */
  for (const comment of [...shared].reverse()) broadcast(canvasId, { type: 'comment', comment })
  return shared.at(-1)!
}

/** Delete a mark that was never sent, and that one alone. It is written first; undone,
 *  it comes back as private as it was. */
export async function removeUnsent(mark: ElementComment): Promise<void> {
  const { canvasId, id, fromUserId } = mark
  unsavedTurns.delete(id)
  await persist.deleteCommentNow(mark)
  unsentLog.set(
    canvasId,
    allUnsent(canvasId).filter((c) => c.id !== id),
  )
  keepForUndo(mark, undefined)
  if (fromUserId) tellAccount(canvasId, fromUserId, { type: 'comment:deleted', id })
}

function backToItsAuthor(comment: ElementComment): ElementComment {
  const { canvasId, fromUserId } = comment
  unsentLog.set(
    canvasId,
    [...allUnsent(canvasId), comment].sort((a, b) => b.at - a.at),
  )
  const theirs = forItsAuthor(comment)
  if (fromUserId) tellAccount(canvasId, fromUserId, { type: 'comment', comment: theirs })
  return theirs
}

/** Keep what a deleted comment was, for as long as its author may bring it back. */
export function keepForUndo(
  comment: ElementComment,
  life: CommentLife | undefined,
  request: Partial<Pick<Removed, 'askedAt' | 'payer'>> = {},
) {
  deleted.set(comment.id, { comment, life, askedAt: request.askedAt, payer: request.payer })
  setTimeout(() => {
    if (deleted.has(comment.id)) deleted.set(comment.id, undefined)
  }, UNDO_MS).unref?.()
}

/** Take a comment away, with its ink and its pin, for everybody. Returns the
 *  account to give a task back to: its request waited and no agent had started. */
export function deleteDrawing(comment: ElementComment): string | undefined {
  commentLog.set(
    comment.canvasId,
    allComments(comment.canvasId).filter((c) => c.id !== comment.id),
  )
  /* its frame is deleted, so its task went back: undone later, it asks nobody by itself */
  if (!isCommentShown(comment)) stopRequest(comment)
  if (comment.reviewId) settleReview(comment.reviewId)
  const payer = releaseTask(comment.id) ?? (isAskId(comment.reviewId) ? releaseAsk(comment.reviewId) : undefined)
  keepForUndo(comment, lives.get(comment.id), { askedAt: askedAt.get(comment.id), payer })
  forgetLife(comment.id)
  persist.deleteComment(comment)
  broadcast(comment.canvasId, { type: 'comment:deleted', id: comment.id })
  emitCanvasEvent(comment.canvasId, { type: 'comment.deleted', comment })
  return payer
}

/** Bring a deleted comment back as it was: its id, its ink, its words, its place in
 *  the list, and who was told of it, so nobody is told again. `held` is the account
 *  whose free task its request has again; with `unasked` there was none, and the
 *  role is only a word. Undefined when it is back already, or cannot be any more. */
export function restoreComment(
  commentId: string,
  { held, unasked = false }: { held?: string; unasked?: boolean } = {},
): ElementComment | undefined {
  const removed = deleted.get(commentId)
  if (!removed) return undefined
  const { comment, life } = removed
  /* a person stopped its ask meanwhile: nobody is asked for it any more */
  if (!unasked && comment.reviewId && runOfAsk(comment.reviewId)?.asked?.stopped) {
    returnTask(held)
    return restoreComment(commentId, { unasked: true })
  }
  deleted.delete(commentId)
  if (isNeverSent(comment)) return backToItsAuthor(comment)
  /* its frame may have been moved meanwhile, which is no change of the design */
  keepVersion(comment)
  if (removed.askedAt !== undefined && !unasked) askedAt.set(commentId, removed.askedAt)
  if (unasked) dropRequest(comment)
  else reopenAskOf(comment)
  commentLog.set(
    comment.canvasId,
    [...allComments(comment.canvasId), comment].sort((a, b) => b.at - a.at),
  )
  if (comment.reviewId) backInItsRun(comment)
  if (life) stepLife(comment, unasked ? { ...life, asked: undefined } : life)
  holdTask(comment, held)
  persist.saveComment(comment)
  broadcast(comment.canvasId, { type: 'comment', comment })
  emitCanvasEvent(comment.canvasId, { type: 'comment.restored', comment })
  if (life?.waiting) startRest(commentId)
  if (comment.forAgent && !comment.claimedBy) wakeAgent(comment.canvasId)
  return comment
}

/** An open comment is back in its ask, which was over without it. */
function reopenAskOf(comment: ElementComment) {
  const ask = askOf(comment)
  if (ask?.status !== 'done' || comment.resolvedAt) return
  ask.status = 'sent'
  delete ask.doneAt
  persist.saveReview(ask)
  broadcast(ask.canvasId, { type: 'review', review: ask })
}

/** A comment that came back is in the run of its ask again, or in a new one when that run is over. */
function backInItsRun(comment: ElementComment) {
  const ask = askOf(comment)
  /* one that its agent took by itself has `targetAgent` alone */
  const agent = ask && (keptFor(comment) ?? comment.targetAgent)
  if (!agent || comment.failedAt) return
  const run = runOfAsk(ask.id)
  if (!run || isWorkOver(run.state)) {
    dropClaim(comment)
    startAskRun(ask, agent)
  }
  followAsk(ask.id)
}

function dropRequest(comment: ElementComment) {
  endQuestion(comment)
  askedAt.delete(comment.id)
  delete comment.forAgent
  delete comment.targetAgent
  dropClaim(comment)
  leaveAsk(comment)
}

/** No agent has it, or stopped on it. */
function dropClaim(comment: ElementComment) {
  delete comment.claimedBy
  delete comment.claimedAt
  delete comment.failedAt
  delete comment.failureReason
}

function forgetLife(commentId: string) {
  stopRest(commentId)
  lives.delete(commentId)
  askedAt.delete(commentId)
}

/** How an ask was made: with the button, once more from a thread, or by a name in the
 *  words of a comment. */
export type AskedHow = 'button' | 'again' | 'name'

/**
 * Give these comments to the agent that was asked, once the database has the ask
 * (server/commentAsks.ts, the one way in). One that is not free any more since then is left
 * out; when none is, nothing happens and the answer is empty. The button alone moves the
 * frames to another status and sends `review.sent`: a name says it in `comment.created` or
 * `comment.replied`. A name also takes the comment from whoever has it or waits for it, and
 * the button from the outside agent that it waits for, when it says which one (`insteadOf`).
 */
export function placeAsk(
  ask: Review,
  agent: string,
  commentIds: readonly string[],
  { held, how = 'button', insteadOf }: { held?: string; how?: AskedHow; insteadOf?: string } = {},
): ElementComment[] {
  const { canvasId, authorName, authorUserId = '' } = ask
  const comments = commentIds.flatMap((id) => {
    const now = findComment(id)
    const isFree =
      now && isCommentShown(now) && (how === 'name' ? !now.resolvedAt : canBeGiven(standingOf(now), insteadOf))
    return isFree ? [now] : []
  })
  if (!comments.length) return []
  /* `diazo wait` may have told something newer while the database wrote */
  if (lastMoment.get(canvasId) !== ask.sentAt) {
    ask.sentAt = nextMoment(canvasId)
    persist.saveReview(ask)
  }
  const before = new Set(comments.flatMap((c) => c.reviewId ?? []))
  for (const comment of comments) moveTo(agent, comment, { by: authorName, how })
  reviewLog.set(canvasId, [ask, ...getReviews(canvasId)])
  if (held) heldAsks.set(ask.id, held)
  for (const comment of comments) {
    comment.reviewId = ask.id
    comment.forAgent = true
    comment.targetAgent = agent
  }
  before.forEach((id) => settleReview(id))
  startAskRun(ask, agent)
  broadcast(canvasId, { type: 'review', review: ask })
  for (const comment of comments) broadcast(canvasId, { type: 'comment', comment })
  const actor = resolveActor({ name: authorName, kind: 'user' })
  if (how === 'again') logActivity(canvasId, actor, 'retried a comment', comments[0] && commentFrameId(comments[0]))
  else if (how === 'button') {
    emitCanvasEvent(canvasId, { type: 'review.sent', review: ask, marks: comments, by: authorName, agent })
    logActivity(canvasId, actor, `asked ${agent} to do ${comments.length} comment${comments.length === 1 ? '' : 's'}`)
    requestChanges(canvasId, comments, { user: { id: authorUserId, name: authorName } })
  }
  if (isResident(agent)) wakeAgent(canvasId)
  return comments
}

/** The comment leaves whoever has it, for this agent: a request that nobody had begun gives
 *  its task back, and an outside agent that had it hears who has it now. One that it only waited for
 *  hears it when a person gave it away with the button, and nothing when another is named. */
function moveTo(agent: string, comment: ElementComment, { by, how }: { by: string; how: AskedHow }) {
  const { is, agent: had = '' } = whoHas(comment)
  if (['taken', 'waiting', 'asking'].includes(is) && externalRuns.isOutsideName(had) && !isSameAgent(had, agent)) {
    const run = comment.reviewId === undefined ? undefined : runOfAsk(comment.reviewId)
    const account = takenFor.get(comment.id) ?? run?.asked?.account
    const hasBegun = is !== 'waiting' || (run?.asked !== undefined && begunIn.get(comment.id) === run.asked.id)
    if (hasBegun || how === 'button') noteMoved({ comment, agent: had, account, hasBegun, to: agent, by })
    if (run) runLifecycle.askGiven(run, { by, to: agent })
  }
  takenFor.delete(comment.id)
  begunIn.delete(comment.id)
  leaveRequest(comment)
  /* an answer that waits by itself is from before an answer asked for its comment */
  for (const answer of commentThread(comment)) {
    if (answer.parentId !== comment.id || !(isWaiting(answer) || isTaken(answer))) continue
    delete answer.forAgent
    dropClaim(answer)
    returnTask(releaseTask(answer.id))
    persist.saveComment(answer)
    broadcast(answer.canvasId, { type: 'comment', comment: answer })
  }
}

/** A comment that a person gave to another agent while an outside one had it, or was asked for it. */
export interface MovedAway {
  comment: ElementComment
  /** who had it, and the account that agent works for, once it took it */
  agent: string
  account?: string
  /** it was at work on this very comment, then or before it went quiet */
  hasBegun: boolean
  /** who has it now, and who asked */
  to: string
  by: string
}

/* until its agent calls a tool on the canvas, the newest five hundred. In memory, as `takenFor` */
const movedAway = new Map<string, MovedAway>()
const MOST_MOVED = 500

function noteMoved(moved: MovedAway) {
  const key = JSON.stringify([moved.comment.id, moved.agent.toLowerCase(), moved.account])
  movedAway.delete(key)
  movedAway.set(key, moved)
  const [oldest] = movedAway.keys()
  if (movedAway.size > MOST_MOVED && oldest !== undefined) movedAway.delete(oldest)
}

/** The comments that this agent does not have any more, told once. One that came back to it
 *  meanwhile, or that is deleted, is not told. */
export function takeMovedAway(canvasId: string, { name, account }: OutsideAgent): MovedAway[] {
  return [...movedAway].flatMap(([key, moved]) => {
    if (moved.comment.canvasId !== canvasId || !isSameAgent(moved.agent, name)) return []
    if (moved.account !== undefined && moved.account !== account) return []
    movedAway.delete(key)
    const now = findComment(moved.comment.id)
    const isBack = !now || isSameAgent(now.claimedBy ?? now.targetAgent, name)
    return isBack ? [] : [moved]
  })
}

/** The agent an ask is for. Undefined once every comment left it. */
export const askedAgent = (ask: Review): string | undefined =>
  isAskId(ask.id) ? marksOf(ask, allComments(ask.canvasId))[0]?.targetAgent : undefined

/** The asks that wait for this outside agent, oldest first, each with its comments that nobody
 *  has begun. */
export function asksWaitingFor(canvasId: string, agent: string): { ask: Review; comments: ElementComment[] }[] {
  return getReviews(canvasId)
    .filter((r) => r.status === 'sent' && isSameAgent(askedAgent(r), agent))
    .map((ask) => ({ ask, comments: reviewMarks(ask).filter(isWaiting) }))
    .filter(({ comments }) => comments.length > 0)
    .sort((a, b) => sentAtOf(a.ask) - sentAtOf(b.ask))
}

/* The account behind the agent that took a comment, by comment: two people may each
   have an agent of the same name. In memory: a start of the server reads it back from
   the claim (hydrateAsks). */
const takenFor = new Map<string, string>()

/** The comments that wait again since their agent went quiet or was disconnected, each with the ask
 *  it had begun. In memory, as `takenFor`. */
const begunIn = new Map<string, string>()

/** An agent from outside, as it reads and takes comments. */
export interface OutsideAgent {
  name: string
  /** the account it works for */
  account?: string
}

/** Whether another agent than this one has the comment now. The agent that holds the run of an ask
 *  has all that is left of it, also what it did not take yet: a run is never two agents'. */
export function isWithAnother(comment: ElementComment, agent: OutsideAgent | undefined): boolean {
  if (!isTaken(comment)) return isInRunOfAnother(comment, agent)
  return !isSameAgent(comment.claimedBy, agent?.name) || (takenFor.get(comment.id) ?? agent?.account) !== agent?.account
}

function isInRunOfAnother({ reviewId, resolvedAt }: ElementComment, agent: OutsideAgent | undefined): boolean {
  const run = reviewId === undefined || resolvedAt ? undefined : runOfAsk(reviewId)
  const holder = run && externalRuns.holderOf(run.id)
  if (!holder) return false
  return !isSameAgent(holder.agent, agent?.name) || (holder.ownerId ?? agent?.account) !== agent?.account
}

/** Whether the agent that has it has the name of this one, and works for another account. */
export const isWithNamesake = (comment: ElementComment, agent: OutsideAgent | undefined): boolean =>
  isSameAgent(comment.claimedBy ?? comment.targetAgent, agent?.name) && isWithAnother(comment, agent)

/** The comment this agent is on now, on a canvas: the first one still open, in the order it took
 *  them (shared/agentWork.ts, which the screens read too). An outside agent of the same name on
 *  another account has its own. */
export function commentInHand(canvasId: string, agent: OutsideAgent): ElementComment | undefined {
  const others = (c: ElementComment) => isTaken(c) && isWithAnother(c, agent)
  return firstInHand(
    getComments(canvasId).filter((c) => !others(c)),
    agent.name,
  )
}

/** An agent takes comments, because a person told it to: they read "on it" on the
 *  canvas, their author can no longer change them, and Diazo leaves them alone. One
 *  that is solved, gone, with an agent by now or kept for another one stays as it is, and
 *  one that failed is taken again. One step with nothing awaited, so two agents never take the same.
 *  `ask` is the one they go in, when no person had asked. */
export function takeComments(comments: readonly ElementComment[], agent: OutsideAgent, ask?: Review): ElementComment[] {
  const free = comments.flatMap(({ id }) => {
    const now = findComment(id)
    return now && canTake(now, agent) ? [now] : []
  })
  /* Diazo will not start on these: the task that was spent for it goes back */
  giveBackWaitingTasks(free)
  for (const comment of free) {
    endWait(comment)
    claim(comment, agent.name)
    delete comment.failedAt
    delete comment.failureReason
    if (agent.account) takenFor.set(comment.id, agent.account)
    else takenFor.delete(comment.id)
    if (ask) {
      comment.reviewId = ask.id
      comment.targetAgent = agent.name
    }
    persist.saveComment(comment)
    broadcast(comment.canvasId, { type: 'comment', comment })
  }
  return free
}

const canTake = (comment: ElementComment, agent: OutsideAgent): boolean =>
  !comment.resolvedAt &&
  !waitsForAnswer(comment) &&
  !isTaken(comment) &&
  !isWithAnother(comment, agent) &&
  !isAskedOfAnother(comment, agent.name) &&
  isCommentShown(comment)

/** What became of a wish to take comments. */
export interface TakenInHand {
  /** the one thing the agent had in hand before: it took nothing else */
  busy?: Run
  /** free, and left for later: an agent does one ask at a time */
  left: ElementComment[]
}

/**
 * An outside agent takes comments, as one run. It has one thing in hand on a canvas: until that
 * ends it takes nothing but the rest of the same ask. Among comments of several asks it takes
 * those of the oldest. For those that nobody had asked it for, it was told in its own window: the
 * ask is written here, for the person it works for, without `sentAt`, which would wake its own
 * `diazo wait` for the work it has just begun.
 */
export function takeInHand(
  canvasId: string,
  comments: readonly ElementComment[],
  agent: OutsideAgent,
  person: string,
): TakenInHand {
  const busy = externalRuns.claimOf(canvasId, agent.name, agent.account)
  const free = comments.filter((c) => canTake(c, agent))
  const inHand = busy ? busy.asked?.id : oldestAskOf(free)
  /* the marks of a review from before are still in that review, and have no run */
  const isOld = (c: ElementComment) => c.reviewId !== undefined && !isAskId(c.reviewId)
  const chosen = free.filter((c) => (busy || inHand ? c.reviewId === inHand && inHand !== undefined : !isOld(c)))
  if (!busy && !chosen.length) takeComments(free, agent)
  const left = busy || chosen.length ? free.filter((c) => !chosen.includes(c)) : []
  const [first] = chosen
  if (first) {
    const ask = askOf(first)
    const written = ask ? undefined : writeAsk(canvasId, first, person, agent.account)
    takeComments(chosen, agent, written)
    beginAsk(ask ?? written!, agent, person)
  }
  return { ...(busy ? { busy } : {}), left }
}

/**
 * An agent solves a comment that no agent has: it takes it first, as with `takeInHand`, so that
 * the canvas knows who did it and for whom. An agent with another thing in hand takes this one
 * beside it, in an ask of its own that has no run. One step with nothing awaited.
 */
export function takeToSolve(canvasId: string, comment: ElementComment, agent: OutsideAgent, person: string): void {
  takeInHand(canvasId, [comment], agent, person)
  const now = findComment(comment.id)
  if (!now || !canTake(now, agent)) return
  takeComments([now], agent, askOf(now) ? undefined : writeAsk(canvasId, now, person, agent.account))
}

/** The oldest ask that these comments are in. */
const oldestAskOf = (comments: readonly ElementComment[]): string | undefined =>
  comments.flatMap((c) => askOf(c) ?? []).sort((a, b) => sentAtOf(a) - sentAtOf(b))[0]?.id

/** The ask that a person made in the window of their agent, and not on the canvas. */
function writeAsk(canvasId: string, first: ElementComment, person: string, account: string | undefined): Review {
  const canvas = store.getCanvas(canvasId)
  const ask: Review = {
    id: newAskId(nanoid(10)),
    canvasId,
    pageId: (canvas && commentPageId(canvas, first)) ?? first.pageId ?? canvasId,
    status: 'sent',
    authorName: person,
    ...(account ? { authorUserId: account } : {}),
    createdAt: nextMoment(canvasId),
  }
  reviewLog.set(canvasId, [ask, ...getReviews(canvasId)])
  persist.saveReview(ask)
  broadcast(canvasId, { type: 'review', review: ask })
  return ask
}

/** The agent has comments of this ask from now on: its run is at work, and is the one that its
 *  status lines and its writes feed. */
function beginAsk(ask: Review, agent: OutsideAgent, person: string) {
  const run = startAskRun(ask, agent.name)
  if (run.state === 'queued') {
    const owner = { ...(agent.account ? { userId: agent.account } : {}), name: person }
    externalRuns.claim({ canvasId: ask.canvasId, agent: agent.name, owner }, run.id)
    runLifecycle.askTaken(run, agent)
  }
  followAsk(ask.id)
}

/* The review loop (shared/frameStatuses.ts): an ask puts every frame it has a
   comment on in Changes requested; solving the last open comment of such a
   frame puts it in Ready for review. Neither ever signs a frame off. */

/** The open marks of sent reviews drawn over a frame. */
export function openMarksOn(canvasId: string, frameId: string): ReviewMark[] {
  return getComments(canvasId).filter(
    (c): c is ReviewMark =>
      isReviewMark(c) && commentFrameId(c) === frameId && !c.resolvedAt && findReview(c.reviewId)?.status === 'sent',
  )
}

/** Asking an agent asks for changes on every frame that these comments are on. */
function requestChanges(canvasId: string, comments: readonly ElementComment[], by: StatusBy) {
  const status = changesRequestedStatus(frameStatusesFor(canvasId))
  for (const frameId of new Set(comments.flatMap((c) => commentFrameId(c) ?? [])))
    if (store.getFrame(frameId)?.canvasId === canvasId) setFrameStatus(frameId, status, by)
}

/** Once the last open comment of a frame in Changes requested is solved, drawn
 *  or left by a click, the frame is ready for another look. A frame in any other
 *  status stays, and so does every frame of a workspace that has no status of its
 *  own to ask for changes with. */
function settleCommentedFrame(solved: ElementComment, by: StatusBy) {
  const frameId = commentFrameId(solved)
  const frame = frameId ? store.getFrame(frameId) : undefined
  if (!frame || frame.canvasId !== solved.canvasId) return
  const statuses = frameStatusesFor(frame.canvasId)
  const asked = changesRequestedStatus(statuses)
  if (clearsStatus(asked, statuses) || frameStatusOf(frame.approval, statuses).id !== asked.id) return
  const open = getComments(frame.canvasId).some((c) => !c.parentId && !c.resolvedAt && commentFrameId(c) === frame.id)
  if (!open) setFrameStatus(frame.id, readyForReviewStatus(statuses), by)
}

/** A sent review, or an ask, is done once every comment of it is resolved, those of a
 *  deleted frame included: they may come back. */
function settleReview(reviewId: string, notDone?: ElementComment) {
  followAsk(reviewId, notDone)
  const review = findReview(reviewId)
  if (!review || review.status !== 'sent') return
  if (marksOf(review, allComments(review.canvasId)).some((m) => !m.resolvedAt)) return
  review.status = 'done'
  review.doneAt = Date.now()
  persist.saveReview(review)
  broadcast(review.canvasId, { type: 'review', review })
}

/* ------------------------------------------------------------------ */
/* Canvas chat. The chat tab's log: human lines and the resident       */
/* agent's replies — plain answers, questions back, and plan cards. A  */
/* human message @mentioning an agent is an ask: it joins the resident */
/* queue like an @mention comment and is answered by a plan-only run.  */
/* ------------------------------------------------------------------ */

export function getChat(canvasId: string): ChatMessage[] {
  return chatLog.get(canvasId) ?? []
}

export function findChatMessage(id: string): ChatMessage | undefined {
  return chatById.get(id)
}

/** The thread's messages, oldest first — what a chat run reads back. Of a long
 *  conversation, the ones the log still has: its first line may have left. */
export function chatThread(canvasId: string, rootId: string): ChatMessage[] {
  return (chatLog.get(canvasId) ?? [])
    .filter((m) => chatThreadId(m) === rootId)
    .reverse()
    .sort((a, b) => a.at - b.at)
}

export interface ChatPostInput {
  /** the line's own id, checked by the caller; a new one when absent */
  id?: string
  from: string
  /** absent on the agent's own lines */
  fromUserId?: string
  text: string
  /** any message of the thread the reply belongs to; lands under its root */
  threadId?: string
  agent?: boolean
  plan?: ChatPlan
  /** the composer's model pick for an ask */
  runner?: RunnerPick
  /** an editor's line in the Chat tab: asks the default agent when no
   *  @mention names one, or answers a run waiting in the thread */
  askAgent?: boolean
  /** what the person pointed at, already checked (server/askContext.ts) */
  context?: AskContext
  /** what the line answers, when a person answered a run by name (answerRun) */
  answers?: { runs: readonly Run[]; option?: string }
}

/** The runs a person's line in a thread answers instead of asking anew: an
 *  editor's reply where the agent waits on one, unless it names another
 *  agent. Such a line opens no run and is not metered. */
export function runsAnsweredBy(input: Pick<ChatPostInput, 'text' | 'threadId' | 'askAgent' | 'agent'>): readonly Run[] {
  const ref = input.threadId ? chatById.get(input.threadId) : undefined
  if (!ref || input.agent || !input.askAgent) return []
  const agent = mentionedRole(input.text)?.name
  return runLifecycle.answerable(chatThread(ref.canvasId, chatThreadId(ref)), agent ? { agent } : {})
}

export interface RunAnswered {
  run: Run
  /** the line the answer is, in an ask's thread; a card has no thread */
  message?: ChatMessage
}

/** A person answers a run waiting on them: an ask in its thread, a card on
 *  its run. Undefined when it waits no longer: somebody else's answer came
 *  first. */
export function answerRun(
  runId: string,
  answer: { text: string; option?: string; context?: AskContext },
  by: { name: string; userId: string },
): RunAnswered | undefined {
  const run = getRun(runId)
  if (run?.state !== 'needs_input') return undefined
  const card = cardOfRun(run.canvasId, run)
  if (card) {
    unclaimCard(run.canvasId, card)
    const line = { from: by.name, text: answer.text.slice(0, MAX_CHAT_TEXT_CHARS), context: answer.context }
    runLifecycle.answered(run, line, answer.option)
    logActivity(run.canvasId, resolveActor({ name: by.name, kind: 'user' }), `answered on “${card.status}”`)
    wakeAgent(run.canvasId)
    return { run: getRun(runId) ?? run }
  }
  const asked = run.chatMessageId ? chatById.get(run.chatMessageId) : undefined
  if (!asked) return undefined
  const message = postChatMessage(run.canvasId, {
    from: by.name,
    fromUserId: by.userId,
    text: answer.text,
    threadId: asked.id,
    ...(answer.context ? { context: answer.context } : {}),
    answers: {
      runs: runLifecycle.answerable(chatThread(asked.canvasId, chatThreadId(asked)), { about: run }),
      ...(answer.option ? { option: answer.option } : {}),
    },
  })
  return message && { run: getRun(runId) ?? run, message }
}

/** One line into the log. Human text is scanned for an @mention — the agent
 *  it names picks the line up as an ask. Agent lines carry no mention (it
 *  does not command itself) and may carry a plan card. */
export function postChatMessage(canvasId: string, input: ChatPostInput): ChatMessage | undefined {
  const clean = input.text.trim().slice(0, MAX_CHAT_TEXT_CHARS)
  if (!clean || !store.getCanvas(canvasId)) return undefined
  let threadId: string | undefined
  if (input.threadId) {
    const ref = chatById.get(input.threadId)
    if (!ref || ref.canvasId !== canvasId) return undefined
    threadId = chatThreadId(ref)
  }
  const answers = input.answers ?? { runs: runsAnsweredBy(input) }
  const mentioned =
    input.agent || answers.runs.length
      ? undefined
      : (mentionedRole(clean) ?? (input.askAgent ? roleById(DEFAULT_ROLE_ID) : undefined))
  const list = chatLog.get(canvasId) ?? []
  /* strictly increasing per canvas: thread order is reconstructed from `at`
     after a restart, so two messages must never share a timestamp */
  const at = Math.max(Date.now(), (list[0]?.at ?? 0) + 1)
  const message: ChatMessage = {
    id: input.id ?? nanoid(8),
    canvasId,
    ...(threadId ? { threadId } : {}),
    from: input.from,
    ...(input.fromUserId ? { fromUserId: input.fromUserId } : {}),
    ...(input.agent ? { agent: true } : {}),
    text: clean,
    ...(input.context ? { context: input.context } : {}),
    ...(input.plan ? { plan: input.plan } : {}),
    ...(input.runner ? { runner: input.runner } : {}),
    at,
    ...(mentioned ? { forAgent: true, targetAgent: mentioned.name } : {}),
  }
  list.unshift(message)
  chatLog.set(canvasId, trimChatLog(list))
  chatById.set(message.id, message)
  persist.saveChatMessage(message)
  broadcast(canvasId, { type: 'chat', message })
  for (const run of answers.runs) {
    reopenAsk(run)
    runLifecycle.answered(run, message, answers.option)
  }
  if (message.forAgent) runLifecycle.chatAsked(message)
  if (message.forAgent || answers.runs.length) {
    /* the resident agent picks the ask up instantly (no-op without a key) */
    wakeAgent(canvasId)
  }
  return message
}

/** The newest lines, and past the cap every ask whose run is still open with
 *  the line that starts its thread: a question waits as long as it takes. */
function trimChatLog(list: ChatMessage[]): ChatMessage[] {
  if (list.length <= CHAT_LOG_CAP) return list
  const held = new Set<string>()
  for (const m of list) {
    const run = m.forAgent ? runForChat(m.id) : undefined
    if (run && !isWorkOver(run.state)) held.add(m.id).add(chatThreadId(m))
  }
  const kept = list.filter((m, i) => i < CHAT_LOG_CAP || held.has(m.id))
  for (const m of list.slice(CHAT_LOG_CAP)) if (!held.has(m.id)) chatById.delete(m.id)
  return kept
}

/** The ask of an answered run is open again, for the agent to carry on. */
function reopenAsk(run: Run) {
  const m = run.chatMessageId ? chatById.get(run.chatMessageId) : undefined
  if (!m) return
  delete m.answeredAt
  unclaimAsk(m)
}

/** The asks waiting for a word from this agent: the payer's, on the
 *  connection each was sent to. One that draws waits for the design loop
 *  instead (nextWork). */
export function waitingAsksFor(canvasId: string, agentName: string, payer?: string, runner?: string): ChatMessage[] {
  return (chatLog.get(canvasId) ?? []).filter(
    (m) =>
      m.forAgent &&
      !m.design &&
      (runner === undefined || runnerKey(m.runner) === runner) &&
      !m.claimedBy &&
      !m.failedAt &&
      !m.answeredAt &&
      (m.targetAgent ?? roleName(DEFAULT_ROLE_ID)) === agentName &&
      (payer === undefined || (m.fromUserId ?? '') === payer),
  )
}

/** The waiting asks (waitingAsksFor), claimed by the agent; `only` as for
 *  takeQueuedCardsFor. */
export function takeChatAsksFor(
  canvasId: string,
  agentName: string,
  payer?: string,
  runner?: string,
  only?: ReadonlySet<string>,
): ChatMessage[] {
  const pending = waitingAsksFor(canvasId, agentName, payer, runner).filter((m) => !only || only.has(m.id))
  for (const m of pending) claimAsk(m, agentName)
  return pending.reverse()
}

function claimAsk(m: ChatMessage, agentName: string) {
  m.claimedBy = agentName
  m.claimedAt = Date.now()
  persist.saveChatMessage(m)
  broadcast(m.canvasId, { type: 'chat', message: m })
  runLifecycle.chatClaimed(m)
}

function unclaimAsk(m: ChatMessage) {
  delete m.claimedBy
  delete m.claimedAt
  persist.saveChatMessage(m)
  broadcast(m.canvasId, { type: 'chat', message: m })
}

/* ---- an ask that draws (docs/runs.md) ---- */

/** The agent takes the ask on as design work: its run draws once the chat
 *  turn ends (handAskToDesign), and every time it starts over. */
export function planAskDesign(id: string, design: AskDesign): ChatMessage | undefined {
  const m = chatById.get(id)
  if (!m?.forAgent || m.answeredAt || m.failedAt) return undefined
  m.design = design
  persist.saveChatMessage(m)
  broadcast(m.canvasId, { type: 'chat', message: m })
  runLifecycle.askDraws(m, design.frameIds)
  return m
}

/** The chat turn is over: the ask waits for the design loop, on the same run. */
export function handAskToDesign(id: string): ChatMessage | undefined {
  const m = chatById.get(id)
  if (!m?.design || m.answeredAt || m.failedAt) return undefined
  unclaimAsk(m)
  runLifecycle.askHandedOff(m)
  return m
}

/** An ask waiting for the design loop, if it still does. */
export function waitingDesignAsk(id: string): ChatMessage | undefined {
  const m = chatById.get(id)
  return m?.forAgent && m.design && !m.claimedBy && !m.failedAt && !m.answeredAt ? m : undefined
}

/** The design loop takes the ask, unless it was stopped meanwhile. */
export function takeDesignAsk(id: string, agentName: string): ChatMessage | undefined {
  const m = waitingDesignAsk(id)
  if (m) claimAsk(m, agentName)
  return m
}

/** The run answered the ask — claimed work settled, open or not. */
export function answerChatAsk(id: string): ChatMessage | undefined {
  const m = chatById.get(id)
  if (!m || m.answeredAt || m.failedAt) return m
  m.answeredAt = Date.now()
  persist.saveChatMessage(m)
  broadcast(m.canvasId, { type: 'chat', message: m })
  if (m.forAgent) runLifecycle.chatAnswered(m)
  return m
}

/** The run ended its turn on a question or a plan: the ask has its answer for
 *  now, and its run waits for the person's. */
export function awaitChatAnswer(id: string): ChatMessage | undefined {
  const m = chatById.get(id)
  if (m?.forAgent && !m.answeredAt && !m.failedAt) runLifecycle.chatWaits(m)
  return answerChatAsk(id)
}

/** The run could not answer: the ask stays visibly failed. */
export function failChatAsk(id: string, reason: string): ChatMessage | undefined {
  const m = chatById.get(id)
  if (!m || m.answeredAt) return m
  m.failedAt = Date.now()
  m.failureReason = reason
  persist.saveChatMessage(m)
  broadcast(m.canvasId, { type: 'chat', message: m })
  if (m.forAgent) runLifecycle.chatFailed(m, reason)
  return m
}

/** A person stops an ask, in the queue, mid-run or waiting on an answer. Like
 *  a stopped card it pauses as a failure with who stopped it, so Retry asks
 *  again; its run is `stopped`, and a run answering it drops the model call it
 *  waits on. Stopping one that waits on its plan cancels the plan. */
export function stopChatAsk(id: string, by: string): ChatMessage | undefined {
  const m = chatById.get(id)
  const run = m?.forAgent ? runForChat(id) : undefined
  const waiting = run?.state === 'needs_input'
  if (!m?.forAgent || m.failedAt || (m.answeredAt && !waiting)) return undefined
  const ask = run && runLifecycle.openAskOf(run.id)
  delete m.answeredAt
  runLifecycle.chatStopped(m, by)
  failChatAsk(id, `Stopped by ${by}.`)
  if (waiting && ask?.type === 'plan' && ask.payload.messageId) cancelChatPlan(ask.payload.messageId, by)
  logActivity(m.canvasId, resolveActor({ name: by, kind: 'user' }), `stopped a chat ask: “${m.text.slice(0, 120)}”`)
  tellCardStopped(m.canvasId)
  return m
}

/** A failed ask the human wants another shot at: back to open, same as a
 *  comment retry. */
export function retryChatAsk(id: string): ChatMessage | undefined {
  const m = chatById.get(id)
  if (!m?.forAgent || m.answeredAt || !m.failedAt) return undefined
  delete m.failedAt
  delete m.failureReason
  unclaimAsk(m)
  runLifecycle.chatRetried(m)
  wakeAgent(m.canvasId)
  return m
}

/* ---- plan cards ---- */

/** Write a changed plan back (a human's edit): the plan is marked approved —
 *  a person has seen and shaped it — and stays launchable. */
export function editChatPlan(
  messageId: string,
  plan: Pick<ChatPlan, 'summary' | 'screens' | 'openQuestions'>,
): ChatMessage | undefined {
  const m = chatById.get(messageId)
  if (!m?.plan || !isOpenPlan(m.plan)) return undefined
  m.plan = { ...plan, status: 'approved' }
  persist.saveChatMessage(m)
  broadcast(m.canvasId, { type: 'chat', message: m })
  return m
}

/** Remove one approved reference from one screen of a plan — a human edit:
 *  the plan is marked approved and stays launchable, and the dropped
 *  reference never reaches the screen's card. */
export function removeChatPlanReference(
  messageId: string,
  screenIndex: number,
  libraryId: string,
): ChatMessage | undefined {
  const m = chatById.get(messageId)
  if (!m?.plan || !isOpenPlan(m.plan)) return undefined
  const screen = m.plan.screens[screenIndex]
  const refs = screen?.references
  if (!screen || !refs?.some((r) => r.libraryId === libraryId)) return undefined
  const remaining = refs.filter((r) => r.libraryId !== libraryId)
  m.plan = {
    ...m.plan,
    status: 'approved',
    screens: m.plan.screens.map((s, i) =>
      i === screenIndex ? { ...s, ...(remaining.length ? { references: remaining } : { references: undefined }) } : s,
    ),
  }
  persist.saveChatMessage(m)
  broadcast(m.canvasId, { type: 'chat', message: m })
  return m
}

/** A new plan supersedes every still-open plan in its thread. */
export function reviseChatPlans(canvasId: string, rootId: string, exceptId: string) {
  for (const m of chatThread(canvasId, rootId)) {
    if (m.id === exceptId || !isOpenPlan(m.plan)) continue
    m.plan = { ...m.plan, status: 'revised' }
    persist.saveChatMessage(m)
    broadcast(canvasId, { type: 'chat', message: m })
  }
}

/** Cancel an open plan: the card closes, and the run waiting on it ends
 *  `stopped`. */
export function cancelChatPlan(messageId: string, by: string): ChatMessage | undefined {
  const m = chatById.get(messageId)
  if (!m?.plan || !isOpenPlan(m.plan)) return undefined
  m.plan = { ...m.plan, status: 'canceled' }
  persist.saveChatMessage(m)
  broadcast(m.canvasId, { type: 'chat', message: m })
  runLifecycle.planDecided(m, chatThread(m.canvasId, chatThreadId(m)), 'stopped', by)
  return m
}

/** Go design: queue one board card per planned screen, verbatim from the
 *  plan, then mark it launched with the editor who pressed it. Confirmation
 *  queues cards only — no agent step runs here, the ordinary sweep does. */
export function launchChatPlan(
  message: ChatMessage,
  launcher: { name: string; userId: string },
): AgentTask[] | undefined {
  const plan = message.plan
  if (!plan || !isOpenPlan(plan)) return undefined
  const cards: AgentTask[] = []
  for (const screen of plan.screens) {
    const card = addQueuedCard(
      message.canvasId,
      chatPlanCardTitle(plan, screen),
      launcher.name,
      undefined,
      undefined,
      launcher.userId,
      undefined,
      message.runner,
      screen.references,
      { threadId: chatThreadId(message) },
    )
    if (card) cards.push(card)
  }
  if (!cards.length) return undefined
  message.plan = {
    ...plan,
    status: 'launched',
    taskIds: cards.map((c) => c.id),
    launchedBy: launcher.name,
    launchedByUserId: launcher.userId,
    launchedAt: Date.now(),
  }
  persist.saveChatMessage(message)
  broadcast(message.canvasId, { type: 'chat', message })
  runLifecycle.planDecided(message, chatThread(message.canvasId, chatThreadId(message)), 'done', launcher.name)
  return cards
}

/** Surface an agent's closing summary in the activity feed. */
export function agentSummary(canvasId: string, actor: Actor, text: string) {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (!clean) return
  logActivity(canvasId, actor, `finished: “${clean.length > 220 ? clean.slice(0, 217) + '…' : clean}”`)
}

/** True if the agent has an explicitly announced (non-auto) task open. */
export function hasAnnouncedTask(canvasId: string, actor: Actor): boolean {
  return (taskLog.get(canvasId) ?? []).some((t) => sameAgent(t, actor) && !t.endedAt && !t.auto)
}

/** How many frames a task remembers — the Agents panel only ever jumps to the
 *  latest one; the rest are history for a sweeping multi-frame task. */
const TASK_FRAMES_CAP = 20

/** Note that the agent's open tasks touched a frame (most recent last), so a
 *  click on the task in the Agents panel can fly the camera there. A claimed
 *  card and a set_status task can be open side by side — both are the work. */
function trackTaskFrame(canvasId: string, actor: Actor, frameId: string, created = false) {
  touchAgentRun(canvasId, actor, frameId, created)
  for (const open of taskLog.get(canvasId) ?? []) {
    if (!sameAgent(open, actor) || open.endedAt) continue
    if (open.frameIds?.at(-1) === frameId) continue
    open.frameIds = [...(open.frameIds ?? []).filter((id) => id !== frameId), frameId].slice(-TASK_FRAMES_CAP)
    persist.saveTask(canvasId, open)
    broadcast(canvasId, { type: 'task', task: open })
  }
}

/** An outside agent's live run (server/externalRuns.ts) touched the frame. */
function touchAgentRun(canvasId: string, actor: Actor, frameId: string, created: boolean) {
  if (actor.kind !== 'agent') return
  const name = store.getFrame(frameId)?.name
  const account = externalRuns.accountOf(actor)
  externalRuns.frameTouched(canvasId, actor.name, frameId, {
    ...(account ? { account } : {}),
    ...(name ? { name } : {}),
    ...(created ? { created } : {}),
  })
}

/* Agents that never call set_status still get a task inferred from what
   they are visibly doing, so the Tasks panel is never silently empty. */
function autoTask(canvasId: string, actor: Actor, status: string, frameId: string, created = false) {
  const list = taskLog.get(canvasId) ?? []
  if (list.some((t) => sameAgent(t, actor) && !t.endedAt)) {
    trackTaskFrame(canvasId, actor, frameId, created) // any open task wins — it just gains the frame
    return
  }
  touchAgentRun(canvasId, actor, frameId, created)
  const task: AgentTask = {
    id: nanoid(8),
    agentName: actor.name,
    owner: actor.owner,
    color: actor.color,
    status,
    startedAt: Date.now(),
    auto: true,
    frameIds: [frameId],
  }
  list.unshift(task)
  taskLog.set(canvasId, trimTaskLog(list))
  persist.saveTask(canvasId, task)
  broadcast(canvasId, { type: 'task', task })
}

function endAutoTask(canvasId: string, actor: Actor) {
  const open = (taskLog.get(canvasId) ?? []).find((t) => sameAgent(t, actor) && !t.endedAt && t.auto)
  if (open) {
    open.endedAt = Date.now()
    persist.saveTask(canvasId, open)
    broadcast(canvasId, { type: 'task', task: open })
  }
}

/** Close an agent's open tasks, e.g. when its presence expires. A card an
 *  outside agent claimed goes back to the queue for anyone to take once it
 *  has been silent for CLAIM_IDLE_MS (externalRuns); until then it keeps it. */
export function endAgentTasks(canvasId: string, agentName: string) {
  backInQueue(externalRuns.agentLeft(canvasId, agentName))
  /* a card it still holds (silent for less than CLAIM_IDLE_MS) stays its own */
  const isHeld = (card: AgentTask) => {
    const run = card.queuedBy ? runForTask(card.id) : undefined
    return run !== undefined && externalRuns.holderOf(run.id) !== undefined
  }
  for (const t of taskLog.get(canvasId) ?? []) {
    if (t.agentName === agentName && !t.endedAt && !isHeld(t)) {
      if (t.queuedBy) {
        /* the agent left it with a question: the answer brings it back */
        if (cardWaits(t)) continue
        /* Interrupted cards pause for a human decision; never auto-retry. */
        if (t.failedAt) continue
        t.failedAt = Date.now()
        t.failureReason = `${agentName} disconnected before finishing. Retry when you are ready.`
        runLifecycle.cardFailed(canvasId, t, t.failureReason)
      } else {
        t.endedAt = Date.now()
      }
      persist.saveTask(canvasId, t)
      broadcast(canvasId, { type: 'task', task: t })
    }
  }
}

/* ------------------------------------------------------------------ */
/* Board cards: humans queue work; agents claim it. Same AgentTask     */
/* object — queuedBy set, agentName empty until claimed.               */
/* ------------------------------------------------------------------ */

/** A card's text is the whole prompt the agent gets — never shorten it for
 *  display here; the board clamps long headings visually. The cap only stops
 *  a pasted document from being stored, broadcast and prompted verbatim. */
export const MAX_CARD_CHARS = 4_000

const MAX_SELECTOR_CHARS = 1_000

/** The frame (and optional element) a prompt is scoped to — only a frame
 *  that lives on this canvas counts, and a selector rides along only with
 *  its frame. Anything else queues as an unscoped card. */
function normalizeScope(canvasId: string, scope: unknown): CardScope | undefined {
  if (!scope || typeof scope !== 'object') return undefined
  const { frameId, selector } = scope as Record<string, unknown>
  if (typeof frameId !== 'string' || store.getFrame(frameId)?.canvasId !== canvasId) return undefined
  const sel = typeof selector === 'string' ? selector.trim().slice(0, MAX_SELECTOR_CHARS) : ''
  return sel ? { frameId, selector: sel } : { frameId }
}

/** How a new card waits: who it is left for, and the account whose free task
 *  it holds until the resident starts it (server/cardRouting.ts). */
export interface CardWaiting {
  route?: CardRoute
  heldTask?: string
  /** the chat thread whose plan queues it (chatThreadId) */
  threadId?: string
}

export function addQueuedCard(
  canvasId: string,
  title: string,
  from: string,
  agents?: unknown,
  attachments?: unknown,
  fromUserId?: string,
  scope?: unknown,
  runner?: unknown,
  references?: unknown,
  waiting: CardWaiting = {},
): AgentTask | undefined {
  const clean = title.trim().slice(0, MAX_CARD_CHARS)
  if (!clean || !store.getCanvas(canvasId)) return undefined
  const pipeline = normalizePipeline(agents)
  const target = normalizeScope(canvasId, scope)
  const pick = parseRunnerPick(runner)
  /* the plan's approved library references, cleaned — the card carries
     them so the design run opens them as this screen's base */
  const libRefs = cleanPlanReferences(references)
  /* reference-image frame ids: only frames that actually live on this canvas */
  const refs = (Array.isArray(attachments) ? attachments : [])
    .filter((a): a is string => typeof a === 'string')
    .filter((id, i, arr) => arr.indexOf(id) === i && store.getFrame(id)?.canvasId === canvasId)
    .slice(0, MAX_ATTACHMENTS)
  const list = taskLog.get(canvasId) ?? []
  const duplicate = list.find(
    (t) =>
      t.queuedBy === from &&
      !t.endedAt &&
      t.status === clean &&
      pipelineOf(t).join(',') === pipeline.join(',') &&
      (t.attachments ?? []).join(',') === refs.join(',') &&
      JSON.stringify(t.scope ?? null) === JSON.stringify(target ?? null) &&
      JSON.stringify(t.references ?? null) === JSON.stringify(libRefs.length ? libRefs : null) &&
      runnerKey(t.runner) === runnerKey(pick) &&
      sameRoute(t.route, waiting.route),
  )
  if (duplicate) return duplicate
  const card: AgentTask = {
    id: nanoid(8),
    agentName: '',
    color: colorFor(from),
    status: clean,
    startedAt: Date.now(),
    queuedBy: from,
    ...(fromUserId ? { queuedByUserId: fromUserId } : {}),
    pipeline,
    stage: 0,
    ...(refs.length > 0 ? { attachments: refs } : {}),
    ...(libRefs.length ? { references: libRefs } : {}),
    ...(target ? { scope: target } : {}),
    ...(pick ? { runner: pick } : {}),
    ...(waiting.route ? { route: waiting.route } : {}),
    ...(waiting.heldTask ? { heldTask: waiting.heldTask } : {}),
  }
  list.unshift(card)
  taskLog.set(canvasId, trimTaskLog(list))
  persist.saveTask(canvasId, card)
  broadcast(canvasId, { type: 'task', task: card })
  const run = runLifecycle.cardQueued(canvasId, card, {
    ...cardPage(canvasId, card),
    ...(waiting.threadId ? { threadId: waiting.threadId } : {}),
  })
  setRunRoute(run.id, card.route)
  logActivity(
    canvasId,
    resolveActor({ name: from, kind: 'user' }),
    card.route
      ? `left a card for ${routeName(card.route)}: “${clean}”`
      : `queued a card for ${pipeline.map(roleName).join(' → ')}: “${clean}”`,
  )
  /* the resident agents pick queued cards up instantly (no-op without a key) */
  wakeAgent(canvasId)
  return card
}

/** Who a routed card waits for, in words. */
const routeName = (route: CardRoute) => route.agent ?? 'an outside agent'

/** A board card, by id. */
export function boardCard(canvasId: string, cardId: string): AgentTask | undefined {
  return (taskLog.get(canvasId) ?? []).find((t) => t.id === cardId && t.queuedBy)
}

/** Why this card's route cannot change now, if it cannot. */
export function routeRefusal(canvasId: string, card: AgentTask): string | undefined {
  if (card.kind) return `This is a ${card.kind} card that only Diazo works.`
  if (runLifecycle.cardRun(canvasId, card).kind === 'duel')
    return 'A duel card runs on the model it compares: it cannot be left for another agent.'
  if (card.agentName && !card.endedAt && !card.failedAt) return `${card.agentName} already took this card.`
  if (card.endedAt || card.failedAt) return 'This card is not waiting for an agent.'
  return undefined
}

export type CardRouteChange =
  /** `released`: the account whose free task the card no longer holds */
  { card: AgentTask; changed: boolean; released?: string } | { error: string }

/**
 * Leave a waiting card for outside agents, or give it back to anyone. One
 * synchronous check-and-set, like claimCard and takeQueuedCardsFor: of a
 * route change and a claim that race, one wins and the other is told.
 */
export function setCardRoute(
  canvasId: string,
  card: AgentTask,
  choice: CardRouteChoice,
  by: string,
  heldTask?: string,
): CardRouteChange {
  const refusal = routeRefusal(canvasId, card)
  if (refusal) return { error: refusal }
  const route = choice.to === 'outside' ? choice : undefined
  if (sameRoute(card.route, route)) return { card, changed: false }
  const released = route ? card.heldTask : undefined
  delete card.route
  delete card.heldTask
  if (route) card.route = route
  else if (heldTask) card.heldTask = heldTask
  persist.saveTask(canvasId, card)
  broadcast(canvasId, { type: 'task', task: card })
  setRunRoute(runLifecycle.cardRun(canvasId, card).id, route)
  logActivity(
    canvasId,
    resolveActor({ name: by, kind: 'user' }),
    route ? `left “${card.status}” for ${routeName(route)}` : `gave “${card.status}” back to ${stageAgent(card)}`,
  )
  if (!route) wakeAgent(canvasId)
  return { card, changed: true, ...(released ? { released } : {}) }
}

/** Publish a board card already committed by a durable integration job.
 *  `kind` is what its run is (an automation's step, a task from Slack). */
export function publishQueuedCard(canvasId: string, card: AgentTask, kind: RunKind = 'task'): void {
  const list = taskLog.get(canvasId) ?? []
  if (list.some((task) => task.id === card.id)) return
  taskLog.set(canvasId, trimTaskLog([card, ...list]))
  broadcast(canvasId, { type: 'task', task: card })
  runLifecycle.cardQueued(canvasId, card, { kind, ...cardPage(canvasId, card) })
}

/** The page a card's run is on: its scope frame's, when it has one. */
function cardPage(canvasId: string, card: AgentTask): { pageId?: string } {
  const canvas = store.getCanvas(canvasId)
  const frame = card.scope ? store.getFrame(card.scope.frameId) : undefined
  return canvas && frame ? { pageId: framePageId(canvas, frame) } : {}
}

const TASK_LOG_CAP = 100

/** Keep the task log at its cap without losing open work: the oldest FINISHED
 *  tasks go first, so a bulk import can never push a queued, claimed or
 *  failed card off the board, nor a run of statuses a card that waits for an
 *  answer. Open work past the cap is kept as well. */
export function trimTaskLog(list: AgentTask[]): AgentTask[] {
  if (list.length <= TASK_LOG_CAP) return list
  const isOpen = (t: AgentTask) => !t.endedAt
  let room = TASK_LOG_CAP - list.filter(isOpen).length
  const kept: AgentTask[] = []
  for (const t of list) {
    if (isOpen(t)) kept.push(t)
    else if (room > 0) {
      kept.push(t)
      room--
    }
  }
  list.length = 0
  list.push(...kept)
  return list
}

/** One repo import as board cards: the design-system extraction first (it
 *  becomes the guide the sketches follow), then one sketch card per selected
 *  screen. Structured cards — the resident runner dispatches them straight to
 *  the GitHub sketch runner (server/githubRecon.ts) instead of the chat agent.
 *  A screen already queued or in flight from the same connection is not
 *  queued twice. Returns the cards, oldest first. */
export interface RepoImportInput {
  connectionId: string
  repo: string
  screens: RepoScreenRef[]
  designSystem: boolean
}

/** What an import would queue, after removing screens already waiting or in
 *  flight from the same connection. Pure — the route checks this BEFORE
 *  spending the requester's allowance, so a no-op re-import costs nothing. */
export function planRepoCards(
  canvasId: string,
  input: RepoImportInput,
): { kind: RepoCardKind; title: string; payload: RepoCardPayload }[] {
  if (!store.getCanvas(canvasId)) return []
  const list = taskLog.get(canvasId) ?? []
  const open = list.filter(
    (t): t is AgentTask & { payload: RepoCardPayload } =>
      t.queuedBy !== undefined &&
      !t.endedAt &&
      t.payload != null &&
      'connectionId' in t.payload &&
      t.payload.connectionId === input.connectionId,
  )
  const importId = nanoid(8)
  const base = { connectionId: input.connectionId, repo: input.repo, importId }
  const wanted: { kind: RepoCardKind; title: string; payload: RepoCardPayload }[] = []
  if (input.designSystem && !open.some((t) => t.kind === 'design-system'))
    wanted.push({ kind: 'design-system', title: `Design system of ${input.repo}`, payload: base })
  for (const screen of input.screens) {
    const queued = open.some(
      (t) =>
        t.kind === 'sketch' &&
        t.payload?.screen?.sourcePath === screen.sourcePath &&
        t.payload.screen.kind === screen.kind,
    )
    if (!queued) wanted.push({ kind: 'sketch', title: screen.title, payload: { ...base, screen } })
  }
  return wanted
}

export function addRepoCards(canvasId: string, input: RepoImportInput, from: string, fromUserId: string): AgentTask[] {
  const wanted = planRepoCards(canvasId, input)
  if (!wanted.length) return []
  const list = taskLog.get(canvasId) ?? []
  const actor = resolveActor({ name: from, kind: 'user' })
  const cards: AgentTask[] = []
  /* startedAt orders the queue (oldest first); a shared timestamp would leave
     the order to Map iteration, so each card sits one tick after the last */
  const at = Date.now()
  wanted.forEach((w, i) => {
    const card: AgentTask = {
      id: nanoid(8),
      agentName: '',
      color: colorFor(from),
      status: w.title.slice(0, MAX_CARD_CHARS),
      startedAt: at + i,
      queuedBy: from,
      queuedByUserId: fromUserId,
      pipeline: [DEFAULT_ROLE_ID],
      stage: 0,
      kind: w.kind,
      payload: w.payload,
    }
    list.unshift(card)
    persist.saveTask(canvasId, card)
    broadcast(canvasId, { type: 'task', task: card })
    runLifecycle.cardQueued(canvasId, card)
    cards.push(card)
  })
  taskLog.set(canvasId, trimTaskLog(list))
  if (cards.length) {
    const sketches = cards.filter((c) => c.kind === 'sketch').length
    const what = [
      cards.some((c) => c.kind === 'design-system') ? 'the design system' : '',
      sketches ? `${sketches} ${sketches === 1 ? 'screen' : 'screens'}` : '',
    ]
      .filter(Boolean)
      .join(' and ')
    logActivity(canvasId, actor, `queued ${what} from ${input.repo} for ${roleName(DEFAULT_ROLE_ID)}`)
    wakeAgent(canvasId)
  }
  return cards
}

/** What the drift compare asks the resident to do (server/drift.ts): narrate
 *  the gaps between the designed frame and its shipped capture as comments. */
export function queueDriftCard(
  canvasId: string,
  input: { frameName: string } & DriftCardPayload,
  from: string,
  fromUserId: string,
): AgentTask {
  const list = taskLog.get(canvasId) ?? []
  /* an open drift card for the same pair already covers this ask */
  const open = list.find(
    (t) =>
      t.queuedBy &&
      !t.endedAt &&
      t.kind === 'drift' &&
      t.payload != null &&
      'frameId' in t.payload &&
      t.payload.frameId === input.frameId &&
      t.payload.url === input.url,
  )
  if (open) return open
  const { frameName, ...payload } = input
  const card: AgentTask = {
    id: nanoid(8),
    agentName: '',
    color: colorFor(from),
    status:
      `Drift review — “${frameName}” vs ${driftCardHost(input.url)}` +
      (input.score !== undefined ? ` (pixel drift ${input.score}%)` : '') +
      ': screenshot the two attached frames (the design first, its shipped capture second) and post every gap you see — spacing, color, typography, missing text — with post_drift_finding, one call per finding, each with a severity.',
    startedAt: Date.now(),
    queuedBy: from,
    queuedByUserId: fromUserId,
    pipeline: [DEFAULT_ROLE_ID],
    stage: 0,
    kind: 'drift',
    payload,
    attachments: [payload.frameId, payload.shippedFrameId].filter((id): id is string => !!id),
  }
  list.unshift(card)
  persist.saveTask(canvasId, card)
  broadcast(canvasId, { type: 'task', task: card })
  runLifecycle.cardQueued(canvasId, card, { kind: 'review' })
  taskLog.set(canvasId, trimTaskLog(list))
  logActivity(canvasId, resolveActor({ name: from, kind: 'user' }), `queued a drift review of “${frameName}”`)
  wakeAgent(canvasId)
  return card
}

function driftCardHost(url: string): string {
  try {
    return new URL(url).host
  } catch {
    return url.slice(0, 60)
  }
}

/** Cards waiting on THIS agent's stage, not claimed yet. A card at another
 *  stage is invisible here — that is what keeps a pipeline in order.
 *  `runner` (a `runnerKey`) narrows them to cards sent to one connection;
 *  unset takes them all. */
export function waitingCardsFor(canvasId: string, agentName: string, payer?: string, runner?: string): AgentTask[] {
  return (taskLog.get(canvasId) ?? []).filter(
    (t) =>
      waitsForResident(t) &&
      stageAgent(t) === agentName &&
      (payer === undefined || (t.queuedByUserId ?? '') === payer) &&
      (runner === undefined || runnerKey(t.runner) === runner),
  )
}

/** The waiting cards (waitingCardsFor), claimed by the agent. `only` keeps
 *  the claim to the cards whose runs the runner leased (server/runner.ts). */
export function takeQueuedCardsFor(
  canvasId: string,
  agentName: string,
  payer?: string,
  runner?: string,
  only?: ReadonlySet<string>,
): AgentTask[] {
  const pending = waitingCardsFor(canvasId, agentName, payer, runner).filter((t) => !only || only.has(t.id))
  for (const c of pending) {
    c.agentName = agentName
    c.color = colorFor(agentName)
    c.claimedAt = Date.now()
    /* the free task it held is spent now that the resident starts it */
    delete c.heldTask
    persist.saveTask(canvasId, c)
    broadcast(canvasId, { type: 'task', task: c })
    runLifecycle.cardClaimed(canvasId, c)
  }
  return pending
}

/** An agent finished its stage: hand the card to the next agent in the
 *  pipeline, or complete it if that was the last one. */
export function advanceCard(canvasId: string, cardId: string, by: Actor): AgentTask | undefined {
  const card = (taskLog.get(canvasId) ?? []).find((t) => t.id === cardId && t.queuedBy)
  /* a card stopped while its run went on stays stopped */
  if (!card || card.endedAt || card.failedAt) return card
  const pipeline = pipelineOf(card)
  const next = (card.stage ?? 0) + 1
  if (next >= pipeline.length) return completeCard(canvasId, cardId)

  card.stage = next
  card.agentName = ''
  delete card.claimedAt
  delete card.failedAt
  delete card.failureReason
  persist.saveTask(canvasId, card)
  broadcast(canvasId, { type: 'task', task: card })
  runLifecycle.cardHandedOff(canvasId, card)
  logActivity(canvasId, by, `handed “${card.status}” to ${roleName(pipeline[next])}`)
  wakeAgent(canvasId)
  return card
}

export function completeCard(canvasId: string, cardId: string): AgentTask | undefined {
  const card = (taskLog.get(canvasId) ?? []).find((t) => t.id === cardId && t.queuedBy)
  if (!card || card.endedAt) return card
  card.endedAt = Date.now()
  persist.saveTask(canvasId, card)
  broadcast(canvasId, { type: 'task', task: card })
  runLifecycle.cardDone(canvasId, card)
  emitCanvasEvent(canvasId, { type: 'task.completed', task: card })
  return card
}

/** An unsuccessful card stays paused until a human explicitly retries it.
 *  Failing it again before that retry changes nothing — the first reason
 *  stands, and the failure is announced once. */
export function failCard(canvasId: string, cardId: string, reason: string): AgentTask | undefined {
  const card = (taskLog.get(canvasId) ?? []).find((t) => t.id === cardId && t.queuedBy)
  if (!card || card.endedAt || card.failedAt) return card
  card.failedAt = Date.now()
  card.failureReason = reason
  persist.saveTask(canvasId, card)
  broadcast(canvasId, { type: 'task', task: card })
  runLifecycle.cardFailed(canvasId, card, reason)
  emitCanvasEvent(canvasId, { type: 'task.failed', task: card, reason })
  /* a run whose every card is now failed lets go of its model call at once */
  tellCardStopped(canvasId)
  return card
}

/** A person stops a card, waiting or mid-run. It pauses like any failed card,
 *  so Retry starts it over. */
export function stopCard(canvasId: string, cardId: string, by: string): AgentTask | undefined {
  const card = (taskLog.get(canvasId) ?? []).find((t) => t.id === cardId && t.queuedBy)
  if (!card || card.endedAt || card.failedAt) return card
  /* the run is stopped, not failed: failCard below leaves a stopped run be */
  runLifecycle.cardStopped(canvasId, card, by)
  failCard(canvasId, cardId, `Stopped by ${by}.`)
  logActivity(canvasId, resolveActor({ name: by, kind: 'user' }), `stopped a card: “${card.status}”`)
  return card
}

/** The card is with an agent that asked something and stopped: nobody works
 *  it until a person answers. */
export function cardWaits(card: AgentTask): boolean {
  return Boolean(card.queuedBy) && runForTask(card.id)?.state === 'needs_input'
}

/** What a waiting card's agent asked, in its words. */
export function cardQuestion(card: AgentTask): string | undefined {
  const run = cardWaits(card) ? runForTask(card.id) : undefined
  const ask = run && runLifecycle.openAskOf(run.id)
  return ask?.type === 'question' ? ask.payload.text : undefined
}

/** The canvas's tasks without the cards that wait on a person: what the
 *  dashboard and the phone show as agents at work. */
export function tasksAtWork(canvasId: string): AgentTask[] {
  return getTasks(canvasId).filter((task) => !cardWaits(task))
}

/** The agent's turn on a card ended on a question: the card waits for the
 *  answer, which queues it again (answerRun). */
export function awaitCardAnswer(canvasId: string, cardId: string, agentName: string): AgentTask | undefined {
  const card = (taskLog.get(canvasId) ?? []).find((t) => t.id === cardId && t.queuedBy)
  if (!card || card.endedAt || card.failedAt) return card
  runLifecycle.cardWaits(canvasId, card)
  logActivity(canvasId, resolveActor({ name: agentName, kind: 'agent' }), `has a question about “${card.status}”`)
  return card
}

/** The card is back in the queue, for its stage's agent or anyone who claims it. */
function unclaimCard(canvasId: string, card: AgentTask) {
  card.agentName = ''
  card.color = colorFor(card.queuedBy ?? '')
  delete card.claimedAt
  persist.saveTask(canvasId, card)
  broadcast(canvasId, { type: 'task', task: card })
}

export function retryCard(canvasId: string, cardId: string, by: string, heldTask?: string): AgentTask | undefined {
  const card = (taskLog.get(canvasId) ?? []).find((t) => t.id === cardId && t.queuedBy)
  if (!card || card.endedAt) return card
  if (!card.failedAt) return card
  card.agentName = ''
  delete card.claimedAt
  delete card.failedAt
  delete card.failureReason
  delete card.heldTask
  if (heldTask) card.heldTask = heldTask
  persist.saveTask(canvasId, card)
  broadcast(canvasId, { type: 'task', task: card })
  runLifecycle.cardRetried(canvasId, card, by)
  logActivity(canvasId, resolveActor({ name: by, kind: 'user' }), `retried a card: “${card.status}”`)
  wakeAgent(canvasId)
  return card
}

/* ------------------------------------------------------------------ */
/* Outside agents and the board: an MCP agent with edit access lists    */
/* the queued cards, claims one (the resident then leaves it alone),   */
/* works it and finishes it. Its run is the card's own (docs/runs.md). */
/* ------------------------------------------------------------------ */

/** Prompt cards no agent has taken yet: those left for `agent` by name first,
 *  then oldest first. Structured cards (a repository import, a drift review)
 *  need the resident's own runner. */
export function queuedCards(canvasId: string, agent?: string): { card: AgentTask; run: Run }[] {
  const waiting = (taskLog.get(canvasId) ?? [])
    .filter((t) => t.queuedBy && !t.kind && !t.agentName && !t.failedAt && !t.endedAt)
    .reverse()
    .map((card) => ({ card, run: runLifecycle.cardRun(canvasId, card) }))
    .filter(({ run }) => run.state === 'queued')
  const mine = ({ card }: { card: AgentTask }) => routeNames(card.route, agent)
  return [...waiting.filter(mine), ...waiting.filter((entry) => !mine(entry))]
}

/** The card a run is, on this canvas. */
function cardOfRun(canvasId: string, run: Run | undefined): AgentTask | undefined {
  if (!run || run.canvasId !== canvasId || !run.taskId) return undefined
  return (taskLog.get(canvasId) ?? []).find((t) => t.id === run.taskId && t.queuedBy)
}

export type CardClaim = { card: AgentTask; run: Run } | { error: string }

/**
 * An outside agent takes a queued card. Atomic: the card must still wait for
 * an agent, and once it carries this agent's name the resident never picks
 * it. The run moves to running under the agent, with a claim event.
 */
export function claimCard(canvasId: string, runId: string, actor: Actor, ownerId?: string): CardClaim {
  const run = getRun(runId)
  const card = cardOfRun(canvasId, run)
  if (!run || !card)
    return { error: `no board card with run id ${runId} on this canvas. list_queued_cards shows them.` }
  if (card.agentName) return { error: `run ${runId} is already taken by ${card.agentName}.` }
  if (card.kind) return { error: `run ${runId} is a ${card.kind} card that only Diazo works. Leave it in the queue.` }
  if (card.endedAt || card.failedAt || run.state !== 'queued')
    return { error: `run ${runId} is not waiting for an agent (it is ${run.state}).` }
  if (!routeAllows(card.route, actor.name))
    return { error: `run ${runId} is left for ${card.route?.agent}: only that agent can claim it.` }
  const held = externalRuns.claimOf(canvasId, actor.name, ownerId)
  if (held)
    return {
      error: `${actor.name} already holds run ${held.id} (“${held.title}”). ${externalRuns.howToEnd(held)}`,
    }

  card.agentName = actor.name
  card.color = actor.color
  card.claimedAt = Date.now()
  persist.saveTask(canvasId, card)
  broadcast(canvasId, { type: 'task', task: card })
  const owner = { ...(ownerId ? { userId: ownerId } : {}), name: actor.owner ?? '' }
  externalRuns.claim({ canvasId, agent: actor.name, owner }, run.id)
  /* it runs on its own model, at an effort Diazo does not know */
  setRunEffort(run.id, undefined)
  runLifecycle.cardClaimed(canvasId, card, { by: actor.name, reason: `Claimed by ${actor.name}` })
  logActivity(canvasId, actor, `claimed a card: “${card.status}”`)
  return { card, run: getRun(run.id) ?? run }
}

/**
 * The agent that claimed a card closes it. Done moves the card on the way
 * the resident does (the next stage of its pipeline, or complete), with the
 * summary as its answer; failed pauses it for a person's Retry.
 */
export function finishClaimedCard(
  canvasId: string,
  runId: string,
  actor: Actor,
  ownerId: string | undefined,
  outcome: 'done' | 'failed',
  summary: string,
): CardClaim {
  const run = getRun(runId)
  const card = cardOfRun(canvasId, run)
  if (!run || !card) return { error: `no board card with run id ${runId} on this canvas.` }
  const holder = externalRuns.holderOf(runId)
  if (!holder) {
    if (run.state === 'stopped') {
      externalRuns.dropNotes(runId)
      return { error: `run ${runId} was stopped: stop working on it. The work done so far stays as it is.` }
    }
    const who = run.state === 'queued' ? 'back in the queue' : `${run.state}${run.agent ? ` with ${run.agent}` : ''}`
    return { error: `run ${runId} is not held by ${actor.name}: it is ${who}.` }
  }
  if (holder.agent !== actor.name || (holder.ownerId && holder.ownerId !== ownerId))
    return { error: `run ${runId} is held by ${holder.agent}; only it can finish the card.` }
  const clean = summary.trim()
  if (outcome === 'done') {
    externalRuns.finishing(runId, clean)
    agentSummary(canvasId, actor, clean)
    advanceCard(canvasId, card.id, actor)
  } else {
    const reason = clean || `${actor.name} could not finish this card. Retry when you are ready.`
    externalRuns.finishing(runId, '')
    runLifecycle.cardError(canvasId, card, reason)
    failCard(canvasId, card.id, reason)
  }
  return { card, run: getRun(runId) ?? run }
}

/** A claimed card whose agent left goes back to the queue as a new attempt,
 *  for the resident or another agent to take. */
function releaseCard(canvasId: string, card: AgentTask, agentName: string) {
  unclaimCard(canvasId, card)
  runLifecycle.cardReleased(canvasId, card, `${agentName} left before finishing. Back in the queue.`)
  setRunEffort(runLifecycle.cardRun(canvasId, card).id, toRunEffort(card.runner?.effort))
  logActivity(
    canvasId,
    resolveActor({ name: agentName, kind: 'agent' }),
    `left before finishing “${card.status}”: it is back in the queue`,
  )
  wakeAgent(canvasId)
}

/**
 * The process running a card's or an ask's run stopped before it finished
 * (server/runner.ts): its work goes back to the queue as a new attempt, for
 * the resident to start over. False when there is nothing left to resume (the
 * card or ask settled, or the run is not one of theirs).
 */
export function resumeLostRun(runId: string, reason: string): boolean {
  const run = getRun(runId)
  if (!run || run.state !== 'running') return false
  if (run.taskId) {
    const card = (taskLog.get(run.canvasId) ?? []).find((t) => t.id === run.taskId && t.queuedBy)
    if (!card || card.endedAt || card.failedAt) return false
    if (runLifecycle.openAskOf(run.id)) {
      /* it had asked, and stopped before it could wait: it does not ask again */
      awaitCardAnswer(run.canvasId, card.id, card.agentName)
      return true
    }
    unclaimCard(run.canvasId, card)
    runLifecycle.cardResumed(run.canvasId, card, reason)
  } else if (run.chatMessageId) {
    const m = chatById.get(run.chatMessageId)
    if (!m?.forAgent || m.answeredAt || m.failedAt) return false
    if (runLifecycle.openAskOf(run.id)) {
      /* it had asked, and stopped before it could wait: asking again would
         put the same question in the thread twice */
      awaitChatAnswer(m.id)
      return true
    }
    unclaimAsk(m)
    runLifecycle.chatResumed(m, reason)
  } else return false
  wakeAgent(run.canvasId)
  return true
}

/** The card or the ask of a run ended, and the process died before the run was
 *  told: it ends the way they did. */
export function endLikeItsWork(runId: string) {
  const run = getRun(runId)
  if (run?.state !== 'running') return
  const card = cardOfRun(run.canvasId, run)
  if (card?.failedAt) runLifecycle.cardFailed(run.canvasId, card, card.failureReason ?? 'The run did not finish.')
  else if (card?.endedAt) runLifecycle.cardDone(run.canvasId, card)
  const ask = run.chatMessageId ? chatById.get(run.chatMessageId) : undefined
  if (ask?.failedAt) runLifecycle.chatFailed(ask, ask.failureReason ?? 'The run did not finish.')
  else if (ask?.answeredAt && runLifecycle.openAskOf(run.id)) runLifecycle.chatWaits(ask)
  else if (ask?.answeredAt) runLifecycle.chatAnswered(ask)
}

/** A run the runner gives up on (lost too often, or past its time): it fails
 *  with the reason, and so does the card or ask it belongs to. */
export function failLostRun(runId: string, reason: string) {
  const run = getRun(runId)
  if (!run || run.state !== 'running') return
  emitRunEvent(run.id, { type: 'error', payload: { reason, retryable: true } })
  if (run.taskId) failCard(run.canvasId, run.taskId, reason)
  else if (run.chatMessageId) {
    failChatAsk(run.chatMessageId, reason)
    tellCardStopped(run.canvasId)
  }
  /* a run with no card or ask behind it, or one they no longer track */
  if (getRun(run.id)?.state === 'running') moveRun(run.id, 'failed', { error: reason })
  tellCardStopped(run.canvasId)
}

/* ------------------------------------------------------------------ */
/* Design history: a frame's HTML history is kept per BURST of edits,  */
/* not per write — a stream's chunks, an agent's tweak right after its  */
/* redesign, a human typing in the Inspector are each one burst. What  */
/* gets snapshotted is the state a burst starts from (where the burst  */
/* before it ended), so an agent's one-shot replace or stream can never */
/* leave itself as the only copy of a design. A full replace always    */
/* opens a burst; a small tweak joins the open one when the same actor */
/* made it within BURST_IDLE_MS.                                        */
/* ------------------------------------------------------------------ */

interface Burst {
  actor: Actor
  /** when this actor last wrote the frame's HTML */
  lastAt: number
  /** the version filed as it opened: what the frame was before it. While a drawing
   *  arrives in pieces, what it was before the first of them */
  before?: string
}

const bursts = new Map<string, Burst>() // frameId -> the burst open on it
const BURST_IDLE_MS = 2 * 60_000

type PriorState = Pick<Frame, 'id' | 'canvasId' | 'html' | 'width' | 'height' | 'updatedAt' | 'updatedBy'> & {
  /** set when its HTML is only the start of a drawing: the finished one from before it */
  finished?: string
}

/** Who wrote the design that a frame holds, and when: a move or a rename changes neither. Not
 *  known since the start of the server, it is who touched the frame last. */
export function designAuthor(frameId: string): { name: string; kind: ActorKind | undefined; at: number } | undefined {
  const burst = bursts.get(frameId)
  if (burst) return { name: burst.actor.name, kind: burst.actor.kind, at: burst.lastAt }
  const frame = store.getFrame(frameId)
  return frame && { name: frame.updatedBy, kind: undefined, at: frame.updatedAt }
}

/** The store mutates frames in place, so what a write replaces has to be
 *  captured before the write. */
function priorState(f: Frame): PriorState {
  const { id, canvasId, html, width, height, updatedAt, updatedBy } = f
  const quiet = quietStreams.get(id)
  const finished = streams.get(id)?.finished ?? (quiet && quiet.updatedAt === updatedAt ? quiet.finished : undefined)
  return { id, canvasId, html, width, height, updatedAt, updatedBy, ...(finished === undefined ? {} : { finished }) }
}

/** The comment an agent's write is for: the one it is on. */
function commentOfWrite(canvasId: string, actor: Actor): ElementComment | undefined {
  if (actor.kind !== 'agent') return undefined
  return commentInHand(canvasId, { name: actor.name, account: externalRuns.accountOf(actor) })
}

/** The same, when this is its first write to the frame for that comment: the frame as it
 *  is has to be kept as the "before" of the comment. */
function commentToKeepFor(
  { id, canvasId }: Pick<Frame, 'id' | 'canvasId'>,
  actor: Actor,
  comment = commentOfWrite(canvasId, actor),
): ElementComment | undefined {
  return comment && runFrames.needsCommentBefore(comment.id, id) ? comment : undefined
}

/** An agent solved a comment. With nothing done for it, it has the same "before" as the
 *  comment that agent solved just before, unless a frame of that one changed since. */
export function noteSolvedByAgent(solved: ElementComment, agent: OutsideAgent) {
  const { id, canvasId, parentId, claimedBy } = solved
  if (parentId || !isSameAgent(claimedBy, agent.name)) return
  const previous = agentSteps.solving(canvasId, id, agent)
  const isSolvedStill = allComments(canvasId).some((c) => c.id === previous?.commentId && c.resolvedAt)
  if (!previous || !isSolvedStill) return runFrames.solvedByAgent(id)
  const frames = store.getCanvas(canvasId)?.frames ?? []
  const untouched = new Set(frames.map((f) => f.id).filter(previous.isUntouched))
  runFrames.solvedByAgent(id, { id: previous.commentId, untouched })
}

/** What wrote the frame: a person or an agent working on it, or a component
 *  or font change that reached it from elsewhere, or the end of a drawing that
 *  nobody finished (`derived`). */
interface HtmlChange {
  /** a small edit, which may join the open burst */
  tweak: boolean
  derived?: boolean
  /** the comment it is for, when that is not the one its agent has in hand */
  chosenFor?: ElementComment | undefined
}

/** Record that `actor` has just replaced the frame's design (its HTML, or its
 *  size). A small tweak may join the open burst; anything else starts a new
 *  one and files the state it replaced as a version. So does a run's first
 *  write to the frame, whatever its size, and an agent's first one for a
 *  comment: that version is what a review, or the comment, puts back
 *  (server/runFrames.ts). Returns the version filed, if any. */
function noteHtmlChange(
  prior: PriorState,
  actor: Actor,
  { tweak, derived, chosenFor }: HtmlChange,
): string | undefined {
  noteIds(prior)
  const comment = derived ? undefined : commentToKeepFor(prior, actor, chosenFor)
  const inPieces = prior.finished !== undefined
  const first = (!derived && runFrames.needsBefore(actor.runId, prior.id)) || (!!comment && !inPieces)
  const open = bursts.get(prior.id)
  const written = store.getFrame(prior.id)
  /* the frame's own stamp, which no two writes share: a version's place in
     the history tells which writes came after it */
  const now = Math.max(Date.now(), written?.updatedAt ?? 0)
  const joins =
    tweak &&
    !first &&
    open !== undefined &&
    open.actor.name === actor.name &&
    open.actor.kind === actor.kind &&
    open.actor.runId === actor.runId &&
    now - open.lastAt < BURST_IDLE_MS
  const opens = !joins && (!!prior.html || first)
  const filed = opens
    ? fileState(prior, actor, open, { always: first, comment: inPieces ? undefined : comment })
    : undefined
  /* a page half drawn is nobody's "before" */
  if (comment && inPieces) keepFinished(prior, actor, open, comment)
  const before = joins || inPieces ? open?.before : filed
  bursts.set(prior.id, { actor, lastAt: now, ...(before ? { before } : {}) })
  agentSteps.noteDesigned(prior.canvasId, prior.id)
  if (!derived && written) runFrames.noteWritten(actor.runId, written, filed)
  if (written) things.written(written, prior.html, writerOf(actor))
  return filed
}

const frameOf = (frameId: string) => store.getFrame(frameId)

/** Who a change is told to be of. An agent goes by its name, whoever it works for. */
function writerOf(actor: Actor): { name: string; userId?: string } {
  const userId = actor.kind === 'user' ? externalRuns.accountOf(actor) : undefined
  return { name: actor.name, ...(userId ? { userId } : {}) }
}

/* who changed the things of the open comments since (server/changedThings.ts) */
const things = followThings({
  frame: frameOf,
  isDrawn: (frameId) => streams.has(frameId),
  comments: ({ canvasId }, since) =>
    allComments(canvasId).filter((c) => !c.parentId && (c.resolvedAt ?? since) >= since),
  save: (comment) => {
    persist.saveComment(comment)
    broadcast(comment.canvasId, { type: 'comment', comment })
  },
})

/** The server stops: who changed what in the last two seconds is noted now. */
export const settleThings = () => things.settleAll()

/* a write is on the disk well before that, and a server that was killed is back by then */
const CATCH_UP_MS = 10 * 60_000

/** The server was killed as somebody wrote: what they changed is noted as it starts. */
export async function catchUpThings(): Promise<void> {
  const open = [...commentLog.values()].flat().filter((c) => !c.parentId && !c.resolvedAt)
  const followed = open.flatMap((c) => (c.targets ?? []).flatMap((t) => (t.was ? [t.frameId] : [])))
  for (const frameId of new Set(followed)) {
    if ((store.getFrame(frameId)?.updatedAt ?? 0) < Date.now() - CATCH_UP_MS) continue
    const frame = await store.loadFrame(frameId)
    if (frame) things.catchUp(frame)
  }
}

/** A comment's first write lands in a drawing that is not finished: its "before" is the page
 *  from before that drawing, which the burst of the drawing filed as it opened. */
function keepFinished(prior: PriorState, actor: Actor, open: Burst | undefined, comment: ElementComment) {
  if (open?.before) return keepBeforeOf(comment, prior, open.before)
  fileState({ ...prior, html: prior.finished ?? '' }, actor, open, { always: true, comment })
}

function keepBeforeOf(
  comment: ElementComment,
  { id, canvasId }: PriorState,
  versionId: string,
  save?: Parameters<typeof runFrames.keepBefore>[3],
) {
  const name = store.getFrame(id)?.name ?? ''
  runFrames.keepBefore(comment.id, { id, canvasId, name }, { versionId }, save)
}

interface Filing {
  /** even when the newest version holds the same state, since somebody names it */
  always: boolean
  /** it is the "before" of this comment */
  comment?: ElementComment | undefined
}

/** File the state `actor` replaces as a version. */
function fileState(prior: PriorState, actor: Actor, open: Burst | undefined, { always, comment }: Filing): string {
  const id = nanoid(10)
  /* the open burst wrote this state; without one (first write since boot)
     the frame's own stamp is the best attribution there is, even though a
     move or rename since may have refreshed it */
  const version: FrameVersion = {
    id,
    frameId: prior.id,
    canvasId: prior.canvasId,
    html: prior.html,
    width: prior.width,
    height: prior.height,
    savedAt: open?.lastAt ?? prior.updatedAt,
    savedBy: open?.actor.name ?? prior.updatedBy,
    savedByKind: open?.actor.kind,
    htmlBytes: prior.html.length,
    ...(actor.runId ? { runId: actor.runId } : {}),
  }
  if (comment) keepBeforeOf(comment, prior, id, (before) => persist.saveFrameVersion(version, { always, before }))
  else void persist.saveFrameVersion(version, { always })
  return id
}

/** A resize alone is no version of a person's own burst, but one that takes
 *  over from somebody else's design is, and so is an agent's first write for a
 *  comment: the size is part of what a run left. */
function resizeTakesOver(frame: Frame, actor: Actor): boolean {
  const open = bursts.get(frame.id)
  return (
    runFrames.needsBefore(actor.runId, frame.id) ||
    (open !== undefined && open.actor.runId !== actor.runId) ||
    commentToKeepFor(frame, actor) !== undefined
  )
}

/** An outside agent's write under a card it claimed names that card's run, as
 *  the resident's writes name their execution. */
function underClaim(canvasId: string, actor: Actor): Actor {
  if (actor.runId || actor.kind !== 'agent') return actor
  const runId = externalRuns.claimedRunOf(canvasId, actor)
  return runId ? { ...actor, runId } : actor
}

export type RestoredFrame = {
  frame: Frame
  /** the complete state the restore replaced — a client mid-reveal only
   *  holds a partial copy, so this is what its undo must put back */
  replaced: Pick<Frame, 'html' | 'width' | 'height'>
  /** the version `replaced` was filed as; absent when nothing changed */
  replacedVersionId?: string
}

/** Put a frame back to one of its recorded versions (HTML and size; the name
 *  and position stay). null = no such version on this frame. The state being
 *  replaced is filed as a version first, so a restore is itself reversible. */
export async function restoreFrameVersion(
  frameId: string,
  versionId: string,
  actor: Actor,
): Promise<RestoredFrame | null | undefined> {
  const version = await persist.getFrameVersion(frameId, versionId)
  if (!version) return null
  return applyFrameVersion(version, actor)
}

/** Put a frame back to a version already read. Nothing here waits, so a
 *  revert of several frames lands whole. */
export function applyFrameVersion(version: FrameVersion, by: Actor): RestoredFrame | undefined {
  const frameId = version.frameId
  const before = store.getFrame(frameId)
  if (!before) return undefined
  const actor = underClaim(before.canvasId, by)
  const replaced = { html: before.html, width: before.width, height: before.height }
  if (before.html === version.html && before.width === version.width && before.height === version.height)
    return { frame: before, replaced }
  const finished = lastFinished(before)
  /* whoever restores takes over: any live stream or playback ends */
  finishStream(frameId, false)
  finishReveal(frameId)
  const prior = priorState(before)
  const prepared = prepareWrite(before.canvasId, frameId, version.html, before.html, actor.name)
  const write = { before: { html: before.html, finished }, actor, frame: before, isOlder: true }
  const html = guarded(prepared.html, write)
  const patch = { html, width: version.width, height: version.height }
  saveTurns(before, patch)
  const frame = store.updateFrame(frameId, patch, actor.name)
  if (!frame) return undefined
  const replacedVersionId = noteHtmlChange(prior, actor, { tweak: false })
  broadcast(frame.canvasId, { type: 'frame:updated', frame, actor })
  if (prepared.changed.length) propagateComponents(frame.canvasId, prepared.changed, actor, frameId)
  logActivity(frame.canvasId, actor, `restored “${frame.name}” to an earlier version by ${version.savedBy}`, frame.id)
  touch(frame.canvasId, actor, frame.id)
  return { frame, replaced, ...(replacedVersionId ? { replacedVersionId } : {}) }
}

export interface RemovedByRevert {
  /** the frame as it was */
  frame: Frame
  /** what brings it back: its place, and the version holding its design */
  removed: runFrames.RemovedFrame
}

/** Remove a frame a run created, its history kept and its last state filed:
 *  bringBackFrame undoes it. */
export function removeCreatedFrame(frameId: string, actor: Actor): RemovedByRevert | undefined {
  const live = store.getFrame(frameId)
  if (!live) return undefined
  finishStream(frameId, false)
  const versionId = fileState(priorState(live), actor, bursts.get(frameId), { always: true })
  const { name, pageId, x, y, width, height, z, rotation, hidden, locked } = live
  const frame = deleteFrame(frameId, actor, { keepHistory: true })
  if (!frame) return undefined
  return { frame, removed: { name, pageId, x, y, width, height, z, rotation, hidden, locked, versionId } }
}

/** Bring back a frame a revert removed, at one of its versions, with the id
 *  it had. Undefined when that version, its canvas or its page is gone. */
export async function bringBackFrame(
  frameId: string,
  versionId: string,
  removed: runFrames.RemovedFrame,
  actor: Actor,
): Promise<Frame | undefined> {
  const version = await persist.getFrameVersion(frameId, versionId)
  if (!version || store.getFrame(frameId)) return undefined
  const { name, pageId, x, y, z, rotation, hidden, locked } = removed
  return createFrame(
    version.canvasId,
    {
      name,
      pageId,
      x,
      y,
      z,
      rotation,
      hidden,
      locked,
      width: version.width,
      height: version.height,
      html: version.html,
    },
    actor,
    { reveal: false, id: frameId, copyOf: version.html },
  )
}

/** A frame id as this server makes them (nanoid). */
const FRAME_ID = /^[A-Za-z0-9_-]{10}$/

/** Make the frame that an undo brings back, with the id the browser says it had
 *  when it is free for this canvas; else with a new one, and nothing says why.
 *  Only for somebody who may edit the canvas. */
export async function recreateFrame(
  canvasId: string,
  input: Parameters<typeof createFrame>[1],
  by: Actor,
  hadId: unknown,
): Promise<Frame | undefined> {
  const id = typeof hadId === 'string' && FRAME_ID.test(hadId) ? hadId : undefined
  const free = id !== undefined && (await isFrameIdFree(id, canvasId))
  return createFrame(canvasId, input, by, free ? { id } : {})
}

/** No frame has this id, here or on another canvas, and no other canvas keeps
 *  anything under it. A frame deleted elsewhere may still come back there, and what
 *  is filed under its id is read by that id: it is never for somebody else. */
async function isFrameIdFree(id: string, canvasId: string): Promise<boolean> {
  try {
    /* what a run did is kept in memory first: the question below must find it */
    await runFrames.flushRunFrames()
    if (await persist.frameIdIsTaken(id, canvasId)) return false
  } catch (err) {
    /* it costs the frame its id, never the frame */
    console.error(`[frames] could not look for frame ${id}, it gets a new id:`, err)
    return false
  }
  /* memory is read last: somebody else may take the id while the database answers */
  return !store.getFrame(id) && !isKnownElsewhere(id, canvasId)
}

/** Whether another canvas has a comment about this frame, or a line of activity
 *  that may still be on its way to the database. Memory holds every comment that can
 *  still be given to somebody, of all the canvases, and the newest lines of each. */
function isKnownElsewhere(frameId: string, canvasId: string): boolean {
  const isIn = <T>(log: Map<string, T[]>, isAbout: (item: T) => boolean) =>
    [...log].some(([other, items]) => other !== canvasId && items.some(isAbout))
  const isAboutIt = (c: ElementComment) => commentFrameId(c) === frameId
  return isIn(commentLog, isAboutIt) || isIn(unsentLog, isAboutIt) || isIn(activityLog, (i) => i.frameId === frameId)
}

/* the design a deleted frame had when drawings were made on it, by frame: should
   it come back the same, they do not say that it changed */
const drawnDesigns = new Map<string, { version: number; design: string }>()

const designOf = ({ html, width, height }: Frame) =>
  createHash('sha256')
    .update(JSON.stringify([html, width, height]))
    .digest('hex')

function rememberDrawnDesign(frame: Frame) {
  const drawn = allComments(frame.canvasId).some(
    (c) => isMark(c) && !c.resolvedAt && c.ink.frameId === frame.id && c.ink.frameVersion === frame.updatedAt,
  )
  if (drawn) drawnDesigns.set(frame.id, { version: frame.updatedAt, design: designOf(frame) })
}

/** A frame is back under its id, and its comments with it. The room gets them as
 *  they are now: a page opened meanwhile never had them. No event, no activity
 *  line and no agent: everybody heard of them when they were written. A request
 *  that no agent had begun is stopped, and a person decides with Retry. */
function bringCommentsBack(frame: Frame) {
  const before = drawnDesigns.get(frame.id)
  drawnDesigns.delete(frame.id)
  const carried = new Set(before?.design === designOf(frame) ? carryDrawings(frame, before.version) : [])
  /* the first comment of a thread before its answers: a page drops an answer to nothing */
  const inOrder = commentsOfFrame(frame)
    .reverse()
    .sort((a, b) => Number(!!a.parentId) - Number(!!b.parentId))
  for (const comment of inOrder) {
    settleDrawing(comment)
    const stopped = stopRequest(comment)
    if (stopped || carried.has(comment.id)) persist.saveComment(comment)
    broadcast(frame.canvasId, { type: 'comment', comment })
    /* its words were not finished, and nobody was told while the frame was gone */
    if (isUnfinished(comment.id)) startRest(comment.id)
  }
  for (const askId of new Set(inOrder.flatMap((c) => c.reviewId ?? []))) followAsk(askId)
  /* its run ended while the frame was gone: the question has one again */
  inOrder.filter(waitsForAnswer).forEach(runOfQuestion)
}

/* ------------------------------------------------------------------ */
/* Live rendering of agent writes.                                     */
/*                                                                     */
/* Streams (append_frame_html): every chunk broadcasts the moment it   */
/* arrives — viewers track the agent's real progress with no artificial*/
/* pacing. Stream state only carries the "designing…" badge, the       */
/* escape latch, and a timeout for agents that never send done=true.   */
/*                                                                     */
/* One-shot writes (set_frame_html, agent create_frame with html) play */
/* back as a short typewriter reveal so a paste reads as designing     */
/* rather than blinking in — drained against a fixed deadline so       */
/* playback time never grows with document size.                       */
/* ------------------------------------------------------------------ */

interface StreamState {
  actor: Actor
  /** the opening chunk was HTML-escaped: decode every chunk of this stream */
  escaped: boolean
  lastActivity: number
  /** the frame as it was before the drawing began, which its first piece took away */
  finished: string
}

const streams = new Map<string, StreamState>() // frameId -> state

/** Drawings that went quiet for too long: what their stream knew, and the `updatedAt` it left.
 *  An agent slow to write its next piece goes on with the same drawing, not with a new one. */
const quietStreams = new Map<string, { finished: string; updatedAt: number; since: number }>()
/** After this long, a drawing that went quiet was left for good. */
const QUIET_FOR_GOOD_MS = 60 * 60_000

/** The last finished HTML of a frame: while a drawing arrives in pieces, the one from before it. A drawing
 *  that went quiet was not finished, whether it goes on or is begun again. */
function lastFinished(frame: Frame): string {
  const open = streams.get(frame.id)
  if (open) return open.finished
  const quiet = quietStreams.get(frame.id)
  return quiet && quiet.updatedAt === frame.updatedAt ? quiet.finished : frame.html
}

interface GuardedWrite {
  /** what the frame holds now, and the last finished drawing: in the middle of a stream, the one from before it */
  before: { html: string; finished: string }
  actor: Actor
  /** where the answer to the agent says a value was held */
  frame?: Frame
  stage?: AgentWrite['stage']
  /** an older version is put back */
  isOlder?: boolean
  /** the sliders that ⌘Z puts back with what was asked about them */
  givenBack?: readonly string[]
}

/** The run that an agent works for is told which sliders this write added to the finished frame. Before the
 *  room has the frame: whoever waits for one knows whose it is as they see it. */
function tellSliders(frame: Frame, finished: string, actor: Actor) {
  if (actor.kind !== 'agent' || !actor.runId || finished === frame.html) return
  const put = slidersAdded(finished, frame.html)
  if (put) slidersPut(actor.runId, { frameId: frame.id, ...put })
}

/** The one door between what is written in a frame and what is kept. An agent never changes a value that a
 *  person set (server/sliderGuard.ts). The command line is the hand of the person whose key it has. What a
 *  person saves keeps its values, and the questions are those of the frame. */
function guarded(html: string, { before, actor, frame, stage, isOlder, givenBack }: GuardedWrite): string {
  const hand = actor.kind === 'agent' && actor.name === COMMAND_LINE ? externalRuns.accountOf(actor) : undefined
  if (hand && !isOlder) return signedByHand(html, before.finished, hand)
  if (actor.kind !== 'agent' || hand) return withQuestionsOf(html, before.html, givenBack)
  const { finished, html: now } = before
  const write: AgentWrite = { finished, now, agent: actor.name, at: Date.now(), stage, isOlder }
  const { html: kept, held } = guardSliders(html, write)
  if (frame) noteHeld(frame.canvasId, frame, held)
  return kept
}

/** The name that `diazo push` signs with (cli/src/frames.ts). */
const COMMAND_LINE = 'Diazo CLI'

/** Frames whose last write was an agent's first finished drawing in them. */
const newDrawings = new Set<string>()

function noteDrawing(frame: Frame, finished: string, actor: Actor) {
  if (actor.kind === 'agent' && !finished.trim() && frame.html.trim()) newDrawings.add(frame.id)
  else newDrawings.delete(frame.id)
}

/** Whether the last write to this frame was the first drawing in it; reading clears it. */
export function takeNewDrawing(frameId: string): boolean {
  return newDrawings.delete(frameId)
}

interface RevealState {
  actor: Actor
  /** how many chars of the frame's html are currently revealed to viewers */
  shown: number
  /** when the playback should have fully drained */
  deadline: number
}

const reveals = new Map<string, RevealState>() // frameId -> state

const TICK_MS = 80
const REVEAL_MIN_MS = 2500 // even a tiny one-shot plays for a beat
const REVEAL_MAX_MS = 5000 // even a huge one-shot lands within 5s
const REVEAL_CHARS_PER_MS = 8
const STREAM_IDLE_MS = 30_000

function revealDuration(chars: number): number {
  return Math.min(REVEAL_MAX_MS, Math.max(REVEAL_MIN_MS, chars / REVEAL_CHARS_PER_MS))
}

/** Make partially-revealed HTML paint sensibly. */
export function healPartialHtml(html: string): string {
  // drop a trailing half-written tag: "<div cla"
  const lastOpen = html.lastIndexOf('<')
  if (lastOpen > html.lastIndexOf('>')) html = html.slice(0, lastOpen)
  const lower = html.toLowerCase()
  // drop an unclosed <script> entirely — never run half-written JS
  const scriptAt = lower.lastIndexOf('<script')
  if (scriptAt !== -1 && lower.indexOf('</script', scriptAt) === -1) html = html.slice(0, scriptAt)
  // close an unclosed <style> so everything after it renders
  const styleAt = html.toLowerCase().lastIndexOf('<style')
  if (styleAt !== -1 && html.toLowerCase().indexOf('</style', styleAt) === -1) html += '</style>'
  return html
}

function commonPrefixLen(a: string, b: string): number {
  const n = Math.min(a.length, b.length)
  let i = 0
  while (i < n && a[i] === b[i]) i++
  return i
}

/** Where two documents diverge, and how much they share at the start plus
 *  the end. An edit in one spot (a find/replace, typing in one element)
 *  leaves nearly everything shared however early in the document it sits;
 *  only a rewrite scores low. */
function sharedSpan(a: string, b: string): { prefix: number; shared: number } {
  const prefix = commonPrefixLen(a, b)
  const room = Math.min(a.length, b.length) - prefix
  let suffix = 0
  while (suffix < room && a[a.length - 1 - suffix] === b[b.length - 1 - suffix]) suffix++
  return { prefix, shared: prefix + suffix }
}

/** The canvas's frames being streamed into, for a client that joins meanwhile. */
export function openStreams(canvasId: string): Record<string, Actor> {
  const open: Record<string, Actor> = {}
  for (const [frameId, { actor }] of [...reveals, ...streams])
    if (store.getFrame(frameId)?.canvasId === canvasId) open[frameId] = actor
  return open
}

function startReveal(frame: Frame, actor: Actor, shown: number) {
  reveals.set(frame.id, { actor, shown, deadline: Date.now() + revealDuration(frame.html.length - shown) })
  broadcast(frame.canvasId, { type: 'frame:streaming', frameId: frame.id, active: true, actor })
}

function finishReveal(frameId: string) {
  const r = reveals.get(frameId)
  if (!r) return
  reveals.delete(frameId)
  const frame = store.getFrame(frameId)
  if (!frame) return
  broadcast(frame.canvasId, { type: 'frame:streaming', frameId, active: false, actor: r.actor })
  endAutoTask(frame.canvasId, r.actor)
}

function finishStream(frameId: string, logDone: boolean) {
  const s = streams.get(frameId)
  if (!s) return
  streams.delete(frameId)
  const current = store.getFrame(frameId)
  if (!current) return
  /* a stream that ends without its done chunk (the agent went idle, or a
     replace cut it off) still gets the faces of the library fonts it uses;
     a finished one already has them, and this is then a no-op */
  let renamed = current.html
  for (const rename of pendingRenames.get(frameId) ?? []) renamed = applyRename(renamed, rename)
  pendingRenames.delete(frameId)
  const html = withLibraryFaces(current.canvasId, renamed)
  /* compare the HTML, not the objects: updateFrame edits the frame in place */
  const htmlChanged = html !== current.html
  if (htmlChanged) {
    noteIds(current)
    things.rewritten(current, current.html, html)
  }
  const frame = htmlChanged ? store.updateFrame(frameId, { html }, s.actor.name)! : current
  /* the store keeps what arrived; viewers get it healed, like every chunk,
     so a script cut off mid-way never runs in their frames */
  if (htmlChanged)
    broadcast(frame.canvasId, {
      type: 'frame:updated',
      frame: { ...frame, html: healPartialHtml(frame.html) },
      actor: s.actor,
    })
  broadcast(frame.canvasId, { type: 'frame:streaming', frameId, active: false, actor: s.actor })
  if (logDone) logActivity(frame.canvasId, s.actor, `finished designing “${frame.name}”`, frameId)
  endAutoTask(frame.canvasId, s.actor)
}

setInterval(() => {
  const now = Date.now()
  for (const [frameId, r] of reveals) {
    const frame = store.getFrame(frameId)
    if (!frame) {
      reveals.delete(frameId)
      continue
    }
    const total = frame.html.length
    const remaining = total - r.shown

    if (remaining <= 0) {
      /* fully revealed: emit the exact html and close */
      broadcast(frame.canvasId, { type: 'frame:updated', frame, actor: r.actor })
      finishReveal(frameId)
      continue
    }

    /* drain the rest evenly so the playback lands exactly at the deadline */
    const ticksLeft = Math.max(1, Math.ceil((r.deadline - now) / TICK_MS))
    r.shown = Math.min(total, r.shown + Math.ceil(remaining / ticksLeft))
    const partial = r.shown >= total ? frame.html : healPartialHtml(frame.html.slice(0, r.shown))
    broadcast(frame.canvasId, { type: 'frame:updated', frame: { ...frame, html: partial }, actor: r.actor })
  }
  expireIdleStreams(now)
}, TICK_MS)

/** An agent that died mid-stream never sends the last chunk, so its work is settled here: a
 *  component change skipped while it streamed, the stylesheets, a main written in the stream. */
export function expireIdleStreams(now = Date.now()) {
  for (const [frameId, s] of streams) {
    if (now - s.lastActivity <= STREAM_IDLE_MS) continue
    const before = store.getFrame(frameId)
    const prepared = before ? prepareWrite(before.canvasId, frameId, before.html, before.html, s.actor.name) : undefined
    const html =
      before && prepared
        ? guarded(prepared.html, { before: { html: before.html, finished: s.finished }, actor: s.actor, stage: 'cut' })
        : ''
    /* its pieces were signed as they came: when nothing is left to write, what it added is told all the same */
    if (before && html === before.html) tellSliders(before, s.finished, s.actor)
    if (before && prepared && html !== before.html) {
      const prior = priorState(before)
      const frame = store.updateFrame(frameId, { html }, s.actor.name)!
      noteHtmlChange(prior, s.actor, { tweak: true, derived: true })
      tellSliders(frame, s.finished, s.actor)
      /* viewers get it healed, like every chunk, so a script cut off mid-way never runs */
      broadcast(frame.canvasId, {
        type: 'frame:updated',
        frame: { ...frame, html: healPartialHtml(frame.html) },
        actor: s.actor,
      })
    }
    finishStream(frameId, false)
    if (before) quietStreams.set(frameId, { finished: s.finished, updatedAt: before.updatedAt, since: now })
    if (before && prepared?.changed.length) propagateComponents(before.canvasId, prepared.changed, s.actor, frameId)
  }
  for (const [frameId, { updatedAt, since }] of quietStreams)
    if (now - since > QUIET_FOR_GOOD_MS || store.getFrame(frameId)?.updatedAt !== updatedAt)
      quietStreams.delete(frameId)
}

/** A deleted frame held a component's main: the component points at another
 *  frame carrying the marker if there is one, else at no main, so the catalog
 *  never hands out a frame that is gone. */
function releaseMains(canvasId: string, frameId: string, actor: Actor) {
  for (const def of store.getComponents(canvasId)) {
    if (def.mainFrameId !== frameId) continue
    const marker = `${COMPONENT_ATTR}="${def.id}"`
    const elsewhere = store.getCanvas(canvasId)?.frames.find((frame) => frame.html.includes(marker))
    const released = { ...def, mainFrameId: elsewhere?.id ?? null, updatedAt: Date.now(), updatedBy: actor.name }
    store.saveComponent(canvasId, released)
    broadcastComponent(canvasId, released, actor)
  }
}

/* ------------------------------------------------------------------ */
/* Components: every frame write passes through prepareFrameHtml, and  */
/* a main that changed reaches every frame that uses it.               */
/* ------------------------------------------------------------------ */

const componentIssues = new Map<string, ComponentIssue[]>()

/** What the last write to this frame had to say about its components; reading clears it. */
export function takeComponentIssues(frameId: string): ComponentIssue[] {
  const issues = componentIssues.get(frameId) ?? []
  componentIssues.delete(frameId)
  return issues
}

/** The page with the ids of the things that have an open comment, where the write lost them. */
function keepCommentIds(frameId: string, html: string): string {
  const frame = store.getFrame(frameId)
  const wanted = frame ? commentedIds(frame) : []
  return frame && wanted.length ? keepIds(html, [lastFinished(frame), frame.html], wanted) : html
}

/** Whether none of the things of a comment is in its frame any more. An agent that writes
 *  the frame has not said its last word: nothing has left until it is over. */
export const hasThingLeft = (comment: ElementComment): boolean => hasLeft(comment, pageNow)

/** The same for each thing of a comment on several, in their order. */
export const whichLeft = ({ targets = [] }: ElementComment): boolean[] =>
  targets.map((target) => target.kind === 'element' && !isWholeFrame(target) && isGoneFrom(target, pageNow))

const pageNow: PageOf = (frameId) => {
  const frame = store.getFrame(frameId)
  if (!frame) return null
  return isDrawnInPieces(frameId) ? undefined : readPage(frame.html)
}

/** The agent whose drawing of this frame is arriving now. */
export const drawnBy = (frameId: string): string | undefined => streams.get(frameId)?.actor.name

/** Whether what is kept of a frame is only the start of a drawing. The playback of a page that was
 *  written whole is not that. */
export const isDrawnInPieces = (frameId: string): boolean => streams.has(frameId)

/** The ids that the open comments of the canvas have in this frame. */
function commentedIds({ id, canvasId }: Frame): string[] {
  const ids = getComments(canvasId)
    .filter((c) => !c.parentId && !c.resolvedAt)
    .flatMap((c) => [
      ...(c.frameId === id && c.elementId ? [c.elementId] : []),
      ...(c.targets ?? []).flatMap((t) => (t.frameId === id && t.elementId ? [t.elementId] : [])),
    ])
  return [...new Set(ids)]
}

function prepareWrite(canvasId: string, frameId: string, html: string, priorHtml: string, by: string) {
  const canvas = store.getCanvas(canvasId)
  if (!canvas) return { html, changed: [] as ComponentDef[] }
  const prepared = prepareFrameHtml(canvas, frameId, html, by, priorHtml)
  if (prepared.issues.length) componentIssues.set(frameId, prepared.issues)
  else componentIssues.delete(frameId)
  /* no new revision, so no propagation either: only "Go to main" needs to hear of it */
  for (const def of prepared.moved) broadcastComponent(canvasId, def, resolveActor({ name: by, kind: 'user' }))
  /* faces after the components: an expanded <doop-use> may name a library family */
  return { ...prepared, html: withLibraryFaces(canvasId, keepCommentIds(frameId, prepared.html)) }
}

/** A component's own line in the activity feed. */
export function logComponent(canvasId: string, actor: Actor, line: string) {
  logActivity(canvasId, actor, line)
  touch(canvasId, actor)
}

export function broadcastComponent(canvasId: string, component: ComponentDef, actor: Actor) {
  broadcast(canvasId, { type: 'component', id: component.id, component, actor })
}

/** Write markup that only marks the frame up (ids, library markers):
 *  sign-off stands, no version is filed; viewers get the frame. */
export function annotateFrame(frameId: string, html: string, actor: Actor): Frame | undefined {
  const before = store.getFrame(frameId)
  if (before) noteIds(before)
  const frame = store.updateFrame(frameId, { html }, actor.name, { annotation: true })
  if (frame) broadcast(frame.canvasId, { type: 'frame:updated', frame, actor })
  return frame
}

/** A library started, changed or stopped (server/libraries.ts). */
export function broadcastLibrary(canvasId: string, library: LibraryInfo | null, actor: Actor) {
  broadcast(canvasId, { type: 'library', library, actor })
}

export function broadcastComponentDeleted(canvasId: string, id: string, actor: Actor) {
  broadcast(canvasId, { type: 'component', id, component: null, actor })
}

export interface PropagationReport {
  components: string[]
  frames: { id: string; name: string; approvalLost: boolean }[]
}

/** A main changed: bring every frame using it up to date, and tell the room. Frames
 *  mid-stream catch up when their stream ends, since prepareFrameHtml upgrades instances. */
export function propagateComponents(
  canvasId: string,
  changed: ComponentDef[],
  actor: Actor,
  originFrameId?: string,
): PropagationReport {
  const report: PropagationReport = { components: [], frames: [] }
  const queue = [...changed]
  const seen = new Set<string>()
  const touched = new Map<string, PropagationReport['frames'][number]>()
  for (let def = queue.shift(); def; def = queue.shift()) {
    if (seen.has(def.id)) continue
    seen.add(def.id)
    report.components.push(def.name)
    broadcast(canvasId, { type: 'component', id: def.id, component: def, actor })
    const canvas = store.getCanvas(canvasId)
    if (!canvas) break
    for (const frame of [...canvas.frames]) {
      if (frame.id === originFrameId && !seen.has(`origin:${frame.id}`)) {
        seen.add(`origin:${frame.id}`)
        continue
      }
      /* a one-shot reveal is only playback of what is already stored, so it updates like any frame */
      if (streams.has(frame.id) || !referencesComponent(frame.html, def.id)) continue
      const prepared = prepareFrameHtml(canvas, frame.id, frame.html, actor.name, frame.html)
      queue.push(...prepared.changed)
      /* the ordinary write's font pass too: a main that took up a library family
         brings its face along to every frame it reaches */
      const html = withLibraryFaces(canvasId, keepCommentIds(frame.id, prepared.html))
      if (html === frame.html) continue
      const prior = priorState(frame)
      const wasApproved = frame.approval?.status === 'ready_for_dev'
      const updated = store.updateFrame(frame.id, { html }, actor.name)
      if (!updated) continue
      noteHtmlChange(prior, actor, { tweak: true, derived: true })
      broadcast(canvasId, { type: 'frame:updated', frame: updated, actor })
      touched.set(frame.id, {
        id: frame.id,
        name: frame.name,
        approvalLost: wasApproved || !!touched.get(frame.id)?.approvalLost,
      })
    }
  }
  report.frames = [...touched.values()]
  if (report.frames.length) {
    const lost = report.frames.filter((frame) => frame.approvalLost).length
    const count = report.frames.length
    logActivity(
      canvasId,
      actor,
      `updated ${report.components.map((name) => `“${name}”`).join(', ')} in ${count} frame${count === 1 ? '' : 's'}${
        lost ? `; ${lost} approved frame${lost === 1 ? '' : 's'} now need${lost === 1 ? 's' : ''} review` : ''
      }`,
    )
    touch(canvasId, actor)
  }
  return report
}

/** A finished document with the @font-face rules for the canvas's library
 *  fonts it uses (shared/fonts.ts) and the stylesheet link for the hosted
 *  fonts it names (shared/webFonts.ts), so naming a family is all it takes. */
function withLibraryFaces(canvasId: string, html: string): string {
  const canvas = store.getCanvas(canvasId)
  if (!canvas) return html
  const library = fontsForCanvas(canvas)
  /* tokens first: a family named only through a font token is then in the
     document for the font scan to find */
  const withTokens = withTokenBlock(html, canvas.tokens ?? [], canvas.tokenThemes ?? [])
  return withWebFontLinks(withFontFaces(withTokens, library), library)
}

export function appendFrameHtml(
  frameId: string,
  chunk: string,
  by: Actor,
  opts: { start?: boolean; done?: boolean } = {},
): Frame | undefined {
  const before = store.getFrame(frameId)
  if (!before) return undefined
  const actor = underClaim(before.canvasId, by)

  const starting = opts.start || !streams.has(frameId)
  /* an agent that escapes its opening chunk escapes the whole stream, so latch
     the verdict there: a chunk mid-design can hold a legitimate `&lt;` (a code
     sample) and must never be sniffed on its own */
  const escaped = starting ? looksEscapedHtml(chunk) : (streams.get(frameId)?.escaped ?? false)
  const piece = escaped ? decodeEscapedHtml(chunk) : chunk
  const canvas = store.getCanvas(before.canvasId)
  const expanded = canvas ? prepareChunk(canvas, piece, opts.start ? '' : before.html) : piece
  /* the last chunk settles the whole document: a <doop-use> split across
     chunks, the component stylesheets, a main written in the stream, the
     faces of the library fonts it names */
  const joined = opts.start ? expanded : before.html + expanded
  const prepared = opts.done
    ? prepareWrite(before.canvasId, frameId, joined, before.html, actor.name)
    : { html: joined, changed: [] as ComponentDef[] }
  const finished = lastFinished(before)
  const prior = priorState(before)
  quietStreams.delete(frameId)
  /* piece by piece, so whatever cuts the drawing off finds its sliders signed */
  const stage = opts.done ? 'whole' : 'piece'
  const html = guarded(prepared.html, { before: { html: before.html, finished }, actor, frame: before, stage })
  const frame = store.updateFrame(frameId, { html }, actor.name)!
  /* the opening chunk replaces the design; every later one extends this burst */
  noteHtmlChange(prior, actor, { tweak: !starting })

  if (starting) {
    /* whatever ends the drawing, its things can be known again */
    if (!opts.done) rememberThings(finished, commentedIds(before))
    finishReveal(frameId) /* a live stream overrides any one-shot playback in flight */
    streams.set(frameId, { actor, escaped, lastActivity: Date.now(), finished })
    broadcast(frame.canvasId, { type: 'frame:streaming', frameId, active: true, actor })
    logActivity(frame.canvasId, actor, `is designing “${frame.name}” live…`, frameId)
    autoTask(frame.canvasId, actor, `Designing “${frame.name}”`, frameId)
  }
  const s = streams.get(frameId)!
  s.lastActivity = Date.now()
  s.escaped = escaped

  if (opts.done) tellSliders(frame, finished, actor)
  /* the chunk renders the moment it arrives — viewers see the agent's real progress */
  broadcast(frame.canvasId, {
    type: 'frame:updated',
    frame: opts.done ? frame : { ...frame, html: healPartialHtml(frame.html) },
    actor,
  })
  if (opts.done) {
    noteDrawing(frame, finished, actor)
    finishStream(frameId, true)
    if (prepared.changed.length) propagateComponents(frame.canvasId, prepared.changed, actor, frameId)
    emitCanvasEvent(frame.canvasId, { type: 'frame.updated', frame, actor })
  }

  touch(frame.canvasId, actor, frameId)
  return frame
}

/* ------------------------------------------------------------------ */

export function setCanvasPages(canvasId: string, pages: import('../shared/types.ts').CanvasPageInfo[], actor: Actor) {
  const saved = store.setPages(canvasId, pages)
  const next = saved?.pages ?? pages
  broadcast(canvasId, { type: 'canvas:pages', pages: next, actor })
  for (const guide of saved?.dropped ?? []) broadcast(canvasId, { type: 'guide', id: guide.id, guide: null, actor })
  /* a page that went away takes its timeline: peers drop it too */
  for (const comp of saved?.droppedCompositions ?? []) {
    broadcast(canvasId, { type: 'composition', pageId: comp.pageId, composition: null, actor })
  }
  return next
}

/* ---- Motion Studio: a page's timeline (shared/motion.ts) ---- */

/**
 * Create or replace a page's composition (validated upstream). Revision is
 * stamped here: a fresh timeline is 1, a replace bumps. Peers get the full
 * document — multiplayer timeline edits land like page list changes.
 */
export function setComposition(canvasId: string, body: CompositionBody, pageId: string, actor: Actor): Composition {
  const existing = store.getComposition(canvasId, pageId)
  const comp: Composition = {
    ...(existing ?? newComposition({ canvasId, pageId, body, updatedBy: actor.name, now: Date.now() })),
    duration: body.duration,
    fps: body.fps,
    width: body.width,
    height: body.height,
    posterTime: body.posterTime,
    tracks: body.tracks,
    direction: body.direction,
    motionBlur: body.motionBlur,
    revision: (existing?.revision ?? 0) + 1,
    updatedAt: Date.now(),
    updatedBy: actor.name,
  }
  if (comp.posterTime === undefined) delete comp.posterTime
  if (comp.direction === undefined) delete comp.direction
  if (comp.motionBlur === undefined) delete comp.motionBlur
  const saved = store.setComposition(canvasId, comp, { name: actor.name, kind: actor.kind, runId: actor.runId })
  broadcast(canvasId, { type: 'composition', pageId, composition: saved, actor })
  touch(canvasId, actor)
  return saved
}

/** Apply patch ops to a page's composition, atomically: one bad op fails the
 *  whole batch. Peers get the resulting document. */
export function patchComposition(
  canvasId: string,
  pageId: string,
  ops: readonly CompositionOp[],
  actor: Actor,
): { ok: true; composition: Composition } | { ok: false; error: string } {
  const existing = store.getComposition(canvasId, pageId)
  if (!existing) return { ok: false, error: 'the page has no composition — create one first' }
  const applied = applyCompositionOps(existing, ops)
  if (!applied.ok) return { ok: false, error: applied.error }
  const comp: Composition = {
    ...applied.value,
    revision: existing.revision + 1,
    updatedAt: Date.now(),
    updatedBy: actor.name,
  }
  const saved = store.setComposition(canvasId, comp, { name: actor.name, kind: actor.kind, runId: actor.runId })
  broadcast(canvasId, { type: 'composition', pageId, composition: saved, actor })
  touch(canvasId, actor)
  return { ok: true, composition: saved }
}

/** Remove a page's timeline; peers get `composition: null`. */
export function deleteComposition(canvasId: string, pageId: string, actor: Actor): boolean {
  const removed = store.deleteComposition(canvasId, pageId)
  if (!removed) return false
  broadcast(canvasId, { type: 'composition', pageId, composition: null, actor })
  touch(canvasId, actor)
  return true
}

/** Add one page at the end of the canvas, named `name`, with a fresh id; peers
 *  get the page list. Returns the new page and the whole list. */
export function createCanvasPage(canvasId: string, name: string, actor: Actor) {
  const canvas = store.canvases.get(canvasId)
  if (!canvas) return undefined
  const pages = canvasPages(canvas)
  if (pages.length >= maxPages(canvas)) throw new PageLimitError(maxPages(canvas))
  const page = { id: nanoid(10), name }
  return { page, pages: setCanvasPages(canvasId, [...pages, page], actor) }
}

/** Point a page's prototype flow at a frame (or clear it); peers get the page list. */
export function setFlowStart(canvasId: string, pageId: string, frameId: string | null, actor: Actor) {
  const pages = store.setFlowStart(canvasId, pageId, frameId)
  if (pages) broadcast(canvasId, { type: 'canvas:pages', pages, actor })
  return pages
}

/** Paint a page's canvas a colour of its own (or clear it); peers get the page list. */
export function setPageBackground(canvasId: string, pageId: string, background: string | null, actor: Actor) {
  const pages = store.setPageBackground(canvasId, pageId, background)
  if (pages) broadcast(canvasId, { type: 'canvas:pages', pages, actor })
  return pages
}

/** Add or move a ruler guide; peers see it at once. Guides are view
 *  furniture, not design content, so the canvas stays as recently edited
 *  as it was and no activity is logged. */
export function setGuide(canvasId: string, guide: CanvasGuide, actor: Actor) {
  const saved = store.setGuide(canvasId, guide)
  if (saved) broadcast(canvasId, { type: 'guide', id: saved.id, guide: saved, actor })
  return saved
}

export function deleteGuide(canvasId: string, guideId: string, actor: Actor) {
  if (store.deleteGuide(canvasId, guideId)) broadcast(canvasId, { type: 'guide', id: guideId, guide: null, actor })
}

/** Copy a page with its frames; peers get the page list and each new frame. */
export async function duplicatePage(canvasId: string, pageId: string, actor: Actor) {
  const copy = await store.duplicatePage(canvasId, pageId, actor.name)
  if (!copy) return undefined
  broadcast(canvasId, { type: 'canvas:pages', pages: copy.pages, actor })
  for (const guide of copy.guides) broadcast(canvasId, { type: 'guide', id: guide.id, guide, actor })
  for (const frame of copy.frames) {
    broadcast(canvasId, { type: 'frame:created', frame, actor })
    emitCanvasEvent(canvasId, { type: 'frame.created', frame, actor })
  }
  logActivity(canvasId, actor, `duplicated page “${copy.source.name}” as “${copy.page.name}”`)
  touch(canvasId, actor)
  return copy
}

export function createFrame(
  canvasId: string,
  input: {
    name: string
    pageId?: string
    x?: number
    y?: number
    width?: number
    height?: number
    html?: string
    demo?: boolean
    hidden?: boolean
    locked?: boolean
    z?: number
    rotation?: number
  },
  by: Actor,
  /** `reveal: false` shows an agent's frame at once: a placed image is not a
   *  design to watch being written, and is no task on the board. `id` is the
   *  one a frame brought back had (recreateFrame, bringBackFrame): its comments
   *  come back with it. `copyOf` is the HTML this one is a copy of: who left or
   *  set its sliders stays as it was there. */
  { reveal = true, id, copyOf = '' }: { reveal?: boolean; id?: string; copyOf?: string } = {},
): Frame | undefined {
  const actor = underClaim(canvasId, by)
  if (input.html !== undefined) {
    /* no id yet: a main marker arriving in a new frame is a copy of that main */
    const prepared = prepareWrite(canvasId, '', repairEscapedHtml(input.html), '', actor.name)
    /* a copy asks nothing, nor does an older version; a frame that ⌘Z brings back is asked what it was */
    const givenBack = id && !copyOf ? readSliders(prepared.html).sliders.map(({ variable }) => variable) : undefined
    input = { ...input, html: guarded(prepared.html, { before: { html: '', finished: copyOf }, actor, givenBack }) }
  }
  const frame = store.createFrame(canvasId, input, actor.name, id)
  if (!frame) return undefined
  const createIssues = takeComponentIssues('')
  if (createIssues.length) componentIssues.set(frame.id, createIssues)
  noteDrawing(frame, copyOf, actor)
  bursts.set(frame.id, { actor, lastAt: frame.createdAt })
  agentSteps.noteDesigned(canvasId, frame.id)
  runFrames.noteCreated(actor.runId, frame)
  const comment = commentOfWrite(canvasId, actor)
  if (comment) runFrames.keepBefore(comment.id, frame, { created: true })
  if (reveal && actor.kind === 'agent' && frame.html.length > 0) {
    /* agent one-shot creation still plays back as a reveal */
    broadcast(canvasId, { type: 'frame:created', frame: { ...frame, html: '' }, actor })
    startReveal(frame, actor, 0)
    autoTask(canvasId, actor, `Designing “${frame.name}”`, frame.id, true)
  } else {
    broadcast(canvasId, { type: 'frame:created', frame, actor })
  }
  if (id) bringCommentsBack(frame)
  logActivity(canvasId, actor, `created frame “${frame.name}”`, frame.id)
  touch(canvasId, actor, frame.id)
  emitCanvasEvent(canvasId, { type: 'frame.created', frame, actor })
  return frame
}

/** `replace` marks a deliberate whole-document write (set_frame_html): it
 *  always opens a history burst, even when the new document keeps most of
 *  the old one's wrapper — only the reveal-or-morph choice stays similarity
 *  based. Without it a write is judged by how much it changed. */
export function updateFrame(
  frameId: string,
  patch: Partial<
    Pick<Frame, 'name' | 'pageId' | 'x' | 'y' | 'width' | 'height' | 'html' | 'hidden' | 'locked' | 'z' | 'rotation'>
  >,
  by: Actor,
  opts: {
    replace?: boolean
    givenBack?: readonly string[]
    /** a person puts here what the agent had given for this comment: the change is the agent's, and
     *  it is not at work */
    chosenFor?: ElementComment
  } = {},
): Frame | undefined {
  const before = store.getFrame(frameId)
  if (!before) return undefined
  const { chosenFor } = opts
  const actor = chosenFor ? by : underClaim(before.canvasId, by)
  let changedComponents: ComponentDef[] = []
  const finished = lastFinished(before)
  if (patch.html !== undefined) {
    const prepared = prepareWrite(before.canvasId, frameId, repairEscapedHtml(patch.html), before.html, actor.name)
    const now = { html: before.html, finished }
    const html = guarded(prepared.html, { before: now, actor, frame: before, givenBack: opts.givenBack })
    if (Object.keys(patch).length === 1 && !streams.has(frameId)) {
      /* all that was new was held back */
      const isHeld = html === before.html && prepared.html !== before.html && actor.kind === 'agent'
      if (isHeld || differByQuestionsAlone(html, before.html)) return askQuietly(before, html, actor)
    }
    if (actor.kind !== 'agent') noteAnswers(before, html, actor)
    patch = { ...patch, html }
    changedComponents = prepared.changed
  }
  const prevName = before.name
  const prevPageId = before.pageId
  const prevHtml = before.html
  const prevHidden = !!before.hidden
  const prevLocked = !!before.locked
  const prior = priorState(before)
  saveTurns(before, patch)
  const frame = store.updateFrame(frameId, patch, actor.name)
  if (!frame) return undefined

  const htmlChanged = patch.html !== undefined && patch.html !== prevHtml
  if (patch.html !== undefined) {
    noteDrawing(frame, finished, actor)
    tellSliders(frame, finished, actor)
    quietStreams.delete(frameId)
  }
  const { prefix, shared } = htmlChanged ? sharedSpan(prevHtml, frame.html) : { prefix: 0, shared: 0 }
  /* mostly-unchanged replace (small tweak): the client morphs the live DOM
     in place, so a reveal would only add churn — and the design history
     files one version per burst of tweaks, not one per keystroke */
  const smallTweak = htmlChanged && shared >= frame.html.length * 0.5 && shared >= prevHtml.length * 0.5
  const resized = prior.width !== frame.width || prior.height !== frame.height
  if (!htmlChanged && !resized) keepDrawings(frame, prior.updatedAt)
  else noteIds(prior)
  if (htmlChanged) noteHtmlChange(prior, actor, { tweak: smallTweak && !opts.replace, chosenFor })
  else if (resized) {
    if (resizeTakesOver(frame, actor)) noteHtmlChange(prior, actor, { tweak: false })
    agentSteps.noteDesigned(frame.canvasId, frameId)
  }
  if (htmlChanged && actor.kind === 'agent' && !chosenFor) {
    finishStream(frameId, false) /* a full replace ends an open append stream */
    const openReveal = reveals.get(frameId)
    if (openReveal) {
      /* new content mid-playback: rewind to the divergence and re-arm the deadline */
      openReveal.actor = actor
      openReveal.shown = Math.min(openReveal.shown, prefix)
      openReveal.deadline = Date.now() + revealDuration(frame.html.length - openReveal.shown)
      trackTaskFrame(frame.canvasId, actor, frameId)
    } else if (smallTweak) {
      broadcast(frame.canvasId, { type: 'frame:updated', frame, actor })
      logActivity(frame.canvasId, actor, `tweaked the design of “${frame.name}”`, frame.id)
      autoTask(frame.canvasId, actor, `Tweaking “${frame.name}”`, frameId)
    } else {
      startReveal(frame, actor, prefix)
      logActivity(frame.canvasId, actor, `updated the design of “${frame.name}”`, frame.id)
      autoTask(frame.canvasId, actor, `Redesigning “${frame.name}”`, frameId)
    }
  } else {
    if (htmlChanged) {
      /* a human takes over: cancel any live stream or playback */
      finishStream(frameId, false)
      finishReveal(frameId)
    }
    broadcast(frame.canvasId, { type: 'frame:updated', frame, actor })
    if (htmlChanged) {
      logActivity(frame.canvasId, actor, `updated the design of “${frame.name}”`, frame.id)
    } else if (patch.name !== undefined && patch.name !== prevName) {
      logActivity(frame.canvasId, actor, `renamed “${prevName}” to “${frame.name}”`, frame.id)
    } else if (patch.hidden !== undefined && !!patch.hidden !== prevHidden) {
      logActivity(frame.canvasId, actor, `${frame.hidden ? 'hid' : 'showed'} frame “${frame.name}”`, frame.id)
    }
  }
  /* a lock change is its own line, whatever else the same update carried */
  if (patch.locked !== undefined && !!patch.locked !== prevLocked) {
    logActivity(frame.canvasId, actor, `${frame.locked ? 'locked' : 'unlocked'} “${frame.name}”`, frame.id)
  }

  if (changedComponents.length) propagateComponents(frame.canvasId, changedComponents, actor, frameId)
  /* outbound hooks hear design, name, size and page changes; a drag or a restack is not one */
  const reshaped = (patch.name !== undefined && patch.name !== prevName) || resized || prevPageId !== frame.pageId
  if (htmlChanged || reshaped) emitCanvasEvent(frame.canvasId, { type: 'frame.updated', frame, actor })
  if (!chosenFor) touch(frame.canvasId, actor, frame.id)
  return frame
}

/** Only a question came or went: nobody changed the drawing. No version, no line in the activity, no webhook, an
 *  approved frame stays approved, and "changed by" stays who it was. The room gets the frame. */
function askQuietly(before: Frame, html: string, actor: Actor): Frame {
  touch(before.canvasId, actor, before.id)
  if (html === before.html) return before
  noteIds(before)
  const frame = store.updateFrame(before.id, { html }, actor.name, { annotation: true, quiet: true })!
  /* the end of a playback sends the whole frame */
  if (!reveals.has(frame.id)) broadcast(frame.canvasId, { type: 'frame:updated', frame, actor })
  return frame
}

/** A person's save that ends a question by another value, for whoever answers it a moment later. */
function noteAnswers(before: Frame, html: string, { name }: Actor) {
  const asked = readSliders(before.html).sliders.filter((slider) => slider.ask)
  if (!asked.length) return
  const now = readSliders(html).sliders
  for (const { variable, ask } of asked) {
    const slider = now.find((one) => one.variable === variable)
    if (!slider || slider.ask) continue
    const isMoved = !slider.setBy && isSameValue(slider, slider.text, ask!.text)
    noteAnswer(before.id, variable, ask!.at, { how: isMoved ? 'moved' : 'changed', name, shown: shownValue(slider) })
  }
}

export type AnsweredSlider = { frame: Frame } | { refusal: 'locked' | 'drawn' | 'over' }

/** A person answers what an agent asks about a slider: the agent's value goes in and is the agent's, or the
 *  person's stays. `asked` names the question: an answer to an older one changes nothing. */
export function answerSlider(
  frame: Frame,
  { variable, asked, move }: { variable: string; asked: number; move: boolean },
  actor: Actor,
): AnsweredSlider {
  const slider = readSliders(frame.html).sliders.find((one) => one.variable === variable)
  const ask = slider?.ask
  if (streams.has(frame.id)) return { refusal: 'drawn' }
  if (!ask || ask.at !== asked) return { refusal: 'over' }
  if (frame.locked) return { refusal: 'locked' }
  const html = move
    ? writeSlider(frame.html, variable, ask.text, { left: ask.text, by: ask.by, setBy: null, ask: null, refused: null })
    : writeSlider(frame.html, variable, slider.text, { ask: null, refused: ask.text })
  const answered = html === null ? undefined : updateFrame(frame.id, { html }, actor, { givenBack: [variable] })
  if (!answered) return { refusal: 'over' }
  const shown = shownValue(slider, move ? ask.text : slider.text)
  noteAnswer(frame.id, variable, asked, { how: move ? 'moved' : 'kept', name: actor.name, shown })
  return { frame: answered }
}

/** Several frames' places in the stack at once (the Layers panel renumbering
 *  a page, or undoing that): every frame is checked before any is written,
 *  so the order changes whole or not at all. Undefined when a frame is
 *  gone or on another canvas. Not a design edit: no activity line. */
export function restackFrames(canvasId: string, writes: StackWrite[], actor: Actor): Frame[] | undefined {
  if (writes.some((w) => store.getFrame(w.id)?.canvasId !== canvasId)) return undefined
  const frames = writes.map((w) => {
    const before = store.getFrame(w.id)!.updatedAt
    const frame = store.updateFrame(w.id, { z: w.z }, actor.name)!
    keepDrawings(frame, before)
    return frame
  })
  for (const frame of frames) broadcast(canvasId, { type: 'frame:updated', frame, actor })
  touch(canvasId, actor, frames[0]?.id)
  return frames
}

/** The statuses a frame's canvas offers: its workspace's, or the defaults. */
export function frameStatusesFor(canvasId: string): FrameStatus[] {
  return frameStatusesOf(store.getCanvas(canvasId)?.workspaceId)
}

/** A frame's status as agents read it (shared/frameStatuses.ts statusView),
 *  against its canvas's statuses; the defaults for a frame not on a canvas. */
export function frameStatusView(frame: { canvasId?: string; approval?: Frame['approval'] }): FrameStatusView {
  return statusView(frame.approval, frame.canvasId ? frameStatusesFor(frame.canvasId) : DEFAULT_FRAME_STATUSES)
}

/** A workspace changed its frame statuses: every canvas of it hears the list. */
export function broadcastFrameStatuses(workspaceId: string, canvasIds: Iterable<string>) {
  const statuses = frameStatusesOf(workspaceId)
  for (const canvasId of canvasIds) {
    if (store.getCanvas(canvasId)?.workspaceId === workspaceId)
      broadcast(canvasId, { type: 'frame-statuses', statuses })
  }
}

/** Who moves a frame to a status: the person, and the agent that does it
 *  for them when one does. */
export interface StatusBy {
  user: { id: string; name: string }
  agent?: Actor
}

/** Set a frame's status (shared/frameStatuses.ts). A status is a human call,
 *  separate from ordinary frame editing; entering a signed-off category
 *  (approved, done) is a sign-off of the version the person saw. An agent may
 *  set it for the person it works for: the status stays theirs (`approvedBy`),
 *  with the agent recorded as `approvedVia` and as the actor of the broadcast
 *  and activity line. The first draft status clears the record. */
export function setFrameStatus(frameId: string, status: FrameStatus, { user, agent }: StatusBy): Frame | undefined {
  const current = store.getFrame(frameId)
  if (!current) return undefined
  const statuses = frameStatusesFor(current.canvasId)
  const before = frameStatusOf(current.approval, statuses)
  if (before.id === status.id && !isReopened(current.approval)) return current
  const actor = agent ?? resolveActor({ name: user.name, kind: 'user' })
  const approval = statusRecord(status, statuses, {
    user,
    agentName: agent?.name,
    at: Math.max(Date.now(), current.updatedAt + 1),
    frameUpdatedAt: current.updatedAt,
  })
  const drawnOn = current.updatedAt
  const frame = store.updateFrame(frameId, { approval }, actor.name)!
  keepDrawings(frame, drawnOn)
  broadcast(frame.canvasId, { type: 'frame:updated', frame, actor })
  logActivity(
    frame.canvasId,
    actor,
    `moved “${frame.name}” to ${status.name}${agent ? ` for ${user.name}` : ''}`,
    frameId,
  )
  return frame
}

/** Sign a frame off (the workspace's first approved status) or move it back to
 *  its first draft status: the pre-statuses toggle. */
export function setFrameApproval(
  frameId: string,
  ready: boolean,
  user: { id: string; name: string },
  agent?: Actor,
): Frame | undefined {
  const current = store.getFrame(frameId)
  if (!current) return undefined
  if (ready && isApproved(current.approval)) return current
  const status = findFrameStatus(frameStatusesFor(current.canvasId), ready ? 'approved' : 'draft')!
  return setFrameStatus(frameId, status, { user, agent })
}

/** An agent's status request (MCP set_frame_approval): `status` names one the
 *  way findFrameStatus reads it (a name, an id, a category, or the legacy
 *  ready_for_dev / draft). */
export function agentSetFrameStatus(
  frameId: string,
  status: string,
  user: { id: string; name: string },
  agent: Actor,
): { ok: true; frame: Frame; status: FrameStatus } | { ok: false; error: string } {
  const current = store.getFrame(frameId)
  if (!current) return { ok: false, error: `no frame with id ${frameId}` }
  const statuses = frameStatusesFor(current.canvasId)
  const target = findFrameStatus(statuses, status)
  if (!target)
    return {
      ok: false,
      error: `no frame status “${status}” on this canvas; its statuses are ${statuses.map((s) => `“${s.name}” (${s.category})`).join(', ')}`,
    }
  if (isSignOff(target.category) && isFrameStreaming(frameId))
    return { ok: false, error: 'the design is still streaming — wait for it to finish before signing it off' }
  const frame = setFrameStatus(frameId, target, { user, agent })
  return frame ? { ok: true, frame, status: target } : { ok: false, error: `no frame with id ${frameId}` }
}

/** Record a lint pass and tell the room — a small dedicated message rather
 *  than frame:updated, since the design itself never moved. No activity
 *  line: lint is bookkeeping, not design work. */
export function setFrameLint(frameId: string, lint: Frame['lint'], actor: Actor): Frame | undefined {
  const frame = store.setFrameLint(frameId, lint)
  if (frame && lint) broadcast(frame.canvasId, { type: 'frame:lint', frameId, lint, actor })
  return frame
}

/** Record a frame-checks pass and tell the room (`frame:checks`), the same
 *  bookkeeping path as setFrameLint. */
export function setFrameChecks(frameId: string, checks: Frame['checks'], actor: Actor): Frame | undefined {
  const frame = store.setFrameChecks(frameId, checks)
  if (frame?.checks) broadcast(frame.canvasId, { type: 'frame:checks', frameId, checks: frame.checks, actor })
  return frame
}

export function isFrameStreaming(frameId: string): boolean {
  return streams.has(frameId) || reveals.has(frameId)
}

/** Whether any frame on the canvas has a stream or playback open, which
 *  keeps the canvas's frame HTML in memory (store.evictIdle). */
export function isCanvasStreaming(canvasId: string): boolean {
  for (const frameId of [...streams.keys(), ...reveals.keys()]) {
    if (store.getFrame(frameId)?.canvasId === canvasId) return true
  }
  return false
}

/** `keepHistory` is a revert's removal: the frame's versions stay, and the
 *  caller records the decision (removeCreatedFrame). */
export function deleteFrame(
  frameId: string,
  by: Actor,
  { keepHistory = false }: { keepHistory?: boolean } = {},
): Frame | undefined {
  /* close any live stream or playback while the frame still exists,
     so their auto “Designing…” tasks end with it */
  finishStream(frameId, false)
  finishReveal(frameId)
  const frame = store.deleteFrame(frameId, { keepHistory })
  if (!frame) return undefined
  rememberDrawnDesign(frame)
  giveBackWaitingTasks(commentsOfFrame(frame))
  const actor = underClaim(frame.canvasId, by)
  leaveDeletedFrame(commentsOfFrame(frame))
  unsavedStamps.delete(frameId)
  bursts.delete(frameId)
  componentIssues.delete(frameId)
  pendingRenames.delete(frameId)
  quietStreams.delete(frameId)
  newDrawings.delete(frameId)
  thumbs.purge(frameId)
  broadcast(frame.canvasId, { type: 'frame:deleted', frameId, actor })
  releaseMains(frame.canvasId, frameId, actor)
  logActivity(frame.canvasId, actor, `deleted frame “${frame.name}”`, frame.id)
  touch(frame.canvasId, actor, null)
  if (!keepHistory) void runLifecycle.frameDeleted(frame, actor.name)
  return frame
}

/** Remove a canvas with everything attached to it; viewers are told to leave. */
export function deleteCanvas(canvasId: string): boolean {
  const c = store.deleteCanvas(canvasId)
  if (!c) return false
  for (const f of c.frames) {
    thumbs.purge(f.id)
    bursts.delete(f.id)
  }
  broadcast(canvasId, { type: 'canvas:deleted' })
  dropRenderJobs(canvasId)
  taskLog.delete(canvasId)
  feedbackLog.delete(canvasId)
  for (const { id } of allComments(canvasId)) {
    forgetLife(id)
    runFrames.forgetBefores(id)
  }
  commentLog.delete(canvasId)
  unsentLog.delete(canvasId)
  agentSteps.forgetCanvas(canvasId)
  lastMoment.delete(canvasId)
  reviewLog.delete(canvasId)
  activityLog.delete(canvasId)
  decisionLog.delete(canvasId)
  proposalLog.delete(canvasId)
  return true
}

/** "Set as thumbnail": the frame Home and search preview the canvas by, or
 *  null to go back to the default (its most recently edited frame). Undefined
 *  when the canvas or the frame on it is gone. */
export function setCanvasThumbnail(canvasId: string, frameId: string | null, actor: Actor) {
  const canvas = store.setThumbnail(canvasId, frameId)
  if (!canvas) return undefined
  broadcast(canvasId, { type: 'canvas:thumbnail', frameId, actor })
  const frame = frameId ? store.getFrame(frameId) : undefined
  logActivity(
    canvasId,
    actor,
    frame ? `set “${frame.name}” as the canvas thumbnail` : 'reset the canvas thumbnail',
    frame?.id,
  )
  return canvas
}

export function renameCanvas(canvasId: string, name: string, actor: Actor) {
  /* the same name changes nothing, so nobody is told it did */
  const current = store.getCanvas(canvasId)
  if (current?.name === name) return current
  const canvas = store.renameCanvas(canvasId, name)
  if (!canvas) return undefined
  broadcast(canvasId, { type: 'canvas:renamed', name, actor })
  logActivity(canvasId, actor, `renamed the canvas to “${name}”`)
  return canvas
}

/* ------------------------------------------------------------------ */
/* Design guidelines: named markdown docs on a canvas (brand rules,    */
/* style recipes). Written mostly for agents; humans read/edit them    */
/* in the Guidelines panel.                                            */
/* ------------------------------------------------------------------ */

export const MAX_GUIDELINE_CHARS = 24_000
export const MAX_GUIDELINE_DOCS = 20
export const GUIDELINE_NAME_RE = /^[a-z0-9][a-z0-9-]{0,63}$/
export const MAX_GUIDELINE_TITLE_CHARS = 80

/** Display name of a design guide: the pretty title, else the prettified slug. */
export function guidelineTitle(doc: Pick<GuidelineDoc, 'name' | 'title'>): string {
  return doc.title ?? doc.name.replace(/-/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase())
}

/** First heading or non-empty line — the one-liner shown before an agent
 *  decides whether to fetch the full doc. */
export function guidelineSummary(doc: GuidelineDoc): string {
  for (const raw of doc.markdown.split('\n')) {
    const line = raw.replace(/^#+\s*/, '').trim()
    if (line) return line.length > 120 ? line.slice(0, 117) + '…' : line
  }
  return ''
}

/** Upsert (or, with empty markdown, delete) a design doc. Returns the doc,
 *  null for a deletion, undefined when the canvas is missing; throws on
 *  invalid input with a message meant for the caller's error channel. */
export function setGuideline(
  canvasId: string,
  name: string,
  markdown: string,
  actor: Actor,
  pos?: { x: number; y: number },
  title?: string,
): GuidelineDoc | null | undefined {
  const slug = name.trim().toLowerCase()
  if (!GUIDELINE_NAME_RE.test(slug))
    throw new Error(`invalid doc name “${name}” — use a lowercase slug like "feature-image" (a-z, 0-9, hyphens)`)
  const clean = markdown.replace(/\r\n/g, '\n').trim()
  if (clean.length > MAX_GUIDELINE_CHARS)
    throw new Error(`doc is ${clean.length} chars — the limit is ${MAX_GUIDELINE_CHARS}`)
  const cleanTitle =
    title === undefined ? undefined : title.replace(/\s+/g, ' ').trim().slice(0, MAX_GUIDELINE_TITLE_CHARS)

  if (!clean) {
    const existing = store.getGuidelines(canvasId).find((d) => d.name === slug)
    if (!store.deleteGuideline(canvasId, slug)) return store.getCanvas(canvasId) ? null : undefined
    persist.saveGuidelineVersion(canvasId, slug, '', actor.name, Date.now())
    broadcast(canvasId, { type: 'guidelines', name: slug, doc: null, actor })
    logActivity(canvasId, actor, `deleted the design guide “${existing ? guidelineTitle(existing) : slug}”`)
    touch(canvasId, actor)
    return null
  }

  const existing = store.getGuidelines(canvasId)
  if (!existing.some((d) => d.name === slug) && existing.length >= MAX_GUIDELINE_DOCS)
    throw new Error(`this canvas already has ${MAX_GUIDELINE_DOCS} design guides — delete one first`)
  const doc = store.setGuideline(canvasId, slug, clean, actor.name, pos, cleanTitle)
  if (!doc) return undefined
  persist.saveGuidelineVersion(canvasId, slug, clean, actor.name, doc.updatedAt)
  broadcast(canvasId, { type: 'guidelines', name: slug, doc, actor })
  logActivity(canvasId, actor, `updated the design guide “${guidelineTitle(doc)}”`)
  touch(canvasId, actor)
  return doc
}

/** Patch design-guide metadata (card position, display title) without touching
 *  the content: no version snapshot, position changes make no activity noise. */
export function patchGuideline(
  canvasId: string,
  name: string,
  patch: { x?: number; y?: number; title?: string },
  actor: Actor,
): boolean {
  const clean: { x?: number; y?: number; title?: string } = {}
  if (patch.x !== undefined || patch.y !== undefined) {
    if (!Number.isFinite(patch.x) || !Number.isFinite(patch.y)) return false
    clean.x = patch.x
    clean.y = patch.y
  }
  if (patch.title !== undefined)
    clean.title = patch.title.replace(/\s+/g, ' ').trim().slice(0, MAX_GUIDELINE_TITLE_CHARS)
  if (Object.keys(clean).length === 0) return false
  const doc = store.patchGuideline(canvasId, name.trim().toLowerCase(), clean)
  if (!doc) return false
  broadcast(canvasId, { type: 'guidelines', name: doc.name, doc, actor })
  if (clean.title !== undefined) logActivity(canvasId, actor, `renamed a design guide to “${guidelineTitle(doc)}”`)
  return true
}

/* ------------------------------------------------------------------ */
/* Canvas skills (shared/skills.ts): named know-how agents load on     */
/* demand. Same write gate as guidelines: they become instructions.    */
/* ------------------------------------------------------------------ */

/** Upsert a skill, or delete it with an empty body. Returns the skill, null
 *  for a deletion, undefined when the canvas is missing; throws with a
 *  message meant for the caller on invalid input. */
export function setSkill(
  canvasId: string,
  input: { name: string; description?: string; markdown: string },
  actor: Actor,
): CanvasSkill | null | undefined {
  const name = skillSlug(input.name)
  if (!SKILL_NAME_RE.test(name))
    throw new Error(`invalid skill name “${input.name}” — use a lowercase slug like "pricing-page"`)
  const markdown = input.markdown.replace(/\r\n/g, '\n').trim()
  const existing = store.getSkills(canvasId).find((s) => s.name === name)
  if (!markdown) {
    if (!store.deleteSkill(canvasId, name)) return store.getCanvas(canvasId) ? null : undefined
    broadcast(canvasId, { type: 'skill', name, skill: null, actor })
    logActivity(canvasId, actor, `deleted the skill /${name}`)
    touch(canvasId, actor)
    return null
  }
  if (markdown.length > MAX_SKILL_CHARS)
    throw new Error(`skill is ${markdown.length} chars — the limit is ${MAX_SKILL_CHARS}`)
  const description = (input.description ?? existing?.description ?? '').replace(/\s+/g, ' ').trim()
  if (!description) throw new Error('a skill needs a description: one line saying when to use it')
  if (description.length > MAX_SKILL_DESCRIPTION_CHARS)
    throw new Error(`the description is ${description.length} chars — the limit is ${MAX_SKILL_DESCRIPTION_CHARS}`)
  if (!existing && store.getSkills(canvasId).length >= MAX_SKILLS)
    throw new Error(`this canvas already has ${MAX_SKILLS} skills — delete one first`)
  const skill = store.setSkill(canvasId, { name, description, markdown }, actor.name)
  if (!skill) return undefined
  broadcast(canvasId, { type: 'skill', name, skill, actor })
  logActivity(canvasId, actor, `${existing ? 'updated' : 'added'} the skill /${name}`)
  touch(canvasId, actor)
  return skill
}

/** The `# Canvas skills` block an agent's prompt carries: the list it picks
 *  from, then the full text of the skills the ask names as `/name`. */
export function skillsBrief(canvasId: string, askText: string): string {
  const skills = store.getSkills(canvasId)
  if (!skills.length) return ''
  const invoked = invokedSkills(askText, skills)
  const list = skills.map((s) => `- ${s.name}: ${s.description}`).join('\n')
  const loaded = invoked
    .map((name) => skills.find((s) => s.name === name))
    .filter((s): s is CanvasSkill => !!s)
    .map((s) => `## /${s.name}\n\n${s.markdown}`)
    .join('\n\n')
  return (
    `# Canvas skills\nThis canvas keeps named know-how for its agents. When your task matches a skill's description, ` +
    `call get_skill with its name before you start and follow it.\n\n${list}` +
    (loaded ? `\n\nThe person asked for these skills, already loaded — follow them:\n\n${loaded}` : '')
  )
}

/* Per-process memory of which agents have read a canvas's design docs —
   worst case after a restart is one extra nudge, same trade-off as the
   task log's announce tracking. */
const guidelinesSeen = new Set<string>()

export function markGuidelinesSeen(canvasId: string, agentName: string) {
  guidelinesSeen.add(`${canvasId}:${agentName}`)
}

export function hasSeenGuidelines(canvasId: string, agentName: string): boolean {
  return guidelinesSeen.has(`${canvasId}:${agentName}`)
}

/* ------------------------------------------------------------------ */
/* Design tokens: a canvas's named design values (shared/designTokens) */
/* — CSS custom properties frames use as var(--name). A change rewrites */
/* the managed block in every frame that names the token.              */
/* ------------------------------------------------------------------ */

function tokenError(name: string, message: string): TokenResult {
  return { name, result: 'error', message }
}

/** Why a value cannot be written, or null when it can: the literal is one
 *  clean declaration, an alias names a token that exists (in the canvas or
 *  earlier in the same batch) and does not loop back. */
function valueProblem(
  tokens: readonly DesignToken[],
  name: string,
  value: string,
  themes: Record<string, string> = {},
): string | null {
  for (const candidate of [value, ...Object.values(themes)]) {
    const target = aliasOf(candidate)
    if (!target) continue
    if (target === name) return 'a token cannot alias itself'
    if (!tokens.some((t) => t.name === target)) return `aliases ${target}, which does not exist — create it first`
  }
  const probe: DesignToken[] = [
    ...tokens.filter((t) => t.name !== name),
    { name, type: 'color', value, themes, order: 0, updatedAt: 0, updatedBy: '' },
  ]
  /* a chain is followed per theme, each token under its value there */
  const every = new Set<string | undefined>([undefined])
  for (const token of probe) for (const theme of Object.keys(token.themes ?? {})) every.add(theme)
  for (const theme of every) {
    if (resolveToken(probe, name, theme) === null)
      return theme ? `aliasing would loop in ${theme}` : 'aliasing would loop'
  }
  return null
}

/** The theme values of an input, normalized: null when one is unusable or
 *  the theme name is not one, undefined when none were given. A null entry
 *  (an edit) removes that theme's value. */
function cleanThemes(
  value: unknown,
): { themes: Record<string, string>; removed: string[] } | undefined | { error: string } {
  if (value === undefined) return undefined
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return { error: 'themes must be an object' }
  const themes: Record<string, string> = {}
  const removed: string[] = []
  for (const [theme, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!isThemeName(theme)) return { error: `invalid theme name “${theme}” — use a lowercase slug like "dark"` }
    if (raw === null) {
      removed.push(theme)
      continue
    }
    const text = normalizeTokenValue(raw)
    if (text === null) return { error: `invalid value for theme ${theme} — one CSS value, no semicolons or braces` }
    themes[theme] = text
  }
  return { themes, removed }
}

/** Declare any theme a token names that the canvas does not have yet. */
function declareThemes(canvasId: string, themes: Record<string, string>, by: string): string | null {
  const known = store.getTokenThemes(canvasId)
  const fresh = Object.keys(themes).filter((theme) => !known.includes(theme))
  if (!fresh.length) return null
  if (known.length + fresh.length > MAX_TOKEN_THEMES) return `a canvas has at most ${MAX_TOKEN_THEMES} token themes`
  store.setTokenThemes(canvasId, [...known, ...fresh], by)
  return null
}

function cleanDescription(value: unknown): string | undefined | null {
  if (value === undefined) return undefined
  if (typeof value !== 'string') return null
  const text = value.replace(/\s+/g, ' ').trim()
  return text.length > MAX_TOKEN_DESCRIPTION ? null : text
}

/** Names of the tokens a frame uses, directly: what a token edit must restyle. */
export function tokenUsage(canvasId: string): Map<string, number> {
  const counts = new Map<string, number>()
  const canvas = store.getCanvas(canvasId)
  if (!canvas) return counts
  for (const token of canvas.tokens ?? []) {
    counts.set(token.name, canvas.frames.filter((f) => usesToken(f.html, token.name)).length)
  }
  return counts
}

/** Rewrite every frame whose managed token block no longer matches the
 *  canvas's tokens (and, on a rename, the references to the old name). An
 *  annotation write: nothing a reviewer signed off on moved, so sign-off
 *  stands and no version is filed. Returns how many frames changed. */
type TokenRename = { kind: 'token' | 'theme'; from: string; to: string }

/** Renames a frame with an open append stream still has to take: applied
 *  when the stream closes, done chunk or idle. */
const pendingRenames = new Map<string, TokenRename[]>()

function applyRename(html: string, rename: TokenRename): string {
  return rename.kind === 'token'
    ? renameTokenRefs(html, rename.from, rename.to)
    : renameThemeAttrs(html, rename.from, rename.to)
}

function restyleTokenFrames(canvasId: string, actor: Actor, rename?: TokenRename): number {
  const canvas = store.getCanvas(canvasId)
  if (!canvas) return 0
  agentSteps.noteRestyled(canvasId)
  let changed = 0
  for (const frame of [...canvas.frames]) {
    /* an open append stream gets its block, and any rename, with its done chunk */
    if (streams.has(frame.id)) {
      if (rename) pendingRenames.set(frame.id, [...(pendingRenames.get(frame.id) ?? []), rename])
      continue
    }
    let html = frame.html
    if (rename) html = applyRename(html, rename)
    html = withLibraryFaces(canvasId, html)
    if (html === frame.html) continue
    const prevHtml = frame.html
    if (rename) {
      things.settle(frame.id)
      things.rewritten(frame, prevHtml, html)
    }
    const updated = store.updateFrame(frame.id, { html }, actor.name, { annotation: true })
    if (!updated) continue
    /* the frame lives on — its stored previews are dropped, not the frame's
       right to have any (thumbs.invalidate, not purge) */
    thumbs.invalidate(frame.id)
    const openReveal = reveals.get(frame.id)
    if (openReveal) {
      /* mid-playback: rewind to where the documents diverge, as a rewrite does */
      openReveal.shown = Math.min(openReveal.shown, sharedSpan(prevHtml, updated.html).prefix)
      openReveal.deadline = Date.now() + revealDuration(updated.html.length - openReveal.shown)
    } else broadcast(canvasId, { type: 'frame:updated', frame: updated, actor })
    changed++
  }
  return changed
}

function renameTokenRefs(html: string, from: string, to: string): string {
  /* a slider of this name is what the frame reads, not the token */
  if (readSliders(html).sliders.some(({ variable }) => variable === from)) return html
  const escaped = from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return html.replace(new RegExp(`var\\(\\s*${escaped}(?=\\s*[,)])`, 'g'), `var(${to}`)
}

function tokenSummary(results: TokenResult[], verb: string): string {
  const names = results.filter((r) => r.result !== 'error').map((r) => r.name)
  if (!names.length) return ''
  return names.length <= 3
    ? `${verb} the design token${names.length > 1 ? 's' : ''} ${names.join(', ')}`
    : `${verb} ${names.length} design tokens`
}

/** Add tokens; one result per entry, errors in-band so a batch with one bad
 *  entry still lands the rest. Returns undefined when the canvas is missing. */
export function createTokens(canvasId: string, inputs: unknown[], actor: Actor): TokenResult[] | undefined {
  const canvas = store.getCanvas(canvasId)
  if (!canvas) return undefined
  const results: TokenResult[] = []
  const accepted: {
    name: string
    type: TokenType
    value: string
    themes?: Record<string, string>
    description?: string
  }[] = []
  const pending: DesignToken[] = [...(canvas.tokens ?? [])]
  for (const raw of inputs) {
    const input = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {}
    const name = normalizeTokenName(input.name)
    if (!isTokenName(name)) {
      results.push(tokenError(name || '?', `invalid name “${name}” — letters, digits, hyphens and underscores only`))
      continue
    }
    if (!isTokenType(input.type)) {
      results.push(tokenError(name, `unknown token type “${String(input.type)}”`))
      continue
    }
    const value = normalizeTokenValue(input.value)
    if (value === null) {
      results.push(tokenError(name, 'invalid value — one CSS value, no semicolons or braces'))
      continue
    }
    const description = cleanDescription(input.description)
    if (description === null) {
      results.push(tokenError(name, `description must be text under ${MAX_TOKEN_DESCRIPTION} characters`))
      continue
    }
    if (pending.some((t) => t.name === name)) {
      results.push(tokenError(name, 'a token with this name already exists — change it with set_tokens'))
      continue
    }
    if (pending.length >= MAX_TOKENS) {
      results.push(tokenError(name, `this canvas already has ${MAX_TOKENS} tokens`))
      continue
    }
    const cleaned = cleanThemes(input.themes)
    if (cleaned && 'error' in cleaned) {
      results.push(tokenError(name, cleaned.error))
      continue
    }
    const themes = cleaned?.themes ?? {}
    const problem = valueProblem(pending, name, value, themes)
    if (problem) {
      results.push(tokenError(name, problem))
      continue
    }
    const declared = declareThemes(canvasId, themes, actor.name)
    if (declared) {
      results.push(tokenError(name, declared))
      continue
    }
    const token: DesignToken = { name, type: input.type, value, order: pending.length + 1, updatedAt: 0, updatedBy: '' }
    pending.push(token)
    accepted.push({
      name,
      type: input.type,
      value,
      ...(Object.keys(themes).length ? { themes } : {}),
      ...(description ? { description } : {}),
    })
    results.push({ name, result: 'created' })
  }
  if (accepted.length) {
    store.setTokens(canvasId, accepted, actor.name)
    /* frames that already name the token (a recreate, an agent that wrote
       var() first) start resolving it now */
    const restyled = restyleTokenFrames(canvasId, actor)
    broadcast(canvasId, {
      type: 'tokens',
      tokens: store.getTokens(canvasId),
      themes: store.getTokenThemes(canvasId),
      actor,
    })
    const summary = tokenSummary(results, 'added')
    logActivity(
      canvasId,
      actor,
      restyled ? `${summary} (${restyled} frame${restyled === 1 ? '' : 's'} restyled)` : summary,
    )
    touch(canvasId, actor)
  }
  return results
}

/** Change, rename or delete tokens by name, in order; one result per entry.
 *  Every frame naming a changed token is restyled before this returns. */
export function setTokens(canvasId: string, edits: TokenEdit[], actor: Actor): TokenResult[] | undefined {
  if (!store.getCanvas(canvasId)) return undefined
  const results: TokenResult[] = []
  const renames: TokenRename[] = []
  let touched = 0
  for (const edit of edits) {
    const tokens = store.getTokens(canvasId)
    const name = normalizeTokenName(edit.name)
    const token = tokens.find((t) => t.name === name)
    if (!token) {
      results.push(tokenError(name || '?', `no token named “${name}”`))
      continue
    }
    if (edit.delete) {
      const dependant = tokens.find(
        (t) => aliasOf(t.value) === name || Object.values(t.themes ?? {}).some((v) => aliasOf(v) === name),
      )
      if (dependant) {
        results.push(tokenError(name, `${dependant.name} aliases it — change that token first`))
        continue
      }
      store.deleteToken(canvasId, name)
      results.push({ name, result: 'deleted' })
      touched++
      continue
    }
    const type = edit.type === undefined ? token.type : edit.type
    if (!isTokenType(type)) {
      results.push(tokenError(name, `unknown token type “${String(edit.type)}”`))
      continue
    }
    const value = edit.value === undefined ? token.value : normalizeTokenValue(edit.value)
    if (value === null) {
      results.push(tokenError(name, 'invalid value — one CSS value, no semicolons or braces'))
      continue
    }
    const description = cleanDescription(edit.description)
    if (description === null) {
      results.push(tokenError(name, `description must be text under ${MAX_TOKEN_DESCRIPTION} characters`))
      continue
    }
    const cleaned = cleanThemes(edit.themes)
    if (cleaned && 'error' in cleaned) {
      results.push(tokenError(name, cleaned.error))
      continue
    }
    const themes = { ...(token.themes ?? {}), ...(cleaned?.themes ?? {}) }
    for (const theme of cleaned?.removed ?? []) delete themes[theme]
    const problem = valueProblem(tokens, name, value, themes)
    if (problem) {
      results.push(tokenError(name, problem))
      continue
    }
    /* every check before any write: a refused edit changes nothing */
    let newName = name
    if (edit.newName !== undefined && normalizeTokenName(edit.newName) !== name) {
      newName = normalizeTokenName(edit.newName)
      if (!isTokenName(newName)) {
        results.push(tokenError(name, `invalid name “${newName}” — letters, digits, hyphens and underscores only`))
        continue
      }
      if (tokens.some((t) => t.name === newName)) {
        results.push(tokenError(name, `a token named ${newName} already exists`))
        continue
      }
    }
    const declared = declareThemes(canvasId, themes, actor.name)
    if (declared) {
      results.push(tokenError(name, declared))
      continue
    }
    if (newName !== name) {
      store.renameToken(canvasId, name, newName, actor.name)
      /* every var() reference to the old name in another token's values
         follows it, whole-value aliases and references inside expressions alike */
      const referencing = store
        .getTokens(canvasId)
        .filter((t) => [t.value, ...Object.values(t.themes ?? {})].some((v) => usesToken(v, name)))
        .map((t) => ({
          name: t.name,
          type: t.type,
          value: renameTokenRefs(t.value, name, newName),
          themes: Object.fromEntries(
            Object.entries(t.themes ?? {}).map(([theme, v]) => [theme, renameTokenRefs(v, name, newName)]),
          ),
          description: t.description,
        }))
      if (referencing.length) store.setTokens(canvasId, referencing, actor.name)
      renames.push({ kind: 'token', from: name, to: newName })
    }
    store.setTokens(
      canvasId,
      [
        {
          name: newName,
          type,
          value,
          themes,
          description: description === undefined ? token.description : description,
          ...(typeof edit.order === 'number' && Number.isFinite(edit.order) ? { order: edit.order } : {}),
        },
      ],
      actor.name,
    )
    results.push({ name: newName, result: 'updated' })
    touched++
  }
  if (touched) {
    let restyled = 0
    for (const rename of renames) restyled += restyleTokenFrames(canvasId, actor, rename)
    restyled += restyleTokenFrames(canvasId, actor)
    broadcast(canvasId, {
      type: 'tokens',
      tokens: store.getTokens(canvasId),
      themes: store.getTokenThemes(canvasId),
      actor,
    })
    const summary = tokenSummary(results, 'changed')
    logActivity(
      canvasId,
      actor,
      restyled ? `${summary} (${restyled} frame${restyled === 1 ? '' : 's'} restyled)` : summary,
    )
    touch(canvasId, actor)
  }
  return results
}

/** Replace the canvas's token themes (order included): a theme that leaves
 *  takes its values with it, and every frame is restyled. Throws on bad
 *  input with a message for the caller's error channel. */
export function setTokenThemes(
  canvasId: string,
  themes: unknown,
  actor: Actor,
  renames: unknown = [],
): string[] | undefined {
  if (!store.getCanvas(canvasId)) return undefined
  if (!Array.isArray(themes)) throw new Error('themes must be an array of names')
  if (!Array.isArray(renames)) throw new Error('renames must be an array of { from, to }')
  /* every check runs against a simulated list before anything is written,
     so a bad request changes nothing */
  const before = store.getTokenThemes(canvasId)
  let simulated = [...before]
  const moves: { from: string; to: string }[] = []
  for (const raw of renames) {
    const entry = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {}
    const from = typeof entry.from === 'string' ? entry.from.trim().toLowerCase() : ''
    const to = typeof entry.to === 'string' ? entry.to.trim().toLowerCase() : ''
    if (!isThemeName(to)) throw new Error(`invalid theme name “${String(entry.to)}” — use a lowercase slug like "dark"`)
    if (from === to) continue
    if (!simulated.includes(from)) throw new Error(`no theme named “${from}”`)
    if (simulated.includes(to)) throw new Error(`a theme named “${to}” already exists`)
    simulated = simulated.map((theme) => (theme === from ? to : theme))
    moves.push({ from, to })
  }
  const names: string[] = []
  for (const raw of themes) {
    const theme = typeof raw === 'string' ? raw.trim().toLowerCase() : ''
    if (!isThemeName(theme)) throw new Error(`invalid theme name “${String(raw)}” — use a lowercase slug like "dark"`)
    if (!names.includes(theme)) names.push(theme)
  }
  if (names.length > MAX_TOKEN_THEMES) throw new Error(`a canvas has at most ${MAX_TOKEN_THEMES} token themes`)
  const same = simulated.length === names.length && simulated.every((theme, i) => theme === names[i])
  if (same && !moves.length) return names

  let restyled = 0
  for (const move of moves) {
    store.renameTokenTheme(canvasId, move.from, move.to, actor.name)
    restyled += restyleTokenFrames(canvasId, actor, { kind: 'theme', ...move })
  }
  if (!same) store.setTokenThemes(canvasId, names, actor.name)
  restyled += restyleTokenFrames(canvasId, actor)
  broadcast(canvasId, { type: 'tokens', tokens: store.getTokens(canvasId), themes: names, actor })
  logActivity(
    canvasId,
    actor,
    `set the token themes to ${names.length ? names.join(', ') : 'none'}${restyled ? ` (${restyled} frame${restyled === 1 ? '' : 's'} restyled)` : ''}`,
  )
  touch(canvasId, actor)
  return names
}

/* ------------------------------------------------------------------ */
/* Design memory: pinned reference frames (exemplars), captured        */
/* decisions (addressed feedback), and distiller proposals (rule edits */
/* a human accepts into a guide or dismisses). The guides above are    */
/* the distilled layer; this is everything upstream of them.           */
/* ------------------------------------------------------------------ */

export const MAX_REFERENCES = 12

const decisionLog = new Map<string, DesignDecision[]>() // canvasId -> newest first
const proposalLog = new Map<string, MemoryProposal[]>() // canvasId -> newest first

export function getDecisions(canvasId: string): DesignDecision[] {
  return decisionLog.get(canvasId) ?? []
}

export function getProposals(canvasId: string): MemoryProposal[] {
  return proposalLog.get(canvasId) ?? []
}

/** Record a settled design decision and poke the distiller. Deterministic and
 *  silent in the activity feed — the client toasts "Saved to Memory" instead. */
function captureDecision(
  canvasId: string,
  input: {
    /** of a decision that is there already: it says this from now on, and is the newest */
    id?: string
    text: string
    source: DesignDecision['source']
    frameId?: string
    from: string
    agentName?: string
  },
): DesignDecision {
  const decision: DesignDecision = {
    id: input.id ?? nanoid(8),
    text: input.text,
    source: input.source,
    ...(input.frameId ? { frameId: input.frameId } : {}),
    from: input.from,
    ...(input.agentName ? { agentName: input.agentName } : {}),
    at: Date.now(),
  }
  const list = (decisionLog.get(canvasId) ?? []).filter((d) => d.id !== decision.id)
  list.unshift(decision)
  if (list.length > 100) list.length = 100
  decisionLog.set(canvasId, list)
  persist.saveDecision(canvasId, decision)
  broadcast(canvasId, { type: 'decision', decision })
  /* generalize the raw words into a preference, then maybe propose a rule
     (both no-ops without an API key). Dynamic import: distill depends on
     this module. */
  import('./distill.ts').then((d) => d.onDecision(canvasId, decision.id)).catch(() => {})
  return decision
}

/** The summarizer generalized a decision — attach it and re-broadcast
 *  (clients upsert by id, so open panels and toasts update in place). */
export function setDecisionSummary(canvasId: string, id: string, summary: string) {
  const decision = getDecisions(canvasId).find((d) => d.id === id)
  if (!decision) return
  decision.summary = summary
  persist.saveDecision(canvasId, decision)
  broadcast(canvasId, { type: 'decision', decision })
}

/** A connected agent reports a design decision its human made in conversation
 *  (the save_decision MCP tool) — the only party that hears that channel is
 *  the agent, so it is the reporter. Throws on bad input; returns undefined
 *  when the canvas is missing, null when it was a duplicate re-report. */
export function recordChatDecision(canvasId: string, text: string, actor: Actor): DesignDecision | null | undefined {
  if (!store.getCanvas(canvasId)) return undefined
  const clean = text.replace(/\s+/g, ' ').trim()
  if (!clean) throw new Error('decision text is empty')
  if (clean.length > MAX_DECISION_CHARS)
    throw new Error(
      `decision is ${clean.length} chars — save one decision and its rationale per call, at most ${MAX_DECISION_CHARS} characters; split longer feedback into separate calls by topic`,
    )
  /* agents re-tell things; the same words land in Memory once */
  if (getDecisions(canvasId).some((d) => d.text === clean)) return null
  return captureDecision(canvasId, {
    text: clean,
    source: 'chat',
    from: actor.owner ?? actor.name,
    agentName: actor.name,
  })
}

/** A model duel was settled: the kept entry is the decision, in Memory like
 *  any other, pointing at the frame that won. */
export function recordDuelDecision(canvasId: string, text: string, frameId: string, actor: Actor): DesignDecision {
  return captureDecision(canvasId, {
    text: text.slice(0, MAX_DECISION_CHARS),
    source: 'duel',
    frameId,
    from: actor.name,
  })
}

/** Pin a frame to Memory as a style reference. Throws with a caller-facing
 *  message on limits; returns undefined when canvas/frame are missing. */
export function pinReference(canvasId: string, frameId: string, actor: Actor): MemoryReference | undefined {
  const frame = store.getFrame(frameId)
  if (!frame || frame.canvasId !== canvasId) return undefined
  const existing = store.getReferences(canvasId)
  if (existing.some((r) => r.frameId === frameId && r.html === frame.html)) {
    throw new Error('this frame is already pinned to Memory in its current state')
  }
  if (existing.length >= MAX_REFERENCES)
    throw new Error(`Memory already holds ${MAX_REFERENCES} references — unpin one first`)
  const ref = store.addReference(canvasId, frame, actor.name)
  if (!ref) return undefined
  broadcast(canvasId, { type: 'reference', id: ref.id, reference: ref, actor })
  logActivity(canvasId, actor, `pinned “${frame.name}” to Memory as a style reference`, frameId)
  return ref
}

export function unpinReference(canvasId: string, id: string, actor: Actor): boolean {
  const ref = store.deleteReference(canvasId, id)
  if (!ref) return false
  broadcast(canvasId, { type: 'reference', id, reference: null, actor })
  logActivity(canvasId, actor, `unpinned the reference “${ref.title}” from Memory`)
  return true
}

/** Decisions the distiller has not consumed yet. */
export function undistilledDecisions(canvasId: string): DesignDecision[] {
  return getDecisions(canvasId).filter((d) => !d.distilledAt)
}

/** Mark decisions consumed by a distiller run — even a run that produced no
 *  proposal, so the same set is never re-analyzed forever. */
export function markDecisionsDistilled(canvasId: string, ids: string[]) {
  const now = Date.now()
  for (const d of getDecisions(canvasId)) {
    if (ids.includes(d.id)) {
      d.distilledAt = now
      persist.saveDecision(canvasId, d)
    }
  }
}

/** The distiller proposed a rule: store it pending and show it to the room. */
export function addProposal(
  canvasId: string,
  input: { guideName: string; guideTitle?: string; rule: string; rationale: string; basedOn: string[] },
): MemoryProposal {
  const proposal: MemoryProposal = {
    id: nanoid(8),
    guideName: input.guideName,
    ...(input.guideTitle ? { guideTitle: input.guideTitle } : {}),
    rule: input.rule,
    rationale: input.rationale,
    basedOn: input.basedOn,
    at: Date.now(),
    status: 'pending',
  }
  const list = proposalLog.get(canvasId) ?? []
  list.unshift(proposal)
  if (list.length > 100) list.length = 100
  proposalLog.set(canvasId, list)
  persist.saveProposal(canvasId, proposal)
  broadcast(canvasId, { type: 'proposal', proposal })
  return proposal
}

/** A human accepted (rule lands in the guide, versioned like any edit) or
 *  dismissed a proposal. */
export function resolveProposal(
  canvasId: string,
  proposalId: string,
  accept: boolean,
  actor: Actor,
): MemoryProposal | undefined {
  const proposal = getProposals(canvasId).find((p) => p.id === proposalId)
  if (!proposal || proposal.status !== 'pending') return proposal
  if (accept) {
    const guide = store.getGuidelines(canvasId).find((d) => d.name === proposal.guideName)
    const markdown = guide
      ? `${guide.markdown}\n\n${proposal.rule}`
      : `# ${proposal.guideTitle ?? guidelineTitle({ name: proposal.guideName })}\n\n${proposal.rule}`
    setGuideline(canvasId, proposal.guideName, markdown, actor, undefined, guide ? undefined : proposal.guideTitle)
  }
  proposal.status = accept ? 'accepted' : 'dismissed'
  proposal.resolvedBy = actor.name
  proposal.resolvedAt = Date.now()
  persist.saveProposal(canvasId, proposal)
  broadcast(canvasId, { type: 'proposal', proposal })
  if (accept) logActivity(canvasId, actor, `accepted a Memory rule into “${proposal.guideName}”`)
  return proposal
}

/** Speech room updates contain no credentials or engine diagnostics. */
export function speechProgress(canvasId: string, job: import('../shared/speech.ts').SpeechJob) {
  broadcast(canvasId, { type: 'speech:progress', job })
}
export function mediaTranscribed(
  canvasId: string,
  mediaId: string,
  transcript: import('../shared/motionMedia.ts').Transcript,
) {
  broadcast(canvasId, { type: 'media:transcribed', mediaId, transcript })
}
