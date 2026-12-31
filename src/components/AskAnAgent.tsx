import { useId, useRef, useState, type ReactNode } from 'react'
import { DEFAULT_ROLE_ID, roleName } from '../../shared/agents'
import type { OutsideAgent } from '../../shared/outsideAgents'
import { useAgentChoices } from '../hooks/use-agent-choices'
import { useAgentFacts } from '../hooks/use-agent-facts'
import type { ThreadState } from '../lib/comments'
import { useT } from '../lib/i18n'
import { keepEscape } from '../lib/keys'
import { readOutsideAgents } from '../lib/knownNames'
import { cn } from '@/lib/utils'
import { MenuGlyph } from './MainMenu'
import {
  DropdownMenu,
  DropdownMenuCaption,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './ui/dropdown-menu'
import { CopyIcon, PlugIcon } from './ui/icons'
import { MenuButton } from './ui/menu-button'
import { RowMark } from './ui/row-mark'
import { Tooltip } from './ui/tooltip'

const DIAZO = roleName(DEFAULT_ROLE_ID)
/* names of products: the same in every language */
const KINDS = 'Claude Code, Codex, Cursor'
/** the air between the column and what opens beside it */
const BESIDE = 16

/**
 * "Ask an agent", at the head of the Comments list: who does the open comments that the list
 * shows and that nobody has. An editor's, on a computer; a phone has a page for it
 * (AskAgentPage.tsx).
 */
export function AskAnAgent({
  canvasId,
  filter,
  onConnect,
}: {
  canvasId: string
  /** which comments the list shows */
  filter: ThreadState
  /** opens Connect AI */
  onConnect: () => void
}) {
  const t = useT()
  const reasonId = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const [beside, setBeside] = useState<{ sideOffset: number; alignOffset: number } | null>(null)
  /* after a pointer the button has the keyboard again, without its tip over the page */
  const [isQuiet, setQuiet] = useState(false)
  const { free, drew, others, hasAgents, nothingLeft, off, reason, ask, copy } = useAgentChoices(
    canvasId,
    filter,
    beside !== null,
  )
  const isOff = off !== null

  function onOpenChange(opens: boolean) {
    if (!opens) return setBeside(null)
    const button = trigger.current?.getBoundingClientRect()
    if (reason !== null || !button) return
    void readOutsideAgents(canvasId)
    const column = trigger.current?.closest('[data-right-column]')?.getBoundingClientRect() ?? button
    setBeside({ sideOffset: button.left - column.left + BESIDE, alignOffset: button.height + 8 })
  }

  return (
    <DropdownMenu modal={false} open={beside !== null} onOpenChange={onOpenChange}>
      {/* always with words: without any it would build the button again, which loses the keyboard */}
      <Tooltip
        label={reason ?? nothingLeft}
        side="bottom"
        align="end"
        disabled={reason === null || isQuiet || beside !== null}
      >
        <DropdownMenuTrigger asChild>
          <MenuButton
            ref={trigger}
            size="sm"
            data-ask-an-agent={free.length}
            aria-disabled={reason !== null || undefined}
            aria-describedby={reason === null ? undefined : reasonId}
            className={cn(
              /* the air goes first, then the chevron: never a word */
              'font-medium @max-[262px]/head:px-1.5 @max-[256px]/head:[&_svg]:hidden',
              reason !== null &&
                'cursor-default bg-fill-2 text-ink-2 shadow-none hover:shadow-none data-[state=open]:shadow-none',
            )}
            onPointerEnter={() => setQuiet(false)}
            onBlur={() => setQuiet(false)}
          >
            {t('stage.askAnAgent')}
          </MenuButton>
        </DropdownMenuTrigger>
      </Tooltip>
      <span id={reasonId} hidden>
        {reason}
      </span>
      <DropdownMenuContent
        side="left"
        align="start"
        {...beside}
        className="[--menu-width:300px]"
        data-ask-agents=""
        onEscapeKeyDown={keepEscape}
        onPointerUp={() => setQuiet(true)}
        onKeyDown={() => setQuiet(false)}
      >
        <DropdownMenuCaption data-ask-title="">
          {off ?? t('stage.askWhoDoes', { count: free.length })}
        </DropdownMenuCaption>
        {drew && <OutsideRow agent={drew} hint={t('stage.askDrewPage')} isOff={isOff} onAsk={ask} />}
        <AgentRow name={DIAZO} hint={t('stage.askStartsNow')} isHere isOff={isOff} onAsk={ask} />
        {others.map((agent) => (
          <OutsideRow key={agent.name.toLowerCase()} agent={agent} isOff={isOff} onAsk={ask} />
        ))}
        <DropdownMenuSeparator />
        <OtherWay icon={<CopyIcon />} label={t('stage.askCopyRow')} disabled={isOff} onSelect={copy} />
        <OtherWay
          icon={<PlugIcon />}
          label={t('editor.connectAgent')}
          {...(hasAgents === false ? { hint: KINDS } : {})}
          end="MCP"
          onSelect={onConnect}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** An outside agent. Without another hint, it says who connected it. */
function OutsideRow({
  agent,
  hint,
  ...row
}: {
  agent: OutsideAgent
  hint?: string
  isOff: boolean
  onAsk: (name: string) => void
}) {
  const { when, connected } = useAgentFacts(agent)
  return <AgentRow name={agent.name} hint={hint ?? connected} isHere={agent.isHere} when={when} {...row} />
}

function AgentRow({
  name,
  hint,
  isHere,
  when,
  isOff,
  onAsk,
}: {
  name: string
  hint?: string
  isHere: boolean
  /** when it was here; Diazo always is */
  when?: string
  isOff: boolean
  onAsk: (name: string) => void
}) {
  return (
    <DropdownMenuItem textValue={name} disabled={isOff} data-ask-agent={name} onSelect={() => onAsk(name)}>
      <MenuGlyph>
        <RowMark who="agent" data-here={isHere} className={isHere ? undefined : 'bg-white'} />
      </MenuGlyph>
      <TwoLines label={name} hint={hint} />
      {when && <End>{when}</End>}
    </DropdownMenuItem>
  )
}

function OtherWay({
  icon,
  label,
  hint,
  end,
  ...props
}: {
  icon: ReactNode
  label: string
  hint?: string
  end?: string
  disabled?: boolean
  onSelect: () => void
}) {
  return (
    <DropdownMenuItem {...props}>
      <MenuGlyph>{icon}</MenuGlyph>
      <TwoLines label={label} hint={hint} />
      {end && <End>{end}</End>}
    </DropdownMenuItem>
  )
}

/** What somebody typed may end in "…", and is whole under the pointer. */
function TwoLines({ label, hint }: { label: string; hint: string | undefined }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col">
      <span title={label} className="truncate">
        {label}
      </span>
      {hint && (
        <span title={hint} className="truncate text-caption text-ink-2">
          {hint}
        </span>
      )}
    </span>
  )
}

const End = ({ children }: { children: ReactNode }) => (
  <span data-ask-when="" className="flex-none text-caption text-ink-2">
    {children}
  </span>
)
