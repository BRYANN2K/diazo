import type { Point } from './commentMove'
import type { QueueState } from './commentQueue'

/**
 * The comments that the server does not have yet, in the storage of this browser: one
 * entry each, under its account, its canvas and its key. An entry holds the request as it
 * will leave. It stays until the server has it, its author deletes it or logs out: nothing
 * here looks at its age or at how many there are, and the end of a session does not touch
 * it (parkedWords.ts does not know of it). Its words are private: they are read here and
 * go nowhere but to the server, under the account that wrote them.
 */

const PREFIX = 'doop:comment:'
/** A change of shape takes the next number, and `readEntry` goes on reading the ones before. */
export const ENTRY_VERSION = 3
/** Before a sketch could take one more stroke once the server has it. */
const THINGS_VERSION = 2
/** Before a comment could be on several things. An entry that says nothing of them still has
 *  this number, so that a tab opened before the update reads it, sends it or copies it. */
const FIRST_VERSION = 1
const VERSIONS = [FIRST_VERSION, THINGS_VERSION, ENTRY_VERSION] as const

/** The number of an entry: a later one for things or strokes that the server waits for, which
 *  an older tab would lose. For a comment that nobody has yet they are in its request too. */
export function versionOf({ want, has }: QueueState): CommentEntry['v'] {
  if (has.there === 'no') return FIRST_VERSION
  if (want.strokes !== undefined && (has.strokes ?? 0) < want.strokes) return ENTRY_VERSION
  return want.things ? THINGS_VERSION : FIRST_VERSION
}

/** The request that makes a comment, without its id and its words. */
export interface Making {
  path: string
  body: Readonly<Record<string, unknown>>
  /** what the server calls the words in it */
  words: 'text' | 'note'
}

export interface CommentEntry {
  v: (typeof VERSIONS)[number]
  /** the order they were made in. Not a time: the clock of a computer may go back */
  order: number
  /** the tab that sends it; '' once that tab has closed */
  tab: string
  id: string
  canvasId: string
  canvasName: string
  pageId: string
  drawn: boolean
  /** when it was made, to be read by a person only */
  at: number
  /** absent for new words on a comment that the server has */
  make?: Making
  /** where it was put on the page, for when its frame is gone */
  spot?: Point
  /** its author was told on Home that its canvas is closed to them */
  isTold?: boolean
  state: QueueState
}

export type EntryRead =
  | { key: string; canvasId: string; entry: CommentEntry }
  /** written by another build, or broken: its words can still be read and copied */
  | { key: string; canvasId: string; entry: null; words: string }

const homeOf = (account: string) => `${PREFIX}${account}:`
export const entryKey = (account: string, canvasId: string, key: string) => `${homeOf(account)}${canvasId}:${key}`

/** What a storage key names, when it is an entry of this account. */
export function entryNamed(storageKey: string, account: string): { canvasId: string; key: string } | null {
  if (!storageKey.startsWith(homeOf(account))) return null
  const [canvasId, key] = storageKey.slice(homeOf(account).length).split(':')
  return canvasId && key ? { canvasId, key } : null
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

function isEntry(value: unknown): value is CommentEntry {
  if (!isRecord(value) || !VERSIONS.some((v) => v === value.v)) return false
  const { state, make } = value
  const isMade = make === undefined || (isRecord(make) && typeof make.path === 'string' && isRecord(make.body))
  const texts = [value.id, value.canvasId, value.canvasName, value.pageId, value.tab]
  return (
    isMade &&
    typeof value.order === 'number' &&
    texts.every((text) => typeof text === 'string') &&
    isRecord(state) &&
    isRecord(state.want) &&
    isRecord(state.has) &&
    typeof state.want.text === 'string'
  )
}

/** The words of an entry that this build cannot read, as well as they can be found. */
function wordsIn(raw: string): string {
  const [, text] = /"text"\s*:\s*("(?:[^"\\]|\\.)*")/.exec(raw) ?? []
  try {
    return text ? String(JSON.parse(text)) : ''
  } catch {
    return ''
  }
}

function parse(raw: string): CommentEntry | null {
  try {
    const value: unknown = JSON.parse(raw)
    return isEntry(value) ? value : null
  } catch {
    return null
  }
}

function storageKeys(): string[] {
  try {
    return Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i) ?? '')
  } catch {
    return []
  }
}

export function readEntry(account: string, canvasId: string, key: string): EntryRead | null {
  try {
    const raw = localStorage.getItem(entryKey(account, canvasId, key))
    if (raw === null) return null
    const entry = parse(raw)
    return entry ? { key, canvasId, entry } : { key, canvasId, entry, words: wordsIn(raw) }
  } catch {
    return null
  }
}

/** Everything this account has here, in the order it was made. */
export function readEntries(account: string): EntryRead[] {
  return storageKeys()
    .flatMap((storageKey) => {
      const named = entryNamed(storageKey, account)
      const read = named && readEntry(account, named.canvasId, named.key)
      return read ? [read] : []
    })
    .sort((a, b) => (a.entry?.order ?? 0) - (b.entry?.order ?? 0))
}

/** False when the browser cannot keep it: its room is full, or its storage is off. */
export function writeEntry(account: string, key: string, entry: CommentEntry): boolean {
  try {
    localStorage.setItem(entryKey(account, entry.canvasId, key), JSON.stringify(entry))
    return true
  } catch {
    return false
  }
}

export function removeEntry(account: string, canvasId: string, key: string): void {
  try {
    localStorage.removeItem(entryKey(account, canvasId, key))
  } catch {
    /* a storage that is off has nothing to remove */
  }
}

/** The number of the next one, after all that is here. */
export const nextOrder = (account: string): number =>
  readEntries(account).reduce((last, { entry }) => Math.max(last, entry?.order ?? 0), 0) + 1

/** Log out, and the end of an account: nothing of it stays. */
export function purgeEntries(account: string): void {
  for (const storageKey of storageKeys()) {
    if (!storageKey.startsWith(homeOf(account))) continue
    try {
      localStorage.removeItem(storageKey)
    } catch {
      /* a storage that is off has nothing to remove */
    }
  }
}
