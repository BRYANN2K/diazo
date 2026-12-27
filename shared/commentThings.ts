import { factsIn, isWholeFrame } from './commentFacts.ts'
import { FRAME_COMMENT_SELECTOR } from './comments.ts'
import { isOnItsInk, isPointedAgain, type MarkTarget } from './reviewInk.ts'
import { MAX_TARGETS, type StrokeFacts, type ThingKind } from './strokeWords.ts'
import type { ElementComment } from './types.ts'

/**
 * A comment on several things, one of which its author adds or takes out with Shift and a
 * click. Its things are its `targets`, in the order they were picked, and all of one
 * frame. Each keeps what was said of it alone (`alone`) and where it was clicked (`click`);
 * the first has the facts of the whole, as in every comment, so whoever reads only these
 * says "2 buttons, one comment for both". The browser and the server both use these, so
 * they find the same comment.
 */

/** What says which things a comment is on, before and after the server has it. */
export interface OnThings extends Pick<ElementComment, 'ink' | 'frameId' | 'elementId' | 'elementOrigin' | 'x' | 'y'> {
  selector?: string
  snippet?: string
  targets?: readonly MarkTarget[]
}

/** Whether things were put together by hand, and not by one loop round them. */
export function isTogether(comment: { targets?: readonly MarkTarget[] }): boolean {
  const facts = factsIn(comment.targets)
  return facts?.does === 'many' && facts.together === true
}

/** The thing of a click that has no target: from before they had any, or on a frame that
 *  did not say what is there. */
function clickedThing({ frameId, elementId, selector, snippet, x = 0, y = 0 }: OnThings): MarkTarget[] {
  if (!frameId) return []
  const bbox = { x, y, width: 0, height: 0 }
  const thing = { frameId, kind: 'element', relation: 'points', bbox } as const
  if (elementId) return [{ ...thing, elementId }]
  if (selector && selector !== FRAME_COMMENT_SELECTOR) return [{ ...thing, selector }]
  return [snippet ? thing : { ...thing, selector: FRAME_COMMENT_SELECTOR, tag: FRAME_COMMENT_SELECTOR }]
}

/** What the facts of the whole say of one thing: all of it when it is the only one, and its
 *  kind when a loop went round several of the same. */
function saidAlone(whole: StrokeFacts | null, { text }: MarkTarget, i: number): StrokeFacts | undefined {
  if (!whole) return undefined
  if (whole.does !== 'many') return i === 0 ? whole : undefined
  const { kind, frame } = whole
  return kind && { does: 'circle', thing: { kind, ...(text ? { text } : {}) }, ...(frame ? { frame } : {}) }
}

/** The things of a comment, each with what was said of it alone. */
export function thingsOf(comment: OnThings): MarkTarget[] {
  const { ink, targets, x, y, elementOrigin, snippet } = comment
  const list = targets?.length ? targets : ink ? [] : clickedThing(comment)
  const whole = factsIn(targets)
  const last = list.length - 1
  /* the pin of a click is on its last thing, also after somebody moved it */
  const pin = (!ink || isPointedAgain(comment)) && x !== undefined && y !== undefined ? { x, y } : undefined
  return list.map(({ facts: _facts, ...thing }, i) => {
    const alone = thing.alone ?? saidAlone(whole, thing, i)
    const click =
      pin && i === last
        ? { ...pin, ...(elementOrigin ? { origin: elementOrigin } : {}), ...(snippet ? { snippet } : {}) }
        : thing.click
    return { ...thing, ...(alone ? { alone } : {}), ...(click ? { click } : {}) }
  })
}

/** The HTML each thing had when somebody commented on it, in their order. A drawing keeps
 *  the one of its first thing beside them. */
export const snippetsOf = ({ ink, snippet, targets = [] }: Pick<OnThings, 'ink' | 'snippet' | 'targets'>): string[] =>
  targets.map(({ click }, i) => click?.snippet ?? (i === 0 && ink ? (snippet ?? '') : ''))

/** How many more things a loop went round than a comment keeps. */
export function uncounted({ targets }: Pick<OnThings, 'targets'>): number {
  const facts = factsIn(targets)
  return facts?.does === 'many' ? Math.max(0, facts.count - (targets?.length ?? 0)) : 0
}

const kindOf = ({ alone }: MarkTarget): ThingKind | undefined =>
  alone && 'thing' in alone ? alone.thing?.kind : undefined

/** The `targets` of a comment on these things: the first says what the whole is. */
export function gathered(things: readonly MarkTarget[], more = 0): MarkTarget[] {
  const [first, ...rest] = things
  if (!first) return []
  const count = things.length + more
  const { alone, ...only } = first
  if (count === 1) return [{ ...only, ...(alone ? { facts: alone } : {}) }]
  const kind = kindOf(first)
  const isSame = kind !== undefined && things.every((thing) => kindOf(thing) === kind)
  const frame = things.find((thing) => thing.alone?.frame)?.alone?.frame
  const facts: StrokeFacts = {
    ...{ does: 'many', count, together: true },
    ...(isSame ? { kind } : {}),
    ...(frame ? { frame } : {}),
  }
  return [{ ...first, facts }, ...rest]
}

const reads = (a: string | undefined, b: string | undefined) => a === undefined || b === undefined || a === b

/** Whether two are one thing of a frame. Its id says so when both have one. A thing takes
 *  its id a moment before its document has it: its path and what it was say it until then.
 *  A card and the title in it are two. */
export function isSameThing(a: MarkTarget, b: MarkTarget): boolean {
  if (a.frameId !== b.frameId || a.kind !== b.kind) return false
  if (isWholeFrame(a) || isWholeFrame(b)) return isWholeFrame(a) && isWholeFrame(b)
  if (a.elementId && b.elementId) return a.elementId === b.elementId
  if (a.selector && b.selector) return a.selector === b.selector && reads(a.tag, b.tag)
  return isSameBox(a, b)
}

/** The same tag, the same words, at the same place. */
export const isSameBox = (a: MarkTarget, b: MarkTarget): boolean =>
  a.frameId === b.frameId && a.tag === b.tag && a.text === b.text && a.bbox.x === b.bbox.x && a.bbox.y === b.bbox.y

/** One thing more, or one less when it is there. The last one stays: the bin is for that. */
export function toggled(things: readonly MarkTarget[], thing: MarkTarget): MarkTarget[] | 'last' | 'full' {
  const rest = things.filter((one) => !isSameThing(one, thing))
  if (rest.length < things.length) return rest.length ? rest : 'last'
  return things.length < MAX_TARGETS ? [...things, thing] : 'full'
}

/** What a comment left by a click says of its place: its pin is on its last thing. */
export function pinnedOn(things: readonly MarkTarget[]) {
  const last = things[things.length - 1]
  if (!last) return undefined
  const { frameId, elementId, click } = last
  return {
    frameId,
    ...(elementId ? { elementId } : {}),
    snippet: click?.snippet ?? '',
    ...(click ? { x: click.x, y: click.y } : {}),
    ...(click?.origin ? { elementOrigin: click.origin } : {}),
  }
}

/** What a comment says of its things. A drawing is pinned at its ink, whatever it is on. */
export type ThingFields = Pick<ElementComment, 'targets' | 'elementId' | 'x' | 'y' | 'elementOrigin'> & {
  snippet?: string
}

export const thingFields = (comment: ElementComment, things: readonly MarkTarget[]): ThingFields => ({
  ...(isOnItsInk(comment) ? {} : pinnedOn(things)),
  targets: gathered(things, uncounted(comment)),
})

/** What it says of them now, to be put back. */
export function fieldsOf({ targets, elementId, x, y, elementOrigin, snippet }: ElementComment): ThingFields {
  return {
    snippet,
    ...(targets ? { targets } : {}),
    ...(elementId ? { elementId } : {}),
    ...(x === undefined || y === undefined ? {} : { x, y }),
    ...(elementOrigin ? { elementOrigin } : {}),
  }
}

/** A comment on other things: what is not said of them is gone. */
export function onThings(comment: ElementComment, on: ThingFields): ElementComment {
  const { targets: _targets, ...own } = comment
  const targets = on.targets ? { targets: on.targets } : {}
  if (isOnItsInk(comment)) return { ...own, ...targets }
  const { elementId: _elementId, elementOrigin: _elementOrigin, x: _x, y: _y, ...rest } = own
  return { ...rest, ...on }
}

/** What is saved, with the paths that a page knows: a thing takes its id when the comment
 *  is saved, a moment before the document of its frame has it. */
export function withPaths(saved: readonly MarkTarget[], known: readonly MarkTarget[] = []): MarkTarget[] {
  return saved.map((target) => {
    const selector = target.selector ?? known.find((one) => one.selector && isSameBox(one, target))?.selector
    return selector ? { ...target, selector } : target
  })
}
