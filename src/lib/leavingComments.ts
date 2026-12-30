import { fieldsOf, onThings, thingFields, type ThingFields } from '../../shared/commentThings'
import type { MarkInk } from '../../shared/reviewInk'
import type { ElementComment } from '../../shared/types'
import type { Things } from './commentQueue'

/** The comments their author deleted here. Whatever the room says of one meanwhile,
 *  this page does not show it again (store.ts), until the deletion is undone. */
export const leavingComments = new Set<string>()

/** The new words of comments the server has, by their id, until it has the words too.
 *  This page shows them in place of what the room says, which is `saved` (store.ts). */
export const unsentWords = new Map<string, { text: string; saved: string }>()

/* the same for what a comment is on: all its things, and what the room said of them */
const unsentThings = new Map<string, { things: Things; saved: ThingFields }>()

/** What the server does not have yet of what a comment is on; undefined once it has it all.
 *  `comment` is what this page shows; what it shows now is the answer. */
export function sayThings(comment: ElementComment, things: Things | undefined): ElementComment {
  const before = unsentThings.get(comment.id)
  if (before?.things === things) return comment
  const asSaved = before ? onThings(comment, before.saved) : comment
  if (!things) unsentThings.delete(comment.id)
  else unsentThings.set(comment.id, { things, saved: fieldsOf(asSaved) })
  return things ? onThings(asSaved, thingFields(asSaved, things)) : asSaved
}

/** A comment that the room says, on the things its author has it on here. */
export function withUnsentThings(comment: ElementComment): ElementComment {
  const unsent = unsentThings.get(comment.id)
  if (!unsent) return comment
  unsent.saved = fieldsOf(comment)
  return onThings(comment, thingFields(comment, unsent.things))
}

/** Things that wait for a comment the room has not said yet. */
export function holdThings(id: string, things: Things | undefined) {
  if (!things) unsentThings.delete(id)
  else if (unsentThings.get(id)?.things !== things) unsentThings.set(id, { things, saved: {} })
}

/* the same for the ink of a sketch that took one more stroke */
const unsentInk = new Map<string, { ink: MarkInk; saved: MarkInk | undefined }>()

/** Its ink with the strokes that the server does not have yet; undefined once it has them. */
export function sayInk(comment: ElementComment, ink: MarkInk | undefined): ElementComment {
  const before = unsentInk.get(comment.id)
  if (!before && !ink) return comment
  const saved = before?.saved ?? comment.ink
  if (ink) unsentInk.set(comment.id, { ink, saved })
  else unsentInk.delete(comment.id)
  return { ...comment, ink: ink ?? saved }
}

/** A comment that the room says, with the strokes its author drew here. */
export function withUnsentInk(comment: ElementComment): ElementComment {
  const unsent = unsentInk.get(comment.id)
  if (!unsent) return comment
  unsent.saved = comment.ink
  return { ...comment, ink: unsent.ink }
}

/** Strokes that wait for a comment the room has not said yet, or a comment that is let go of. */
export function holdInk(id: string, ink: MarkInk | undefined) {
  if (ink) unsentInk.set(id, { ink, saved: undefined })
  else unsentInk.delete(id)
}
