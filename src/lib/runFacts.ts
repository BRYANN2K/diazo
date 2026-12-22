import { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import type { RunEvent } from '../../shared/runs'
import { lastState, waitsOnPlan, type FrameNames, type RunStateEvent } from './runWords'
import { useStore } from './store'

/* What a run's words take from the canvas around it. The store changes with
   every cursor that moves; these hooks render again only when a frame was
   renamed or a run moved. */

/** The canvas's frame names, the same map until one of them changes. */
export function useFrameNames(): FrameNames {
  const named = useStore(useShallow((s) => (s.canvas?.frames ?? []).flatMap((frame) => [frame.id, frame.name])))
  return useMemo(() => {
    const names = new Map<string, string>()
    for (let i = 0; i < named.length; i += 2) names.set(named[i]!, named[i + 1]!)
    return names
  }, [named])
}

const statesOf = (held: Readonly<Record<string, readonly RunEvent[]>>) => {
  const states: Record<string, RunStateEvent | undefined> = {}
  for (const [runId, events] of Object.entries(held)) states[runId] = lastState(events)
  return states
}

/** The last move of each run this browser follows, by run id. */
export const useRunMoves = (): Readonly<Record<string, RunStateEvent | undefined>> =>
  useStore(useShallow((s) => statesOf(s.runEvents)))

const plansOf = (held: Readonly<Record<string, readonly RunEvent[]>>) =>
  Object.keys(held).filter((runId) => waitsOnPlan(held[runId]))

/** The runs whose last ask is a plan to approve. */
export function useRunPlans(): ReadonlySet<string> {
  const ids = useStore(useShallow((s) => plansOf(s.runEvents)))
  return useMemo(() => new Set(ids), [ids])
}
