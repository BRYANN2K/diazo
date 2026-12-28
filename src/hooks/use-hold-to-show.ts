import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent, MouseEvent, PointerEvent } from 'react'
import { showPagesOfNow } from '../lib/pageShown'

/** What holds the page shown: a finger or the pointer, a key, or the two presses of a screen
 *  reader, which cannot hold one. */
export type Held = 'pointer' | 'key' | 'toggle'

const isPressKey = (key: string) => key === 'Enter' || key === ' '

/** A click comes this soon after the release of its pointer, if it is that pointer's. */
const CLICK_AFTER_RELEASE_MS = 500

/** A press that a screen reader makes up: it is over before it can be seen. */
const isMadeUp = (e: PointerEvent) => !e.pointerType || (e.pointerType === 'mouse' && !e.width && !e.height)

/**
 * Show another page as long as one presses, and the page of now again however the press ends: let
 * go, anywhere; the pointer taken away; the key let go; the focus gone; Esc; the window or the tab
 * left; or the button itself gone, with its menu. A key that repeats is the same press. `show` is
 * absent while there is nothing to show.
 */
export function useHoldToShow(show: (() => void) | undefined) {
  const held = useRef<Held | null>(null)
  /* when a real pointer was let go here: the click that follows is its own, and asks for nothing */
  const releasedAt = useRef<number | null>(null)
  const [how, setHow] = useState<Held | null>(null)

  const start = (by: Held) => {
    if (held.current || !show) return
    held.current = by
    setHow(by)
    show()
  }
  const stop = () => {
    if (!held.current) return
    held.current = null
    setHow(null)
    showPagesOfNow()
  }

  useEffect(() => {
    const away = () => {
      if (!held.current) return
      held.current = null
      setHow(null)
      showPagesOfNow()
    }
    const onHidden = () => document.hidden && away()
    const onEscape = (e: globalThis.KeyboardEvent) => e.key === 'Escape' && away()
    window.addEventListener('blur', away)
    window.addEventListener('keydown', onEscape, true)
    document.addEventListener('visibilitychange', onHidden)
    return () => {
      window.removeEventListener('blur', away)
      window.removeEventListener('keydown', onEscape, true)
      document.removeEventListener('visibilitychange', onHidden)
      away()
    }
  }, [])

  const letGo = () => held.current === 'pointer' && stop()
  const release = (e: PointerEvent) => {
    /* also a release that ends a press begun elsewhere: the menu clicks the line then */
    if (!isMadeUp(e)) releasedAt.current = e.timeStamp
    letGo()
  }
  return {
    how,
    handlers: {
      onPointerDown(e: PointerEvent<HTMLElement>) {
        if (e.button !== 0 || isMadeUp(e)) return
        /* the release comes here wherever it happens, outside the window too */
        e.currentTarget.setPointerCapture(e.pointerId)
        start('pointer')
      },
      onPointerUp: release,
      onPointerCancel: letGo,
      onLostPointerCapture: letGo,
      /* a long press with a finger is not for the menu of the browser */
      onContextMenu: (e: MouseEvent) => e.preventDefault(),
      onKeyDown(e: KeyboardEvent) {
        if (!isPressKey(e.key)) return
        /* the menu would take it as a choice, the canvas as the Hand */
        e.preventDefault()
        e.stopPropagation()
        if (!e.repeat) start('key')
      },
      onKeyUp(e: KeyboardEvent) {
        if (!isPressKey(e.key)) return
        e.preventDefault()
        e.stopPropagation()
        if (held.current === 'key') stop()
      },
      /* the pointer may wander off the line: the menu moves the focus then, and the press goes on */
      onBlur: () => held.current !== 'pointer' && stop(),
      onClick(e: MouseEvent) {
        /* the menu stays open */
        e.preventDefault()
        const released = releasedAt.current
        releasedAt.current = null
        if (released !== null && e.timeStamp - released < CLICK_AFTER_RELEASE_MS) return
        if (held.current === 'toggle') stop()
        else start('toggle')
      },
    },
  }
}
