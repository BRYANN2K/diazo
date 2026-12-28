import { create } from 'zustand'
import { factsIn, isWholeFrame, type MovePlace } from '../../shared/commentFacts'
import { FRAME_COMMENT_SELECTOR } from '../../shared/comments'
import { elementIdSelector } from '../../shared/elementId'
import { MAX_TARGETS } from '../../shared/strokeWords'
import { commentFrameId, isImageElementHtml, type MarkTarget } from '../../shared/reviewInk'
import type { Canvas, ElementComment, Frame } from '../../shared/types'
import { isCanvasElement } from './drawing'
import { useKept, type Kept } from './keptComments'
import { shownWindow, useMarkWindow } from './markWindow'
import { useOpenThread } from './openThread'
import { useStore } from './store'

/**
 * What the comment one writes or reads is about, frame by frame, for the thin line
 * round it (src/components/AboutLines.tsx). The window for two words and the thread are
 * never open together, so there is one list at a time. It is made of `targets` alone:
 * whatever adds a thing to a comment gives it its line.
 */

/** How the document of a frame finds a thing. By its id when it has one; by its path
 *  only as long as the tag and the words say that it is still the same. */
export interface ThingWay {
  byId?: string
  path?: string
  tag?: string
  text?: string
}

/** Where a thing moves: beside this one, or to an end of what holds them both. */
export interface MoveWay extends ThingWay {
  side: MovePlace['side']
  end?: true
}

export interface AboutInFrame {
  /** the frame as a whole, or an image or a shape alone on the canvas */
  whole?: true
  things: ThingWay[]
  /** where the first of them goes */
  goes?: MoveWay
}

export type OpenAbout = Readonly<Record<string, AboutInFrame>>

const NOTHING: OpenAbout = {}

/** What a comment says of itself, before and after the server has it. */
export interface Told extends Partial<Pick<ElementComment, 'frameId' | 'elementId' | 'snippet' | 'ink'>> {
  selector?: string
  targets?: readonly MarkTarget[]
}

type Anchor = Pick<MarkTarget, 'elementId' | 'selector' | 'tag' | 'text'>

const wayTo = ({ elementId, selector, tag, text }: Anchor): ThingWay => ({
  ...(elementId ? { byId: elementIdSelector(elementId) } : {}),
  ...(selector ? { path: selector } : {}),
  /* no words with a tag is a thing that says nothing, like an icon */
  ...(tag ? { tag, text: text ?? '' } : {}),
})

const isKnown = ({ byId, path }: ThingWay) => !!byId || !!path

/** One thing on the canvas, whatever is in it. */
const isAlone = ({ html, htmlDeferred }: Frame) => !htmlDeferred && (isImageElementHtml(html) || isCanvasElement(html))

/** The things of a comment, as targets. One from before it had any is on its element, or
 *  on its frame; a thing that left before the comment was saved is only known by its HTML. */
function targetsOf(told: Told): readonly MarkTarget[] {
  const { targets, elementId, selector, snippet, ink } = told
  if (targets?.length) return targets
  const frameId = commentFrameId(told)
  if (ink || !frameId || (!elementId && !selector && snippet)) return []
  const on = elementId ? { elementId } : { selector: selector || FRAME_COMMENT_SELECTOR }
  return [{ frameId, kind: 'element', relation: 'points', ...on, bbox: { x: 0, y: 0, width: 0, height: 0 } }]
}

/** The lines to draw for a comment. A thing that nothing can find again has none, and so
 *  does a comment off every frame, whose pin is enough. */
export function aboutOf(told: Told, frames: readonly Frame[]): OpenAbout {
  const about: Record<string, AboutInFrame> = {}
  const targets = targetsOf(told).slice(0, MAX_TARGETS)
  for (const [i, target] of targets.entries()) {
    const frame = frames.find((f) => f.id === target.frameId)
    if (!frame) continue
    const mine = (about[frame.id] ??= { things: [] })
    if (isWholeFrame(target) || isAlone(frame)) {
      mine.whole = true
      continue
    }
    const way = wayTo(target)
    if (!isKnown(way)) continue
    mine.things.push(way)
    const goes = i === 0 && goesTo(target)
    if (goes) mine.goes = goes
  }
  return about
}

function goesTo(first: MarkTarget): MoveWay | undefined {
  const { goes } = first
  const facts = factsIn([first])
  if (!goes || facts?.does !== 'move') return undefined
  const isEnd = facts.where === 'top' || facts.where === 'bottom'
  return { ...wayTo(goes), side: goes.side, ...(isEnd ? { end: true } : {}) }
}

/** What is saved, with the paths that this page knows: a thing takes its id when the
 *  comment is saved, a moment before the document of its frame has it. */
function withPaths(saved: readonly MarkTarget[] | undefined, drawn: readonly MarkTarget[] | undefined) {
  return saved?.map((target, i) => {
    const path = drawn?.[i]?.selector
    return path && isSameTarget(target, drawn[i]!) ? { ...target, selector: path } : target
  })
}

const isSameTarget = (a: MarkTarget, b: MarkTarget) =>
  a.frameId === b.frameId && a.tag === b.tag && a.text === b.text && a.bbox.x === b.bbox.x && a.bbox.y === b.bbox.y

/** What a comment being written is about: as it was drawn or clicked, then as it was saved. */
function toldOf(kept: Kept, saved: ElementComment | undefined): Told {
  const { drawing, place } = kept
  const drawn = drawing?.about.targets ?? place?.targets
  if (saved) return { ...saved, targets: withPaths(saved.targets, drawn) }
  return drawing ? { targets: drawing.about.targets } : { ...place, snippet: '' }
}

function openNow(canvas: Canvas | null, comments: readonly ElementComment[]): OpenAbout {
  if (!canvas) return NOTHING
  const kept = shownWindow(canvas.id, useMarkWindow.getState().open)
  const view = kept?.queue.view()
  if (view?.gone) return NOTHING
  const id = view?.id ?? useOpenThread.getState().id
  const saved = id === null ? undefined : comments.find((c) => c.id === id)
  const told = kept ? toldOf(kept, saved) : saved
  return told ? aboutOf(told, canvas.frames) : NOTHING
}

export const useOpenAbout = create<{ byFrame: OpenAbout }>(() => ({ byFrame: NOTHING }))

/* a frame that is dragged or a letter that is typed changes the canvas or the window many
   times a second: a list that says the same stays the same one, and nothing is drawn again */
let said = JSON.stringify(NOTHING)
function refresh() {
  const { canvas, comments } = useStore.getState()
  const byFrame = openNow(canvas, comments)
  const now = JSON.stringify(byFrame)
  if (now === said) return
  said = now
  useOpenAbout.setState({ byFrame })
}

useStore.subscribe((s, prev) => {
  if (s.canvas !== prev.canvas || s.comments !== prev.comments) refresh()
})
useMarkWindow.subscribe(refresh)
useOpenThread.subscribe(refresh)
/* the frame says what is under a stroke a moment after it is drawn */
useKept.subscribe(refresh)

/** The frames whose document has to say where something is. */
export const framesWithThings = (byFrame: OpenAbout): string[] =>
  Object.keys(byFrame).filter((id) => byFrame[id]!.things.length > 0)
