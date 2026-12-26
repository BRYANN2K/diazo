/* Which faces the head at the right shows (docs/design/interface.md, "The
   editor"). The rest of the head never gives way, so the faces have what it
   leaves: one place of 24px at least. */

export const FACE = 24
export const FACE_GAP = 6
const FACES_MAX = 4

/** How many places of a face fit in `room` px: never less than one. */
export function facePlaces(room: number): number {
  return Math.max(1, Math.floor((room + FACE_GAP) / (FACE + FACE_GAP)))
}

export interface FoldedFaces<T> {
  shown: T[]
  /** who the number stands for: the rest, or everybody when it is alone */
  folded: T[]
}

/** The first people as faces, four at most, and the rest in a number. The number
 *  takes a place too. `keepNumber`: its list is open, so it holds its place even
 *  when everybody would fit. */
export function foldFaces<T>(people: readonly T[], places: number, keepNumber = false): FoldedFaces<T> {
  if (!keepNumber && people.length <= Math.min(places, FACES_MAX)) return { shown: [...people], folded: [] }
  const faces = Math.max(0, Math.min(FACES_MAX, places - 1, people.length - 1))
  return { shown: people.slice(0, faces), folded: people.slice(faces) }
}

/** A figure in a small place: past 99, "99+". */
export const upTo99 = (count: number): string => (count > 99 ? '99+' : `${count}`)
