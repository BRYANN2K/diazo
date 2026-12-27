import { phoneLayout, useIsMobile } from '../hooks/use-mobile'
import { useStore } from './store'

/* The layers live in the left column of a computer, whose choice is kept, and
   in a sheet on a phone, which starts closed. L, the menus and the shell's View
   menu speak of "the layers" and mean whichever this window has. */

const isOpen = (s: ReturnType<typeof useStore.getState>, phone: boolean) => (phone ? s.layersSheetOpen : s.columnOpen)

export function layersOpen(): boolean {
  return isOpen(useStore.getState(), phoneLayout())
}

export function useLayersOpen(): boolean {
  const phone = useIsMobile()
  return useStore((s) => isOpen(s, phone))
}

export function toggleLayers(): void {
  const s = useStore.getState()
  if (phoneLayout()) s.setLayersSheetOpen(!s.layersSheetOpen)
  else s.setColumnOpen(!s.columnOpen)
}
