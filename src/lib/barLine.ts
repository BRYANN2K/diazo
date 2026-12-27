import { isDrawingTool, type Tool } from './tools'

/** The one black line above the bar of a computer: how a tool works, what a pull does, the slider one
 *  asks for, the sliders of the frame that is picked, the key that asks beside it, what a commenter may do. */
export type BarLine = 'tool' | 'pull' | 'ask' | 'sliders' | 'hint' | 'comment'

/** Which one stands there now. Only one ever does, and this is the only place that says which goes first.
 *  Mark says how it works over its own bar, so nothing stands here meanwhile. */
export function barLine({
  tool,
  isPulling,
  isAsking,
  hasSliders,
  hasHint,
  isCommenter,
}: {
  tool: Tool
  isPulling: boolean
  /** the field that asks for a slider is open (TuneAsks) */
  isAsking: boolean
  hasSliders: boolean
  /** nobody has opened the line that asks in this browser yet (AskHint) */
  hasHint: boolean
  isCommenter: boolean
}): BarLine | null {
  if (isDrawingTool(tool)) return 'tool'
  if (tool === 'mark') return null
  if (isPulling) return 'pull'
  if (isAsking) return 'ask'
  if (hasSliders) return 'sliders'
  if (hasHint) return 'hint'
  return isCommenter ? 'comment' : null
}
