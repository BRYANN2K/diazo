import { useEffect, useState } from 'react'
import { visibleWindow, type VisibleWindow } from '../lib/visibleWindow'

const same = (a: VisibleWindow, b: VisibleWindow) => a.top === b.top && a.bottom === b.bottom && a.height === b.height

/** `visibleWindow()`, followed while the keyboard comes and goes. */
export function useVisibleWindow(): VisibleWindow {
  const [seen, setSeen] = useState(visibleWindow)
  useEffect(() => {
    const read = () =>
      setSeen((before) => {
        const now = visibleWindow()
        return same(before, now) ? before : now
      })
    const viewport = window.visualViewport
    viewport?.addEventListener('resize', read)
    viewport?.addEventListener('scroll', read)
    window.addEventListener('resize', read)
    read()
    return () => {
      viewport?.removeEventListener('resize', read)
      viewport?.removeEventListener('scroll', read)
      window.removeEventListener('resize', read)
    }
  }, [])
  return seen
}
