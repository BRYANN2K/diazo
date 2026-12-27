import { parse, parseFragment, type DefaultTreeAdapterTypes as Tree } from 'parse5'
import { ELEMENT_ID_ATTR, elementIdOf, isElementId, newElementId } from '../shared/elementId.ts'

/**
 * Stamping `data-doop-id` into a frame's source. The browser hands us the
 * positional CSS path of the element someone commented on or linked to (the
 * runtime's cssPath: `body:nth-of-type(1) > main:nth-of-type(1) > …`, or
 * `#id > …` from the nearest id); we resolve it against the stored HTML the
 * way a browser would and write the attribute into the start tag by source
 * offset, so nothing else in the document is re-serialized.
 */

export type Element = Tree.Element
type ParentNode = Tree.ParentNode

interface Step {
  tag: string
  nth: number
}

const STEP = /^([a-zA-Z][\w-]*)(?::nth-of-type\((\d+)\))?$/

/** CSS.escape's output back to the identifier: `\31 abc` → `1abc`, `\.` → `.`. */
function unescapeIdent(escaped: string): string {
  return escaped.replace(/\\([0-9a-fA-F]{1,6}) ?|\\(.)/g, (_, hex: string | undefined, char: string | undefined) => {
    if (!hex) return char ?? ''
    const code = parseInt(hex, 16)
    /* past U+10FFFF is not a character: CSS maps it to U+FFFD */
    return code > 0x10ffff ? '\ufffd' : String.fromCodePoint(code)
  })
}

function isElement(node: Tree.ChildNode): node is Element {
  return 'tagName' in node
}

function elementChildren(node: ParentNode): Element[] {
  return node.childNodes.filter(isElement)
}

function attr(el: Element, name: string): string | undefined {
  return el.attrs.find((a) => a.name === name)?.value
}

/** Every element below `node` in document order, without recursion: frame
 *  HTML is untrusted and may nest deeper than the call stack allows. */
function* walk(node: ParentNode): Generator<Element> {
  const stack: Element[] = elementChildren(node).reverse()
  for (let next = stack.pop(); next; next = stack.pop()) {
    yield next
    for (const child of elementChildren(next).reverse()) stack.push(child)
  }
}

/** Every element of a parsed page, in its order. */
export const elementsOf = (doc: Tree.Document): Iterable<Element> => walk(doc)

/** The `data-doop-id` of an element, when it has a valid one. */
export function idOf(el: Element): string | undefined {
  const id = attr(el, ELEMENT_ID_ATTR)
  return isElementId(id) ? id : undefined
}

function documentElement(doc: Tree.Document): Element | undefined {
  return elementChildren(doc).find((el) => el.tagName === 'html')
}

function findById(doc: Tree.Document, id: string): Element | undefined {
  for (const el of walk(doc)) if (attr(el, 'id') === id) return el
  return undefined
}

function findByElementId(doc: Tree.Document, id: string): Element | undefined {
  for (const el of walk(doc)) if (attr(el, ELEMENT_ID_ATTR) === id) return el
  return undefined
}

function nthOfType(parent: ParentNode, step: Step): Element | undefined {
  const sameTag = elementChildren(parent).filter((el) => el.tagName.toLowerCase() === step.tag)
  return sameTag[step.nth - 1]
}

/** The child steps of a path: split on `>`, except one escaped inside an
 *  identifier (`#a\>b`, as CSS.escape writes an id that holds a `>`). */
function splitPath(selector: string): string[] {
  const steps: string[] = []
  let current = ''
  for (let i = 0; i < selector.length; i++) {
    const char = selector[i]!
    if (char === '\\' && i + 1 < selector.length) {
      current += char + selector[++i]!
    } else if (char === '>') {
      steps.push(current.trim())
      current = ''
    } else current += char
  }
  steps.push(current.trim())
  return steps
}

function walkPath(from: ParentNode | undefined, steps: string[]): Element | undefined {
  let node: ParentNode | undefined = from
  for (const raw of steps) {
    if (!node) return undefined
    const match = STEP.exec(raw)
    if (!match) return undefined
    node = nthOfType(node, { tag: match[1]!.toLowerCase(), nth: match[2] ? Number(match[2]) : 1 })
  }
  return node && 'tagName' in node ? node : undefined
}

/** The element a runtime/Layers selector names in this document, or
 *  undefined when the path does not resolve or uses a shape we do not know. */
function resolve(doc: Tree.Document, selector: string): Element | undefined {
  const trimmed = selector.trim()
  const byId = elementIdOf(trimmed)
  if (byId) return findByElementId(doc, byId)
  const steps = splitPath(trimmed)
  const first = steps[0]
  if (!first) return undefined
  if (first.startsWith('#')) return walkPath(findById(doc, unescapeIdent(first.slice(1))), steps.slice(1))
  /* cssPath stops below <html>, so a path starts at body (or head); a
     client that sends a path from inside the body still resolves */
  const html = documentElement(doc)
  const fromRoot = walkPath(html, first.toLowerCase() === 'html' ? steps.slice(1) : steps)
  if (fromRoot) return fromRoot
  const body = html ? nthOfType(html, { tag: 'body', nth: 1 }) : undefined
  return walkPath(body, steps)
}

/** The element a selector names in a parsed document, for callers that hold the tree. */
export const resolveElement = resolve

function parseDocument(html: string): Tree.Document {
  return parse(html, { sourceCodeLocationInfo: true })
}

/** The `data-doop-id` already on the element a selector names, if any. */
export function elementIdAt(html: string, selector: string): string | undefined {
  const el = resolve(parseDocument(html), selector)
  const id = el ? attr(el, ELEMENT_ID_ATTR) : undefined
  return isElementId(id) ? id : undefined
}

export interface Stamped {
  /** the frame HTML with the attribute in place; unchanged when it was there already */
  html: string
  id: string
}

export interface StampOptions {
  /** the id to write, when the element has none; a fresh one by default */
  id?: string
  /** the live element's outerHTML excerpt (the runtime's probe snippet): the
   *  saved element must wear the same tag and every attribute the saved one
   *  has, or the path has drifted (a script put another element before it)
   *  and the stamp is refused rather than landing on the wrong element */
  like?: string
}

function textOf(node: ParentNode): string {
  let text = ''
  for (const child of node.childNodes) {
    if ('value' in child && child.nodeName === '#text') text += child.value
    else if ('childNodes' in child) text += textOf(child)
  }
  return text.replace(/\s+/g, ' ').trim()
}

/** What is written in an element, on one line. Without recursion, like `walk`. */
export function wordsIn(el: Element): string {
  let text = ''
  const stack: Tree.ChildNode[] = [...el.childNodes].reverse()
  for (let node = stack.pop(); node; node = stack.pop()) {
    if ('value' in node) text += node.value
    else if (isElement(node)) for (const child of [...node.childNodes].reverse()) stack.push(child)
  }
  return text.replace(/\s+/g, ' ').trim()
}

/** The attributes that identify an element, keyed by their qualified name
 *  in lower case so `xlink:href` and `textLength` read the same whether the
 *  markup was parsed as SVG or as plain HTML. The runtime's own live markers
 *  (`data-v-*`) and the id being stamped are not among them. */
export function identifyingAttrs(el: Element): Map<string, string> {
  const entries: Array<[string, string]> = []
  for (const a of el.attrs) {
    const name = `${a.prefix ? `${a.prefix}:` : ''}${a.name}`.toLowerCase()
    if (name !== ELEMENT_ID_ATTR && !name.startsWith('data-v-')) entries.push([name, a.value])
  }
  return new Map(entries)
}

/** Whether the element the path found in the saved HTML is the element the
 *  live document described: the same tag, the same attributes, and the same
 *  text unless the excerpt was cut short. The excerpt is parsed in the saved
 *  element's own context, so SVG content keeps its namespace. An excerpt
 *  whose start tag was cut off, or that does not parse to an element,
 *  cannot vouch, and is taken on trust. */
function matchesSnippet(el: Element, snippet: string): boolean {
  const context = el.parentNode && 'tagName' in el.parentNode ? el.parentNode : null
  const live = elementChildren(context ? parseFragment(context, snippet, {}) : parseFragment(snippet))[0]
  if (!live || !snippet.includes('>')) return true
  if (live.tagName.toLowerCase() !== el.tagName.toLowerCase()) return false
  const saved = identifyingAttrs(el)
  const seen = identifyingAttrs(live)
  if (saved.size !== seen.size || [...saved].some(([name, value]) => seen.get(name) !== value)) return false
  return snippet.endsWith('...') || textOf(live) === textOf(el)
}

/** Whether something else stands at the path of an element now. A path that leads
 *  nowhere is not that: a script may make the element. */
export function isAnotherElement(html: string, selector: string, like: string): boolean {
  const el = resolve(parseDocument(html), selector)
  return !!el && !matchesSnippet(el, like)
}

/** Whether what stands at a path has the tag and the first words that a browser saw there,
 *  whatever their case. */
export function standsAt(html: string, selector: string, { tag, text = '' }: { tag?: string; text?: string }): boolean {
  const el = resolve(parseDocument(html), selector)
  const bare = (words: string) => words.replace(/\s+/g, '').toLowerCase()
  return !!el && (!tag || el.tagName.toLowerCase() === tag) && bare(textOf(el)).startsWith(bare(text).slice(0, 40))
}

/** The tag and the words of an element, read in its excerpt, which may be cut short. */
export function describeSnippet(snippet: string): { tag: string; text: string } | undefined {
  const tag = /^\s*<([a-z][^\s/>]*)/i.exec(snippet)?.[1]
  return tag ? { tag: tag.toLowerCase(), text: textOf(parseFragment(snippet.replace(/\.{3}$/, ''))) } : undefined
}

/** Give the element a selector names a stable id: the one it carries, or a
 *  fresh one written into its start tag. Undefined when the selector does
 *  not resolve in this HTML (the live document had drifted, or a script made
 *  the element), the element found is not the one described by `like`, the
 *  element is an implied tag with no source of its own, or the stamped
 *  markup would not resolve the id (the start tag was malformed in a way
 *  the parser forgives but the stamp cannot repair). */
export function stampElementId(html: string, selector: string, opts: StampOptions = {}): Stamped | undefined {
  const doc = parseDocument(html)
  const el = resolve(doc, selector)
  if (!el) return undefined
  if (opts.like !== undefined && !matchesSnippet(el, opts.like)) return undefined
  const existing = attr(el, ELEMENT_ID_ATTR)
  if (isElementId(existing)) return { html, id: existing }
  const tag = el.sourceCodeLocation?.startTag
  if (!tag) return undefined
  const id = opts.id ?? newElementId()
  /* The attribute goes right after the last attribute the parser saw, or
     after the tag name: an unquoted value may end in `/` (`src=/a/b/`),
     which a `/>` check would mistake for self-closing and cut into. A stale
     attribute with a malformed value is cut out by its own source range,
     however it was spelled, rather than doubled. */
  const attrs = Object.values(el.sourceCodeLocation?.attrs ?? {})
  const stale = el.sourceCodeLocation?.attrs?.[ELEMENT_ID_ATTR]
  const insertAt = attrs.length ? Math.max(...attrs.map((a) => a.endOffset)) : tag.startOffset + 1 + el.tagName.length
  let open = html.slice(tag.startOffset, insertAt) + ` ${ELEMENT_ID_ATTR}="${id}"` + html.slice(insertAt, tag.endOffset)
  if (stale) {
    const from = stale.startOffset - tag.startOffset
    const to = stale.endOffset - tag.startOffset
    open = open.slice(0, from).replace(/\s+$/, '') + open.slice(to)
  }
  const next = html.slice(0, tag.startOffset) + open + html.slice(tag.endOffset)
  return hasElementId(next, id) ? { html: next, id } : undefined
}

/**
 * The batch twin of `stampElementId`: several elements of one parse get a
 * fresh `data-doop-id` each, every attribute written by source offset in a
 * single string pass, so the rest of the document comes through byte for
 * byte. Elements that already carry a valid id keep it; elements with no
 * start-tag source (implied tags) are skipped. Same stamp the comments path
 * writes — callers that need the ids in one shot (storyboard analysis) use
 * this instead of resolving a selector per element. `chosen` names the id an
 * element takes, in place of the one it has if it has one.
 */
export function stampElements(
  html: string,
  elements: readonly Element[],
  chosen?: ReadonlyMap<Element, string>,
): { html: string; ids: Map<Element, string>; freshIds: string[]; stamped: number } {
  const edits: { el: Element; id: string; start: number; end: number; text: string }[] = []
  const ids = new Map<Element, string>()
  const freshIds: string[] = []
  for (const el of elements) {
    /* one element listed twice would take two edits on the same offsets —
       the second overwrites the first and verification drops it: skip */
    if (ids.has(el)) continue
    const existing = attr(el, ELEMENT_ID_ATTR)
    const own = chosen?.get(el)
    if (!own && isElementId(existing)) {
      ids.set(el, existing)
      continue
    }
    const tag = el.sourceCodeLocation?.startTag
    if (!tag) continue
    const id = own ?? newElementId()
    freshIds.push(id)
    const attrs = Object.values(el.sourceCodeLocation?.attrs ?? {})
    const stale = el.sourceCodeLocation?.attrs?.[ELEMENT_ID_ATTR]
    const insertAt = attrs.length ? Math.max(...attrs.map((a) => a.endOffset)) : tag.startOffset + 1 + el.tagName.length
    let open =
      html.slice(tag.startOffset, insertAt) + ` ${ELEMENT_ID_ATTR}="${id}"` + html.slice(insertAt, tag.endOffset)
    if (stale) {
      const from = stale.startOffset - tag.startOffset
      const to = stale.endOffset - tag.startOffset
      open = open.slice(0, from).replace(/\s+$/, '') + open.slice(to)
    }
    edits.push({ el, id, start: tag.startOffset, end: tag.endOffset, text: open })
    ids.set(el, id)
  }
  /* start tags never overlap, so applying edits from the end of the
     document backwards keeps every other offset valid */
  const apply = (todo: typeof edits) => {
    let out = html
    for (const edit of [...todo].sort((a, b) => b.start - a.start)) {
      out = out.slice(0, edit.start) + edit.text + out.slice(edit.end)
    }
    return out
  }
  let out = apply(edits)
  /* stampElementId's safety net, batched: a start tag malformed in a way
     the parser forgives can take a stamp it cannot keep — verify every
     fresh id resolves in the written markup and drop the edits that did
     not take, rather than handing out an id nothing carries */
  let applied = edits.length
  if (freshIds.length > 0) {
    const written = new Set<string | undefined>()
    for (const el of walk(parseDocument(out))) written.add(attr(el, ELEMENT_ID_ATTR))
    const failed = edits.filter((edit) => !written.has(edit.id))
    if (failed.length > 0) {
      const lost = new Set(failed.map((edit) => edit.el))
      for (const edit of failed) {
        ids.delete(edit.el)
        freshIds.splice(freshIds.indexOf(edit.id), 1)
      }
      const kept = edits.filter((edit) => !lost.has(edit.el))
      applied = kept.length
      out = apply(kept)
    }
  }
  return { html: out, ids, freshIds, stamped: applied }
}

/** Whether a stamped element is still in the HTML. */
export function hasElementId(html: string, id: string): boolean {
  /* by the parsed attribute, whatever its quoting or case in the source */
  return findByElementId(parseDocument(html), id) !== undefined
}

/** The start of a piece of HTML, with no tag, no comment and no letter cut in two. */
export function cutStart(html: string, most: number): string {
  if (html.length <= most) return html
  const start = html.slice(0, most)
  const open = /<(?:!--(?:(?!-->)[\s\S])*|[/!]?[a-zA-Z](?:[^"'>]|"[^"]*"|'[^']*')*(?:"[^"]*|'[^']*)?|[/!]?)$/.exec(
    start,
  )
  return (open ? start.slice(0, open.index) : start).replace(/&[#\w]*$|[\ud800-\udbff]$/, '')
}

/** The start of the HTML of the element that has this id, as it is written. */
export function excerptOf(html: string, id: string, most: number): string | undefined {
  const place = findByElementId(parseDocument(html), id)?.sourceCodeLocation
  return place ? cutStart(html.slice(place.startOffset, place.endOffset), most) : undefined
}
