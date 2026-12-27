import { compactFrameHtml } from '../componentActions.ts'
import { componentWriteNotes } from '../componentTools.ts'
import { withoutSetBy } from '../../shared/sliders.ts'
import { ESCAPED_HTML_NOTE, looksEscapedHtml } from '../escapedHtml.ts'
import type { Frame } from '../../shared/types.ts'
import { withNotesFirst } from './reply.ts'

/* The notes a frame write carries back over MCP, and the find-and-replace both callers edit a frame with. */

/** What MCP tells an agent after it changed a design it has not looked at yet. */
export const REVIEW_NUDGE =
  'You have not seen this design yet. Call get_frame_screenshot on it now, judge it against the review checkpoints (fit, spacing, hierarchy, contrast, alignment, realism), and fix any issues before moving on.'

type Reply = { content: { type: 'text' | 'image'; [k: string]: unknown }[] }

/** Tells an agent its markup arrived escaped — actions.ts already decoded it. */
export function withEscapeNote<T extends Reply>(result: T, sent: string): T {
  if (looksEscapedHtml(sent)) result.content.push({ type: 'text' as const, text: ESCAPED_HTML_NOTE })
  return result
}

/** What a frame write could not do with components, and components it redrew by hand. */
export function withComponentNotes<T extends Reply>(result: T, frame: Frame, options?: { review?: boolean }): T {
  return withNotesFirst(result, componentWriteNotes(frame, options))
}

/**
 * Find and replace exactly once in a frame, in the form get_frame shows it
 * first (instances as <doop-use>): an agent copies from that, else from the
 * expanded HTML. Not found, or found more than once, gives the count.
 */
export function replaceOnce(frame: Frame, find: string, replace: string): { html: string } | { occurrences: number } {
  const compact = compactFrameHtml(frame)
  const sources = new Set([compact, withoutSetBy(frame.html), frame.html])
  for (const source of sources) {
    const count = source.split(find).length - 1
    if (count === 1) return { html: source.replace(find, () => replace) }
    if (count > 1) return { occurrences: count }
  }
  return { occurrences: 0 }
}
