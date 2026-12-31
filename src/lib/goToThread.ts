/** Going to the thread of a comment: from the Comments list, and from the run that waits on it. */
import { openIdeas } from '../../shared/questions'
import type { Run } from '../../shared/runs'
import type { ElementComment } from '../../shared/types'
import { goToComment } from './goToComment'
import { useStore } from './store'

export interface GoneFrom {
  /** what was pressed, which has the keyboard again once the thread closes */
  from: HTMLElement
  byKeyboard: boolean
  /** the agent whose name is put in the field */
  naming?: string
}

/** Bring a comment in view and open its thread, which has the whole conversation. */
export function goToThread(root: ElementComment, by: GoneFrom) {
  /* a phone's sheet is over the page, and the thread opens in the foot */
  useStore.getState().setAskSheetOpen(false)
  goToComment(root)
  useStore.getState().requestOpenThread(root.id, by)
}

const firstQuestion = (run: Run): string | undefined => run.asked?.comments.find(({ asks }) => asks)?.id

/** Whether the first question of a run is two ideas: one chooses, and does not answer. */
export const useChooses = (run: Run): boolean =>
  useStore(({ comments }) => {
    const id = run.state === 'needs_input' ? firstQuestion(run) : undefined
    return id !== undefined && !!openIdeas(comments.filter((c) => c.parentId === id))
  })

/** "Answer" of a run that waits: the thread of its first question, where one answers. False when
 *  it has none to open. */
export function openQuestion(run: Run, by: GoneFrom): boolean {
  if (run.state !== 'needs_input') return false
  const id = firstQuestion(run)
  const root = useStore.getState().comments.find((c) => c.id === id)
  if (!root || root.resolvedAt) return false
  goToThread(root, by)
  return true
}
