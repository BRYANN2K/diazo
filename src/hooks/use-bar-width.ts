import { useLayoutEffect, useState, type RefObject } from 'react'

/** How wide the bar in `dock` asks to be, whatever cuts it: its tools change
 *  with the role, and Review Ink has a bar of its own. */
export function useBarWidth(dock: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const root = dock.current
    if (!root) return
    const bar = () => root.querySelector<HTMLElement>('[data-slot="toolbar"]')
    const read = () => {
      const el = bar()
      if (el) setWidth(Math.max(el.offsetWidth, el.scrollWidth))
    }
    const sizes = new ResizeObserver(read)
    /* a cut bar keeps its size when what it holds grows, so its children are watched too */
    const watch = () => {
      const el = bar()
      sizes.disconnect()
      if (el) for (const part of [el, ...el.children]) sizes.observe(part)
      read()
    }
    watch()
    const parts = new MutationObserver(watch)
    parts.observe(root, { childList: true, subtree: true })
    return () => {
      sizes.disconnect()
      parts.disconnect()
    }
  }, [dock])
  return width
}
