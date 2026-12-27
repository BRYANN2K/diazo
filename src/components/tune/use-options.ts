import { useLayoutEffect, useRef } from 'react'
import { isSameValue, textFor, type OptionSlider } from '../../../shared/sliders'
import type { SliderRowProps } from './SliderRow'

const STEP: Record<string, 1 | -1> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }

/** One of a few options, as radio buttons are: a click chooses, and so does each arrow, round and round. The
 *  value of the arrows is kept once, a moment after the last one. */
export function useOptions(props: SliderRowProps<OptionSlider>) {
  const { slider, text, off, onKeep, onKeepSoon, onLeave, onGiveBack } = props
  const { options } = slider
  const group = useRef<HTMLDivElement>(null)
  const texts = options.map((option) => textFor(slider, option)!)
  const chosen = text === null ? -1 : texts.findIndex((one) => isSameValue(slider, one, text))

  /* the focus goes with the choice, also when Esc or ⌘Z takes it back */
  useLayoutEffect(() => {
    const el = group.current
    if (el?.contains(document.activeElement)) el.querySelector<HTMLElement>('[aria-checked="true"]')?.focus()
  }, [chosen])

  function choose(at: number) {
    if (off !== null || at === chosen) return
    /* an arrow that waits is kept before it */
    onLeave()
    onKeep(texts[at]!)
  }
  function onKey(key: string) {
    const step = STEP[key]
    const last = options.length - 1
    if (key === 'Escape') onGiveBack()
    else if (step || key === 'Home' || key === 'End') {
      const from = chosen < 0 && step === -1 ? 0 : chosen
      const next = step ? (from + step + options.length) % options.length : key === 'Home' ? 0 : last
      if (next !== chosen) onKeepSoon(texts[next]!)
    }
  }
  /** What a screen reader hears of the option at this place, beside its name. */
  const place = (at: number) => ({ 'aria-posinset': at + 1, 'aria-setsize': options.length })
  return { group, chosen, choose, onKey, place }
}
