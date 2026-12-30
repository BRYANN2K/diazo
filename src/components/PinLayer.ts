import { createContext } from 'react'

/** The layer of the pins (CommentPins), over every frame of the page. The squares of the
 *  sliders are drawn in it too (FrameGrips): over a closed pin and under an open one, and the
 *  small bar of an element, over them all (OverPins). Null
 *  outside a Stage. */
export const PinLayer = createContext<HTMLElement | null>(null)

/** What stands over what in that layer. The pins that nobody touches have their rank, from 1 up. */
export const IN_PIN_LAYER = { unsaved: 9_998, lifted: 9_999, grips: 10_000, open: 10_001, bar: 10_002 } as const
