import { useLayoutEffect, type RefObject } from 'react'

/* The notices and the card of a new version keep the bottom right corner of the
   window (ToastStack, UpdateCard). What stands above the bar is in the middle, and
   a long notice in a small window would lie on it. So when one of them would, both
   go up, just enough, and come back down when that is gone. They are mounted
   outside the page: --float-bottom on <html> is what they stand on. */

/** the air between a notice and what it goes over */
const GAP = 12
/** how far the card of a new version stands over the notices (UpdateCard) */
const CARD_UP = 58
/* a notice behind the one in front rises 14px and is 5% smaller, and two of them
   show (toast.tsx) */
const PEEK = 14
const SHRINK = 0.05
const PEEKS = 2
export const STANDS_ABOVE =
  '[data-beside-place], [data-access-note], [data-ask-hint], [data-tool-line], [data-tune-says], [data-comment-line], [data-review-hint], [data-review-chip], [data-runs-more], [data-run-card] > *'

/** The line that asks, when it stands beside a thing and not in the stack, and its list. */
const ASKS = '[data-ask-beside]'
const ASKS_BOXES = `${ASKS}, ${ASKS} [data-ask-menu]`

/** From the bottom of the window, and from its right edge. */
interface Box {
  bottom: number
  top: number
  right: number
  left: number
}

/** Where it stands once it has come in: an entrance moves it on the way. */
export function boxAboveBar(el: HTMLElement, dock: HTMLElement): Box {
  const { left, bottom } = dock.getBoundingClientRect()
  let [x, y] = [0, 0]
  for (let at: HTMLElement | null = el; at && at !== dock; at = at.offsetParent as HTMLElement | null) {
    x += at.offsetLeft
    y += at.offsetTop
  }
  const top = innerHeight - bottom + dock.offsetHeight - y
  const right = innerWidth - left - x - el.offsetWidth
  return { top, bottom: top - el.offsetHeight, right, left: right + el.offsetWidth }
}

/** The same for what is not in the stack. */
function boxOnScreen(el: Element): Box {
  const { left, top, right, bottom } = el.getBoundingClientRect()
  return { top: innerHeight - top, bottom: innerHeight - bottom, right: innerWidth - right, left: innerWidth - left }
}

interface Size {
  up: number
  width: number
  height: number
}

function noticesSize(): Size | null {
  const toasts = [...document.querySelectorAll<HTMLElement>('[data-slot="toast-stack"] > [data-slot="toast"]')]
    .reverse()
    .slice(0, PEEKS + 1)
  if (!toasts[0]) return null
  const behind = toasts.length - 1
  return {
    up: 0,
    /* each is drawn smaller about its own middle */
    width: Math.max(...toasts.map((toast, depth) => toast.offsetWidth * (1 - (SHRINK * depth) / 2))),
    height: toasts[0].offsetHeight * (1 - SHRINK * behind) + PEEK * behind,
  }
}

/** The lowest place from `base` up where none of `sizes` lies on one of `boxes`, or
 *  `base` in a window too low, where that would put one out of it. */
export function noticesBottom(base: number, right: number, sizes: Size[], boxes: Box[], windowHeight: number): number {
  const isClear = (bottom: number) =>
    sizes.every(({ up, width, height }) =>
      boxes.every(
        (box) =>
          right + width <= box.right ||
          bottom + up >= box.top ||
          bottom + up + height <= box.bottom ||
          right >= box.left,
      ),
    )
  const isInWindow = (bottom: number) => sizes.every(({ up, height }) => bottom + up + height <= windowHeight)
  const places = boxes.flatMap((box) => sizes.map(({ up }) => box.top + GAP - up)).filter((place) => place > base)
  return [base, ...places.sort((a, b) => a - b)].find((place) => isClear(place) && isInWindow(place)) ?? base
}

/** `shown` names the notices on the screen, since another one has another width, and
 *  which line that asks is open. */
export function useNoticeLift(
  dock: RefObject<HTMLElement | null>,
  { on, base, right, shown }: { on: boolean; base: number; right: number; shown: string },
): void {
  useLayoutEffect(() => {
    const el = dock.current
    if (!on || !el) return
    const root = document.documentElement.style
    /* the card has no name of its own: it is the live region that stands on the variable */
    const card = document.querySelector<HTMLElement>('[aria-live][class*="--float-bottom"]')
    const place = () => {
      const notices = noticesSize()
      const sizes = notices ? [notices] : []
      if (card?.offsetHeight) sizes.push({ up: CARD_UP, width: card.offsetWidth, height: card.offsetHeight })
      const boxes = [...el.querySelectorAll<HTMLElement>(STANDS_ABOVE)].map((one) => boxAboveBar(one, el))
      boxes.push(...[...document.querySelectorAll(ASKS_BOXES)].map(boxOnScreen))
      root.setProperty('--float-bottom', `${noticesBottom(base, right, sizes, boxes, innerHeight)}px`)
    }
    place()
    const sizes = new ResizeObserver(place)
    const front = document.querySelector('[data-slot="toast-stack"] > [data-depth="0"]')
    for (const watched of [el, card, front]) if (watched) sizes.observe(watched)
    /* the dock is as wide as the bar, so another line in it may not change its size */
    const inside = new MutationObserver(place)
    inside.observe(el, { subtree: true, childList: true, characterData: true })
    /* the line follows its thing by its style alone */
    const asks = document.querySelector(ASKS)
    if (asks) {
      sizes.observe(asks)
      inside.observe(asks, { subtree: true, childList: true, attributes: true, attributeFilter: ['style'] })
    }
    window.addEventListener('resize', place)
    return () => {
      sizes.disconnect()
      inside.disconnect()
      window.removeEventListener('resize', place)
      root.removeProperty('--float-bottom')
    }
  }, [dock, on, base, right, shown])
}
