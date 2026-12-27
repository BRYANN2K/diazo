import type { ReactNode } from 'react'
import { ContextMenuItem } from './ui/context-menu'
import { Tooltip } from './ui/tooltip'
import { MenuGlyph, MenuKeys, MenuReason } from './MainMenu'
import { useIsMobile } from '../hooks/use-mobile'

/**
 * A right-click menu's row, drawn as the bar's "…" draws its own: the glyph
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
  const isMobile = useIsMobile()
  const row = (
    <ContextMenuItem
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
    </ContextMenuItem>
  )
  if (!blocked || isMobile) return row
  return (
    <Tooltip label={blocked} side="left">
      <div data-menu-reason="">{row}</div>
    </Tooltip>
  )
}
