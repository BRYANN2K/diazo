import { create } from 'zustand'
import { commentPlace, type CommentPlace, type Placed } from '../../shared/commentPlace'
import { elementCommentPosition } from '../../shared/comments'
import type { MarkTarget } from '../../shared/reviewInk'
import type { Canvas, ElementComment } from '../../shared/types'
import type { Point } from './commentMove'
import { hasLeftPage, isUnsettled } from './goneThing'
import { useSolvedPins } from './solvedPins'
import { useStore } from './store'

/**
 * Where the things that have a comment are in their frames, as the frames say it
 * (`doop:things-at`, src/lib/frameRuntime.ts): the top left of each, in the px of
 * its frame. Null is a thing that is no longer there. A frame that has not said
 * anything yet is not in it, and its pins stand on the point that was saved.
 */
type ThingsAt = Readonly<Record<string, Point | null>>

export const useThings = create<{ byFrame: Readonly<Record<string, ThingsAt>> }>(() => ({ byFrame: {} }))

type PlacedComment = Placed &
  Pick<ElementComment, 'elementId' | 'elementOrigin'> &
  Partial<Pick<ElementComment, 'id' | 'snippet' | 'claimedBy' | 'failedAt' | 'resolvedAt'>> & {
    targets?: readonly MarkTarget[]
  }

/* where each one was when it was last there: a page that is being written loses its things
   for a while, and their pins wait */
const lastSeen = new Map<string, Point>()
const keyOf = (frameId: string, elementId: string) => `${frameId} ${elementId}`

export function setThings(frameId: string, at: ThingsAt) {
  for (const [id, point] of Object.entries(at)) if (point) lastSeen.set(keyOf(frameId, id), point)
  useThings.setState(({ byFrame }) => ({ byFrame: { ...byFrame, [frameId]: at } }))
}

/** Where a comment is now, for whatever draws it, aims at it or stands beside it.
 *  Null when the canvas has no place for it: its thing is in the page, and the frame does
 *  not show it. One that left the page has a place all the same. */
export function placeOf(
  canvas: Pick<Canvas, 'id' | 'pages' | 'frames'>,
  comment: PlacedComment,
  byFrame = useThings.getState().byFrame,
): CommentPlace | null {
  const { frameId, elementId } = comment
  if (!frameId || !elementId) return commentPlace(canvas, comment, cornerFor(canvas, comment))
  const thing = byFrame[frameId]?.[elementId]
  if (thing) return commentPlace(canvas, comment, elementCommentPosition(comment, thing) ?? undefined)
  if (thing === null && isUnsettled(comment, useStore.getState().streams)) {
    const last = lastSeen.get(keyOf(frameId, elementId))
    return commentPlace(canvas, comment, (last && elementCommentPosition(comment, last)) ?? undefined)
  }
  if (thing === null && !hasLostItsPin(canvas, comment)) return null
  return commentPlace(canvas, comment, cornerFor(canvas, comment))
}

/** Whether the thing that has the pin left the page. A comment on several may have others. */
const hasLostItsPin = (canvas: Pick<Canvas, 'frames'>, comment: PlacedComment): boolean => {
  const { frameId, elementId } = comment
  return hasLeftPage(canvas, frameId && elementId ? { frameId, elementId } : comment)
}

/* the pins of one corner stand side by side, a pin and a little air apart */
const CORNER = 16
const PIN_STEP = 28

/** The place of a comment with no point of its own, once its thing has left: the top left
 *  corner of its frame, after the ones that are there already. */
function cornerFor(canvas: Pick<Canvas, 'frames'>, comment: PlacedComment): Point | undefined {
  const { id, frameId, x } = comment
  const isLost = (c: PlacedComment) => c.frameId === frameId && c.x === undefined && hasLostItsPin(canvas, c)
  const frame = frameId && x === undefined ? canvas.frames.find((f) => f.id === frameId) : undefined
  if (!frame || !isLost(comment)) return undefined
  /* the black pins stand in the same row: none hides another */
  const solved = useSolvedPins.getState().ids
  const there = useStore
    .getState()
    .comments.filter((c) => !c.parentId && (!c.resolvedAt || solved.has(c.id)) && isLost(c))
    .sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1))
  const place = Math.max(
    0,
    there.findIndex((c) => c.id === id),
  )
  const inRow = Math.max(1, Math.floor((frame.width - CORNER) / PIN_STEP))
  return { x: CORNER + (place % inRow) * PIN_STEP, y: CORNER + Math.floor(place / inRow) * PIN_STEP }
}
