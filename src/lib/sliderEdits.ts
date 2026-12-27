import { isSameValue } from '../../shared/sliders'
import type { Frame } from '../../shared/types'
import { api } from './api'
import { closeSliderStep, recordSliders, sliderMoveEnded, trackSave } from './history'
import { handGivesBack, handKeeps, handShows } from './myHand'
import {
  canLeave,
  holdSlider,
  isSavingSeveral,
  pendingValue,
  restOf,
  saveSliders,
  sendLeavingSliders,
  showValues,
  sliderIn,
  sliderKey,
  type SliderValue,
} from './sliderSaves'
import { sliderChanged } from './sliderHand'
import { useStore } from './store'

export { useShownSliders } from './sliderSaves'

/**
 * Pulling a slider, for whoever has something to pull: a row, the thing itself
 * on the canvas, several frames at once. Show each value while the hand moves,
 * then keep the last one or give the saved one back. One call is one gesture,
 * for one frame or for many.
 *
 * Of many, a frame that somebody deletes or locks, or that an agent draws, before
 * the hand lets go is left as it is.
 */

export interface SliderTarget {
  frameId: string
  /** the custom property, with its two hyphens */
  variable: string
}
export interface SliderPull extends SliderTarget {
  /** the text of the variable: from `textFor`, or an old one such as `data-left` as it is written */
  text: string
  /** the slider's name, for the notice when it has left the frame meanwhile */
  name?: string
}

/** The value each slider had before the hand took it, for ⌘Z. */
const pulled = new Map<string, SliderValue & { name: string }>()

const openFrame = (frameId: string) => useStore.getState().canvas?.frames.find((one) => one.id === frameId)

function valueNow({ frameId, variable }: SliderTarget): (SliderValue & { name: string }) | undefined {
  const frame = openFrame(frameId)
  const slider = frame && sliderIn(frame.html, variable)
  const pending = pendingValue(frameId, variable)
  if (pending) return { name: slider?.name ?? variable, ...pending }
  if (!slider) return undefined
  const { name, text, setBy } = slider
  const rest = restOf(slider)
  return { name, text, setBy, ...(rest && { rest }) }
}

const gestureOf = (targets: readonly SliderTarget[]) =>
  targets
    .map(({ frameId, variable }) => sliderKey(frameId, variable))
    .sort()
    .join('\n')

/** Show these values, here and on the screens of the others. Nothing is saved. */
export function showSliders(pulls: readonly SliderPull[]) {
  closeSliderStep(gestureOf(pulls))
  for (const { frameId, variable } of pulls) {
    const key = sliderKey(frameId, variable)
    const now = pulled.has(key) ? undefined : valueNow({ frameId, variable })
    if (now) pulled.set(key, now)
    holdSlider(frameId, variable, true)
  }
  handShows(pulls)
  showValues(pulls, pulls.length === 1)
}

/* ---- a value that is kept a moment later ---- */

/** How long after the last key the value of a held arrow is kept. */
const KEEP_AFTER_MS = 500

let waiting: { pulls: readonly SliderPull[]; by: string; timer: ReturnType<typeof setTimeout> } | null = null

function takeWaiting() {
  const taken = waiting
  if (taken) clearTimeout(taken.timer)
  waiting = null
  return taken
}

/** Show these values, and keep the last of them once: half a second after the last call, or
 *  before that with `keepSlidersNow`. For the arrows of a keyboard. */
export function keepSlidersSoon(pulls: readonly SliderPull[], by: string) {
  if (waiting && gestureOf(waiting.pulls) !== gestureOf(pulls)) keepSlidersNow()
  takeWaiting()
  showSliders(pulls)
  waiting = { pulls, by, timer: setTimeout(keepSlidersNow, KEEP_AFTER_MS) }
}

/** Keep what waits, if anything does: its row is left or goes away, or ⌘Z is pressed. */
export function keepSlidersNow() {
  const taken = takeWaiting()
  if (taken) void keepSliders(taken.pulls, taken.by)
}

/** The page closes on a value that waits: there is no time to ask the frame and the server first, so
 *  it leaves in one request that outlives the page. */
export function sendWaitingSliders() {
  const taken = takeWaiting()
  if (!taken) return
  noteChange(taken.pulls)
  sendLeavingSliders(taken.pulls, taken.by)
  giveSlidersBack(taken.pulls)
}

/** A browser refuses such requests over 64 KB in all. Then the value is saved as always, and the browser
 *  asks before it closes the page. It also does while a value is still on its way to one of several frames. */
export function holdPageForSliders(event: BeforeUnloadEvent) {
  const canGo = !waiting || canLeave(waiting.pulls.map((pull) => pull.frameId))
  if (canGo && !isSavingSeveral()) return
  keepSlidersNow()
  event.preventDefault()
}

/** Let go of them: each frame shows what is saved, or what is on its way there. */
export function giveSlidersBack(targets: readonly SliderTarget[]) {
  if (waiting && gestureOf(waiting.pulls) === gestureOf(targets)) takeWaiting()
  for (const { frameId, variable } of targets) {
    pulled.delete(sliderKey(frameId, variable))
    holdSlider(frameId, variable, false)
  }
  handGivesBack(targets)
  showValues(
    targets.map(({ frameId, variable }) => ({
      frameId,
      variable,
      text: pendingValue(frameId, variable)?.text ?? null,
    })),
  )
}

/** Whether a frame that is pulled with others may still be written. */
function isFree({ frameId }: SliderTarget): boolean {
  const frame = openFrame(frameId)
  return !!frame && !frame.locked && !(frameId in useStore.getState().streams)
}

/** Those one sees first. */
function inViewFirst(pulls: readonly SliderPull[]): SliderPull[] {
  const { x, y, zoom } = useStore.getState().viewport
  const isInView = (frame: Frame | undefined) =>
    !!frame &&
    !frame.hidden &&
    frame.x * zoom + x < window.innerWidth &&
    (frame.x + frame.width) * zoom + x > 0 &&
    frame.y * zoom + y < window.innerHeight &&
    (frame.y + frame.height) * zoom + y > 0
  const seen = new Set(pulls.filter((pull) => isInView(openFrame(pull.frameId))))
  return [...seen, ...pulls.filter((pull) => !seen.has(pull))]
}

/** Keep these values, set by the account `by`: one save for each frame, and one step of ⌘Z for all.
 *  A frame that has the value already is not written. Resolves once each is saved or given up. */
export async function keepSliders(asked: readonly SliderPull[], by: string): Promise<void> {
  const isSeveral = asked.length > 1
  const pulls = isSeveral ? inViewFirst(asked.filter(isFree)) : asked
  if (isSeveral) giveSlidersBack(asked.filter((pull) => !isFree(pull)))
  const isOver = handKeeps(pulls)
  try {
    await keep(pulls, by, { gesture: gestureOf(asked), isSeveral, isOver })
  } finally {
    isOver(pulls)
  }
}

interface Keeping {
  gesture: string
  isSeveral: boolean
  /** the saves of these are over, for the others who still see them in this hand */
  isOver: (pulls: readonly SliderTarget[]) => void
}

async function keep(pulls: readonly SliderPull[], by: string, { gesture, isSeveral, isOver }: Keeping): Promise<void> {
  const loading = loadHtml(pulls)
  if (loading) {
    trackSave(loading)
    await loading
  }
  noteChange(pulls)
  const same: SliderPull[] = []
  const kept = pulls.flatMap((pull) => {
    const now = valueNow(pull)
    const before = pulled.get(sliderKey(pull.frameId, pull.variable)) ?? now
    if (now && holdsAlready(pull, now)) {
      same.push(pull)
      return []
    }
    pulled.delete(sliderKey(pull.frameId, pull.variable))
    holdSlider(pull.frameId, pull.variable, false)
    const { name, ...value } = before ?? { name: pull.name ?? pull.variable, text: pull.text, setBy: null }
    return [
      {
        frameId: pull.frameId,
        variable: pull.variable,
        name,
        by,
        before: value,
        after: { text: pull.text, setBy: by },
        ...(isSeveral && { frameName: openFrame(pull.frameId)?.name ?? '' }),
      },
    ]
  })
  giveSlidersBack(same)
  isOver(same)
  if (!kept.length) return
  const { entry, moves } = recordSliders(kept, gesture)
  const saves = saveSliders(kept.map(({ before: _before, after, ...write }) => ({ ...write, value: after })))
  trackSave(saves.settled)
  await Promise.all(
    saves.ends.map(async (end, at) => {
      sliderMoveEnded(entry, moves[at]!, kept[at]!.after, await end)
      isOver([kept[at]!])
    }),
  )
}

function holdsAlready({ frameId, variable, text }: SliderPull, now: SliderValue): boolean {
  const frame = openFrame(frameId)
  const slider = frame && sliderIn(frame.html, variable)
  return slider ? isSameValue(slider, now.text, text) : now.text === text
}

/** Every value that a person changes comes by here: pulled, typed, chosen, set with a key or given back
 *  to the agent. One that is there already is no change, and neither is one whose slider is gone. */
function noteChange(pulls: readonly SliderPull[]) {
  const isChange = (pull: SliderPull) => {
    const now = valueNow(pull)
    return !!now && !holdsAlready(pull, now)
  }
  if (pulls.some(isChange)) sliderChanged()
}

/** A frame that is not loaded yet has no value to go back to: its HTML comes first. */
function loadHtml(pulls: readonly SliderPull[]): Promise<unknown> | null {
  const wanted = new Set(pulls.map((pull) => pull.frameId))
  const deferred = useStore.getState().canvas?.frames.filter((frame) => frame.htmlDeferred && wanted.has(frame.id))
  if (!deferred?.length) return null
  return Promise.all(deferred.map((frame) => api.frame(frame.id)))
    .then((frames) => useStore.getState().mergeFrameHtml(frames))
    .catch(console.error)
}
