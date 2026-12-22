/**
 * Which runs have a card above the bar, and for how long (the rules of
 * docs/design/abyss.md, the agent's cards). A run that is open has one. One
 * that settles while this page watches keeps it: a failure until someone
 * dismisses it, a finished or a stopped run for a moment. What had settled
 * before the page opened never comes back as a card.
 */
import { isOpen, type Run, type RunState } from '../../shared/runs'
import { runsWaiting } from './runs'

/** Cards shown before "n more". */
export const CARDS_SHOWN = 2
/** How long a finished or stopped run keeps its card. */
export const CARD_STAYS_MS = 8_000
/** The fade it leaves with (--dur-base). */
export const CARD_LEAVES_MS = 200

export interface RunCard {
  run: Run
  leaving: boolean
}

interface Settled {
  run: Run
  /** what is left of its time while the clock is held */
  left: number
  since?: number
  timer?: ReturnType<typeof setTimeout>
  leaving: boolean
}

const goesAlone = (state: RunState) => state === 'done' || state === 'stopped'

/** The most pressing first: what waits on a person (questions, the oldest
 *  first, then the newest reviews), what works, what waits in line, then what
 *  ended. */
function inOrder(open: readonly Run[], settled: readonly Settled[]): RunCard[] {
  const under = (state: RunState) => open.filter((run) => run.state === state).sort((a, b) => a.createdAt - b.createdAt)
  const ended = [...settled].sort(
    (a, b) =>
      Number(goesAlone(a.run.state)) - Number(goesAlone(b.run.state)) || (b.run.endedAt ?? 0) - (a.run.endedAt ?? 0),
  )
  return [
    ...[...runsWaiting(open), ...under('running'), ...under('queued')].map((run) => ({ run, leaving: false })),
    ...ended.map(({ run, leaving }) => ({ run, leaving })),
  ]
}

export class RunCards {
  private readonly open = new Map<string, Run>()
  private readonly settled = new Map<string, Settled>()
  private readonly listeners = new Set<() => void>()
  private cards: readonly RunCard[] = []
  /** why the time stands still: a pointer or the focus on the stack, a page
   *  nobody looks at */
  private readonly held = new Set<string>()

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }

  getSnapshot = () => this.cards

  /** Rows as they are now. `all`: a run missing from them is no longer open. */
  hear(runs: readonly Run[], { all = false } = {}) {
    let changed = false
    if (all) {
      const ids = new Set(runs.map((run) => run.id))
      for (const id of this.open.keys()) if (!ids.has(id)) changed = this.open.delete(id) || changed
    }
    for (const run of runs) changed = this.place(run) || changed
    if (changed) this.publish()
  }

  dismiss(runId: string) {
    clearTimeout(this.settled.get(runId)?.timer)
    if (this.settled.delete(runId)) this.publish()
  }

  /** Stop or restart the clock of the cards that go on their own. */
  hold(why: string, on: boolean) {
    const stood = this.held.size > 0
    if (on) this.held.add(why)
    else this.held.delete(why)
    const stands = this.held.size > 0
    if (stood === stands) return
    for (const card of this.settled.values()) {
      if (stands) this.pause(card)
      else this.run(card)
    }
  }

  stop() {
    for (const card of this.settled.values()) this.pause(card)
    this.listeners.clear()
  }

  private place(run: Run): boolean {
    if (isOpen(run.state)) {
      clearTimeout(this.settled.get(run.id)?.timer)
      const back = this.settled.delete(run.id)
      if (this.open.get(run.id) === run) return back
      this.open.set(run.id, run)
      return true
    }
    if (this.open.delete(run.id)) {
      const card: Settled = { run, left: CARD_STAYS_MS, leaving: false }
      this.settled.set(run.id, card)
      if (!this.held.size) this.run(card)
      return true
    }
    /* its cost or its outcome, written after it ended */
    const card = this.settled.get(run.id)
    if (!card || card.run === run) return false
    card.run = run
    return true
  }

  private run(card: Settled) {
    if (!goesAlone(card.run.state) || card.leaving || card.timer) return
    card.since = Date.now()
    card.timer = setTimeout(() => {
      card.leaving = true
      card.timer = setTimeout(() => this.dismiss(card.run.id), CARD_LEAVES_MS)
      this.publish()
    }, card.left)
  }

  private pause(card: Settled) {
    if (card.leaving || !card.timer) return
    clearTimeout(card.timer)
    card.timer = undefined
    card.left = Math.max(0, card.left - (Date.now() - (card.since ?? Date.now())))
  }

  private publish() {
    this.cards = inOrder([...this.open.values()], [...this.settled.values()])
    for (const listener of this.listeners) listener()
  }
}
