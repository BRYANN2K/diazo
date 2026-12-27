import { phoneLayout } from '../hooks/use-mobile'

const OPEN = [
  '[role="dialog"][data-state="open"]',
  '[role="alertdialog"][data-state="open"]',
  '[role="menu"][data-state="open"]',
  '[role="listbox"][data-state="open"]',
].join()

/** Whether a dialog, a menu, a list or a popover is open over the canvas. A tooltip is none
 *  of them: an Esc that closes one is still the canvas's. */
export const layerOpen = (): boolean => document.querySelector(OPEN) !== null

/** While a layer is open over the canvas, Esc is that layer's, wherever it was opened from,
 *  and also when the keyboard fell out of it. The canvas listens on the window: the key stops
 *  just before, once everything in the page has heard it. What is open is read first, since
 *  the layer closes on the way. The sheets of a phone stay as they are. */
export function keepLayerEscapes(): () => void {
  let layers = false
  const read = (e: KeyboardEvent) => {
    layers = e.key === 'Escape' && !phoneLayout() && layerOpen()
  }
  const keep = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && layers) e.stopPropagation()
  }
  window.addEventListener('keydown', read, true)
  document.addEventListener('keydown', keep)
  return () => {
    window.removeEventListener('keydown', read, true)
    document.removeEventListener('keydown', keep)
  }
}
