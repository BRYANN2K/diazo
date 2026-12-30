import { hasToolLine, type Tool } from './tools'

/** The one black line above the bar of a computer: how to let go of a pin, the keys of two ideas, how a tool works, what a guide one drags can do,
 *  what a pull does, the slider one asks for, the sliders of the frame that is picked, the key that asks beside it, what a
 *  commenter may do. */
export type BarLine = 'pin' | 'ideas' | 'tool' | 'guide' | 'pull' | 'ask' | 'sliders' | 'hint' | 'comment'

/** Which one stands there now. Only one ever does, and this is the only place that says which goes first.
 *  A tool with a line, Mark among them, has the place as long as it is in the hand. */
export function barLine({
  isMovingPin,
  isComparing,
  tool,
  isGuiding,
  isPulling,
  isAsking,
  hasSliders,
  hasHint,
  isCommenter,
}: {
  /** a pin is in the hand (pinDrag.ts) */
  isMovingPin: boolean
  /** the card of two ideas is open (ideaCard.ts) */
  isComparing: boolean
  tool: Tool
  /** a guide of the rulers is in the hand */
  isGuiding: boolean
  isPulling: boolean
  /** the field that asks for a slider is open (TuneAsks) */
  isAsking: boolean
  hasSliders: boolean
  /** nobody has opened the line that asks in this browser yet (AskHint) */
  hasHint: boolean
  isCommenter: boolean
}): BarLine | null {
  if (isMovingPin) return 'pin'
  if (isComparing) return 'ideas'
  if (hasToolLine(tool)) return 'tool'
  if (isGuiding) return 'guide'
  if (isPulling) return 'pull'
  if (isAsking) return 'ask'
  if (hasSliders) return 'sliders'
  if (hasHint) return 'hint'
  return isCommenter ? 'comment' : null
}
