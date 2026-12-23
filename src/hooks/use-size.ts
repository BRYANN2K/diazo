import { useCallback, useState } from 'react'

export interface Size {
  width: number
  height: number
}

const NONE: Size = { width: 0, height: 0 }

/** How big an element is, kept current: give it the ref. Nothing until it is
 *  laid out. */
export function useSize(): [(node: HTMLElement | null) => (() => void) | undefined, Size] {
  const [size, setSize] = useState(NONE)
  const ref = useCallback((node: HTMLElement | null) => {
    if (!node) return undefined
    const measure = () => {
      const { offsetWidth: width, offsetHeight: height } = node
      setSize((was) => (was.width === width && was.height === height ? was : { width, height }))
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  return [ref, size]
}
