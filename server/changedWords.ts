import { changesOf, lastOf, type KnownChange } from '../shared/changedThings.ts'
import { isTogether } from '../shared/commentThings.ts'
import { oneLine, quoted } from '../shared/markWords.ts'
import type { ElementComment } from '../shared/types.ts'
import * as actions from './actions.ts'

/**
 * What an agent reads of who changed the thing of a comment since. The name is what its
 * owner typed, so it is quoted, on one line. Nobody is given an account.
 */

/** The change of each thing: none for one that is not in its page, or in one being written. */
function changesNow(comment: ElementComment): Array<KnownChange | undefined> {
  const left = actions.whichLeft(comment)
  return changesOf(comment, ({ frameId }, i) => !!left[i] || actions.isDrawnInPieces(frameId))
}

const told = (change: KnownChange | undefined) =>
  change ? { changedSince: { by: oneLine(change.by), at: change.at } } : {}

/** For the JSON of a comment: its last change. */
export const changedSince = (comment: ElementComment) => told(lastOf(changesNow(comment)))

/** The same for each of its things, in their order. */
export const eachChangedSince = (comment: ElementComment) => changesNow(comment).map(told)

/** In words, a line each: for the whole comment, or for each thing of one on several. */
export function changedLines(comment: ElementComment): string[] {
  const changes = changesNow(comment)
  if (!isTogether(comment)) return lastOf(changes) ? [`  Changed since by ${whoAndWhen(lastOf(changes)!)}.`] : []
  return changes.flatMap((change, i) => {
    const { text, tag } = comment.targets![i]!
    return change
      ? [`  ${text ? quoted(text) : oneLine(tag ?? 'A thing')} changed since by ${whoAndWhen(change)}.`]
      : []
  })
}

/** For the request that Diazo gets: an answer is about the things of the first comment. */
export function changedNote(comment: ElementComment): string {
  const root = (comment.parentId && actions.findComment(comment.parentId)) || comment
  return changedLines(root)
    .map((line) => `\n${line}`)
    .join('')
}

const whoAndWhen = ({ by, at }: KnownChange) =>
  `${quoted(by)}, ${new Date(at).toISOString().slice(0, 16).replace('T', ' ')} UTC`
