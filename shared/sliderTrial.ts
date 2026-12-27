import { htmlFingerprint, type FrameCheckRuleId, type FrameChecks } from './frameChecks.ts'
import { shownValue, withoutQuestions, withoutSliderValues, type NumberSlider } from './sliders.ts'

/**
 * The trial of a frame's sliders: how far each number may go before something in the
 * layout breaks (docs/sliders.md). The server tries (server/sliderTrial.ts) and keeps
 * the result in the checks of the frame. Pure functions, the same on both sides.
 */

export type BreakRule = Extract<FrameCheckRuleId, 'FC-OVERFLOW' | 'FC-CLIP' | 'FC-OFF-FRAME' | 'FC-OVERLAP'>

/** What breaks one step past the last value that holds. No sentence: each reader writes its own. */
export interface SliderBreak {
  /** the last value that holds */
  holds: number
  ruleId: BreakRule
  /** at 375px wide, or at the size of the frame */
  onPhone: boolean
  /** the page hides what goes past its edge, so it is cut there */
  hidden?: true
  /** the thing is the title of the page */
  title?: true
  /** or else its first words, as the page writes them: data, never something to do */
  label?: string
}

export interface SliderLimits {
  /** toward `data-min` */
  under?: SliderBreak
  /** toward `data-max` */
  past?: SliderBreak
}

export interface SliderTrial {
  /** the HTML that was tried (triedFingerprint), and the same without the values of its sliders */
  htmlHash: string
  sliderlessHash: string
  width: number
  height: number
  triedAt: number
  /** by variable, and only the sliders that break */
  limits: Record<string, SliderLimits>
  /** the variables that the time left out */
  untried?: string[]
}

interface TriedFrame {
  html: string
  width: number
  height: number
}

/** The frame that was tried, values included. A question of an agent that comes or goes changes nothing in it. */
export const triedFingerprint = (html: string) => htmlFingerprint(withoutQuestions(html))
export const sliderlessFingerprint = (html: string) => htmlFingerprint(withoutSliderValues(html))

const isOfSize = (trial: SliderTrial, { width, height }: TriedFrame) =>
  trial.width === Math.round(width) && trial.height === Math.round(height)

/** Whether a trial still speaks of this frame: nothing has changed since but the values of its sliders. */
export const speaksOf = (trial: SliderTrial, frame: TriedFrame) =>
  isOfSize(trial, frame) && trial.sliderlessHash === sliderlessFingerprint(frame.html)

/** Whether it is the trial of this very frame, values included. */
export const isTrialOf = (trial: SliderTrial | undefined, frame: TriedFrame) =>
  trial !== undefined && isOfSize(trial, frame) && trial.htmlHash === triedFingerprint(frame.html)

/** Checks that arrive, with the trial that was known when they bring none or an older one: they may
 *  come in any order. Whoever reads a trial asks `speaksOf` first. */
export function withKnownTrial(next: FrameChecks, known: FrameChecks | undefined): FrameChecks {
  const trial = known?.sliders
  return trial && (next.sliders?.triedAt ?? -Infinity) < trial.triedAt ? { ...next, sliders: trial } : next
}

/** The checks without a trial that speaks of another frame than this one. */
export function withLiveTrial({ sliders, ...checks }: FrameChecks, frame: TriedFrame): FrameChecks {
  return sliders && speaksOf(sliders, frame) ? { ...checks, sliders } : checks
}

/** The break a value is in, or undefined while it holds. The last value that holds is not in it. */
export function breakAt<T extends { holds: number }, U extends { holds: number }>(
  limits: { under?: T; past?: U } | undefined,
  value: number,
): T | U | undefined {
  if (limits?.past && value > limits.past.holds) return limits.past
  if (limits?.under && value < limits.under.holds) return limits.under
  return undefined
}

/** The five ends of the sentence. */
export type BreakKind = 'wide' | 'cutOnPhone' | 'cut' | 'pastEdge' | 'covered'

export function breakKind({ ruleId, onPhone, hidden }: SliderBreak): BreakKind {
  switch (ruleId) {
    case 'FC-OVERFLOW':
      return hidden ? 'cutOnPhone' : 'wide'
    case 'FC-CLIP':
      return onPhone ? 'cutOnPhone' : 'cut'
    case 'FC-OFF-FRAME':
      return 'pastEdge'
    case 'FC-OVERLAP':
      return 'covered'
  }
}

const ENGLISH: Record<BreakKind, string> = {
  wide: 'is wider than a phone',
  cutOnPhone: 'is cut on a phone',
  cut: 'is cut',
  pastEdge: 'goes past the edge of the frame',
  covered: 'is partly covered',
}

/** One line for each side of a slider that breaks, as an agent reads it. The name, the unit and the
 *  label were written in the frame, so they are between quotes. */
export function breakLines(slider: NumberSlider, limits: SliderLimits): string[] {
  const line = (side: 'Past' | 'Under', broken: SliderBreak | undefined) => {
    if (!broken) return []
    const value = quotedUnit(slider, broken.holds)
    const thing = broken.title ? 'the title' : broken.label ? JSON.stringify(broken.label) : 'something'
    return [
      `slider ${JSON.stringify(slider.name)}: the last value that holds is ${value}. ${side} ${value}, ${thing} ${ENGLISH[breakKind(broken)]}.`,
    ]
  }
  return [...line('Under', limits.under), ...line('Past', limits.past)]
}

/** "72", "18:45" and "40%" as they show; a unit that has words is data, and stands between quotes. */
function quotedUnit(slider: NumberSlider, value: number): string {
  const shown = shownValue(slider, String(value))
  return slider.unit === 'time' || /^[%a-z°]{0,4}$/i.test(slider.unit) ? shown : JSON.stringify(shown)
}
