import { commentFrameId, isReviewMark, targetLabel } from '../../shared/reviewInk'
import type { Canvas, ElementComment } from '../../shared/types'
import type { Translate } from './i18n'
import { thingName } from './thingName'

/** The name of the thing a comment is about, and the frame it is in. No name is a
 *  drawing with nothing under it. */
export type About = ReturnType<typeof thingName>

/* reading the name of a layer reads the whole of its frame: once for each version */
const read = new WeakMap<ElementComment, { of: unknown[]; about: About }>()

export function aboutComment(canvas: Canvas, comment: ElementComment): About {
  const frameId = commentFrameId(comment)
  const frame = canvas.frames.find((f) => f.id === frameId)
  const of = [frame?.htmlDeferred ? null : frame?.html, frame?.name, frame ? null : canvas.pages]
  const known = read.get(comment)
  if (known?.of.every((was, i) => was === of[i])) return known.about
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
 * place that finds words for a comment that has none: the thing it is about.
 */
export function wordsOf(canvas: Canvas | null, comment: ElementComment, t: Translate): string {
  if (comment.text.trim()) return comment.text
  const target = comment.targets?.[0]
  const { name } = canvas ? aboutComment(canvas, comment) : {}
  return name ?? (target ? targetLabel(target, t('ink.imageRegion')) : t('ink.drawing'))
}

/** What a mark from before said with its colour, when it is not "fix it": "Keep", or "Idea". */
export function saidByColour(comment: ElementComment, t: Translate): string | undefined {
  if (!isReviewMark(comment) || comment.intent === 'fix') return undefined
  return t(comment.intent === 'keep' ? 'ink.intentKeep' : 'ink.intentIdea')
}
