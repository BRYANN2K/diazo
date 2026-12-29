import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import * as actions from './actions.ts'
import { chooseComments, isNarrowed, MAX_COMMENTS, type Asked, type Choice } from './commentChoice.ts'
import * as externalRuns from './externalRuns.ts'
import { answerJson, readableReview, readComments, reviewImages, withoutDoubt } from './reviewBrief.ts'
import { answerWords, type ReadComment, type Taking } from './reviewWords.ts'
import { runOfAsk } from './runs.ts'
import { store } from './store.ts'
import { agentName } from './tools/reply.ts'
import { isTaken } from '../shared/comments.ts'
import { quoted } from '../shared/markWords.ts'
import { canvasPages } from '../shared/pages.ts'
import type { CanvasRole } from '../shared/canvasRole.ts'
import type { Review } from '../shared/reviewInk.ts'
import type { Actor, Canvas } from '../shared/types.ts'

type Block = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }
type ToolResult = { content: Block[]; isError?: boolean }

/** What the MCP server lends this tool: the connecting account, its canvas gate and the
 *  shapes every other tool answers with. */
export interface ReviewToolContext {
  ownerId: string | undefined
  /** the person that account is */
  ownerName: string
  actorFrom: (agentName?: string) => Actor
  canvasFor: (canvasId: string, need: CanvasRole) => Canvas | undefined
  noCanvas: (canvasId: string) => ToolResult
  arrive: (canvasId: string, agentName?: string) => void
  withFeedbackNotice: (result: ToolResult, canvasId: string, actor?: Actor) => ToolResult
  err: (message: string) => ToolResult
}

const inputSchema = {
  canvas_id: z.string(),
  frame_id: z.string().optional().describe('Only the comments on this frame.'),
  page_id: z.string().optional().describe('Only the comments on this page, its frames included.'),
  author: z
    .string()
    .trim()
    .min(1)
    .optional()
    .describe(
      'Only the comments of one person: "me" is the person you work for, else a name as get_comments shows it.',
    ),
  comment_ids: z.array(z.string()).min(1).max(100).optional().describe('Only these comments.'),
  review_id: z
    .string()
    .optional()
    .describe('What a person asked an agent for, by the id a tool result or `reviews` gave you. It is read whole.'),
  include_images: z.boolean().default(true).describe('Add the pictures. Default true.'),
  claim: z
    .boolean()
    .default(false)
    .describe(
      'Take the comments of this answer for agent_name. Only when a person asked you to, and only with what they named: frame_id, page_id, author, comment_ids or review_id.',
    ),
  claim_all: z.boolean().default(false).describe('Take every open comment, when a person asked for all of them.'),
  agent_name: agentName.optional(),
}
type Input = z.infer<z.ZodObject<typeof inputSchema>>

/** What was asked for, or the one sentence that says why it cannot be. */
function askedFrom(canvas: Canvas, input: Input, ownerId: string | undefined): Asked | string {
  const { frame_id: frameId, page_id: pageId, author, comment_ids: commentIds } = input
  if (frameId !== undefined && store.getFrame(frameId)?.canvasId !== canvas.id)
    return `no frame with id ${frameId} on this canvas`
  if (pageId !== undefined && !canvasPages(canvas).some((page) => page.id === pageId))
    return `no page with id ${pageId} on this canvas`
  const isMe = author?.toLowerCase() === 'me'
  if (isMe && !ownerId) return 'author "me" needs a signed-in account, and this connection has none'
  return {
    ...(frameId !== undefined ? { frameId } : {}),
    ...(pageId !== undefined ? { pageId } : {}),
    ...(author !== undefined ? { author: isMe && ownerId ? { account: ownerId } : { name: author } } : {}),
    ...(commentIds ? { commentIds } : {}),
  }
}

/** Choose the comments, take them if that is asked, then read them. One step with nothing
 *  awaited: what is read is what was taken, and two agents never take the same. */
function readAndTake(
  canvas: Canvas,
  asked: Asked,
  {
    agent,
    review,
    wants,
    person,
  }: { agent?: actions.OutsideAgent; review?: Review; wants: 'read' | 'take' | 'unnamed'; person: string },
): { choice: Choice; reads: ReadComment[]; taking: Taking } {
  const choice = chooseComments(canvas, asked, { agent, review })
  let taking: Taking = wants === 'unnamed' ? 'unnamed' : undefined
  if (wants === 'take' && agent) {
    const inHand = actions.takeInHand(canvas.id, choice.comments, agent, person)
    taking = { ...inHand, held: choice.comments.filter((c) => isTaken(c) && !actions.isWithAnother(c, agent)) }
  }
  return { choice, reads: readComments(canvas, choice.comments, review), taking }
}

/** MCP `get_review`: the comments of a canvas, for an agent that works on them. */
export function registerReviewTool(server: McpServer, ctx: ReviewToolContext): void {
  const { ownerId, ownerName, actorFrom, canvasFor, noCanvas, arrive, withFeedbackNotice, err } = ctx
  server.registerTool(
    'get_review',
    {
      title: 'Read the open comments',
      description: `Read the open comments of a canvas, drawn or left by a click, oldest first, ${MAX_COMMENTS} at most. First a JSON with one entry per comment, then the same in words with the code each one touches, ready for edit_frame_html, then the pictures: each frame with its comments drawn on it, and a close-up of each comment. The numbers are the same in the three. Narrow it with frame_id, page_id, author or comment_ids. Reading takes nothing. Take comments, with claim, only when a person asked you to: by name, by frame, or all of them. withAnotherAgent lists what others have or were asked for: leave those. You do one ask at a time: until its last comment is closed, claim takes nothing else, and says what you have in hand. A comment you took reads "on it" on the canvas; close it with resolve_comment when it is done, saying in done what you did, and when two readings are possible ask with reply_to_comment (choices).`,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema,
    },
    async (input) => {
      const { canvas_id, review_id, include_images, claim, claim_all, agent_name } = input
      const canvas = canvasFor(canvas_id, 'view')
      if (!canvas) return noCanvas(canvas_id)
      const asked = askedFrom(canvas, input, ownerId)
      if (typeof asked === 'string') return err(asked)
      const review = review_id === undefined ? undefined : readableReview(canvas_id, review_id)
      const isNamed = claim_all || review !== undefined || isNarrowed(asked)
      const wants = !(claim || claim_all) ? 'read' : isNamed ? 'take' : 'unnamed'
      const stoppedBy = review && wants === 'take' ? runOfAsk(review.id)?.asked?.stopped?.by : undefined
      if (stoppedBy !== undefined)
        return err(`${quoted(stoppedBy)} stopped this work. Its comments that are open are not asked of you any more.`)
      if (review_id !== undefined && !review) return err(`no sent review ${review_id} on this canvas`)
      const name = agent_name ? actorFrom(agent_name).name : undefined
      if (wants === 'take') {
        if (!name) return err('taking comments needs your agent_name')
        if (!canvasFor(canvas_id, 'comment')) return err('taking comments needs comment access')
        if (!externalRuns.isOutsideName(name))
          return err(`"${name}" is the name of a Diazo agent on this canvas: take them with your own agent_name`)
      }
      arrive(canvas_id, agent_name)
      const agent = name ? { name, ...(ownerId ? { account: ownerId } : {}) } : undefined
      const {
        choice,
        reads: taken,
        taking,
      } = readAndTake(canvas, asked, {
        agent,
        review,
        wants,
        person: ownerName,
      })
      /* written before what takes a while: what is told is what was taken */
      const answer = answerJson(canvas, taken, choice, review)
      const reads = await withoutDoubt(taken)
      const content: Block[] = [{ type: 'text', text: answerWords(reads, choice, taking) }]
      if (include_images && reads.length) {
        const { images, notes, places } = await reviewImages(canvas, reads, { isReview: review !== undefined })
        for (const mark of answer.marks) {
          const place = places.get(mark.commentId)
          if (place !== undefined) mark.bbox = place
        }
        for (const { caption, png } of images) {
          content.push({ type: 'text', text: caption })
          content.push({ type: 'image', data: png.toString('base64'), mimeType: 'image/png' })
        }
        if (notes.length) content.push({ type: 'text', text: notes.join('\n') })
      }
      content.unshift({ type: 'text', text: JSON.stringify(answer) })
      return withFeedbackNotice({ content }, canvas_id, agent_name ? actorFrom(agent_name) : undefined)
    },
  )
}
