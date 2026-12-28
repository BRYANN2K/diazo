import { useEffect, useMemo, useState } from 'react'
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
 *  list shows, that nobody has, whose words are finished and are on the server, and that
 *  everybody sees. The number
 *  that one reads and the request both come from here. */
export function askableComments(s: Listed, filter: ThreadState): ElementComment[] {
  return pageThreads(s.comments, s.canvas, s.activePageId)
    .filter((thread) => threadState(thread) === filter)
    .flatMap(({ root, replies }) =>
      !root.onlyYou &&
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

/** The outside agents of the canvas, kept current by the room. `refresh` reads again those
 *  that the room does not send: it has the latest runs alone. `isKnown` once they are read. */
export function useOutsideAgents(canvasId: string, frameId?: string) {
  const [read, setRead] = useState<{ canvasId: string; runs: readonly AgentRun[] }>()
  const [asked, setAsked] = useState(0)
  const runs = useStore((s) => s.runs)
  const presences = useStore((s) => s.presences)
  useEffect(() => {
    let isOver = false
    api.outsideAgents(canvasId).then(
      ({ runs = [] }) => {
        if (!isOver) setRead({ canvasId, runs })
      },
      /* those of the room are there, and the next opening asks again */
      () => {},
    )
    return () => {
      isOver = true
    }
  }, [canvasId, asked])
  const known = read?.canvasId === canvasId ? read.runs : undefined
  const agents = useMemo<OutsideAgent[]>(
    () =>
      outsideAgents([...runs, ...(known ?? [])], {
        presences: Object.values(presences),
        ...(frameId === undefined ? {} : { frameId }),
      }),
    [runs, known, presences, frameId],
  )
  return { agents, isKnown: !!known, refresh: () => setAsked((times) => times + 1) }
}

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
