import { create } from 'zustand'

/**
 * Which slider this hand pulls now, from its row or from the thing itself, and
 * what the frame that is picked has to pull. The row, the square on the thing and
 * the line above the bar read it, so that they say the same.
 */

export interface HeldSlider {
  frameId: string
  variable: string
  name: string
  /** the row of several frames that moves it: how many follow, and how many of them are approved */
  among?: { key: string; count: number; approved: number }
}
interface SliderHand {
  held: HeldSlider | null
  /** whether a slider was ever pulled in this browser */
  hasPulled: boolean
  /** the frame whose things are followed, and whether one of them has had its square */
  followed: { frameId: string; hasGrips: boolean } | null
}

const PULLED_KEY = 'doop:slider-pulled'

function readPulled(): boolean {
  try {
    return localStorage.getItem(PULLED_KEY) === '1'
  } catch {
    return false
  }
}

export const useSliderHand = create<SliderHand>(() => ({ held: null, hasPulled: readPulled(), followed: null }))

/** The hand has moved this slider. A press that goes nowhere never comes here. */
export function holdInHand(held: HeldSlider) {
  const now = useSliderHand.getState().held
  const isSame =
    now?.frameId === held.frameId &&
    now.variable === held.variable &&
    now.among?.key === held.among?.key &&
    now.among?.count === held.among?.count &&
    now.among?.approved === held.among?.approved
  if (isSame) return
  useSliderHand.setState({ held, hasPulled: true })
  try {
    localStorage.setItem(PULLED_KEY, '1')
  } catch {
    /* private mode: it lasts the visit */
  }
}

/** It has let go. */
export function handIsFree() {
  if (useSliderHand.getState().held) useSliderHand.setState({ held: null })
}

export const setFollowed = (followed: SliderHand['followed']) => useSliderHand.setState({ followed })
