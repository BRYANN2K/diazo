import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import {
  AGENT_PICK,
  activeMentionQuery,
  mentionedPeople,
  resolveMentions,
  type Mentionable,
} from '../../shared/personMentions'
import type { ElementComment } from '../../shared/types'
import { useMentionPeople } from '../hooks/use-mention-people'
import { useNameable } from '../hooks/use-nameable'
import { useOutsideAgents } from '../lib/askAgent'
import { useClock } from '../lib/clock'
import { failureWords } from '../lib/failureWords'
import { useT } from '../lib/i18n'
import { readOutsideAgents } from '../lib/knownNames'
import { agentOption, handleOf, mentionGroups, optionId, pickId, type MentionOption } from '../lib/mentionList'
import { callsOf, mayAsk, taggedPieces, type TaggedPiece } from '../lib/nameTags'
import { useMyself, useWhoWrote } from '../lib/presence'
import { canEditOpenCanvas, useStore } from '../lib/store'
import { MentionList } from './MentionList'
import { NameTags } from './NameTags'

/* @mentions in a comment field: typing `@` lists the people the canvas is
   shared with, its outside agents, Diazo and its roles; ↑/↓ move, ↩ or Tab
   picks, Esc closes the list (and only the list). A pick writes `@Name ` into
   the text, which is all a mention is (shared/personMentions.ts), and remembers
   who was picked for a name that several share. Agents are offered to those who
   may ask them. */

const DAY = 24 * 60 * 60 * 1000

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
  /** the list, to render beside the field */
  list: ReactNode
  /** who was picked from the list and is still named in the text: sent with it,
   *  so a name that several share reaches the one chosen */
  picked: (text: string) => string[]
  /** pick this agent by its name, with no list: it goes before the words that are there, when
   *  they do not name it yet, and the caret after them */
  name: (agent: string) => void
  /** the words of the field, its names apart: what `NamedTextarea` draws behind it */
  pieces: TaggedPiece[]
}

export function useMentionPicker({
  value,
  onChange,
  fieldRef,
  initial,
  onPicked,
  anchorRef = fieldRef,
  frameId,
  authors = NOBODY,
}: {
  value: string
  onChange: (text: string) => void
  fieldRef: RefObject<Field | null>
  /** who was picked in these words before, when they are opened again */
  initial?: readonly string[]
  /** a pick, with everybody picked so far, in place of `onChange` */
  onPicked?: (text: string, picked: string[]) => void
  /** what the list stands beside, when it is not the field */
  anchorRef?: RefObject<HTMLElement | null>
  /** the frame the words are about: the agent that drew it comes first */
  frameId?: string
  /** whoever wrote in the thread that it answers: they can be named, invited or not */
  authors?: readonly Mentionable[]
}): MentionPicker {
  const id = useId()
  const people = useMentionPeople()
  const nameable = useNameable()
  const me = useMyself()
  const canvasId = useStore((s) => s.canvas?.id) ?? ''
  /* asking an agent takes edit access: the server reads its name as a word otherwise */
  const canAskAgents = useStore(canEditOpenCanvas)
  const { agents } = useOutsideAgents(canvasId, frameId)
  const [caret, setCaret] = useState<number | null>(null)
  const [focused, setFocused] = useState(false)
  /* the line that the keys or the pointer chose, by `pickId`; the first one until then */
  const [highlight, setHighlight] = useState<string | null>(null)
  /* the `@` whose list was closed (Esc) or answered (a pick), and the query
     it closed on: it stays closed while the query goes on from there */
  const [closed, setClosed] = useState<{ start: number; query: string } | null>(null)
  /* what the list picked in this draft: the latest pick of a name stands for
     it, and an emptied field (a sent comment) starts again */
  const [chosen, setChosen] = useState<MentionOption[]>([])
  const [before, setBefore] = useState<readonly string[]>(initial ?? [])
  if (!value && chosen.length) setChosen([])
  if (!value && before.length) setBefore([])
  /* the `@` itself was erased: another one at its place opens the list again */
  if (closed && value[closed.start] !== '@') setClosed(null)
  /* where a pick puts the caret: until the field reports it there, its
     select events still carry the caret from before the pick (React fires
     one on the very keydown that picked) and would reopen the list */
  const placing = useRef<number | null>(null)

  const active = caret === null || caret > value.length ? null : activeMentionQuery(value, caret)
  const shut =
    !!active &&
    !!closed &&
    closed.start === active.start &&
    active.query.toLowerCase().startsWith(closed.query.toLowerCase())
  const isAsked = focused && !!active && !shut
  /* nobody tells themselves: one's own name has no line, and is read all the same */
  const others = people.filter((person) => person.id !== me.userId)
  const today = Number(useClock((now) => String(now - (now % DAY))))
  const groups = isAsked ? mentionGroups(active.query, { people: others, agents, asks: canAskAgents, now: today }) : []
  const options = groups.flatMap((group) => group.options)
  const open = options.length > 0
  const chosenAt = options.findIndex((option) => pickId(option) === highlight)
  const index = Math.max(chosenAt, 0)

  /* an agent may have come or worked since the last time */
  useEffect(() => {
    if (isAsked && canAskAgents && canvasId) void readOutsideAgents(canvasId)
  }, [isAsked, canAskAgents, canvasId])

  /** Who is picked and still written in the text: a later pick of a name stands for it. */
  function pickedIn(text: string, list: readonly MentionOption[]): string[] {
    const isWritten = (name: string) => mentionedPeople(text, [{ id: name, name }]).length > 0
    const names = new Set(list.map((o) => handleOf(o).toLowerCase()))
    const nameOf = (id: string) =>
      id.startsWith(AGENT_PICK) ? id.slice(AGENT_PICK.length) : people.find((person) => person.id === id)?.name
    const kept = before.filter((id) => {
      const name = nameOf(id)
      return name !== undefined && !names.has(name.toLowerCase()) && isWritten(name)
    })
    return [...kept, ...list.filter((o) => isWritten(handleOf(o))).map(pickId)]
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
    setHighlight(null)
    setClosed({ start: active.start, query: `${handle} ` })
    setChosen(nowChosen)
    placing.current = at
  }

  function name(agent: string) {
    const option = agentOption(agent, agents)
    const handle = handleOf(option)
    const isNamed = mentionedPeople(value, [{ id: handle, name: handle }]).length > 0
    const next = isNamed ? value : `@${handle} ${value}`
    if (!isNamed) onChange(next)
    setCaret(next.length)
    setClosed(activeMentionQuery(next, next.length))
    setChosen([...chosen.filter((o) => handleOf(o).toLowerCase() !== handle.toLowerCase()), option])
    placing.current = next.length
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
      const next = options[(index + step + options.length) % options.length]
      if (next) setHighlight(pickId(next))
      return true
    }
    if ((e.key === 'Enter' && !e.metaKey && !e.ctrlKey && !e.shiftKey) || e.key === 'Tab') {
      const option = options[index]
      if (!option) return false
      e.preventDefault()
      pick(option)
      return true
    }
    if (e.key === 'Escape' && active) {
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
    if (at !== caret) setHighlight(null)
    setCaret(at)
  }

  const current = options[index]
  const list = current ? (
    <MentionList
      id={id}
      groups={groups}
      chosen={pickId(current)}
      anchor={anchorRef}
      onPoint={(option) => setHighlight(pickId(option))}
      onPick={pick}
    />
  ) : null

  const pieces = taggedPieces(
    value,
    {
      people: withAuthors(people, authors),
      agents: nameable.agents,
      picked: pickedIn(value, chosen),
      calls: canAskAgents ? 'all' : 'none',
    },
    me,
  )

  return {
    pieces,
    onKeyDown,
    onCaret,
    fieldProps: {
      onSelect: onCaret,
      onFocus: () => setFocused(true),
      onBlur: () => setFocused(false),
      'aria-autocomplete': 'list',
      ...(current ? { 'aria-controls': `${id}-list`, 'aria-activedescendant': optionId(id, current) } : {}),
    },
    list,
    picked: (text) => pickedIn(text, chosen),
    name,
  }
}

/** The words of a comment, each name as a tag in the colour of who it is for whoever reads. An agent that
 *  stops repeats in the thread why it did, in our words: they are in the reader's language here too. */
export function MentionText({
  comment,
  byAgent = false,
  authors = NOBODY,
  mine,
}: {
  comment: Pick<ElementComment, 'text' | 'targetAgent' | 'fromUserId'>
  /** an agent wrote it */
  byAgent?: boolean
  /** whoever wrote in the thread, for an answer: it can name them, invited or not */
  authors?: readonly Mentionable[]
  /** the reader's own words, which the server does not have: who was picked in them */
  mine?: { picked: readonly string[] | undefined }
}) {
  const t = useT()
  const { targetAgent, fromUserId } = comment
  const text = failureWords(comment.text, t)
  const { people, agents } = useNameable({ asks: text.includes('@') })
  const me = useMyself()
  const canEdit = useStore(canEditOpenCanvas)
  const canvas = useStore((s) => s.canvas)
  const canAsk = mine ? canEdit : !!canvas && mayAsk(fromUserId, canvas, people)
  const picks = mine?.picked
  /* a list has many: the names are looked for again only when the words or the people change */
  const pieces = useMemo(() => {
    const { calls, picked } = callsOf({ targetAgent }, { byAgent, canAsk })
    return taggedPieces(text, { people: withAuthors(people, authors), agents, calls, picked: picks ?? picked }, me)
  }, [text, targetAgent, byAgent, canAsk, people, authors, agents, picks, me])
  return <NameTags pieces={pieces} />
}

const NOBODY: readonly Mentionable[] = []

/** The people of the canvas, and whoever wrote in the thread without being one of them. */
const withAuthors = (people: readonly Mentionable[], authors: readonly Mentionable[]) => [
  ...people,
  ...authors.filter((author) => !people.some(({ id }) => id === author.id)),
]

/** Whoever wrote in a thread, by account. An agent from outside writes with somebody's
 *  account and its own name, so it is not one of them. */
export function useAuthors(thread: readonly ElementComment[]): readonly Mentionable[] {
  const whoOf = useWhoWrote()
  return useMemo(() => {
    const byId = new Map<string, string>()
    for (const c of thread) if (c.fromUserId && whoOf(c) !== 'agent') byId.set(c.fromUserId, c.from)
    return [...byId].map(([id, name]) => ({ id, name }))
  }, [thread, whoOf])
}

/** The agent that a draft asks, by its name: the first one it names, read as the server
 *  reads it, with what the picker chose. None for someone who may not ask agents. */
export function useAgentMention(text: string, picked: readonly string[] = []): string | undefined {
  const on = useNameable()
  const canAskAgents = useStore(canEditOpenCanvas)
  return canAskAgents ? resolveMentions(text, { ...on, picked }).agents[0] : undefined
}
