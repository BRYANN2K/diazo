import type { Run, RunKind, RunState } from './runs.ts'

/**
 * The runs list a page at a time (docs/runs.md, The runs list): what
 * GET /api/canvases/:id/run-list takes and answers. Shared by the server
 * (server/runList.ts) and the client.
 */

/** The list's filters, each a set of run states. */
export const RUN_FILTERS = {
  needs_me: ['needs_input', 'needs_review'],
  working: ['queued', 'running'],
  settled: ['done', 'failed', 'stopped'],
} as const satisfies Record<string, readonly RunState[]>
export type RunFilter = keyof typeof RUN_FILTERS

export function isRunFilter(value: unknown): value is RunFilter {
  return typeof value === 'string' && Object.hasOwn(RUN_FILTERS, value)
}

/** The filter a run in this state is under. */
export function filterOf(state: RunState): RunFilter {
  if (state === 'needs_input' || state === 'needs_review') return 'needs_me'
  return state === 'queued' || state === 'running' ? 'working' : 'settled'
}

export interface RunListQuery {
  filter?: RunFilter
  /** the agent's name, as the run carries it */
  agent?: string
  kind?: RunKind
  /** a chat thread, by its first line: its asks and the cards its plans queued */
  thread?: string
  /** `nextCursor` of the page before */
  cursor?: string
  limit?: number
  /** a timestamp: adds `totals`, over the runs opened since */
  since?: number
}

/** A run in the list. */
export interface ListedRun extends Run {
  /** a queued run's place in line, 1 for the next one: among everything the
   *  Diazo Agent has waiting on this server, or, for a card left for outside
   *  agents, among this canvas's cards left for them */
  queuePosition?: number
}

export interface RunListPage {
  /** newest first */
  runs: ListedRun[]
  /** set when older runs follow */
  nextCursor?: string
  /** how many runs each filter holds, for the agent and kind asked for */
  counts: Record<RunFilter, number>
  /** with `since`: the canvas's runs opened since then, and what they cost.
   *  The cost is for editors: absent for anyone else, and when nothing was priced */
  totals?: { runs: number; costUsd?: number }
}
