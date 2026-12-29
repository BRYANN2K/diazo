import { defaultTreeAdapter, parse, type DefaultTreeAdapterTypes as Tree } from 'parse5'
import { isElementId } from '../shared/elementId.ts'
import { readPage } from '../shared/pageThings.ts'
import { elementsOf, identifyingAttrs, idOf, stampElements, wordsIn, type Element } from './elementIds.ts'

/**
 * An agent that writes a page whole may leave out the ids of its things. Before the
 * page is kept, the thing of each open comment is looked for in it, and gets its id
 * again. A thing is known by its tag, its attributes and its words: at the place it
 * had or, failing that, when the page has it once only. Two that could be it are
 * none: a comment is never put on a thing by a guess.
 */

/** What is remembered of a thing that left: what it looked like, never its whole page. */
interface OldThing {
  kind: string
  words: string
  /** the ids of the other things that were like it, which had one or not */
  twins: readonly (string | undefined)[]
  /** every id of the page it was on */
  ids: ReadonlySet<string>
  /** how many characters they are in all */
  idsLength: number
}
type OldThings = ReadonlyMap<string, OldThing>

/* The search looks at so many characters of a page and no more: thousands of like things, one
   in the other, would hold the server for minutes. Past it, no id is given. */
const MOST_WORK = 20_000_000
class Work {
  private left = MOST_WORK
  /** Whether there is room for this much more. */
  take(amount: number): boolean {
    this.left -= amount
    return this.left >= 0
  }
}

/* A browser stops at 512 things one in the other. The parser does not, and each one costs it
   a look at all those around it: a page of nothing but open tags would take it hours. A bold
   that never closes is made again in each paragraph, so a short page can hold millions. */
const MOST_DEPTH = 1_000
const MOST_ELEMENTS = 200_000
class TooBig extends Error {}

/** The page as a tree, or nothing when it is deeper or holds more than any page does. */
export function treeOf(html: string): Tree.Document | undefined {
  let depth = 0
  let count = 0
  const treeAdapter = {
    ...defaultTreeAdapter,
    onItemPush: () => {
      if (++depth > MOST_DEPTH || ++count > MOST_ELEMENTS) throw new TooBig()
    },
    onItemPop: () => {
      depth--
    },
  }
  try {
    return parse(html, { sourceCodeLocationInfo: true, treeAdapter })
  } catch (err) {
    if (err instanceof TooBig) return undefined
    throw err
  }
}

/** The page as it goes to the disk: `html` with the ids of `wanted` that it lost, where
 *  their things can be told. `before` are the pages they may be on, the best first, and
 *  `old` what is known of the ones that are on none. */
export function giveIdsBack(
  html: string,
  before: readonly string[],
  wanted: readonly string[],
  old: OldThings = new Map(),
): string {
  const { ids } = readPage(html)
  const lost = new Set(wanted.filter((id) => !ids.has(id)))
  const isOnOne = (id: string) => old.has(id) || before.some((page) => readPage(page).ids.has(id))
  if (![...lost].some(isOnOne)) return html
  const work = new Work()
  const page = lookAt(html, work)
  if (!page) return html
  const given = new Map<Element, string>()
  const give = (id: string, found: Element | undefined) => {
    lost.delete(id)
    if (!found || given.has(found)) return
    /* one written by hand was changed by hand when the thing has another: that one stays */
    if (isElementId(id) || !idOf(found)) given.set(found, id)
  }
  for (const earlier of before) {
    const here = [...lost].filter((id) => readPage(earlier).ids.has(id))
    if (!here.length) continue
    const was = lookAt(earlier, work)
    if (!was) continue
    for (const id of here) give(id, findAgain(id, was, page))
  }
  for (const id of [...lost]) {
    const thing = old.get(id)
    if (thing) give(id, findOld(thing, page))
  }
  return given.size ? stampElements(html, [...given.keys()], given).html : html
}

/** Where a thing of the page before is in the new one, or nothing when it cannot be told. */
function findAgain(id: string, was: Look, now: Look): Element | undefined {
  const thing = was.withId(id)
  const wereAlike = thing && was.alike(kindOf(thing), wordsIn(thing))
  const areAlike = thing && now.alike(kindOf(thing), wordsIn(thing))
  if (!wereAlike || !areAlike) return undefined
  /* one that kept its own id on both sides is known: it cannot be this one */
  const before = wereAlike.filter((el) => el === thing || !now.has(idOf(el)))
  const after = areAlike.filter((el) => !was.has(idOf(el)))
  if (before.length === 1 && after.length === 1) return after[0]
  if (after.length < before.length) return undefined
  /* several alike: none of them moved or left, else which one is which cannot be told */
  const places = new Map<string, Element>()
  for (const el of after) {
    const place = now.placeOf(el)
    if (place === undefined) return undefined
    places.set(place, el)
  }
  const isThere = (el: Element) => places.has(was.placeOf(el) ?? '')
  return before.every(isThere) ? places.get(was.placeOf(thing) ?? '') : undefined
}

/** The same from memory. Other writes came since, so a place says nothing any more. */
function findOld({ kind, words, twins, ids }: OldThing, now: Look): Element | undefined {
  if (twins.some((id) => !now.has(id))) return undefined
  const after = now.alike(kind, words)?.filter((el) => !ids.has(idOf(el) ?? ''))
  return after?.length === 1 ? after[0] : undefined
}

interface Look {
  has: (id: string | undefined) => boolean
  /** the only element that has it */
  withId: (id: string) => Element | undefined
  /** every element with this tag, these attributes and these words, or nothing when it would
   *  take too long to tell */
  alike: (kind: string, words: string) => readonly Element[] | undefined
  /** the way to an element from the top of its page, by tag and rank */
  placeOf: (el: Element) => string | undefined
}

function lookAt(html: string, work: Work): Look | undefined {
  const doc = treeOf(html)
  if (!doc) return undefined
  const { ids } = readPage(html)
  /* an id that several have says nothing of which one is meant */
  const byId = new Map<string, Element | 'several'>()
  const byKind = new Map<string, Element[]>()
  for (const el of elementsOf(doc)) {
    const id = idOf(el)
    if (id) byId.set(id, byId.has(id) ? 'several' : el)
    addTo(byKind, kindOf(el), el)
  }
  const sizeOf = ({ sourceCodeLocation: at }: Element) => (at ? at.endOffset - at.startOffset : html.length)
  /* the words of an element are read only when its tag and its attributes are the right ones */
  const byWords = new Map<string, Map<string, Element[]> | undefined>()
  const readKind = (kind: string) => {
    const all = byKind.get(kind) ?? []
    if (!work.take(all.reduce((sum, el) => sum + sizeOf(el), 0))) return undefined
    const said = new Map<string, Element[]>()
    for (const el of all) addTo(said, wordsIn(el), el)
    return said
  }
  const rankOf = ranks()
  return {
    has: (id) => id !== undefined && ids.has(id),
    withId: (id) => {
      const el = byId.get(id)
      return el === 'several' ? undefined : el
    },
    alike: (kind, words) => {
      if (!byWords.has(kind)) byWords.set(kind, readKind(kind))
      const said = byWords.get(kind)
      const same = said?.get(words) ?? []
      return said && work.take(same.length) ? same : undefined
    },
    placeOf: (el) => {
      const steps: string[] = []
      for (let at = el; ;) {
        if (!work.take(at.tagName.length + 8)) return undefined
        steps.push(`${at.tagName} ${rankOf(at)}`)
        const parent = at.parentNode
        if (!parent || !('tagName' in parent)) return steps.join('<')
        at = parent
      }
    },
  }
}

function addTo<K>(all: Map<K, Element[]>, key: K, el: Element) {
  const same = all.get(key)
  if (same) same.push(el)
  else all.set(key, [el])
}

/** The rank of an element among those of its tag, each parent being read once. */
function ranks(): (el: Element) => number {
  const known = new Map<Element, number>()
  return (el) => {
    if (!known.has(el)) {
      const seen = new Map<string, number>()
      for (const child of el.parentNode?.childNodes ?? []) {
        if (!('tagName' in child)) continue
        const rank = seen.get(child.tagName) ?? 0
        known.set(child, rank)
        seen.set(child.tagName, rank + 1)
      }
    }
    return known.get(el) ?? 0
  }
}

const kindOf = (el: Element): string =>
  JSON.stringify([el.tagName.toLowerCase(), [...identifyingAttrs(el)].sort(([a], [b]) => (a < b ? -1 : 1))])

/* ---- the things that left ---- */

/** How many are remembered, and how many characters they hold in all, the oldest leaving first. */
const MOST_THINGS = 500
const MOST_CHARACTERS = 20_000_000
/** One with more like it than this cannot be told from memory. */
const MOST_TWINS = 50
const leftThings = new Map<string, OldThing>()

/** The things of `wanted` are about to leave this page, for a while or for good. */
export function rememberThings(html: string, wanted: readonly string[]) {
  const { ids } = readPage(html)
  const here = wanted.filter((id) => ids.has(id))
  if (!here.length) return
  const page = lookAt(html, new Work())
  const idsLength = [...ids].reduce((sum, id) => sum + id.length, 0)
  for (const id of here) {
    leftThings.delete(id)
    const thing = page?.withId(id)
    if (!page || !thing) continue
    const [kind, words] = [kindOf(thing), wordsIn(thing)]
    const twins = page.alike(kind, words)?.filter((el) => el !== thing)
    if (twins && twins.length <= MOST_TWINS) leftThings.set(id, { kind, words, twins: twins.map(idOf), ids, idsLength })
  }
  forgetTheOldest()
}

function forgetTheOldest() {
  /* the ids of a page are held once, for all the things that left it */
  const lastOf = new Map([...leftThings].map(([id, { ids }]) => [ids, id]))
  const sizeOf = (id: string, { kind, words, ids, idsLength }: OldThing) =>
    kind.length + words.length + (lastOf.get(ids) === id ? idsLength : 0)
  let held = 0
  for (const [id, thing] of leftThings) held += sizeOf(id, thing)
  for (const [id, thing] of leftThings) {
    if (leftThings.size <= MOST_THINGS && held <= MOST_CHARACTERS) return
    leftThings.delete(id)
    held -= sizeOf(id, thing)
  }
}

/** `giveIdsBack` for a frame that is written: `before` are the pages it had, and what is
 *  still lost is remembered, so that a later page can have it again. */
export function keepIds(html: string, before: readonly string[], wanted: readonly string[]): string {
  const { ids } = readPage(html)
  const lost = wanted.filter((id) => !ids.has(id))
  for (const id of wanted) if (ids.has(id)) leftThings.delete(id)
  if (!lost.length) return html
  const pages = [...new Set(before)]
  const kept = giveIdsBack(html, pages, lost, leftThings)
  const now = readPage(kept).ids
  for (const id of lost) if (now.has(id)) leftThings.delete(id)
  /* each from the best page that has it */
  let gone = lost.filter((id) => !now.has(id))
  for (const page of pages) {
    rememberThings(page, gone)
    const had = readPage(page).ids
    gone = gone.filter((id) => !had.has(id))
  }
  return kept
}
