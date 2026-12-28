import { useLayoutEffect } from 'react'
import { create } from 'zustand'

/** How many things play now over the canvas: a prototype, a presentation, a film. */
const usePlayers = create<{ count: number }>(() => ({ count: 0 }))

const add = (by: 1 | -1) => usePlayers.setState(({ count }) => ({ count: count + by }))

/** Say that something plays while `isOn`. */
export function usePlays(isOn: boolean) {
  useLayoutEffect(() => {
    if (!isOn) return
    add(1)
    return () => add(-1)
  }, [isOn])
}

export const useIsPlaying = () => usePlayers((s) => s.count > 0)
