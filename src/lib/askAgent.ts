import { useMemo } from 'react'
import { create } from 'zustand'
import { canBeAsked, MAX_ASKED, whoHas, type AskAnswer } from '../../shared/asks'
import { outsideAgents, type AgentRun, type OutsideAgent } from '../../shared/outsideAgents'
import type { ElementComment } from '../../shared/types'
import { isResidentLimit } from '../components/TeamAllowance'
import { reportLimit } from './agentUi'
import { api } from './api'
import { pageThreads, threadState, type ThreadState } from './comments'
import { getLocale, t, type Translate } from './i18n'
import { isNotSent } from './keptComments'
import { dayWords } from './runWords'
import { useStore, type State } from './store'
import { timeAgo } from './time'

/* Asking one agent to do the open comments of the list: which comments, which agents, the
   request and what is told of it (src/components/AskAnAgent.tsx draws the menu). */

/* ---- the comments ---- */

type Listed = Pick<State, 'comments' | 'canvas' | 'activePageId' | 'unfinishedComments'>

/** The comments of the list that an agent can be asked for now, in its order: those the
 *  list shows, that nobody has, whose words are finished and are on the server. The number
 *  that one reads and the request both come from here. */
export function askableComments(s: Listed, filter: ThreadState): ElementComment[] {
  return pageThreads(s.comments, s.canvas, s.activePageId)
    .filter((thread) => threadState(thread) === filter)
    .flatMap(({ root, replies }) =>
      !isNotSent(root.id) &&
      canBeAsked(whoHas(root, { answers: replies, isUnfinished: s.unfinishedComments.includes(root.id) }).is)
        ? [root]
        : [],
    )
    .slice(0, MAX_ASKED)
}

/** The frame with the most of these comments; of two that have as many, the first in the
 *  list. Undefined when they are all on the canvas itself. */
export function frameOfMost(comments: readonly ElementComment[], frameOf: (c: ElementComment) => string | undefined) {
  const counts = new Map<string, number>()
  for (const comment of comments) {
    const id = frameOf(comment)
    if (id) counts.set(id, (counts.get(id) ?? 0) + 1)
  }
  const most = Math.max(...counts.values())
  return [...counts].find(([, count]) => count === most)?.[0]
}

/* ---- the agents ---- */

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

/** The outside agents of the canvas, kept current by the room and by what was read last.
 *  `isKnown` once they are read. */
export function useOutsideAgents(canvasId: string, frameId?: string) {
  const known = useStoredAgentRuns((s) => (s.canvasId === canvasId ? s.runs : undefined))
  const runs = useStore((s) => s.runs)
  const presences = useStore((s) => s.presences)
  const agents = useMemo<OutsideAgent[]>(
    () =>
      outsideAgents([...runs, ...(known ?? [])], {
        presences: Object.values(presences),
        ...(frameId === undefined ? {} : { frameId }),
      }),
    [runs, known, presences, frameId],
  )
  return { agents, isKnown: !!known }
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

/** When an agent was last here: "3h ago" today, then "yesterday", then its date. */
export function lastHereWords(at: number, now: number, t: Translate): string {
  if (new Date(at).toDateString() === new Date(now).toDateString()) return timeAgo(at, now)
  const day = dayWords(at, now, t)
  return day === t('runs.groupYesterday') ? day.toLocaleLowerCase(getLocale()) : day
}

/* ---- the request ---- */

/** The agent that is being asked, until the server has answered. Kept apart from the list,
 *  which may be closed and opened again meanwhile. */
export const useAsking = create<{ agent: string | null }>(() => ({ agent: null }))

function toldOf({ asked, notFree }: AskAnswer): string {
  if (!asked.length) return t('stage.askNoneFree', { count: notFree.length })
  const done = t('stage.askDone', { count: asked.length })
  return notFree.length ? `${done} ${t('stage.askNotFree', { count: notFree.length })}` : done
}

/** Ask this agent for these comments, and say what came of it. One request at a time. */
export async function askForComments(canvasId: string, agent: string, commentIds: readonly string[]): Promise<void> {
  if (useAsking.getState().agent !== null || !commentIds.length) return
  useAsking.setState({ agent })
  const { pushNotice } = useStore.getState()
  try {
    pushNotice(toldOf(await api.askAgent(canvasId, agent, commentIds)))
  } catch (err) {
    reportLimit(err)
    if (!isResidentLimit(err)) pushNotice(t('stage.askFailed'))
  } finally {
    useAsking.setState({ agent: null })
  }
}

/* ---- the copy ---- */

/** The most comments that `get_review` reads in one answer (server/commentChoice.ts). */
const ONE_ANSWER = 20

/** What one pastes to an agent that is not in the menu: where, which comments and what to
 *  call. No key, no words of a comment and no name. */
export function askToPaste(canvasId: string, commentIds: readonly string[]): string {
  const call = `get_review({ canvas_id: "${canvasId}", comment_ids: […], claim: true, agent_name: "…" })`
  return [
    `${location.origin}/c/${canvasId}`,
    commentIds.join(', '),
    commentIds.length > ONE_ANSWER
      ? t('stage.askPasteMany', { call, count: ONE_ANSWER })
      : t('stage.askPaste', { call }),
  ].join('\n')
}

/** Copy it, and say so. It asks nobody. */
export async function copyForAnotherAgent(canvasId: string, commentIds: readonly string[]): Promise<void> {
  const { pushNotice } = useStore.getState()
  try {
    await navigator.clipboard.writeText(askToPaste(canvasId, commentIds))
    pushNotice(t('stage.askCopied'))
  } catch {
    pushNotice(t('stage.askCopyFailed'))
  }
}
