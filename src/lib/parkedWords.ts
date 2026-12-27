/* What somebody wrote and did not send, kept in the browser for one account.

   The field of Agent (composerDrafts.ts), the line beside what is picked (besideDrafts.ts)
   and the requests for a slider (sliderAsks.ts) each have a shelf here, under a prefix of its own and then the
   account: unsent words are someone's, so the next person signing in on the same
   browser never reads them. Signing out empties every shelf, and a new account
   arriving takes away what the others left. With no one signed in nothing is parked.

   Writes are debounced, a keystroke is not worth a storage hit, while a clear is
   immediate, so what was sent cannot come back from a write still inside the window.
   Each write makes room first, by the rule of its shelf: when the storage is full,
   that is what lets the write land. */

/** Every shelf there is, so that signing out empties one whose code never loaded. */
export const SHELVES = {
  composer: 'doop:composer-draft:',
  beside: 'doop:beside-draft:',
  slider: 'doop:slider-ask:',
} as const
type Prefix = (typeof SHELVES)[keyof typeof SHELVES]

/** parked words die after this long */
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000
/** keystrokes inside this window batch into one write */
const WRITE_DEBOUNCE_MS = 400

export interface Parked {
  text: string
  /** last time the words were touched */
  at: number
}

/** What of an entry stays besides the one being written, the newest first. */
type Room = (fresh: { name: string; at: number }[], writing: string | undefined) => { name: string }[]

/** So many entries on one canvas, and so many canvases that have any. */
export function roomPerCanvas(entries: number, canvases: number): Room {
  const canvasOf = (name: string) => name.split(':', 1)[0]!
  return (fresh, writing) => {
    const seats = new Map<string, number>()
    if (writing !== undefined) seats.set(canvasOf(writing), 1)
    return fresh.filter(({ name }) => {
      const canvas = canvasOf(name)
      const taken = seats.get(canvas)
      if (taken === undefined ? seats.size >= canvases : taken >= entries) return false
      seats.set(canvas, (taken ?? 0) + 1)
      return true
    })
  }
}

interface Pending {
  value: Parked
  timer: ReturnType<typeof setTimeout>
  store: () => void
}

/* the signed-in account the parked words belong to; null while signed out */
let owner: string | null = null

/* writes still inside their debounce window, per storage key: a read takes them over
   the stored copy, and a clear must cancel them */
const pending = new Map<string, Pending>()

export const wordsOwner = (): string | null => owner

function isParked(value: unknown): value is Parked {
  const words = value && typeof value === 'object' ? (value as Partial<Parked>) : null
  return typeof words?.text === 'string' && !!words.text && typeof words.at === 'number'
}

function parse(raw: string | null): Parked | null {
  if (raw === null) return null
  try {
    const stored: unknown = JSON.parse(raw)
    return isParked(stored) ? stored : null
  } catch {
    return null
  }
}

function keysOf(prefixes: readonly string[]): string[] {
  const keys: string[] = []
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i)
    if (key && prefixes.some((prefix) => key.startsWith(prefix))) keys.push(key)
  }
  return keys
}

function cancel(key: string): void {
  clearTimeout(pending.get(key)?.timer)
  pending.delete(key)
}

function removeKeys(keep: (key: string) => boolean): void {
  for (const key of pending.keys()) if (!keep(key)) cancel(key)
  try {
    for (const key of keysOf(Object.values(SHELVES))) if (!keep(key)) localStorage.removeItem(key)
  } catch {
    /* blocked storage: nothing parked to remove */
  }
}

/** Who the parked words belong to, from the session (`null` signed out). A new account
 *  removes everything another one parked; the session ending removes it all, as signing
 *  out does. Returns whether the owner changed, so the caller can drop what is in
 *  memory too. */
export function setWordsOwner(userId: string | null): boolean {
  if (userId === owner) return false
  const previous = owner
  owner = userId
  if (userId) {
    const mine = Object.values(SHELVES).map((prefix) => `${prefix}${userId}:`)
    removeKeys((key) => mine.some((prefix) => key.startsWith(prefix)))
  } else if (previous) {
    purgeWords()
  }
  return true
}

/** Sign-out and account deletion: every parked word goes, whoever wrote it, including
 *  writes still inside their debounce window. */
export function purgeWords(): void {
  removeKeys(() => false)
}

/** Land every debounced write now: called on `pagehide` and when the page is hidden, so
 *  the last keystrokes before a reload, a desktop quit or a mobile tab kill are not
 *  lost. */
export function flushWords(): void {
  for (const [key, { store }] of pending) {
    cancel(key)
    store()
  }
}

/** One shelf: what is kept under a prefix, by names that start with a canvas. */
export function wordsShelf<T extends Parked>(prefix: Prefix, room: Room) {
  const keyOf = (name: string) => (owner ? `${prefix}${owner}:${name}` : null)

  function store(key: string, value: T): void {
    try {
      /* what is written keeps a seat, and leaves the shelf to the others */
      prune(key)
      localStorage.setItem(key, JSON.stringify(value))
    } catch {
      /* blocked or full storage: the words live on in memory only */
    }
  }

  function prune(writing?: string): void {
    let entries: { key: string; name: string; at: number }[]
    try {
      entries = keysOf([prefix])
        .filter((key) => key !== writing)
        .map((key) => {
          const [account, ...rest] = key.slice(prefix.length).split(':')
          /* parked before the key carried an account: whose it is, nobody knows */
          const at = rest.length && account ? (parse(localStorage.getItem(key))?.at ?? 0) : 0
          return { key, name: rest.join(':'), at }
        })
    } catch {
      return
    }
    const now = Date.now()
    const fresh = entries.filter(({ at }) => at > 0 && now - at <= MAX_AGE_MS).sort((a, b) => b.at - a.at)
    const nameWritten = writing?.slice(prefix.length).split(':').slice(1).join(':')
    const stays = new Set(room(fresh, nameWritten))
    for (const entry of entries) {
      if (stays.has(entry)) continue
      try {
        localStorage.removeItem(entry.key)
      } catch {
        /* a removal that fails only means the entry stays */
      }
    }
  }

  return {
    /** What is parked under this name, or null when nothing is worth keeping: malformed,
     *  empty and expired entries read as absent. */
    read(name: string): T | null {
      const key = keyOf(name)
      if (!key) return null
      const queued = pending.get(key)
      if (queued) return queued.value as T
      try {
        const words = parse(localStorage.getItem(key))
        return words && Date.now() - words.at <= MAX_AGE_MS ? (words as T) : null
      } catch {
        return null
      }
    },
    /** Park it once the typing pauses. Signed out, nothing is parked. */
    write(name: string, value: T): void {
      const key = keyOf(name)
      if (!key) return
      cancel(key)
      const land = () => store(key, value)
      const timer = setTimeout(() => {
        pending.delete(key)
        land()
      }, WRITE_DEBOUNCE_MS)
      pending.set(key, { value, timer, store: land })
    },
    /** It goes at once, including a write still inside the debounce window. */
    clear(name: string): void {
      const key = keyOf(name)
      if (!key) return
      cancel(key)
      try {
        localStorage.removeItem(key)
      } catch {
        /* blocked storage: nothing to clear */
      }
    },
    /** The names of this account that start so, what is still to be written included. */
    names(start: string): string[] {
      const mine = keyOf(start)
      if (!mine) return []
      try {
        const keys = new Set([...keysOf([mine]), ...[...pending.keys()].filter((key) => key.startsWith(mine))])
        return [...keys].map((key) => key.slice(mine.length - start.length))
      } catch {
        return []
      }
    },
    prune: () => prune(),
  }
}
