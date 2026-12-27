import { parse, type DefaultTreeAdapterTypes as Tree } from 'parse5'
import { compactFrameWithPlaces } from './componentActions.ts'
import { resolveElement } from './elementIds.ts'
import { elementIdSelector } from '../shared/elementId.ts'
import { isImageElementHtml } from '../shared/reviewInk.ts'
import type { Frame } from '../shared/types.ts'

/**
 * The code of the things that comments are about, as an agent can use it: a piece of
 * the HTML that `get_frame` gives, letter for letter, so that it goes to
 * `edit_frame_html` as it is.
 */

/** The most characters of code one comment gives. */
export const MAX_CODE = 2_000

/** What a comment kept of its thing. */
export interface ThingRef {
  elementId?: string
  /** the path of an old comment: whatever stands there now must still look like it */
  selector?: string
  tag?: string
  text?: string
  /** the comment it is in with others: they share what one comment gives */
  group?: string
}

export interface FoundThing {
  tag: string
  /** what is written in it, on one line, the start of it */
  text: string
  /** the name somebody gave it in Layers */
  given?: string
  /** what Layers says when nobody named it and it is not a text: "section.hero" */
  path: string
  /** nothing in it but words */
  isText: boolean
  code?: FoundCode
}

export interface FoundCode {
  /** where it starts in the HTML of `get_frame`; the first line is 1 */
  line: number
  /** empty when its first tag alone is longer than what one comment gives */
  html: string
  /** how long the whole of it is */
  length: number
  /** it is the `<doop-use>` that holds the thing */
  isInstance: boolean
  /** how often this piece is in the frame: `edit_frame_html` wants it once */
  times: number
}

const isElement = (node: Tree.ChildNode): node is Tree.Element => 'tagName' in node
const attr = (el: Tree.Element, name: string) => el.attrs.find((a) => a.name === name)?.value

/** The start of what is written in an element. */
function startOfText(el: Tree.Element, most: number): string {
  let text = ''
  const stack: Tree.ChildNode[] = [...el.childNodes].reverse()
  for (let node = stack.pop(); node && text.length < most * 4; node = stack.pop()) {
    if ('value' in node) text += node.value
    else if (isElement(node) && node.tagName !== 'script' && node.tagName !== 'style')
      stack.push(...[...node.childNodes].reverse())
  }
  return text.replace(/\s+/g, ' ').trim().slice(0, most)
}

/** Whether what stands at an old path is still the thing: the same tag, and the same
 *  first words, whatever their case, since the browser read them as they show. */
function looksLike(el: Tree.Element, thing: ThingRef): boolean {
  if (thing.tag && thing.tag.toLowerCase() !== el.tagName.toLowerCase()) return false
  if (!thing.text || attr(el, 'alt') === thing.text || attr(el, 'aria-label') === thing.text) return true
  const bare = (words: string) => words.replace(/\s+/g, '').toLowerCase()
  return bare(startOfText(el, 200)).startsWith(bare(thing.text).slice(0, 40))
}

/** The start of a piece of HTML, with no tag, no comment and no letter cut in two. */
export function cutHtml(html: string, most = MAX_CODE): string {
  if (html.length <= most) return html
  const start = html.slice(0, most)
  const open = /<(?:!--(?:(?!-->)[\s\S])*|[/!]?[a-zA-Z](?:[^"'>]|"[^"]*"|'[^']*')*(?:"[^"]*|'[^']*)?|[/!]?)$/.exec(
    start,
  )
  return (open ? start.slice(0, open.index) : start).replace(/&[#\w]*$|[\ud800-\udbff]$/, '')
}

function timesIn(html: string, piece: string): number {
  let times = 0
  for (let at = html.indexOf(piece); at >= 0; at = html.indexOf(piece, at + piece.length)) times++
  return times
}

/** How much of each piece fits when they share the code of one comment: a short one leaves
 *  its room to the others. */
export function sharesOf(lengths: readonly number[], most = MAX_CODE): number[] {
  const shares = lengths.map(() => 0)
  let left = most
  const shortFirst = lengths.map((length, i) => ({ length, i })).sort((a, b) => a.length - b.length)
  for (const [at, { length, i }] of shortFirst.entries()) {
    shares[i] = Math.min(length, Math.floor(left / (lengths.length - at)))
    left -= shares[i]!
  }
  return shares
}

/** Find things in a frame, which is read once however many there are. One that is not
 *  in the frame any more is undefined. The picture somebody pasted is not code. */
export function findThings(frame: Frame, things: readonly ThingRef[]): Array<FoundThing | undefined> {
  if (!things.length || isImageElementHtml(frame.html)) return things.map(() => undefined)
  const doc = parse(frame.html, { sourceCodeLocationInfo: true })
  const compact = compactFrameWithPlaces(frame)
  const pieces = things.map((thing) => {
    const byId = thing.elementId ? resolveElement(doc, elementIdSelector(thing.elementId)) : undefined
    const atPath = !thing.elementId && thing.selector ? resolveElement(doc, thing.selector) : undefined
    const el = byId ?? (atPath && looksLike(atPath, thing) ? atPath : undefined)
    if (!el) return undefined
    const id = attr(el, 'id')
    const firstClass = attr(el, 'class')?.trim().split(/\s+/)[0]
    const given = attr(el, 'data-doop-name')?.trim() || (attr(el, 'data-doop-drawing') && attr(el, 'data-name')?.trim())
    const text = startOfText(el, 80)
    const place = el.sourceCodeLocation
    const found: FoundThing = {
      tag: el.tagName,
      text,
      ...(given ? { given } : {}),
      path: `${el.tagName}${id ? `#${id}` : firstClass ? `.${firstClass}` : ''}`,
      isText: text !== '' && !el.childNodes.some((node) => isElement(node) && node.tagName !== 'br'),
    }
    if (!place) return { found }
    const { start, end, isInstance } = compact.placeOf(place.startOffset, place.endOffset)
    const line = compact.html.slice(0, start).split('\n').length
    return { found, whole: compact.html.slice(start, end), line, isInstance }
  })
  const room = things.map(() => MAX_CODE)
  for (const group of new Set(things.flatMap((thing) => thing.group ?? []))) {
    const mine = things.flatMap((thing, i) => (thing.group === group && pieces[i]?.whole ? [i] : []))
    sharesOf(mine.map((i) => pieces[i]!.whole!.length)).forEach((share, k) => (room[mine[k]!] = share))
  }
  return pieces.map((piece, i) => {
    if (!piece) return undefined
    const { found, whole, line, isInstance } = piece
    if (whole === undefined) return found
    const html = cutHtml(whole, room[i])
    return {
      ...found,
      code: { line, html, length: whole.length, isInstance, times: html ? timesIn(compact.html, html) : 0 },
    }
  })
}
