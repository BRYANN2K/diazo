import { isOnItsInk, strokeRelation, type MarkComment, type MarkIntent, type MarkTarget } from './reviewInk.ts'
import type { ElementComment } from './types.ts'

/**
 * What a comment shows, in a few words of English for an agent: `get_review`,
 * `get_comments` and the Diazo Agent all say it with these. The browser says it in
 * the language of who looks.
 */

const SHORT = 60

/** Words of the page or of a person inside a sentence of ours: on one line, short, and
 *  between quotes that nothing in them can close. */
export function quoted(words: string, most = SHORT): string {
  return `“${oneLine(words, most).replace(/[“”]/g, '"')}”`
}

/** The same without the quotes, for a name at the head of a line. */
export function oneLine(words: string, most = SHORT): string {
  /* controls, line ends and the marks that turn the direction of a text too */
  const flat = words.replace(/[\s\p{Cc}\u200e\u200f\u2028-\u202e\u2066-\u2069]+/gu, ' ').trim()
  const letters = Array.from(flat)
  return letters.length > most ? `${letters.slice(0, most - 1).join('')}…` : flat
}

/** What an old mark asks, in the place of its colour. */
export const WHAT_IT_ASKS: Readonly<Record<MarkIntent, string>> = {
  fix: 'change it',
  keep: 'keep it as it is',
  idea: 'a question',
}

type Gesture = 'circled' | 'crossed' | 'an arrow to' | 'an arrow from' | 'clicked'

function near(point: { x: number; y: number } | undefined, { bbox }: MarkTarget): boolean {
  const slack = 6
  return (
    !!point &&
    point.x >= bbox.x - slack &&
    point.x <= bbox.x + bbox.width + slack &&
    point.y >= bbox.y - slack &&
    point.y <= bbox.y + bbox.height + slack
  )
}

/** An arrow is about the thing under its head, or, when it runs on to another frame,
 *  about the thing it leaves. */
function gestureOf(mark: MarkComment, target: MarkTarget): Gesture {
  if (target.click) return 'clicked'
  if (target.relation === 'encloses') return 'circled'
  if (target.relation === 'crosses') return 'crossed'
  if (!mark.refs?.length) return 'an arrow to'
  const strokes = mark.ink.local ?? []
  if (strokes.some((points) => near(points.at(-1), target))) return 'an arrow to'
  return strokes.some((points) => near(points[0], target)) ? 'an arrow from' : 'an arrow to'
}

function targetWords(target: MarkTarget): string {
  if (target.kind === 'image-region') return 'a part of the image'
  return target.text ? quoted(target.text) : `the ${oneLine(target.tag ?? 'element')}`
}

/** The ink itself, when nothing is under it. */
function shapeOf({ ink }: MarkComment): string {
  const [first] = ink.strokes
  if (!first || ink.strokes.length > 1) return `a drawing of ${ink.strokes.length} strokes`
  if (first.kind === 'arrow') return 'an arrow'
  return strokeRelation(first) === 'encloses' ? 'a loop' : 'a line'
}

/**
 * What was drawn: "circled “by Monday.”", "crossed “Free”", "an arrow to “Buy”". This is
 * the one place that says it. `frameName` names the other frames that a stroke reaches.
 * A click has no drawing: "clicked".
 */
export function whatWasDrawn(comment: ElementComment, frameName: (id: string) => string | undefined): string {
  if (!isOnItsInk(comment)) return 'clicked'
  const said: string[] = []
  let last: Gesture | undefined
  for (const target of comment.targets ?? []) {
    const gesture = gestureOf(comment, target)
    said.push(gesture === last ? targetWords(target) : `${gesture} ${targetWords(target)}`)
    last = gesture
  }
  if (!said.length) said.push(shapeOf(comment))
  for (const { frameId } of comment.refs ?? []) {
    const name = frameName(frameId)
    said.push(`on to the frame ${name === undefined ? 'that is gone' : quoted(name)}`)
  }
  return said.join(', ')
}
