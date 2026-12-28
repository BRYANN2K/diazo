import { useRef, type RefObject } from 'react'
import { useT } from '../../lib/i18n'
import { keepEscape } from '../../lib/keys'
import { useBesideMenu } from '../../hooks/use-beside-menu'
import { useQuietReturn } from '../../hooks/use-quiet-return'
import { MenuRow } from '../MainMenu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuSeparator, DropdownMenuTrigger } from '../ui/dropdown-menu'
import { FrameIcon, PlusIcon, SkillIcon } from '../ui/icons'
import { IconButton } from '../ui/icon-button'
import { MenuHint } from '../ui/menu'
import { Tooltip } from '../ui/tooltip'
import { startRows, type AskStarts } from './askEntries'

/**
 * The "+" of a field that asks, in Agent and in the line beside what is picked: all that
 * goes with the words, with the key that does the same. Whatever one chooses, the keyboard
 * is in the field after it; Esc gives it back to "+".
 */
export function AskPlus({
  starts,
  fieldRef,
  onSign,
  disabled,
  side = 'top',
  line,
}: {
  starts: AskStarts
  fieldRef: RefObject<HTMLTextAreaElement | null>
  /** writes the sign of a list in the field, and opens it */
  onSign: (sign: '@' | '/') => void
  disabled: boolean
  side?: 'top' | 'bottom'
  /** the line beside a thing, which its menu goes with; none in Agent */
  line?: RefObject<HTMLElement | null>
}) {
  const t = useT()
  const quietReturn = useQuietReturn()
  const buttonRef = useRef<HTMLButtonElement>(null)
  const beside = useBesideMenu({ line, trigger: buttonRef, away: side })
  /* what was chosen waits for the end of the menu, which would take the keyboard back */
  const chosen = useRef<(() => void) | null>(null)
  const { attach, more } = startRows(t, starts)
  const toField = () => fieldRef.current?.focus({ preventScroll: true })
  function afterwards(go: () => void) {
    chosen.current = go
  }
  return (
    <DropdownMenu modal={false}>
      <Tooltip label={t('ask.add')} align="start">
        <DropdownMenuTrigger asChild>
          <IconButton
            ref={buttonRef}
            aria-label={t('ask.add')}
            data-ask-plus=""
            disabled={disabled}
            className="flex-none data-[state=open]:bg-fill-2"
          >
            <PlusIcon className="size-4" />
          </IconButton>
        </DropdownMenuTrigger>
      </Tooltip>
      <DropdownMenuContent
        side={side}
        align="start"
        width="md"
        data-ask-plus-menu=""
        onEscapeKeyDown={keepEscape}
        {...beside}
        {...quietReturn.menu}
        onCloseAutoFocus={(event) => {
          quietReturn.menu.onCloseAutoFocus(event)
          const go = chosen.current
          chosen.current = null
          if (!go) return
          event.preventDefault()
          go()
        }}
      >
        <MenuRow
          icon={attach.icon}
          label={attach.name}
          end={<MenuHint>{attach.keys}</MenuHint>}
          onSelect={() => {
            /* at once: a browser opens its chooser for the press alone */
            attach.onPick()
            afterwards(toField)
          }}
        />
        <MenuRow
          icon={<FrameIcon />}
          label={t('ask.pointAt')}
          end={<MenuHint>@</MenuHint>}
          onSelect={() => afterwards(() => onSign('@'))}
        />
        <MenuRow
          icon={<SkillIcon />}
          label={t('ask.useSkill')}
          end={<MenuHint>/</MenuHint>}
          onSelect={() => afterwards(() => onSign('/'))}
        />
        <DropdownMenuSeparator />
        {more.map(({ key, name, icon, onPick }) => (
          <MenuRow
            key={key}
            icon={icon}
            label={name}
            onSelect={() =>
              afterwards(() => {
                toField()
                onPick()
              })
            }
          />
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
