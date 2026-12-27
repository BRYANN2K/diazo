import { phoneLayout } from '../hooks/use-mobile'

/** How far out the canvas goes: a page of twelve wide frames fits between the two columns. */
const MIN_ZOOM = 0.02
/** The same on a phone, or in a window as narrow as one. */
const PHONE_MIN_ZOOM = 0.08
/* The settled world is laid out at up to this zoom too (settledLayoutZoom), so
   the desktop app stays sharp all the way in. That costs little: WebKit and
   Chromium both tile what is on screen, so backing memory follows the
   viewport rather than the zoom, and frame documents never re-lay out (each
   iframe undoes the zoom). */
const MAX_ZOOM = 16

/** The least and the most the canvas zooms, in the window as it is now. Every
 *  way to zoom asks here: the wheel, a pinch, the keys, the menu, a fit, a
 *  link, and following somebody. */
export function zoomLimits(): { min: number; max: number } {
  return { min: phoneLayout() ? PHONE_MIN_ZOOM : MIN_ZOOM, max: MAX_ZOOM }
}

/** `zoom`, or the nearest the canvas goes to. */
export function clampZoom(zoom: number): number {
  const { min, max } = zoomLimits()
  return Math.min(max, Math.max(min, zoom))
}
