import { inkOnFrame } from '../shared/commentPlace.ts'
import type { TurnedRect } from '../shared/frameRotation.ts'
import { oneLine, quoted } from '../shared/markWords.ts'
import type { InkBox } from '../shared/reviewInk.ts'
import { sketchBox, sketchOf, type SketchSide } from '../shared/sketch.ts'
import { agentSketch } from '../shared/sketchWords.ts'
import { nounOf, ownName } from '../shared/strokeWords.ts'
import type { ElementComment } from '../shared/types.ts'

/**
 * What an agent reads of a sketch: what it looks like, how big it is in the px of its frame,
 * and what is just above it and just below it. `get_review`, `get_comments` and the Diazo
 * Agent all say it with these. The names are those of the page, so they are between quotes.
 */

export interface SketchBrief {
  /** "Sketch, Pricing" */
  name: string
  /** "a photo, two lines, a button", or "a sketch" when nobody can tell */
  looks: string
  /** in the px of the frame, whole numbers; what goes over its edge is left out */
  box?: InkBox
  /** "just below the title “Our plans”", or "at the top of the page". Missing when nobody knows */
  above?: string
  below?: string
}

type SketchFrame = TurnedRect & { name: string }

/** Undefined for a comment that is no sketch. The frame has the name it has now. */
export function sketchBrief(comment: ElementComment, frame: SketchFrame | undefined): SketchBrief | undefined {
  const sketch = sketchOf(comment)
  if (!sketch || !comment.ink) return undefined
  const box = frame && sketchBox(inkOnFrame(comment.ink, frame))
  const above = sideWords(sketch.above, 'just below', 'at the top of the page')
  const below = sideWords(sketch.below, 'just above', 'at the end of the page')
  return {
    name: frame ? `Sketch, ${oneLine(frame.name, 80)}` : 'Sketch',
    looks: agentSketch(sketch) ?? 'a sketch',
    ...(box ? { box: inside(box, frame) } : {}),
    ...(above ? { above } : {}),
    ...(below ? { below } : {}),
  }
}

/** Where the sketch is from the thing that is on one side of it. */
function sideWords(side: SketchSide | undefined, from: string, end: string): string | undefined {
  if (!side) return undefined
  if (side === 'edge') return end
  const name = ownName(side) ?? side.text
  return `${from} the ${nounOf(side)}${name ? ` ${quoted(name, 80)}` : ''}`
}

function inside({ x, y, width, height }: InkBox, frame: TurnedRect): InkBox {
  const [left, top] = [Math.max(0, Math.round(x)), Math.max(0, Math.round(y))]
  const right = Math.min(Math.round(frame.width), Math.round(x + width))
  const bottom = Math.min(Math.round(frame.height), Math.round(y + height))
  return { x: left, y: top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) }
}

/** On one line: "Sketch, Pricing: a photo, two lines, a button". */
export const sketchLine = ({ name, looks }: SketchBrief): string => `${name}: ${looks}`

/** Its size and its place, in one sentence. */
export function sketchPlace({ box, above, below }: SketchBrief): string | undefined {
  const size = box && `${box.width} by ${box.height}px, from (${box.x}, ${box.y}) in the frame`
  const said = [size, above, below].filter((part) => part !== undefined).join(', ')
  return said ? `${said.charAt(0).toUpperCase()}${said.slice(1)}.` : undefined
}

/** What the JSON of `get_review` and `get_comments` has more for a sketch; nothing for another
 *  comment. */
export function sketchForAgent(comment: ElementComment, frame: SketchFrame | undefined) {
  const brief = sketchBrief(comment, frame)
  if (!brief) return {}
  const { box, above, below } = brief
  return {
    shows: sketchLine(brief),
    sketch: { ...(box ? { box } : {}), ...(above ? { above } : {}), ...(below ? { below } : {}) },
  }
}
