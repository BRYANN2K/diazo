import type { CommentQueue } from './commentQueue'

/**
 * The one place that sends comments, for the whole app. New comments leave one at a time,
 * in the order they were made; new words and bins leave at once, each after its own comment.
 * Without an answer everything waits, and the line tries again: soon, then every twenty
 * seconds, and at once on `kick`, when there is a sign that the server is back.
 */

/** From a request without an answer to the next try. */
export const RETRY_MS = [1_000, 3_000, 8_000, 20_000]
/** So many tries of the first in the line, and the ones behind it may pass. */
const PATIENCE = 3

export interface Member {
  key: string
  order: number
  queue: Pick<CommentQueue, 'waits' | 'send'>
}

export interface LineOptions {
  members: () => readonly Member[]
  /** settles when no comment made before this one waits in another tab, or after a while.
   *  Nothing when there is none: a request leaves before a page that closes is gone */
  turn: (order: number) => Promise<void> | undefined
}

export function commentLine({ members, turn }: LineOptions) {
  const misses = new Map<string, number>()
  let tries = 0
  let retrying: ReturnType<typeof setTimeout> | undefined
  let isMaking = false
  /* the last request had no answer */
  let isDown = false

  const inOrder = () => [...members()].sort((a, b) => a.order - b.order)

  function later() {
    if (retrying !== undefined) return
    retrying = setTimeout(
      () => {
        retrying = undefined
        run()
      },
      RETRY_MS[Math.min(tries, RETRY_MS.length - 1)]!,
    )
    tries += 1
  }

  /** Whether the server answered. */
  async function sendOne({ key, queue }: Member): Promise<boolean> {
    if ((await queue.send()) === 'silent') {
      misses.set(key, (misses.get(key) ?? 0) + 1)
      isDown = true
      later()
      return false
    }
    misses.delete(key)
    tries = 0
    /* it answers again: whatever waited leaves too */
    if (isDown) {
      isDown = false
      run()
    }
    return true
  }

  async function makeAll() {
    if (isMaking) return
    isMaking = true
    const passed = new Set<string>()
    try {
      for (;;) {
        const first = inOrder().find((one) => !passed.has(one.key) && one.queue.waits() === 'create')
        if (!first) return
        const wait = turn(first.order)
        if (wait) await wait
        /* it may have been deleted, or taken by another tab, meanwhile */
        if (first.queue.waits() !== 'create' || (await sendOne(first))) continue
        /* one that never passes does not hold the others, but two in a row are the network */
        if (passed.size || (misses.get(first.key) ?? 0) < PATIENCE) return
        passed.add(first.key)
      }
    } finally {
      isMaking = false
    }
  }

  function run() {
    for (const member of inOrder()) {
      const step = member.queue.waits()
      if (step && step !== 'create') void sendOne(member)
    }
    void makeAll()
  }

  return {
    /** The last request had no answer, so nothing leaves before the next try. */
    isDown: () => isDown,
    /** Something waits. While the server does not answer, it waits with the others. */
    ready() {
      if (!isDown) run()
    },
    /** Try now. */
    kick() {
      clearTimeout(retrying)
      retrying = undefined
      tries = 0
      run()
    },
    stop() {
      clearTimeout(retrying)
      retrying = undefined
      tries = 0
      isDown = false
      misses.clear()
    },
  }
}
