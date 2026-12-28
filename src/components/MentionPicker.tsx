import { useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { AGENT_ROLES, mentionedRole, roleHandle, type AgentRole } from '../../shared/agents'
import {
  AGENT_PICK,
  activeMentionQuery,
  mentionedPeople,
  mentionSegments,
  nameMatches,
  resolvePersonMentions,
} from '../../shared/personMentions'
import type { CanvasPerson } from '../lib/api'
import { useKept } from '../hooks/use-kept'
import { useMentionPeople } from '../hooks/use-mention-people'
import { useT } from '../lib/i18n'
import { useWhoIs } from '../lib/presence'
import { canEditOpenCanvas, useStore } from '../lib/store'
import { cn } from '@/lib/utils'
import { Avatar } from './ui/avatar'
import { Pressable } from './ui/pressable'
import { RoleMark } from './RoleMark'

/* @mentions in a comment field: typing `@` lists the people the canvas is
   shared with and its agents, ↑/↓ move, ↩ or Tab picks, Esc closes the list
   (and only the list). A pick writes `@Name ` into the text, which is all a
   mention is (shared/personMentions.ts), and remembers who was picked for a
   name several people share, or that an agent was picked over a person named
   like its handle. Agents are offered to those who may ask them. */

const MAX_OPTIONS = 6
/* when there are more, each kind keeps this many places, and what one does not
   take the other has: people first, and a role is never pushed out by them */
const EACH_KEEPS = 3

type MentionOption = { kind: 'person'; person: CanvasPerson } | { kind: 'agent'; role: AgentRole }

const handleOf = (o: MentionOption) => (o.kind === 'person' ? o.person.name : roleHandle(o.role))
/** How a pick is sent (shared/personMentions.ts). */
const pickId = (o: MentionOption) => (o.kind === 'person' ? o.person.id : `${AGENT_PICK}${roleHandle(o.role)}`)
const keyOf = (o: MentionOption) => (o.kind === 'person' ? `p:${o.person.id}` : `a:${o.role.id}`)

export function optionsFor(query: string, people: CanvasPerson[], roles: readonly AgentRole[]): MentionOption[] {
  const named = people.filter((p) => nameMatches(p.name, query)).map((person) => ({ kind: 'person' as const, person }))
  const asked = roles
    .filter((role) => nameMatches(roleHandle(role), query) || nameMatches(role.name, query))
    .map((role) => ({ kind: 'agent' as const, role }))
  const forPeople = MAX_OPTIONS - Math.min(asked.length, EACH_KEEPS)
  const shown = named.slice(0, forPeople)
  return [...shown, ...asked.slice(0, MAX_OPTIONS - shown.length)]
}

type Field = HTMLTextAreaElement | HTMLInputElement

export interface MentionPicker {
  /** call from the field's onKeyDown first; true when the key was the list's */
  onKeyDown: (e: React.KeyboardEvent<Field>) => boolean
  /** call from the field's onChange, so the list follows the caret */
  onCaret: (e: React.SyntheticEvent<Field>) => void
  /** spread on the field: caret, focus and the list's accessibility wiring */
  fieldProps: {
    onSelect: (e: React.SyntheticEvent<Field>) => void
    onFocus: () => void
    onBlur: () => void
    'aria-autocomplete': 'list'
    'aria-controls'?: string
    'aria-activedescendant'?: string
  }
  /** the list, to render inside a `relative` box around the field */
  list: ReactNode
  /** the people picked from the list whose mention is still in the text:
   *  sent with it, so a name several people share reaches the one chosen */
  picked: (text: string) => string[]
}

export function useMentionPicker({
  value,
  onChange,
  fieldRef,
  initial,
  onPicked,
  above = false,
  keep,
}: {
  value: string
  onChange: (text: string) => void
  fieldRef: RefObject<Field | null>
  /** who was picked in these words before, when they are opened again */
  initial?: readonly string[]
  /** a pick, with everybody picked so far, in place of `onChange` */
  onPicked?: (text: string, picked: string[]) => void
  /** the list opens over the field: there is no room under it */
  above?: boolean
  /** the name under which who was picked is kept with the draft (useKept) */
  keep?: string
}): MentionPicker {
  const t = useT()
  const whoOf = useWhoIs()
  const id = useId()
  const people = useMentionPeople()
  /* asking an agent takes edit access (the server refuses it otherwise) */
  const canAskAgents = useStore(canEditOpenCanvas)
  const [caret, setCaret] = useState<number | null>(null)
  const [focused, setFocused] = useState(false)
  const [highlight, setHighlight] = useState(0)
  /* the `@` whose list was closed (Esc) or answered (a pick), and the query
     it closed on: it stays closed while the query goes on from there */
  const [closed, setClosed] = useState<{ start: number; query: string } | null>(null)
  /* what the list picked in this draft: the latest pick of a name stands for
     it, and an emptied field (a sent comment) starts again */
  const [chosen, setChosen] = useKept<MentionOption[]>(keep, [])
  const [before, setBefore] = useState<readonly string[]>(initial ?? [])
  if (!value && chosen.length) setChosen([])
  if (!value && before.length) setBefore([])
  /* where a pick puts the caret: until the field reports it there, its
     select events still carry the caret from before the pick (React fires
     one on the very keydown that picked) and would reopen the list */
  const placing = useRef<number | null>(null)

  const active = caret === null || caret > value.length ? null : activeMentionQuery(value, caret)
  const options = active ? optionsFor(active.query, people, canAskAgents ? AGENT_ROLES : []) : []
  const shut =
    !!active &&
    !!closed &&
    closed.start === active.start &&
    active.query.toLowerCase().startsWith(closed.query.toLowerCase())
  const open = focused && !!active && options.length > 0 && !shut
  const index = Math.min(highlight, options.length - 1)
  const optionId = (i: number) => `${id}-option-${i}`

  /** Who is picked and still written in the text: a later pick of a name stands for it. */
  function pickedIn(text: string, list: readonly MentionOption[]): string[] {
    const isWritten = (o: MentionOption) => mentionedPeople(text, [{ id: keyOf(o), name: handleOf(o) }]).length > 0
    const names = new Set(list.map((o) => handleOf(o).toLowerCase()))
    const known: MentionOption[] = [
      ...people.map((person) => ({ kind: 'person' as const, person })),
      ...AGENT_ROLES.map((role) => ({ kind: 'agent' as const, role })),
    ]
    const kept = known.filter((o) => before.includes(pickId(o)) && !names.has(handleOf(o).toLowerCase()))
    return [...kept, ...list].filter(isWritten).map(pickId)
  }

  function pick(option: MentionOption) {
    if (!active || caret === null) return
    const handle = handleOf(option)
    const insert = `@${handle} `
    const next = value.slice(0, active.start) + insert + value.slice(caret)
    const at = active.start + insert.length
    const name = handle.toLowerCase()
    const nowChosen = [...chosen.filter((o) => handleOf(o).toLowerCase() !== name), option]
    if (onPicked) onPicked(next, pickedIn(next, nowChosen))
    else onChange(next)
    setCaret(at)
    setHighlight(0)
    setClosed({ start: active.start, query: `${handle} ` })
    setChosen(nowChosen)
    placing.current = at
  }

  /* in the same step as the words of the pick: a frame later, the caret would jump back
     before the letters one has typed since */
  useLayoutEffect(() => {
    const at = placing.current
    const el = fieldRef.current
    if (at === null || !el) return
    placing.current = null
    el.focus()
    el.setSelectionRange(at, at)
  })

  function onKeyDown(e: React.KeyboardEvent<Field>): boolean {
    /* keys that finish an IME composition belong to the composition */
    if (!open || e.nativeEvent.isComposing || e.keyCode === 229) return false
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const step = e.key === 'ArrowDown' ? 1 : -1
      setHighlight((index + step + options.length) % options.length)
      return true
    }
    if ((e.key === 'Enter' && !e.metaKey && !e.ctrlKey && !e.shiftKey) || e.key === 'Tab') {
      const option = options[index]
      if (!option) return false
      e.preventDefault()
      pick(option)
      return true
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      setClosed({ start: active.start, query: active.query })
      return true
    }
    return false
  }

  function onCaret(e: React.SyntheticEvent<Field>) {
    const el = e.currentTarget
    const at = el.selectionStart === el.selectionEnd ? el.selectionStart : null
    if (placing.current !== null) {
      if (at !== placing.current) return
      placing.current = null
    }
    if (at !== caret) setHighlight(0)
    setCaret(at)
  }

  const list = open ? (
    <div
      id={`${id}-list`}
      role="listbox"
      aria-label={t('stage.mentionList')}
      className={cn(
        'absolute left-0 z-20 w-full min-w-[200px] overflow-hidden rounded-menu glass-strong p-1.5',
        above ? 'bottom-full mb-1' : 'top-full mt-1',
      )}
      /* a press on the list must not blur the field */
      onMouseDown={(e) => e.preventDefault()}
    >
      {options.map((option, i) => {
        const first = options.findIndex((o) => o.kind === option.kind) === i
        return (
          <div key={keyOf(option)}>
            {first && (
              <div className="px-2 pt-1 pb-0.5 text-caption text-ink-3">
                {t(option.kind === 'person' ? 'stage.mentionPeople' : 'stage.mentionAgents')}
              </div>
            )}
            <Pressable
              id={optionId(i)}
              role="option"
              aria-selected={i === index}
              tabIndex={-1}
              className={cn(
                'flex w-full items-center gap-2 rounded-row px-2 py-1 text-left text-body text-ink',
                i === index && 'bg-well',
              )}
              onMouseEnter={() => setHighlight(i)}
              onClick={() => pick(option)}
            >
              {option.kind === 'person' ? (
                <Avatar
                  name={option.person.name}
                  image={option.person.image}
                  who={whoOf({ userId: option.person.id })}
                  size={18}
                />
              ) : (
                <RoleMark role={option.role} size={16} />
              )}
              <span className="min-w-0 truncate">
                {option.kind === 'person' ? option.person.name : `@${roleHandle(option.role)}`}
              </span>
              {option.kind === 'agent' && (
                <span className="ml-auto min-w-0 truncate text-caption text-ink-3">{option.role.name}</span>
              )}
            </Pressable>
          </div>
        )
      })}
    </div>
  ) : null

  return {
    onKeyDown,
    onCaret,
    fieldProps: {
      onSelect: onCaret,
      onFocus: () => setFocused(true),
      onBlur: () => setFocused(false),
      'aria-autocomplete': 'list',
      ...(open ? { 'aria-controls': `${id}-list`, 'aria-activedescendant': optionId(index) } : {}),
    },
    list,
    picked: (text) => pickedIn(text, chosen),
  }
}

/* the agents' suggested handles, drawn apart like people's names */
const AGENT_NAMES = AGENT_ROLES.map((role) => ({ id: `agent:${role.id}`, name: roleHandle(role) }))

/** A comment's text with the people and agents it @mentions drawn apart. */
export function MentionText({ text }: { text: string }) {
  const people = useMentionPeople({ ask: false })
  return (
    <>
      {mentionSegments(text, [...people, ...AGENT_NAMES]).map((part, i) =>
        part.person ? (
          <span key={i} data-mention="" className="font-medium text-ink">
            {part.text}
          </span>
        ) : (
          part.text
        ),
      )}
    </>
  )
}

/** The agent a draft @mentions, if any, reading past people's names, so that
 *  `@UX Smith` is not taken for the UX agent, unless `picked` (the picker's)
 *  chose the agent (the server reads it the same way). None for someone who
 *  may not ask agents. */
export function useAgentMention(text: string, picked: readonly string[] = []): AgentRole | undefined {
  const people = useMentionPeople({ ask: false })
  const canAskAgents = useStore(canEditOpenCanvas)
  if (!canAskAgents) return undefined
  return mentionedRole(resolvePersonMentions(text, people, picked).roleText)
}
