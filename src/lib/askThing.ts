/**
 * What a request written beside it is about: one element, some frames, or a page. An
 * element is known by its `data-doop-id`, never by its place in the frame: delete the
 * second of three cards and the third has its place. Pure.
 */
import type { Canvas, Frame } from '../../shared/types'
import { elementIdSelector } from '../../shared/elementId'
import { canvasPages } from '../../shared/pages'
import { askSelection, type AskPick, type AskSelection } from './askContext'
import { elementIdAt, findMarked, markElement, type ElementMark } from './layers'

export interface ElementThing {
  kind: 'element'
  frameId: string
  /** its place now */
  selector: string
  /** null until it has one */
  id: string | null
  /** null for what a script made: the saved frame does not hold it */
  mark: ElementMark | null
}

export type AskThing =
  ElementThing | { kind: 'frames'; ids: readonly string[] } | { kind: 'page'; canvasId: string; id: string }

export interface Picked {
  canvas: Canvas | null
  selectedIds: readonly string[]
  selectedElement: { frameId: string; selector: string } | null
  activePageId: string | null
}

const frameOf = (canvas: Canvas, id: string): Frame | undefined => canvas.frames.find((frame) => frame.id === id)

/** The element at this place, as this save of its frame has it. */
export function elementThing({ id: frameId, html }: Pick<Frame, 'id' | 'html'>, selector: string): ElementThing {
  return { kind: 'element', frameId, selector, id: elementIdAt(html, selector), mark: markElement(html, selector) }
}

/** What is picked: the last element when there are several, the frames, or else the open page. */
export function pickedThing({ canvas, selectedIds, selectedElement, activePageId }: Picked): AskThing | null {
  if (!canvas) return null
  const within = selectedElement && frameOf(canvas, selectedElement.frameId)
  if (selectedElement && within) return elementThing(within, selectedElement.selector)
  const ids = canvas.frames.filter((frame) => selectedIds.includes(frame.id)).map((frame) => frame.id)
  if (ids.length) return { kind: 'frames', ids }
  return { kind: 'page', canvasId: canvas.id, id: activePageId ?? canvasPages(canvas)[0]!.id }
}

/** Whether it is still what is picked. */
export function isPicked(thing: AskThing, { canvas, selectedIds, selectedElement, activePageId }: Picked): boolean {
  if (!canvas) return false
  if (thing.kind === 'element') return !!selectedElement && samePlace(thing, selectedElement, canvas)
  if (selectedElement && frameOf(canvas, selectedElement.frameId)) return false
  if (thing.kind === 'page') return !selectedIds.length && (activePageId ?? canvasPages(canvas)[0]!.id) === thing.id
  const there = selectedIds.filter((id) => frameOf(canvas, id))
  return there.length === thing.ids.length && there.every((id) => thing.ids.includes(id))
}

function samePlace(thing: ElementThing, at: { frameId: string; selector: string }, canvas: Canvas): boolean {
  if (at.frameId !== thing.frameId) return false
  if (at.selector === thing.selector) return true
  /* moved in its frame, and picked there already */
  return !!thing.id && elementIdAt(frameOf(canvas, at.frameId)!.html, at.selector) === thing.id
}

/** The thing as this canvas has it now, or null when it was deleted. A frame that is
 *  being drawn proves nothing: `drawing` leaves its elements as they were. */
export function follow(thing: AskThing, canvas: Canvas, drawing: (frameId: string) => boolean): AskThing | null {
  if (thing.kind === 'page') return canvasPages(canvas).some((page) => page.id === thing.id) ? thing : null
  if (thing.kind === 'frames') {
    const ids = thing.ids.filter((id) => frameOf(canvas, id))
    if (ids.length === thing.ids.length) return thing
    return ids.length ? { kind: 'frames', ids } : null
  }
  const frame = frameOf(canvas, thing.frameId)
  if (!frame) return null
  if (drawing(frame.id) || (!thing.id && !thing.mark)) return thing
  const selector = findMarked(frame.html, thing.id, thing.mark)
  if (!selector) return null
  const mark = markElement(frame.html, selector)
  return { ...thing, selector, mark }
}

/** Whether words written about `kept` are about `thing`, which is in `html` now. */
export function isSameThing(kept: AskThing, thing: AskThing, html: (frameId: string) => string): boolean {
  if (kept.kind === 'page') return thing.kind === 'page' && kept.canvasId === thing.canvasId && kept.id === thing.id
  if (kept.kind === 'frames')
    return (
      thing.kind === 'frames' && kept.ids.length === thing.ids.length && kept.ids.every((id) => thing.ids.includes(id))
    )
  if (thing.kind !== 'element' || kept.frameId !== thing.frameId) return false
  if (kept.id && thing.id) return kept.id === thing.id
  return findMarked(html(kept.frameId), kept.id, kept.mark) === thing.selector
}

export interface AskTargets {
  selection?: AskSelection
  picks: AskPick[]
}

/** What goes with the request, by the same rules as the field of Agent; the page goes
 *  as if one had named it with `@`. */
export function askTargets(thing: AskThing, canvas: Canvas): AskTargets {
  if (thing.kind === 'page') {
    const page = canvasPages(canvas).find(({ id }) => id === thing.id)
    return { picks: page ? [{ kind: 'page', id: page.id, name: page.name }] : [] }
  }
  const element = thing.kind === 'element' ? thing : null
  const selection = askSelection({
    frames: canvas.frames,
    selectedIds: thing.kind === 'frames' ? thing.ids : [],
    selectedElement: element && { frameId: element.frameId, selector: element.selector },
    components: canvas.components,
  })
  return selection ? { selection, picks: [] } : { picks: [] }
}

/** The same, once the element is to be found by its id wherever it goes. */
export function byId(targets: AskTargets, id: string | null): AskTargets {
  const { selection } = targets
  if (!id || selection?.kind !== 'element') return targets
  return { ...targets, selection: { ...selection, selector: elementIdSelector(id) } }
}
