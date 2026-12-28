import { isDrawingTool, type Tool } from './tools'

/** The one black line above the bar of a computer: how a tool works, what a pull does, the sliders of the
 *  frame that is picked, the key that asks beside it, what a commenter may do. */
export type BarLine = 'tool' | 'pull' | 'sliders' | 'hint' | 'comment'

/** Which one stands there now. Only one ever does, and this is the only place that says which goes first.
 *  Mark says how it works over its own bar, so nothing stands here meanwhile. */
export function barLine({
  tool,
  isPulling,
  hasSliders,
  hasHint,
  isCommenter,
}: {
  tool: Tool
  isPulling: boolean
  hasSliders: boolean
  /** nobody has opened the line that asks in this browser yet (AskHint) */
  hasHint: boolean
  isCommenter: boolean
}): BarLine | null {
  if (isDrawingTool(tool)) return 'tool'
  if (tool === 'mark') return null
  if (isPulling) return 'pull'
  if (hasSliders) return 'sliders'
  if (hasHint) return 'hint'
  return isCommenter ? 'comment' : null
}
