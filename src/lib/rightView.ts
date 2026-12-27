import { useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import type { Canvas } from '../../shared/types'
import { useStore } from './store'

/* What the column at the right of the editor shows: one thing at a time, said
   here and nowhere else. What is picked says it, and with nothing picked it is
   the open page. */

export type RightView =
  | { of: 'page' }
  | { of: 'frame'; frameId: string }
  | { of: 'element'; frameId: string; selector: string }
  | { of: 'frames'; frameIds: string[] }

interface Picked {
  canvas: Canvas | null
  selectedId: string | null
  selectedIds: string[]
  selectedElement: { frameId: string; selector: string } | null
}

const has = (canvas: Canvas | null, frameId: string) => !!canvas?.frames.some((frame) => frame.id === frameId)

export function viewOfPicked({ canvas, selectedId, selectedIds, selectedElement }: Picked): RightView {
  if (selectedIds.length > 1) return { of: 'frames', frameIds: selectedIds }
  if (!selectedId || !has(canvas, selectedId)) return { of: 'page' }
  /* the last one, when several elements are picked */
  if (selectedElement?.frameId === selectedId)
    return { of: 'element', frameId: selectedId, selector: selectedElement.selector }
  return { of: 'frame', frameId: selectedId }
}

/** What the column shows now. While the menu of a right click on the canvas is
 *  open it holds what it showed, unless that is gone. */
export function useRightView(): RightView {
  const picked = useStore(useShallow(viewOfPicked))
  const [shown, setShown] = useState(picked)
  const held = useStore((s) => !!s.ctxMenu && (!('frameId' in shown) || has(s.canvas, shown.frameId)))
  if (held || shown === picked) return shown
  setShown(picked)
  return picked
}
