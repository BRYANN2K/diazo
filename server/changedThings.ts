import { createHash } from 'node:crypto'
import { parseFragment, type DefaultTreeAdapterTypes as Tree } from 'parse5'
import { isWholeFrame } from '../shared/commentFacts.ts'
import { isImageElementHtml, isOnItsInk, type MarkTarget, type ThingChange } from '../shared/reviewInk.ts'
import type { ElementComment, Frame } from '../shared/types.ts'
import {
  describeSnippet,
  elementsOf,
  identifyingAttrs,
  idOf,
  resolveElement,
  wordsIn,
  type Element,
} from './elementIds.ts'
import { htmlLoaded } from './frameHtml.ts'
import { treeOf } from './keptThings.ts'
import { isCanvasElement } from './reuseNotes.ts'

/**
 * Who changed the thing of a comment since. Each thing keeps a short hash of its HTML from
 * the day of the comment (`was`). When a frame is written, only the page before and who
 * wrote are kept, in memory; two seconds after the last write the page is read once, and
 * each thing that is not what it was says who changed it. Nothing is read while one writes.
 */

/* ---- the HTML of a thing, as one number ---- */

/** The same HTML for a browser has one hash: spaces, quotes, the order of the attributes,
 *  comments and all that is `data-doop-` do not count. */
function hasher(): (el: Element) => string {
  const known = new Map<Element, string>()
  const isKnown = (node: Tree.ChildNode) => !('tagName' in node) || known.has(node)
  /* without recursion: the HTML of a frame may nest deeper than the stack. Each element is
     read once, also when one thing is in another */
  return (top) => {
    const stack = [top]
    for (let el = stack.at(-1); el; el = stack.at(-1)) {
      const left = known.has(el) ? [] : insideOf(el).filter((node) => !isKnown(node))
      if (left.length) stack.push(...(left as Element[]))
      else {
        if (!known.has(el)) known.set(el, hashOne(el, known))
        stack.pop()
      }
    }
    return known.get(top)!
  }
}

const insideOf = (el: Element): Tree.ChildNode[] =>
  'content' in el ? [...el.childNodes, ...(el as Tree.Template).content.childNodes] : el.childNodes

function hashOne(el: Element, known: ReadonlyMap<Element, string>): string {
  const inside: unknown[] = []
  let text = ''
  const endText = () => {
    const words = oneSpace(text)
    if (words) inside.push(words)
    text = ''
  }
  for (const node of insideOf(el)) {
    if ('value' in node) text += node.value
    else if ('tagName' in node) {
      endText()
      inside.push([known.get(node)])
    }
  }
  endText()
  const attrs = [...identifyingAttrs(el)]
    .map(([name, value]) => [name, name === 'style' ? styleOf(value) : oneSpace(value)] as const)
    .filter(([name, value]) => !name.startsWith('data-doop-') && (value || (name !== 'style' && name !== 'class')))
    .sort(([a], [b]) => (a < b ? -1 : 1))
  return createHash('sha256')
    .update(JSON.stringify([el.tagName.toLowerCase(), attrs, inside]))
    .digest('base64url')
    .slice(0, 12)
}

/** The same number for a piece of HTML that is one element. Undefined when it is none. */
export function designOf(piece: string): string | undefined {
  const [root] = parseFragment(piece).childNodes.filter((node): node is Element => 'tagName' in node)
  return root && hasher()(root)
}

const oneSpace = (words: string) => words.replace(/\s+/g, ' ').trim()
const styleOf = (value: string) =>
  oneSpace(value)
    .replace(/ ?([:;,]) ?/g, '$1')
    .replace(/;+$/, '')

/** The hash of a thing in a page. Undefined when it is not there, or cannot be told. */
type Look = (target: MarkTarget) => string | undefined

const cannotTell: Look = () => undefined

function lookAt(html: string): Look {
  const doc = html ? treeOf(html) : undefined
  if (!doc) return cannotTell
  const hashOf = hasher()
  let byId: Map<string, Element> | undefined
  const withId = (id: string) => {
    if (!byId) {
      byId = new Map()
      for (const el of elementsOf(doc)) {
        const own = idOf(el)
        if (own && !byId.has(own)) byId.set(own, el)
      }
    }
    return byId.get(id)
  }
  /* one that never had an id has only its place, where another may stand since: it is the
     same one while its tag and its words are */
  const atPlace = ({ selector, tag, text }: MarkTarget) => {
    const el = selector && text ? resolveElement(doc, selector) : undefined
    const isSame = el && el.tagName.toLowerCase() === tag && bare(wordsIn(el)).startsWith(bare(text!).slice(0, 40))
    return isSame ? el : undefined
  }
  return (target) => {
    const el = target.elementId ? withId(target.elementId) : atPlace(target)
    return el && hashOf(el)
  }
}

const bare = (words: string) => words.replace(/\s+/g, '').toLowerCase()

/* ---- what is kept of it ---- */

/** Whether the HTML of this target is followed: an element that one can tell from the others,
 *  and not a whole frame. */
const isFollowed = (target: MarkTarget) =>
  target.kind === 'element' &&
  target.idWas !== 'shared' &&
  !isWholeFrame(target) &&
  !!(target.elementId || target.selector)

/** The things of a comment when one of them is followed. A click from before has no target:
 *  it gets the one of its element. */
function followedOf(comment: ElementComment): readonly MarkTarget[] {
  if (comment.parentId) return []
  const all = comment.targets?.length ? comment.targets : isOnItsInk(comment) ? [] : clicked(comment)
  return all.some(isFollowed) ? all : []
}

function clicked({ frameId, elementId, snippet, x = 0, y = 0 }: ElementComment): MarkTarget[] {
  if (!frameId || !elementId) return []
  const { tag, text } = describeSnippet(snippet) ?? {}
  return [
    {
      ...{ frameId, elementId, kind: 'element', relation: 'points' },
      ...(tag ? { tag: tag.slice(0, 40) } : {}),
      ...(text ? { text: text.slice(0, 80) } : {}),
      bbox: { x, y, width: 0, height: 0 },
    },
  ]
}

/** The page of a frame that has things in it. An image or a shape alone on the canvas has none. */
const pageOf = (frame: Frame | undefined): string =>
  frame && htmlLoaded(frame) && !isImageElementHtml(frame.html) && !isCanvasElement(frame) ? frame.html : ''

/** A frame of a canvas that is open. */
type FrameOf = (frameId: string) => Frame | undefined

/** The things somebody comments on now. One that they were on already goes on as it was. */
export function begin(
  targets: readonly MarkTarget[],
  frameOf: FrameOf,
  before: readonly MarkTarget[] = [],
): MarkTarget[] {
  const looks = new Map<string, Look>()
  return targets.map((target) => {
    if (!isFollowed(target)) return target
    const { was: _was, changed: _changed, ...bareOne } = target
    const { frameId, elementId } = target
    const same = elementId ? before.find((one) => one.frameId === frameId && one.elementId === elementId) : undefined
    if (same?.was) return { ...bareOne, was: same.was, ...(same.changed ? { changed: same.changed } : {}) }
    if (!looks.has(frameId)) looks.set(frameId, lookAt(pageOf(frameOf(frameId))))
    const was = looks.get(frameId)!(target)
    return was ? { ...bareOne, was } : bareOne
  })
}

/** The same for a comment that comes, or that goes to another place: `before` is what it was on. */
export function beginComment(
  comment: ElementComment,
  frameOf: FrameOf,
  before?: ElementComment,
): Pick<ElementComment, 'targets'> {
  const things = followedOf(comment)
  return things.length ? { targets: begin(things, frameOf, before?.targets) } : {}
}

/* ---- who wrote ---- */

interface Writer {
  name: string
  /** the account of a person */
  userId?: string
}

/** What one person or agent wrote without anybody else in between. */
interface Turn {
  by: Writer
  /** the page before it */
  before: string
  /** when they wrote last */
  at: number
}

/** Who made what a thing is now. A page where it is not there says nothing: one may take it
 *  out and put it back. Undefined when it was so before the first of these turns. */
function whoMade(target: MarkTarget, html: string, turns: readonly Turn[], looks: readonly (() => Look)[]) {
  let maker = turns.at(-1)
  for (let i = turns.length - 1; i >= 0; i--) {
    const then = looks[i]!()(target)
    if (then === undefined) continue
    if (then !== html) return maker
    maker = turns[i - 1]
  }
  return maker
}

const changeBy = ({ by, at }: Turn, now: string): ThingChange => ({
  now,
  at,
  by: by.name,
  ...(by.userId ? { userId: by.userId } : {}),
})

/** A thing once the writing has stopped: the same object when nothing is new of it. */
function follow(target: MarkTarget, now: Look, turns: readonly Turn[], looks: readonly (() => Look)[]): MarkTarget {
  if (!isFollowed(target)) return target
  const html = now(target)
  const was = target.was ?? looks[0]?.()(target) ?? html
  if (!was) return target
  const { changed, ...bareOne } = target
  const known = { ...bareOne, was }
  /* it is not there: what one knows of it stays, for the day it comes back */
  if (!html) return target.was ? target : known
  if (html === was) return target.was && !changed ? target : known
  if (changed?.now === html) return target
  const turn = whoMade(target, html, turns, looks)
  /* not one of these writers: no name is guessed */
  return { ...known, changed: turn ? changeBy(turn, html) : { now: html, at: Date.now() } }
}

const once = <T>(make: () => T): (() => T) => {
  let made: { it: T } | undefined
  return () => (made ??= { it: make() }).it
}

/* ---- the clock ---- */

export const REST_MS = 2_000
/** How many turns are kept. Each is a page to read again, so with more the page is read now. */
const MOST_TURNS = 8

export interface Followed {
  frame: FrameOf
  /** whether what is kept of it is only the start of a drawing */
  isDrawn: (frameId: string) => boolean
  /** the first comments of the threads on this frame that are open, or were at `since` */
  comments: (frame: Frame, since: number) => readonly ElementComment[]
  /** its targets are new: keep it, and tell the room */
  save: (comment: ElementComment) => void
}

interface Writing {
  turns: Turn[]
  since: number
}

export function followThings({ frame: frameNow, isDrawn, comments, save }: Followed) {
  const writing = new Map<string, Writing>()

  const isOn = (frameId: string) => (target: MarkTarget) => target.frameId === frameId && isFollowed(target)
  const onFrame = (frame: Frame, since: number) =>
    comments(frame, since).filter((comment) => followedOf(comment).some(isOn(frame.id)))

  function wait(frameId: string, ms: number) {
    setTimeout(() => {
      const last = writing.get(frameId)?.turns.at(-1)
      if (!last) return
      const left = last.at + REST_MS - Date.now()
      if (left > 0) wait(frameId, left)
      else if (isDrawn(frameId)) wait(frameId, REST_MS)
      else settle(frameId)
    }, ms).unref()
  }

  /** Somebody wrote this frame, whose HTML was `before`. */
  function written(frame: Frame, before: string, by: Writer) {
    if (before === frame.html) return
    const now = Date.now()
    const open = writing.get(frame.id)
    if (!open) {
      if (!onFrame(frame, now).length) return
      writing.set(frame.id, { turns: [{ by, before, at: now }], since: now })
      return wait(frame.id, REST_MS)
    }
    const last = open.turns.at(-1)!
    if (last.by.name === by.name && last.by.userId === by.userId) last.at = now
    else open.turns.push({ by, before, at: now })
    if (open.turns.length > MOST_TURNS && !isDrawn(frame.id)) settle(frame.id)
  }

  function settle(frameId: string) {
    const open = writing.get(frameId)
    if (!open) return
    writing.delete(frameId)
    const frame = frameNow(frameId)
    if (frame) read(frame, onFrame(frame, open.since), open.turns)
  }

  function read(frame: Frame, list: readonly ElementComment[], turns: readonly Turn[]) {
    if (!list.length) return
    const now = lookAt(pageOf(frame))
    const looks = turns.map(({ before }) => once(() => lookAt(before)))
    change(frame, list, (one) => follow(one, now, turns, looks))
  }

  function change(frame: Frame, list: readonly ElementComment[], to: (target: MarkTarget) => MarkTarget) {
    for (const comment of list) {
      const things = followedOf(comment)
      const next = things.map((one) => (isOn(frame.id)(one) ? to(one) : one))
      if (next.every((one, i) => one === things[i])) continue
      comment.targets = next
      save(comment)
    }
  }

  /** Diazo itself wrote `after` in place of `before`: what a thing is now is what it was. */
  function rewritten(frame: Frame, before: string, after: string) {
    const list = onFrame(frame, Date.now())
    if (!list.length) return
    const [then, now] = [lookAt(before), lookAt(after)]
    change(frame, list, (one) => {
      const [old, html] = [then(one), now(one)]
      if (!old || !html || old === html) return one
      if (one.was === old) return { ...one, was: html }
      return one.changed?.now === old ? { ...one, changed: { ...one.changed, now: html } } : one
    })
  }

  return {
    written,
    /** Before the process ends: what is still waited for is read now. */
    settleAll() {
      for (const frameId of [...writing.keys()]) if (!isDrawn(frameId)) settle(frameId)
    },
    /** After a start: a process that was killed did not say who wrote last. The frame did. */
    catchUp(frame: Frame) {
      const last = { by: { name: frame.updatedBy }, at: frame.updatedAt }
      const known = onFrame(frame, Date.now()).filter((c) => c.targets?.some((t) => isOn(frame.id)(t) && t.was))
      read(frame, known, [{ ...last, before: '' }])
    },
    /** A solved comment opens again. Nobody followed its things meanwhile: one that is what it
     *  was has no line, and nobody is named for what nobody saw. */
    openedAgain(comment: ElementComment) {
      const looks = new Map<string, Look>()
      const now = (target: MarkTarget) => {
        const { frameId } = target
        if (!looks.has(frameId)) looks.set(frameId, lookAt(pageOf(frameNow(frameId))))
        return looks.get(frameId)!(target)
      }
      const known = followedOf(comment)
      if (known.length) comment.targets = known.map((one) => follow(one, now, [], []))
    },
    settle,
    rewritten,
  }
}
