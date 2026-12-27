import { useMemo } from 'react'
import { readSliders, type Slider } from '../../../shared/sliders'
import type { Frame } from '../../../shared/types'
import { useAgentMoves } from '../../lib/agentMoves'

/** The sliders that have a row in "Tune", of every kind, in the order of the frame. While an agent draws the
 *  frame, they are those it had. */
export function useTuneSliders(frame: Pick<Frame, 'id' | 'html'> | null): readonly Slider[] {
  const html = useAgentMoves((s) => (frame ? s.drawings[frame.id]?.shown : undefined)) ?? frame?.html ?? ''
  return useMemo(() => readSliders(html).sliders, [html])
}
