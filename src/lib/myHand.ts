import { MAX_PULL_FRAMES, MAX_PULLS, type PulledSlider } from '../../shared/sliderPull'
import { sliderKey } from './sliderSaves'
import { useStore } from './store'
import { throttle } from './throttle'
import { sendWs } from './ws'

/**
 * What the others see of this hand on the sliders: the values under it, and those
 * it has let go of until their save is over. Only the door (`sliderEdits.ts`)
 * calls this. Each message says all of it, so the last one is always enough.
 */

/** Ten messages a second at most while the hand moves. */
const SAY_EVERY_MS = 100
/** A hand that holds still says so this often, or the others would take it for a lost one (`HAND_LOST_MS`). */
export const HAND_STILL_MS = 2_000

type Pull = Pick<PulledSlider, 'frameId' | 'variable' | 'text'>

const held = new Map<string, Pull>()
const kept = new Map<string, Pull>()
/** the room thinks that this tab has a hand on something */
let isTold = false
let isBehind = false
let still: ReturnType<typeof setTimeout> | undefined

const keyOf = ({ frameId, variable }: Pick<Pull, 'frameId' | 'variable'>) => sliderKey(frameId, variable)

/** As much of it as one message takes, what is under the hand first. */
function wholeHand(): PulledSlider[] {
  const all: PulledSlider[] = [...held.values()].map(({ frameId, variable, text }) => ({ frameId, variable, text }))
  for (const [key, { frameId, variable, text }] of kept)
    if (!held.has(key)) all.push({ frameId, variable, text, kept: true })
  const frames = new Set([...new Set(all.map((pull) => pull.frameId))].slice(0, MAX_PULL_FRAMES))
  return all.filter((pull) => frames.has(pull.frameId)).slice(0, MAX_PULLS)
}

function say() {
  isBehind = false
  clearTimeout(still)
  const pulls = wholeHand()
  if (!pulls.length && !isTold) return
  isTold = pulls.length > 0
  sendWs({ type: 'slider:pull', pulls })
  if (isTold) still = setTimeout(say, HAND_STILL_MS)
}

/* it reads the hand as it is when it fires, so a late one never brings back a value that was let go */
const saySoon = throttle(() => isBehind && say(), SAY_EVERY_MS)

/** These values are under the hand. */
export function handShows(pulls: readonly Pull[]) {
  for (const pull of pulls) held.set(keyOf(pull), pull)
  isBehind = true
  saySoon()
}

/** The hand has let go of these, and they are not kept. */
export function handGivesBack(targets: readonly Pick<Pull, 'frameId' | 'variable'>[]) {
  const gone = targets.filter((target) => held.delete(keyOf(target)))
  if (gone.length) say()
}

/** The hand has let go of these, and they are being saved. What it returns says that the saves are over. */
export function handKeeps(pulls: readonly Pull[]): () => void {
  for (const pull of pulls) {
    held.delete(keyOf(pull))
    kept.set(keyOf(pull), pull)
  }
  say()
  return () => {
    /* a newer value of the same slider may be on its way by now */
    const over = pulls.filter((pull) => kept.get(keyOf(pull)) === pull && kept.delete(keyOf(pull)))
    if (over.length) say()
  }
}

/* the room of a canvas one leaves drops the hand with the connection */
useStore.subscribe((now, prev) => {
  if (now.canvas?.id === prev.canvas?.id) return
  held.clear()
  kept.clear()
  clearTimeout(still)
  isTold = isBehind = false
})
