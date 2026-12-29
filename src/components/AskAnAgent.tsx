import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { isSameAgent } from '../../shared/asks'
import { DEFAULT_ROLE_ID, roleName } from '../../shared/agents'
import type { OutsideAgent } from '../../shared/outsideAgents'
import { commentFrameId } from '../../shared/reviewInk'
import {
  askableComments,
  askForComments,
  copyForAnotherAgent,
  frameOfMost,
  lastHereWords,
  useAsking,
  useOutsideAgents,
} from '../lib/askAgent'
import { readOutsideAgents } from '../lib/knownNames'
import { useClock } from '../lib/clock'
import type { ThreadState } from '../lib/comments'
import { useNoConnection } from '../lib/connection'
import { useT } from '../lib/i18n'
import { useKept } from '../lib/keptComments'
import { keepEscape } from '../lib/keys'
import { useMyself, whoIs } from '../lib/presence'
import { useStore } from '../lib/store'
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

/** Who stood where when the menu opened: no row moves under the pointer. */
interface Order {
  names: string[]
  drew: string | undefined
}

/** The agents in the order of the menu: the one that drew the page, then the others. Somebody
 *  who comes while it is open goes last. */
function inOrder(agents: readonly OutsideAgent[], order: Order | null) {
  const drewIt = order ? order.drew : agents.find((agent) => agent.drewFrame)?.name
  const drew = agents.find((agent) => isSameAgent(agent.name, drewIt))
  const others = agents.filter((agent) => agent !== drew)
  if (!order) return { drew, others }
  const place = ({ name }: OutsideAgent) => {
    const at = order.names.findIndex((known) => isSameAgent(known, name))
    return at < 0 ? order.names.length : at
  }
  return { drew, others: others.sort((a, b) => place(a) - place(b)) }
}

/**
 * "Ask an agent", at the head of the Comments list: who does the open comments that the list
 * shows and that nobody has. An editor's, on a computer. The agents are those of the canvas
 * (shared/outsideAgents.ts), and the ask is the server's (shared/asks.ts).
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
  const [order, setOrder] = useState<Order | null>(null)
  /* after a pointer the button has the keyboard again, without its tip over the page */
  const [isQuiet, setQuiet] = useState(false)
  const asking = useAsking((s) => s.agent)
  const isOffline = useNoConnection()

  const comments = useStore((s) => s.comments)
  const canvas = useStore((s) => s.canvas)
  const activePageId = useStore((s) => s.activePageId)
  const unfinishedComments = useStore((s) => s.unfinishedComments)
  /* a comment is free once the server has it as it is here */
  useKept((s) => s.list)
  const free = askableComments({ comments, canvas, activePageId, unfinishedComments }, filter)
  const { agents, isKnown } = useOutsideAgents(canvasId, frameOfMost(free, commentFrameId))
  useEffect(() => void readOutsideAgents(canvasId), [canvasId])
  const { drew, others } = inOrder(agents, order)
  if (beside && isKnown && !order) setOrder({ names: agents.map(({ name }) => name), drew: drew?.name })

  const nothingLeft = t(filter === 'open' ? 'stage.askAllTaken' : 'stage.askShowOpen')
  /* why nobody can be asked, if it is so */
  const off = isOffline ? t('common.noConnection') : free.length ? null : nothingLeft
  const reason = asking !== null ? t('stage.askSending', { name: asking }) : off

  function onOpenChange(opens: boolean) {
    if (!opens) {
      setBeside(null)
      setOrder(null)
      return
    }
    const button = trigger.current?.getBoundingClientRect()
    if (reason !== null || !button) return
    void readOutsideAgents(canvasId)
    const column = trigger.current?.closest('[data-right-column]')?.getBoundingClientRect() ?? button
    setBeside({ sideOffset: button.left - column.left + BESIDE, alignOffset: button.height + 8 })
  }

  /* read again as it is pressed: somebody may have solved or taken one since the last drawing */
  const freeNow = () => askableComments(useStore.getState(), filter).map((comment) => comment.id)
  const ask = (name: string) => void askForComments(canvasId, name, freeNow())
  const isOff = off !== null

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
        <OtherWay
          icon={<CopyIcon />}
          label={t('stage.askCopyRow')}
          disabled={isOff}
          onSelect={() => void copyForAnotherAgent(canvasId, freeNow())}
        />
        <OtherWay
          icon={<PlugIcon />}
          label={t('editor.connectAgent')}
          {...(isKnown && !agents.length ? { hint: KINDS } : {})}
          end="MCP"
          onSelect={onConnect}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** An outside agent. Without another hint, it says who connected it. */
function OutsideRow({
  agent: { name, isHere, lastAt, owners },
  hint,
  ...row
}: {
  agent: OutsideAgent
  hint?: string
  isOff: boolean
  onAsk: (name: string) => void
}) {
  const t = useT()
  const me = useMyself()
  const when = useClock((now) =>
    isHere ? t('stage.askHereNow') : lastAt === undefined ? '' : lastHereWords(lastAt, now, t),
  )
  const names = owners.map((owner) => (whoIs(owner, me) === 'you' ? t('stage.askYou') : owner.name)).join(', ')
  const connected = names ? t('stage.askConnectedBy', { names }) : undefined
  return <AgentRow name={name} hint={hint ?? connected} isHere={isHere} when={when} {...row} />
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
