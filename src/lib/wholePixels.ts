import { useLayoutEffect } from 'react'
import { CAMERA_SETTLE_MS } from './layoutZoom'
import { useStore } from './store'

/**
 * The pins fall on whole pixels of the screen once the canvas is still (`pin-point` in
 * src/styles.css). Here the layer learns where the camera rests and how many pixels the
 * screen has in one of the page. Nothing is written while the camera moves, and no pin
 * is rendered for it: CSS works out the part of a pixel of each.
 */
export function useWholePixels(layer: HTMLElement | null) {
  useLayoutEffect(() => {
    if (!layer) return
    let timer = 0
    const rest = () => {
      const { x, y, zoom } = useStore.getState().viewport
      const px = 1 / devicePixelRatio
      /* half a pixel is in the place already, so that what is left over says which pixel is nearest */
      const at = { x: x + px / 2, y: y + px / 2, zoom }
      for (const [name, value] of Object.entries(at)) layer.style.setProperty(`--still-${name}`, `${value}px`)
      layer.style.setProperty('--px', `${px}px`)
      layer.style.setProperty('--half-px', `${px / 2}px`)
    }
    rest()
    const stop = useStore.subscribe((s, prev) => {
      if (s.viewport === prev.viewport) return
      window.clearTimeout(timer)
      timer = window.setTimeout(rest, CAMERA_SETTLE_MS)
    })
    /* the zoom of the browser, or a window that goes to another screen */
    window.addEventListener('resize', rest)
    let density: MediaQueryList | undefined
    const onDensity = () => {
      rest()
      watchDensity()
    }
    function watchDensity() {
      density?.removeEventListener('change', onDensity)
      density = matchMedia(`(resolution: ${devicePixelRatio}dppx)`)
      density.addEventListener('change', onDensity)
    }
    watchDensity()
    return () => {
      stop()
      window.clearTimeout(timer)
      window.removeEventListener('resize', rest)
      density?.removeEventListener('change', onDensity)
    }
  }, [layer])
}
