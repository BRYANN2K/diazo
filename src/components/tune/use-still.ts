import { useState } from 'react'
import type { Slider } from '../../../shared/sliders'

/** While `isHeld`, what it was when the hand began: nothing comes or goes near the row that one pulls. */
export function useStill<T>(value: T, isHeld: boolean): T {
  const [taken, setTaken] = useState<{ value: T } | null>(null)
  if (isHeld !== (taken !== null)) setTaken(isHeld ? { value } : null)
  return isHeld && taken ? taken.value : value
}

/** The same for the rows of a frame. One that is gone goes, the others have their values of now, and a new one
 *  waits for the end of the pull. */
export function useStillRows(sliders: readonly Slider[], isHeld: boolean): readonly Slider[] {
  const still = useStill(sliders, isHeld)
  if (still === sliders) return sliders
  const had = new Set(still.map(({ variable }) => variable))
  return sliders.filter(({ variable }) => had.has(variable))
}
