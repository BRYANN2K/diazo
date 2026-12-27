import { useLayoutEffect, useMemo, useRef } from 'react'

/** The key that is down on the row. A row that goes away under a held arrow would leave the rest of its
 *  presses to the canvas, which moves the frame with them. */
export function useHeldKey() {
  const held = useRef<string | null>(null)
  useLayoutEffect(
    () => () => {
      const key = held.current
      if (!key) return
      const onKey = (e: globalThis.KeyboardEvent) => {
        if (e.key !== key || !e.repeat) return over()
        e.preventDefault()
        e.stopPropagation()
      }
      const over = () => {
        window.removeEventListener('keydown', onKey, true)
        window.removeEventListener('keyup', over, true)
      }
      window.addEventListener('keydown', onKey, true)
      window.addEventListener('keyup', over, true)
    },
    [],
  )
  return useMemo(
    () => ({ press: (key: string) => void (held.current = key), release: () => void (held.current = null) }),
    [],
  )
}
