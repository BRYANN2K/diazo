import { createContext, useContext, type ComponentType, type ReactNode } from 'react'
import { ContextMenuItem, ContextMenuSeparator } from './ui/context-menu'
import { DropdownMenuItem, DropdownMenuSeparator } from './ui/dropdown-menu'
import { Tooltip } from './ui/tooltip'
import { MenuGlyph, MenuKeys, MenuReason } from './MainMenu'
import { useIsMobile } from '../hooks/use-mobile'

/** What a row and the line between two groups are made of. Radix has its own for a menu
 *  that opens from a right click and for one that hangs from a button. */
interface Pieces {
  Item: ComponentType<{
    tone?: 'danger'
    disabled?: boolean
    className?: string
    onSelect: () => void
    children: ReactNode
  }>
  Line: ComponentType
}
const MenuPieces = createContext<Pieces>({ Item: ContextMenuItem, Line: ContextMenuSeparator })
const FROM_BUTTON: Pieces = { Item: DropdownMenuItem, Line: DropdownMenuSeparator }

/** The rows of a right click, in a `DropdownMenuContent`. */
export function RowsFromButton({ children }: { children: ReactNode }) {
  return <MenuPieces.Provider value={FROM_BUTTON}>{children}</MenuPieces.Provider>
}

/** The line between two groups of these rows. */
export function ContextMenuLine() {
  const { Line } = useContext(MenuPieces)
  return <Line />
}

/**
 * A right-click menu's row, drawn as the main menu draws its own: the glyph
 * column, the label, its shortcut at the end. A command that cannot run says
 * why, never as a bare grey row: in a tooltip, or in the row on a phone.
 */
export function ContextMenuRow({
  icon,
  label,
  keys,
  tone,
  blocked,
  onSelect,
}: {
  icon: ReactNode
  label: string
  keys?: string
  tone?: 'danger'
  /** why the row cannot run right now; it is disabled while this is set */
  blocked?: string | false
  onSelect: () => void
}) {
  const { Item } = useContext(MenuPieces)
  const isMobile = useIsMobile()
  const row = (
    <Item
      tone={tone}
      disabled={!!blocked}
      /* a disabled row still takes the pointer, so its reason can show */
      className={
        blocked
          ? 'gap-2.5 data-[disabled]:pointer-events-auto data-[disabled]:cursor-default data-[disabled]:hover:bg-transparent [&>[aria-hidden]]:text-ink-3'
          : tone === 'danger'
            ? 'gap-2.5 [&>[aria-hidden]]:text-danger'
            : 'gap-2.5'
      }
      onSelect={onSelect}
    >
      <MenuGlyph>{icon}</MenuGlyph>
      <span className="min-w-0 flex-1">
        {label}
        {isMobile && blocked && <MenuReason>{blocked}</MenuReason>}
      </span>
      {keys && <MenuKeys>{keys}</MenuKeys>}
    </Item>
  )
  if (!blocked || isMobile) return row
  return (
    <Tooltip label={blocked} side="left">
      <div data-menu-reason="">{row}</div>
    </Tooltip>
  )
}
