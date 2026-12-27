import { useMemo } from 'react'
import { readSliders, type NumberSlider } from '../../../shared/sliders'
import type { Frame } from '../../../shared/types'
import { useAgentMoves } from '../../lib/agentMoves'

const isNumber = (slider: { kind: string }): slider is NumberSlider => slider.kind === 'number'

/** The sliders that have a row in "Tune", in the order of the frame. While an agent draws the frame, they are
 *  those it had. */
export function useTuneSliders(frame: Pick<Frame, 'id' | 'html'> | null): readonly NumberSlider[] {
  const html = useAgentMoves((s) => (frame ? s.drawings[frame.id]?.shown : undefined)) ?? frame?.html ?? ''
  return useMemo(() => readSliders(html).sliders.filter(isNumber), [html])
}
