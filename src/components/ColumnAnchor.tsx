import { useRef, type RefObject } from 'react'
import { PopoverAnchor } from './ui/popover'

/** Goes in a Popover of the settings, whose content opens at `side="left"`: beside
 *  the column at the right and over the canvas, level with what opened it. */
export function ColumnAnchor({ from, open }: { from: RefObject<HTMLElement | null>; open: boolean }) {
  const edge = useRef({
    getBoundingClientRect() {
      const row = from.current?.getBoundingClientRect() ?? new DOMRect()
      const column = from.current?.closest('[data-right-column]')?.getBoundingClientRect() ?? row
      return new DOMRect(column.x, row.y, column.width, row.height)
    },
  })
  /* set again at each opening, as in ModelMenu: when React mounts twice (StrictMode) Radix is left
     with the trigger of the first mount, which is gone */
  return <PopoverAnchor key={String(open)} virtualRef={edge} />
}
