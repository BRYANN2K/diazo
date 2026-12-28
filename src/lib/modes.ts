import { phoneLayout } from '../hooks/use-mobile'
import { showRightTab } from './askOpen'
import { canEditOpenCanvas, useStore } from './store'
import type { Tool } from './tools'

/* What is on until it is turned off, from any of its doors. */

/** Prototype mode is also a part of the settings of a picked element. With the
 *  conversation in their place, turning it on brings them back. */
export function togglePrototypeMode(): void {
  const s = useStore.getState()
  const on = !s.prototypeMode
  s.setPrototypeMode(on)
  if (on && s.selectedElement && canEditOpenCanvas(s) && !phoneLayout()) showRightTab('settings')
}

/** A tool chosen in a menu; chosen again, Select is back. */
export function toggleTool(tool: Tool): void {
  const s = useStore.getState()
  s.setTool(s.tool === tool ? 'select' : tool)
}
