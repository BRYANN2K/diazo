import { parseFragment, serializeOuter, type DefaultTreeAdapterTypes } from 'parse5'
import { compactFrameWithPlaces } from './componentActions.ts'
import { attrOf, isElement, setAttr } from './componentEngine.ts'
import { lookOf } from './components.ts'
import { designOf } from './changedThings.ts'
import { elementsOf, idOf, type Element } from './elementIds.ts'
import { treeOf } from './keptThings.ts'
import { isWholeFrame } from '../shared/commentFacts.ts'
import { USE_TAG } from '../shared/components.ts'
import { ELEMENT_ID_ATTR } from '../shared/elementId.ts'
import type { Idea, IdeasQuestion } from '../shared/questions.ts'
import { isImageElementHtml } from '../shared/reviewInk.ts'
import type { Canvas, ElementComment, Frame } from '../shared/types.ts'

/**
 * The HTML of the two ideas that an agent gives for the thing of a comment (shared/questions.ts):
 * what is taken and why not, and the page once one of them is in it. Everything is read and
 * nothing is written here: neither a page nor a component changes when ideas come.
 */

type ParentNode = DefaultTreeAdapterTypes.ParentNode

export const MAX_IDEA_CHARS = 20_000

/* ---- the thing they are for ---- */

/** Why a comment can have no ideas. Undefined when it is about one thing of a page. `html` is the page
 *  it is on: an image alone on the canvas is a page with nothing else in it. */
export function whyNoIdeas(
  { targets = [], frameId, elementId, snippet }: ElementComment,
  html = '',
): string | undefined {
  if (isImageElementHtml(html) || targets.some((t) => t.kind === 'image-region'))
    return 'This comment is on an image, and an idea is for one thing of a page.'
  const isOnFrame = !targets.length && !!frameId && !elementId && !snippet
  if (isOnFrame || targets.some(isWholeFrame))
    return 'This comment is on a whole frame, and an idea is for one thing in it.'
  if (targets.length > 1) return 'This comment is on several things, and an idea is for one.'
  if (targets[0]?.idWas === 'shared')
    return 'Other things have had the id of this one, so nothing says which one it is.'
  if (targets.length ? !targets[0]!.elementId : !frameId || !elementId)
    return frameId || targets.length
      ? 'This comment is on nothing that is in the code of the frame.'
      : 'This comment is on the canvas, and an idea is for one thing of a page.'
  return undefined
}

/** The frame and the id of the one thing of a comment. */
export const thingIn = ({ targets, frameId, elementId }: ElementComment) => ({
  frameId: targets?.[0]?.frameId ?? frameId ?? '',
  elementId: targets?.[0]?.elementId ?? elementId ?? '',
})

/** Where an idea goes in a page. */
interface Place {
  /** the page as an agent reads it, with the piece that goes away */
  page: string
  start: number
  end: number
  piece: string
  /** the `data-doop-id` of that piece: the thing, or the component that holds it */
  id: string
}

const PAGE_ITSELF = new Set(['html', 'head', 'body'])

/** The place of a thing in its page. Undefined when it is not there, or is there twice. */
export function placeOf(frame: Frame, elementId: string): Place | undefined {
  const doc = treeOf(frame.html)
  const [el, another] = doc ? [...elementsOf(doc)].filter((one) => idOf(one) === elementId) : []
  const at = el?.sourceCodeLocation
  if (!el || another || !at || PAGE_ITSELF.has(el.tagName)) return undefined
  const compact = compactFrameWithPlaces(frame)
  const { start, end, isInstance } = compact.placeOf(at.startOffset, at.endOffset)
  const piece = compact.html.slice(start, end)
  const holder = isInstance ? rootOf(piece) : undefined
  return { page: compact.html, start, end, piece, id: (holder && attrOf(holder, 'id')) ?? elementId }
}

/** Whether what stands there is not what it was when the ideas came. */
export const isChangedSince = ({ piece }: Place, { was }: IdeasQuestion): boolean => designOf(piece) !== was

/* ---- what an agent gives ---- */

const elementKids = ({ childNodes }: ParentNode): Element[] => childNodes.filter(isElement)
const rootOf = (html: string): Element | undefined => elementKids(parseFragment(html))[0]

/** Every element of a piece, its first one too, and what is in a template. */
function* allIn(root: Element): Iterable<Element> {
  const stack = [root]
  for (let el = stack.pop(); el; el = stack.pop()) {
    yield el
    stack.push(...elementKids(el), ...('content' in el ? elementKids(el.content as ParentNode) : []))
  }
}

const NOT_IN_AN_IDEA = new Set(['style', 'script', 'link'])

/** Two ideas as an agent gives them, ready to be shown and taken, or why they are refused. */
export function readIdeas(
  given: readonly string[],
  { canvas, frame, elementId }: { canvas: Canvas; frame: Frame; elementId: string },
): { asks: IdeasQuestion } | { error: string } {
  if (given.length !== 2) return { error: `There are two ideas, no more and no fewer: this has ${given.length}.` }
  const place = placeOf(frame, elementId)
  const was = place && designOf(place.piece)
  if (!place || !was) return { error: 'The thing of this comment is not in the code of the frame any more.' }
  const read = given.map((html) => readIdea(html, { canvas, frame, place }))
  const wrong = read.findIndex((idea) => 'error' in idea)
  const [a, b] = read
  if (!a || !b || 'error' in a || 'error' in b)
    return { error: `Idea ${'AB'[wrong]}: ${(read[wrong] as { error: string }).error}` }
  if (designOf(a.html) === designOf(b.html)) return { error: 'The two ideas are the same.' }
  return { asks: { kind: 'ideas', choices: [], ideas: [a, b], place: place.id, was } }
}

function readIdea(
  given: string,
  { canvas, frame, place }: { canvas: Canvas; frame: Frame; place: Place },
): Idea | { error: string } {
  if (given.length > MAX_IDEA_CHARS)
    return { error: `it has ${given.length} characters, and ${MAX_IDEA_CHARS} at most.` }
  const { childNodes } = parseFragment(given)
  const roots = childNodes.filter(isElement)
  const [root] = roots
  const hasWords = childNodes.some((node) => node.nodeName === '#text' && 'value' in node && node.value.trim())
  if (!root || roots.length > 1 || hasWords)
    return { error: `it is one element, with nothing before it or after it. It has ${roots.length}.` }
  const banned = [...allIn(root)].find((el) => NOT_IN_AN_IDEA.has(el.tagName))
  if (banned) return { error: `it has no <${banned.tagName}>. Use style attributes and the classes of the page.` }
  giveIds(root, place)
  /* written again, so that a tag left open closes in the idea and not in the page */
  const html = serializeOuter(root)
  if (!html.includes(`<${USE_TAG}`)) return { html }
  const { issues, ...look } = lookOf(canvas, html, frame.html)
  if (issues[0] || !rootOf(look.html)) return { error: issues[0]?.message ?? 'its component draws nothing.' }
  return { html, look }
}

/** The idea has the id of the thing, and no other one that the thing does not have. */
function giveIds(root: Element, { piece, id }: Place) {
  const old = rootOf(piece)
  const own = new Set(old ? [...allIn(old)].flatMap((el) => idOf(el) ?? []) : [])
  own.delete(id)
  for (const el of allIn(root)) {
    const its = idOf(el)
    if (el === root || its === undefined || own.delete(its)) continue
    setAttr(el, ELEMENT_ID_ATTR, null)
  }
  const isUse = root.tagName === USE_TAG
  setAttr(root, isUse ? 'id' : ELEMENT_ID_ATTR, id)
  if (isUse) setAttr(root, ELEMENT_ID_ATTR, null)
}

/* ---- the one that is taken ---- */

/** The page with an idea in the place of the thing. What people and Diazo said of the thing, a
 *  name, a lock, a link, is on it still. */
export function pageWith({ page, start, end, piece }: Place, idea: Idea): string {
  const [old, root] = [rootOf(piece), rootOf(idea.html)]
  if (old && root && old.tagName !== USE_TAG && root.tagName !== USE_TAG)
    for (const { name, value } of old.attrs)
      if (name.startsWith('data-doop-') && attrOf(root, name) === undefined) setAttr(root, name, value)
  return page.slice(0, start) + (root ? serializeOuter(root) : idea.html) + page.slice(end)
}
