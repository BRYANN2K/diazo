import { factsIn } from '../../shared/commentFacts'
import { commentFrameId, isReviewMark, targetLabel } from '../../shared/reviewInk'
import { personWords, type StrokeFacts, type StrokeWords } from '../../shared/strokeWords'
import type { Canvas, ElementComment } from '../../shared/types'
import { hasLeftPage, nameOfGone } from './goneThing'
import type { Locale, Translate } from './i18n'
import { thingName } from './thingName'

/** The name of the thing a comment is about, what the ink says of it, and the frame it
 *  is in. No name is a drawing with nothing under it. */
export interface About extends Partial<StrokeWords> {
  frame?: string
}

/** The same from its facts, in the language of who reads. The frame has the name it has
 *  now, and none when the comment is about the frame itself. */
export function aboutFacts(facts: StrokeFacts, frame: string | undefined, locale: Locale): About {
  const isInFrame = facts.frame !== undefined && facts.does !== 'page'
  return { ...personWords(facts, locale), ...(isInFrame && frame ? { frame } : {}) }
}

/* reading the name of a layer reads the whole of its frame: once for each version */
const read = new WeakMap<ElementComment, { of: unknown[]; about: About }>()

export function aboutComment(canvas: Canvas, comment: ElementComment, locale: Locale): About {
  const frameId = commentFrameId(comment)
  const frame = canvas.frames.find((f) => f.id === frameId)
  const facts = factsIn(comment.targets)
  if (facts) return aboutFacts(facts, frame?.name, locale)
  const of = [frame?.htmlDeferred ? null : frame?.html, frame?.name, frame ? null : canvas.pages]
  const known = read.get(comment)
  if (known?.of.every((was, i) => was === of[i])) return known.about
  if (hasLeftPage(canvas, comment)) {
    const about = { name: nameOfGone(comment), ...(frame ? { frame: frame.name } : {}) }
    read.set(comment, { of, about })
    return about
  }
  const target = comment.targets?.[0]
  const elementId = target?.elementId ?? comment.elementId
  const about = thingName(canvas, {
    pageId: comment.pageId ?? '',
    drawn: !!comment.ink,
    ...(frameId ? { frameId } : {}),
    ...(elementId ? { elementId } : {}),
    ...(target?.selector ? { selector: target.selector } : {}),
  })
  read.set(comment, { of, about })
  return about
}

/**
 * What one reads for a comment, in its pin, its tip and the list. This is the one
 * place that finds words for a comment that has none: the thing it is about, and what
 * the ink says of it. "Small line, goes away"
 */
export function wordsOf(canvas: Canvas | null, comment: ElementComment, t: Translate, locale: Locale): string {
  if (comment.text.trim()) return comment.text
  const target = comment.targets?.[0]
  const { name, says } = canvas ? aboutComment(canvas, comment, locale) : {}
  if (name && says) return `${name}, ${says}`
  return name ?? (target ? targetLabel(target, t('ink.imageRegion')) : t('ink.drawing'))
}

/** What a mark from before said with its colour, when it is not "fix it": "Keep", or "Idea". */
export function saidByColour(comment: ElementComment, t: Translate): string | undefined {
  if (!isReviewMark(comment) || comment.intent === 'fix') return undefined
  return t(comment.intent === 'keep' ? 'ink.intentKeep' : 'ink.intentIdea')
}
