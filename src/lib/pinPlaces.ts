import { create } from 'zustand'
import { commentPlace, type CommentPlace, type Placed } from '../../shared/commentPlace'
import { elementCommentPosition } from '../../shared/comments'
import type { Canvas, ElementComment } from '../../shared/types'
import type { Point } from './commentMove'

/**
 * Where the things that have a comment are in their frames, as the frames say it
 * (`doop:things-at`, src/lib/frameRuntime.ts): the top left of each, in the px of
 * its frame. Null is a thing that is no longer there. A frame that has not said
 * anything yet is not in it, and its pins stand on the point that was saved.
 */
type ThingsAt = Readonly<Record<string, Point | null>>

export const useThings = create<{ byFrame: Readonly<Record<string, ThingsAt>> }>(() => ({ byFrame: {} }))

export function setThings(frameId: string, at: ThingsAt) {
  useThings.setState(({ byFrame }) => ({ byFrame: { ...byFrame, [frameId]: at } }))
}

type PlacedComment = Placed & Pick<ElementComment, 'elementId' | 'elementOrigin'>

/** Where a comment is now, for whatever draws it, aims at it or stands beside it.
 *  Null when the canvas has no place for it. */
export function placeOf(
  canvas: Pick<Canvas, 'id' | 'pages' | 'frames'>,
  comment: PlacedComment,
  byFrame = useThings.getState().byFrame,
): CommentPlace | null {
  const { frameId, elementId } = comment
  const thing = frameId && elementId ? byFrame[frameId]?.[elementId] : undefined
  if (thing === null) return null
  return commentPlace(canvas, comment, (thing && elementCommentPosition(comment, thing)) ?? undefined)
}
