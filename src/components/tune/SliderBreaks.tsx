import { useState } from 'react'
import { useSliderHand } from '../../lib/sliderHand'
import { cn } from '@/lib/utils'
import { Tooltip } from '../ui/tooltip'
import { middleAt } from './SliderLine'

/* Where a number breaks the layout: the red of its line, and the sentence under
   its row. Nothing here holds the hand back. */

/** One side of a line that breaks: the last value that holds, and the sentence for what is past it. */
export interface NumberBreak {
  holds: number
  says: string
}

/** The red part of the line, from the last value that holds to the end. It lies over the ink and the grey,
 *  under the tick and the square, and a press on it is a press on the row. */
export function BreakLine({
  side,
  place,
  says,
  off,
}: {
  side: 'under' | 'past'
  place: number
  says: string
  /** no words under the pointer: the row is pulled or off, or they are written under it already */
  off: boolean
}) {
  return (
    <Tooltip label={says} side="bottom" disabled={off}>
      <span
        data-tune-break={side}
        className="pointer-events-auto absolute top-1 h-3.5"
        style={side === 'under' ? { left: 0, width: middleAt(place) } : { left: middleAt(place), right: 0 }}
      >
        <span className="absolute inset-x-0 top-1.5 h-0.5 bg-danger" />
      </span>
    </Tooltip>
  )
}

/** The sentence under a row whose value is in the red. A screen reader hears it when it comes, once. Its room
 *  stays until the hand lets go: at the edge of the red, the rows below would go up and down at each step.
 *  While the hand is on another slider, nothing comes or goes here: somebody else may move this one. */
export function BreakSentence({
  id,
  says,
  pulled,
  isMoving,
}: {
  id: string
  says: string | null
  pulled: boolean
  /** in the hand of somebody else */
  isMoving: boolean
}) {
  const [last, setLast] = useState(says)
  const isOtherHeld = useSliderHand(({ held }) => held !== null) && !pulled
  const shown = isOtherHeld ? last : (says ?? (pulled || isMoving ? last : null))
  if (shown !== last) setLast(shown)
  return (
    <div role="status">
      {shown && (
        <p id={id} className={cn('pt-[23px] pb-2 text-body break-words text-danger', says === null && 'invisible')}>
          {shown}
        </p>
      )}
    </div>
  )
}
