import { isWholeFrame } from './commentFacts.ts'
import { ELEMENT_ID_ATTR } from './elementId.ts'
import type { MarkTarget } from './reviewInk.ts'
import type { ElementComment } from './types.ts'

/**
 * Whether the thing of a comment is still in its page. The server and the browser both
 * ask here, so they say the same of the same page. Nothing is kept for it: the answer
 * is in the HTML, which also has what is hidden and what a script did not draw yet.
 */

export interface PageThings {
  /** every `data-doop-id` of the page, one written by hand as well, without the spaces around it */
  ids: ReadonlySet<string>
  /** the picture somebody pasted: it has parts, and no things */
  isImage: boolean
  /** Whether a thing that never had an id may still be there: something with its tag and
   *  its words is, or a script may make it. */
  mayHave: (tag: string | undefined, text: string | undefined) => boolean
}

/* what holds words and no tags */
const HOLDS_WORDS = new Set('script style textarea title xmp iframe noembed noframes'.split(' '))
const NAME_START = /[a-z]/i
/* sticky: each reads from where it is asked, and stops at the first character that does not fit */
const TAG_NAME = /[^\s/>]*/y
const SPACE = /[\s/]*/y
const ATTR_NAME = /=?[^\s/>=]*/y
const EQUALS = /\s*=\s*/y
const BARE_VALUE = /[^\s>]*/y

function take(pattern: RegExp, html: string, at: number): string {
  pattern.lastIndex = at
  return pattern.exec(html)?.[0] ?? ''
}

type Attrs = ReadonlyMap<string, string>
interface Reader {
  onTag: (name: string, attrs: Attrs, isEnd: boolean) => void
  onText?: (text: string) => void
}

/**
 * Reads the tags of a page once, from its start to its end. It never looks at a character
 * twice to find an end that is not there, so a page cut in the middle of a tag, of a
 * picture or of a comment costs no more than another: what never closes ends the page, as
 * it does in a browser. tests/pageThings.test.ts holds it to that.
 */
function readTags(html: string, { onTag, onText }: Reader): void {
  let at = 0
  let svgs = 0
  for (;;) {
    const open = html.indexOf('<', at)
    onText?.(html.slice(at, open < 0 ? html.length : open))
    if (open < 0) return
    const isEnd = html[open + 1] === '/'
    const nameAt = open + (isEnd ? 2 : 1)
    const first = html[nameAt] ?? ''
    if (!NAME_START.test(first)) {
      if (!isEnd && first !== '!' && first !== '?') {
        onText?.('<')
        at = open + 1
        continue
      }
      const isComment = html.startsWith('<!--', open)
      const end = html.indexOf(isComment ? '-->' : '>', nameAt)
      if (end < 0) return
      at = end + (isComment ? 3 : 1)
      continue
    }
    const name = take(TAG_NAME, html, nameAt).toLowerCase()
    const tag = readAttrs(html, nameAt + name.length)
    if (!tag) return
    at = tag.end
    onTag(name, tag.attrs, isEnd)
    /* in a drawing, a title or a style can close itself */
    if (name === 'svg') svgs = Math.max(0, svgs + (isEnd ? -1 : tag.closesItself ? 0 : 1))
    if (isEnd || !HOLDS_WORDS.has(name) || (svgs > 0 && (name === 'title' || tag.closesItself))) continue
    const end = endOfWords(html, name, at)
    onText?.(html.slice(at, end))
    at = end
  }
}

/** The attributes from here to the end of the tag, or null when the tag never ends. */
function readAttrs(html: string, from: number): { attrs: Attrs; end: number; closesItself: boolean } | null {
  const attrs = new Map<string, string>()
  let at = from
  for (;;) {
    at += take(SPACE, html, at).length
    if (at >= html.length) return null
    if (html[at] === '>') return { attrs, end: at + 1, closesItself: html[at - 1] === '/' }
    const name = take(ATTR_NAME, html, at)
    at += name.length
    let value = ''
    const equals = take(EQUALS, html, at)
    if (equals) {
      at += equals.length
      const quote = html[at]
      if (quote === '"' || quote === "'") {
        const end = html.indexOf(quote, at + 1)
        if (end < 0) return null
        value = html.slice(at + 1, end)
        at = end + 1
      } else {
        value = take(BARE_VALUE, html, at)
        at += value.length
      }
    }
    const key = name.toLowerCase()
    if (!attrs.has(key)) attrs.set(key, value)
  }
}

/** Where the words of a script or a field end: at its own end tag, else with the page. */
function endOfWords(html: string, name: string, from: number): number {
  for (let at = html.indexOf('</', from); at >= 0; at = html.indexOf('</', at + 2)) {
    const after = at + 2 + name.length
    if (html.slice(at + 2, after).toLowerCase() === name && /[\s/>]/.test(html[after] ?? '')) return at
  }
  return html.length
}

function scan(html: string): PageThings {
  const ids = new Set<string>()
  const tags = new Set<string>()
  /* what is in a template is not in the page */
  let templates = 0
  /* a pasted picture is a marked body with one image in it, and nothing else */
  let image: 'body' | 'img' | 'yes' | undefined
  readTags(html, {
    onTag: (name, attrs, isEnd) => {
      if (name === 'template' && isEnd) templates = Math.max(0, templates - 1)
      if (image === 'img' && isEnd && name === 'body') image = 'yes'
      else if (image === 'body') image = !isEnd && attrs.get('data-doop-drawing') === 'image' ? 'img' : undefined
      else if (image === 'img') image = undefined
      if (isEnd) return
      tags.add(name)
      if (name === 'body' && attrs.has('data-doop-canvas-element')) image = 'body'
      const id = decoded(attrs.get(ELEMENT_ID_ATTR) ?? '').trim()
      if (!templates && id) ids.add(id)
      if (name === 'template') templates++
    },
  })
  let bare: string | undefined
  return {
    ids,
    isImage: image === 'yes',
    mayHave: (tag, text) => {
      if (tags.has('script')) return true
      if (tag && !tags.has(tag.toLowerCase())) return false
      bare ??= lettersOf(wordsOf(html))
      return bare.includes(lettersOf(text ?? '').slice(0, 40))
    },
  }
}

/** All that is written in a page, with what an image or a button says in place of words. */
function wordsOf(html: string): string {
  const words: string[] = []
  readTags(html, {
    onTag: (_, attrs) => words.push(attrs.get('alt') ?? '', attrs.get('aria-label') ?? ''),
    onText: (text) => words.push(text),
  })
  return words.join(' ')
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }

/** A value or some words as a browser reads them. `unknown` is for a name that is not in the list. */
const decoded = (words: string, unknown = (entity: string) => entity) =>
  words.replace(
    /&(?:#(\d{1,6})|#x([\da-f]{1,5})|([a-z]+));/gi,
    (entity: string, ten?: string, hex?: string, name?: string) =>
      name ? (ENTITIES[name] ?? unknown(entity)) : letterOf(ten ? Number(ten) : parseInt(hex!, 16)),
  )

/** Letters and figures alone, whatever their case: the browser reads words as they show. */
const lettersOf = (words: string) =>
  decoded(words, () => '')
    .replace(/[^\p{L}\p{N}]/gu, '')
    .toLowerCase()

const letterOf = (code: number) => (code <= 0x10ffff ? String.fromCodePoint(code) : '')

/* the pages one looks at, each read once for each state of it: so many of them, and so many
   characters in all, the oldest leaving first */
const MOST_PAGES = 200
const MOST_CHARACTERS = 20_000_000
const read = new Map<string, PageThings>()
let held = 0

export function readPage(html: string): PageThings {
  const known = read.get(html)
  if (known) return known
  const page = scan(html)
  read.set(html, page)
  held += html.length
  for (const old of read.keys()) {
    if (read.size <= MOST_PAGES && held <= MOST_CHARACTERS) break
    read.delete(old)
    held -= old.length
  }
  return page
}

type Told = Partial<Pick<ElementComment, 'frameId' | 'elementId' | 'snippet' | 'parentId'>> & {
  targets?: readonly MarkTarget[]
}
type Thing = Pick<MarkTarget, 'frameId' | 'elementId' | 'tag' | 'text'>

/** The things a comment is about, or null when it is about something that no edit of a
 *  page takes away: a whole frame, a part of an image, the canvas, or ink over nothing. */
function thingsOf(comment: Told): readonly Thing[] | null {
  const { frameId, elementId, targets, snippet } = comment
  if (targets?.some((t) => t.kind !== 'element' || isWholeFrame(t))) return null
  if (targets && targets.length > 1) return targets
  if (frameId && elementId) return [{ frameId, elementId }]
  if (targets?.length) return targets
  /* from before a comment kept its thing: it has the HTML of one that left */
  return frameId && snippet ? [{ frameId, ...readSnippet(snippet) }] : null
}

/** The tag and the first words of an excerpt, which may be cut short. */
export function readSnippet(snippet: string): { tag?: string; text: string } {
  const tag = /^\s*<([a-z][\w-]*)/i.exec(snippet)?.[1]?.toLowerCase()
  const text = snippet
    .replace(/<[^>]*(?:>|$)/g, ' ')
    .replace(/\.{3}$/, '')
    .replace(/\s+/g, ' ')
    .trim()
  return { ...(tag ? { tag } : {}), text: text.slice(0, 80) }
}

/** The page of a frame: undefined while it is not known, null when it is not on the canvas. */
export type PageOf = (frameId: string) => PageThings | null | undefined

/** Whether one thing is not in its page any more. What cannot be told is not gone. */
export function isGoneFrom({ frameId, elementId, tag, text }: Thing, pageOf: PageOf): boolean {
  const page = pageOf(frameId)
  if (page === undefined || page?.isImage) return false
  if (page === null) return true
  return elementId ? !page.ids.has(elementId) : !page.mayHave(tag, text)
}

/** Whether none of the things of a comment is in its page any more. */
export function hasLeft(comment: Told, pageOf: PageOf): boolean {
  if (comment.parentId) return false
  const things = thingsOf(comment)
  return !!things?.length && things.every((thing) => isGoneFrom(thing, pageOf))
}

/** What an agent reads of a thing that left. */
export const NOT_ON_THE_PAGE = 'not on the page any more' as const
/** How much a comment keeps of the HTML of its thing, in characters. */
export const MAX_EXCERPT = 400
