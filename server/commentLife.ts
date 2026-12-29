import { isResident, isSameAgent } from '../shared/asks.ts'

/**
 * The life of a comment whose words may still change: a stroke, or a comment
 * that came with the sign that its words are not finished (`done: false`).
 *
 *   untold ──changed──▶ waiting ──named──▶ told ──changed──▶ waiting …
 *                          │                 ▲
 *                          └──interrupted────┘
 *
 * Each step says what leaves, and nothing else decides it: the routes, the
 * clock and the actions only call these (server/actions.ts holds the lives,
 * server/commentWords.ts the clock and the look-up of names).
 *
 * - `changed`: new words. Nothing leaves, and a look-up of older words is stale.
 * - `named`: the words are finished, by the browser or by the clock, and the names
 *   in them were read. `comment.created` leaves once in a life, and each person
 *   once. Said twice, or for words that changed meanwhile, nothing leaves.
 * - `interrupted`: somebody answered, solved it or took it. `comment.created`
 *   leaves at once, so that it is before their own event; the names follow.
 *
 * Deleting a comment ends its life: there is nothing left to step.
 */
export interface CommentLife {
  /** its words may still change, and what they say has not left */
  readonly waiting: boolean
  /** `comment.created` and the line of the activity have left */
  readonly created: boolean
  /** the people who were told that it names them */
  readonly told: readonly string[]
  /** who its author picked in the list of names, for a name that several share */
  readonly picked: readonly string[]
  /** which words these are: one more at each change */
  readonly change: number
  /** words from before this life was followed: whoever they name counts as told */
  readonly before?: string
  /** the agent that these words asked last: only another name asks again */
  readonly asked?: string
  /** the change whose words were there when the comment was solved, then opened again: they
   *  ask nobody, also when their names are still being read */
  readonly closedAt?: number
}

/** A comment that comes with the sign that its words are not finished. */
export const untold = (picked: readonly string[] = []): CommentLife => ({
  waiting: true,
  created: false,
  told: [],
  picked,
  change: 0,
})

/** A comment that was told when it came, or before the server started. */
export const alreadyTold = (words: string): CommentLife => ({
  waiting: false,
  created: true,
  told: [],
  picked: [],
  change: 0,
  before: words,
})

/** New words, or other people picked for them. */
export const changed = (life: CommentLife, picked: readonly string[] = life.picked): CommentLife => ({
  ...life,
  waiting: true,
  picked,
  change: life.change + 1,
})

/** Whether these are still the words that a comment had when it was solved. */
export const areClosed = (life: CommentLife): boolean => life.closedAt === life.change

export interface Leaves {
  /** `comment.created`, with the line of the activity */
  created: boolean
  /** the people to tell now */
  people: string[]
}

/** The names in the words of one change were read. Undefined when the words
 *  changed since: whoever changed them says when they are finished. */
export function named(
  life: CommentLife,
  read: { change: number; people: readonly string[]; before?: readonly string[] },
): { life: CommentLife; leaves: Leaves } | undefined {
  if (read.change !== life.change) return undefined
  const told = new Set([...life.told, ...(read.before ?? [])])
  const people = read.people.filter((id) => !told.has(id))
  const { before: _before, ...rest } = life
  return {
    life: { ...rest, waiting: false, created: true, told: [...told, ...people] },
    leaves: { created: !life.created, people },
  }
}

/** Somebody answered, solved it or took it. Undefined when nothing waited. */
export function interrupted(life: CommentLife): { life: CommentLife; leaves: Leaves } | undefined {
  if (!life.waiting) return undefined
  return { life: { ...life, waiting: false, created: true }, leaves: { created: !life.created, people: [] } }
}

/** What becomes of the request of a comment once its words are finished. An agent is
 *  asked once: only another name after that asks again, and one role of Diazo in the
 *  place of another changes who the same request is for. */
export function requestAfter(state: {
  /** the agent that the words name first, when their author may ask it */
  agent?: string
  /** the one that they asked before (`CommentLife.asked`) */
  before?: string
  /** the request that they made still stands: nobody else asked an agent since */
  stands: boolean
  /** it is solved, or an agent is on it */
  closed: boolean
}): 'ask' | 'rename' | 'withdraw' | undefined {
  const { agent, before, stands, closed } = state
  if (closed) return undefined
  if (agent === undefined) return stands ? 'withdraw' : undefined
  if (isSameAgent(agent, before)) return undefined
  return stands && isResident(agent) && isResident(before) ? 'rename' : 'ask'
}

/* What the row of a comment keeps of its life, so that a restart tells nobody a
   second time and forgets nobody. It is written in `comments.intent`: only the
   mark of an old review has an intent, and a server that does not know this note
   reads it as none. */

const NOTE = 'life:'

export function toNote(life: CommentLife): string {
  const { change: _change, closedAt: _closedAt, ...kept } = life
  return NOTE + JSON.stringify(kept)
}

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((one): one is string => typeof one === 'string') : []

export function fromNote(note: string | null): CommentLife | undefined {
  if (!note?.startsWith(NOTE)) return undefined
  try {
    const kept = JSON.parse(note.slice(NOTE.length)) as Record<string, unknown>
    return {
      waiting: kept.waiting === true,
      created: kept.created !== false,
      told: strings(kept.told),
      picked: strings(kept.picked),
      change: 0,
      ...(typeof kept.before === 'string' ? { before: kept.before } : {}),
      ...(typeof kept.asked === 'string' ? { asked: kept.asked } : {}),
    }
  } catch {
    return undefined
  }
}

/** The lives that are followed, by comment. */
export const lives = new Map<string, CommentLife>()
