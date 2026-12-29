import { create } from 'zustand'
import { reportLimit } from './agentUi'
import { api } from './api'
import { hasNoConnection } from './connection'
import { posthog } from './posthog'

/**
 * What one types under a thread and has not sent, by thread: one place for the thread and
 * for its line in the list. It stays when either closes, when somebody solves it, when one
 * looks at another page or loses the right to answer, until the tab is closed.
 */
export interface Draft {
  text: string
  /** who was picked in the list of names */
  picked: readonly string[]
  sending: boolean
  failed: boolean
}

const EMPTY: Draft = { text: '', picked: [], sending: false, failed: false }

export const useDrafts = create<{ of: Readonly<Record<string, Draft>> }>(() => ({ of: {} }))

const change = (id: string, next: (draft: Draft) => Partial<Draft>) =>
  useDrafts.setState(({ of }) => {
    const draft = of[id] ?? EMPTY
    return { of: { ...of, [id]: { ...draft, ...next(draft) } } }
  })

export const useDraft = (id: string): Draft => useDrafts((s) => s.of[id] ?? EMPTY)

export const writeDraft = (id: string, text: string, picked?: readonly string[]) =>
  change(id, (now) => ({ text, picked: picked ?? (text ? now.picked : []) }))

/** Send it. The words go only once the server has them, and what was typed
 *  meanwhile stays; when it fails they stay too. */
export async function sendDraft(id: string, mentions: string[]): Promise<void> {
  const { text, sending } = useDrafts.getState().of[id] ?? EMPTY
  if (!text.trim() || sending) return
  /* they wait in their field, and one is told why */
  if (hasNoConnection()) return change(id, () => ({ failed: true }))
  change(id, () => ({ sending: true, failed: false }))
  try {
    await api.replyComment(id, text, mentions)
    posthog.capture('element_comment_replied')
    change(id, (now) => (now.text === text ? EMPTY : { sending: false }))
  } catch (err) {
    reportLimit(err)
    change(id, () => ({ sending: false, failed: true }))
  }
}
