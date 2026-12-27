import { create } from 'zustand'
import { outsideAgents, type AgentRun } from '../../shared/outsideAgents'
import type { Mentionable } from '../../shared/personMentions'
import { lastKnownPeople } from '../hooks/use-mention-people'
import { api } from './api'
import { useStore } from './store'

/* Who the words on a canvas can name, as far as this page knows. The comments that are kept
   here read it as well as the menus and the fields, so it reads neither of them: a ring of
   imports would leave one of the files half made. */

/** What the server said last of the agents that worked on a canvas. One answer for every
 *  menu and every field: a list of comments has as many fields as it has threads. */
export const useStoredAgentRuns = create<{ canvasId?: string; runs: readonly AgentRun[] }>(() => ({ runs: [] }))
const reading = new Map<string, Promise<void>>()

/** Read them again: the room sends the latest runs alone. Asked twice at once, it is one
 *  request. */
export function readOutsideAgents(canvasId: string): Promise<void> {
  const mine =
    reading.get(canvasId) ??
    api
      .outsideAgents(canvasId)
      .then(
        ({ runs = [] }) => useStoredAgentRuns.setState({ canvasId, runs }),
        /* those of the room are there, and the next opening asks again */
        () => {},
      )
      .finally(() => reading.delete(canvasId))
  reading.set(canvasId, mine)
  return mine
}

/* every message of every thread reads the names: they are listed once for all of them, and
   the list is the same object until a name comes or goes */
let listed: { from: readonly unknown[]; names: readonly string[] } = { from: [], names: [] }

/** The names of the outside agents of a canvas, as far as this page knows. */
export function knownAgentNames(canvasId: string): readonly string[] {
  const { runs, presences, canvas } = useStore.getState()
  if (canvas?.id !== canvasId) return NO_NAMES
  const stored = useStoredAgentRuns.getState()
  const known = stored.canvasId === canvasId ? stored.runs : NO_RUNS
  const from = [canvasId, runs, presences, known]
  if (from.every((part, i) => part === listed.from[i])) return listed.names
  const names = outsideAgents([...runs, ...known], { presences: Object.values(presences) }).map(({ name }) => name)
  listed = { from, names: names.join('\n') === listed.names.join('\n') ? listed.names : names }
  return listed.names
}
const NO_NAMES: readonly string[] = []
const NO_RUNS: readonly AgentRun[] = []

/** Who a text of a canvas can name: what the server reads the same names against. */
export interface KnownNames {
  people: readonly Mentionable[]
  agents: readonly string[]
}

/** The same, outside of a component (src/hooks/use-nameable.ts is for one). */
export const lastKnownNames = (canvasId: string): KnownNames => ({
  people: lastKnownPeople(canvasId),
  agents: knownAgentNames(canvasId),
})
