import { useLayoutEffect } from 'react'
import { create } from 'zustand'
import { useAskInView } from './askOpen'

/* One black button at a time: while Agent shows one of its own, Ask in the bar is
   outlined. The button itself says that it is there, so that nothing else has to
   guess it from the runs. Send is not one of them. */

/** How many of them are in the page. */
export const useYeses = create(() => ({ shown: 0 }))
const count = (by: 1 | -1) => useYeses.setState(({ shown }) => ({ shown: shown + by }))

/** For the button, as long as it is in the page. */
export function useSaysAsksYes(): void {
  useLayoutEffect(() => {
    count(1)
    return () => count(-1)
  }, [])
}

/** Whether Agent is in view with such a button, also one scrolled out of its view. */
export function useAgentAsksYes(): boolean {
  const shown = useYeses((s) => s.shown > 0)
  return useAskInView() && shown
}
