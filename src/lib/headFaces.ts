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

/* What the head needs beside the word in Share, at its fullest: the button of the
   column, one face, 1600%, 99+ comments and Play, with their air. `tight` takes
   some air out of the buttons. */
const HEAD_NEEDS = { loose: 244, tight: 215 }

/** How Share goes in a head this wide: its word, its word with less air in the
 *  buttons, or a glyph. The width and the language say it, never the zoom, the
 *  comments or who is here, so that nothing slides when those change. */
export function shareFit(headWidth: number, wordWidth: number): 'loose' | 'tight' | 'glyph' {
  const room = headWidth - wordWidth
  if (room >= HEAD_NEEDS.loose) return 'loose'
  return room >= HEAD_NEEDS.tight ? 'tight' : 'glyph'
}
