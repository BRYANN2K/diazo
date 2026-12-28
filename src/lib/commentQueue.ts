import { MAX_WORDS } from '../../shared/comments'

/**
 * The saves of one comment, one after the other. It knows what its author wants
 * (these words, finished or not, or no comment at all) and what the server has,
 * and each step is the next request between the two. So an older save never lands
 * last, only the last words wait behind a request, and a comment the bin took away
 * does not come back, in whatever order the answers arrive.
 *
 * It outlives its window, and knows neither the screen nor the network: `port`
 * makes the requests and `failureOf` reads what went wrong.
 */

export interface Words {
  text: string
  /** who was picked in the list of names; undefined when nobody said */
  picked?: readonly string[]
}

/** The comment as the server has it now. */
export interface Saved {
  text: string
}

export interface CommentPort {
  /** the same id again is the same comment, as it stands. `last`: the page closes */
  create: (id: string, words: Words, last?: boolean) => Promise<Saved>
  /** new words, or with none only that they are finished */
  change: (id: string, words: Words | undefined, done: boolean, last?: boolean) => Promise<Saved>
  remove: (id: string, last?: boolean) => Promise<unknown>
  restore: (id: string) => Promise<Saved>
}

/** Why the server says no, or will. */
export type Why =
  'answered' | 'agent' | 'solved' | 'author' | 'access' | 'frame' | 'page' | 'deleted' | 'long' | 'other'

export type Failure =
  /** no answer: it may have landed or not, and it is sent again */
  | { kind: 'silent' }
  /** somebody else's comment has this id */
  | { kind: 'taken' }
  | { kind: 'refused'; why: Why }

export interface QueueView {
  id: string
  text: string
  picked: readonly string[] | undefined
  /** the server answered that it has these words */
  saved: boolean
  /** the server has the comment */
  exists: boolean
  /** what is typed is not saved, and the server did not take it */
  failure: Exclude<Failure, { kind: 'taken' }> | null
  /** its author deleted it, or gave it up */
  gone: boolean
}

export interface QueueEvents {
  /** the first answer that the comment is there */
  created: () => void
  /** a deletion was refused, and the comment stays with its last saved words */
  stays: (why: Why) => void
  /** a deletion has no answer yet; it is made again */
  removeWaits: () => void
  /** a deleted comment cannot come back */
  lost: () => void
}

export interface QueueOptions {
  id: string
  /** ink says something without a word; a click does not */
  drawn: boolean
  /** the words the server has, for a comment that exists */
  existing?: string
  /** hold every request back until `release`: more strokes may join */
  held?: boolean
  port: CommentPort
  failureOf: (err: unknown) => Failure
  hasWords: (text: string) => boolean
  newId: () => string
  /** something in the view changed */
  changed: () => void
  events: QueueEvents
}

/** From the last key to the save. */
export const REST_MS = 1_000
/** From a save without an answer to the next try. */
export const RETRY_MS = [1_000, 3_000, 8_000, 20_000]

type Step = 'create' | 'change' | 'finish' | 'remove' | 'restore'

export type CommentQueue = ReturnType<typeof commentQueue>

export function commentQueue(options: QueueOptions) {
  const { drawn, port, failureOf, hasWords, newId, changed, events } = options
  let id = options.id
  let held = options.held === true

  const want = {
    text: options.existing ?? '',
    picked: undefined as readonly string[] | undefined,
    /** the window is closed, so the words are finished */
    done: options.existing !== undefined,
    gone: false,
  }
  const has = {
    /** after a request without an answer nobody knows */
    there: (options.existing === undefined ? 'no' : 'yes') as 'no' | 'maybe' | 'yes',
    text: options.existing ?? '',
    picked: undefined as readonly string[] | undefined,
    done: options.existing !== undefined,
    /** false once new words had no answer: they may be there or not */
    sure: true,
    /** deleted by the bin; after a deletion without an answer nobody knows */
    removed: 'no' as 'no' | 'maybe' | 'yes',
  }
  /* the last key is a second old */
  let due = false
  let out: Step | null = null
  let failure: QueueView['failure'] = null
  /* nothing is sent before the next try */
  let stopped = false
  let tries = 0
  /* given up: whatever fails now is nobody's news */
  let quiet = false
  let resting: ReturnType<typeof setTimeout> | undefined
  let retrying: ReturnType<typeof setTimeout> | undefined
  let created = options.existing !== undefined

  const isKept = () => drawn || hasWords(want.text)
  const sameWords = () =>
    has.sure && want.text.trim() === has.text.trim() && (want.picked ?? []).join() === (has.picked ?? []).join()

  function next(): Step | null {
    if (held || stopped || out) return null
    if (want.gone) return has.there !== 'no' && has.removed !== 'yes' ? 'remove' : null
    if (has.removed !== 'no') return 'restore'
    if (has.there !== 'yes' && isKept()) return due || drawn ? 'create' : null
    if (!isKept()) {
      if (has.there === 'no') return null
      /* a click whose words were all erased goes with its window */
      if (!want.done) return null
      want.gone = true
      return 'remove'
    }
    if (!sameWords()) return due ? 'change' : null
    return want.done && !has.done ? 'finish' : null
  }

  const isTooLong = () => want.text.trim().length > MAX_WORDS

  function pump(): void {
    const step = next()
    if (!step) return changed()
    const tooLong = isTooLong()
    /* a drawing is saved whatever is typed on it */
    if (tooLong && (step === 'change' || (step === 'create' && !drawn)))
      return fail(step, { kind: 'refused', why: 'long' })
    out = step
    const sent: Words = { text: tooLong ? '' : want.text.trim(), ...(want.picked ? { picked: want.picked } : {}) }
    const done = want.done
    changed()
    request(step, sent, done).then(
      (saved) => {
        out = null
        land(step, sent, done, saved)
        pump()
      },
      (err: unknown) => {
        out = null
        fail(step, failureOf(err))
      },
    )
  }

  function request(step: Step, words: Words, done: boolean): Promise<Saved | undefined> {
    if (step === 'create') return port.create(id, words)
    if (step === 'change') return port.change(id, words, done)
    if (step === 'finish') return port.change(id, undefined, true)
    if (step === 'restore') return port.restore(id)
    return port.remove(id).then(() => undefined)
  }

  function land(step: Step, sent: Words, done: boolean, saved: Saved | undefined) {
    failure = null
    tries = 0
    if (step === 'remove') {
      has.removed = 'yes'
      return
    }
    has.removed = 'no'
    has.there = 'yes'
    has.sure = true
    if (step === 'change') has.text = sent.text
    else if (saved && step !== 'finish') has.text = saved.text
    if (step === 'create' || step === 'change') has.picked = sent.picked
    /* the server finishes the words of a comment it brings back */
    has.done = step === 'create' ? false : step === 'change' ? done : true
    if (created) return
    created = true
    events.created()
  }

  function fail(step: Step, found: Failure): void {
    if (found.kind === 'taken') {
      id = newId()
      return pump()
    }
    if (found.kind === 'silent') {
      if (step === 'create') has.there = 'maybe'
      if (step === 'change') has.sure = false
      if (step === 'remove') has.removed = 'maybe'
      /* the words are there, and the server finishes them by itself after two minutes */
      if (step === 'finish') {
        has.done = true
        return pump()
      }
      return tryLater(step, found)
    }
    if (step === 'remove') return stay(found.why)
    if (step === 'restore') {
      want.gone = true
      has.there = 'no'
      changed()
      return events.lost()
    }
    if (step === 'finish') {
      has.done = true
      return pump()
    }
    stopped = true
    if (!quiet) failure = found
    changed()
  }

  /** The server did not delete it: a comment that is not there is deleted all the same. */
  function stay(why: Why): void {
    if (why === 'deleted') {
      has.there = 'no'
      has.removed = 'no'
      return pump()
    }
    want.gone = false
    want.text = has.text
    want.picked = has.picked
    want.done = true
    changed()
    if (!quiet) events.stays(why)
  }

  function tryLater(step: Step, found: { kind: 'silent' }) {
    stopped = true
    if (step === 'remove' || step === 'restore') {
      if (tries === 0 && !quiet) events.removeWaits()
    } else if (!quiet) failure = found
    const wait = RETRY_MS[Math.min(tries, RETRY_MS.length - 1)]!
    tries++
    clearTimeout(retrying)
    retrying = setTimeout(again, wait)
    changed()
  }

  /** The next try, now. What failed is still said until the answer. */
  function again() {
    clearTimeout(retrying)
    stopped = false
    pump()
  }

  /** Whatever waits leaves now. */
  function hurry() {
    clearTimeout(resting)
    held = false
    due = true
  }

  return {
    view: (): QueueView => ({
      id,
      text: want.text,
      picked: want.picked,
      saved: has.there === 'yes' && has.removed === 'no' && has.sure && want.text.trim() === has.text.trim(),
      exists: has.there === 'yes' && has.removed === 'no',
      failure,
      gone: want.gone,
    }),

    /** Each key. */
    write(text: string, picked?: readonly string[]) {
      want.text = text
      if (picked) want.picked = picked
      due = false
      clearTimeout(resting)
      resting = setTimeout(() => {
        due = true
        pump()
      }, REST_MS)
      /* shorter words may be taken */
      if (failure?.kind === 'refused' && failure.why === 'long' && !isTooLong()) {
        failure = null
        stopped = false
      }
      changed()
    },

    /** No other stroke joins: the drawing may leave. */
    release() {
      held = false
      pump()
    },

    /** The window closed: the words are finished. */
    finish() {
      want.done = true
      hurry()
      pump()
    },

    /** The window opens again, on the words as they are now. */
    reopen(text: string) {
      if (!out && !failure && sameWords()) {
        want.text = text
        has.text = text
      }
      want.done = false
      quiet = false
      changed()
    },

    /** The bin, when all is well. */
    remove() {
      want.gone = true
      hurry()
      pump()
    },

    /** Undo of the bin: the same comment, with the words it had. */
    undo() {
      want.gone = false
      want.done = true
      due = true
      again()
    },

    /** The bin, when something is not saved: the comment keeps its last saved words,
     *  and goes if the server never had it. */
    giveUp() {
      want.text = has.text
      want.picked = has.picked
      want.done = true
      want.gone = has.there !== 'yes'
      failure = null
      quiet = true
      tries = 0
      hurry()
      again()
    },

    /** Try again, by hand. */
    retry() {
      hurry()
      again()
    },

    /** The page closes: what is not there leaves now, without waiting its turn. */
    farewell() {
      if (held || quiet || failure?.kind === 'refused') return
      const words: Words = { text: want.text.trim(), ...(want.picked ? { picked: want.picked } : {}) }
      const leave = (request: Promise<unknown>) => void request.catch(() => {})
      const drop = want.gone || (!isKept() && has.there !== 'no')
      if (drop) {
        if (has.there !== 'no' && has.removed !== 'yes') leave(port.remove(id, true))
        return
      }
      if (has.removed !== 'no' || !isKept() || isTooLong()) return
      if (has.there !== 'yes') {
        leave(port.create(id, words, true))
        /* the first request may be there before this one, without the last words */
        if (out === 'create' && words.text) leave(port.change(id, words, true, true))
        return
      }
      if (!sameWords()) leave(port.change(id, words, true, true))
      else if (!has.done) leave(port.change(id, undefined, true, true))
    },
  }
}
