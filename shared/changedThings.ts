import type { MarkTarget, ThingChange } from './reviewInk.ts'
import { isSketch } from './sketch.ts'
import type { ElementComment } from './types.ts'

/**
 * Who changed the things of a comment since somebody commented on them. The server notes it
 * in each of its `targets` (server/changedThings.ts); the browser and the agents read it here.
 */

/** A change that somebody made, and one knows who. */
export type KnownChange = ThingChange & { by: string }

/** The change of each thing of a comment, in their order. `isAway` says which thing is not in
 *  its page, or in a page that is being written: nothing is said of that one. */
export function changesOf(
  comment: ElementComment,
  isAway: (target: MarkTarget, i: number) => boolean,
): Array<KnownChange | undefined> {
  if (comment.parentId || isSketch(comment)) return []
  return (comment.targets ?? []).map((target, i) => {
    const { changed } = target
    return changed?.by && !isAway(target, i) ? { ...changed, by: changed.by } : undefined
  })
}

/** The last of them. */
export const lastOf = (changes: ReadonlyArray<KnownChange | undefined>): KnownChange | undefined =>
  changes.reduce((last, one) => (one && (!last || one.at > last.at) ? one : last), undefined)
