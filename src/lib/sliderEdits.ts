import { isSameValue } from '../../shared/sliders'
import { api } from './api'
import { closeSliderStep, recordSliders, sliderMoveEnded, trackSave } from './history'
import {
  canLeave,
  holdSlider,
  pendingValue,
  saveSliders,
  sendLeavingSliders,
  showValue,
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

function valueNow({ frameId, variable }: SliderTarget): (SliderValue & { name: string }) | undefined {
  const frame = useStore.getState().canvas?.frames.find((one) => one.id === frameId)
  const slider = frame && sliderIn(frame.html, variable)
  const pending = pendingValue(frameId, variable)
  if (pending) return { name: slider?.name ?? variable, ...pending }
  return slider && { name: slider.name, text: slider.text, setBy: slider.setBy }
}

const gestureOf = (targets: readonly SliderTarget[]) =>
  targets
    .map(({ frameId, variable }) => sliderKey(frameId, variable))
    .sort()
    .join('\n')

/** Show these values. Nothing is saved and nothing is sent. */
export function showSliders(pulls: readonly SliderPull[]) {
  closeSliderStep(gestureOf(pulls))
  for (const { frameId, variable, text } of pulls) {
    const key = sliderKey(frameId, variable)
    const now = pulled.has(key) ? undefined : valueNow({ frameId, variable })
    if (now) pulled.set(key, now)
    holdSlider(frameId, variable, true)
    showValue(frameId, variable, text)
  }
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

/** A browser refuses such a request over 64 KB. Then the value is saved as always, and the browser
 *  asks before it closes the page. */
export function holdPageForSliders(event: BeforeUnloadEvent) {
  if (!waiting || waiting.pulls.every(({ frameId }) => canLeave(frameId))) return
  keepSlidersNow()
  event.preventDefault()
}

/** Let go of them: each frame shows what is saved, or what is on its way there. */
export function giveSlidersBack(targets: readonly SliderTarget[]) {
  if (waiting && gestureOf(waiting.pulls) === gestureOf(targets)) takeWaiting()
  for (const { frameId, variable } of targets) {
    pulled.delete(sliderKey(frameId, variable))
    holdSlider(frameId, variable, false)
    showValue(frameId, variable, pendingValue(frameId, variable)?.text ?? null)
  }
}

/** Keep these values, set by the account `by`: one save for each frame, and one step of ⌘Z for all.
 *  A frame that has the value already is not written. Resolves once each is saved or given up. */
export async function keepSliders(pulls: readonly SliderPull[], by: string): Promise<void> {
  const loading = loadHtml(pulls)
  if (loading) {
    trackSave(loading)
    await loading
  }
  noteChange(pulls)
  const kept = pulls.flatMap((pull) => {
    const now = valueNow(pull)
    const before = pulled.get(sliderKey(pull.frameId, pull.variable)) ?? now
    if (now && holdsAlready(pull, now)) {
      giveSlidersBack([pull])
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
      },
    ]
  })
  if (!kept.length) return
  const { entry, moves } = recordSliders(kept, gestureOf(pulls))
  const saves = saveSliders(kept.map(({ before: _before, after, ...write }) => ({ ...write, value: after })))
  trackSave(saves.settled)
  await Promise.all(saves.ends.map(async (end, at) => sliderMoveEnded(entry, moves[at]!, kept[at]!.after, await end)))
}

function holdsAlready({ frameId, variable, text }: SliderPull, now: SliderValue): boolean {
  const frame = useStore.getState().canvas?.frames.find((one) => one.id === frameId)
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
