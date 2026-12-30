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
  /** the pointer is on a square of the canvas, or pulls it */
  isOver: boolean
  /** whether somebody ever changed a slider in this browser, of any kind and in any way */
  hasChanged: boolean
  /** the frame whose things are followed, and whether one of them has had its square */
  followed: { frameId: string; hasGrips: boolean } | null
}

/* the name is from when only a pull counted: browsers have it */
const CHANGED_KEY = 'doop:slider-pulled'

function readChanged(): boolean {
  try {
    return localStorage.getItem(CHANGED_KEY) === '1'
  } catch {
    return false
  }
}

export const useSliderHand = create<SliderHand>(() => ({
  held: null,
  isOver: false,
  hasChanged: readChanged(),
  followed: null,
}))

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
  useSliderHand.setState({ held })
}

/** A person has given a slider another value. Only the door of the sliders says so (`sliderEdits.ts`). */
export function sliderChanged() {
  if (useSliderHand.getState().hasChanged) return
  useSliderHand.setState({ hasChanged: true })
  try {
    localStorage.setItem(CHANGED_KEY, '1')
  } catch {
    /* private mode: it lasts the visit */
  }
}

/** It has let go. */
export function handIsFree() {
  if (useSliderHand.getState().held) useSliderHand.setState({ held: null })
}

/** What is under a square says nothing while the pointer is on it. */
export const setOverGrip = (isOver: boolean) => useSliderHand.setState({ isOver })

export const setFollowed = (followed: SliderHand['followed']) => useSliderHand.setState({ followed })
