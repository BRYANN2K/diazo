import { FRAME_COMMENT_SELECTOR } from './comments.ts'
import { oneLine } from './markWords.ts'
import type { InkBox, MarkTarget } from './reviewInk.ts'
import { agentSentence, parseFacts, type StrokeFacts } from './strokeWords.ts'
import type { ElementComment } from './types.ts'

/**
 * What a comment keeps of the moment it was made, on the first of its `targets`:
 * the facts, from which its words are made each time somebody reads it. The browser
 * measures them once, when one draws or clicks, or drags a pin to another thing. A
 * comment from before has none, and goes by the name of its thing.
 */

/** Where a move goes: beside this one, over it or under it. A line can show it on the page. */
export interface MovePlace {
  side: 'over' | 'under'
  elementId?: string
  selector?: string
  /** what it was that day, so that its path is not followed to something else */
  tag?: string
  text?: string
  bbox: InkBox
}

/** Whether a comment is about a frame as a whole, or an image or a shape alone on the
 *  canvas: it has the `body` for its thing, which is no element to find or to name. */
export const isWholeFrame = (target: MarkTarget): boolean => target.selector === FRAME_COMMENT_SELECTOR

/** A target as it was before it had facts, for who reads the words made from them. */
export const bareTarget = ({
  facts: _facts,
  goes: _goes,
  idWas: _idWas,
  alone: _alone,
  click: _click,
  was: _was,
  changed: _changed,
  ...target
}: MarkTarget): MarkTarget => target

/** What the comment shows, for an agent, on one line whatever the page says:
 *  "Small line, Landing Hero. Struck: take it away". Undefined without facts. */
export function shownToAgent(comment: Pick<ElementComment, 'targets'>): string | undefined {
  return sentenceOf(factsIn(comment.targets))
}

/** The same for one thing of a comment on several. */
export const aloneToAgent = ({ alone }: MarkTarget): string | undefined => sentenceOf(parseFacts(alone))

const sentenceOf = (facts: StrokeFacts | null) => (facts ? oneLine(agentSentence(facts), MAX_SENTENCE) : undefined)

/* longer than any sentence made of names of eighty letters */
const MAX_SENTENCE = 600

/* a list of comments asks again each time the page moves */
const read = new WeakMap<object, StrokeFacts | null>()

/** The facts of a comment, kept to what this version knows. */
export function factsIn(targets: readonly MarkTarget[] | undefined): StrokeFacts | null {
  const facts = targets?.[0]?.facts
  if (!facts || typeof facts !== 'object') return null
  if (!read.has(facts)) read.set(facts, parseFacts(facts))
  return read.get(facts) ?? null
}
