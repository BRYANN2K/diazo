import { isTaken } from '../../shared/comments'
import { hasLeft, readPage, readSnippet } from '../../shared/pageThings'
import type { Canvas, ElementComment } from '../../shared/types'
import { layerAt, layerName } from './layers'
import { useStore } from './store'

/**
 * A comment whose thing left the page. It is read in the HTML that the page holds, as the
 * server does (shared/pageThings.ts), so the line comes and goes with the thing itself.
 */

type Frames = Pick<Canvas, 'frames'>
type Streams = Readonly<Record<string, unknown>>
type Told = Parameters<typeof hasLeft>[0]

/** Whether none of its things is in its page. One that is being written, or whose HTML has
 *  not come yet, says nothing. */
export const hasLeftPage = ({ frames }: Frames, comment: Told, streams: Streams = {}): boolean =>
  hasLeft(comment, (frameId) => {
    const frame = frames.find((f) => f.id === frameId)
    if (!frame) return null
    return frame.htmlDeferred || frameId in streams ? undefined : readPage(frame.html)
  })

/** Whether an agent may still put the thing back: it writes the page, or has the comment. */
export const isUnsettled = (
  comment: Pick<ElementComment, 'frameId' | 'claimedBy' | 'failedAt' | 'resolvedAt'>,
  streams: Streams,
): boolean => isTaken(comment) || (comment.frameId !== undefined && comment.frameId in streams)

/** Whether the list and the thread say that the thing is not here any more. */
export const useIsGone = (comment: ElementComment): boolean =>
  useStore(
    ({ canvas, streams }) =>
      !!canvas && !comment.resolvedAt && !isTaken(comment) && hasLeftPage(canvas, comment, streams),
  )

/** The name a thing had, for a comment that kept no facts of it: the one Layers would give
 *  to the HTML it had, else its tag and its words. */
export function nameOfGone({ targets, snippet }: Pick<ElementComment, 'targets' | 'snippet'>): string {
  const layer = snippet ? layerAt(snippet, 'body > *') : null
  if (layer) return layerName(layer)
  const [first] = targets ?? []
  const { tag, text } = first?.tag ? first : readSnippet(snippet)
  return [tag, text && `“${text}”`].filter(Boolean).join(' ')
}
