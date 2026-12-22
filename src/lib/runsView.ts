import { create } from 'zustand'
import type { RunsShown } from './runList'

/* Where a person is in a canvas's runs: the filters they set, the run they
   opened, how far down they had scrolled. It outlives the Runs tab, so a run
   opened from a card and closed again leaves the list as it was. */

export interface RunsPlace extends RunsShown {
  /** the run whose detail is open */
  runId?: string
  /** it was opened to answer it: the keyboard starts on the question */
  toAnswer?: boolean
}

interface RunsViewState {
  places: Readonly<Record<string, RunsPlace>>
}

const NOWHERE: RunsPlace = {}

const useRunsView = create<RunsViewState>(() => ({ places: {} }))

export const useRunsPlace = (canvasId: string): RunsPlace => useRunsView((s) => s.places[canvasId] ?? NOWHERE)

export const runsPlace = (canvasId: string): RunsPlace => useRunsView.getState().places[canvasId] ?? NOWHERE

function move(canvasId: string, change: Partial<RunsPlace>) {
  useRunsView.setState((s) => ({
    places: { ...s.places, [canvasId]: { ...(s.places[canvasId] ?? NOWHERE), ...change } },
  }))
}

export const showRuns = (canvasId: string, shown: RunsShown) => move(canvasId, shown)
export const openRun = (canvasId: string, runId: string, { toAnswer = false } = {}) =>
  move(canvasId, { runId, toAnswer })
export const closeRun = (canvasId: string) => move(canvasId, { runId: undefined, toAnswer: false })

const scrolled = new Map<string, number>()
export const runsScroll = {
  of: (canvasId: string) => scrolled.get(canvasId) ?? 0,
  keep: (canvasId: string, top: number) => void scrolled.set(canvasId, top),
}
