import { phoneLayout, useIsMobile } from '../hooks/use-mobile'
import type { RightTab } from './rightTab'
import { rightShown } from './rightView'
import { canCommentOpenCanvas, canEditOpenCanvas, useStore } from './store'

/* The conversation is in the column at the right of a computer, and in a sheet
   on a phone, which starts closed. Whether it is in view, and every way to bring
   it in view or back to the settings, are here. A guest has none of it: their
   callers leave them out. */

const inView = (s: ReturnType<typeof useStore.getState>, phone: boolean) =>
  phone ? s.askSheetOpen : rightShown(s) === 'agent' && !s.uiHidden

export function useAskInView(): boolean {
  const phone = useIsMobile()
  return useStore((s) => inView(s, phone))
}

/** One of an editor's two tabs. Whatever was being typed in the other is left
 *  first, as by a click anywhere else: a hidden field must not keep the keyboard. */
export function showRightTab(tab: RightTab): void {
  const s = useStore.getState()
  const focused = document.activeElement
  if (s.rightTab !== tab && focused instanceof HTMLElement && focused.closest('[data-right-panel]')) focused.blur()
  s.setRightTab(tab)
}

function openColumn(tab: RightTab): void {
  const s = useStore.getState()
  if (s.uiHidden) s.toggleUiHidden()
  if (!canEditOpenCanvas(s)) return s.setReaderColumnOpen(true)
  showRightTab(tab)
  s.setRightColumnOpen(true)
}

/** Brings the conversation in view, on the view it has: from a folded column,
 *  from the settings, or with the interface hidden. */
export function openAsk(): void {
  if (!phoneLayout()) return openColumn('agent')
  const s = useStore.getState()
  if (s.uiHidden) s.toggleUiHidden()
  s.setAskSheetOpen(true)
}

/** Opens the conversation with the cursor in its field, for whoever has one: an
 *  editor writes to the agent, somebody who can only comment writes to the room.
 *  On a phone the keys and the buttons that do this are an editor's. */
export function openAskField(): void {
  const s = useStore.getState()
  const writes = phoneLayout() ? canEditOpenCanvas : canCommentOpenCanvas
  if (!s.canvas || !writes(s)) return
  s.setAskView('ask')
  openAsk()
  s.requestComposerFocus()
}

/** The settings of what is picked, or of the page: an editor's, on a computer. */
export function openSettings(): void {
  if (!phoneLayout() && canEditOpenCanvas(useStore.getState())) openColumn('settings')
}

/** Ask in the View menu: the one door that also puts it away. An editor is back
 *  on the settings; the column of somebody who cannot edit closes. */
export function toggleAsk(): void {
  const s = useStore.getState()
  if (phoneLayout()) return s.setAskSheetOpen(!s.askSheetOpen)
  if (!inView(s, false)) openAsk()
  else if (canEditOpenCanvas(s)) showRightTab('settings')
  else s.setReaderColumnOpen(false)
}
