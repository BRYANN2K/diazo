import type { MovePlace } from '../../shared/commentFacts'
import { FRAME_COMMENT_SELECTOR } from '../../shared/comments'
import type { ComponentDef } from '../../shared/components'
import {
  isImageElementHtml,
  roundBox,
  type InkBox,
  type InkElement,
  type InkPoint,
  type MarkTarget,
  type TargetRelation,
} from '../../shared/reviewInk'
import {
  readClick,
  type StrokeFrame,
  type StrokeReading,
  type StrokeThing,
  type TextPiece,
} from '../../shared/strokeWords'
import type { Frame } from '../../shared/types'
import type { Backdrop } from './backdrop'
import { isCanvasElement } from './drawing'

/**
 * What a frame says about the things under a stroke or a click
 * (src/lib/frameThingsRuntime.ts), turned into what a comment keeps of them. The
 * document of a frame is not ours, so its answer is read field by field.
 */

/** One thing, as the runtime measured it. */
export interface FrameThing extends Omit<StrokeThing, 'component' | 'ground'> {
  /** what it paints under its own words, and what is behind it */
  ground?: Backdrop
  backdrop?: Backdrop
  componentId?: string
  /** it has a background or an edge that shows */
  drawn?: boolean
  /** the start of its HTML */
  snippet?: string
}

type Named = Pick<ComponentDef, 'id' | 'name'>

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

const isBox = (value: unknown): value is InkBox =>
  isRecord(value) && isNumber(value.x) && isNumber(value.y) && isNumber(value.width) && isNumber(value.height)

const isPiece = (value: unknown): value is TextPiece =>
  isRecord(value) && typeof value.text === 'string' && isBox(value.box)

const textIn = (value: unknown): string | undefined => (typeof value === 'string' && value ? value : undefined)

const paintIn = (value: unknown): Backdrop | undefined =>
  value === null || typeof value === 'string' ? value : undefined

function thingIn(value: unknown): FrameThing | null {
  if (!isRecord(value) || !isBox(value.box) || typeof value.tag !== 'string' || typeof value.selector !== 'string')
    return null
  const { box, tag, selector, parent, text, fontSize, lines, words, holds } = value
  return {
    parent: isNumber(parent) ? parent : -1,
    selector,
    tag,
    text: textIn(text) ?? '',
    box,
    ground: paintIn(value.ground),
    backdrop: paintIn(value.backdrop),
    elementId: textIn(value.elementId),
    snippet: textIn(value.snippet),
    name: textIn(value.name),
    componentId: textIn(value.componentId),
    role: textIn(value.role),
    label: textIn(value.label),
    placeholder: textIn(value.placeholder),
    ...(isNumber(fontSize) ? { fontSize } : {}),
    ...(isNumber(holds) ? { holds } : {}),
    ...(Array.isArray(lines) ? { lines: lines.filter(isBox) } : {}),
    ...(Array.isArray(words) ? { words: words.filter(isPiece) } : {}),
    ...(value.inline === true ? { inline: true } : {}),
    ...(value.drawn === true ? { drawn: true } : {}),
    ...(value.picture === true ? { picture: true } : {}),
    ...(value.sharesId === true ? { sharesId: true } : {}),
    ...(isNumber(value.alike) ? { alike: value.alike } : {}),
    ...(value.fixed === true ? { fixed: true } : {}),
  }
}

/** The things of an answer, or null when it is not one. They name each other by their
 *  place in the list, so one that cannot be read spoils it. */
export function frameThings(answer: unknown): FrameThing[] | null {
  if (!Array.isArray(answer)) return null
  const things = answer.map(thingIn)
  return things.every((thing) => thing !== null) ? things : null
}

/** The same things as a stroke is read over them. */
export const strokeThings = (things: readonly FrameThing[], components: readonly Named[] = []): StrokeThing[] =>
  things.map(({ ground: _ground, backdrop: _backdrop, componentId, drawn, snippet: _snippet, ...thing }) => {
    const component = componentId && components.find((c) => c.id === componentId)?.name
    return { ...thing, ...(component ? { component } : {}), ...(drawn ? { ground: true } : {}) }
  })

const anchorOf = ({ elementId, selector }: Pick<InkElement, 'elementId' | 'selector'>) =>
  elementId ? { elementId } : { selector }

/** The way to a thing that is drawn on. Its id may be on several, so its path goes with it. When
 *  it is, that is said too: the others may be gone by the time the server has the drawing. */
const wayTo = ({
  elementId,
  selector,
  sharesId,
  alike,
}: InkElement): Pick<MarkTarget, 'elementId' | 'selector' | 'idWas' | 'alike'> => ({
  ...(elementId ? { elementId } : {}),
  selector,
  ...(sharesId ? { idWas: 'shared' } : {}),
  ...(alike ? { alike } : {}),
})

function thingTarget(frameId: string, thing: InkElement, relation: TargetRelation): MarkTarget {
  const { tag, text, box } = thing
  return {
    ...{ frameId, kind: 'element', relation, ...wayTo(thing), tag },
    ...(text ? { text } : {}),
    bbox: roundBox(box),
  }
}

/** A frame as a whole, as the target of a comment. */
export const wholeFrame = (
  { id, width, height }: Pick<StrokeFrame, 'id' | 'width' | 'height'>,
  relation: TargetRelation,
): MarkTarget => ({
  ...{ frameId: id, kind: 'element', relation, selector: FRAME_COMMENT_SELECTOR, tag: FRAME_COMMENT_SELECTOR },
  bbox: roundBox({ x: 0, y: 0, width, height }),
})

function placeOf({ facts, beside }: StrokeReading, things: readonly InkElement[]): MovePlace | undefined {
  const other = beside === undefined ? undefined : things[beside]
  if (!other || facts.does !== 'move') return undefined
  const side = facts.where === 'top' || facts.where === 'above' ? 'over' : 'under'
  const { tag, text, box } = other
  return { side, ...anchorOf(other), tag, ...(text ? { text } : {}), bbox: roundBox(box) }
}

/** The facts go on the first target, and none is made for them: with nothing under a
 *  stroke there is nothing to keep. */
export function withFacts(
  [first, ...rest]: readonly MarkTarget[],
  { facts }: StrokeReading,
  goes?: MovePlace,
): MarkTarget[] {
  return first ? [{ ...first, facts, ...(goes ? { goes } : {}) }, ...rest] : []
}

/** What a stroke or a click is about, in a frame whose things were measured: what moves
 *  is the first, so it is the one that gets an id. */
export function readTargets(
  frameId: string,
  reading: StrokeReading,
  things: readonly InkElement[],
  relation: TargetRelation,
): MarkTarget[] {
  const targets = reading.things.map((i) => thingTarget(frameId, things[i]!, relation))
  return withFacts(targets, reading, placeOf(reading, things))
}

/* ---- a click ---- */

/** What the runtime says of the thing under a click, and of what is round it. */
export interface PickedThing extends Pick<InkElement, 'selector' | 'elementId'> {
  snippet: string
  tag?: string
  text?: string
  rect?: InkPoint
  about?: unknown
}

/** What a comment left by a click is on. No `thing` is the frame as a whole. */
export interface ClickedOn {
  thing?: { selector: string; elementId?: string; snippet: string; origin?: InkPoint }
  /** none when the frame did not say what is there: the comment has then no facts */
  targets: MarkTarget[]
}

const asClicked = ({ selector, elementId, snippet, rect }: PickedThing): ClickedOn['thing'] => ({
  selector,
  ...(elementId ? { elementId } : {}),
  snippet,
  ...(rect ? { origin: { x: rect.x, y: rect.y } } : {}),
})

/** The frame at the corner of the canvas and straight, so that its px are the canvas's. */
const inItsOwnPx = ({ id, name, width, height, htmlDeferred, html }: Frame): StrokeFrame => ({
  ...{ id, name, x: 0, y: 0, width, height },
  ...(!htmlDeferred && isImageElementHtml(html) ? { image: true } : {}),
  ...(!htmlDeferred && isCanvasElement(html) ? { alone: true } : {}),
})

/**
 * What a click is about. The browser says what is on top there, `hit` (null is the
 * ground of the frame); one comments on the whole of it: the button and not its label,
 * the page and not a box that nobody sees.
 */
export function clickedOn(frame: Frame, hit: PickedThing | null, components?: readonly Named[]): ClickedOn {
  const own = inItsOwnPx(frame)
  const scene = { frame: own, frames: [own], zoom: 1 }
  if (!hit) {
    const reading = readClick(null, scene)
    return { targets: reading ? withFacts([wholeFrame(own, 'points')], reading) : [] }
  }
  const about = isRecord(hit.about) ? hit.about : {}
  const things = frameThings(about.things)
  const at = isRecord(about.at) && isNumber(about.at.x) && isNumber(about.at.y) ? about.at : null
  const reading =
    things &&
    at &&
    readClick({ x: at.x as number, y: at.y as number }, { ...scene, things: strokeThings(things, components) })
  if (!reading) return { thing: asClicked(hit), targets: [] }
  if (reading.facts.does === 'page') return { targets: withFacts([wholeFrame(own, 'points')], reading) }
  const found = things[reading.things[0] ?? -1]
  /* an image or a shape alone on the canvas is one thing, whatever was hit in it */
  if (!found) return { thing: asClicked(hit), targets: withFacts([wholeFrame(own, 'points')], reading) }
  const targets = readTargets(frame.id, reading, things, 'points')
  if (found.selector === hit.selector) return { thing: asClicked(hit), targets }
  const { selector, elementId, snippet = '', box } = found
  return { thing: asClicked({ selector, elementId, snippet, rect: box }), targets }
}
