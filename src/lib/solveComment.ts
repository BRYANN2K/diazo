import { create } from 'zustand'
import { api } from './api'
import { t } from './i18n'
import { posthog } from './posthog'
import { actionProblem } from './runActions'
import { useStore } from './store'

/** The comments that this page solved itself: their lines go to the solved ones at once, also
 *  with words in their field. Somebody else's Solve leaves such a line where it is. */
export const useSolvedHere = create<{ ids: ReadonlySet<string> }>(() => ({ ids: new Set() }))

function mark(id: string, isSolvedHere: boolean) {
  const ids = new Set(useSolvedHere.getState().ids)
  if (isSolvedHere) ids.add(id)
  else ids.delete(id)
  useSolvedHere.setState({ ids })
}

/** Solve a comment, for whoever asks: a line of the list, a thread, a menu. It fails when the
 *  server did not do it, and its caller says so. */
export async function solveComment(id: string): Promise<void> {
  /* the room may say that it is solved before the answer comes */
  mark(id, true)
  try {
    await api.resolveComment(id)
  } catch (err) {
    mark(id, false)
    throw err
  }
  posthog.capture('element_comment_resolved')
}

/** Why it did not go through, in a notice: where one pressed is not there any more. */
export function tellProblem(err: unknown): void {
  const problem = actionProblem(err, t)
  if (problem) useStore.getState().pushNotice(problem)
}
