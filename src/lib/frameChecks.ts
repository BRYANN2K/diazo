/**
 * Client trigger for the frame checks (shared/frameChecks.ts). The checks lay
 * the frame out at three widths and press Tab through it, which the live
 * iframe on the canvas cannot do without disturbing the person using it, so
 * they run in the server's renderer: once a frame's document settles, ask the
 * server to check it. The server skips unchanged html and shares a pass in
 * flight, then relays the result to the room as `frame:checks`.
 *
 * The trial of the sliders (shared/sliderTrial.ts) is asked for with them, for
 * the one frame whose rows show, and arrives in a second `frame:checks`.
 */
import type { Frame } from '../../shared/types'
import { FRAME_CHECKS_VERSION, htmlFingerprint } from '../../shared/frameChecks'
import {
  breakKind,
  isTrialOf,
  triedFingerprint,
  type BreakKind,
  type SliderBreak,
  type SliderLimits,
} from '../../shared/sliderTrial'
import { readSliders } from '../../shared/sliders'
import { api, ApiError } from './api'
import type { Translate } from './i18n'
import { useStore } from './store'

/* longer than the lint's wait: a pass costs three layouts and a keyboard
   walk in the shared renderer, so only a document that stays put earns one */
const CHECKS_DEBOUNCE_MS = 4000

const timers = new Map<string, number>()
/* the server said it has no renderer: stop asking until the page reloads */
let rendererMissing = false

/* the frame whose sliders show, and the document they were asked for: once,
   since each answer is a new frame, which schedules the next look */
let tuned: { frameId: string; asked: string | null } | null = null

const trialKey = (frame: Frame) =>
  `${triedFingerprint(frame.html)} ${Math.round(frame.width)}x${Math.round(frame.height)}`

function wantsTrial(frame: Frame): boolean {
  return (
    tuned?.frameId === frame.id &&
    tuned.asked !== trialKey(frame) &&
    !isTrialOf(frame.checks?.sliders, frame) &&
    readSliders(frame.html).sliders.some(({ kind }) => kind === 'number')
  )
}

/** The rows of a frame show: its sliders are tried from now on, at once when nothing else has to be
 *  checked. Gives what to call when they go. */
export function watchSliderTrial(frameId: string): () => void {
  const watch = { frameId, asked: null }
  tuned = watch
  const frame = useStore.getState().canvas?.frames.find((f) => f.id === frameId)
  if (frame && !rendererMissing && !frame.demo && !timers.has(frame.id) && wantsTrial(frame)) {
    if (checksAreCurrent(frame)) void runFrameChecks(frame.id, frame.html, false)
    else scheduleFrameChecks(frame)
  }
  return () => {
    if (tuned === watch) tuned = null
  }
}

/** Whether the frame's stored checks describe its current html. */
export function checksAreCurrent(frame: Frame): boolean {
  const checks = frame.checks
  return !!checks && checks.version === FRAME_CHECKS_VERSION && checks.htmlHash === htmlFingerprint(frame.html)
}

export function scheduleFrameChecks(frame: Frame) {
  if (rendererMissing || !frame.html || frame.demo) return
  const html = frame.html
  const timer = timers.get(frame.id)
  if (timer !== undefined) window.clearTimeout(timer)
  timers.set(
    frame.id,
    window.setTimeout(() => {
      timers.delete(frame.id)
      void runFrameChecks(frame.id, html, false)
    }, CHECKS_DEBOUNCE_MS),
  )
}

/** Run the checks now (the Inspector's button), even on unchanged html. */
export function runFrameChecksNow(frameId: string): Promise<boolean> {
  const frame = useStore.getState().canvas?.frames.find((f) => f.id === frameId)
  if (!frame) return Promise.resolve(false)
  return runFrameChecks(frameId, frame.html, true)
}

async function runFrameChecks(frameId: string, html: string, force: boolean): Promise<boolean> {
  const current = useStore.getState().canvas?.frames.find((f) => f.id === frameId)
  /* the document moved on while we waited — a newer schedule owns it now */
  if (!current || current.html !== html) return false
  const sliders = wantsTrial(current) || (force && tuned?.frameId === frameId)
  if (!force && !sliders && checksAreCurrent(current)) return true
  if (sliders && tuned) tuned.asked = trialKey(current)
  try {
    const { checks } = await api.runFrameChecks(frameId, { force, sliders })
    const after = useStore.getState().canvas?.frames.find((f) => f.id === frameId)
    if (after && checks.htmlHash === htmlFingerprint(after.html))
      useStore.getState().patchFrameLocal(frameId, { checks })
    return true
  } catch (error) {
    if (error instanceof ApiError && error.status === 503) rendererMissing = true
    else console.error('frame checks failed', error)
    return false
  }
}

const BREAK_WORDS: Record<
  BreakKind,
  'checks.breakWide' | 'checks.breakCutOnPhone' | 'checks.breakCut' | 'checks.breakPastEdge' | 'checks.breakCovered'
> = {
  wide: 'checks.breakWide',
  cutOnPhone: 'checks.breakCutOnPhone',
  cut: 'checks.breakCut',
  pastEdge: 'checks.breakPastEdge',
  covered: 'checks.breakCovered',
}

/** "Past 72, the title is cut on a phone.": `value` is the last one that holds, as its row writes it. */
export function breakSentence(t: Translate, side: keyof SliderLimits, broken: SliderBreak, value: string): string {
  const thing = broken.title
    ? t('checks.breakTitle')
    : broken.label
      ? t('checks.breakNamed', { label: broken.label })
      : t('checks.breakSomething')
  const what = t(BREAK_WORDS[breakKind(broken)], { thing })
  return t(side === 'past' ? 'checks.breakPast' : 'checks.breakUnder', { value, what })
}
