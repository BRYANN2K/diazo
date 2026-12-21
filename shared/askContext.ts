/**
 * What a person points at when they ask: frames, one element of a frame,
 * pages, and images they attached, which land on the canvas as reference
 * frames. The server checks it against the canvas (server/askContext.ts) and
 * keeps it with the line, by name, so a chip still reads once its frame is
 * gone.
 */

export const MAX_CONTEXT_FRAMES = 12
export const MAX_CONTEXT_PAGES = 8
/** The images one ask, one answer or one card carries. */
export const MAX_ATTACHMENTS = 4

/** What a request sends: ids of this canvas, checked before anything is kept. */
export interface AskContextInput {
  frames?: string[]
  /** `selector`: the element's path in the frame (frameRuntime cssPath) */
  element?: { frameId: string; selector: string }
  pages?: string[]
  /** the frames of the attached images */
  attachments?: string[]
}

/** A frame or a page, as it was called when the person pointed at it. */
export interface AskTarget {
  id: string
  name: string
}

export interface AskElement {
  frameId: string
  selector: string
  /** the element in a few words, as the Layers panel names it */
  label: string
}

export interface AskContext {
  frames?: AskTarget[]
  element?: AskElement
  pages?: AskTarget[]
  attachments?: AskTarget[]
}

/** What an ask hands to the design run (docs/runs.md, An ask that draws). */
export interface AskDesign {
  /** what to draw or change, in the agent's words */
  brief: string
  /** the frames it is about */
  frameIds: string[]
}

/** The frames a context is about, the attached references last. */
export function contextFrameIds(context: AskContext | undefined): string[] {
  if (!context) return []
  const { element, frames = [], attachments = [] } = context
  return [...new Set([...(element ? [element.frameId] : []), ...[...frames, ...attachments].map((frame) => frame.id)])]
}
