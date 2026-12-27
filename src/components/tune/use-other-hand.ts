import { useShallow } from 'zustand/react/shallow'
import type { Slider } from '../../../shared/sliders'
import { handOn, useOtherHands } from '../../lib/otherHands'

/* The hand of somebody else, for whoever shows the value of a slider: a row, a row of several frames, the square on
   the thing itself. One's own value goes before it: the caller says whether there is one. */

export interface OtherOn {
  /** the account */
  userId: string | undefined
  name: string
  text: string
  /** it has let go, and its save is on the way. One that is no number is chosen, and never moves */
  isKept: boolean
}

/** What somebody else shows on this slider. */
export function useOtherHand(frameId: string, slider: Slider, isSeen: boolean): OtherOn | undefined {
  return useOtherHands(
    useShallow((s) => {
      const on = isSeen ? handOn(s.hands, frameId, slider) : undefined
      if (!on) return undefined
      const { hand, value } = on
      return { userId: hand.userId, name: hand.name, text: value.text, isKept: value.kept || slider.kind !== 'number' }
    }),
  )
}

/** The values that somebody else shows on these, in their order. */
export function useOtherTexts(all: readonly { frameId: string; slider: Slider }[]): readonly (string | undefined)[] {
  return useOtherHands(
    useShallow((s) => all.map(({ frameId, slider }) => handOn(s.hands, frameId, slider)?.value.text)),
  )
}

/** The name to say while the hand is on it. */
export const movingName = (other: OtherOn | undefined) => (other && !other.isKept ? other.name : undefined)
