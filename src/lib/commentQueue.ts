import { MAX_WORDS } from '../../shared/comments'
import type { MarkTarget } from '../../shared/reviewInk'

/**
 * The saves of one comment, one after the other. It knows what its author wants
 * (these words, finished or not, or no comment at all) and what the server has,
 * and each step is the next request between the two. So an older save never lands
 * last, only the last words wait behind a request, and a comment the bin took away
 * does not come back, in whatever order the answers arrive.
 *
 * It outlives its window, and its page: `state` is all it knows, for whoever keeps it.
 * It knows neither the screen nor the network: `port` makes the requests, `failureOf`
 * reads what went wrong, and `ready` says that a request waits. When it leaves, and when
 * it is tried again, is the line's (commentLine.ts).
 */

export interface Words {
  text: string
  /** who was picked in the list of names; undefined when nobody said */
  picked?: readonly string[]
  /** all it is on, once its author added a thing or took one out; undefined before */
  things?: Things
}

export type Things = readonly MarkTarget[]
/** What one save changes: the words, the things, the strokes, or several of them. */
export interface Change extends Partial<Words> {
  /** how many strokes it has now, when the server does not have them all */
  strokes?: number
}

/** The comment as the server has it now. */
export interface Saved {
  text: string
  /** how many strokes it has */
  strokes?: number
}

export interface CommentPort {
  /** the same id again is the same comment, as it stands. `last`: the page closes */
  create: (id: string, words: Words, last?: boolean) => Promise<Saved>
  /** new words, other things, or with neither only that the words are finished */
  change: (id: string, words: Change | undefined, done: boolean, last?: boolean) => Promise<Saved>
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
  /** its author let go of what was not saved: nobody waits for it */
  givenUp: boolean
}

/** What its author wants. */
interface Wanted {
  text: string
  picked?: readonly string[]
  things?: Things
  /** how many strokes, once a sketch may take more of them after it left; undefined before */
  strokes?: number
  /** the window is closed, so the words are finished */
  done: boolean
  gone: boolean
}

/** What the server has, as far as anybody knows: a request that is out may land or not. */
interface Has {
  there: 'no' | 'maybe' | 'yes'
  text: string
  picked?: readonly string[]
  /** undefined while it is on what it was made on */
  things?: Things
  /** undefined while nobody asked */
  strokes?: number
  done: boolean
  /** false once new words are on their way: they may be there or not */
  sure: boolean
  /** deleted by the bin */
  removed: 'no' | 'maybe' | 'yes'
}

/** A comment between its author and the server, to go on with later. */
export interface QueueState {
  want: Wanted
  has: Has
  /** what the server refused: it does not leave by itself */
  refused?: Why
}

export type Step = 'create' | 'change' | 'finish' | 'remove' | 'restore'
/** `idle`: nothing waited. `silent`: no answer, so it leaves again later. */
export type Sent = 'idle' | 'done' | 'silent' | 'refused'

export interface QueueEvents {
  /** the first answer that the comment is there */
  created: () => void
  /** a deletion was refused, and the comment stays with its last saved words */
  stays: (why: Why) => void
  /** a deletion has no answer yet; it is made again */
  removeWaits: () => void
  /** a deleted comment cannot come back */
  lost: () => void
  /** the strokes after the first `count` are not wanted here any more. `isRefused`: the
   *  server does not take them on this comment, and nothing drawn may be lost */
  strokesBack: (count: number, isRefused: boolean) => void
}

export interface QueueOptions {
  id: string
  /** ink says something without a word; a click does not */
  drawn: boolean
  /** the words the server has, for a comment that exists */
  existing?: string
  /** the strokes it has, for a drawing that exists */
  existingStrokes?: number
  /** hold every request back until `release`: more strokes may join */
  held?: boolean
  /** go on from here */
  state?: QueueState
  port: CommentPort
  /** what makes the comment is still known, so it can be made again */
  canMake?: () => boolean
  failureOf: (err: unknown) => Failure
  hasWords: (text: string) => boolean
  newId: () => string
  /** a request waits: `send` makes it */
  ready: () => void
  /** what is not on the server is another thing now: it is time to keep it */
  keep: () => void
  /** something in the view changed */
  changed: () => void
  events: QueueEvents
}

/** What may be over by itself, or says nothing of the strokes: they wait for it. */
const WAITS_FOR: ReadonlySet<Why> = new Set(['frame', 'page', 'access', 'long'])

/** From the last key to the save. */
export const REST_MS = 1_000
export type CommentQueue = ReturnType<typeof commentQueue>

export function commentQueue(options: QueueOptions) {
  const { drawn, port, failureOf, hasWords, newId, ready, keep, changed, events } = options
  let id = options.id
  let held = options.held === true
  const { existing, existingStrokes, state } = options

  const want: Wanted = state ? { ...state.want } : { text: existing ?? '', done: existing !== undefined, gone: false }
  const has: Has = state
    ? { ...state.has }
    : {
        there: existing === undefined ? 'no' : 'yes',
        text: existing ?? '',
        ...(existingStrokes === undefined ? {} : { strokes: existingStrokes }),
        done: existing !== undefined,
        sure: true,
        removed: 'no',
      }
  /* the last key is a second old */
  let due = !!state
  let out: Step | null = null
  let failure: QueueView['failure'] = state?.refused ? { kind: 'refused', why: state.refused } : null
  /* the server refused: nothing leaves until somebody says so */
  let stopped = failure !== null
  /* given up: whatever fails now is nobody's news */
  let quiet = false
  /* let go of: what comes back is nobody's either */
  let over = false
  /* the server had nothing to bring back, so it is made once more */
  let isMadeAgain = false
  /* its author was told that the bin has no answer yet */
  let isWaitSaid = false
  let resting: ReturnType<typeof setTimeout> | undefined
  let created = has.there === 'yes'

  const isKept = () => drawn || hasWords(want.text)
  const sameWords = () =>
    has.sure && want.text.trim() === has.text.trim() && (want.picked ?? []).join() === (has.picked ?? []).join()

  const sameThings = () => want.things === undefined || JSON.stringify(want.things) === JSON.stringify(has.things)
  const sameStrokes = () => want.strokes === undefined || (has.strokes ?? 0) >= want.strokes
  /** What a save of now says: only what the server does not have. */
  const changes = (): Change => ({
    ...(sameWords() ? {} : { text: want.text.trim(), ...(want.picked ? { picked: want.picked } : {}) }),
    ...(sameThings() ? {} : { things: want.things }),
    ...(sameStrokes() ? {} : { strokes: want.strokes }),
  })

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
    /* a thing and a stroke do not wait for the words one is typing */
    if (!sameThings() || !sameStrokes() || (!sameWords() && due)) return 'change'
    if (!sameWords()) return null
    return want.done && !has.done ? 'finish' : null
  }

  const isTooLong = () => want.text.trim().length > MAX_WORDS

  const waits = (): Step | null => (over ? null : next())

  /** Say what waits, if anything does. */
  function pump(): void {
    const step = waits()
    /* a drawing is saved whatever is typed on it */
    if (step && isTooLong() && ((step === 'change' && sameThings() && sameStrokes()) || (step === 'create' && !drawn)))
      return refuse(step, 'long')
    changed()
    if (step) ready()
  }

  /** Make the request that waits. */
  async function send(): Promise<Sent> {
    const step = waits()
    if (!step) return 'idle'
    const words: Words = {
      text: isTooLong() ? '' : want.text.trim(),
      ...(want.picked ? { picked: want.picked } : {}),
      ...(want.things ? { things: want.things } : {}),
    }
    /* words that are being typed, or too long, stay behind what goes alone */
    const { things, strokes, ...said } = changes()
    const change: Change = {
      ...(due && !isTooLong() ? said : {}),
      ...(things ? { things } : {}),
      ...(strokes === undefined ? {} : { strokes }),
    }
    const { done } = want
    const before = { ...has }
    out = step
    /* from here on nobody knows: the page may be killed before the answer */
    if (step === 'create') has.there = 'maybe'
    if (change.text !== undefined && step === 'change') has.sure = false
    if (step === 'remove') has.removed = 'maybe'
    keep()
    changed()
    try {
      const saved = await request(step, step === 'change' ? change : words, done)
      out = null
      if (over) return 'done'
      /* made twice, it is the first one that the server has: what it is on is said again */
      const isAgain = step === 'create' && before.there === 'maybe'
      land(step, step === 'change' ? change : isAgain ? { ...words, things: undefined } : words, done, saved)
      /* a server that took the request and not its strokes would be asked for ever */
      if (step === 'change' && strokes !== undefined && (saved?.strokes ?? strokes) < strokes) dropStrokes(true)
      keep()
      pump()
      return 'done'
    } catch (err) {
      out = null
      if (over) return 'silent'
      return fail(step, failureOf(err), before, step === 'change' ? change : {})
    }
  }

  function request(step: Step, words: Change, done: boolean): Promise<Saved | undefined> {
    if (step === 'create') return port.create(id, { text: '', ...words })
    if (step === 'change') return port.change(id, words, done)
    if (step === 'finish') return port.change(id, undefined, true)
    if (step === 'restore') return port.restore(id)
    return port.remove(id).then(() => undefined)
  }

  function land(step: Step, sent: Change, done: boolean, saved: Saved | undefined) {
    failure = null
    isWaitSaid = false
    if (step === 'remove') {
      has.removed = 'yes'
      return
    }
    has.removed = 'no'
    has.there = 'yes'
    if (sent.things && (step === 'create' || step === 'change')) has.things = sent.things
    const strokes = saved?.strokes ?? sent.strokes
    if (strokes !== undefined) has.strokes = strokes
    if (step === 'change' && sent.text === undefined) {
      /* other things leave the words as they are, finished or not; a stroke is one's work again */
      has.done = done || (has.done && sent.strokes === undefined)
      return
    }
    has.sure = true
    if (step === 'change') has.text = sent.text ?? ''
    else if (saved && step !== 'finish') has.text = saved.text
    if (step === 'create' || step === 'change') has.picked = sent.picked
    /* the server finishes the words of a comment it brings back */
    has.done = step === 'create' ? false : step === 'change' ? done : true
    if (created) return
    created = true
    events.created()
  }

  function fail(step: Step, found: Failure, before: Has, change: Change): Sent {
    if (found.kind === 'taken') {
      id = newId()
      has.there = 'no'
      keep()
      pump()
      return 'done'
    }
    /* the words are there, and the server finishes them by itself after two minutes */
    if (step === 'finish') {
      has.done = true
      pump()
      return 'done'
    }
    if (found.kind === 'silent') {
      if (step !== 'remove' && step !== 'restore') failure = quiet ? null : found
      else if (!isWaitSaid && !quiet) {
        isWaitSaid = true
        events.removeWaits()
      }
      changed()
      return 'silent'
    }
    /* what is refused was not done, and what was in doubt before still is */
    Object.assign(has, before)
    if (change.strokes !== undefined && !quiet && !WAITS_FOR.has(found.why)) {
      dropStrokes(true)
      /* its words were not in it: they are tried by themselves */
      if (change.text === undefined && !change.things) {
        keep()
        pump()
        return 'done'
      }
    }
    if (step === 'remove') stay(found.why)
    else if (step === 'restore') cannotComeBack(found.why)
    else if (step === 'create' && isMadeAgain && found.why === 'deleted') lose()
    else refuse(step, found.why)
    return 'refused'
  }

  function refuse(step: Step, why: Why) {
    stopped = true
    if (!quiet) failure = { kind: 'refused', why }
    /* given up: there is nothing left to want */
    else if (step === 'change') {
      Object.assign(want, { text: has.text, picked: has.picked, things: has.things })
      dropStrokes(false)
    }
    keep()
    changed()
  }

  /** What the server does not have of the strokes is not wanted here any more. */
  function dropStrokes(isRefused: boolean) {
    if (sameStrokes()) return
    want.strokes = has.strokes
    events.strokesBack(has.strokes ?? 0, isRefused)
  }

  /** The server has no such comment to bring back. It may never have had it: then it is made again. */
  function cannotComeBack(why: Why) {
    if (why !== 'deleted' || !options.canMake?.()) return lose()
    isMadeAgain = true
    has.there = 'no'
    has.removed = 'no'
    keep()
    pump()
  }

  function lose() {
    want.gone = true
    has.there = 'no'
    keep()
    changed()
    events.lost()
  }

  /** The server did not delete it: a comment that is not there is deleted all the same. */
  function stay(why: Why): void {
    if (why === 'deleted') {
      has.there = 'no'
      has.removed = 'no'
      keep()
      return pump()
    }
    want.gone = false
    want.text = has.text
    want.picked = has.picked
    want.things = has.things
    want.done = true
    dropStrokes(false)
    has.removed = 'no'
    keep()
    changed()
    if (!quiet) events.stays(why)
  }

  /** The next try, now. What failed is still said until the answer. */
  function again() {
    stopped = false
    keep()
    pump()
  }

  /** Whatever waits leaves now. */
  function hurry() {
    clearTimeout(resting)
    held = false
    due = true
  }

  /** Whether there is something that the server does not have, or may not have. */
  function isUnsent(): boolean {
    if (want.gone) return has.there !== 'no' && has.removed !== 'yes'
    if (!isKept()) return has.there !== 'no'
    return has.there !== 'yes' || has.removed !== 'no' || !sameWords() || !sameThings() || !sameStrokes()
  }

  return {
    waits,
    send,
    isUnsent,
    state: (): QueueState => ({
      want: { ...want },
      has: { ...has },
      ...(failure?.kind === 'refused' ? { refused: failure.why } : {}),
    }),

    view: (): QueueView => ({
      id,
      text: want.text,
      picked: want.picked,
      saved:
        has.there === 'yes' &&
        has.removed === 'no' &&
        has.sure &&
        want.text.trim() === has.text.trim() &&
        sameThings() &&
        sameStrokes(),
      exists: has.there === 'yes' && has.removed === 'no',
      failure,
      gone: want.gone,
      givenUp: quiet,
    }),

    /** Each key. */
    write(text: string, picked?: readonly string[]) {
      want.text = text
      if (picked) want.picked = picked
      due = false
      clearTimeout(resting)
      resting = setTimeout(() => {
        due = true
        keep()
        pump()
      }, REST_MS)
      /* shorter words may be taken */
      if (failure?.kind === 'refused' && failure.why === 'long' && !isTooLong()) {
        failure = null
        stopped = false
      }
      changed()
    },

    /** All it is on, from now on. `from` is what it was on: the server has that, unless
     *  something waits. It leaves at once, or with the first word of a click. */
    put(things: Things, from: Things) {
      if (sameThings()) has.things = from
      want.things = things
      keep()
      pump()
    },

    /** All it is on while the server does not have it; undefined once it has. */
    things: (): Things | undefined => (sameThings() && has.there === 'yes' ? undefined : want.things),

    /** A sketch has this many strokes now. Each is saved as it comes, so nothing holds it. */
    draw(strokes: number) {
      want.strokes = strokes
      held = false
      keep()
      pump()
    },

    /** Whether the server has fewer strokes than its author drew. */
    lacksStrokes: () => !sameStrokes() && has.there !== 'no',

    /** No other stroke joins: the drawing may leave. */
    release() {
      held = false
      pump()
    },

    /** What is typed leaves now, not finished yet. */
    flush() {
      hurry()
      keep()
      pump()
    },

    /** The window closed: the words are finished. */
    finish() {
      want.done = true
      hurry()
      keep()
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
      stopped = false
      failure = null
      hurry()
      keep()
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
      want.things = has.things
      want.done = true
      if (has.there === 'yes') dropStrokes(false)
      want.gone = has.there !== 'yes'
      failure = null
      quiet = true
      hurry()
      again()
    },

    /** Try again, by hand. */
    retry() {
      hurry()
      again()
    },

    /** Let go of it: no request leaves any more, and no answer counts. */
    dispose() {
      over = true
      clearTimeout(resting)
    },

    /** The page closes: what is not there leaves now, without waiting its turn. */
    farewell() {
      if (over || held || quiet || failure?.kind === 'refused') return
      const words: Words = {
        text: want.text.trim(),
        ...(want.picked ? { picked: want.picked } : {}),
        ...(want.things ? { things: want.things } : {}),
      }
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
        const { strokes } = changes()
        const later: Change = { ...words, ...(strokes === undefined ? {} : { strokes }) }
        if (out === 'create' && (later.text || later.things || later.strokes)) leave(port.change(id, later, true, true))
        return
      }
      if (!sameWords() || !sameThings() || !sameStrokes()) leave(port.change(id, changes(), true, true))
      else if (!has.done) leave(port.change(id, undefined, true, true))
    },
  }
}
