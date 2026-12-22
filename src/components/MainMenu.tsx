import { Fragment, type ReactNode } from 'react'
import { useT } from '../lib/i18n'
import { chordHint, firstChord } from '../lib/actions/chords'
import { ACTIONS, MENUS, isEnabled, runAction, type CanvasAction, type MenuId } from '../lib/actions/registry'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from './ui/dropdown-menu'
import { Kbd } from './ui/kbd'
import { Tooltip } from './ui/tooltip'
import {
  BoxIcon,
  EditIcon,
  EyeIcon,
  GearIcon,
  HelpIcon,
  HomeIcon,
  KeyboardIcon,
  LayersIcon,
  PageIcon,
  SearchIcon,
  TextIcon,
} from './ui/icons'
import { navigate } from '../lib/navigate'
import { cn } from '@/lib/utils'

/* The rows of one menu, a separator between each section. Rows are read as
   the menu opens (Radix mounts the content then), so what is enabled or
   checked is current. */
function MenuRows({ menu }: { menu: MenuId }) {
  const t = useT()
  const actions = ACTIONS.filter((a) => a.menu === menu)
  const sections = [...new Set(actions.map((a) => a.section))]
  return sections.map((section, i) => (
    <Fragment key={section}>
      {i > 0 && <DropdownMenuSeparator />}
      {actions
        .filter((a) => a.section === section)
        .map((action) => (
          <ActionRow key={action.id} action={action} label={t(action.label)} />
        ))}
    </Fragment>
  ))
}

/** The 14px slot every row of the editor's menus ends with: a toggle's check,
 *  a submenu's chevron, or nothing, so the shortcuts line up in one column. */
export function MenuEndSlot() {
  return <span aria-hidden className="w-3.5 flex-none" />
}

/** A shortcut at a row's end: the key cap's type with no cap, so a long menu
 *  stays a column of words. */
export function MenuKeys({ children }: { children: ReactNode }) {
  return <Kbd className="ml-auto bg-transparent px-0">{children}</Kbd>
}

/** One registry command as a menu row: the glyph column (when the menu has
 *  one), its label, its chord as a key cap, and its check in the end slot.
 *  An unavailable command says why in a tooltip when it is given a `reason`,
 *  never as a bare grey row. */
export function ActionRow({
  action,
  label,
  icon,
  reason,
}: {
  action: CanvasAction
  label: string
  icon?: ReactNode
  /** why the row is unavailable, shown on hover while it is */
  reason?: string
}) {
  const chord = firstChord(action.keys)
  const hint = chord && <MenuKeys>{chordHint(chord)}</MenuKeys>
  const disabled = !isEnabled(action)
  const text = <span className="min-w-0 flex-1 truncate">{label}</span>
  if (action.checked) {
    return (
      <DropdownMenuCheckboxItem
        indicator="end"
        checked={action.checked()}
        disabled={disabled}
        onSelect={() => runAction(action)}
      >
        {icon}
        {text}
        {hint}
      </DropdownMenuCheckboxItem>
    )
  }
  const row = (
    <DropdownMenuItem
      disabled={disabled}
      /* a disabled row still takes the pointer, so its reason can show */
      className={cn(disabled && reason && 'data-[disabled]:pointer-events-auto data-[disabled]:cursor-default')}
      onSelect={() => runAction(action)}
    >
      {icon}
      {text}
      {hint}
      <MenuEndSlot />
    </DropdownMenuItem>
  )
  if (!disabled || !reason) return row
  return (
    <Tooltip label={reason} side="left">
      <div data-menu-reason="">{row}</div>
    </Tooltip>
  )
}

/** A menu row's leading glyph: 16px, quiet, one column for every row. */
export function MenuGlyph({ children }: { children: ReactNode }) {
  return (
    <span aria-hidden className="flex size-4 flex-none items-center justify-center text-ink-2 [&_svg]:size-4">
      {children}
    </span>
  )
}

/**
 * The canvas's main menu, off the Diazo mark at the top line's left: home
 * (the canvases), Settings and the action search first, then File, Edit,
 * View, Object, Text, Arrange and Help, each a submenu of the registry's
 * commands with their chords, and the keyboard shortcuts last. A guest gets
 * neither home nor Settings: they have no account behind the canvas.
 */
export function MainMenu({ trigger, guest = false }: { trigger: ReactNode; guest?: boolean }) {
  const t = useT()
  const general = (id: string) => ACTIONS.find((a) => a.id === id)!
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
      <DropdownMenuContent align="start" width="md" data-mark-menu="">
        {isEnabled(general('go-to-files')) && (
          <ActionRow
            action={general('go-to-files')}
            label={t('actions.goToFiles')}
            icon={
              <MenuGlyph>
                <HomeIcon />
              </MenuGlyph>
            }
          />
        )}
        {!guest && (
          <DropdownMenuItem onSelect={() => navigate('/settings')}>
            <MenuGlyph>
              <GearIcon />
            </MenuGlyph>
            <span className="min-w-0 flex-1 truncate">{t('shell.settings')}</span>
            <MenuEndSlot />
          </DropdownMenuItem>
        )}
        <ActionRow
          action={general('palette')}
          label={t('actions.palette')}
          icon={
            <MenuGlyph>
              <SearchIcon />
            </MenuGlyph>
          }
        />
        <DropdownMenuSeparator />
        {MENUS.map((menu) => (
          <Fragment key={menu.id}>
            {menu.id === 'help' && <DropdownMenuSeparator />}
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <MenuGlyph>{MENU_GLYPH[menu.id]}</MenuGlyph>
                <span className="min-w-0 flex-1 truncate">{t(menu.label)}</span>
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="w-[min(300px,calc(100vw-24px))]">
                <MenuRows menu={menu.id} />
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          </Fragment>
        ))}
        <ActionRow
          action={general('shortcuts')}
          label={t('actions.keyboardShortcuts')}
          icon={
            <MenuGlyph>
              <KeyboardIcon />
            </MenuGlyph>
          }
        />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/* each submenu's glyph in the mark menu */
const MENU_GLYPH: Record<(typeof MENUS)[number]['id'], ReactNode> = {
  file: <PageIcon />,
  edit: <EditIcon />,
  view: <EyeIcon />,
  object: <BoxIcon />,
  text: <TextIcon />,
  arrange: <LayersIcon />,
  help: <HelpIcon />,
}
