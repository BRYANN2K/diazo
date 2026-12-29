import type { Frame } from '../shared/types.ts'
import { sharedIdsIn } from './elementIds.ts'

/**
 * Which ids several elements of a frame had, and until when. A drawing that comes late, from
 * a tab that was offline or out of an undo, was made on a design that may be nowhere any more:
 * the history files no state inside a burst. So each write of a frame says it here. In memory:
 * what changed before a start of the server is not known.
 */

/** by frame, then by id: the last version where several had it */
const lastShared = new Map<string, Map<string, number>>()

/* every version from here on was written by this process, so its writes are all known */
const knownSince = Date.now()

/** A frame is about to have other HTML: `before` is what it is until then. */
export function noteSharedIds({ id, html, updatedAt }: Pick<Frame, 'id' | 'html' | 'updatedAt'>) {
  const shared = sharedIdsIn(html)
  if (!shared.size) return
  const known = lastShared.get(id) ?? new Map<string, number>()
  for (const elementId of shared) known.set(elementId, updatedAt)
  lastShared.set(id, known)
}

/** Whether an element had its id for itself on a version of its frame, and ever since until
 *  the last write. Undefined when that version is from before this process. */
export function idSince(frameId: string, elementId: string, version: number): 'own' | 'shared' | undefined {
  if ((lastShared.get(frameId)?.get(elementId) ?? -1) >= version) return 'shared'
  return version >= knownSince ? 'own' : undefined
}
