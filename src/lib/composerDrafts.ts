/* The Ask field's unsent text, parked per account and canvas in the browser.

   The live draft lives in the store (`composerDrafts`), which a reload, a hard
   navigation or a desktop relaunch forgets; this module mirrors it into localStorage
   under `doop:composer-draft:<userId>:<canvasId>` so the composer gets its text back
   on the next mount. Whose it is, how long it stays and when it goes is
   parkedWords.ts. A draft longer than MAX_PARKED_CHARS stays in memory only. */
import { SHELVES, wordsShelf } from './parkedWords'

/** at most this many canvases keep a parked draft */
const MAX_KEPT_DRAFTS = 50
/** a draft past this length is not parked: a huge paste is not rewritten
 *  after every typing pause */
export const MAX_PARKED_CHARS = 20_000

/* the most recently touched canvases, the one being written among them */
const shelf = wordsShelf(SHELVES.composer, (fresh, writing) =>
  fresh.slice(0, writing === undefined ? MAX_KEPT_DRAFTS : MAX_KEPT_DRAFTS - 1),
)

/** The draft parked for a canvas by the signed-in account, or null when
 *  there is none worth keeping. A write still inside the debounce window
 *  counts: it is the freshest copy. */
export const readComposerDraft = (canvasId: string): string | null => shelf.read(canvasId)?.text ?? null

/** Park the draft. An empty text is a clear, not a write, and so is one past
 *  MAX_PARKED_CHARS, so a shorter parked copy cannot come back in its place. */
export function writeComposerDraft(canvasId: string, text: string): void {
  if (!text || text.length > MAX_PARKED_CHARS) shelf.clear(canvasId)
  else shelf.write(canvasId, { text, at: Date.now() })
}

/** The line is in, or the field was emptied: the parked copy goes at once. */
export const clearComposerDraft = (canvasId: string): void => shelf.clear(canvasId)

/** Drop what is unreadable, empty, over-age or beyond the MAX_KEPT_DRAFTS most recently
 *  touched canvases. */
export const pruneComposerDrafts = (): void => shelf.prune()
