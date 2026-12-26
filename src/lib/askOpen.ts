import { phoneLayout, useIsMobile } from '../hooks/use-mobile'
import { useStore } from './store'

/* Ask is a tab of the left column on a computer, and a sheet on a phone, which
   starts closed. The doors to Ask, and whatever gives way to it, ask here
   whether it is in view. A guest has no Ask: their callers leave them out. */

const inView = (s: ReturnType<typeof useStore.getState>, phone: boolean) =>
  phone ? s.askSheetOpen : s.columnOpen && s.leftTab === 'ask' && !s.uiHidden

export function useAskInView(): boolean {
  const phone = useIsMobile()
  return useStore((s) => inView(s, phone))
}

/** Brings Ask in view on the view it has, from a closed column, from another
 *  tab, or with the interface hidden. */
export function openAsk(): void {
  const s = useStore.getState()
  if (s.uiHidden) s.toggleUiHidden()
  if (phoneLayout()) return s.setAskSheetOpen(true)
  s.setLeftTab('ask')
  s.setColumnOpen(true)
}

/** Ask in the View menu: the one door that also puts it away. */
export function toggleAsk(): void {
  const s = useStore.getState()
  const phone = phoneLayout()
  if (!inView(s, phone)) openAsk()
  else if (phone) s.setAskSheetOpen(false)
  else s.setColumnOpen(false)
}
