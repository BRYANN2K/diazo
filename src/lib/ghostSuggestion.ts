import { useEffect, useState } from 'react'

/**
 * The home composer's ghost suggestion (Abyss 03): a brief typed as grey text
 * inside the empty field, with a Tab hint. It types itself, holds, erases and
 * moves to the next one — but only while the field is empty and nobody is in
 * it. Focus freezes it on the whole current suggestion, so Tab always takes a
 * complete brief; typing replaces it. Under reduced motion it never moves: one
 * suggestion, written out, held still.
 */

export type GhostPhase = 'hold' | 'erase' | 'type'

export interface GhostState {
  /** which suggestion is in play */
  index: number
  /** how many of its characters are written */
  shown: number
  phase: GhostPhase
}

/** a written suggestion stays this long before it is erased */
export const GHOST_HOLD_MS = 3200
/** one character erased */
export const GHOST_ERASE_MS = 16
/** one character typed: a base plus a random part, so it reads as typing */
export const GHOST_TYPE_MS = 40
export const GHOST_TYPE_JITTER_MS = 45

export function initialGhost(suggestions: readonly string[]): GhostState {
  return { index: 0, shown: suggestions[0]?.length ?? 0, phase: 'hold' }
}

/** One step of the loop: the next state and how long until the step after it.
 *  `random` is injectable so the timing is testable. */
export function stepGhost(
  state: GhostState,
  suggestions: readonly string[],
  random: () => number = Math.random,
): { state: GhostState; delay: number } {
  const count = suggestions.length
  if (count === 0) return { state, delay: GHOST_HOLD_MS }
  const length = (i: number) => suggestions[i % count]?.length ?? 0
  if (state.phase === 'hold') return { state: { ...state, phase: 'erase' }, delay: GHOST_ERASE_MS }
  if (state.phase === 'erase') {
    const shown = state.shown - 1
    if (shown > 0) return { state: { ...state, shown }, delay: GHOST_ERASE_MS }
    return { state: { index: (state.index + 1) % count, shown: 0, phase: 'type' }, delay: GHOST_TYPE_MS }
  }
  const shown = state.shown + 1
  if (shown >= length(state.index))
    return { state: { ...state, shown: length(state.index), phase: 'hold' }, delay: GHOST_HOLD_MS }
  return { state: { ...state, shown }, delay: GHOST_TYPE_MS + random() * GHOST_TYPE_JITTER_MS }
}

/** The whole suggestion in play, and the part of it written right now. */
export function ghostText(state: GhostState, suggestions: readonly string[]): { full: string; shown: string } {
  const full = suggestions.length ? (suggestions[state.index % suggestions.length] ?? '') : ''
  return { full, shown: full.slice(0, state.shown) }
}

/** Should the ghost move: an empty field nobody is in, and motion allowed. */
export function ghostRuns(input: { empty: boolean; focused: boolean; reducedMotion: boolean }): boolean {
  return input.empty && !input.focused && !input.reducedMotion
}

/**
 * The ghost for a composer. `running` is `ghostRuns(...)`. When it stops (the
 * field takes focus, gets text, or motion is reduced) the suggestion in play is
 * shown whole; when it starts again it holds that one first, so nothing jumps.
 */
export function useGhostSuggestion(suggestions: readonly string[], running: boolean) {
  const [state, setState] = useState<GhostState>(() => initialGhost(suggestions))
  /* stopping snaps to the whole suggestion: done during render from the
     changed input, not in an effect (the seen/setSeen pattern) */
  const [seenRunning, setSeenRunning] = useState(running)
  if (running !== seenRunning) {
    setSeenRunning(running)
    if (!running) setState((s) => ({ ...s, shown: ghostText(s, suggestions).full.length, phase: 'hold' }))
  }

  useEffect(() => {
    if (!running) return
    let timer = 0
    let current = state
    const first = stepDelay(current)
    const tick = () => {
      const next = stepGhost(current, suggestions)
      current = next.state
      setState(current)
      timer = window.setTimeout(tick, next.delay)
    }
    timer = window.setTimeout(tick, first)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react/exhaustive-deps -- the loop owns `state` while it runs; restarting on every step would reset its timer
  }, [running, suggestions])

  return ghostText(running ? state : { ...state, shown: Number.MAX_SAFE_INTEGER }, suggestions)
}

/** how long the state in hand waits before its first step */
function stepDelay(state: GhostState): number {
  return state.phase === 'hold' ? GHOST_HOLD_MS : state.phase === 'erase' ? GHOST_ERASE_MS : GHOST_TYPE_MS
}
