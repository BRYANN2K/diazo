import { useLayoutEffect, useState, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import { useStripPadding } from '@/components/ui/app-inset'
import { listBesideSide, menuSide, type ListBesideSide, type MenuSide } from '@/lib/besidePlace'

/** between the line and its menu */
const GAP = 8
/** between its menu and the edges of the window, as for every menu */
const AIR = 12

/** What a menu shows and what it scrolls: its height with room for all of it. */
function wholeHeight(menu: HTMLElement): number {
  const scrolled = [menu, ...menu.querySelectorAll<HTMLElement>('[data-menu-scroll]')]
  return scrolled.reduce((sum, el) => sum + el.scrollHeight - el.clientHeight, menu.offsetHeight)
}

/** How far down the line its button is, whatever entrance they are in. */
function topInside(button: HTMLElement, line: HTMLElement): number {
  let top = 0
  for (let el: Element | null = button; el instanceof HTMLElement && el !== line; el = el.offsetParent)
    top += el.offsetTop
  return top
}

/**
 * Keeps a menu that opens from the line beside a thing (AskBeside) 8px from that line as it
 * moves. Spread what it gives on the content, a `PopoverContent` or a `DropdownMenuContent`
 * whose root is not modal, so that the canvas still moves under it.
 *
 * Radix places a menu again when something round its button scrolls, and the camera scrolls
 * nothing. So each time the line is moved, this says that what holds it has scrolled; and
 * once the menu has followed, that the menu has, for what opened from one of its rows. It
 * all happens before the next paint, and nothing runs while nothing moves.
 */
export function useBesideMenu({
  line,
  trigger,
  away,
  tallest = Infinity,
}: {
  /** none: the menu is somewhere else, and nothing changes for it */
  line: RefObject<HTMLElement | null> | undefined
  /** the button it opens from */
  trigger: RefObject<HTMLElement | null>
  /** the side of the line that is away from the thing */
  away: MenuSide
  /** the most it may be, in px */
  tallest?: number
}) {
  const { top, bottom } = useStripPadding(AIR)
  const [menu, ref] = useState<HTMLElement | null>(null)
  const [place, setPlace] = useState<{ side: MenuSide; sideOffset: number }>({ side: away, sideOffset: GAP })

  useLayoutEffect(() => {
    const box = line?.current
    const button = trigger.current
    if (!menu || !box || !button) return
    let was: MenuSide | null = null
    let offset = 0

    function choose() {
      const at = box!.getBoundingClientRect()
      const spare = { top: at.top - GAP - top, bottom: window.innerHeight - bottom - at.bottom - GAP }
      const side = menuSide(spare, Math.min(tallest, wholeHeight(menu!)), away, was)
      const above = topInside(button!, box!)
      const sideOffset = GAP + (side === 'top' ? above : box!.offsetHeight - above - button!.offsetHeight)
      const isSame = side === was && sideOffset === offset
      was = side
      offset = sideOffset
      return isSame ? null : { side, sideOffset }
    }
    function follow() {
      const next = choose()
      if (next) flushSync(() => setPlace(next))
      box!.parentElement?.dispatchEvent(new Event('scroll'))
    }

    const first = choose()
    // eslint-disable-next-line react/set-state-in-effect -- where the line is, read once the menu is there
    if (first) setPlace(first)
    /* the line is moved by its style (usePlace) */
    const moved = new MutationObserver(follow)
    moved.observe(box, { attributeFilter: ['style'] })
    const followed = new MutationObserver(() => menu.dispatchEvent(new Event('scroll')))
    if (menu.parentElement) followed.observe(menu.parentElement, { attributeFilter: ['style'] })
    const resized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(follow)
    resized?.observe(box)
    resized?.observe(menu)
    window.addEventListener('resize', follow)
    return () => {
      moved.disconnect()
      followed.disconnect()
      resized?.disconnect()
      window.removeEventListener('resize', follow)
    }
  }, [menu, line, trigger, away, tallest, top, bottom])

  return line ? { ref, ...place, avoidCollisions: false } : {}
}

/**
 * The side a panel opens on from a row of a menu that may move, held as the menu holds its
 * own (listBesideSide), or it would jump at the limit. Give it `list`, the panel, once it
 * is open.
 *
 * It reads the row, the window and the width of the panel, and watches what moves the row:
 * the place of the menu and the window. None of them depends on the side, so it cannot call
 * itself. `data-side`, where Radix put the panel, does, and is never read.
 *
 * As the window changes size, the row is moved in several steps, and a side chosen between
 * two of them would be wrong. So it is chosen in the next frame; until then Radix has the
 * panel where it fits.
 */
export function useListSide(row: RefObject<HTMLElement | null>, list: HTMLElement | null, gap: number) {
  const { left, right } = useStripPadding(AIR)
  const [side, setSide] = useState<ListBesideSide>('right')
  useLayoutEffect(() => {
    if (!list) return
    let was: ListBesideSide | null = null
    let width = window.innerWidth
    let frame = 0
    function choose() {
      const at = row.current?.getBoundingClientRect()
      if (!at || window.innerWidth !== width) return
      const spare = { left: at.left - gap - left, right: window.innerWidth - right - at.right - gap }
      const next = listBesideSide(spare, list!.offsetWidth, was)
      if (next === was) return
      was = next
      setSide(next)
    }
    choose()
    const moved = new MutationObserver(() => flushSync(choose))
    const menu = row.current?.closest('[data-radix-popper-content-wrapper]')
    if (menu) moved.observe(menu, { attributeFilter: ['style'] })
    const settle = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        width = window.innerWidth
        choose()
      })
    }
    /* told after the frame callbacks of its own frame, so `settle` is in the next one */
    const resized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(settle)
    resized?.observe(document.documentElement)
    return () => {
      moved.disconnect()
      resized?.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [row, list, gap, left, right])
  return side
}
