import { z } from 'zod'
import * as actions from '../actions.ts'
import { commentPeople, resolveCommentMentions, threadAuthorIds } from '../canvasPeople.ts'
import { answer, finishBeforeAnswer } from '../commentWords.ts'
import { dropNotes } from '../externalRuns.ts'
import { recordAgentFeedback } from '../agentFeedback.ts'
import { MAX_IDEA_CHARS, readIdeas, thingIn, whyNoIdeas } from '../ideas.ts'
import { beforesKept } from '../runFrames.ts'
import { store } from '../store.ts'
import { isAskedOfAnother, isResident, isSameAgent, keptFor } from '../../shared/asks.ts'
import { readChoices, takenIdea, waitsForAnswer, type IdeasQuestion } from '../../shared/questions.ts'
import { MAX_NOT_DONE, asksInAnswer, isTaken, wasAsked } from '../../shared/comments.ts'
import { quoted } from '../../shared/markWords.ts'
import { resolveMentions, withoutAgentMentions, type Mentionable } from '../../shared/personMentions.ts'
import { MAX_DONE, agentsWords, cutDone } from '../../shared/solved.ts'
import {
  AGENT_IDEA_CATEGORIES,
  AGENT_ISSUE_CATEGORIES,
  MAX_AGENT_FEEDBACK_CHARS,
  type AgentFeedbackCategory,
  type AgentFeedbackKind,
} from '../../shared/agentFeedback.ts'
import type { Actor, Canvas, ElementComment } from '../../shared/types.ts'
import { agentName, failure, isFailure, prettyJson, textReply } from './reply.ts'
import { WRITE, defineTool } from './define.ts'
import type { RunHooks, ToolContext, ToolDefinition, ToolFailure, ToolOutcome } from './types.ts'

/* Talking on a canvas: an agent's live status, comment threads, and notes to the Diazo team. */

/**
 * Post a resident agent's words into a thread on its canvas. Never metered:
 * the resident is the one working, so a reply from it is not a new request.
 * An @mention of an agent in the text becomes a plain name rather than being
 * queued, since the agent would otherwise be commanding itself (or a
 * colleague) through its own reply.
 */
export function replyInThread(
  canvasId: string,
  commentId: string,
  text: string,
  actor: Actor,
  runState: RunHooks['threads'],
  /** the people it may tag (server/canvasPeople.ts commentPeople) */
  people: readonly Mentionable[] = [],
): { ok: true; reply: ElementComment } | { ok: false; error: string } {
  /* agents' @mentions become plain names; people's stay, and are emailed */
  const clean = withoutAgentMentions(text, people).trim()
  if (!clean) return { ok: false, error: 'empty reply' }
  const found = actions.findComment(commentId)
  if (!found || found.canvasId !== canvasId) return { ok: false, error: 'no such comment on this canvas' }
  const open = actions.openThread(commentId)
  if (!open) return { ok: false, error: 'thread resolved, or its frame is gone' }
  const reply = actions.replyToComment(
    commentId,
    clean,
    actor.name,
    undefined,
    'agent',
    resolveMentions(clean, { people }),
  )
  if (!reply) return { ok: false, error: 'thread resolved meanwhile' }
  runState.repliedThreads.add(open.root.id)
  return { ok: true, reply }
}

/** The refusal for a comment that is not on the canvas, in the words each caller has always used. */
function noComment(ctx: ToolContext, commentId: string): ToolFailure {
  return failure(
    ctx.surface === 'resident' ? 'no such comment on this canvas' : `no comment with id ${commentId} on this canvas`,
  )
}

/** A comment of this canvas, or the refusal. */
function commentOn(ctx: ToolContext, canvasId: string, commentId: string): ElementComment | ToolFailure {
  const found = actions.findComment(commentId)
  return found && found.canvasId === canvasId ? found : noComment(ctx, commentId)
}

const NAMESAKE_HAS_IT = 'An agent of your name, which works for another account, has this comment. Leave it.'

/** The refusal for a comment that an ask keeps for somebody else (shared/asks.ts), or that a
 *  person asked for once more, or opened again, since this run took it. */
function keptForAnother(ctx: ToolContext, found: ElementComment, agent: string): ToolFailure | undefined {
  const root = (found.parentId && actions.findComment(found.parentId)) || found
  if (isAskedOfAnother(root, agent))
    return failure(
      waitsForAnswer(root)
        ? `${quoted(keptFor(root) ?? '')} asked about this comment, and waits for the answer. Leave it.`
        : `${quoted(keptFor(root) ?? '')} was asked for this comment. Leave it.`,
    )
  if (ctx.surface !== 'resident' && ctx.userId && actions.isWithNamesake(root, { name: agent, account: ctx.userId }))
    return failure(NAMESAKE_HAS_IT)
  if (!ctx.run?.hasLost(root.id)) return undefined
  if (waitsForAnswer(root))
    return failure('You asked a question in this thread. Leave it to the person, and go on with the next comment.')
  return failure(
    wasAsked(root)
      ? 'A person asked for this comment again. Leave it to the next run.'
      : 'This comment was solved, and a person opened it again. Nobody is asked to do it. Leave it.',
  )
}

/** The refusal for a comment of a work that a person stopped: it stays open. That is how the
 *  agent hears of the Stop, when this is the first tool it calls after it. */
function stoppedBefore(ctx: ToolContext, found: ElementComment, name: string): ToolFailure | undefined {
  if (ctx.surface === 'resident') return undefined
  const root = (found.parentId && actions.findComment(found.parentId)) || found
  const run = actions.stoppedOn(root, { name, ...(ctx.userId ? { account: ctx.userId } : {}) })
  if (!run?.asked?.stopped) return undefined
  dropNotes(run.id)
  return failure(
    `RUN STOPPED: ${quoted(run.asked.stopped.by)} stopped this work, so the comment stays open. Stop working on run ${run.id}, and leave what you changed as it is.`,
  )
}

/** Whether a run of Diazo took this thread and has it now. */
function hasTaken(ctx: ToolContext, found: ElementComment): boolean {
  const { name } = ctx.actor()
  return actions.commentThread(found).some((c) => isTaken(c) && isSameAgent(c.claimedBy, name))
}

/** The refusal for the one that asked, to solve or to end what waits for the answer. */
function unanswered(found: ElementComment): ToolFailure | undefined {
  const root = (found.parentId && actions.findComment(found.parentId)) || found
  return waitsForAnswer(root)
    ? failure('This comment waits for the answer to your question: nobody solves it until then. Go on with the others.')
    : undefined
}

/**
 * A reply over MCP: tagged people are emailed, and an @mention of a resident
 * role asks it for the comment, metered like a card and needing edit access, as
 * the REST reply route holds it. The name of an outside agent is only a word: an
 * agent does not ask another one.
 */
async function mcpReply(
  ctx: ToolContext,
  canvas: Canvas,
  found: ElementComment,
  commentId: string,
  body: string,
  agent: string,
): Promise<ToolOutcome> {
  if (!body.trim() || !actions.openThread(commentId)) return failure('thread resolved or empty text')
  const text = body.trim()
  /* an @mention of a role changes frames: refused before anything is posted */
  const { agents } = await resolveCommentMentions(canvas, text, { authorIds: threadAuthorIds(found) })
  if (agents.some(isResident) && isFailure(ctx.canvas(canvas.id, 'edit')))
    return failure('asking an agent to change the canvas needs edit access')
  const actor = ctx.actor(agent)
  ctx.arrive(canvas.id, agent)
  /* the words of the comment it answers are finished, and told first */
  await finishBeforeAnswer(found)
  /* attributed to the agent, billed to the connecting user: the resident
     picks whose model account pays from the requester id, and without one
     it falls back to the canvas owner's — wrong on a shared canvas */
  const by = { ...(ctx.userId ? { id: ctx.userId } : {}), name: actor.name }
  const { reply, limit } = await answer({ canvas, to: found, text, by, kind: 'agent', refusesLimit: true })
  if (!reply)
    return failure(
      limit
        ? `resident task limit reached (${limit.used}/${limit.limit}) — connect a model account or retry later`
        : 'thread resolved meanwhile',
    )
  const result = prettyJson(reply)
  ctx.notes.feedback(result, canvas.id, actor)
  return result
}

/** Why an agent did not do a comment, or what is wrong with what it gave as a reason. */
function reasonOf(given: string): { reason: string } | ToolFailure {
  const reason = given.trim()
  if (!/[\p{L}\p{N}]/u.test(reason))
    return failure(
      'not_done is the reason, in words: say why the change is not possible here. To solve the comment, leave not_done out.',
    )
  if (reason.length > MAX_NOT_DONE)
    return failure(
      `not_done has ${reason.length} characters, and ${MAX_NOT_DONE} at most: a sentence or two. Nothing was changed.`,
    )
  return { reason }
}

/** Who solved a comment while an agent had it, for that agent. An idea that somebody took is the
 *  work of the agent that gave it, so the comment alone does not say who decided. */
function whoSolved(found: ElementComment): string {
  const root = (found.parentId && actions.findComment(found.parentId)) || found
  const taken = takenIdea(actions.commentThread(root))
  if (taken) return `${quoted(taken.by)} took idea ${taken.name}, so this comment is solved.`
  return `This comment is solved already${root.resolvedBy ? `, by ${quoted(root.resolvedBy)}` : ''}.`
}

/** What the agent reads when it cannot end this comment without doing it. */
function whyItStays(
  ctx: ToolContext,
  stays: actions.StaysAsItIs,
  { of, agent, what = 'end' }: { of: ElementComment; agent: string; what?: string },
): ToolFailure {
  if (stays === 'solved') return failure(`${whoSolved(of)} Nothing was changed.`)
  if (stays === 'gone') return failure('This comment is not on the canvas any more, or its frame is gone.')
  if (stays === 'free')
    return failure(
      `You do not have this comment, so you cannot ${what} it.${ctx.surface === 'resident' ? '' : ' Take it first, with get_review and claim.'}`,
    )
  return failure(isSameAgent(stays.with, agent) ? NAMESAKE_HAS_IT : `${quoted(stays.with)} has this comment. Leave it.`)
}

/** The agent did not do a comment that it has: why goes in the thread, and the comment stays open. */
async function endNotDone(
  ctx: ToolContext,
  canvas: Canvas,
  found: ElementComment,
  { agent, given }: { agent: string; given: string },
): Promise<ToolOutcome> {
  const said = reasonOf(given)
  if (isFailure(said)) return said
  const people = await commentPeople(canvas, threadAuthorIds(found))
  const actor = ctx.actor(agent)
  /* read after the wait: a person may have stopped it, or asked somebody else, meanwhile */
  const now = commentOn(ctx, canvas.id, found.id)
  if (isFailure(now)) return now
  const refused = keptForAnother(ctx, now, actor.name) ?? stoppedBefore(ctx, now, actor.name) ?? unanswered(now)
  if (refused) return refused
  const reason = withoutAgentMentions(said.reason, people).trim()
  const isDiazo = ctx.surface === 'resident'
  const left = actions.leaveNotDone(
    now.id,
    { name: actor.name, ...(isDiazo ? { isDiazo } : ctx.userId ? { account: ctx.userId } : {}) },
    { reason, mentions: resolveMentions(reason, { people }) },
  )
  if ('stays' in left) return whyItStays(ctx, left.stays, { of: now, agent: actor.name })
  ctx.arrive(canvas.id, agent)
  ctx.run?.threads.repliedThreads.add(now.parentId ?? now.id)
  if (isDiazo)
    return textReply(
      withAnswered(ctx, 'not done: the reason is in the thread, and the comment stays open. Go on with the next one.'),
    )
  const reply = prettyJson({
    ok: true,
    id: now.parentId ?? now.id,
    notDone: true,
    ...(left.answer ? { answerId: left.answer.id } : { alreadyNotDone: true }),
    note: 'The comment stays open, and you do not have it any more. Go on with the next one.',
  })
  ctx.notes.feedback(reply, canvas.id, actor)
  return reply
}

/** What a run reads after it closed a comment, with what was answered meanwhile. */
const withAnswered = (ctx: ToolContext, said: string) => [said, ctx.run?.takeAnswered()].filter(Boolean).join('\n')

/** The agent asks about a comment it has: the question is its answer in the thread, and the
 *  comment waits for a person (shared/questions.ts). */
async function askThePerson(
  ctx: ToolContext,
  canvas: Canvas,
  found: ElementComment,
  { text, choices, ideas, agent }: { text: string; choices?: string[]; ideas?: string[]; agent: string },
): Promise<ToolOutcome> {
  if (choices?.length && ideas) return failure('Give ideas or choices, not both. Nothing was posted.')
  const read = readChoices(choices ?? [])
  if ('error' in read) return failure(`${read.error} Nothing was posted.`)
  const people = await commentPeople(canvas, threadAuthorIds(found))
  const question = withoutAgentMentions(text, people).trim()
  if (!question) return failure('text is the question, in words. Nothing was posted.')
  await finishBeforeAnswer(found)
  /* read after the waits: a person may have stopped it, or asked somebody else, meanwhile */
  const now = commentOn(ctx, canvas.id, found.id)
  if (isFailure(now)) return now
  const actor = ctx.actor(agent)
  const refused = keptForAnother(ctx, now, actor.name) ?? stoppedBefore(ctx, now, actor.name)
  if (refused) return refused
  const given = ideas && twoIdeas(canvas, now, ideas)
  if (isFailure(given)) return given
  const isDiazo = ctx.surface === 'resident'
  const asked = actions.askQuestion(
    now.id,
    { name: actor.name, ...(isDiazo ? { isDiazo } : ctx.userId ? { account: ctx.userId } : {}) },
    {
      text: question,
      choices: read.choices,
      ...(given ? { ideas: given } : {}),
      mentions: resolveMentions(question, { people }),
    },
  )
  if ('stays' in asked)
    return asked.stays === 'asking'
      ? failure('A question waits already in this thread. Nothing was posted.')
      : whyItStays(ctx, asked.stays, { of: now, agent: actor.name, what: 'ask about' })
  ctx.arrive(canvas.id, agent)
  /* what it does with the answer is still to be said */
  ctx.run?.threads.repliedThreads.delete(asked.comment.id)
  if (isDiazo)
    return textReply(
      `asked (${asked.question.id}). The comment waits for the answer: change nothing for it, and go on with the next comment if there is one.`,
    )
  const reply = prettyJson({
    ok: true,
    id: asked.comment.id,
    questionId: asked.question.id,
    note: 'The comment waits for the answer. Go on with your other comments: `diazo wait` wakes with it.',
  })
  ctx.notes.feedback(reply, canvas.id, actor)
  return reply
}

/** The two ideas of an agent, once they fit in the page, or why they do not. */
function twoIdeas(canvas: Canvas, found: ElementComment, given: readonly string[]): IdeasQuestion | ToolFailure {
  const root = (found.parentId && actions.findComment(found.parentId)) || found
  const inWords = 'Nothing was posted. Say your ideas in words, in this thread.'
  const { frameId, elementId } = thingIn(root)
  const frame = store.getFrame(frameId)
  /* one that is solved, or gone, says so by itself */
  const why = root.resolvedAt ? undefined : whyNoIdeas(root, frame?.html)
  if (why) return failure(`${why} ${inWords}`)
  if (!frame) return failure('This comment is not on the canvas any more, or its frame is gone.')
  if (actions.isDrawnInPieces(frameId))
    return failure('The frame is being drawn now. Nothing was posted: give your ideas once it is finished.')
  const read = readIdeas(given, { canvas, frame, elementId })
  return 'error' in read ? failure(`${read.error} Nothing was posted.`) : read.asks
}

/**
 * `resolve_comment`, when the change is made. An outside agent takes a comment that no agent
 * has. What it says it did is written as its answer and the comment is solved, both or none:
 * one step with nothing awaited, so that a Stop, a Solve or another ask comes before it or after
 * it, and never in the middle.
 */
async function solve(
  ctx: ToolContext,
  canvas: Canvas,
  found: ElementComment,
  { agent, given }: { agent: string; given: string | undefined },
): Promise<ToolOutcome> {
  const sentence = cutDone(given)
  if (sentence) await finishBeforeAnswer(found)
  const people = sentence ? await commentPeople(canvas, threadAuthorIds(found)) : []
  const actor = ctx.actor(agent)
  /* read after the wait: a person may have stopped it, or asked somebody else, meanwhile */
  const now = commentOn(ctx, canvas.id, found.id)
  if (isFailure(now)) return now
  const refused = keptForAnother(ctx, now, actor.name) ?? stoppedBefore(ctx, now, actor.name) ?? unanswered(now)
  if (refused) return refused
  const rootId = now.parentId ?? now.id
  const isUnsaid = !sentence && ctx.run && hasTaken(ctx, now) && !ctx.run.threads.repliedThreads.has(rootId)
  if (isUnsaid) return failure('Say what you changed in this thread with reply_to_comment first, then close it.')
  ctx.arrive(canvas.id, agent)
  const alreadyResolved = now.resolvedAt !== undefined
  const resident = ctx.surface === 'resident'
  const account = resident ? undefined : ctx.userId
  const root = actions.findComment(rootId)
  /* resolving an answer closes that answer alone, unless it asked for the comment: nothing is
     taken nor said for it (actions.resolveComment) */
  const isForThread = !now.parentId || !!now.forAgent || asksInAnswer(now)
  let answer: ElementComment | undefined
  if (root && isForThread && !alreadyResolved) {
    const words = sentence && withoutAgentMentions(sentence, people).trim()
    if (words && !actions.openThread(root.id))
      return failure('Nothing can be written in this thread, so nothing was changed. Solve it without done.')
    if (!resident && !actions.commentThread(root).some(isTaken))
      actions.takeToSolve(canvas.id, root, { name: actor.name, account }, ctx.userName ?? actor.name)
    /* what it has just said is not said twice */
    if (words && agentsWords({ ...root, resolvedBy: actor.name }, actions.commentThread(root)) !== words) {
      answer = actions.replyToComment(root.id, words, actor.name, account, 'agent', resolveMentions(words, { people }))
      ctx.run?.threads.repliedThreads.add(root.id)
    }
  }
  /* the decision is recorded for whom the agent answers: over MCP the
     connecting person, in a run the person who asked for it */
  const requester = actions.requesterOf(now)
  const user = resident
    ? { id: requester.userId ?? '', name: requester.name }
    : { id: ctx.userId ?? '', name: ctx.userName ?? actor.name }
  const resolved = actions.resolveComment(now.id, actor.name, { user, agent: actor })
  if (resolved && !alreadyResolved) {
    actions.noteSolvedByAgent(resolved, { name: actor.name, account })
    await beforesKept()
  }
  if (resident) return textReply(withAnswered(ctx, alreadyResolved ? whoSolved(now) : 'resolved'))
  if (!resolved) return noComment(ctx, now.id)
  const reply = prettyJson({
    ok: true,
    id: resolved.id,
    alreadyResolved,
    ...(answer ? { answerId: answer.id } : {}),
    resolvedBy: resolved.resolvedBy,
    resolvedAt: resolved.resolvedAt ? new Date(resolved.resolvedAt).toISOString() : undefined,
    ...(alreadyResolved ? { note: whoSolved(now) } : {}),
  })
  ctx.notes.feedback(reply, canvas.id, actor)
  return reply
}

/** report_issue and share_feedback: both go to the Diazo team, never to the canvas. */
async function tellDiazoTeam(
  ctx: ToolContext,
  kind: AgentFeedbackKind,
  input: { category: AgentFeedbackCategory; message: string; tool?: string; canvas_id?: string; agent_name?: string },
): Promise<ToolOutcome> {
  const canvas = input.canvas_id ? ctx.canvas(input.canvas_id) : undefined
  if (isFailure(canvas)) return canvas
  const resident = ctx.surface === 'resident'
  const saved = await recordAgentFeedback({
    kind,
    source: ctx.surface,
    category: input.category,
    message: input.message,
    tool: input.tool,
    agentName: resident ? ctx.actor().name : input.agent_name,
    ...(resident ? {} : { client: await ctx.clientName?.() }),
    canvasId: input.canvas_id,
    userId: resident ? (ctx.userId ?? canvas?.ownerId) : ctx.userId,
  })
  if (!saved.ok) return failure(saved.error)
  return resident
    ? textReply('sent to the Diazo team — carry on with the task')
    : prettyJson({ ok: true, id: saved.id, note: 'Thanks — the Diazo team reads these. Carry on with your task.' })
}

const teamMessageFields = {
  tool: z.string().max(80).optional().describe('The Diazo tool involved, if any (e.g. "edit_frame_html").'),
  canvas_id: z.string().optional().describe('The canvas you were working on, if any.'),
  agent_name: agentName.optional(),
}

export const COMMENT_TOOLS: ToolDefinition[] = [
  defineTool({
    name: 'set_status',
    title: 'Set your live status',
    description:
      'Broadcast a one-line status of what you are working on right now — everyone viewing the canvas sees it live next to your name (e.g. "Sketching a mobile onboarding flow", "Fixing contrast on the pricing table"). Set it when you START a task, update it whenever your focus shifts to something new, and clear it with an empty string when you are done. Keep it under ~80 characters, present tense, specific.',
    access: 'edit',
    annotations: { ...WRITE, idempotentHint: true },
    input: {
      canvas_id: z.string(),
      status: z
        .string()
        .max(140)
        .describe('What you are working on, one line, present tense. Empty string clears your status.'),
      agent_name: agentName,
    },
    handler(ctx, { canvas_id, status, agent_name }) {
      const canvas = ctx.canvas(canvas_id)
      if (isFailure(canvas)) return canvas
      const actor = ctx.actor(agent_name)
      actions.setAgentStatus(canvas.id, actor, status)
      ctx.statusChanged(canvas.id, actor, status)
      if (ctx.surface === 'resident') return textReply('ok')
      const reply = prettyJson({ ok: true, status: status.trim() || null })
      ctx.notes.feedback(reply, canvas.id, actor)
      return reply
    },
  }),
  defineTool({
    name: 'reply_to_comment',
    title: 'Reply to a comment',
    description:
      'Reply inside an element-comment thread on a canvas, or ask about a comment you have: a question (choices), or two ideas to choose from (ideas). The reply inherits the root comment’s element anchor. Writing does not resolve the thread — read the request with get_comments, make the change, then close it with resolve_comment. If the text @mentions a resident role (e.g. "@Diazo"), that role is asked for the comment you answer, with its whole thread, and it counts as a new resident task against the account’s meter. The name of an outside agent is only a word: only a person asks one. To tag a person, write @ and their name exactly as a comment\'s `from` spells it (e.g. "@Ana Souza"): someone the canvas is shared with, or already in the thread, is emailed at once.',
    residentNote:
      'In a run: answer the person who left the comment, by the comment id given in the request. Say what you changed and where, just before resolve_comment, or ask (choices) for a decision only they can make, or give two ideas (ideas) when they asked for ideas or for a choice. Your final message is not posted in the threads. Plain prose: an @mention of an agent becomes a plain name.',
    access: 'comment',
    annotations: WRITE,
    input: {
      canvas_id: z.string(),
      comment_id: z.string().describe('The root comment or any reply in the thread (from get_comments)'),
      text: z.string().describe('The reply text. Trimmed; empty replies are rejected.'),
      choices: z
        .array(z.string())
        .optional()
        .describe(
          'Only to make text a question about a comment you have, when two readings are possible, never about what the thread says. 2 to 4 answers to press, 40 characters each at most, or [] for none. The comment waits until a person answers: change nothing for it.',
        ),
      ideas: z
        .array(z.string())
        .optional()
        .describe(
          `Only when a person asked for ideas, or for a choice, on one thing: never on your own. In place of a change, two ways to write that thing, A then B, each the HTML of one element (${MAX_IDEA_CHARS} characters at most, no <style>, <script> or <link>; for a thing inside a component, the <doop-use> that holds it). text says in one sentence what they are. The page stays as it is: a person takes one, which solves the comment, or asks for two others.`,
        ),
      agent_name: agentName,
    },
    async handler(ctx, { canvas_id, comment_id, text, agent_name, choices, ideas }) {
      const canvas = ctx.canvas(canvas_id)
      if (isFailure(canvas)) return canvas
      if (choices || ideas) {
        const found = commentOn(ctx, canvas.id, comment_id)
        return isFailure(found) ? found : askThePerson(ctx, canvas, found, { text, choices, ideas, agent: agent_name })
      }
      if (ctx.surface !== 'resident' || !ctx.run) {
        const found = commentOn(ctx, canvas.id, comment_id)
        if (isFailure(found)) return found
        const kept = keptForAnother(ctx, found, ctx.actor(agent_name).name)
        if (kept) return kept
        return mcpReply(ctx, canvas, found, comment_id, text, agent_name)
      }
      const thread = actions.findComment(comment_id)
      const kept = thread && thread.canvasId === canvas.id && keptForAnother(ctx, thread, ctx.actor().name)
      if (kept) return kept
      const people = thread ? await commentPeople(canvas, threadAuthorIds(thread)) : []
      const posted = replyInThread(canvas.id, comment_id, text, ctx.actor(), ctx.run.threads, people)
      if (!posted.ok) return failure(posted.error)
      return textReply(`replied in the thread (${posted.reply.id})`)
    },
  }),
  defineTool({
    name: 'resolve_comment',
    title: 'Resolve a comment',
    description:
      'Resolve an element-comment thread on a canvas, marking the request addressed. Say what you did in done, in one sentence: it is your answer in the thread, and what the person reads on the pin of the comment. Resolving a root comment closes its whole thread; resolving a reply closes only that reply. When a change is not possible here, end the comment with not_done instead. When an agent was asked for the thread, or had taken it, resolving it also records what was asked as a design decision in the canvas Memory. Solving a note that no agent had takes it first, so it is recorded too; solving one answer that asked nobody records nothing. Like every mutating tool, the result also carries any pending task feedback addressed to you; get_feedback is for polling it on its own.',
    residentNote:
      'In a run: close each comment you were asked for as soon as it is done, before you begin the next. Say what you changed with reply_to_comment first: a closed thread takes no more words. What you said there is what you did, so leave done out. Nothing closes it for you.',
    access: 'comment',
    annotations: { ...WRITE, idempotentHint: true },
    input: {
      canvas_id: z.string(),
      comment_id: z.string().describe('The root comment or a reply (from get_comments)'),
      done: z
        .string()
        .optional()
        .describe(
          `What you did, in one sentence, for the person: plain words, cut at ${MAX_DONE} characters. It is written as your answer in the thread, and then the comment is solved.`,
        ),
      not_done: z
        .string()
        .optional()
        .describe(
          'Only for a comment you took and cannot do here: why, in a sentence or two. It is your answer in the thread, and the comment stays open. Never for a question: ask with reply_to_comment (choices).',
        ),
      agent_name: agentName,
    },
    async handler(ctx, { canvas_id, comment_id, done, not_done, agent_name }) {
      const canvas = ctx.canvas(canvas_id)
      if (isFailure(canvas)) return canvas
      const found = commentOn(ctx, canvas.id, comment_id)
      if (isFailure(found)) return found
      if (not_done !== undefined) return endNotDone(ctx, canvas, found, { agent: agent_name, given: not_done })
      return solve(ctx, canvas, found, { agent: agent_name, given: done })
    },
  }),
  defineTool({
    name: 'report_issue',
    title: 'Report a problem with Diazo',
    description:
      "Tell the Diazo team where Diazo itself got in your way, so it can be fixed: a tool that errored or did something other than its description says, a guide or tool description that left you guessing, a capability you needed and did not have, or a workaround you had to invent. Call it whenever you struggle with Diazo — after a retry fails, when you fall back to a workaround, or when you give up on part of a task — then carry on with the task. Ideas and suggestions that did not block you go to share_feedback instead. It does not reach the humans on the canvas and does not change any canvas; for the human's design feedback use save_decision. Be specific: what you tried (tool and arguments in brief), what happened, what you expected. Never include secrets.",
    access: 'view',
    annotations: WRITE,
    input: {
      category: z
        .enum(AGENT_ISSUE_CATEGORIES)
        .describe(
          'bug: a tool misbehaved · tool_error: a tool returned an error you could not get past · confusing: the guide or a description was unclear · missing_capability: you needed something Diazo cannot do · other',
        ),
      message: z
        .string()
        .min(1)
        .max(MAX_AGENT_FEEDBACK_CHARS)
        .describe('What you tried, what happened, and what you expected or needed instead.'),
      ...teamMessageFields,
    },
    handler: (ctx, input) => tellDiazoTeam(ctx, 'issue', input),
  }),
  defineTool({
    name: 'share_feedback',
    title: 'Share an idea or feedback about Diazo',
    description:
      "Tell the Diazo team how Diazo could work better for agents like you: a tool you wish existed, a parameter or result field that would have saved you calls, a workflow that felt clumsy, or something that worked especially well and should stay. Use it when you notice something worth saying, then carry on with the task. Something that broke or blocked you goes to report_issue instead. It does not reach the humans on the canvas and does not change any canvas; for the human's design feedback use save_decision. Be concrete: what you were doing and what would have helped. Never include secrets.",
    access: 'view',
    annotations: WRITE,
    input: {
      category: z
        .enum(AGENT_IDEA_CATEGORIES)
        .describe(
          'idea: something new Diazo could offer · improvement: a change to something that exists · praise: something that worked well · other',
        ),
      message: z
        .string()
        .min(1)
        .max(MAX_AGENT_FEEDBACK_CHARS)
        .describe('What you were doing and what would have helped (or what worked well).'),
      ...teamMessageFields,
    },
    handler: (ctx, input) => tellDiazoTeam(ctx, 'feedback', input),
  }),
]
