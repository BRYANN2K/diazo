/* The unsent words of the line beside what is picked, parked in the browser under
   `doop:beside-draft:<userId>:<canvasId>:<thing>`. Whose they are, how long they stay
   and when they go is parkedWords.ts.

   Which leave first when there are too many: those over thirty days, then on one canvas
   the things written about longest ago, beyond THINGS_KEPT, then the canvases written on
   longest ago, beyond CANVASES_KEPT. The drafts of Agent have a shelf of their own, and
   none of them leaves for these. */
import type { AskPick } from './askContext'
import type { AskThing } from './askThing'
import { SHELVES, wordsShelf, type Parked } from './parkedWords'

/** things that keep their words on one canvas */
export const THINGS_KEPT = 24
/** canvases that keep any */
export const CANVASES_KEPT = 12

export interface BesideDraft extends Parked {
  picks: AskPick[]
  /** the request that was tried with these words (askBeside.ts) */
  tried: { id: string; text: string; extras: string } | null
  /** how many pictures went with them: a browser keeps none */
  pictures: number
}

const canvasOf = (name: string) => name.split(':', 1)[0]!

const shelf = wordsShelf<BesideDraft>(SHELVES.beside, (fresh, writing) => {
  const seats = new Map<string, number>()
  if (writing !== undefined) seats.set(canvasOf(writing), 1)
  return fresh.filter(({ name }) => {
    const canvas = canvasOf(name)
    const taken = seats.get(canvas)
    if (taken === undefined ? seats.size >= CANVASES_KEPT : taken >= THINGS_KEPT) return false
    seats.set(canvas, (taken ?? 0) + 1)
    return true
  })
})

/** What the thing is called on the shelf: by its own id, never by its place. Null for an
 *  element that has none yet. */
function nameOf(canvasId: string, thing: AskThing): string | null {
  if (thing.kind === 'page') return `${canvasId}:p:${thing.id}`
  if (thing.kind === 'frames') return `${canvasId}:f:${[...thing.ids].sort().join(',')}`
  return thing.id && `${canvasId}:e:${thing.frameId}:${thing.id}`
}

export function readBesideDraft(canvasId: string, thing: AskThing): BesideDraft | null {
  const name = nameOf(canvasId, thing)
  const draft = name && shelf.read(name)
  if (!draft) return null
  const { text, at, picks, tried, pictures } = draft
  /* an entry of another version of the app may lack one */
  return { text, at, picks: Array.isArray(picks) ? picks : [], tried: tried ?? null, pictures: pictures || 0 }
}

/** Words that are only spaces are none. */
export function writeBesideDraft(canvasId: string, thing: AskThing, draft: BesideDraft): void {
  const name = nameOf(canvasId, thing)
  if (!name) return
  if (draft.text.trim()) shelf.write(name, draft)
  else shelf.clear(name)
}

export function clearBesideDraft(canvasId: string, thing: AskThing): void {
  const name = nameOf(canvasId, thing)
  if (name) shelf.clear(name)
}
