import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { answering, askTrigger, withSign, withoutTrigger } from '../../lib/askMenu'
import { useT, type PlainMessageKey } from '../../lib/i18n'
import { cn } from '@/lib/utils'
import { MenuHint } from '../ui/menu'
import { Pressable } from '../ui/pressable'

/* The one list of the Ask field: `@` points at a frame or a page, `/` names a
   skill or runs an action. The keyboard stays in the field: up and down move,
   Enter or Tab picks, Esc closes the list and only the list. */

export type AskMenuGroup = 'frames' | 'pages' | 'skills' | 'actions'

export interface AskMenuEntry {
  group: AskMenuGroup
  key: string
  /** what one types to find it, and what the row shows without `shown` */
  name: string
  shown?: string
  icon: ReactNode
  /** a few words on what it is for, after its name */
  hint?: string
  /** the same on a line of its own, whole under the pointer */
  under?: string
  /** the keys that do it without the list */
  keys?: string
  /** what takes the place of what was typed; nothing is left of it without */
  writes?: string
  /** leaves the sign alone: the list is there again, whole, after what the row opens */
  stays?: boolean
  onPick?: () => void
}

const GROUP: Record<AskMenuGroup, PlainMessageKey> = {
  frames: 'ask.listFrames',
  pages: 'ask.listPages',
  skills: 'ask.listSkills',
  actions: 'ask.listActions',
}

/** Rows shown of one group: past this, a letter more is quicker. */
const GROUP_MAX = 40

export interface AskMenu {
  /** the list, to render in a `relative` box around the field */
  list: ReactNode
  /** its name and how many rows it has, for a live region; empty while it is closed */
  said: string
  /** call first from the field's onKeyDown: true when the key was the list's */
  onKeyDown: (e: React.KeyboardEvent<HTMLTextAreaElement>) => boolean
  /** call from the field's onChange, so the list follows the caret */
  onCaret: (e: React.SyntheticEvent<HTMLTextAreaElement>) => void
  /** writes a sign at the caret and opens its list, with the keyboard in the field. Words
   *  that are selected stay, and the sign goes after them */
  openList: (sign: '@' | '/') => void
  /** spread on the field */
  fieldProps: {
    onSelect: (e: React.SyntheticEvent<HTMLTextAreaElement>) => void
    onFocus: () => void
    onBlur: () => void
    'aria-autocomplete': 'list'
    'aria-controls'?: string
    'aria-activedescendant'?: string
  }
}

export function useAskMenu({
  value,
  onChange,
  fieldRef,
  points,
  acts,
  foot,
  place = 'bottom-full mb-1.5 max-h-[min(288px,40dvh)]',
}: {
  value: string
  onChange: (text: string) => void
  fieldRef: RefObject<HTMLTextAreaElement | null>
  /** what `@` offers, grouped, in order */
  points: readonly AskMenuEntry[]
  /** what `/` offers */
  acts: readonly AskMenuEntry[]
  /** a line that stays in view under what `/` offers */
  foot?: string | undefined
  /** where the list stands and how tall it may be: over the field, unless told */
  place?: string
}): AskMenu {
  const t = useT()
  const id = useId()
  const [caret, setCaret] = useState<number | null>(null)
  const [focused, setFocused] = useState(false)
  const [highlight, setHighlight] = useState(0)
  /* the trigger whose list was closed (Esc) or answered (a pick), and the
     query it closed on: it stays closed while that query goes on, and opens
     again once its key was taken away and typed anew */
  const [closed, setClosed] = useState<{ start: number; key: string; query: string } | null>(null)
  /* where a pick puts the caret: it goes there with the text, before the next
     key */
  const placing = useRef<number | null>(null)
  /* until the field had the keyboard, the browser may say that the caret is before the words */
  const visited = useRef(false)
  useLayoutEffect(() => {
    const at = placing.current
    placing.current = null
    const el = fieldRef.current
    if (at === null || !el) return
    el.focus()
    el.setSelectionRange(at, at)
  })

  const trigger = caret === null || caret > value.length ? null : askTrigger(value, caret)
  const offered = trigger ? (trigger.kind === 'point' ? points : acts) : []
  const groups = [...new Set(offered.map((entry) => entry.group))]
  const entries = trigger
    ? groups.flatMap((group) =>
        answering(
          offered.filter((entry) => entry.group === group),
          trigger.query,
          (entry) => entry.name,
        ).slice(0, GROUP_MAX),
      )
    : []
  const shut =
    !!trigger && closed?.start === trigger.start && trigger.query.toLowerCase().startsWith(closed.query.toLowerCase())
  const open = focused && entries.length > 0 && !shut
  const index = Math.min(highlight, entries.length - 1)
  const optionId = (i: number) => `${id}-option-${i}`

  useEffect(() => {
    if (open) document.getElementById(`${id}-option-${index}`)?.scrollIntoView?.({ block: 'nearest' })
  }, [open, id, index])

  function pick(entry: AskMenuEntry) {
    if (!trigger || caret === null) return
    const writes = entry.stays ? value.charAt(trigger.start) : entry.writes
    const next =
      writes === undefined
        ? withoutTrigger(value, trigger, caret)
        : { text: value.slice(0, trigger.start) + writes + value.slice(caret), caret: trigger.start + writes.length }
    onChange(next.text)
    setCaret(next.caret)
    setHighlight(0)
    setClosed(
      writes === undefined || entry.stays
        ? null
        : { start: trigger.start, key: writes.charAt(0), query: writes.slice(1) },
    )
    placing.current = next.caret
    entry.onPick?.()
  }

  function openList(sign: '@' | '/') {
    const el = fieldRef.current
    if (!el) return
    const next = withSign(value, visited.current ? el.selectionEnd : value.length, sign)
    setClosed(null)
    setHighlight(0)
    setCaret(next.caret)
    if (next.text === value) {
      el.focus({ preventScroll: true })
      el.setSelectionRange(next.caret, next.caret)
      return
    }
    placing.current = next.caret
    el.focus({ preventScroll: true })
    onChange(next.text)
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>): boolean {
    /* keys that finish an IME composition belong to the composition */
    if (!open || !trigger || e.nativeEvent.isComposing || e.keyCode === 229) return false
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const step = e.key === 'ArrowDown' ? 1 : -1
      setHighlight((index + step + entries.length) % entries.length)
      return true
    }
    if ((e.key === 'Enter' && !e.metaKey && !e.ctrlKey && !e.shiftKey) || (e.key === 'Tab' && !e.shiftKey)) {
      const entry = entries[index]
      if (!entry) return false
      e.preventDefault()
      pick(entry)
      return true
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      setClosed({ start: trigger.start, key: value.charAt(trigger.start), query: trigger.query })
      return true
    }
    return false
  }

  function onCaret(e: React.SyntheticEvent<HTMLTextAreaElement>) {
    /* the select event that comes with the key that picked still tells the
       caret from before, which would open the list again */
    if (placing.current !== null) return
    const el = e.currentTarget
    if (closed && el.value.charAt(closed.start) !== closed.key) setClosed(null)
    const at = el.selectionStart === el.selectionEnd ? el.selectionStart : null
    if (at !== caret) setHighlight(0)
    setCaret(at)
  }

  const label = t(trigger?.kind === 'act' ? 'ask.act' : 'ask.pointAt')
  const footed = foot && trigger?.kind === 'act'
  const list = open ? (
    <div
      id={`${id}-list`}
      role="listbox"
      aria-label={label}
      data-ask-menu={trigger?.kind}
      className={cn(
        'glass-strong absolute inset-x-0 z-20 overflow-y-auto overscroll-contain rounded-menu p-1.5',
        /* a row that comes in view stops over the foot */
        footed && 'scroll-pb-8 pb-0',
        place,
      )}
      /* a press on the list must not blur the field */
      onMouseDown={(e) => e.preventDefault()}
    >
      {entries.map((entry, i) => (
        <div key={entry.key} role="presentation">
          {entries[i - 1]?.group !== entry.group && (
            <div className="px-2.5 pt-1.5 pb-0.5 text-meta text-ink-3">{t(GROUP[entry.group])}</div>
          )}
          <Pressable
            id={optionId(i)}
            role="option"
            aria-selected={i === index}
            aria-setsize={entries.length}
            aria-posinset={i + 1}
            tabIndex={-1}
            className={cn(
              'flex min-h-8 min-w-0 items-center gap-2.5 rounded-row px-2.5 text-body text-ink',
              /* in the column the name wraps */
              'in-data-right-column:py-1',
              entry.under && 'py-1',
              i === index && 'bg-fill-2',
            )}
            onMouseMove={() => i !== index && setHighlight(i)}
            onClick={() => pick(entry)}
          >
            <span aria-hidden className="grid size-4 flex-none place-items-center text-ink-2">
              {entry.icon}
            </span>
            {entry.under ? (
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="break-words">{entry.shown ?? entry.name}</span>
                <span title={entry.under} className="truncate text-caption text-ink-2">
                  {entry.under}
                </span>
              </span>
            ) : (
              <span
                className={cn(
                  'min-w-0 truncate in-data-right-column:flex-1 in-data-right-column:break-words in-data-right-column:whitespace-normal',
                  entry.hint && 'flex-none',
                )}
              >
                {entry.shown ?? entry.name}
              </span>
            )}
            {entry.hint && (
              <span title={entry.hint} className="min-w-0 truncate text-ink-2">
                {entry.hint}
              </span>
            )}
            {entry.keys && <MenuHint>{entry.keys}</MenuHint>}
          </Pressable>
        </div>
      ))}
      {footed && (
        <div
          data-ask-menu-foot=""
          className="sticky bottom-0 -mx-1.5 bg-paper px-4 pt-1.5 pb-2 text-caption text-ink-2"
        >
          {foot}
        </div>
      )}
    </div>
  ) : null

  return {
    list,
    said: open ? t('ask.listSaid', { name: label, count: entries.length }) : '',
    onKeyDown,
    onCaret,
    openList,
    fieldProps: {
      onSelect: onCaret,
      onFocus: () => {
        visited.current = true
        setFocused(true)
      },
      onBlur: () => setFocused(false),
      'aria-autocomplete': 'list',
      ...(open ? { 'aria-controls': `${id}-list`, 'aria-activedescendant': optionId(index) } : {}),
    },
  }
}
