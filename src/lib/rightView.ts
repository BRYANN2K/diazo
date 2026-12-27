import { useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import type { Canvas } from '../../shared/types'
import { phoneLayout } from '../hooks/use-mobile'
import type { RightList, RightTab } from './rightTab'
import { canEditOpenCanvas, useStore, type State } from './store'

/* What the column at the right of the editor shows: one thing at a time, said
   here and nowhere else. */

type Column = Pick<State, 'canvas' | 'rightColumnOpen' | 'rightTab' | 'rightList' | 'readerColumnOpen' | 'readerShows'>

/** What the column holds, or nothing while it is folded. Somebody who can edit has a
 *  list while one is open, else the tab they used last. Somebody who cannot has the
 *  comments or the conversation, and nothing of what this browser keeps for an editor. */
export function rightShown(s: Column): RightTab | RightList | null {
  if (!canEditOpenCanvas(s)) return s.readerColumnOpen ? s.readerShows : null
  if (s.rightList) return s.rightList.folded ? null : s.rightList.of
  return s.rightColumnOpen ? s.rightTab : null
}

/** Somebody has just pointed at a thing, on the canvas or in Layers, with the pointer
 *  or the keys: a list gives its place back, for they asked for that thing. Called once
 *  the pointer is up, or the menu of a right click closed, also for what was picked
 *  already. What the app picks on its way (a comment one goes to, a thing just made, an
 *  undo, a link) does not come through here. With nothing or several frames picked, or
 *  the list out of view, it stays. */
export function pickedByHand(): void {
  const s = useStore.getState()
  if (phoneLayout() || s.uiHidden || !canEditOpenCanvas(s) || !s.rightList || s.rightList.folded) return
  if ('frameId' in viewOfPicked(s)) s.setRightList(null)
}

/* What the settings are about: what is picked, and with nothing picked the open
   page. */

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

/** What the settings are about now. While the menu of a right click on the canvas is
 *  open it holds what it showed, unless that is gone. */
export function useRightView(): RightView {
  const picked = useStore(useShallow(viewOfPicked))
  const [shown, setShown] = useState(picked)
  const held = useStore((s) => !!s.ctxMenu && (!('frameId' in shown) || has(s.canvas, shown.frameId)))
  if (held || shown === picked) return shown
  setShown(picked)
  return picked
}
