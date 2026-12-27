import { isDrawingTool, type Tool } from './tools'

/** The one black line above the bar of a computer: how a tool works, what a pull does, the sliders of the
 *  frame that is picked, what a commenter may do. */
export type BarLine = 'tool' | 'pull' | 'sliders' | 'comment'

/** Which one stands there now. Only one ever does, and this is the only place that says which goes first.
 *  Mark says how it works over its own bar, so nothing stands here meanwhile. */
export function barLine({
  tool,
  isPulling,
  hasSliders,
  isCommenter,
}: {
  tool: Tool
  isPulling: boolean
  hasSliders: boolean
  isCommenter: boolean
}): BarLine | null {
  if (isDrawingTool(tool)) return 'tool'
  if (tool === 'mark') return null
  if (isPulling) return 'pull'
  if (hasSliders) return 'sliders'
  return isCommenter ? 'comment' : null
}
