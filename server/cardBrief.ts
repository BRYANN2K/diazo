import { roleName } from '../shared/agents.ts'
import type { AgentTask } from '../shared/types.ts'
import { pipelineOf } from './actions.ts'
import { store } from './store.ts'

/**
 * A board card as the agent working it reads it: the request, where it sits
 * in its pipeline, the frame or element it is scoped to, the reference images
 * attached and the library references approved with its plan. The resident
 * reads it in its prompt, an outside agent in claim_card's result; only the
 * tool names differ.
 */

export interface BriefTools {
  /** the tool that shows a frame as an image */
  screenshot: string
  /** how to open a library reference that lives on another canvas */
  openReference: string
}

export const RESIDENT_BRIEF_TOOLS: BriefTools = {
  screenshot: 'screenshot_frame',
  openReference: 'get_frame_html or screenshot_frame with its canvas_id',
}

export const MCP_BRIEF_TOOLS: BriefTools = {
  screenshot: 'get_frame_screenshot',
  openReference: 'get_frame or get_frame_screenshot with its frame_id',
}

/** A card asked from a selection is about THAT frame or element: the agent
 *  edits it in place instead of delivering something new elsewhere. */
export function describeCardScope(scope: AgentTask['scope']): string {
  if (!scope) return ''
  const f = store.getFrame(scope.frameId)
  if (!f) {
    /* the target is gone: say so rather than letting the request run
       canvas-wide against something the human never pointed at */
    return `\n  This request was scoped to frame ${scope.frameId}, which has since been deleted. Do not redesign anything else in its place: call set_status explaining that the frame it was about no longer exists, and finish.`
  }
  const where = `frame ${f.id} ("${f.name}")`
  if (!scope.selector) {
    return `\n  Scoped to ${where}: the request is about this frame. Edit it in place (edit_frame_html or set_frame_html); do not create a new frame unless the request explicitly asks for one.`
  }
  return (
    `\n  Scoped to the element \`${scope.selector}\` inside ${where}: the request is about this element. ` +
    `Call get_frame to read its HTML, change that element (and only what it needs) with edit_frame_html, and keep the rest of the frame as it is.`
  )
}

/** One card in the agent's words, as a list item ("- from Ann: …"). */
export function cardBrief(card: AgentTask, tools: BriefTools): string {
  const pipeline = pipelineOf(card)
  const stage = Math.min(card.stage ?? 0, pipeline.length - 1)
  const route =
    pipeline.length > 1
      ? ` [stage ${stage + 1} of ${pipeline.length}: ${pipeline.map(roleName).join(' → ')}` +
        (stage > 0 ? `; earlier stages have already run — build on what they left]` : `]`)
      : ''
  const attached = (card.attachments ?? [])
    .map((id) => {
      const f = store.getFrame(id)
      return f ? `${f.id} ("${f.name}")` : null
    })
    .filter(Boolean)
  const refs =
    attached.length > 0
      ? `\n  Attached reference images, already on the canvas as frames: ${attached.join(', ')}. ` +
        `Call ${tools.screenshot} on each BEFORE designing and build from what you see. ` +
        `They are source material — leave them as they are and deliver in a separate frame.`
      : ''
  const libRefs = (card.references ?? [])
    .map((r) => `"${r.label}" (canvas_id=${r.canvasId}, frame_id=${r.frameId})`)
    .join(', ')
  const libBlock = libRefs
    ? `\n  Library references the humans approved with the plan — this screen's design base, not optional inspiration: ${libRefs}. ` +
      `Open each BEFORE designing (${tools.openReference}) and build from what is actually there.`
    : ''
  return `- from ${card.queuedBy}: "${card.status}"${route}${describeCardScope(card.scope)}${refs}${libBlock}`
}
