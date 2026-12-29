import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { DEFAULT_ROLE_ID } from '../../shared/agents'
import type { OutsideAgent } from '../../shared/outsideAgents'
import { lastHereWords } from '../lib/askAgent'
import { useClock } from '../lib/clock'
import { useT, type PlainMessageKey } from '../lib/i18n'
import { optionId, pickId, useMentionList, type MentionGroup, type MentionOption } from '../lib/mentionList'
import { useWhoIs } from '../lib/presence'
import { useStore } from '../lib/store'
import { cn } from '@/lib/utils'
import { Avatar } from './ui/avatar'
import { Popover, PopoverAnchor, PopoverContent } from './ui/popover'
import { Pressable } from './ui/pressable'

const TITLE: Record<MentionGroup['kind'], PlainMessageKey> = {
  person: 'stage.mentionPeople',
  agent: 'stage.mentionOutside',
  role: 'stage.mentionDiazo',
}

/* the air round the list, and between it and what stands under it */
const AIR = 12

/** The px at the bottom of the window that the list leaves: those of the bar and of the
 *  line over it, which says the keys of the list. */
function floorOf(anchor: HTMLElement | null): number {
  if (!anchor?.closest('[data-comment-ui]')) return AIR
  const under = document.querySelector('[data-tool-line]') ?? document.querySelector('[data-bar-dock]')
  return under ? Math.max(AIR, innerHeight - under.getBoundingClientRect().top + AIR) : AIR
}

/**
 * The list behind @: 320px, under its field or over it, whole on the screen. The keyboard
 * stays in the field, which moves the line and picks (MentionPicker.tsx).
 */
export function MentionList({
  id,
  groups,
  chosen,
  anchor,
  onPoint,
  onPick,
}: {
  id: string
  groups: readonly MentionGroup[]
  /** the line that Enter picks, by `pickId` */
  chosen: string
  /** what the list stands beside: the field, or the window it is in */
  anchor: RefObject<HTMLElement | null>
  onPoint: (option: MentionOption) => void
  onPick: (option: MentionOption) => void
}) {
  const t = useT()
  const list = useRef<HTMLDivElement>(null)
  const [floor, setFloor] = useState(AIR)
  useLayoutEffect(() => {
    useMentionList.setState({ isOpen: true })
    // oxlint-disable-next-line react/set-state-in-effect -- measured on the page, once, as the list opens
    setFloor(floorOf(anchor.current))
    return () => useMentionList.setState({ isOpen: false })
  }, [anchor])

  /* the line stays in view; the first one with the title over it */
  const isFirst = !!groups[0]?.options[0] && pickId(groups[0].options[0]) === chosen
  useLayoutEffect(() => {
    if (isFirst) list.current?.scrollTo({ top: 0 })
    else list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [chosen, isFirst])

  return (
    <Popover open>
      <PopoverAnchor virtualRef={anchor as RefObject<HTMLElement>} />
      <PopoverContent
        ref={list}
        id={`${id}-list`}
        role="listbox"
        data-mention-list=""
        /* it is of the window of its field: the pen does not draw in it */
        data-comment-ui=""
        aria-label={t('stage.mentionList')}
        align="start"
        sideOffset={4}
        collisionPadding={{ top: AIR, left: AIR, right: AIR, bottom: floor }}
        /* its window follows the canvas by a transform, which nothing else tells */
        updatePositionStrategy="always"
        /* the sheet of a phone turns off the presses and the scroll outside of itself: the list
           takes its own back */
        className="pointer-events-auto max-h-[min(402px,var(--radix-popover-content-available-height))] w-[min(320px,calc(100vw_-_24px))] p-1 shadow-pop"
        onWheel={(e) => e.stopPropagation()}
        onTouchMove={(e) => e.stopPropagation()}
        /* the keyboard is the field's, from the start to the end */
        onOpenAutoFocus={(e) => e.preventDefault()}
        onCloseAutoFocus={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
        /* a press on the list must not blur the field */
        onMouseDown={(e) => e.preventDefault()}
      >
        {groups.map(({ kind, options }) => (
          <div
            key={kind}
            role="group"
            aria-label={t(TITLE[kind])}
            data-mention-group={kind}
            className="not-first:mt-1 not-first:border-t not-first:border-line not-first:pt-1"
          >
            <div aria-hidden className="px-2 pt-1.5 pb-1 text-label text-ink-2">
              {t(TITLE[kind])}
            </div>
            {options.map((option) => {
              const key = pickId(option)
              return (
                <Pressable
                  key={key}
                  id={optionId(id, option)}
                  role="option"
                  aria-selected={key === chosen}
                  tabIndex={-1}
                  data-mention-option={key}
                  className={cn(
                    'flex w-full items-center gap-2.5 rounded-row px-2 text-left text-body text-ink',
                    kind === 'role' ? 'h-7' : 'h-7.5',
                    key === chosen && 'bg-fill-2',
                  )}
                  /* a pointer at rest does not take the line from the keys: the list opens or
                     scrolls under it, and it did not move */
                  onPointerMove={(e) => {
                    if (key !== chosen && (e.movementX || e.movementY)) onPoint(option)
                  }}
                  onClick={() => onPick(option)}
                >
                  <Line option={option} />
                </Pressable>
              )
            })}
          </div>
        ))}
      </PopoverContent>
    </Popover>
  )
}

function Line({ option }: { option: MentionOption }) {
  const t = useT()
  if (option.kind === 'person') return <PersonLine person={option.person} />
  if (option.kind === 'agent') return <AgentLine agent={option.agent} />
  const { id, name } = option.role
  return (
    <>
      {/* a role is Diazo at another task: Diazo alone has the square */}
      {id === DEFAULT_ROLE_ID ? <Face name={name} isHere /> : <span className="w-5 flex-none" />}
      <Name>{name}</Name>
      <Detail>{t(DOES[id] ?? 'stage.roleDoop')}</Detail>
    </>
  )
}

const DOES: Record<string, PlainMessageKey> = {
  doop: 'stage.roleDoop',
  ux: 'stage.roleUx',
  copy: 'stage.roleCopy',
  brand: 'stage.roleBrand',
  a11y: 'stage.roleA11y',
  polish: 'stage.rolePolish',
}

function PersonLine({ person }: { person: Extract<MentionOption, { kind: 'person' }>['person'] }) {
  const t = useT()
  const who = useWhoIs()({ userId: person.id })
  const isHere = useStore((s) => Object.values(s.presences).some((p) => p.kind === 'user' && p.userId === person.id))
  return (
    <>
      <Avatar aria-hidden name={person.name} image={person.image} who={who} size={20} className="shadow-none" />
      <Name>{person.name}</Name>
      <Detail>{t(isHere ? 'stage.askHereNow' : 'stage.mentionAway')}</Detail>
    </>
  )
}

function AgentLine({ agent: { name, isHere, drewFrame, lastAt } }: { agent: OutsideAgent }) {
  const t = useT()
  const when = useClock((now) => {
    if (drewFrame) return t('stage.mentionDrewPage')
    if (isHere) return t('stage.mentionConnected')
    return lastAt === undefined ? '' : lastHereWords(lastAt, now, t)
  })
  return (
    <>
      <Face name={name} isHere={isHere} />
      <Name>{name}</Name>
      <Detail>{when}</Detail>
    </>
  )
}

/** The square of an agent: cyan when it is here, white with an edge when it is not. */
const Face = ({ name, isHere }: { name: string; isHere: boolean }) => (
  <Avatar
    aria-hidden
    name={name}
    who="agent"
    size={20}
    data-here={isHere}
    className={isHere ? 'shadow-none' : 'border border-on-mark bg-white shadow-none'}
  />
)

/** What somebody typed may end in "…", and is whole under the pointer. */
const Name = ({ children }: { children: string }) => (
  <span title={children} className="min-w-0 flex-1 truncate">
    {children}
  </span>
)

const Detail = ({ children }: { children: string }) => (
  <span data-mention-detail="" className="flex-none whitespace-nowrap text-label text-ink-2">
    {children}
  </span>
)
