import { create } from 'zustand'
import type { CanvasGuide } from '../../shared/types'

export interface GuideDrag {
  axis: CanvasGuide['axis']
  /** what the ruler reads there */
  value: number
  /** where the guide is across the stage, in screen px */
  at: number
  /** a head or a column of the page lies where its position goes */
  isCovered: boolean
  removing: boolean
}

/** The guide one drags now, for its position against the ruler (Rulers) and for the line above the
 *  bar that says what a drop does (GuideLine). */
export const useGuideDrag = create<{ drag: GuideDrag | null }>(() => ({ drag: null }))
