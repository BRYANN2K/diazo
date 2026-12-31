import { thingsOf } from '../../shared/commentThings'
import type { MarkTarget } from '../../shared/reviewInk'
import { canvasPages } from '../../shared/pages'
import { IS_MAC } from './actions/chords'
import { clientToWorld, frameAtPoint, placeOfClick, type Point } from './commentMove'
import { frameOf, isKeptSketch, mayChange, toggleThing, useKept, type ClickPlace, type Kept } from './keptComments'
import { setFull, writtenComment } from './markWindow'
import { useStore } from './store'

/**
 * Shift and a click with Mark: one thing more in the comment one is writing, or one less
 * (docs/DESIGN.md, "What one draws"). The window and the pen both ask `commentToAddTo` of
 * a press before they do anything else, so that the one does not close what the other adds to.
 */

/** What stands over the page and is not a pin: the pen does not draw in it. */
export const isWindow = (target: Element) =>
  !!target.closest('[data-comment-ui]') && !target.closest('[data-comment-pin]')

/** What has a press of its own among what the pen goes over: a ruler, a button in the line over a frame. */
export const OWN_PRESS = '[data-ruler], [data-frame-title] button'

/** The frame whose name is there. */
export const nameUnder = (target: Element) => target.closest<HTMLElement>('[data-frame-title]')?.dataset.frameTitle

type Press = Pick<PointerEvent, 'target' | 'clientX' | 'clientY' | 'shiftKey' | 'ctrlKey' | 'button' | 'isPrimary'>

/** The comment that this press adds a thing to: the one whose window is open, when Shift is
 *  held over its own frame. Null for any other press, which is then an ordinary one. */
export function commentToAddTo(e: Press): Kept | null {
  const { tool, panMode, canvas, activePageId } = useStore.getState()
  if (tool !== 'mark' || panMode || !canvas || !e.shiftKey || e.button !== 0 || !e.isPrimary) return null
  if (IS_MAC && e.ctrlKey) return null
  const target = e.target as Element
  if (!target.closest('.stage') || isWindow(target) || target.closest(OWN_PRESS)) return null
  const kept = writtenComment()
  /* its own pin is on the last thing that was clicked: a second click there is for that thing */
  const pin = target.closest<HTMLElement>('[data-comment-pin]')?.dataset.commentPin
  if (pin && pin !== kept?.queue.view().id) return null
  const on = kept && frameOf(kept)
  /* a sketch is about no thing */
  if (!kept || !on || isKeptSketch(kept)) return null
  const pageId = activePageId ?? canvasPages(canvas)[0]!.id
  const under = nameUnder(target) ?? frameAtPoint(canvas, pageId, clientToWorld(e.clientX, e.clientY))?.id
  return under === on ? kept : null
}

/** What was clicked, with all that was read of it. None when its frame did not answer. */
function clickedThing(place: ClickPlace): MarkTarget | undefined {
  if (place.selector === 'body' && !place.targets?.length) return undefined
  const [thing] = thingsOf(place)
  /* an id may be in the document before it is in what is saved, so its path goes with it */
  return thing && { ...thing, ...(place.selector ? { selector: place.selector } : {}) }
}

/* two quick clicks are two things, in the order of the clicks */
let last: Promise<void> = Promise.resolve()

/** Add what is at this point of the page, or take it out. `named` is the frame whose name
 *  was clicked. */
export function addThingAt(kept: Kept, at: Point, named: string | undefined): Promise<void> {
  last = last.then(() => add(kept, at, named)).catch(console.error)
  return last
}

async function add(kept: Kept, at: Point, named: string | undefined) {
  const { canvas } = useStore.getState()
  if (canvas?.id !== kept.canvasId) return
  /* the thing under a stroke is known a moment after it is drawn */
  const [place] = await Promise.all([placeOfClick(canvas, kept.pageId, at, named), kept.drawing?.read])
  const thing = clickedThing(place)
  const isHere = useKept.getState().list.some((row) => row.kept === kept && !row.gone)
  if (!thing || !isHere || place.frameId !== frameOf(kept) || !mayChange(kept)) return
  if (isKeptSketch(kept)) return
  setFull(toggleThing(kept, thing) === 'full')
}
