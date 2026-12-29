import { Fragment, type ComponentProps, type ReactNode } from 'react'
import { useT } from '../lib/i18n'
import { useIsMobile } from '../hooks/use-mobile'
import { chordHint, firstChord } from '../lib/actions/chords'
import {
  ACTIONS,
  MENUS,
  actionLabel,
  isEnabled,
  rowsOf,
  runAction,
  type CanvasAction,
  type MenuId,
} from '../lib/actions/registry'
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
  HelpIcon,
  HomeIcon,
  KeyboardIcon,
  LayersIcon,
  PageIcon,
  SearchIcon,
  SettingsIcon,
  TextIcon,
} from './ui/icons'
import { keepEscape } from '../lib/keys'
import { navigate } from '../lib/navigate'

/* The rows of one menu, a separator between each section. Rows are read as
   the menu opens (Radix mounts the content then), so what is enabled or
   checked is current. */
function MenuRows({ menu }: { menu: MenuId }) {
  const t = useT()
  const actions = rowsOf(menu)
  const sections = [...new Set(actions.map((a) => a.section))]
  return sections.map((section, i) => (
    <Fragment key={section}>
      {i > 0 && <DropdownMenuSeparator />}
      {actions
        .filter((a) => a.section === section)
        .map((action) => (
          <ActionRow key={action.id} action={action} label={t(actionLabel(action))} reasonSide="right" />
        ))}
    </Fragment>
  ))
}

/** A shortcut at a row's end: the key cap's type with no cap, so a long menu
 *  stays a column of words. It ends the row, so every shortcut shares one
 *  right edge; a toggle's check sits before it. */
export function MenuKeys({ children }: { children: ReactNode }) {
  return <Kbd className="ml-auto min-w-0 bg-transparent px-0">{children}</Kbd>
}

/** One registry command as a menu row: the glyph column (when the menu has
 *  one), its label, its chord as a key cap, and its check in the end slot.
 *  A command that says why it cannot run (`reason`) keeps its row in reach of the
 *  pointer and of the arrows, and tells it in a tooltip, or in the row on a phone;
 *  the row does nothing. */
export function ActionRow({
  action,
  label,
  icon,
  reasonSide = 'left',
}: {
  action: CanvasAction
  label: string
  icon?: ReactNode
  /** a submenu has the menu it came from at its left */
  reasonSide?: 'left' | 'right'
}) {
  const t = useT()
  const isMobile = useIsMobile()
  const chord = firstChord(action.keys)
  const hint = chord && <MenuKeys>{chordHint(chord)}</MenuKeys>
  const disabled = !isEnabled(action)
  const text = (
    <span className="min-w-0 flex-1">
      {label}
      {isMobile && disabled && action.reason && <MenuReason>{t(action.reason)}</MenuReason>}
    </span>
  )
  if (action.checked) {
    return (
      <DropdownMenuCheckboxItem
        indicator="end"
        checked={action.checked()}
        disabled={disabled}
        keys={hint}
        onSelect={() => runAction(action)}
      >
        {icon}
        {text}
      </DropdownMenuCheckboxItem>
    )
  }
  if (disabled && action.reason)
    return (
      <Tooltip label={t(action.reason)} side={reasonSide} onEscapeKeyDown={keepEscape}>
        <DropdownMenuItem
          aria-disabled
          data-menu-reason=""
          className="cursor-default text-ink-2"
          onSelect={(e) => e.preventDefault()}
        >
          {icon}
          {text}
          {hint}
        </DropdownMenuItem>
      </Tooltip>
    )
  return (
    <DropdownMenuItem disabled={disabled} onSelect={() => runAction(action)}>
      {icon}
      {text}
      {hint}
    </DropdownMenuItem>
  )
}

/** A menu row that is no command of the registry: its glyph, its label, and what ends
 *  it, a shortcut most of the time. */
export function MenuRow({
  icon,
  label,
  end,
  ...props
}: Omit<ComponentProps<typeof DropdownMenuItem>, 'children'> & { icon: ReactNode; label: ReactNode; end?: ReactNode }) {
  return (
    <DropdownMenuItem {...props}>
      <MenuGlyph>{icon}</MenuGlyph>
      <span className="min-w-0 flex-1">{label}</span>
      {end}
    </DropdownMenuItem>
  )
}

/** Why a row is off, under its label: on a phone, where a finger opens no
 *  tooltip. It wraps at the menu's width and never widens it. */
export function MenuReason({ children }: { children: ReactNode }) {
  return <span className="block w-0 min-w-full text-caption text-ink-2">{children}</span>
}

/** A menu row's leading glyph: 16px, in the label's ink, one column for every row. */
export function MenuGlyph({ children }: { children: ReactNode }) {
  return (
    <span aria-hidden className="flex size-4 flex-none items-center justify-center text-ink [&_svg]:size-4">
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
      <DropdownMenuContent align="start" width="md" data-mark-menu="" onEscapeKeyDown={keepEscape}>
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
              <SettingsIcon />
            </MenuGlyph>
            <span className="min-w-0 flex-1">{t('shell.settings')}</span>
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
                <span className="min-w-0 flex-1">{t(menu.label)}</span>
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="w-[min(300px,calc(100vw-24px))]" onEscapeKeyDown={keepEscape}>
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
