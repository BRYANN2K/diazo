import { useTuneSliders } from '../components/tune/use-tune-sliders'
import { useIsPlaying } from '../lib/playing'
import { useSliderHand } from '../lib/sliderHand'
import { canEditOpenCanvas, useStore } from '../lib/store'

/** What the line above the bar says of the sliders of a picked frame. */
export interface SlidersToPull {
  count: number
  /** one of their things has its square on the canvas */
  hasGrips: boolean
}

/** The sliders of the one frame that is picked, for somebody who has not changed one yet in this browser. It
 *  waits until the frame has said where its things are, so the sentence never changes under the eye. */
export function useSlidersToPull(): SlidersToPull | null {
  const frame = useStore((s) => {
    const [id, other] = s.selectedIds
    if (!id || other || s.selectedElement || s.tool !== 'select' || s.streams[id] || !canEditOpenCanvas(s)) return null
    const picked = s.canvas?.frames.find((one) => one.id === id)
    return picked && !picked.locked ? picked : null
  })
  const hasChanged = useSliderHand((s) => s.hasChanged)
  const followed = useSliderHand((s) => s.followed)
  const isPlaying = useIsPlaying()
  const { length: count } = useTuneSliders(hasChanged ? null : frame)
  if (!count || isPlaying || !frame || followed?.frameId !== frame.id) return null
  return { count, hasGrips: followed.hasGrips }
}
