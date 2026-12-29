import { execTool, settleComments } from '../server/resident.ts'
import type { Actor, ElementComment } from '../shared/types.ts'

/* What a run of Diazo does with a comment, without the run: its two tool calls, for real. */

export type DiazoRun = Parameters<typeof execTool>[3]

export const diazoRun = (): DiazoRun => ({
  mutatedFrames: new Set(),
  sourceFrames: new Set(),
  verificationFrames: new Set(),
  verifiedFrames: new Set(),
  rewriteDrafts: new Map(),
  vision: false,
  imagesGenerated: 0,
  repliedThreads: new Set(),
  awaitingThreads: new Set(),
  tokenWrites: 0,
  arrangeWrites: 0,
})

/** One tool call, and the words it answers with. */
export async function diazoCalls(
  name: 'reply_to_comment' | 'resolve_comment',
  input: Record<string, unknown> & { comment_id: string },
  { canvasId, by, run }: { canvasId: string; by: Actor; run: DiazoRun },
): Promise<string> {
  const { content } = await execTool({ type: 'tool_use', id: 'call', name, input }, canvasId, by, run)
  return typeof content === 'string' ? content : JSON.stringify(content)
}

/** It says what it changed on each comment and closes it, then its run ends well. */
export async function diazoSolves(canvasId: string, comments: ElementComment[], by: Actor, said = 'Bigger now.') {
  const run = diazoRun()
  for (const c of comments) {
    const comment_id = c.parentId ?? c.id
    await diazoCalls('reply_to_comment', { comment_id, text: said }, { canvasId, by, run })
    await diazoCalls('resolve_comment', { comment_id }, { canvasId, by, run })
  }
  settleComments(canvasId, comments, by, { ok: true, summary: said }, run)
}
