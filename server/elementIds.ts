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

/** The `data-doop-id` of an element, whoever wrote it: `newElementId` or a hand. The spaces
 *  around it are not part of it. */
export const idOf = (el: Element): string | undefined => attr(el, ELEMENT_ID_ATTR)?.trim() || undefined

function documentElement(doc: Tree.Document): Element | undefined {
  return elementChildren(doc).find((el) => el.tagName === 'html')
}

function findById(doc: Tree.Document, id: string): Element | undefined {
  for (const el of walk(doc)) if (attr(el, 'id') === id) return el
  return undefined
}

function findByElementId(doc: Tree.Document, id: string): Element | undefined {
  for (const el of walk(doc)) if (idOf(el) === id) return el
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

/** What a comment kept of its thing. */
export interface ThingRef {
  elementId?: string
  /** the path of an old comment: whatever stands there now must still look like it */
  selector?: string
  tag?: string
  text?: string
  /** for a drawing: the frame is still the one that was drawn on. A click does not say */
  isUnchanged?: boolean
  /** whether it had its id for itself: see `MarkTarget` */
  idWas?: 'own' | 'shared'
  /** the comment it is in with others: they share what one comment gives */
  group?: string
}

/** The start of what is written in an element. */
export function startOfText(el: Element, most: number): string {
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
export function looksLike(el: Element, thing: ThingRef): boolean {
  if (thing.tag && thing.tag.toLowerCase() !== el.tagName.toLowerCase()) return false
  if (!thing.text || attr(el, 'alt') === thing.text || attr(el, 'aria-label') === thing.text) return true
  const bare = (words: string) => words.replace(/\s+/g, '').toLowerCase()
  return bare(startOfText(el, 200)).startsWith(bare(thing.text).slice(0, 40))
}

/** Every element with an id, whoever wrote it. */
const holdersOf = (doc: Tree.Document, id: string | undefined) => [...walk(doc)].filter((el) => idOf(el) === id)

/** The element that has an id, whoever wrote it: `newElementId` or a hand. Several may have
 *  the same. For a drawing it is then the only one that looks like its thing, in the frame
 *  that was drawn on: after an edit, one that looks the same may be another. */
export function holderOf(doc: Tree.Document, id: string, thing: ThingRef): Element | 'several' | undefined {
  const holders = holdersOf(doc, id)
  if (thing.idWas === 'shared' && holders.length) return 'several'
  if (holders.length < 2 || thing.isUnchanged === undefined) return holders[0]
  const alike = thing.isUnchanged ? holders.filter((el) => looksLike(el, thing)) : []
  return alike.length === 1 ? alike[0] : 'several'
}

/** What `idAt` finds: `alike` is how many elements with the id look like the thing, itself too. */
interface IdAtPath {
  id: string
  isShared: boolean
  alike: number
}

/** The id of the element at a path, when it looks like this thing, and whether others have it. */
export function idAt(html: string, selector: string, thing: ThingRef): IdAtPath | undefined {
  const doc = parseDocument(html)
  const at = resolve(doc, selector)
  const id = at && looksLike(at, thing) ? idOf(at) : undefined
  if (!id) return undefined
  const holders = holdersOf(doc, id)
  return { id, isShared: holders.length > 1, alike: holders.filter((el) => looksLike(el, thing)).length }
}

/** The ids that several elements have. Read on every write of a frame, so its HTML is parsed
 *  only when the text of an id is there twice, which may also be in a script. */
export function sharedIdsIn(html: string): Set<string> {
  const seen = new Set<string>()
  const twice = new Set<string>()
  for (const [, double, single, bare] of html.matchAll(ID_IN_TEXT)) {
    const id = (double ?? single ?? bare ?? '').trim()
    if (id) (seen.has(id) ? twice : seen).add(id)
  }
  if (!twice.size) return twice
  const count = idCounter(html)
  return new Set([...twice].filter((id) => count(id) > 1))
}

const ID_IN_TEXT = /data-doop-id\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi

/** How many elements have an id in this HTML, which is read once, when it is first asked. */
export function idCounter(html: string): (id: string) => number {
  let doc: Tree.Document | undefined
  return (id) => holdersOf((doc ??= parseDocument(html)), id).length
}

/** Whether the element that has the id of a drawing now is the one that was drawn on, by
 *  what the frame held around that time, and last what it holds now. An id that several had
 *  says nothing once the others are gone. Without a trace of the drawn one, a word written
 *  by hand is believed only on something that looks the same. */
export function hadOwnId(designs: readonly string[], id: string, thing: ThingRef): boolean {
  const holders = designs.map((html) => holdersOf(parseDocument(html), id))
  if (holders.some((some) => some.length > 1)) return false
  return isElementId(id) || holders.some(([el]) => !!el && looksLike(el, thing))
}

/** The id of the element a selector names, whoever wrote it, and whether a thing with that
 *  id is this element. Read before a stamp takes the place of the id. */
export function readHolder(html: string, selector: string) {
  const doc = parseDocument(html)
  const el = resolve(doc, selector)
  const id = el && idOf(el)
  if (!id) return undefined
  const isIt = (thing: ThingRef): boolean | 'unknown' => {
    const holder = holderOf(doc, id, thing)
    return holder === 'several' ? 'unknown' : holder === el
  }
  return { id, isIt }
}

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
  /** the element shares its id with others: it takes one of its own, whatever that id is */
  isShared?: boolean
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
  if (isElementId(existing) && !opts.isShared) return { html, id: existing }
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

/** An id that a hand wrote may hold a quote: it stays one value where it is written again. */
const inQuotes = (id: string) => id.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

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
      html.slice(tag.startOffset, insertAt) +
      ` ${ELEMENT_ID_ATTR}="${inQuotes(id)}"` +
      html.slice(insertAt, tag.endOffset)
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
