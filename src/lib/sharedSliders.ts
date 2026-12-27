import {
  isSameValue,
  shownValue,
  textFor,
  type NumberSlider,
  type OptionSlider,
  type Slider,
} from '../../shared/sliders'

/**
 * What several frames have in common: the sliders that one row can move in all of
 * them, and what that row shows when they do not agree. No browser and no store.
 */

export interface TunedFrame {
  id: string
  /** in the order of the frame */
  sliders: readonly Slider[]
  /** a locked frame is left alone */
  locked?: boolean
  /** and so is one that an agent draws, until it is done */
  drawn?: boolean
}

/** The slider of one of the frames, as that frame has it. */
export interface Member {
  frameId: string
  slider: Slider
}

export interface SharedSlider {
  /** its variable, its kind and its unit: one variable may make two rows */
  key: string
  /** what the row is made of: the name in the first frame, and the ends, the step or the options that all can have */
  slider: Slider
  /** in the order of the frames */
  members: readonly Member[]
}

export interface UnsharedSlider {
  key: string
  name: string
  /** only one frame has it, no value is between all their ends, or fewer than two options are in all of them */
  why: 'alone' | 'ends' | 'options'
}

export const shareKey = (slider: Slider) =>
  [slider.variable, slider.kind, ...(slider.kind === 'number' ? [slider.unit] : [])].join(' ')

/** The rows for these frames, which come in reading order, and why any other slider has none. A row has the
 *  place it has in the first frame that has it. A hidden frame is one like the others. */
export function sharedSliders(frames: readonly TunedFrame[]): { rows: SharedSlider[]; unshared: UnsharedSlider[] } {
  const groups = new Map<string, Member[]>()
  for (const { id, sliders, locked, drawn } of frames) {
    if (locked || drawn) continue
    for (const slider of sliders) {
      const key = shareKey(slider)
      groups.set(key, [...(groups.get(key) ?? []), { frameId: id, slider }])
    }
  }
  const rows: SharedSlider[] = []
  const unshared: UnsharedSlider[] = []
  for (const [key, members] of groups) {
    const slider = members.length < 2 ? 'alone' : commonSlider(members.map((member) => member.slider))
    if (typeof slider === 'string') unshared.push({ key, name: members[0]!.slider.name, why: slider })
    else rows.push({ key, slider, members })
  }
  return { rows, unshared }
}

function commonSlider(sliders: readonly Slider[]): Slider | 'ends' | 'options' {
  const first = sliders[0]!
  if (first.kind === 'number') return commonLine(first, sliders as readonly NumberSlider[])
  if (first.kind === 'colour' || first.kind === 'choice')
    return commonOptions(first as OptionSlider, sliders as readonly OptionSlider[])
  return first
}

/** The ends that all can reach, and the largest step. Ends that touch leave a line of one place, where a typed
 *  value, Home and End still bring them all. */
function commonLine(first: NumberSlider, sliders: readonly NumberSlider[]): NumberSlider | 'ends' {
  const min = Math.max(...sliders.map((slider) => slider.min))
  const max = Math.min(...sliders.map((slider) => slider.max))
  return min > max ? 'ends' : { ...first, min, max, step: Math.max(...sliders.map((slider) => slider.step)) }
}

function commonOptions(first: OptionSlider, sliders: readonly OptionSlider[]): OptionSlider | 'options' {
  const has = (slider: OptionSlider, text: string) =>
    slider.options.some((option) => isSameValue(slider, textFor(slider, option)!, text))
  const options = first.options.filter((option) => sliders.every((slider) => has(slider, textFor(first, option)!)))
  return options.length < 2 ? 'options' : { ...first, options }
}

export interface SharedValue {
  /** all of them have the same value */
  isSame: boolean
  /** the value the row stands on, the highest number, and the first frame that has it */
  text: string
  top: Member
  /** the lowest number */
  lowest: string
  /** where the hand starts: that value, or the end of the row that it has passed */
  from: string
  /** the value the agent left in all of them, once one of them has another */
  left: { text: string; by: string | null } | null
}

/** Where the row stands. `texts` are the values that show now, one for each of its frames. */
export function sharedValue({ slider, members }: SharedSlider, texts: readonly string[]): SharedValue {
  const isNumber = slider.kind === 'number'
  let top = 0
  let low = 0
  texts.forEach((text, at) => {
    if (!isNumber) return
    if (Number(text) > Number(texts[top])) top = at
    if (Number(text) < Number(texts[low])) low = at
  })
  const text = texts[top]!
  return {
    isSame: texts.every((other) => isSameValue(slider, other, text)),
    text,
    top: members[top]!,
    lowest: texts[low]!,
    from: isNumber ? withinEnds(slider, text) : text,
    left: leftInAll(slider, members, texts),
  }
}

function withinEnds({ min, max }: NumberSlider, text: string): string {
  if (Number(text) > max) return String(max)
  return Number(text) < min ? String(min) : text
}

function leftInAll(slider: Slider, members: readonly Member[], texts: readonly string[]): SharedValue['left'] {
  const { left, by } = members[0]!.slider
  if (left === null) return null
  const isLeft = members.every((one) => one.slider.left !== null && isSameValue(slider, one.slider.left, left))
  if (!isLeft || texts.every((text) => isSameValue(slider, text, left))) return null
  return { text: left, by: members.every((one) => one.slider.by === by) ? by : null }
}

/** The two values of "12 to 20px", as one reads them: the unit is said once, and an hour has none. */
export function rangeOf(slider: NumberSlider, lowest: string, highest: string): { low: string; high: string } {
  const isHour = slider.unit === 'time'
  return { low: shownValue(isHour ? slider : { ...slider, unit: '' }, lowest), high: shownValue(slider, highest) }
}
