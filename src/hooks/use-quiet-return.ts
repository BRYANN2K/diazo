import { useRef } from 'react'

/** A menu gives the focus back to its button when it closes, and the focus opens
 *  the button's tip. That is right for the keyboard; after a pointer the tip
 *  would lie over what the row just did, so the focus is not given back. `menu`
 *  goes on the content of the menu; `skip` is for a row that sends the focus
 *  somewhere by itself, by a key too. */
export function useQuietReturn() {
  const quiet = useRef(false)
  /* apart: the key that chose the row is seen by the row first, then by the menu */
  const skipped = useRef(false)
  const set = (next: boolean) => () => {
    quiet.current = next
  }
  return {
    skip: () => {
      skipped.current = true
    },
    menu: {
      onPointerUp: set(true),
      onPointerDownOutside: set(true),
      onKeyDown: set(false),
      onCloseAutoFocus: (event: Event) => {
        if (quiet.current || skipped.current) event.preventDefault()
        quiet.current = false
        skipped.current = false
      },
    },
  }
}
